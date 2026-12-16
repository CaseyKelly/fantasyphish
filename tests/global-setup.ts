import { chromium } from "@playwright/test"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import dotenv from "dotenv"
import { createTestUser, uniqueUsername } from "./e2e/helpers/fixtures"

// Load environment variables
dotenv.config({ path: ".env.local" })

// next dev compiles each route lazily on its first request, which can take
// several seconds - under CI's 4-worker parallelism, whichever spec file
// happens to be first (across the whole run) to hit a route that's rarely
// exercised elsewhere in the suite risked losing the race against that
// test's assertion timeout, causing recurring flaky-but-passes-on-retry
// reports (see e.g. admin.spec.ts:6, picker.spec.ts:7, admin-shows.spec.ts:14).
// Hitting each of these paths once here - before any Playwright worker
// starts - pays that one-time compile cost upfront instead of racing a test
// timeout for it. Requests are unauthenticated and mostly expected to
// 401/404/redirect - that's fine, the route module still has to compile
// before it can produce that response.
const WARMUP_PATHS = [
  "/",
  "/login",
  "/register",
  "/admin",
  "/admin/shows",
  "/admin/complete-shows",
  "/admin/usage",
  "/submissions",
  "/pick/warmup-nonexistent-show-id",
]

const WARMUP_API_REQUESTS: { path: string; init: RequestInit }[] = [
  // /picks no longer renders the format poll, so nothing hits this route
  // before poll.spec.ts's API test does
  { path: "/api/polls/warmup", init: { method: "GET" } },
  { path: "/api/admin/delete-submission/warmup", init: { method: "DELETE" } },
  {
    path: "/api/admin/reset-show",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ showId: "warmup" }),
    },
  },
  {
    path: "/api/admin/set-show-set-count",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ showId: "warmup", setCount: 2 }),
    },
  },
  {
    path: "/api/admin/complete-show",
    init: {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ showId: "warmup" }),
    },
  },
]

// Bounds a single fetch with an AbortController so one hung/slow route
// can't stall globalSetup (and therefore the whole test run) indefinitely -
// there's no per-request timeout on a plain fetch() otherwise.
function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  return fetch(url, { ...init, signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  )
}

// Playwright's docs don't give a hard guarantee that webServer has finished
// starting by the time globalSetup runs (and there's open discussion in
// Playwright's own issue tracker about this), so don't assume it - poll
// until the server actually responds before firing the real warm-up
// requests. Without this, the warm-up would silently no-op via failed
// fetches on a cold server and provide zero benefit.
async function waitForServer(
  baseUrl: string,
  timeoutMs = 60000
): Promise<boolean> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      await fetchWithTimeout(baseUrl, {}, 5000)
      return true
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
  }
  return false
}

async function warmUpRoutes(baseUrl: string) {
  console.log("🔥 Warming up rarely-hit routes...")

  const requests = [
    ...WARMUP_PATHS.map((path) => fetchWithTimeout(`${baseUrl}${path}`)),
    ...WARMUP_API_REQUESTS.map(({ path, init }) =>
      fetchWithTimeout(`${baseUrl}${path}`, init)
    ),
  ]

  const results = await Promise.allSettled(requests)
  const failed = results.filter((r) => r.status === "rejected").length
  console.log(
    `✓ Warmed up ${results.length - failed}/${results.length} routes` +
      (failed > 0 ? ` (${failed} request(s) failed - non-fatal)` : "")
  )
}

// Nearly every spec file starts by logging in, so all 4 workers' first logins
// land on the server together. Cold, that meant compiling check-user, the
// NextAuth routes and /picks one after another inside a single 10s assertion:
// first logins took 3-8s in CI even on green runs (later ones usually under
// 2s), and any extra delay failed them with the page still on /login. The
// slow session request also let its CSRF cookie land mid-sign-in, costing a
// second attempt (see signInWithRetry() in src/lib/auth-client.ts).
//
// Plain fetches can't warm this path: signed out, /picks only redirects and
// the credentials callback never signs anyone in. So log in once for real,
// which also keeps the warm-up right if the login flow changes.
async function warmUpLogin(prisma: PrismaClient, baseUrl: string) {
  console.log("🔥 Warming up login...")

  const username = uniqueUsername("warmup")
  const email = `${username}@example.com`
  const password = "WarmupPassword123!"
  const start = Date.now()

  try {
    await createTestUser(prisma, { email, username, password })

    const browser = await chromium.launch()
    try {
      const page = await browser.newPage({ baseURL: baseUrl })
      await page.goto("/login")
      await page.getByPlaceholder("Email address").fill(email)
      await page.getByPlaceholder("Password").fill(password)
      await page.click('button[type="submit"]')
      await page.waitForURL(/\/picks/, { timeout: 60000 })
    } finally {
      await browser.close()
    }

    console.log(`✓ Warmed up login in ${Date.now() - start}ms`)
  } catch (error) {
    // Non-fatal: if login is really broken, the tests report it better. But a
    // green run would hide a warm-up that stopped working (say, a renamed
    // field), so annotate the CI run.
    console.warn("⚠️  Login warm-up failed:", error)
    if (process.env.CI) {
      console.log(
        "::warning file=tests/global-setup.ts,title=Login warm-up failed::First logins will be slow and may be flaky. See the e2e log."
      )
    }
  } finally {
    await prisma.user
      .deleteMany({ where: { username } })
      .catch((error) => console.warn("Could not delete warm-up user:", error))
  }
}

async function globalSetup() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })
  const prisma = new PrismaClient({ adapter })

  console.log("🧹 Cleaning up test shows from previous runs...")

  try {
    // Delete e2e fixture shows (venue or city contains "test") so fixtures
    // with fixed dates can be recreated on a local rerun. The app itself has
    // no notion of a test show (docs/adr/0001-no-test-shows.md); this name
    // match is the e2e suite's own cleanup of the database it runs against.
    const result = await prisma.show.deleteMany({
      where: {
        OR: [
          { venue: { contains: "test", mode: "insensitive" } },
          { city: { contains: "test", mode: "insensitive" } },
        ],
      },
    })

    console.log(`✓ Deleted ${result.count} test shows`)
  } catch (error) {
    console.error("Error cleaning up test shows:", error)
  }

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"

  try {
    if (await waitForServer(baseUrl)) {
      await warmUpRoutes(baseUrl)
      await warmUpLogin(prisma, baseUrl)
    } else {
      console.warn("⚠️  Dev server didn't respond in time - skipping warm-up")
    }
  } finally {
    await prisma.$disconnect()
  }
}

export default globalSetup
