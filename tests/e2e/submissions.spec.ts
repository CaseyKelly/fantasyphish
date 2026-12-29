import type { Page } from "@playwright/test"
import type { PrismaClient, Show, Song } from "@prisma/client"
import { test, expect, uniqueUsername, hashPassword } from "./helpers/fixtures"
import { PRIVATE_VIEWER_EMAIL } from "@/lib/private-access"

if (!PRIVATE_VIEWER_EMAIL) {
  throw new Error(
    "PRIVATE_VIEWER_EMAIL must be set for tests — playwright.config.ts should have set it"
  )
}
// Re-bind with a plain `string` type so it stays narrowed inside test closures.
const OWNER_EMAIL: string = PRIVATE_VIEWER_EMAIL

test.describe.configure({ mode: "serial" })

test.describe("Private submissions viewer", () => {
  test("should redirect unauthenticated visitors to login", async ({
    page,
  }) => {
    const response = await page.goto("/submissions")
    await expect(page).toHaveURL(/\/login/, { timeout: 10000 })
    expect(response?.status()).toBe(200) // login page itself renders fine
  })

  test("should 404 for a logged-in non-owner user", async ({
    page,
    createUser,
  }) => {
    const userEmail = `user-submissions-${Date.now()}@example.com`
    const userUsername = uniqueUsername("user")
    const userPassword = "UserPassword123!"

    await createUser({
      email: userEmail,
      username: userUsername,
      password: userPassword,
      verified: true,
    })

    await page.goto("/login")
    await page.getByPlaceholder("Email address").fill(userEmail)
    await page.getByPlaceholder("Password").fill(userPassword)
    await page.click('button[type="submit"]')
    await expect(page).toHaveURL(/\/picks/, { timeout: 10000 })

    // This user is neither admin nor the private viewer, so they shouldn't
    // even see the consolidated "Admin" nav entry.
    await expect(page.getByRole("link", { name: "Admin" })).toHaveCount(0)

    const response = await page.request.get("/submissions")
    expect(response.status()).toBe(404)
  })

  test("should 404 for a logged-in admin who isn't the designated owner", async ({
    page,
    createAdmin,
  }) => {
    const adminEmail = `admin-submissions-${Date.now()}@example.com`
    const adminUsername = uniqueUsername("admin")
    const adminPassword = "AdminPassword123!"

    await createAdmin({
      email: adminEmail,
      username: adminUsername,
      password: adminPassword,
      verified: true,
    })

    await page.goto("/login")
    await page.getByPlaceholder("Email address").fill(adminEmail)
    await page.getByPlaceholder("Password").fill(adminPassword)
    await page.click('button[type="submit"]')
    await expect(page).toHaveURL(/\/picks/, { timeout: 10000 })

    // Visibility is gated by email, not isAdmin. This account is an admin,
    // so it does see the consolidated "Admin" nav entry (for Usage/Lock
    // Times) — but the hub page it leads to must not offer a Submissions
    // card, and /submissions itself must still be denied.
    await page.getByRole("link", { name: "Admin" }).first().click()
    await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 })
    await expect(page.getByRole("link", { name: "Submissions" })).toHaveCount(0)

    const response = await page.request.get("/submissions")
    expect(response.status()).toBe(404)
  })

  test("should allow the designated owner account to view submissions", async ({
    page,
    prisma,
  }) => {
    // playwright.config.ts points PRIVATE_VIEWER_EMAIL at a disposable test
    // fixture address for all test runs, so it's always safe to create.
    await prisma.user.deleteMany({ where: { email: OWNER_EMAIL } })

    const password = "OwnerTestPassword123!"
    await prisma.user.create({
      data: {
        email: OWNER_EMAIL,
        username: uniqueUsername("owner"),
        passwordHash: await hashPassword(password),
        emailVerified: new Date(),
      },
    })

    try {
      await page.goto("/login")
      await page.getByPlaceholder("Email address").fill(OWNER_EMAIL)
      await page.getByPlaceholder("Password").fill(password)
      await page.click('button[type="submit"]')
      await expect(page).toHaveURL(/\/picks/, { timeout: 10000 })

      const response = await page.request.get("/submissions")
      expect(response.status()).toBe(200)

      // Only the owner (or an admin) should see the consolidated "Admin"
      // nav entry, and its hub page should offer a Submissions card.
      await page.getByRole("link", { name: "Admin" }).first().click()
      await expect(page).toHaveURL(/\/admin$/, { timeout: 10000 })
      await page.getByRole("link", { name: "Submissions" }).click()
      await expect(page).toHaveURL(/\/submissions/, { timeout: 10000 })
      await expect(
        page.getByRole("heading", { name: "Submissions" })
      ).toBeVisible()
    } finally {
      await prisma.user.delete({ where: { email: OWNER_EMAIL } })
    }
  })
})

test.describe("Submission timestamp formatting", () => {
  test.use({ timezoneId: "America/Los_Angeles" })

  test("should render the submission time in the viewer's browser timezone", async ({
    page,
    prisma,
  }) => {
    // playwright.config.ts points PRIVATE_VIEWER_EMAIL at a disposable test
    // fixture address for all test runs, so it's always safe to create.
    await prisma.user.deleteMany({ where: { email: OWNER_EMAIL } })

    const password = "OwnerTestPassword123!"
    const ownerUsername = uniqueUsername("owner")
    await prisma.user.create({
      data: {
        email: OWNER_EMAIL,
        username: ownerUsername,
        passwordHash: await hashPassword(password),
        emailVerified: new Date(),
      },
    })

    // The submissions page shows the current show (the earliest one not
    // final), and CI runs against a persistent, shared test database — so a
    // leftover incomplete show from an unrelated past run could otherwise
    // outrank a hardcoded future date. Undercut whatever currently exists to
    // guarantee this show is the one the page picks. Its lock time is still
    // ahead, so it isn't stalled (no setlist 24 hours after lock), which the
    // current show skips.
    const earliestExisting = await prisma.show.findFirst({
      where: { isComplete: false },
      orderBy: { showDate: "asc" },
    })
    const testDate = earliestExisting
      ? new Date(earliestExisting.showDate.getTime() - 24 * 60 * 60 * 1000)
      : new Date("2000-01-01T00:00:00.000Z")
    const show = await prisma.show.create({
      data: {
        venue: "Timestamp Venue",
        city: "Anytown",
        state: "NY",
        showDate: testDate,
        lockTime: new Date(Date.now() + 60 * 60 * 1000),
        isComplete: false,
      },
    })

    const owner = await prisma.user.findUniqueOrThrow({
      where: { email: OWNER_EMAIL },
    })
    // 18:30 UTC on Jan 1 is 10:30 AM in America/Los_Angeles (PST, UTC-8;
    // no DST ambiguity in January).
    const submission = await prisma.submission.create({
      data: {
        userId: owner.id,
        showId: show.id,
        createdAt: new Date("2026-01-01T18:30:00.000Z"),
      },
    })

    try {
      await page.goto("/login")
      await page.getByPlaceholder("Email address").fill(OWNER_EMAIL)
      await page.getByPlaceholder("Password").fill(password)
      await page.click('button[type="submit"]')
      await expect(page).toHaveURL(/\/picks/, { timeout: 10000 })

      await page.goto("/submissions")

      const timestamp = page
        .getByText(ownerUsername, { exact: true })
        .locator("xpath=following-sibling::*[1]")
      await expect(timestamp).toHaveText("Jan 1, 10:30 AM")
    } finally {
      await prisma.submission.delete({ where: { id: submission.id } })
      await prisma.show.delete({ where: { id: show.id } })
      await prisma.user.delete({ where: { email: OWNER_EMAIL } })
    }
  })
})

// These live here because, like the test above, they need their own show to be
// the current one. Tests in one file never run at the same time, so the two
// can't take the current show from each other.
test.describe("Guest picks carry over to an account", () => {
  const password = "GuestPassword123!"
  let show: Show
  let songs: Song[]

  async function createShow(prisma: PrismaClient, venue: string, date: string) {
    return prisma.show.create({
      data: {
        venue,
        city: "Test City",
        state: "NY",
        showDate: new Date(date),
        lockTime: new Date(Date.now() + 60 * 60 * 1000),
      },
    })
  }

  test.beforeEach(async ({ prisma }) => {
    // Earlier than any other show, so it's the current one, and before Phish
    // existed, so phish.net has no setlist that would lock it
    show = await createShow(
      prisma,
      "Test Venue Guest Picks",
      "1970-01-02T00:00:00.000Z"
    )
    songs = await prisma.song.findMany({ take: 14, orderBy: { name: "asc" } })
    if (songs.length < 14) throw new Error("Not enough songs in database")
  })

  test.afterEach(async ({ prisma }) => {
    await prisma.show.deleteMany({ where: { id: show.id } })
  })

  function songButton(page: Page, song: Song) {
    return page
      .locator("button[aria-pressed]")
      .filter({ has: page.getByText(song.name, { exact: true }) })
  }

  /** Picks songs in order; the picker opens each next section by itself. */
  async function pickSongs(page: Page, count: number) {
    await page.goto("/")
    const search = page.getByLabel("Search songs")
    for (const song of songs.slice(0, count)) {
      await search.fill(song.name)
      await songButton(page, song).click()
    }
    await expect(remaining(page, 13 - count)).toBeVisible()
  }

  function remaining(page: Page, count: number) {
    return page.getByText(
      count === 0
        ? "Click submit to save your picks"
        : new RegExp(`^${count} picks? remaining`)
    )
  }

  async function logIn(page: Page, email: string) {
    await page.getByPlaceholder("Email address").fill(email)
    await page.getByPlaceholder("Password").fill(password)
    await page.click('button[type="submit"]')
    await expect(page).toHaveURL(/\/picks/, { timeout: 10000 })
  }

  function savedPicks(prisma: PrismaClient, email: string) {
    return prisma.pick.findMany({
      where: { submission: { showId: show.id, user: { email } } },
    })
  }

  test("all 13 survive sign-up, verifying in a new tab and logging in", async ({
    page,
    context,
    prisma,
    cleanupEmail,
  }) => {
    test.slow()
    const username = uniqueUsername("g").slice(0, 20)
    const email = `${username}@example.com`
    await cleanupEmail(email)
    await pickSongs(page, 13)

    // The nav's Sign Up, not the picker's Submit, which saves them itself
    await page.getByRole("link", { name: "Sign Up" }).click()
    await page.getByPlaceholder("Username").fill(username)
    await page.getByPlaceholder("Email address").fill(email)
    await page.getByPlaceholder("Password (min 8 characters)").fill(password)
    await page.getByPlaceholder("Confirm password").fill(password)
    await page.click('button[type="submit"]')
    await expect(page.getByText(/check your email/i)).toBeVisible({
      timeout: 10000,
    })

    const user = await prisma.user.findUniqueOrThrow({ where: { email } })
    const emailTab = await context.newPage()
    await emailTab.goto(`/verify?token=${user.verificationToken}`)
    await expect(emailTab).toHaveURL(/\/login/, { timeout: 15000 })
    await logIn(emailTab, email)

    await expect(remaining(emailTab, 0)).toBeVisible()
    expect(await savedPicks(prisma, email)).toHaveLength(0)

    await emailTab.getByRole("button", { name: /Submit/ }).click()
    await expect(emailTab.getByText("All picks completed")).toBeVisible({
      timeout: 10000,
    })
    const saved = await savedPicks(prisma, email)
    expect(saved.map((p) => p.songId).sort()).toEqual(
      songs
        .slice(0, 13)
        .map((s) => s.id)
        .sort()
    )
    const drafts = await emailTab.evaluate(() =>
      Object.keys(localStorage).filter((k) => k.includes("draft-picks"))
    )
    expect(drafts).toEqual([])
  })

  test("1 pick survives logging in", async ({ page, createUser }) => {
    const username = uniqueUsername("guestlogin")
    const email = `${username}@example.com`
    await createUser({ email, username, password })
    await pickSongs(page, 1)

    await page.getByRole("link", { name: "Log In" }).click()
    await logIn(page, email)
    await expect(remaining(page, 12)).toBeVisible()
    await expect(page.getByText(songs[0].name).first()).toBeVisible()
  })

  test("picks already saved are kept", async ({ page, createUser, prisma }) => {
    const username = uniqueUsername("guestsaved")
    const email = `${username}@example.com`
    await createUser({ email, username, password })
    const user = await prisma.user.findUniqueOrThrow({ where: { email } })
    // Songs 2-14 are saved; the guest picks songs 1-13
    const pickTypes = ["OPENER", "OPENER", "ENCORE"] as const
    await prisma.submission.create({
      data: {
        userId: user.id,
        showId: show.id,
        picks: {
          create: songs.slice(1).map((song, i) => ({
            songId: song.id,
            pickType: pickTypes[i] ?? "REGULAR",
            openerSet: i < 2 ? i + 1 : null,
          })),
        },
      },
    })
    await pickSongs(page, 13)

    // The picker's own sign-in saves picks, so it's the one that could
    // overwrite them
    await page.getByRole("button", { name: /Submit/ }).click()
    await page.getByRole("button", { name: /Already have an account/ }).click()
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Password").fill(password)
    await page.getByRole("button", { name: "Sign In & Save Picks" }).click()
    await expect(page).toHaveURL(/\/picks/, { timeout: 10000 })

    await expect(page.getByText("All picks completed")).toBeVisible()
    const saved = await savedPicks(prisma, email)
    expect(saved.map((p) => p.songId)).not.toContain(songs[0].id)
  })

  test("picks for a show that locked or changed are dropped", async ({
    page,
    createUser,
    prisma,
  }) => {
    const username = uniqueUsername("guestlocked")
    const email = `${username}@example.com`
    await createUser({ email, username, password })
    await pickSongs(page, 1)

    await prisma.show.update({
      where: { id: show.id },
      data: { lockTime: new Date(Date.now() - 1000) },
    })
    await page.getByRole("link", { name: "Log In" }).click()
    await logIn(page, email)
    await expect(page.getByText("Picks Are Closed").first()).toBeVisible()

    // Another show becomes the current one
    const nextShow = await createShow(
      prisma,
      "Test Venue Guest Next Show",
      "1970-01-01T00:00:00.000Z"
    )
    try {
      await page.goto("/picks")
      await expect(page.getByText("Test Venue Guest Next Show")).toBeVisible()
      await expect(page.getByText("Complete your picks")).toBeVisible()
      await expect(remaining(page, 13)).toBeVisible()
    } finally {
      await prisma.show.delete({ where: { id: nextShow.id } })
    }
  })
})
