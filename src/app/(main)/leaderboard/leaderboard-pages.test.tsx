// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn() })),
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
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/leaderboard", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/leaderboard")>()),
  tourLeaderboard: vi.fn(async () => []),
  showLeaderboard: vi.fn(async () => []),
}))
vi.mock("@/lib/schedule", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/schedule")>()),
  lastLockedShow: vi.fn(async () => null),
  nextOpenShow: vi.fn(async () => null),
  currentTour: vi.fn(async () => null),
  hasPastTours: vi.fn(async () => false),
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { showLeaderboard, tourLeaderboard } from "@/lib/leaderboard"
import {
  currentTour,
  hasPastTours,
  lastLockedShow,
  nextOpenShow,
} from "@/lib/schedule"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { routeParams } from "@/test-utils/request"
import HistoryPage from "./history/page"
import TourLeaderboardPage, { generateMetadata } from "./[tourId]/page"
import LeaderboardPage from "./page"

const db = prisma as unknown as PrismaMock

const tour = {
  id: "t1",
  name: "Summer Tour",
  startDate: new Date("2025-07-01T00:00:00Z"),
  endDate: null,
  status: "ACTIVE",
}

beforeEach(() => {
  vi.clearAllMocks()
  resetPrismaMock(db)
})

/** Players with their counted submissions, as the standings query loads them */
function players(...subs: Array<[userId: string, totalPoints: number | null]>) {
  const userIds = [...new Set(subs.map(([userId]) => userId))]
  return userIds.map((id) => ({
    id,
    username: id,
    submissions: subs
      .filter(([userId]) => userId === id)
      .map(([, totalPoints]) => ({
        isScored: true,
        totalPoints,
        show: { lockTime: new Date("2024-01-01T00:00:00Z") },
        picks: [],
      })),
  }))
}

describe("leaderboard history page", () => {
  it("shows an empty state when no closed tour has participants", async () => {
    db.tour.findMany.mockResolvedValue([])
    render(await HistoryPage())
    expect(screen.getByText("No past tours yet.")).toBeInTheDocument()
    // Past tours: closed, with a counted submission
    expect(db.tour.findMany.mock.calls[0][0].where).toMatchObject({
      status: "CLOSED",
      shows: { some: { submissions: { some: expect.anything() } } },
    })
    expect(db.user.findMany).not.toHaveBeenCalled()
  })

  it("lists past tours with their podium", async () => {
    db.tour.findMany.mockResolvedValue([
      {
        id: "t1",
        name: "Fall Tour",
        startDate: new Date("2024-10-01T00:00:00Z"),
        endDate: new Date("2024-10-31T00:00:00Z"),
        _count: { shows: 2 },
      },
      {
        id: "t2",
        name: "NYE Run",
        startDate: new Date("2024-12-28T00:00:00Z"),
        endDate: null,
        _count: { shows: 1 },
      },
    ])
    db.user.findMany
      .mockResolvedValueOnce(
        players(
          ["alice", 10],
          ["alice", 5],
          ["bob", 8],
          ["carol", 1],
          ["dave", null]
        )
      )
      .mockResolvedValueOnce(players(["erin", 1]))

    render(await HistoryPage())

    expect(screen.getByText("Fall Tour")).toBeInTheDocument()
    expect(screen.getByText("Oct 1, 2024 - Oct 31, 2024")).toBeInTheDocument()
    expect(screen.getByText("2 shows • 4 participants")).toBeInTheDocument()
    expect(screen.getByText("🥇 #1 alice")).toBeInTheDocument()
    expect(screen.getByText("15 pts")).toBeInTheDocument()
    expect(screen.getByText("🥈 #2 bob")).toBeInTheDocument()
    expect(screen.getByText("🥉 #3 carol")).toBeInTheDocument()
    expect(screen.queryByText(/dave/)).toBeNull()
    expect(screen.getByText("1 show • 1 participant")).toBeInTheDocument()
    expect(screen.getAllByText("1 pt")).toHaveLength(2)
    expect(screen.getByText("Dec 28, 2024")).toBeInTheDocument()
    expect(screen.getAllByText("View Full Results")[0]).toHaveAttribute(
      "href",
      "/leaderboard/t1"
    )
  })

  it("puts everyone ranked 1 to 3 on the podium, ties included", async () => {
    db.tour.findMany.mockResolvedValue([
      {
        id: "t1",
        name: "Summer Tour",
        startDate: new Date("2026-07-01T00:00:00Z"),
        endDate: null,
        _count: { shows: 1 },
      },
    ])
    db.user.findMany.mockResolvedValueOnce(
      players(["alice", 9], ["bob", 9], ["carol", 7], ["dave", 7], ["erin", 3])
    )

    render(await HistoryPage())

    expect(screen.getByText("🥇 #1 alice")).toBeInTheDocument()
    expect(screen.getByText("🥇 #1 bob")).toBeInTheDocument()
    expect(screen.getByText("🥉 #3 carol")).toBeInTheDocument()
    expect(screen.getByText("🥉 #3 dave")).toBeInTheDocument()
    expect(screen.queryByText(/erin/)).toBeNull()
    expect(screen.getByText("1 show • 5 participants")).toBeInTheDocument()
  })
})

describe("tour leaderboard page", () => {
  it("builds metadata", async () => {
    db.tour.findUnique.mockResolvedValueOnce({
      name: "Fall Tour",
      status: "CLOSED",
    })
    const meta = await generateMetadata(routeParams({ tourId: "t1" }))
    expect(meta.title).toBe("Fall Tour Leaderboard")
    expect(meta.alternates?.canonical).toBe("/leaderboard/t1")
    db.tour.findUnique.mockResolvedValueOnce(null)
    expect((await generateMetadata(routeParams({ tourId: "x" }))).title).toBe(
      "Tour Not Found"
    )
    // Like the page, an active tour isn't found here
    db.tour.findUnique.mockResolvedValueOnce({ ...tour, status: "ACTIVE" })
    expect((await generateMetadata(routeParams({ tourId: "t1" }))).title).toBe(
      "Tour Not Found"
    )
  })

  it("404s for unknown tours", async () => {
    db.tour.findUnique.mockResolvedValue(null)
    await expect(
      TourLeaderboardPage(routeParams({ tourId: "x" }))
    ).rejects.toThrow("NOT_FOUND")
  })

  it.each(["ACTIVE", "FUTURE"])(
    "404s for a %s tour, which is only on the main leaderboard",
    async (status) => {
      db.tour.findUnique.mockResolvedValue({ ...tour, status })
      await expect(
        TourLeaderboardPage(routeParams({ tourId: "t1" }))
      ).rejects.toThrow("NOT_FOUND")
    }
  )

  it("renders the closed tour's final standings with a back link", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1" } } as never)
    db.tour.findUnique.mockResolvedValue({
      id: "t1",
      name: "Fall Tour",
      startDate: new Date("2024-10-01T00:00:00Z"),
      endDate: new Date("2024-10-31T00:00:00Z"),
      status: "CLOSED",
    })
    vi.mocked(lastLockedShow).mockResolvedValue({
      id: "s9",
      showDate: new Date("2024-10-31T00:00:00Z"),
      venue: "MSG",
      city: "NYC",
      state: "NY",
      isComplete: true,
      lockTime: new Date("2024-10-31T23:00:00Z"),
      setlistJson: {
        setlistnotes: "",
        songs: [{ song: "Tweezer", set: "1", position: 1, footnote: "" }],
      },
    } as never)
    render(await TourLeaderboardPage(routeParams({ tourId: "t1" })))
    expect(screen.getByText("Back to History")).toHaveAttribute(
      "href",
      "/leaderboard/history"
    )
    expect(
      screen.getByText("Tour Complete - Final Results")
    ).toBeInTheDocument()
    expect(screen.queryByText(/Next:/)).toBeNull()
    expect(tourLeaderboard).toHaveBeenCalledWith("t1")
    expect(showLeaderboard).toHaveBeenCalledWith("s9")
  })

  it("shows a completed tour to a signed-out visitor", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    db.tour.findUnique.mockResolvedValue({ ...tour, status: "COMPLETED" })
    render(await TourLeaderboardPage(routeParams({ tourId: "t1" })))
    expect(
      screen.getByText("Tour Complete - Final Results")
    ).toBeInTheDocument()
    expect(screen.getByText("No scores yet for this tour.")).toBeInTheDocument()
    expect(screen.queryByText("Your Rank")).toBeNull()
  })
})

describe("leaderboard page", () => {
  beforeEach(() => {
    vi.mocked(currentTour).mockResolvedValue(null)
    vi.mocked(hasPastTours).mockResolvedValue(false)
    vi.mocked(lastLockedShow).mockResolvedValue(null)
    vi.mocked(nextOpenShow).mockResolvedValue(null)
  })

  it("shows the current tour, with its next open show on the card", async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: "u1" } } as never)
    vi.mocked(currentTour).mockResolvedValue(tour as never)
    db.tour.findUnique.mockResolvedValue(tour)
    vi.mocked(nextOpenShow).mockResolvedValue({
      id: "s2",
      showDate: new Date("2025-07-06T00:00:00Z"),
      venue: "MSG",
      city: "New York",
      state: "NY",
    } as never)

    render(await LeaderboardPage())

    expect(db.tour.findUnique).toHaveBeenCalledWith({ where: { id: "t1" } })
    expect(tourLeaderboard).toHaveBeenCalledWith("t1")
    expect(nextOpenShow).toHaveBeenCalledWith(expect.any(Date), {
      tourId: "t1",
    })
    fireEvent.click(screen.getByRole("button", { name: "Tour Standings" }))
    expect(screen.getByText("Summer Tour")).toBeInTheDocument()
    expect(
      screen.getByText(/Next: MSG, New York, NY • Jul 6/)
    ).toBeInTheDocument()
  })

  it("is empty with no current tour, without looking for an upcoming one", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    vi.mocked(hasPastTours).mockResolvedValue(true)

    render(await LeaderboardPage())

    expect(
      screen.getByText(
        "No tour is under way. Check back when the next tour starts."
      )
    ).toBeInTheDocument()
    expect(screen.getByText("View Past Tour Winners")).toBeInTheDocument()
    expect(db.tour.findUnique).not.toHaveBeenCalled()
    expect(tourLeaderboard).not.toHaveBeenCalled()
    expect(nextOpenShow).not.toHaveBeenCalled()
  })
})
