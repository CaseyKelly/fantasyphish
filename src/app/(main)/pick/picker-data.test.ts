import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/client-show", () => ({
  toClientShow: vi.fn(async (show: { id: string }) => ({ id: show.id })),
}))

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { loadPicker } from "./picker-data"

const db = prisma as unknown as PrismaMock

beforeEach(() => {
  resetPrismaMock(db)
})

describe("loadPicker", () => {
  it("lists the most played songs of recent years first", async () => {
    const songs = [
      { id: "1", name: "Tweezer" },
      { id: "2", name: "AC/DC Bag" },
    ]
    db.show.findUnique.mockResolvedValue({ id: "show-1", submissions: [] })
    db.song.findMany.mockResolvedValue(songs)

    const picker = await loadPicker("show-1", "user-1")

    expect(picker?.songs).toEqual(songs)
    expect(db.song.findMany.mock.calls[0][0].orderBy).toEqual([
      { recentTimesPlayed: "desc" },
      { name: "asc" },
    ])
  })
})
