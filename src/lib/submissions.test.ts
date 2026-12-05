import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/phishnet", () => ({ getSetlist: vi.fn() }))

import { prisma } from "@/lib/prisma"
import { getSetlist } from "@/lib/phishnet"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import type { PickInput } from "@/lib/pick-rules"
import { Prisma } from "@prisma/client"
import { checkPicks, savePicks, writePicks } from "./submissions"

const db = prisma as unknown as PrismaMock

// A one-set show: one opener, one encore, 11 regular picks
const show = {
  showDate: new Date("2030-07-04T00:00:00Z"),
  timezone: null,
  state: "NY",
  lockTime: new Date("2030-07-04T23:00:00Z"),
  setlistJson: null,
  setCount: 1,
}

function picks(): PickInput[] {
  return [
    { songId: "o", pickType: "OPENER" },
    { songId: "e", pickType: "ENCORE", openerSet: null },
    ...Array.from({ length: 11 }, (_, i) => ({
      songId: `r${i}`,
      pickType: "REGULAR" as const,
    })),
  ]
}

beforeEach(() => {
  resetPrismaMock(db)
  vi.mocked(getSetlist).mockResolvedValue(null)
  db.song.count.mockResolvedValue(13)
})

describe("checkPicks", () => {
  it("accepts picks that follow the rules for songs in the catalog", async () => {
    expect(await checkPicks(show, picks())).toEqual({ status: "ok" })
    expect(db.song.count).toHaveBeenCalledWith({
      where: { id: { in: picks().map((p) => p.songId) } },
    })
  })

  it("reports a locked show before checking the picks", async () => {
    const locked = { ...show, lockTime: new Date("2020-01-01T00:00:00Z") }
    expect(await checkPicks(locked, [])).toEqual({ status: "locked" })
    expect(db.song.count).not.toHaveBeenCalled()
  })

  it("reports the first rule the picks break", async () => {
    expect(await checkPicks({ ...show, setCount: 2 }, picks())).toEqual({
      status: "invalid",
      error: "You must select exactly 2 openers (one per set)",
    })
  })

  it("rejects a song that isn't in the catalog", async () => {
    db.song.count.mockResolvedValue(12)
    expect(await checkPicks(show, picks())).toEqual({
      status: "invalid",
      error: "Unknown song",
    })
  })
})

describe("savePicks", () => {
  beforeEach(() => {
    db.submission.upsert.mockResolvedValue({ id: "sub-1" })
    db.submission.findUniqueOrThrow.mockResolvedValue({ id: "sub-1" })
  })

  it("creates the submission and its picks in one transaction", async () => {
    db.submission.findUnique.mockResolvedValue(null)

    const result = await savePicks("u1", "show-1", picks())

    expect(result).toEqual({ submission: { id: "sub-1" }, created: true })
    expect(db.$transaction).toHaveBeenCalledTimes(1)
    expect(db.submission.upsert).toHaveBeenCalledWith({
      where: { userId_showId: { userId: "u1", showId: "show-1" } },
      create: { userId: "u1", showId: "show-1" },
      update: {},
      select: { id: true },
    })
    const rows = db.pick.createMany.mock.calls[0][0].data
    expect(rows).toHaveLength(13)
    // Only opener picks carry a set, and a missing one means set 1
    expect(rows[0]).toEqual({
      submissionId: "sub-1",
      songId: "o",
      pickType: "OPENER",
      openerSet: 1,
    })
    expect(rows[1].openerSet).toBeNull()
  })

  it("replaces the picks of an existing submission", async () => {
    db.submission.findUnique.mockResolvedValue({ id: "sub-1" })

    const result = await savePicks("u1", "show-1", [
      { songId: "o2", pickType: "OPENER", openerSet: 2 },
    ])

    expect(result.created).toBe(false)
    expect(db.pick.deleteMany).toHaveBeenCalledWith({
      where: { submissionId: "sub-1" },
    })
    expect(db.pick.createMany.mock.calls[0][0].data[0].openerSet).toBe(2)
  })

  it("writes inside a transaction it's given instead of opening one", async () => {
    const submission = await writePicks(db as never, "u1", "show-1", picks())

    expect(submission).toEqual({ id: "sub-1" })
    expect(db.$transaction).not.toHaveBeenCalled()
    expect(db.submission.findUnique).not.toHaveBeenCalled()
    expect(db.pick.createMany).toHaveBeenCalled()
  })

  it("tries again when another first save created the submission first", async () => {
    db.submission.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "sub-1" })
    db.submission.upsert
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
          code: "P2002",
          clientVersion: "test",
        })
      )
      .mockResolvedValueOnce({ id: "sub-1" })

    const result = await savePicks("u1", "show-1", picks())

    expect(result).toEqual({ submission: { id: "sub-1" }, created: false })
    expect(db.$transaction).toHaveBeenCalledTimes(2)
  })

  it("fails whole when writing the picks fails", async () => {
    db.submission.findUnique.mockResolvedValue({ id: "sub-1" })
    db.pick.createMany.mockRejectedValue(new Error("unknown song"))

    await expect(savePicks("u1", "show-1", picks())).rejects.toThrow(
      "unknown song"
    )
    // The delete ran inside the transaction, so the database rolls it back
    expect(db.pick.deleteMany).toHaveBeenCalled()
    expect(db.$transaction).toHaveBeenCalledTimes(1)
  })
})
