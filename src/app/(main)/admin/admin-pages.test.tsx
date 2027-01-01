// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, act, within } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`)
  }),
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND")
  }),
}))
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("next-auth/react", () => ({ useSession: vi.fn() }))
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/admin-usage", () => ({
  getUsageOverview: vi.fn(),
  getUserEngagementRows: vi.fn(),
  getShowParticipation: vi.fn(),
  getAchievementDistribution: vi.fn(),
  getDonutLeaderboard: vi.fn(),
  getStreakLeaderboard: vi.fn(),
}))

vi.mock("@/lib/tour-status", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/tour-status")>()),
  getTourOverviews: vi.fn(),
  getUpcomingTourWarnings: vi.fn(),
  getPodium: vi.fn(),
}))

import { useRouter } from "next/navigation"
import { useSession } from "next-auth/react"
import { toast } from "sonner"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import * as usage from "@/lib/admin-usage"
import * as tourStatus from "@/lib/tour-status"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import AdminHubPage from "./page"
import AdminCompleteShowsPage from "./complete-shows/page"
import CompleteShowsClient from "./complete-shows/CompleteShowsClient"
import RescoreShows, { rescoreMessage } from "./complete-shows/RescoreShows"
import AdminImpersonatePage from "./impersonate/page"
import ImpersonateClient from "./impersonate/ImpersonateClient"
import AdminShowsPage from "./shows/page"
import AdminToursPage from "./tours/page"
import ToursClient, { confirmMessage, type TourRow } from "./tours/ToursClient"
import { ShowLockOverrideForm } from "./shows/ShowLockOverrideForm"
import { ShowSetCountForm } from "./shows/ShowSetCountForm"
import AdminUsagePage from "./usage/page"
import { UsageOverview } from "./usage/UsageOverview"
import { UsageTables, formatLastLogin } from "./usage/UsageTables"

const db = prisma as unknown as PrismaMock
const authMock = vi.mocked(auth)
const refresh = vi.fn()
const fetchMock = vi.fn()
const originalLocation = window.location

const admin = {
  user: { id: "a1", isAdmin: true, isPrivateViewer: false },
} as never
const regular = {
  user: { id: "u1", isAdmin: false, isPrivateViewer: false },
} as never

function json(body: unknown, ok = true) {
  return { ok, json: async () => body }
}

beforeEach(() => {
  vi.clearAllMocks()
  resetPrismaMock(db)
  vi.mocked(useRouter).mockReturnValue({ refresh } as never)
  vi.mocked(useSession).mockReturnValue({ update: vi.fn() } as never)
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true)
  )
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.mocked(tourStatus.getUpcomingTourWarnings).mockResolvedValue([])
  vi.mocked(tourStatus.getTourOverviews).mockResolvedValue([])
  vi.mocked(tourStatus.getPodium).mockResolvedValue([])
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  Object.defineProperty(window, "location", {
    configurable: true,
    value: originalLocation,
  })
})

describe("admin page guards", () => {
  const pages: [string, () => Promise<unknown>][] = [
    ["complete-shows", AdminCompleteShowsPage],
    ["impersonate", AdminImpersonatePage],
    ["shows", AdminShowsPage],
    ["tours", AdminToursPage],
    ["usage", AdminUsagePage],
  ]

  it.each(pages)(
    "%s redirects anonymous users and 404s non-admins",
    async (_name, page) => {
      authMock.mockResolvedValueOnce(null as never)
      await expect(page()).rejects.toThrow("REDIRECT:/login")
      authMock.mockResolvedValueOnce(regular)
      await expect(page()).rejects.toThrow("NOT_FOUND")
    }
  )

  it("hub redirects anonymous users and 404s regular users", async () => {
    authMock.mockResolvedValueOnce(null as never)
    await expect(AdminHubPage()).rejects.toThrow("REDIRECT:/login")
    authMock.mockResolvedValueOnce(regular)
    await expect(AdminHubPage()).rejects.toThrow("NOT_FOUND")
  })

  it("hub lists admin tools, and only Submissions for the private viewer", async () => {
    authMock.mockResolvedValueOnce(admin)
    const { unmount } = render(await AdminHubPage())
    expect(screen.getByText("Feature Usage")).toBeInTheDocument()
    expect(screen.getByText("Impersonate User")).toBeInTheDocument()
    expect(screen.getByText("Tours").closest("a")).toHaveAttribute(
      "href",
      "/admin/tours"
    )
    expect(screen.queryByRole("alert")).toBeNull()
    expect(screen.queryByText("Submissions")).toBeNull()
    unmount()

    authMock.mockResolvedValueOnce({
      user: { id: "p1", isAdmin: false, isPrivateViewer: true },
    } as never)
    render(await AdminHubPage())
    expect(screen.getByText("Submissions").closest("a")).toHaveAttribute(
      "href",
      "/submissions"
    )
    expect(screen.queryByText("Feature Usage")).toBeNull()
  })

  it("lets an impersonating admin in", async () => {
    authMock.mockResolvedValueOnce({
      user: { id: "u1", isAdmin: false },
      impersonating: { originalIsAdmin: true },
    } as never)
    render(await AdminImpersonatePage())
    expect(
      screen.getByRole("heading", { name: "Impersonate User" })
    ).toBeInTheDocument()
  })
})

describe("complete shows", () => {
  const row = (overrides: Record<string, unknown> = {}) => ({
    id: "s1",
    venue: "MSG",
    city: "New York",
    state: "NY",
    showDate: "2025-07-04T00:00:00.000Z",
    lockTime: "2025-07-04T23:00:00.000Z",
    hasSetlist: true,
    hasEncore: false,
    lastSongAt: null,
    submissionCount: 1,
    ...overrides,
  })

  it("server page maps shows into rows", async () => {
    authMock.mockResolvedValue(admin)
    db.show.findMany.mockResolvedValueOnce([
      {
        id: "s1",
        venue: "MSG",
        city: "New York",
        state: "NY",
        showDate: new Date("2025-07-04T00:00:00Z"),
        lockTime: new Date("2025-07-04T23:00:00Z"),
        setlistJson: { songs: [{ set: "e" }] },
        lastSongAt: new Date("2025-07-05T03:00:00Z"),
        _count: { submissions: 2 },
      },
      {
        id: "s2",
        venue: "Dicks",
        city: null,
        state: null,
        showDate: new Date("2025-08-30T00:00:00Z"),
        lockTime: new Date(Date.now() + 60 * 60 * 1000),
        setlistJson: null,
        lastSongAt: null,
        _count: { submissions: 0 },
      },
    ])
    db.show.findMany.mockResolvedValueOnce([
      {
        id: "s3",
        venue: "Sphere",
        city: "Las Vegas",
        state: "NV",
        showDate: new Date("2025-07-01T00:00:00Z"),
        _count: { submissions: 3 },
      },
    ])
    render(await AdminCompleteShowsPage())
    expect(screen.getByText("MSG • New York, NY")).toBeInTheDocument()
    expect(screen.getByText("July 4, 2025 • 2 submissions")).toBeInTheDocument()
    expect(screen.getByText("Finalizing…")).toBeInTheDocument()
    expect(screen.getByText("Not started")).toBeInTheDocument()
    expect(
      screen.getByText("August 30, 2025 • 0 submissions")
    ).toBeInTheDocument()
    expect(screen.getByText("Sphere • Las Vegas, NV")).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: "Rescore" })).toHaveLength(1)
  })

  it("shows the venue's date to an admin a day ahead of it", () => {
    vi.stubEnv("TZ", "Pacific/Auckland")
    render(
      <CompleteShowsClient
        initialShows={[row({ showDate: "2025-12-28T00:00:00.000Z" })]}
      />
    )
    expect(screen.getByText(/December 28, 2025/)).toBeInTheDocument()
  })

  it("shows when each show becomes final and ticks every second", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2025-07-05T03:30:00Z"))
    render(
      <CompleteShowsClient
        initialShows={[
          row({ id: "a", venue: "Started" }),
          row({
            id: "b",
            venue: "Encore",
            hasEncore: true,
            lastSongAt: "2025-07-05T03:00:00Z",
          }),
          row({
            id: "c",
            venue: "Done",
            hasEncore: true,
            lastSongAt: "2025-07-05T02:00:00Z",
          }),
          row({
            id: "d",
            venue: "No encore",
            lastSongAt: "2025-07-05T03:00:00Z",
          }),
          row({
            id: "e",
            venue: "Cancelled",
            hasSetlist: false,
            lockTime: "2025-07-04T03:00:00Z",
          }),
        ]}
      />
    )
    expect(screen.getByText("Live")).toBeInTheDocument()
    expect(
      screen.getByText("Encore played — final in 30m 0s")
    ).toBeInTheDocument()
    expect(screen.getByText("Finalizing…")).toBeInTheDocument()
    expect(
      screen.getByText("Live — final in 2h 30m if no more songs")
    ).toBeInTheDocument()
    expect(screen.getByText("No setlist 24h after lock")).toBeInTheDocument()
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(
      screen.getByText("Encore played — final in 29m 59s")
    ).toBeInTheDocument()
  })

  it("finalizes a show after confirming", async () => {
    fetchMock.mockResolvedValue(json({ success: true }))
    render(<CompleteShowsClient initialShows={[row()]} />)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Finalize/ }))
    })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      showId: "s1",
    })
    expect(toast.success).toHaveBeenCalledWith("MSG is final")
    expect(refresh).toHaveBeenCalled()
    expect(
      screen.getByText(/No locked shows are waiting to become final/)
    ).toBeInTheDocument()
  })

  it("skips when not confirmed and reports failures", async () => {
    render(<CompleteShowsClient initialShows={[row()]} />)
    const click = () =>
      act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /Finalize/ }))
      })
    vi.mocked(confirm).mockReturnValueOnce(false)
    await click()
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock
      .mockResolvedValueOnce(
        json({ error: "No setlist data available yet" }, false)
      )
      .mockResolvedValueOnce(json({}, false))
      .mockRejectedValueOnce("weird")
    await click()
    expect(toast.error).toHaveBeenLastCalledWith(
      "No setlist data available yet"
    )
    await click()
    expect(toast.error).toHaveBeenLastCalledWith("Failed to finalize show")
    await click()
    expect(toast.error).toHaveBeenLastCalledWith("Failed to finalize show")
  })
})

describe("rescore final shows", () => {
  const show = {
    id: "s1",
    venue: "MSG",
    city: "New York",
    state: "NY",
    showDate: "2025-07-04T00:00:00.000Z",
    submissionCount: 1,
  }
  const click = () =>
    act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Rescore/ }))
    })

  it("rescores a show and says what changed", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ setlistChanged: true, totalsChanged: 2 })
    )
    render(<RescoreShows shows={[show]} />)
    expect(screen.getByText("MSG • New York, NY")).toBeInTheDocument()
    expect(screen.getByText("July 4, 2025 • 1 submission")).toBeInTheDocument()
    await click()
    expect(fetchMock.mock.calls[0][0]).toBe("/api/admin/rescore-show")
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      showId: "s1",
    })
    expect(toast.success).toHaveBeenCalledWith(
      "MSG rescored: 2 players' points changed"
    )
    expect(refresh).toHaveBeenCalled()
  })

  it("words each outcome", () => {
    expect(
      rescoreMessage("MSG", { setlistChanged: true, totalsChanged: 1 })
    ).toBe("MSG rescored: 1 player's points changed")
    expect(
      rescoreMessage("MSG", { setlistChanged: true, totalsChanged: 0 })
    ).toBe("MSG has a corrected setlist, but nobody's points changed")
    expect(
      rescoreMessage("MSG", { setlistChanged: false, totalsChanged: 0 })
    ).toBe("No changes: phish.net's setlist for MSG is the same")
  })

  it("skips when not confirmed and reports failures", async () => {
    render(<RescoreShows shows={[{ ...show, city: null, state: null }]} />)
    vi.mocked(confirm).mockReturnValueOnce(false)
    await click()
    expect(fetchMock).not.toHaveBeenCalled()

    fetchMock
      .mockResolvedValueOnce(json({ error: "No setlist" }, false))
      .mockResolvedValueOnce(json({}, false))
      .mockRejectedValueOnce("weird")
    await click()
    expect(toast.error).toHaveBeenLastCalledWith("No setlist")
    await click()
    expect(toast.error).toHaveBeenLastCalledWith("Failed to rescore show")
    await click()
    expect(toast.error).toHaveBeenLastCalledWith("Failed to rescore show")
  })

  it("says so when no show is final yet", () => {
    render(<RescoreShows shows={[]} />)
    expect(screen.getByText("No final shows yet.")).toBeInTheDocument()
  })
})

describe("impersonate", () => {
  const update = vi.fn()
  beforeEach(() => {
    vi.mocked(useSession).mockReturnValue({ update } as never)
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { href: "" },
    })
  })

  it("lists users and impersonates one, then reloads to /picks", async () => {
    update.mockResolvedValueOnce({ user: { id: "u3" } })
    fetchMock
      .mockResolvedValueOnce(
        json({
          users: [
            { id: "u2", username: "bob", email: "b@x.com", isAdmin: true },
            { id: "u3", username: "carol", email: "c@x.com", isAdmin: false },
          ],
        })
      )
      .mockResolvedValueOnce(
        json({
          impersonation: {
            originalUserId: "a1",
            originalUsername: "root",
            originalIsAdmin: true,
            targetUser: {
              id: "u3",
              username: "carol",
              email: "c@x.com",
              isAdmin: false,
            },
          },
        })
      )
    render(<ImpersonateClient />)
    expect(screen.getByRole("status")).toHaveTextContent("Loading users…")
    expect(await screen.findByText("(Admin)")).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByText("carol"))
    })
    expect(update).toHaveBeenCalledWith({
      impersonating: { targetUserId: "u3" },
    })
    expect(window.location.href).toBe("/picks")
  })

  it("shows an error and stays put when the server refuses the switch", async () => {
    update.mockResolvedValueOnce({ user: { id: "a1" } })
    fetchMock
      .mockResolvedValueOnce(
        json({
          users: [
            { id: "u3", username: "carol", email: "c@x.com", isAdmin: false },
          ],
        })
      )
      .mockResolvedValueOnce(
        json({
          impersonation: {
            originalUserId: "a1",
            originalUsername: "root",
            originalIsAdmin: true,
            targetUser: {
              id: "u3",
              username: "carol",
              email: "c@x.com",
              isAdmin: false,
            },
          },
        })
      )
    render(<ImpersonateClient />)
    const carol = await screen.findByText("carol")
    await act(async () => {
      fireEvent.click(carol)
    })
    expect(toast.error).toHaveBeenCalled()
    expect(window.location.href).toBe("")
  })

  it("handles empty, failed, and thrown user loads", async () => {
    fetchMock.mockResolvedValueOnce(json({}, false))
    const { unmount } = render(<ImpersonateClient />)
    expect(await screen.findByText("No users found")).toBeInTheDocument()
    unmount()
    fetchMock.mockRejectedValueOnce(new Error("offline"))
    render(<ImpersonateClient />)
    expect(await screen.findByText("No users found")).toBeInTheDocument()
  })

  it("shows an error when impersonation fails", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({
          users: [
            { id: "u2", username: "bob", email: "b@x.com", isAdmin: false },
          ],
        })
      )
      .mockResolvedValueOnce(json({}, false))
    render(<ImpersonateClient />)
    const bob = await screen.findByText("bob")
    await act(async () => {
      fireEvent.click(bob)
    })
    expect(toast.error).toHaveBeenCalled()
    expect(screen.getByText("bob").closest("button")).toBeEnabled()
  })
})

describe("show lock overrides", () => {
  const show = {
    id: "s1",
    showDate: "2025-07-04T00:00:00.000Z",
    venue: "MSG",
    city: "New York",
    state: "NY",
    timezone: "America/New_York",
    lockTime: "2025-07-04T23:00:00.000Z",
    lockTimeOverride: null as string | null,
  }

  it("server page lists upcoming shows with a timezone fallback", async () => {
    authMock.mockResolvedValue(admin)
    db.show.findMany.mockResolvedValueOnce([])
    const { unmount } = render(await AdminShowsPage())
    expect(screen.getByText("No upcoming shows.")).toBeInTheDocument()
    unmount()

    db.show.findMany.mockResolvedValueOnce([
      {
        id: "s1",
        showDate: new Date("2025-07-04T00:00:00Z"),
        venue: "Red Rocks",
        city: null,
        state: "CO",
        timezone: null,
        lockTime: new Date("2025-07-05T01:00:00Z"),
        lockTimeOverride: null,
        setCount: 2,
        submissions: [],
      },
      {
        id: "s2",
        showDate: new Date("2025-07-05T00:00:00Z"),
        venue: "MSG",
        city: "New York",
        state: "NY",
        timezone: "America/New_York",
        lockTime: new Date("2025-07-05T23:00:00Z"),
        lockTimeOverride: new Date("2025-07-05T23:00:00Z"),
        setCount: 2,
        // Picked as a one-set show before it was raised to two sets
        submissions: [
          {
            picks: [
              { pickType: "OPENER", openerSet: 1 },
              { pickType: "ENCORE", openerSet: null },
              ...Array.from({ length: 11 }, () => ({
                pickType: "REGULAR",
                openerSet: null,
              })),
            ],
          },
        ],
      },
    ])
    render(await AdminShowsPage())
    expect(screen.getByText(/Locks at 7:00 PM MT/)).toBeInTheDocument()
    expect(screen.getByText(/1 submission needs updating/)).toBeInTheDocument()
    expect(screen.getByLabelText("Lock time (MT)")).toHaveValue("19:00")
    expect(screen.getByText("(manual override)")).toBeInTheDocument()
  })

  it("saves a new lock time in the venue timezone", async () => {
    fetchMock.mockResolvedValue(
      json({ show: { lockTime: "2025-07-05T00:30:00.000Z" } })
    )
    render(<ShowLockOverrideForm show={show} />)
    expect(screen.getByText(/Locks at 7:00 PM ET/)).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull()
    fireEvent.change(screen.getByLabelText("Lock time (ET)"), {
      target: { value: "20:30" },
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save" }))
    })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      showId: "s1",
      lockTime: "2025-07-05T00:30:00.000Z",
    })
    expect(screen.getByLabelText("Lock time (ET)")).toHaveValue("20:30")
    expect(refresh).toHaveBeenCalled()
  })

  it("clears an override", async () => {
    fetchMock.mockResolvedValue(
      json({ show: { lockTime: "2025-07-04T23:00:00.000Z" } })
    )
    render(
      <ShowLockOverrideForm
        show={{ ...show, lockTimeOverride: show.lockTime }}
      />
    )
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Clear" }))
    })
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      showId: "s1",
      lockTime: null,
    })
    expect(refresh).toHaveBeenCalled()
  })

  it.each([
    ["Save", json({ error: "Show not found" }, false), "Show not found"],
    ["Save", json({}, false), "Failed to set lock time"],
    ["Clear", json({ error: "Nope" }, false), "Nope"],
    ["Clear", json({}, false), "Failed to clear lock time override"],
  ])("%s shows errors", async (button, response, message) => {
    fetchMock.mockResolvedValue(response)
    render(
      <ShowLockOverrideForm
        show={{ ...show, lockTimeOverride: show.lockTime }}
      />
    )
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: button }))
    })
    expect(screen.getByText(message)).toBeInTheDocument()
  })

  it.each(["Save", "Clear"])(
    "%s reports non-Error failures",
    async (button) => {
      fetchMock.mockRejectedValue("weird")
      render(
        <ShowLockOverrideForm
          show={{ ...show, lockTimeOverride: show.lockTime }}
        />
      )
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: button }))
      })
      expect(
        screen.getByText(
          button === "Save"
            ? "Failed to set lock time"
            : "Failed to clear lock time override"
        )
      ).toBeInTheDocument()
    }
  )
})

describe("usage", () => {
  const overview = {
    totalUsers: 3,
    verifiedUsers: 2,
    emailOptInUsers: 1,
    emailOptInPct: 33,
    pushEnabledUsers: 1,
    pushEnabledPct: 33,
    donutPlayers: 1,
    donutPlayersPct: 33,
    totalSubmissions: 5,
    recentLoginDays: 30,
    recentLoginUsers: 2,
    recentLoginPct: 67,
    recentLoginSince: "2026-11-01T00:00:00.000Z",
  }
  const userRow = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    username: id,
    email: `${id}@x.com`,
    signupDate: "2025-01-01T00:00:00.000Z",
    lastLoginAt: null,
    emailVerified: true,
    isAdmin: false,
    emailOptIn: false,
    pushCount: 0,
    submissionCount: 1,
    lastSubmissionDate: null,
    donutScore: null,
    achievementCount: 0,
    ...overrides,
  })
  const engagementRows = [
    userRow("alice", {
      emailOptIn: true,
      isAdmin: true,
      lastSubmissionDate: "2025-07-04T00:00:00.000Z",
      lastLoginAt: "2026-11-10T21:05:00.000Z",
    }),
    userRow("bob", {
      pushCount: 2,
      donutScore: 30,
      lastLoginAt: "2026-11-01T00:00:00.000Z",
    }),
    // Logged in before the window opened, so not a recent login
    userRow("carol", {
      emailVerified: false,
      lastLoginAt: "2026-10-31T23:59:59.000Z",
    }),
  ]

  it("server page loads every dataset", async () => {
    authMock.mockResolvedValue(admin)
    vi.mocked(usage.getUsageOverview).mockResolvedValue(overview)
    vi.mocked(usage.getUserEngagementRows).mockResolvedValue(
      engagementRows as never
    )
    vi.mocked(usage.getShowParticipation).mockResolvedValue([])
    vi.mocked(usage.getAchievementDistribution).mockResolvedValue([])
    vi.mocked(usage.getDonutLeaderboard).mockResolvedValue([])
    vi.mocked(usage.getStreakLeaderboard).mockResolvedValue([])
    render(await AdminUsagePage())
    expect(
      screen.getByRole("heading", { name: "Feature Usage" })
    ).toBeInTheDocument()
    expect(screen.getAllByText("1 (33%)")).toHaveLength(3)
  })

  it.each([
    ["Total Users", "Total Users", 3],
    ["Verified", "Verified Users", 2],
    ["Logged In (30d)", "Recent Logins", 2],
    ["Total Submissions", "Submissions by User", 3],
    ["Donut Players", "Donut Catch Players", 1],
    ["Email Reminders On", "Email Reminders On", 1],
    ["Push Enabled", "Push Notifications On", 1],
  ])("the %s tile opens a filtered user list", (tile, title, count) => {
    render(
      <UsageOverview
        overview={overview}
        engagementRows={engagementRows as never}
      />
    )
    fireEvent.click(
      screen.getByText(tile, { selector: "p" }).closest("button")!
    )
    const dialog = screen.getByRole("dialog")
    expect(
      within(dialog).getByRole("heading", { name: title })
    ).toBeInTheDocument()
    expect(
      within(dialog).getByText(`${count} user${count === 1 ? "" : "s"}`)
    ).toBeInTheDocument()
  })

  it("closes via the button, the backdrop, or Escape but not inner clicks", () => {
    render(
      <UsageOverview
        overview={overview}
        engagementRows={engagementRows as never}
      />
    )
    const open = () =>
      fireEvent.click(
        screen.getByText("Total Users", { selector: "p" }).closest("button")!
      )
    open()
    fireEvent.click(screen.getByRole("dialog"))
    expect(screen.getByRole("dialog")).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(screen.queryByRole("dialog")).toBeNull()
    open()
    fireEvent.click(screen.getByRole("dialog").parentElement!)
    expect(screen.queryByRole("dialog")).toBeNull()
    open()
    fireEvent.keyDown(document, { key: "Escape" })
    expect(screen.queryByRole("dialog")).toBeNull()
    // Submissions list renders "—" for users without a last submission
    fireEvent.click(
      screen
        .getByText("Total Submissions", { selector: "p" })
        .closest("button")!
    )
    expect(
      within(screen.getByRole("dialog")).getByText("2025-07-04")
    ).toBeInTheDocument()
  })

  it("renders tables, searches users, and collapses sections", () => {
    render(
      <UsageTables
        engagementRows={engagementRows as never}
        showRows={[
          {
            id: "s1",
            showDate: "2025-07-04T00:00:00.000Z",
            venue: "MSG",
            tourName: null,
            isComplete: true,
            submissionCount: 2,
            participationPct: 67,
          },
        ]}
        achievementRows={[
          {
            id: "a",
            slug: "a",
            name: "Jackpot",
            category: "PICKS",
            icon: "🐈",
            earnedCount: 1,
          },
        ]}
        donutRows={[
          {
            userId: "bob",
            username: "bob",
            score: 30,
            achievedAt: "2025-07-01T00:00:00.000Z",
          },
        ]}
        streakRows={[
          {
            userId: "alice",
            username: "alice",
            currentStreak: 3,
            bestStreak: 5,
          },
        ]}
      />
    )
    expect(screen.getByText("67%")).toBeInTheDocument()
    expect(screen.getByText("🐈")).toBeInTheDocument()
    expect(screen.getByText("2025-07-01")).toBeInTheDocument()
    expect(screen.getByText("2026-11-10 21:05 UTC")).toBeInTheDocument()
    expect(screen.getByText("Last Login")).toBeInTheDocument()

    const search = screen.getByRole("searchbox", { name: "Search users" })
    fireEvent.change(search, { target: { value: "BOB@" } })
    expect(screen.getAllByText("bob").length).toBeGreaterThan(0)
    expect(screen.queryByText("carol")).toBeNull()
    fireEvent.change(search, { target: { value: "zzz" } })
    expect(screen.getByText("No users match your search.")).toBeInTheDocument()

    const header = screen.getByRole("button", { name: /Show Participation/ })
    fireEvent.click(header)
    expect(header).toHaveAttribute("aria-expanded", "false")
    fireEvent.keyDown(header, { key: "Enter" })
    expect(header).toHaveAttribute("aria-expanded", "true")
    fireEvent.keyDown(header, { key: " " })
    expect(header).toHaveAttribute("aria-expanded", "false")
    fireEvent.keyDown(header, { key: "a" })
    expect(header).toHaveAttribute("aria-expanded", "false")
  })

  it("formats last login times, with a dash when none is recorded", () => {
    expect(formatLastLogin("2026-11-10T21:05:30.000Z")).toBe(
      "2026-11-10 21:05 UTC"
    )
    expect(formatLastLogin(null)).toBe("—")
  })

  it("shows the no-users message without a search", () => {
    render(
      <UsageTables
        engagementRows={[]}
        showRows={[]}
        achievementRows={[]}
        donutRows={[]}
        streakRows={[]}
      />
    )
    expect(screen.getByText("No users yet.")).toBeInTheDocument()
  })
})

describe("show set count form", () => {
  const props = {
    showId: "s1",
    setCount: 2,
    submissionCount: 0,
    submissionsNeedingUpdate: 0,
    isLocked: false,
  }
  const select = () => screen.getByLabelText("Sets")
  const save = () => screen.getByRole("button", { name: "Save sets" })

  it("describes the show and saves a new set count", async () => {
    fetchMock.mockResolvedValue(json({ success: true }))
    render(<ShowSetCountForm {...props} />)
    expect(
      screen.getByText(
        /2 sets — 2 openers, 1 encore, 10 regular \(19 pts max\)/
      )
    ).toBeInTheDocument()
    expect(save()).toBeDisabled()

    fireEvent.change(select(), { target: { value: "1" } })
    await act(async () => {
      fireEvent.click(save())
    })
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/admin/set-show-set-count",
      expect.objectContaining({ method: "POST" })
    )
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      showId: "s1",
      setCount: 1,
    })
    expect(refresh).toHaveBeenCalled()
  })

  it("only offers raising once someone has picked, and warns about it", () => {
    render(
      <ShowSetCountForm
        {...props}
        submissionCount={3}
        submissionsNeedingUpdate={2}
      />
    )
    expect(
      screen.getByText(/3 submissions in — the set count can only go up/)
    ).toBeInTheDocument()
    expect(
      screen.getByText(/2 submissions need updating for the new set openers/)
    ).toBeInTheDocument()
    expect(screen.getByRole("option", { name: "1" })).toBeDisabled()
    expect(screen.getByRole("option", { name: "3" })).not.toBeDisabled()

    fireEvent.change(select(), { target: { value: "3" } })
    expect(
      screen.getByText(
        /asks everyone who already picked to add the new set opener;/
      )
    ).toBeInTheDocument()
  })

  it("shows the server's error", async () => {
    fetchMock.mockResolvedValue(
      json({ error: "Picks have already locked for this show" }, false)
    )
    render(<ShowSetCountForm {...props} />)
    fireEvent.change(select(), { target: { value: "3" } })
    await act(async () => {
      fireEvent.click(save())
    })
    expect(
      screen.getByText("Picks have already locked for this show")
    ).toBeInTheDocument()
    expect(refresh).not.toHaveBeenCalled()
  })

  it("hides the controls once picks have locked", () => {
    render(<ShowSetCountForm {...props} isLocked />)
    expect(
      screen.getByText(/the set count can no longer change/)
    ).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Save sets" })).toBeNull()
  })
})

describe("tours", () => {
  const summary = (
    overrides: Partial<tourStatus.TourOverview>
  ): tourStatus.TourOverview => ({
    id: "t",
    name: "Tour",
    status: "ACTIVE",
    startDate: new Date("2026-06-01T00:00:00Z"),
    endDate: new Date("2026-06-30T00:00:00Z"),
    showCount: 3,
    finalShowCount: 3,
    playerCount: 4,
    action: "complete",
    blocker: null,
    ...overrides,
  })

  const row = (overrides: Partial<TourRow> = {}): TourRow => ({
    id: "t1",
    name: "Summer Tour",
    status: "ACTIVE",
    startDate: "2026-06-01T00:00:00.000Z",
    endDate: "2026-06-30T00:00:00.000Z",
    showCount: 3,
    finalShowCount: 3,
    playerCount: 4,
    action: "complete",
    blocker: null,
    podium: [
      { username: "alice", rank: 1, totalPoints: 40 },
      { username: "bob", rank: 1, totalPoints: 40 },
      { username: "cara", rank: 3, totalPoints: 30 },
    ],
    ...overrides,
  })

  it("hub warns about an upcoming tour whose show locks soon", async () => {
    vi.mocked(tourStatus.getUpcomingTourWarnings).mockResolvedValue([
      {
        id: "f",
        name: "Fall Tour",
        lockTime: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000),
      },
    ])
    authMock.mockResolvedValueOnce(admin)
    render(await AdminHubPage())
    const alert = screen.getByRole("alert")
    expect(alert).toHaveTextContent("Fall Tour is still upcoming")
    expect(alert).toHaveTextContent("locks in 2 days")
    expect(within(alert).getByText("Go to Tours")).toHaveAttribute(
      "href",
      "/admin/tours"
    )
  })

  it("lists each tour with its next step, blocked where it can't be taken", async () => {
    vi.mocked(tourStatus.getTourOverviews).mockResolvedValue([
      summary({
        id: "old",
        name: "Spring Tour",
        status: "CLOSED",
        action: null,
      }),
      summary({
        id: "now",
        name: "Summer Tour",
        finalShowCount: 1,
        blocker: "2 shows not final yet",
      }),
      summary({
        id: "next",
        name: "Fall Tour",
        status: "FUTURE",
        finalShowCount: 0,
        playerCount: 0,
        endDate: null,
        action: "activate",
        blocker: "Summer Tour is active; complete it first",
      }),
    ])
    vi.mocked(tourStatus.getUpcomingTourWarnings).mockResolvedValue([
      {
        id: "next",
        name: "Fall Tour",
        lockTime: new Date(Date.now() - 60_000),
      },
    ])
    authMock.mockResolvedValueOnce(admin)
    render(await AdminToursPage())

    expect(screen.getByRole("alert")).toHaveTextContent("a show locked")
    // The warning on this page doesn't link to itself
    expect(screen.queryByText("Go to Tours")).toBeNull()

    expect(screen.getByText("2 shows not final yet")).toBeInTheDocument()
    expect(screen.getByText("Finalize Shows")).toHaveAttribute(
      "href",
      "/admin/complete-shows"
    )
    expect(screen.getByRole("button", { name: "Complete" })).toBeDisabled()
    expect(
      screen.getByText("Summer Tour is active; complete it first")
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Activate" })).toBeDisabled()
    expect(
      screen.getByText("1/3 shows final • 4 players", { exact: false })
    ).toBeInTheDocument()
    expect(screen.getByText("Spring Tour")).toHaveAttribute(
      "href",
      "/leaderboard/old"
    )
    // A blocked complete doesn't need its podium
    expect(tourStatus.getPodium).not.toHaveBeenCalled()
  })

  it("loads the podium for a tour ready to complete", async () => {
    vi.mocked(tourStatus.getTourOverviews).mockResolvedValue([
      summary({ id: "now", playerCount: 1 }),
    ])
    vi.mocked(tourStatus.getPodium).mockResolvedValue([
      {
        userId: "u",
        username: "alice",
        rank: 1,
        totalPoints: 12,
        showsPlayed: 3,
        avgPoints: 4,
      },
    ])
    authMock.mockResolvedValueOnce(admin)
    render(await AdminToursPage())

    expect(tourStatus.getPodium).toHaveBeenCalledWith("now")
    expect(screen.getByRole("button", { name: "Complete" })).toBeEnabled()
    expect(screen.getByText(/1 player$/)).toBeInTheDocument()
  })

  it("with no active tour, lets the next tour activate behind the completed one", async () => {
    vi.mocked(tourStatus.getTourOverviews).mockResolvedValue([
      summary({
        id: "done",
        name: "Fall Tour",
        status: "COMPLETED",
        action: "close",
      }),
      summary({
        id: "next",
        name: "NYE Run",
        status: "FUTURE",
        finalShowCount: 0,
        playerCount: 0,
        action: "activate",
      }),
    ])
    authMock.mockResolvedValueOnce(admin)
    vi.mocked(confirm).mockReturnValueOnce(false)
    render(await AdminToursPage())

    expect(screen.getByRole("button", { name: "Close" })).toBeEnabled()
    fireEvent.click(screen.getByRole("button", { name: "Activate" }))
    expect(vi.mocked(confirm).mock.calls[0][0]).toContain(
      "once its first show locks or you close Fall Tour"
    )
  })

  it("shows tour dates as they are at the venue to an admin a day ahead", () => {
    vi.stubEnv("TZ", "Pacific/Auckland")
    render(
      <ToursClient
        tours={[
          row({
            startDate: "2025-12-28T00:00:00.000Z",
            endDate: "2025-12-31T00:00:00.000Z",
          }),
        ]}
        activeTourName={null}
        completedTourName={null}
      />
    )
    expect(screen.getByText(/Dec 28, 2025 – Dec 31, 2025/)).toBeInTheDocument()
  })

  it("says so when no tour is upcoming or active", () => {
    render(
      <ToursClient tours={[]} activeTourName={null} completedTourName={null} />
    )
    expect(screen.getByText(/No upcoming or active tours/)).toBeInTheDocument()
  })

  it("completes a tour after confirming, then refreshes", async () => {
    fetchMock.mockResolvedValue(
      json({ success: true, tour: { status: "COMPLETED" } })
    )
    render(
      <ToursClient
        tours={[row()]}
        activeTourName="Summer Tour"
        completedTourName={null}
      />
    )
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Complete" }))
    })

    expect(vi.mocked(confirm).mock.calls[0][0]).toContain("alice (40 pts)")
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/tour-status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ tourId: "t1", action: "complete" }),
    })
    expect(toast.success).toHaveBeenCalledWith("Summer Tour is completed")
    expect(refresh).toHaveBeenCalled()
  })

  it("does nothing when the confirm is cancelled", async () => {
    vi.mocked(confirm).mockReturnValueOnce(false)
    render(
      <ToursClient
        tours={[row({ status: "COMPLETED", action: "close" })]}
        activeTourName={null}
        completedTourName="Summer Tour"
      />
    )
    fireEvent.click(screen.getByRole("button", { name: "Close" }))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("shows the server's reason when a step fails", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: "Fall Tour is active; complete it first" }, false)
    )
    render(
      <ToursClient
        tours={[row({ status: "FUTURE", action: "activate", podium: [] })]}
        activeTourName={null}
        completedTourName={null}
      />
    )
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Activate" }))
    })
    expect(toast.error).toHaveBeenCalledWith(
      "Fall Tour is active; complete it first"
    )
    expect(refresh).not.toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce(json({}, false))
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Activate" }))
    })
    expect(toast.error).toHaveBeenLastCalledWith("Failed to change tour status")

    fetchMock.mockRejectedValueOnce("offline")
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Activate" }))
    })
    expect(toast.error).toHaveBeenLastCalledWith("Failed to change tour status")
  })

  it("syncs from phish.net and refreshes", async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        totalToursCreated: 1,
        totalShowsCreated: 12,
        totalShowsUpdated: 2,
      })
    )
    render(
      <ToursClient tours={[]} activeTourName={null} completedTourName={null} />
    )
    await act(async () => {
      fireEvent.click(screen.getByText("Sync from phish.net"))
    })
    expect(fetchMock).toHaveBeenCalledWith("/api/admin/sync-tours", {
      method: "POST",
    })
    expect(toast.success).toHaveBeenCalledWith(
      "Synced: 1 new tours, 12 new shows, 2 shows updated"
    )
    expect(refresh).toHaveBeenCalled()

    fetchMock.mockResolvedValueOnce(json({ error: "phish.net down" }, false))
    await act(async () => {
      fireEvent.click(screen.getByText("Sync from phish.net"))
    })
    expect(toast.error).toHaveBeenCalledWith("phish.net down")

    fetchMock.mockResolvedValueOnce(json({}, false))
    await act(async () => {
      fireEvent.click(screen.getByText("Sync from phish.net"))
    })
    expect(toast.error).toHaveBeenLastCalledWith("Failed to sync tours")

    fetchMock.mockRejectedValueOnce("offline")
    await act(async () => {
      fireEvent.click(screen.getByText("Sync from phish.net"))
    })
    expect(toast.error).toHaveBeenLastCalledWith("Failed to sync tours")
  })

  describe("confirmMessage", () => {
    const names = { activeTourName: null, completedTourName: null }

    it("activating says when the tour reaches the leaderboard", () => {
      expect(confirmMessage(row(), "activate", names)).toContain(
        "It goes on the main leaderboard now."
      )
      expect(
        confirmMessage(row(), "activate", {
          ...names,
          completedTourName: "Spring Tour",
        })
      ).toContain("once its first show locks or you close Spring Tour")
    })

    it("completing lists every podium player and their place", () => {
      const message = confirmMessage(row(), "complete", names)
      expect(message).toContain("1st: alice (40 pts)")
      expect(message).toContain("1st: bob (40 pts)")
      expect(message).toContain("3rd: cara (30 pts)")
      expect(message).toContain("can't be undone")
    })

    it("closing says where the leaderboard goes next", () => {
      expect(
        confirmMessage(row(), "close", {
          ...names,
          activeTourName: "Fall Tour",
        })
      ).toContain("moves on to Fall Tour")
      expect(confirmMessage(row(), "close", names)).toContain(
        "the main leaderboard will be empty"
      )
    })
  })
})
