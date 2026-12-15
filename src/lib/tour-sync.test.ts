import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/phishnet", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/phishnet")>()),
  getShowsByYear: vi.fn(),
}))

import type { PrismaClient } from "@prisma/client"
import { getShowsByYear, type PhishNetShow } from "@/lib/phishnet"
import {
  createPrismaMock,
  resetPrismaMock,
  type PrismaMock,
} from "@/test-utils/prisma-mock"
import {
  syncShow,
  syncPhishNetTours,
  syncCurrentAndNextYear,
  type ExistingSyncShow,
} from "@/lib/tour-sync"

const db = createPrismaMock()
const client = db as unknown as PrismaClient

const show = {
  showdate: "2025-07-04",
  venue: "Venue",
  city: "City",
  state: "NY",
  country: "USA",
}
// 7 PM in New York on 2025-07-04
const DEFAULT_LOCK = "2025-07-04T23:00:00.000Z"

function existing(overrides: Partial<ExistingSyncShow> = {}): ExistingSyncShow {
  return {
    venue: "Venue",
    city: "City",
    state: "NY",
    country: "USA",
    tourId: "phishnet-1",
    timezone: "America/New_York",
    lockTime: new Date(DEFAULT_LOCK),
    lockTimeOverride: null,
    isComplete: false,
    ...overrides,
  }
}

function writtenData(
  mock: PrismaMock["show"][string]
): Record<string, unknown> {
  return (mock.mock.calls[0][0] as { data: Record<string, unknown> }).data
}

describe("syncShow", () => {
  beforeEach(() => resetPrismaMock(db))

  it("creates a new show with the 7 PM lock time and no isComplete or setCount", async () => {
    const result = await syncShow(client, show, "phishnet-1", null)

    expect(result).toBe("created")
    const data = writtenData(db.show.create)
    expect((data.showDate as Date).toISOString()).toBe(
      "2025-07-04T00:00:00.000Z"
    )
    expect((data.lockTime as Date).toISOString()).toBe(DEFAULT_LOCK)
    expect(data).not.toHaveProperty("isComplete")
    expect(data).not.toHaveProperty("setCount")
  })

  it("skips a complete show without writing anything", async () => {
    const result = await syncShow(
      client,
      { ...show, venue: "New Venue" },
      "phishnet-1",
      existing({ isComplete: true, venue: "Old Venue" })
    )

    expect(result).toBe("skippedComplete")
    expect(db.show.create).not.toHaveBeenCalled()
    expect(db.show.update).not.toHaveBeenCalled()
    expect(db.show.upsert).not.toHaveBeenCalled()
  })

  it("skips a show on a custom tour", async () => {
    const result = await syncShow(
      client,
      { ...show, venue: "New Venue" },
      "phishnet-1",
      existing({ tourId: "custom-tour" })
    )

    expect(result).toBe("skippedCustomTour")
    expect(db.show.update).not.toHaveBeenCalled()
  })

  it("updates a changed show without writing isComplete or setCount", async () => {
    const result = await syncShow(
      client,
      { ...show, venue: "New Venue" },
      "phishnet-1",
      existing({ venue: "Old Venue" })
    )

    expect(result).toBe("updated")
    const data = writtenData(db.show.update)
    expect(data.venue).toBe("New Venue")
    expect(data).not.toHaveProperty("isComplete")
    expect(data).not.toHaveProperty("setCount")
  })

  it("keeps a lock time override instead of recomputing 7 PM", async () => {
    const override = new Date("2025-07-04T20:00:00.000Z")
    const result = await syncShow(
      client,
      { ...show, venue: "New Venue" },
      "phishnet-1",
      existing({
        venue: "Old Venue",
        lockTime: override,
        lockTimeOverride: override,
      })
    )

    expect(result).toBe("updated")
    expect((writtenData(db.show.update).lockTime as Date).toISOString()).toBe(
      override.toISOString()
    )
  })

  it("repairs a stored lock time that drifted from its override", async () => {
    const override = new Date("2025-07-04T20:00:00.000Z")
    const result = await syncShow(
      client,
      show,
      "phishnet-1",
      existing({ lockTimeOverride: override })
    )

    expect(result).toBe("updated")
    expect((writtenData(db.show.update).lockTime as Date).toISOString()).toBe(
      override.toISOString()
    )
  })

  it("leaves an unchanged show alone", async () => {
    const result = await syncShow(client, show, "phishnet-1", existing())

    expect(result).toBe("unchanged")
    expect(db.show.update).not.toHaveBeenCalled()
  })
})

describe("syncPhishNetTours", () => {
  beforeEach(() => resetPrismaMock(db))

  const tourShow = (showdate: string, artistid = 1) => ({
    ...show,
    showdate,
    tourid: 9,
    tour_name: "NYE Run",
    artistid,
  })
  const d = (date: string) => new Date(`${date}T00:00:00.000Z`)

  it("creates a new tour and its Phish shows, ignoring other artists", async () => {
    db.tour.findMany.mockResolvedValue([])
    db.show.findMany.mockResolvedValue([])
    db.show.aggregate.mockResolvedValue({
      _min: { showDate: d("2025-12-30") },
      _max: { showDate: d("2025-12-31") },
    })

    const result = await syncPhishNetTours(client, [
      tourShow("2025-12-31"),
      tourShow("2025-12-30"),
      tourShow("2025-12-29", 2),
    ])

    expect(result).toMatchObject({
      tours: 1,
      shows: 2,
      toursCreated: 1,
      toursUpdated: 0,
    })
    expect(result.showCounts.created).toBe(2)
    expect(db.tour.create.mock.calls[0][0].data).toMatchObject({
      id: "phishnet-9",
      startDate: d("2025-12-30"),
      endDate: d("2025-12-31"),
    })
    expect(db.tour.update).not.toHaveBeenCalled()
  })

  it("widens a new tour's dates to shows it already has in the DB", async () => {
    // The tour row is new, but the DB already has a show under its id
    // outside this fetch's dates (e.g. the tour row was deleted and re-synced)
    db.tour.findMany.mockResolvedValue([])
    db.show.findMany.mockResolvedValue([])
    db.show.aggregate.mockResolvedValue({
      _min: { showDate: d("2025-12-28") },
      _max: { showDate: d("2025-12-31") },
    })

    const result = await syncPhishNetTours(client, [
      tourShow("2025-12-30"),
      tourShow("2025-12-31"),
    ])

    expect(result).toMatchObject({ toursCreated: 1, toursUpdated: 0 })
    expect(db.tour.update.mock.calls[0][0].data).toMatchObject({
      startDate: d("2025-12-28"),
      endDate: d("2025-12-31"),
    })
  })

  it("keeps a tour's dates from other years when syncing one year", async () => {
    // A NYE run: Dec 2025 synced earlier, now syncing its Jan 2026 show
    db.tour.findMany.mockResolvedValue([
      {
        id: "phishnet-9",
        name: "NYE Run",
        startDate: d("2025-12-30"),
        endDate: d("2025-12-31"),
      },
    ])
    db.show.findMany.mockResolvedValue([])
    db.show.aggregate.mockResolvedValue({
      _min: { showDate: d("2025-12-30") },
      _max: { showDate: d("2026-01-01") },
    })

    const result = await syncPhishNetTours(client, [tourShow("2026-01-01")])

    expect(result.toursUpdated).toBe(1)
    expect(db.tour.update.mock.calls[0][0].data).toMatchObject({
      startDate: d("2025-12-30"),
      endDate: d("2026-01-01"),
    })
  })

  it("leaves an unchanged tour alone", async () => {
    db.tour.findMany.mockResolvedValue([
      {
        id: "phishnet-9",
        name: "NYE Run",
        startDate: d("2025-12-30"),
        endDate: d("2025-12-31"),
      },
    ])
    db.show.findMany.mockResolvedValue([])
    db.show.aggregate.mockResolvedValue({
      _min: { showDate: d("2025-12-30") },
      _max: { showDate: d("2025-12-31") },
    })

    const result = await syncPhishNetTours(client, [tourShow("2025-12-31")])

    expect(result.toursUpdated).toBe(0)
    expect(db.tour.update).not.toHaveBeenCalled()
  })
})

describe("syncCurrentAndNextYear", () => {
  const showsByYear = vi.mocked(getShowsByYear)
  const phishShow = (showdate: string, tourid: number) =>
    ({
      ...show,
      showdate,
      tourid,
      tour_name: `Tour ${tourid}`,
      artistid: 1,
    }) as PhishNetShow

  beforeEach(() => {
    resetPrismaMock(db)
    showsByYear.mockReset()
    db.tour.findMany.mockResolvedValue([])
    db.show.findMany.mockResolvedValue([])
    db.show.aggregate.mockResolvedValue({
      _min: { showDate: null },
      _max: { showDate: null },
    })
    vi.spyOn(console, "log").mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("syncs this year and next and adds up both years", async () => {
    showsByYear.mockImplementation(async (year) =>
      year === 2025
        ? [phishShow("2025-07-04", 1), phishShow("2025-07-05", 1)]
        : [phishShow("2026-07-04", 2)]
    )

    const summary = await syncCurrentAndNextYear(
      client,
      new Date("2025-06-01T12:00:00Z")
    )

    expect(showsByYear.mock.calls).toEqual([[2025], [2026]])
    expect(summary.years.map((y) => [y.year, y.shows])).toEqual([
      [2025, 2],
      [2026, 1],
    ])
    expect(summary).toMatchObject({
      totalTours: 2,
      totalShows: 3,
      totalToursCreated: 2,
      totalShowsCreated: 3,
      totalShowsSkipped: 0,
    })
  })

  it("fails when phish.net does, instead of syncing no shows", async () => {
    showsByYear.mockRejectedValue(new Error("phish.net API error: 503 Down"))
    await expect(
      syncCurrentAndNextYear(client, new Date("2025-06-01T12:00:00Z"))
    ).rejects.toThrow("503 Down")
    expect(db.tour.create).not.toHaveBeenCalled()
  })
})
