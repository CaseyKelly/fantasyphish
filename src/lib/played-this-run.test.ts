import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { earlierInRun, loadPlayedThisRun } from "./played-this-run"

const db = prisma as unknown as PrismaMock

const MSG = "Madison Square Garden"
const HOLMDEL = "PNC Bank Arts Center"

/** A show whose id is its date. */
const show = (date: string, venue = MSG, tourId: string | null = "nye") => ({
  id: date,
  venue,
  tourId,
  showDate: new Date(date),
})

const dates = (showId: string, shows: ReturnType<typeof show>[]) =>
  earlierInRun(showId, shows).map((s) => s.id)

describe("earlierInRun", () => {
  it("finds every earlier night at the venue, whatever order the shows are in", () => {
    const run = [
      show("2027-01-01"),
      show("2026-12-30"),
      show("2027-01-02"),
      show("2026-12-31"),
    ]
    expect(dates("2027-01-02", run)).toEqual([
      "2027-01-01",
      "2026-12-31",
      "2026-12-30",
    ])
  })

  it("never counts the show itself or a later one", () => {
    const run = [show("2026-12-30"), show("2026-12-31"), show("2027-01-01")]
    expect(dates("2026-12-31", run)).toEqual(["2026-12-30"])
  })

  it("is empty on the first night", () => {
    expect(
      dates("2026-12-30", [show("2026-12-30"), show("2026-12-31")])
    ).toEqual([])
  })

  it("is empty once the band moves to another venue", () => {
    expect(
      dates("2027-01-03", [show("2027-01-02"), show("2027-01-03", HOLMDEL)])
    ).toEqual([])
  })

  it("starts over when a show at another venue came in between", () => {
    const shows = [
      show("2026-07-22"),
      show("2026-07-24", HOLMDEL),
      show("2026-07-25"),
      show("2026-07-26"),
    ]
    expect(dates("2026-07-26", shows)).toEqual(["2026-07-25"])
  })

  it("carries on across days off", () => {
    const shows = [show("2026-04-18"), show("2026-04-23"), show("2026-04-30")]
    expect(dates("2026-04-30", shows)).toEqual(["2026-04-23", "2026-04-18"])
  })

  it("starts over on a new tour at the same venue", () => {
    const shows = [
      show("2026-07-29", MSG, "summer"),
      show("2026-12-30"),
      show("2026-12-31"),
    ]
    expect(dates("2026-12-31", shows)).toEqual(["2026-12-30"])
  })

  it("starts over when the show in between was on another tour", () => {
    const shows = [
      show("2026-01-27", "Moon Palace", "no-tour"),
      show("2026-04-16", "Sphere", "sphere"),
      show("2027-01-27", "Moon Palace", "no-tour"),
    ]
    expect(dates("2027-01-27", shows)).toEqual([])
  })

  it("is empty for a show without a tour, or one that doesn't exist", () => {
    const shows = [show("2026-12-30", MSG, null), show("2026-12-31", MSG, null)]
    expect(dates("2026-12-31", shows)).toEqual([])
    expect(dates("nope", shows)).toEqual([])
  })
})

describe("loadPlayedThisRun", () => {
  beforeEach(() => {
    resetPrismaMock(db)
  })

  /** The shows on the schedule, then the saved setlists of the run's. */
  function schedule(
    shows: ReturnType<typeof show>[],
    setlists: (string[] | null)[] = []
  ) {
    db.show.findMany.mockResolvedValueOnce(shows).mockResolvedValueOnce(
      setlists.map((names) => ({
        setlistJson: names && { songs: names.map((song) => ({ song })) },
      }))
    )
  }

  it("knows every song from the run's earlier nights, by name", async () => {
    schedule(
      [show("2026-12-30"), show("2026-12-31"), show("2027-01-01")],
      [["AC/DC Bag"], ["Tweezer", "Sand"]]
    )
    const isPlayed = await loadPlayedThisRun("2027-01-01")

    expect(db.show.findMany.mock.calls[1][0].where).toEqual({
      id: { in: ["2026-12-31", "2026-12-30"] },
    })
    expect(isPlayed("Tweezer")).toBe(true)
    expect(isPlayed("acdc bag")).toBe(true)
    expect(isPlayed("Tweezer Reprise")).toBe(false)
  })

  it("marks nothing for an earlier night with no saved setlist", async () => {
    schedule([show("2026-12-30"), show("2026-12-31")], [null])
    expect((await loadPlayedThisRun("2026-12-31"))("Tweezer")).toBe(false)
  })

  it("reads no setlists on the first night", async () => {
    schedule([show("2026-12-30")])
    expect((await loadPlayedThisRun("2026-12-30"))("Tweezer")).toBe(false)
    expect(db.show.findMany).toHaveBeenCalledTimes(1)
  })

  it("marks nothing without a show", async () => {
    expect((await loadPlayedThisRun(null))("Tweezer")).toBe(false)
    expect(db.show.findMany).not.toHaveBeenCalled()
  })

  it.each([
    [
      "the database fails",
      () => db.show.findMany.mockRejectedValue(new Error("boom")),
    ],
    [
      "a saved setlist can't be read",
      () => {
        db.show.findMany
          .mockResolvedValueOnce([show("2026-12-30"), show("2026-12-31")])
          .mockResolvedValueOnce([{ setlistJson: { songs: [{}] } }])
      },
    ],
  ])("marks nothing, rather than failing, when %s", async (_label, setup) => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {})
    setup()
    expect((await loadPlayedThisRun("2026-12-31"))("Tweezer")).toBe(false)
    expect(logged).toHaveBeenCalledOnce()
    logged.mockRestore()
  })
})
