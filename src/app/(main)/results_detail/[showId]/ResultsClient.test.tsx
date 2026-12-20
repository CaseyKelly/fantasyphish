// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, act } from "@testing-library/react"

vi.mock("next/navigation", () => ({ useRouter: vi.fn() }))
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})

import { useRouter } from "next/navigation"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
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
  set: string,
  position: number,
  pickId: string | null = null,
  footnote = ""
) {
  return { song: name, set, position, footnote, pickId }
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
      lockTime: "2025-07-04T23:00:00.000Z",
      lastScoredAt: null,
      setCount: 2,
    },
    submission: { id: "sub-1", username: "bob" },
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
      // The server marks which pick each song matched (see matchPick())
      songs: [
        song("Tweezer", "1", 1, "p1"),
        song("Fee", "1", 2, "p3", "With a tease"),
        song("Mike's Song", "2", 3, "p4"),
        song("Ghost", "2", 4, "p5"),
        song("Tweezer", "e", 5),
        song("Harpua", "e", 6, "p2"),
      ],
    },
    ...overrides,
  }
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

async function renderLoaded(isAdmin = false) {
  render(<ResultsClient showId="show-1" isAdmin={isAdmin} />)
  await act(async () => {})
}

describe("ResultsClient", () => {
  it("shows a loading state, then the final results", async () => {
    let resolve!: (v: unknown) => void
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)))
    render(<ResultsClient showId="show-1" isAdmin={false} />)
    expect(screen.getByRole("status")).toHaveTextContent("Loading results…")
    await act(async () => resolve(json(results())))

    expect(
      screen.getByText(/MSG • New York, NY • July 4, 2025/)
    ).toBeInTheDocument()
    expect(screen.getByText("Final Score")).toBeInTheDocument()
    expect(screen.getByText("7")).toBeInTheDocument()
    expect(screen.getByText("Your Picks")).toBeInTheDocument()
    expect(screen.queryByText("Delete Submission")).toBeNull()
  })

  it("shows the venue's date to a player a day ahead of it", async () => {
    vi.stubEnv("TZ", "Pacific/Auckland")
    const data = results()
    data.show.showDate = "2025-12-28T00:00:00.000Z"
    fetchMock.mockResolvedValue(json(data))
    await renderLoaded()
    expect(screen.getByText(/December 28, 2025/)).toBeInTheDocument()
  })

  it("badges each setlist song from the row of the pick it matched", async () => {
    fetchMock.mockResolvedValue(json(results()))
    await renderLoaded()
    // Tweezer opened set 1 and repeats in the encore unbadged; Ghost was
    // picked to open set 2 but its row says it was played elsewhere
    expect(screen.getAllByText("Set 1 Opener")).toHaveLength(1)
    expect(
      screen.getByText("Set 2 Opener pick (played elsewhere)")
    ).toBeInTheDocument()
    expect(screen.getAllByText("Pick")).toHaveLength(2)
    expect(screen.getByTitle("With a tease")).toBeInTheDocument()
  })

  it("draws each pick with its label and outcome mark", async () => {
    fetchMock.mockResolvedValue(json(results()))
    await renderLoaded()
    expect(screen.getByText("Set 1 Opener (3 pts)")).toBeInTheDocument()
    expect(screen.getByText("Set 2 Opener (3 pts)")).toBeInTheDocument()
    expect(screen.getByText("Slot hit, 3 points")).toBeInTheDocument()
    expect(screen.getByText("Missed, 0 points")).toBeInTheDocument()
    expect(screen.getAllByText("Played, 1 point")).toHaveLength(2)
    expect(screen.getByText("Pending")).toBeInTheDocument()
  })

  it("badges only the song the server matched, not other plays of it", async () => {
    const data = results()
    data.pickView = {
      openers: [row("p5", "Ghost", "Set 2 Opener", "slotHit", 3)],
      encore: null,
      regulars: [],
      totalPoints: 3,
    } as never
    data.setlist.songs = [
      song("Fee", "1", 1),
      song("Ghost", "1", 2),
      song("Ghost", "2", 3, "p5"),
    ]
    fetchMock.mockResolvedValue(json(data))
    await renderLoaded()
    // The badge, besides the picks list heading
    expect(screen.getByText("Set 2 Opener")).toBeInTheDocument()
    expect(screen.queryByText(/played elsewhere/)).toBeNull()
  })

  it("expands show notes", async () => {
    fetchMock.mockResolvedValue(json(results()))
    await renderLoaded()
    const toggle = screen.getByRole("button", { name: /Show Notes/ })
    expect(screen.queryByText("Fee debut")).toBeNull()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Fee debut")).toBeInTheDocument()
    fireEvent.click(toggle)
    expect(screen.queryByText("Fee debut")).toBeNull()
  })

  it("shows waiting state before the setlist", async () => {
    const data = results({ setlist: null })
    data.show.status = "locked"
    data.show.state = ""
    data.pickView.totalPoints = 0
    fetchMock.mockResolvedValue(json(data))
    await renderLoaded()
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
    fetchMock.mockResolvedValue(json(data))
    await renderLoaded()
    expect(screen.getByText("Show In Progress")).toBeInTheDocument()
    expect(screen.getByText(/Last updated:/)).toBeInTheDocument()

    fetchMock.mockResolvedValue(json(results()))
    await act(async () => {
      vi.advanceTimersByTime(60_000)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(screen.getByText("Final Score")).toBeInTheDocument()

    await act(async () => {
      vi.advanceTimersByTime(60_000 * 3)
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each([
    [json({}, { ok: false, status: 404 }), "No picks found for this show"],
    [json({}, { ok: false, status: 500 }), "Failed to load results"],
  ])("shows load errors", async (response, message) => {
    fetchMock.mockResolvedValue(response)
    await renderLoaded()
    expect(screen.getByText(message)).toBeInTheDocument()
  })

  it("shows an error when the request throws", async () => {
    fetchMock.mockRejectedValue(new Error("offline"))
    await renderLoaded()
    expect(screen.getByText("Failed to load results")).toBeInTheDocument()
  })

  describe("admin delete", () => {
    beforeEach(() => {
      vi.stubGlobal("alert", vi.fn())
      vi.stubGlobal(
        "confirm",
        vi.fn(() => true)
      )
    })

    it("shows whose picks they are and deletes after confirming", async () => {
      fetchMock
        .mockResolvedValueOnce(json(results()))
        .mockResolvedValueOnce(json({ success: true }))
      await renderLoaded(true)
      expect(screen.getByText("bob's Picks")).toBeInTheDocument()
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

    it("does nothing when not confirmed", async () => {
      vi.mocked(confirm).mockReturnValue(false)
      fetchMock.mockResolvedValue(json(results()))
      await renderLoaded(true)
      fireEvent.click(screen.getByRole("button", { name: /Delete Submission/ }))
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    it("alerts on failure", async () => {
      fetchMock
        .mockResolvedValueOnce(json(results()))
        .mockResolvedValueOnce(json({ error: "Not allowed" }, { ok: false }))
        .mockResolvedValueOnce(json({}, { ok: false }))
        .mockRejectedValueOnce("weird")
      await renderLoaded(true)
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

    it("alerts when there's no submission id", async () => {
      const data = results()
      data.submission.id = ""
      fetchMock.mockResolvedValue(json(data))
      await renderLoaded(true)
      fireEvent.click(screen.getByRole("button", { name: /Delete Submission/ }))
      expect(alert).toHaveBeenCalledWith(
        expect.stringContaining("No submission found")
      )
    })

    it("falls back to 'Your Picks' when no username is returned", async () => {
      const data = results()
      data.submission.username = undefined as unknown as string
      fetchMock.mockResolvedValue(json(data))
      await renderLoaded(true)
      expect(screen.getByText("Your Picks")).toBeInTheDocument()
    })
  })
})

describe("results_detail page", () => {
  it("builds metadata from the show and tour", async () => {
    db.show.findUnique.mockResolvedValueOnce({
      showDate: new Date("2025-07-04T12:00:00Z"),
      venue: "MSG",
      city: "New York",
      state: "NY",
      tour: { name: "Summer Tour" },
    })
    const meta = await generateMetadata(routeParams({ showId: "show-1" }))
    expect(meta.title).toBe("Phish at MSG - New York, NY")
    expect(meta.description).toContain("Part of the Summer Tour.")
    expect(meta.alternates?.canonical).toBe("/results_detail/show-1")

    db.show.findUnique.mockResolvedValueOnce({
      showDate: new Date("2025-07-04T12:00:00Z"),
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

  it("passes admin status to the client", async () => {
    fetchMock.mockReturnValue(new Promise(() => {}))
    vi.mocked(auth).mockResolvedValue({
      user: { id: "a1", isAdmin: true },
    } as never)
    const element = await ResultsPage(routeParams({ showId: "show-1" }))
    expect(element.props).toEqual({ showId: "show-1", isAdmin: true })
    vi.mocked(auth).mockResolvedValue(null as never)
    expect(
      (await ResultsPage(routeParams({ showId: "s" }))).props.isAdmin
    ).toBe(false)
  })
})
