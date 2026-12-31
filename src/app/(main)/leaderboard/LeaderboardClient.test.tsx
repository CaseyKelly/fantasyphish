// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render, screen, fireEvent, within } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))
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

import { useRouter } from "next/navigation"
import LeaderboardClient from "./LeaderboardClient"
import type { LeaderboardData, LeaderboardTour } from "./leaderboard-data"

const refresh = vi.fn()

type Entry = LeaderboardData["tourStandings"][number]

function showPicks(id: string, day: number, points: number | null) {
  const row = (
    songName: string,
    label: string,
    outcome: "pending" | "missed" | "played" | "slotHit",
    rowPoints = 0
  ) => ({
    id: `${id}-${songName}`,
    songName,
    label,
    outcome,
    points: rowPoints,
  })
  return {
    show: {
      id,
      showDate: new Date(`2025-07-${String(day).padStart(2, "0")}T00:00:00Z`),
      venue: `Venue ${day}`,
      city: day % 2 ? "Denver" : null,
      state: day % 2 ? "CO" : null,
    },
    // The server's pick view (see pickView())
    pickView: {
      openers: [row("Tweezer", "Opener", "slotHit", 3)],
      encore: row("Slave", "Encore", "slotHit", 3),
      regulars: [
        row("Fee", "Regular", "played", 1),
        row("Ghost", "Regular", "missed"),
        row("Harpua", "Regular", "pending"),
      ],
      totalPoints: points,
    },
  }
}

function setlistSong(song: string, position: number) {
  return { song, position, footnote: "", pickId: null }
}

function entry(
  userId: string,
  rank: number,
  totalPoints: number,
  extra: Partial<Entry> = {}
): Entry {
  return {
    userId,
    username: userId,
    totalPoints,
    showsPlayed: 2,
    avgPoints: totalPoints / 2,
    rank,
    showStreak: null,
    picksByShow: [showPicks(`${userId}-s1`, 4, totalPoints)],
    ...extra,
  }
}

const tour = (
  status: LeaderboardTour["status"],
  overrides: Partial<LeaderboardTour> = {}
): LeaderboardTour => ({
  name: "Summer Tour",
  startDate: new Date("2025-07-01T00:00:00Z"),
  endDate: new Date("2025-08-01T00:00:00Z"),
  status,
  podiumAwarded: status === "COMPLETED" || status === "CLOSED",
  isNyeRun: false,
  hotDogPodium: status !== "CLOSED",
  nextShow:
    status === "ACTIVE"
      ? {
          showDate: new Date("2025-07-10T00:00:00Z"),
          venue: "MSG",
          city: "New York",
          state: "NY",
        }
      : null,
  ...overrides,
})

/** A tour's leaderboard as the loader hands it over. */
function leaderboard(
  overrides: Partial<LeaderboardData> = {}
): LeaderboardData {
  return {
    tour: tour("ACTIVE"),
    tourStandings: [],
    tourPodium: [],
    show: null,
    showStandings: [],
    showPodium: [],
    setlist: null,
    ...overrides,
  }
}

function renderClient(
  data: LeaderboardData | null,
  props: { currentUserId?: string; hasPastTours?: boolean } = {}
) {
  return render(
    <LeaderboardClient
      leaderboard={data}
      currentUserId={props.currentUserId ?? null}
      hasPastTours={props.hasPastTours ?? false}
    />
  )
}

// First place rides up front, so the hot dog's names run 3-2-1
const HOT_DOG_ORDER = ["3rd", "2nd", "1st"]
const podiumOrder = () =>
  within(screen.getByRole("region", { name: "Leaderboard podium" }))
    .getAllByRole("link")
    .map((link) => link.getAttribute("aria-label")?.slice(0, 3))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(useRouter).mockReturnValue({ refresh } as never)
})

describe("LeaderboardClient — tour view", () => {
  it("shows an empty state with no tour", () => {
    renderClient(null)
    expect(
      screen.getByText(
        "No tour is under way. Check back when the next tour starts."
      )
    ).toBeInTheDocument()
    expect(screen.queryByText("This Show")).toBeNull()
    expect(screen.queryByText("View Past Tour Winners")).toBeNull()
  })

  it("shows the tour's card with its next show, standings, your rank, and the history link", () => {
    renderClient(
      leaderboard({
        tourStandings: [
          entry("alice", 1, 20, { showStreak: 4 }),
          entry("bob", 2, 15),
          entry("carol", 3, 10),
          entry("dave", 4, 5),
        ],
      }),
      { currentUserId: "bob", hasPastTours: true }
    )
    expect(screen.getByText("Summer Tour")).toBeInTheDocument()
    expect(screen.getByText("Jul 1, 2025 - Aug 1, 2025")).toBeInTheDocument()
    expect(
      screen.getByText(/Next: MSG, New York, NY • Jul 10/)
    ).toBeInTheDocument()
    // Podium not awarded yet, so no podium
    expect(
      screen.queryByRole("region", { name: "Leaderboard podium" })
    ).toBeNull()
    expect(screen.getByText("Your Rank")).toBeInTheDocument()
    expect(screen.getByText("#2")).toBeInTheDocument()
    expect(screen.getByText("2 shows played")).toBeInTheDocument()
    expect(screen.getByText("(You)")).toBeInTheDocument()
    expect(screen.getByLabelText("4-show streak")).toBeInTheDocument()
    expect(screen.getByText("View Past Tour Winners")).toHaveAttribute(
      "href",
      "/leaderboard/history"
    )
    expect(
      screen.getByText("Points are cumulative per tour")
    ).toBeInTheDocument()
  })

  it("leaves Next off when the tour has no open show left", () => {
    renderClient(leaderboard({ tour: tour("ACTIVE", { nextShow: null }) }))
    expect(screen.getByText("Summer Tour")).toBeInTheDocument()
    expect(screen.queryByText(/Next:/)).toBeNull()
    expect(screen.queryByText("Tour Complete - Final Results")).toBeNull()
  })

  it("shows final results and the podium it's given once the podium is awarded, grouping ties", () => {
    const standings = [
      entry("alice", 1, 20),
      entry("bob", 2, 15),
      entry("carol", 2, 15),
      entry("dave", 4, 5),
    ]
    renderClient(
      leaderboard({
        tour: tour("CLOSED", { endDate: null }),
        tourStandings: standings,
        tourPodium: standings.slice(0, 3),
      })
    )
    expect(
      screen.getByText("Tour Complete - Final Results")
    ).toBeInTheDocument()
    expect(screen.queryByText(/Next:/)).toBeNull()
    expect(screen.getByText("Jul 1, 2025")).toBeInTheDocument()
    const podium = screen.getByRole("region", { name: "Leaderboard podium" })
    expect(
      within(podium).getByLabelText("1st place: alice")
    ).toBeInTheDocument()
    expect(
      within(podium).getByLabelText("Tied for 2nd place: bob")
    ).toBeInTheDocument()
    expect(
      within(podium).getByLabelText("Tied for 2nd place: carol")
    ).toBeInTheDocument()
    expect(within(podium).getByText("Tie")).toBeInTheDocument()
    expect(within(podium).queryByText("dave")).toBeNull()
    // Only 1st and 2nd filled: rank order, not 2-1-3
    const places = within(podium)
      .getAllByText(/^(1st|2nd|3rd)$/)
      .map((e) => e.textContent)
    expect(places).toEqual(["1st", "2nd"])
  })

  it("uses the 2-1-3 arrangement for a past tour with all three spots filled", () => {
    const standings = [
      entry("alice", 1, 20),
      entry("bob", 2, 15),
      entry("carol", 3, 10),
    ]
    renderClient(
      leaderboard({
        tour: tour("CLOSED"),
        tourStandings: standings,
        tourPodium: standings,
      })
    )
    const podium = screen.getByRole("region", { name: "Leaderboard podium" })
    const places = within(podium)
      .getAllByText(/^(1st|2nd|3rd)$/)
      .map((e) => e.textContent)
    expect(places).toEqual(["2nd", "1st", "3rd"])
  })

  it("expands a row to show picks per show, collapsing long histories", () => {
    const many = [5, 4, 3, 2, 1].map((d) => showPicks(`s${d}`, d, d))
    renderClient(
      leaderboard({
        tourStandings: [
          entry("alice", 1, 20, { picksByShow: many }),
          entry("bob", 2, 1, {
            // b2 isn't scored yet
            picksByShow: [showPicks("b1", 7, 1), showPicks("b2", 6, null)],
          }),
          entry("carol", 3, 0, { picksByShow: [] }),
        ],
      })
    )
    const [aliceRow, bobRow] = screen.getAllByRole("button", {
      expanded: false,
    })
    fireEvent.click(aliceRow)
    expect(aliceRow).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Show 2 earlier shows")).toBeInTheDocument()
    fireEvent.click(screen.getByText("Show 2 earlier shows"))
    expect(screen.getByText("Show fewer shows")).toBeInTheDocument()
    expect(screen.getAllByText("Tweezer").length).toBeGreaterThan(5)
    // Keyboard toggles too, and collapses
    fireEvent.keyDown(aliceRow, { key: "Enter" })
    expect(aliceRow).toHaveAttribute("aria-expanded", "false")
    fireEvent.keyDown(bobRow, { key: " " })
    expect(bobRow).toHaveAttribute("aria-expanded", "true")
    expect(screen.getAllByText("1 pt").length).toBeGreaterThan(0)
    expect(screen.getByText("0 pts")).toBeInTheDocument()
    // Each pick with its outcome mark, missed picks included
    expect(screen.getAllByText("Missed, 0 points").length).toBeGreaterThan(0)
    expect(screen.getAllByText("Slot hit, 3 points").length).toBeGreaterThan(0)
    fireEvent.keyDown(bobRow, { key: "x" })
    // Clicking the username link doesn't toggle the row
    fireEvent.click(screen.getByRole("link", { name: "bob" }))
    expect(bobRow).toHaveAttribute("aria-expanded", "true")
  })

  it("sets an opener pick played outside its slot apart from a regular pick", () => {
    const picks = showPicks("s1", 1, 2)
    Object.assign(picks.pickView.openers[0], { outcome: "played", points: 1 })
    renderClient(
      leaderboard({
        tourStandings: [entry("alice", 1, 2, { picksByShow: [picks] })],
      })
    )
    fireEvent.click(screen.getByRole("button", { expanded: false }))
    expect(screen.getByText("Played elsewhere, 1 point")).toBeInTheDocument()
    expect(screen.getByText("Played, 1 point")).toBeInTheDocument()
  })

  it("doesn't collapse a history that's only one show longer than the limit", () => {
    renderClient(
      leaderboard({
        tourStandings: [
          entry("alice", 1, 20, {
            picksByShow: [4, 3, 2, 1].map((d) => showPicks(`s${d}`, d, d)),
          }),
        ],
      })
    )
    expect(screen.queryByText(/earlier show/)).toBeNull()
  })
})

describe("LeaderboardClient — this show view", () => {
  const liveShow = {
    showDate: new Date("2025-07-04T00:00:00Z"),
    venue: "MSG",
    city: "New York",
    state: "NY",
    status: "live" as const,
    newYear: null,
  }

  it("defaults to the show view during an active tour and refreshes on return", () => {
    renderClient(leaderboard({ show: liveShow }))
    expect(screen.getByText("MSG, New York, NY")).toBeInTheDocument()
    expect(screen.getByText("Jul 4, 2025")).toBeInTheDocument()
    expect(screen.getByText("Live Scoring")).toBeInTheDocument()
    expect(screen.getByText("Waiting for the first song")).toBeInTheDocument()
    expect(
      screen.getByText("No picks were submitted for this show.")
    ).toBeInTheDocument()
    expect(
      screen.getByText("Points shown are for this show only")
    ).toBeInTheDocument()
    window.dispatchEvent(new Event("focus"))
    expect(refresh).toHaveBeenCalled()

    fireEvent.click(screen.getByRole("button", { name: "Tour Standings" }))
    expect(
      screen.getByText("Points are cumulative per tour")
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "This Show" }))
    expect(
      screen.getByText("Points shown are for this show only")
    ).toBeInTheDocument()
  })

  it("says a locked show is waiting for its setlist, not live", () => {
    renderClient(leaderboard({ show: { ...liveShow, status: "locked" } }))
    expect(screen.getByText("Waiting for setlist")).toBeInTheDocument()
    expect(screen.queryByText("Live Scoring")).toBeNull()
  })

  it("shows only the tour, with no view toggle, before any show has locked", () => {
    renderClient(leaderboard())
    expect(screen.queryByRole("button", { name: "This Show" })).toBeNull()
    expect(screen.queryByRole("button", { name: "Tour Standings" })).toBeNull()
    expect(screen.getByText("Summer Tour")).toBeInTheDocument()
    expect(
      screen.getByText(
        "No show has locked yet. Standings start once the first show's picks lock."
      )
    ).toBeInTheDocument()
  })

  it("brings up the show view when the first show locks while the page is open", () => {
    const { rerender } = renderClient(leaderboard())
    rerender(
      <LeaderboardClient
        leaderboard={leaderboard({ show: liveShow })}
        currentUserId={null}
        hasPastTours={false}
      />
    )
    expect(
      screen.getByText("Points shown are for this show only")
    ).toBeInTheDocument()
  })

  it("keeps the view you picked when the page refreshes", () => {
    const { rerender } = renderClient(leaderboard({ show: liveShow }))
    fireEvent.click(screen.getByRole("button", { name: "Tour Standings" }))
    rerender(
      <LeaderboardClient
        leaderboard={leaderboard({ show: { ...liveShow, status: "final" } })}
        currentUserId={null}
        hasPastTours={false}
      />
    )
    expect(
      screen.getByText("Points are cumulative per tour")
    ).toBeInTheDocument()
    // A show has locked, so an empty tour just has no scores
    expect(screen.getByText("No scores yet for this tour.")).toBeInTheDocument()
  })

  it("shows the podium, your correct picks, and an expandable setlist", () => {
    const standings = [
      entry("alice", 1, 7),
      entry("bob", 2, 4),
      entry("carol", 3, 1),
    ]
    renderClient(
      leaderboard({
        show: { ...liveShow, status: "final" },
        setlist: {
          setlistNotes: "Great show",
          // Named by the server (see setlistView())
          sets: [
            { name: "Set 1", songs: [setlistSong("Tweezer", 1)] },
            { name: "Set 2", songs: [setlistSong("Fee", 2)] },
            { name: "Encore", songs: [setlistSong("Slave", 3)] },
            { name: "Encore 2", songs: [setlistSong("Coda", 4)] },
          ],
        },
        showStandings: standings,
        showPodium: standings,
      }),
      { currentUserId: "alice" }
    )
    expect(screen.getByText("Final Results")).toBeInTheDocument()
    expect(podiumOrder()).toEqual(HOT_DOG_ORDER)
    expect(screen.getByText("3 of 13 picks correct")).toBeInTheDocument()
    // In "Your Rank" and in the collapsed per-show detail
    expect(screen.getAllByText("7 pts").length).toBeGreaterThan(0)

    const toggle = screen.getByRole("button", { name: /Setlist/ })
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Great show")).toBeInTheDocument()
    expect(screen.getByText("Set 1")).toBeInTheDocument()
    // Set headings (pick-detail rows also have "Encore" labels)
    expect(screen.getByRole("heading", { name: "Encore" })).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: "Encore 2" })
    ).toBeInTheDocument()
    fireEvent.click(toggle)
  })

  it("skips the podium with fewer than 3 scorers and the waiting card once complete", () => {
    const standings = [entry("alice", 1, 0, { picksByShow: [] })]
    renderClient(
      leaderboard({
        show: { ...liveShow, status: "final" },
        setlist: { setlistNotes: "", sets: [] },
        showStandings: standings,
        showPodium: standings,
      }),
      { currentUserId: "alice" }
    )
    expect(
      screen.queryByRole("region", { name: "Leaderboard podium" })
    ).toBeNull()
    expect(screen.queryByText("Waiting for the first song")).toBeNull()
    expect(screen.queryByRole("button", { name: /Setlist/ })).toBeNull()
    expect(screen.getByText("0 of 13 picks correct")).toBeInTheDocument()
  })
})

describe("LeaderboardClient — New Year's run", () => {
  const banner = () => screen.queryByRole("img", { name: /100 shows at MSG/ })
  const standings = [
    entry("alice", 1, 20),
    entry("bob", 2, 15),
    entry("carol", 3, 10),
  ]

  it("hangs the 100 shows banner and seats the show's podium on the hot dog", () => {
    renderClient(
      leaderboard({
        tour: tour("ACTIVE", { isNyeRun: true }),
        show: {
          showDate: new Date("2026-12-31T00:00:00Z"),
          venue: "Madison Square Garden",
          city: "New York",
          state: "NY",
          status: "live",
          newYear: new Date("2027-01-01T05:00:00Z"),
        },
        showStandings: standings,
        showPodium: standings,
      })
    )
    expect(banner()).toBeInTheDocument()
    expect(podiumOrder()).toEqual(HOT_DOG_ORDER)
    expect(screen.getByText("New Year's Eve")).toBeInTheDocument()
  })

  it("keeps the run's podium on the hot dog once it's a past tour", () => {
    renderClient(
      leaderboard({
        tour: tour("CLOSED", { isNyeRun: true, hotDogPodium: true }),
        tourStandings: standings,
        tourPodium: standings,
      })
    )
    expect(podiumOrder()).toEqual(HOT_DOG_ORDER)
    expect(screen.queryByText("New Year's Eve")).toBeNull()
  })

  it("seats another tour's final podium on the hot dog, without the banner", () => {
    renderClient(
      leaderboard({
        tour: tour("COMPLETED"),
        tourStandings: standings,
        tourPodium: standings,
      })
    )
    expect(banner()).toBeNull()
    expect(podiumOrder()).toEqual(HOT_DOG_ORDER)
  })
})
