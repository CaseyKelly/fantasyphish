import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { loadShowResults } from "./show-results"

const db = prisma as unknown as PrismaMock
const fetchMock = vi.fn()
const HOUR = 60 * 60 * 1000

function show(overrides: Record<string, unknown> = {}) {
  return {
    id: "show-1",
    venue: "MSG",
    city: "New York",
    state: "NY",
    showDate: new Date("2025-07-04T00:00:00Z"),
    isComplete: false,
    setCount: 2,
    lockTime: new Date(Date.now() - HOUR),
    setlistJson: {
      setlistnotes: "<p>Fee &amp; more</p>",
      songs: [
        { song: "Tweezer", set: "1", position: 1, footnote: "" },
        { song: "Fee", set: "1", position: 2, footnote: "" },
      ],
    },
    ...overrides,
  }
}

const submission = {
  id: "sub-1",
  totalPoints: 3,
  picks: [
    {
      id: "p1",
      song: { name: "Tweezer" },
      pickType: "OPENER",
      openerSet: 1,
      wasPlayed: true,
      pointsEarned: 3,
    },
  ],
}

beforeEach(() => {
  resetPrismaMock(db)
  // phish.net is reached through fetch: the loader must never call it
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  expect(fetchMock).not.toHaveBeenCalled()
  vi.unstubAllGlobals()
})

describe("loadShowResults", () => {
  it("is null for an unknown show", async () => {
    db.show.findUnique.mockResolvedValue(null)
    expect(await loadShowResults("nope", "user-1")).toBeNull()
  })

  it("gives a player their own picks, matched to the setlist", async () => {
    db.show.findUnique.mockResolvedValue(show())
    db.submission.findUnique.mockResolvedValue(submission)
    const results = await loadShowResults("show-1", "user-1")

    expect(db.submission.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_showId: { userId: "user-1", showId: "show-1" } },
      })
    )
    expect(results).toEqual({
      show: {
        id: "show-1",
        venue: "MSG",
        city: "New York",
        state: "NY",
        showDate: "2025-07-04T00:00:00.000Z",
        status: "live",
      },
      signedIn: true,
      submission: { id: "sub-1" },
      pickView: {
        openers: [
          {
            id: "p1",
            songName: "Tweezer",
            label: "Set 1 Opener",
            outcome: "slotHit",
            points: 3,
          },
        ],
        encore: null,
        regulars: [],
        totalPoints: 3,
      },
      setlist: {
        setlistNotes: "Fee & more",
        sets: [
          {
            name: "Set 1",
            songs: [
              expect.objectContaining({ song: "Tweezer", pickId: "p1" }),
              expect.objectContaining({ song: "Fee", pickId: null }),
            ],
          },
        ],
      },
    })
  })

  it("shows a player without picks the show and its setlist, with no picks", async () => {
    db.show.findUnique.mockResolvedValue(show())
    db.submission.findUnique.mockResolvedValue(null)
    const results = await loadShowResults("show-1", "user-1")

    expect(results?.signedIn).toBe(true)
    expect(results?.submission).toBeNull()
    expect(results?.pickView).toEqual({
      openers: [],
      encore: null,
      regulars: [],
      totalPoints: null,
    })
    expect(results?.setlist?.sets[0].songs.map((s) => s.pickId)).toEqual([
      null,
      null,
    ])
  })

  it("shows anyone signed out the same, without looking for picks", async () => {
    db.show.findUnique.mockResolvedValue(show({ city: null, state: null }))
    const results = await loadShowResults("show-1", null)

    expect(db.submission.findUnique).not.toHaveBeenCalled()
    expect(results?.signedIn).toBe(false)
    expect(results?.submission).toBeNull()
    expect(results?.pickView.openers).toEqual([])
    expect(results?.show).toMatchObject({ city: "", state: "" })
    expect(results?.setlist?.sets).toHaveLength(1)
  })

  it("works out the status from the clock and what's saved", async () => {
    const statusOf = async (overrides: Record<string, unknown>) => {
      db.show.findUnique.mockResolvedValue(show(overrides))
      return (await loadShowResults("show-1", null))?.show.status
    }
    expect(
      await statusOf({
        setlistJson: null,
        lockTime: new Date(Date.now() + HOUR),
      })
    ).toBe("open")
    expect(await statusOf({ setlistJson: null })).toBe("locked")
    expect(await statusOf({})).toBe("live")
    expect(await statusOf({ isComplete: true })).toBe("final")
  })
})
