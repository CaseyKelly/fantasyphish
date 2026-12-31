import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { makeRequest } from "@/test-utils/request"
import { GET } from "./route"

const db = prisma as unknown as PrismaMock

beforeEach(() => {
  resetPrismaMock(db)
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("GET /api/songs", () => {
  it("returns songs ordered by recent popularity", async () => {
    db.song.findMany.mockResolvedValue([{ id: "1", name: "Tweezer" }])
    const response = await GET(makeRequest("/api/songs"))
    expect(await response.json()).toEqual({
      songs: [{ id: "1", name: "Tweezer", playedThisRun: false }],
    })
    expect(db.song.findMany.mock.calls[0][0].orderBy).toEqual([
      { recentTimesPlayed: "desc" },
      { name: "asc" },
    ])
  })

  it("marks the songs played earlier in the given show's run", async () => {
    db.song.findMany.mockResolvedValue([
      { id: "1", name: "Tweezer" },
      { id: "2", name: "Sand" },
    ])
    const night = (date: string) => ({
      id: date,
      venue: "MSG",
      tourId: "nye",
      showDate: new Date(date),
    })
    db.show.findMany
      .mockResolvedValueOnce([night("2026-12-30"), night("2026-12-31")])
      .mockResolvedValueOnce([{ setlistJson: { songs: [{ song: "Sand" }] } }])

    const response = await GET(makeRequest("/api/songs?showId=2026-12-31"))
    expect((await response.json()).songs).toEqual([
      { id: "1", name: "Tweezer", playedThisRun: false },
      { id: "2", name: "Sand", playedThisRun: true },
    ])
  })

  it("returns 500 on errors", async () => {
    db.song.findMany.mockRejectedValue(new Error("x"))
    expect((await GET(makeRequest("/api/songs"))).status).toBe(500)
  })
})
