import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/leaderboard", () => ({
  tourLeaderboard: vi.fn(),
  showLeaderboard: vi.fn(),
}))
vi.mock("@/lib/schedule", () => ({ lastLockedShow: vi.fn() }))

import { showLeaderboard, tourLeaderboard } from "@/lib/leaderboard"
import { lastLockedShow } from "@/lib/schedule"
import { loadLeaderboard } from "./leaderboard-data"

const NOW = new Date("2025-07-05T03:00:00Z")
const entry = (userId: string) =>
  ({ userId, username: userId, totalPoints: 1, rank: 1 }) as never

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(tourLeaderboard).mockResolvedValue([entry("tour")])
  vi.mocked(showLeaderboard).mockResolvedValue([entry("show")])
  vi.mocked(lastLockedShow).mockResolvedValue(null)
})

describe("loadLeaderboard", () => {
  it("is empty without a tour, with no all-time standings", async () => {
    expect(await loadLeaderboard(undefined, NOW)).toEqual({
      tourStandings: [],
      show: null,
      showStandings: [],
      setlist: null,
    })
    expect(tourLeaderboard).not.toHaveBeenCalled()
    expect(lastLockedShow).not.toHaveBeenCalled()
  })

  it("has the tour's standings and no Show view before any show locks", async () => {
    expect(await loadLeaderboard("t1", NOW)).toEqual({
      tourStandings: [entry("tour")],
      show: null,
      showStandings: [],
      setlist: null,
    })
    expect(tourLeaderboard).toHaveBeenCalledWith("t1")
    expect(lastLockedShow).toHaveBeenCalledWith(NOW, { tourId: "t1" })
    expect(showLeaderboard).not.toHaveBeenCalled()
  })

  it("adds the last locked show with its status, standings and cleaned setlist", async () => {
    vi.mocked(lastLockedShow).mockResolvedValue({
      id: "show-1",
      showDate: new Date("2025-07-04T00:00:00Z"),
      venue: "MSG",
      city: "NYC",
      state: "NY",
      isComplete: false,
      lockTime: new Date("2025-07-04T23:00:00Z"),
      setlistJson: {
        setlistnotes: "<p>Notes &amp; more</p>",
        songs: [
          { song: "Tweezer", set: "1", position: 1, footnote: "<i>tease</i>" },
        ],
      },
    })

    const data = await loadLeaderboard("t1", NOW)

    expect(data.show).toEqual({
      showDate: new Date("2025-07-04T00:00:00Z"),
      venue: "MSG",
      city: "NYC",
      state: "NY",
      status: "live",
    })
    expect(showLeaderboard).toHaveBeenCalledWith("show-1")
    expect(data.showStandings).toEqual([entry("show")])
    expect(data.setlist).toEqual({
      setlistNotes: "Notes & more",
      songs: [
        {
          song: "Tweezer",
          set: "1",
          position: 1,
          footnote: "tease",
          pick: null,
        },
      ],
    })
  })
})
