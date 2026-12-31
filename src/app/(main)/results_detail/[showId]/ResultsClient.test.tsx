// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, act } from "@testing-library/react"

vi.mock("next/navigation", () => ({
  useRouter: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND")
  }),
}))
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/show-results", () => ({ loadShowResults: vi.fn() }))

import { notFound, useRouter } from "next/navigation"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { loadShowResults, type ShowResults } from "@/lib/show-results"
import { EMPTY_PICK_VIEW } from "@/lib/pick-view"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { routeParams } from "@/test-utils/request"
import ResultsClient from "./ResultsClient"
import ResultsPage, { generateMetadata } from "./page"

const db = prisma as unknown as PrismaMock
const push = vi.fn()
const fetchMock = vi.fn()

function row(
  id: string,
  songName: string,
  label: string,
  outcome: string,
  points = 0
) {
  return { id, songName, label, outcome, points }
}

function song(
  name: string,
  position: number,
  pickId: string | null = null,
  footnote = ""
) {
  return { song: name, position, footnote, pickId }
}

function results(overrides: Record<string, unknown> = {}) {
  return {
    show: {
      id: "show-1",
      venue: "MSG",
      city: "New York",
      state: "NY",
      showDate: "2025-07-04T00:00:00.000Z",
      status: "final",
    },
    signedIn: true,
    submission: { id: "sub-1" },
    // The server's pick view (see pickView())
    pickView: {
      openers: [
        row("p1", "Tweezer", "Set 1 Opener", "slotHit", 3),
        // Set 2 opener pick played later in set 2: regular points only
        row("p5", "Ghost", "Set 2 Opener", "played", 1),
      ],
      encore: row("p2", "Harpua", "Encore", "missed"),
      regulars: [
        row("p3", "Fee", "Regular", "played", 1),
        row("p4", "Mike's Song", "Regular", "pending"),
      ],
      totalPoints: 7,
    },
    setlist: {
      setlistNotes: "Fee debut",
      // Named by the server, each song marking the pick it matched (see
      // setlistView())
      sets: [
        {
          name: "Set 1",
          songs: [
            song("Tweezer", 1, "p1"),
            song("Fee", 2, "p3", "With a tease"),
          ],
        },
        {
          name: "Set 2",
          songs: [song("Mike's Song", 3, "p4"), song("Ghost", 4, "p5")],
        },
        {
          name: "Encore",
          songs: [song("Tweezer", 5), song("Harpua", 6, "p2")],
        },
      ],
    },
    ...overrides,
  }
}

/** Results for someone with no picks for the show. */
function noPicks(status: string, { signedIn = true } = {}) {
  const data = results({
    signedIn,
    submission: null,
    pickView: EMPTY_PICK_VIEW,
  })
  data.show.status = status
  return data
}

function json(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    json: async () => body,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  resetPrismaMock(db)
  vi.mocked(useRouter).mockReturnValue({ push } as never)
  vi.stubGlobal("fetch", fetchMock)
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function renderResults(data: unknown = results(), { isAdmin = false } = {}) {
  render(
    <ResultsClient initialResults={data as ShowResults} isAdmin={isAdmin} />
  )
}

describe("ResultsClient", () => {
  it("shows the final results it was loaded with, without fetching", () => {
    renderResults()
    expect(
      screen.getByText(/MSG • New York, NY • July 4, 2025/)
    ).toBeInTheDocument()
    expect(screen.getByText("Final Score")).toBeInTheDocument()
    expect(screen.getByText("7")).toBeInTheDocument()
    expect(screen.getByText("Your Picks")).toBeInTheDocument()
    expect(screen.queryByText("Delete Submission")).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("shows the venue's date to a player a day ahead of it", () => {
    vi.stubEnv("TZ", "Pacific/Auckland")
    const data = results()
    data.show.showDate = "2025-12-28T00:00:00.000Z"
    renderResults(data)
    expect(screen.getByText(/December 28, 2025/)).toBeInTheDocument()
  })

  it("heads each set with the server's name for it", () => {
    renderResults()
    for (const name of ["Set 1", "Set 2"]) {
      expect(screen.getByRole("heading", { name })).toBeInTheDocument()
    }
    // The picks list has an "Encore (3 pts)" heading of its own
    expect(screen.getByRole("heading", { name: "Encore" })).toBeInTheDocument()
  })

  it("badges each setlist song from the row of the pick it matched", () => {
    renderResults()
    // Tweezer opened set 1 and repeats in the encore unbadged; Ghost was
    // picked to open set 2 but its row says it was played elsewhere
    expect(screen.getAllByText("Set 1 Opener")).toHaveLength(1)
    expect(
      screen.getByText("Set 2 Opener pick (played elsewhere)")
    ).toBeInTheDocument()
    expect(screen.getAllByText("Pick")).toHaveLength(2)
    expect(screen.getByTitle("With a tease")).toBeInTheDocument()
  })

  it("draws each pick with its label and outcome mark", () => {
    renderResults()
    expect(screen.getByText("Set 1 Opener (3 pts)")).toBeInTheDocument()
    expect(screen.getByText("Set 2 Opener (3 pts)")).toBeInTheDocument()
    expect(screen.getByText("Slot hit, 3 points")).toBeInTheDocument()
    expect(screen.getByText("Missed, 0 points")).toBeInTheDocument()
    expect(screen.getByText("Played elsewhere, 1 point")).toBeInTheDocument()
    expect(screen.getByText("Played, 1 point")).toBeInTheDocument()
    expect(screen.getByText("Pending")).toBeInTheDocument()
  })

  it("badges only the song the server matched, not other plays of it", () => {
    const data = results()
    data.pickView = {
      openers: [row("p5", "Ghost", "Set 2 Opener", "slotHit", 3)],
      encore: null,
      regulars: [],
      totalPoints: 3,
    } as never
    data.setlist.sets = [
      { name: "Set 1", songs: [song("Fee", 1), song("Ghost", 2)] },
      { name: "Set 2", songs: [song("Ghost", 3, "p5")] },
    ]
    renderResults(data)
    // The badge, besides the picks list heading
    expect(screen.getByText("Set 2 Opener")).toBeInTheDocument()
    expect(screen.queryByText(/played elsewhere/)).toBeNull()
  })

  it("expands show notes", () => {
    renderResults()
    const toggle = screen.getByRole("button", { name: /Show Notes/ })
    expect(screen.queryByText("Fee debut")).toBeNull()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Fee debut")).toBeInTheDocument()
    fireEvent.click(toggle)
    expect(screen.queryByText("Fee debut")).toBeNull()
  })

  it("shows waiting state before the setlist", () => {
    const data = results({ setlist: null })
    data.show.status = "locked"
    data.show.state = ""
    data.pickView.totalPoints = 0
    renderResults(data)
    expect(screen.getByText("Waiting for Show")).toBeInTheDocument()
    expect(
      screen.getByText("Scores will appear here once the show starts")
    ).toBeInTheDocument()
    expect(screen.queryByText("Setlist")).toBeNull()
  })

  it("refreshes while the show is in progress, and stops once it's final", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    const data = results()
    data.show.status = "live"
    renderResults(data)
    expect(screen.getByText("Show In Progress")).toBeInTheDocument()
    expect(screen.getByText("Updates every minute")).toBeInTheDocument()

    fetchMock.mockResolvedValue(json(data))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(fetchMock).toHaveBeenCalledWith("/api/results/show-1")
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()

    fetchMock.mockResolvedValue(json(results()))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByText("Final Score")).toBeInTheDocument()

    await act(async () => {
      vi.advanceTimersByTime(60_000 * 3)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("keeps what's on screen when a refresh fails", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    const data = results()
    data.show.status = "live"
    renderResults(data)

    fetchMock
      .mockResolvedValueOnce(json({}, { ok: false, status: 500 }))
      .mockRejectedValueOnce(new Error("offline"))
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        vi.advanceTimersByTime(60_000)
      })
    }
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByText("Show In Progress")).toBeInTheDocument()
    expect(screen.getByText("7")).toBeInTheDocument()
    expect(screen.getByRole("heading", { name: "Set 1" })).toBeInTheDocument()
  })

  it("asks a player to sign in again when a refresh answers as signed out, and keeps refreshing", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    const data = results()
    data.show.status = "live"
    renderResults(data)

    fetchMock.mockResolvedValue(json(noPicks("live", { signedIn: false })))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(
      screen.getByRole("link", { name: "Sign in to see your picks" })
    ).toBeInTheDocument()
    expect(screen.queryByText(/didn't make picks/)).toBeNull()
    expect(screen.queryByText("points")).toBeNull()

    // Still following the show: it goes final, and only then stops
    fetchMock.mockResolvedValue(json(noPicks("final", { signedIn: false })))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(screen.getByText("Final")).toBeInTheDocument()
    await act(async () => {
      vi.advanceTimersByTime(60_000 * 3)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("shows a player their submission is gone once an admin deletes it", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] })
    const data = results()
    data.show.status = "live"
    renderResults(data)

    fetchMock.mockResolvedValue(json(noPicks("live")))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(
      screen.getByText("You didn't make picks for this show.")
    ).toBeInTheDocument()
    expect(screen.queryByText("Slot hit, 3 points")).toBeNull()
  })

  it("leaves out a place the show doesn't have", () => {
    const data = results()
    data.show.city = ""
    data.show.state = ""
    renderResults(data)
    expect(screen.getByText("MSG • July 4, 2025")).toBeInTheDocument()
  })

  describe("without picks", () => {
    it("asks someone signed out to sign in and come back to the picker while picks are open", () => {
      renderResults(noPicks("open", { signedIn: false }))
      expect(
        screen.getByRole("link", { name: "Sign in to make picks" })
      ).toHaveAttribute("href", "/login?callbackUrl=%2Fpick%2Fshow-1")
      expect(
        screen.getByText("The setlist will appear here once the show starts")
      ).toBeInTheDocument()
      expect(screen.queryByText("points")).toBeNull()
    })

    it("brings someone signed out back here once picks are closed", () => {
      renderResults(noPicks("live", { signedIn: false }))
      expect(
        screen.getByRole("link", { name: "Sign in to see your picks" })
      ).toHaveAttribute("href", "/login?callbackUrl=%2Fresults_detail%2Fshow-1")
      // The whole setlist, with nothing badged
      expect(screen.getByRole("heading", { name: "Set 1" })).toBeInTheDocument()
      expect(screen.queryByText("Pick")).toBeNull()
    })

    it("sends a player to the picker while picks are open", () => {
      renderResults(noPicks("open"))
      expect(screen.getByText(/You haven't made picks yet/)).toBeInTheDocument()
      expect(
        screen.getByRole("link", { name: "Make your picks" })
      ).toHaveAttribute("href", "/pick/show-1")
    })

    it("tells a player they made none once picks are closed, with no score", () => {
      renderResults(noPicks("final"))
      expect(
        screen.getByText("You didn't make picks for this show.")
      ).toBeInTheDocument()
      expect(screen.getByText("Final")).toBeInTheDocument()
      expect(screen.queryByText("Final Score")).toBeNull()
      expect(screen.queryByText("points")).toBeNull()
    })

    it("has nothing for an admin to delete", () => {
      renderResults(noPicks("final"), { isAdmin: true })
      expect(screen.queryByText("Delete Submission")).toBeNull()
    })
  })

  describe("admin delete", () => {
    beforeEach(() => {
      vi.stubGlobal("alert", vi.fn())
      vi.stubGlobal(
        "confirm",
        vi.fn(() => true)
      )
    })

    it("deletes the submission after confirming", async () => {
      fetchMock.mockResolvedValueOnce(json({ success: true }))
      renderResults(results(), { isAdmin: true })
      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: /Delete Submission/ })
        )
      })
      expect(fetchMock).toHaveBeenLastCalledWith(
        "/api/admin/delete-submission/sub-1",
        {
          method: "DELETE",
        }
      )
      expect(push).toHaveBeenCalledWith("/results")
    })

    it("does nothing when not confirmed", () => {
      vi.mocked(confirm).mockReturnValue(false)
      renderResults(results(), { isAdmin: true })
      fireEvent.click(screen.getByRole("button", { name: /Delete Submission/ }))
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it("alerts on failure", async () => {
      fetchMock
        .mockResolvedValueOnce(json({ error: "Not allowed" }, { ok: false }))
        .mockResolvedValueOnce(json({}, { ok: false }))
        .mockRejectedValueOnce("weird")
      renderResults(results(), { isAdmin: true })
      const del = () =>
        act(async () => {
          fireEvent.click(
            screen.getByRole("button", { name: /Delete Submission/ })
          )
        })
      await del()
      expect(alert).toHaveBeenLastCalledWith("Not allowed")
      await del()
      expect(alert).toHaveBeenLastCalledWith("Failed to delete submission")
      await del()
      expect(alert).toHaveBeenLastCalledWith("Failed to delete submission")
    })
  })
})

describe("results_detail page", () => {
  it("builds metadata from the show and tour", async () => {
    db.show.findUnique.mockResolvedValueOnce({
      showDate: new Date("2025-07-04T00:00:00Z"),
      venue: "MSG",
      city: "New York",
      state: "NY",
      tour: { name: "Summer Tour" },
    })
    const meta = await generateMetadata(routeParams({ showId: "show-1" }))
    expect(meta.title).toBe("Phish at MSG - New York, NY")
    expect(meta.description).toBe(
      "Setlist and results for Phish at MSG in New York, NY on July 4, 2025. Part of the Summer Tour."
    )
    expect(meta.alternates?.canonical).toBe("/results_detail/show-1")

    db.show.findUnique.mockResolvedValueOnce({
      showDate: new Date("2025-07-04T00:00:00Z"),
      venue: "MSG",
      city: "New York",
      state: "NY",
      tour: null,
    })
    expect(
      (await generateMetadata(routeParams({ showId: "s" }))).description
    ).not.toContain("Part of")

    db.show.findUnique.mockResolvedValueOnce(null)
    expect((await generateMetadata(routeParams({ showId: "s" }))).title).toBe(
      "Show Not Found"
    )
  })

  it("leaves out places the show doesn't have", async () => {
    db.show.findUnique.mockResolvedValueOnce({
      showDate: new Date("2025-07-04T00:00:00Z"),
      venue: "Festival 8",
      city: "Indio",
      state: null,
      tour: null,
    })
    const meta = await generateMetadata(routeParams({ showId: "s" }))
    expect(meta.title).toBe("Phish at Festival 8 - Indio")
    expect(meta.description).toBe(
      "Setlist and results for Phish at Festival 8 in Indio on July 4, 2025."
    )

    db.show.findUnique.mockResolvedValueOnce({
      showDate: new Date("2025-07-04T00:00:00Z"),
      venue: "Somewhere",
      city: null,
      state: null,
      tour: null,
    })
    const bare = await generateMetadata(routeParams({ showId: "s" }))
    expect(bare.title).toBe("Phish at Somewhere")
    expect(bare.description).not.toContain("null")
  })

  it("loads the results for whoever is signed in", async () => {
    const loaded = results()
    vi.mocked(loadShowResults).mockResolvedValue(loaded as never)
    vi.mocked(auth).mockResolvedValue({
      user: { id: "a1", isAdmin: true },
    } as never)
    const element = await ResultsPage(routeParams({ showId: "show-1" }))
    expect(loadShowResults).toHaveBeenCalledWith("show-1", "a1")
    expect(element.props).toEqual({ initialResults: loaded, isAdmin: true })

    vi.mocked(auth).mockResolvedValue(null as never)
    const signedOut = await ResultsPage(routeParams({ showId: "show-1" }))
    expect(loadShowResults).toHaveBeenLastCalledWith("show-1", null)
    expect(signedOut.props.isAdmin).toBe(false)
  })

  it("404s for an unknown show", async () => {
    vi.mocked(loadShowResults).mockResolvedValue(null)
    vi.mocked(auth).mockResolvedValue(null as never)
    await expect(ResultsPage(routeParams({ showId: "nope" }))).rejects.toThrow(
      "NEXT_NOT_FOUND"
    )
    expect(notFound).toHaveBeenCalled()
  })
})
