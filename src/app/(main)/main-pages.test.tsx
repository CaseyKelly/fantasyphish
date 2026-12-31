// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ push: vi.fn(), refresh: vi.fn() })),
  usePathname: vi.fn(() => "/picks"),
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
vi.mock("next-auth/react", () => ({
  useSession: vi.fn(() => ({ data: null, status: "loading" })),
  signOut: vi.fn(),
}))
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/phishnet", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/phishnet")>()),
  getSetlist: vi.fn(),
}))
vi.mock("@/lib/streaks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/streaks")>()),
  getStreaksForUsers: vi.fn(),
}))
vi.mock("@/lib/private-access", () => ({
  isPrivateViewerOwner: (email?: string | null) => email === "owner@x.com",
}))
vi.mock("@/components/SongPicker", () => ({
  SongPicker: (props: Record<string, unknown>) => (
    <pre data-testid="song-picker">{JSON.stringify(props)}</pre>
  ),
}))
vi.mock("@/components/NotificationSettings", () => ({
  NotificationSettings: (props: Record<string, unknown>) => (
    <div data-testid="notification-settings">{JSON.stringify(props)}</div>
  ),
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { getStreaksForUsers } from "@/lib/streaks"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { routeParams } from "@/test-utils/request"
import MainLayout from "./layout"
import PicksLayout from "./picks/layout"
import PicksPage from "./picks/page"
import PickPage, {
  generateMetadata as pickMetadata,
} from "./pick/[showId]/page"
import ProfilePage from "./profile/page"
import UserProfilePage, {
  generateMetadata as userMetadata,
} from "./user/[username]/page"
import SubmissionsPage from "./submissions/page"
import ResultsPage from "./results/page"

const db = prisma as unknown as PrismaMock
const authMock = vi.mocked(auth)
const fetchMock = vi.fn()

function session(user: Record<string, unknown> = {}) {
  return {
    user: { id: "u1", username: "alice", email: "a@x.com", ...user },
  } as never
}

function pickerProps() {
  return JSON.parse(screen.getByTestId("song-picker").textContent!)
}

beforeEach(() => {
  vi.clearAllMocks()
  resetPrismaMock(db)
  db.show.findMany.mockResolvedValue([])
  db.song.findMany.mockResolvedValue([])
  vi.stubGlobal("fetch", fetchMock)
  fetchMock.mockReturnValue(new Promise(() => {}))
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("layouts", () => {
  it("main layout adds the impersonation banner and feedback only when signed in", async () => {
    authMock.mockResolvedValueOnce(session())
    const { unmount } = render(await MainLayout({ children: <p>page</p> }))
    expect(screen.getByText("page")).toBeInTheDocument()
    expect(screen.getByText("Skip to main content")).toHaveAttribute(
      "href",
      "#main-content"
    )
    expect(screen.getByText("Email Chalupa")).toBeInTheDocument()
    // The menu goes by the server's session until the browser has its own
    expect(screen.queryByText("Log In")).toBeNull()
    unmount()

    authMock.mockResolvedValueOnce(null as never)
    render(await MainLayout({ children: <p>page</p> }))
    expect(screen.queryByText("Email Chalupa")).toBeNull()
    expect(screen.getByText("Log In")).toBeInTheDocument()
  })

  it("picks layout passes children through", () => {
    render(
      <PicksLayout>
        <p>child</p>
      </PicksLayout>
    )
    expect(screen.getByText("child")).toBeInTheDocument()
  })
})

describe("/picks", () => {
  const show = {
    id: "s1",
    venue: "MSG",
    city: "New York",
    state: "NY",
    showDate: new Date("2030-12-30T00:00:00Z"),
    timezone: "America/New_York",
    lockTime: new Date("2030-12-31T00:00:00Z"),
    setlistJson: null,
    isComplete: false,
    setCount: 3,
    tour: {
      id: "t",
      name: "NYE Run",
      startDate: new Date("2030-12-28T00:00:00Z"),
      endDate: null,
    },
    submissions: [] as unknown[],
  }

  it("requires a session", async () => {
    authMock.mockResolvedValue(null as never)
    await expect(PicksPage()).rejects.toThrow("REDIRECT:/login")
  })

  it("hands the current show, with its set count, to the song picker", async () => {
    authMock.mockResolvedValue(session())
    db.show.findFirst.mockResolvedValue(show)
    db.show.findUnique.mockResolvedValue(show)
    db.song.findMany.mockResolvedValue([{ id: "song-1", name: "Tweezer" }])
    db.user.findUnique.mockResolvedValue(null)

    render(await PicksPage())

    // The current show: not final, earliest first
    const query = db.show.findFirst.mock.calls[0][0]
    expect(query.where).toMatchObject({ isComplete: false })
    expect(query.orderBy).toEqual([{ showDate: "asc" }, { lockTime: "asc" }])
    expect(db.show.findUnique.mock.calls[0][0].where).toEqual({ id: "s1" })

    const props = pickerProps()
    expect(props.show).toMatchObject({ id: "s1", setCount: 3 })
    expect(props.songs).toEqual([
      { id: "song-1", name: "Tweezer", playedThisRun: false },
    ])
    expect(props.show.status).toBe("open")
    expect(props.show.tour.name).toBe("NYE Run")
    expect(screen.getByText("your profile")).toHaveAttribute(
      "href",
      "/user/alice"
    )
  })

  it("hands over a live show as live", async () => {
    authMock.mockResolvedValue(session())
    const live = {
      ...show,
      tour: null,
      lockTime: new Date(Date.now() - 60_000),
      setlistJson: { songs: [{ song: "Tweezer", set: "1", position: 1 }] },
    }
    db.show.findFirst.mockResolvedValue(live)
    db.show.findUnique.mockResolvedValue(live)
    db.song.findMany.mockResolvedValue([])
    db.user.findUnique.mockResolvedValue({
      emailPickReminders: true,
      _count: { pushSubscriptions: 0 },
    })

    render(await PicksPage())

    expect(pickerProps().show.status).toBe("live")
    expect(screen.queryByText("your profile")).toBeNull()
  })

  it("says picks are opening soon when there's no current show", async () => {
    authMock.mockResolvedValue(session())
    db.show.findFirst.mockResolvedValue(null)
    render(await PicksPage())
    expect(screen.getByText("Picks Opening Soon!")).toBeInTheDocument()
    expect(db.show.findUnique).not.toHaveBeenCalled()
  })
})

describe("/pick/[showId]", () => {
  const show = {
    id: "s1",
    venue: "MSG",
    city: "New York",
    state: "NY",
    showDate: new Date("2025-07-04T00:00:00Z"),
    timezone: "America/New_York",
    lockTime: new Date("2025-07-04T23:00:00Z"),
    setlistJson: null,
    isComplete: false,
    submissions: [] as unknown[],
  }

  it("builds metadata", async () => {
    db.show.findUnique.mockResolvedValueOnce({
      ...show,
      tour: { name: "Summer" },
    })
    const meta = await pickMetadata(routeParams({ showId: "s1" }))
    expect(meta.title).toBe("Make Picks for Phish at MSG - New York, NY")
    expect(meta.description).toContain("Part of the Summer.")
    db.show.findUnique.mockResolvedValueOnce({ ...show, tour: null })
    expect(
      (await pickMetadata(routeParams({ showId: "s1" }))).description
    ).not.toContain("Part of")
    db.show.findUnique.mockResolvedValueOnce(null)
    expect((await pickMetadata(routeParams({ showId: "x" }))).title).toBe(
      "Show Not Found"
    )
  })

  it("requires a session and an existing show", async () => {
    authMock.mockResolvedValue(null as never)
    await expect(PickPage(routeParams({ showId: "s1" }))).rejects.toThrow(
      "REDIRECT:/login"
    )
    authMock.mockResolvedValue(session())
    db.show.findUnique.mockResolvedValue(null)
    await expect(PickPage(routeParams({ showId: "x" }))).rejects.toThrow(
      "NOT_FOUND"
    )
  })

  it("renders the picker with existing picks and no reminder nudge", async () => {
    authMock.mockResolvedValue(session())
    db.show.findUnique.mockResolvedValue({
      ...show,
      submissions: [
        {
          totalPoints: 4,
          picks: [
            {
              id: "p1",
              songId: "a",
              song: { name: "Tweezer" },
              pickType: "OPENER",
              openerSet: 1,
              wasPlayed: true,
              pointsEarned: 3,
            },
          ],
        },
      ],
    })
    db.song.findMany.mockResolvedValue([{ id: "a", name: "Tweezer" }])
    db.user.findUnique.mockResolvedValue({
      emailPickReminders: true,
      _count: { pushSubscriptions: 0 },
    })

    render(await PickPage(routeParams({ showId: "s1" })))

    const props = pickerProps()
    expect(props.show.status).toBe("locked")
    expect(props.existingPicks).toEqual([
      { songId: "a", songName: "Tweezer", pickType: "OPENER", openerSet: 1 },
    ])
    expect(props.pickView).toMatchObject({
      openers: [{ id: "p1", outcome: "slotHit", points: 3 }],
      totalPoints: 4,
    })
    expect(props.show.showDate).toBe("2025-07-04T00:00:00.000Z")
    expect(screen.queryByText("your profile")).toBeNull()
  })

  it("nudges users without notifications toward their profile", async () => {
    authMock.mockResolvedValue(session())
    db.show.findUnique.mockResolvedValue({ ...show, city: null, state: null })
    db.song.findMany.mockResolvedValue([])
    db.user.findUnique.mockResolvedValue(null)
    render(await PickPage(routeParams({ showId: "s1" })))
    expect(screen.getByText("your profile")).toHaveAttribute(
      "href",
      "/user/alice"
    )
    expect(pickerProps().show.city).toBe("")
    expect(pickerProps().existingPicks).toBeUndefined()
  })

  it("treats push subscriptions as notifications enabled", async () => {
    authMock.mockResolvedValue(session())
    db.show.findUnique.mockResolvedValue(show)
    db.song.findMany.mockResolvedValue([])
    db.user.findUnique.mockResolvedValue({
      emailPickReminders: false,
      _count: { pushSubscriptions: 1 },
    })
    render(await PickPage(routeParams({ showId: "s1" })))
    expect(screen.queryByText("your profile")).toBeNull()
  })
})

describe("/profile", () => {
  it("redirects to login or to the user's public profile", async () => {
    authMock.mockResolvedValueOnce(null as never)
    await expect(ProfilePage()).rejects.toThrow("REDIRECT:/login")

    authMock.mockResolvedValue(session())
    db.user.findUnique.mockResolvedValueOnce(null)
    await expect(ProfilePage()).rejects.toThrow("REDIRECT:/login")
    db.user.findUnique.mockResolvedValueOnce({ username: "alice" })
    await expect(ProfilePage()).rejects.toThrow("REDIRECT:/user/alice")
  })
})

describe("/user/[username]", () => {
  const p = (pickType: string, name: string, wasPlayed: boolean | null) => ({
    pickType,
    wasPlayed,
    pointsEarned: wasPlayed ? (pickType === "REGULAR" ? 1 : 3) : 0,
    song: { id: name, name },
  })
  const past = new Date(Date.now() - 60_000)
  const future = new Date(Date.now() + 60_000)

  function user(overrides: Record<string, unknown> = {}) {
    return {
      id: "u1",
      username: "alice",
      createdAt: new Date("2024-01-15T12:00:00Z"),
      emailPickReminders: true,
      emailVerified: new Date(),
      submissions: [
        {
          showId: "s1",
          isScored: true,
          totalPoints: 7,
          show: {
            lockTime: past,
            isComplete: true,
            venue: "MSG",
            showDate: new Date("2025-07-04T12:00:00Z"),
          },
          picks: [
            p("OPENER", "Tweezer", true),
            p("ENCORE", "Harpua", true),
            p("REGULAR", "Fee", true),
          ],
        },
        {
          showId: "s2",
          isScored: false,
          totalPoints: null,
          show: {
            lockTime: past,
            isComplete: false,
            venue: "Dicks",
            showDate: new Date("2025-08-30T12:00:00Z"),
          },
          picks: [p("OPENER", "Tweezer", false), p("REGULAR", "Fee", null)],
        },
        {
          showId: "s3",
          isScored: false,
          totalPoints: null,
          show: {
            lockTime: future,
            isComplete: false,
            venue: "Future",
            showDate: new Date(),
          },
          picks: [],
        },
      ],
      achievements: [
        {
          id: "ua1",
          achievement: {
            slug: "founding-member",
            icon: "🍩",
            name: "Founder",
            description: "hidden",
          },
        },
        {
          id: "ua2",
          achievement: {
            slug: "jackpot",
            icon: "🐈",
            name: "Jackpot",
            description: "Harpua!",
          },
        },
      ],
      ...overrides,
    }
  }

  it("builds metadata", async () => {
    db.user.findUnique.mockResolvedValueOnce({ username: "alice" })
    expect((await userMetadata(routeParams({ username: "alice" }))).title).toBe(
      "alice's Profile"
    )
    db.user.findUnique.mockResolvedValueOnce(null)
    expect((await userMetadata(routeParams({ username: "x" }))).title).toBe(
      "User Not Found"
    )
  })

  it("404s for unknown users", async () => {
    db.user.findUnique.mockResolvedValue(null)
    authMock.mockResolvedValue(null as never)
    await expect(
      UserProfilePage(routeParams({ username: "x" }))
    ).rejects.toThrow("NOT_FOUND")
  })

  it("shows stats, breakdown, achievements, and own-profile controls", async () => {
    db.user.findUnique.mockResolvedValue(user())
    vi.mocked(getStreaksForUsers).mockResolvedValue(
      new Map([["u1", { current: 4, best: 6 }]])
    )
    db.show.findFirst.mockResolvedValue({ id: "s9", venue: "Sphere" })
    authMock.mockResolvedValue(session())

    render(await UserProfilePage(routeParams({ username: "alice" })))

    expect(screen.getByRole("heading", { name: "alice" })).toBeInTheDocument()
    expect(screen.getByText("7 points")).toBeInTheDocument()
    expect(screen.getByText(/MSG • Jul 4, 2025/)).toBeInTheDocument()
    expect(screen.getByText("January 15, 2024")).toBeInTheDocument()
    expect(screen.getByText("3.5")).toBeInTheDocument()
    expect(screen.getByText("3/5")).toBeInTheDocument()
    expect(screen.getByText(/Pick for Sphere to keep your/)).toHaveAttribute(
      "href",
      "/pick/s9"
    )
    expect(screen.getByText("Pick Breakdown")).toBeInTheDocument()
    expect(screen.getByText("Picked 2×")).toBeInTheDocument()
    expect(screen.getByText("Founder")).toBeInTheDocument()
    expect(screen.getByText("Jackpot")).toBeInTheDocument()
    expect(
      JSON.parse(screen.getByTestId("notification-settings").textContent!)
    ).toEqual({
      initialEmailEnabled: true,
      emailVerified: true,
    })
  })

  it("hides private controls on someone else's profile and handles a new player", async () => {
    db.user.findUnique.mockResolvedValue(
      user({ submissions: [], achievements: [], emailVerified: null })
    )
    vi.mocked(getStreaksForUsers).mockResolvedValue(new Map())
    db.show.findFirst.mockResolvedValue({ id: "s9", venue: "Sphere" })
    authMock.mockResolvedValue(session({ username: "bob" }))

    render(await UserProfilePage(routeParams({ username: "alice" })))

    expect(screen.queryByText("Best Show Score")).toBeNull()
    expect(screen.queryByText("Pick Breakdown")).toBeNull()
    expect(screen.queryByText("Achievements")).toBeNull()
    expect(screen.queryByTestId("notification-settings")).toBeNull()
    expect(screen.queryByText(/keep your/)).toBeNull()
  })

  it("doesn't prompt about a streak when you've already picked the next show", async () => {
    db.user.findUnique.mockResolvedValue(user())
    vi.mocked(getStreaksForUsers).mockResolvedValue(
      new Map([["u1", { current: 2, best: 2 }]])
    )
    db.show.findFirst.mockResolvedValue({ id: "s3", venue: "Future" })
    authMock.mockResolvedValue(session())
    render(await UserProfilePage(routeParams({ username: "alice" })))
    expect(screen.queryByText(/keep your/)).toBeNull()
  })
})

describe("/submissions", () => {
  it("requires the private viewer", async () => {
    authMock.mockResolvedValueOnce(null as never)
    await expect(SubmissionsPage()).rejects.toThrow("REDIRECT:/login")
    authMock.mockResolvedValueOnce(session())
    await expect(SubmissionsPage()).rejects.toThrow("NOT_FOUND")
  })

  it("handles no upcoming show", async () => {
    authMock.mockResolvedValue(session({ email: "owner@x.com" }))
    db.show.findFirst.mockResolvedValue(null)
    render(await SubmissionsPage())
    expect(screen.getByText("No upcoming show found.")).toBeInTheDocument()
  })

  it("lists each submission's picks", async () => {
    authMock.mockResolvedValue(session({ email: "owner@x.com" }))
    db.show.findFirst.mockResolvedValue({
      id: "s1",
      venue: "MSG",
      city: "New York",
      state: "NY",
      showDate: new Date("2025-07-04T00:00:00Z"),
    })
    const pick = (id: string, pickType: string, name: string) => ({
      id,
      pickType,
      song: { name },
    })
    db.submission.findMany.mockResolvedValue([
      {
        id: "sub1",
        createdAt: new Date("2025-07-01T12:00:00Z"),
        user: { username: "alice" },
        picks: [
          pick("1", "OPENER", "Tweezer"),
          pick("2", "REGULAR", "Ghost"),
          pick("3", "REGULAR", "Fee"),
        ],
      },
    ])
    render(await SubmissionsPage())
    expect(
      screen.getByText(/MSG, New York, NY • July 4, 2025/)
    ).toBeInTheDocument()
    expect(screen.getByText("1 submission")).toBeInTheDocument()
    expect(screen.getByText("Tweezer")).toBeInTheDocument()
    expect(screen.getByText("—")).toBeInTheDocument()
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(
      ["Fee", "Ghost"]
    )
  })

  it("shows when nobody has picked yet", async () => {
    authMock.mockResolvedValue(session({ email: "owner@x.com" }))
    db.show.findFirst.mockResolvedValue({
      id: "s1",
      venue: "MSG",
      city: null,
      state: null,
      showDate: new Date(),
    })
    db.submission.findMany.mockResolvedValue([])
    render(await SubmissionsPage())
    expect(screen.getByText("0 submissions")).toBeInTheDocument()
    expect(screen.getByText("No picks submitted yet.")).toBeInTheDocument()
  })
})

describe("/results", () => {
  it("requires a session", async () => {
    authMock.mockResolvedValue(null as never)
    await expect(ResultsPage()).rejects.toThrow("REDIRECT:/login")
  })

  it("hands each submission's show over with its status", async () => {
    authMock.mockResolvedValue(session())
    const show = (overrides: Record<string, unknown>) => ({
      showDate: new Date("2025-07-04T00:00:00Z"),
      lockTime: new Date("2025-07-04T23:00:00Z"),
      isComplete: false,
      setlistJson: null,
      ...overrides,
    })
    db.submission.findMany.mockResolvedValue([
      {
        isScored: true,
        totalPoints: 7,
        picks: [],
        show: show({ isComplete: true }),
      },
      {
        isScored: false,
        totalPoints: 1,
        picks: [],
        show: show({ setlistJson: { songs: [{ song: "Tweezer", set: "1" }] } }),
      },
      { isScored: false, totalPoints: null, picks: [], show: show({}) },
      {
        isScored: false,
        totalPoints: null,
        picks: [],
        show: show({ lockTime: new Date(Date.now() + 60_000) }),
      },
    ])
    const element = await ResultsPage()
    expect(
      element.props.submissions.map(
        (s: { show: { status: string } }) => s.show.status
      )
    ).toEqual(["final", "live", "locked", "open"])
  })
})
