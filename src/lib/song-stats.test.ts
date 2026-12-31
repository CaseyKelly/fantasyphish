import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { syncSongStats, syncStatsAfterShow } from "./song-stats"

const db = prisma as unknown as PrismaMock
const fetchMock = vi.fn()

const ok = (data: unknown) => ({
  ok: true,
  json: async () => ({ error: false, error_message: "", data }),
})

const play = (showid: number, slug: string, artistid = 1) => ({
  showid,
  slug,
  artistid,
})

/** What phish.net returns: its songs, and each year's setlist rows. */
function songs(
  data: unknown,
  setlists: Record<string, unknown> = { 2026: [play(1, "tweezer")] }
) {
  fetchMock.mockImplementation(async (url: string) => {
    const year = /\/setlists\/showyear\/(\d+)/.exec(url)?.[1]
    if (!year) return ok(data)
    return ok(year in setlists ? setlists[year] : [])
  })
}

beforeEach(() => {
  resetPrismaMock(db)
  db.song.updateMany.mockResolvedValue({ count: 0 })
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-31T07:00:00Z"))
  fetchMock.mockReset()
  vi.stubGlobal("fetch", fetchMock)
  vi.stubEnv("PHISHNET_API_KEY", "key")
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("syncSongStats", () => {
  it("fetches every song from phish.net, uncached", async () => {
    songs([])
    await syncSongStats()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.phish.net/v5/songs?apikey=key",
      { cache: "no-store" }
    )
  })

  it("upserts stats and parses last_played as a UTC date", async () => {
    songs([
      {
        song: "Tweezer",
        slug: "tweezer",
        artist: "",
        last_played: "2025-07-04",
        times_played: 400,
        gap: 2,
      },
      {
        song: "Fee",
        slug: "fee",
        artist: "Phish",
        last_played: "",
        times_played: 0,
        gap: 50,
      },
      {
        song: "Odd",
        slug: "odd",
        artist: "Phish",
        last_played: "July 4",
        times_played: 1,
        gap: 1,
      },
      {
        song: "Fluffhead",
        slug: "fluffhead",
        artist: "Phish",
        last_played: "2024-12-31",
        times_played: 200,
        gap: 30,
      },
    ])
    db.song.upsert.mockResolvedValue({})

    expect(await syncSongStats()).toEqual({
      updated: 4,
      errors: 0,
      total: 4,
      recentlyPlayed: 1,
    })
    // Only the first 3 updates are logged as samples
    expect(console.log).toHaveBeenCalledWith(
      "[Sync Song Stats] Sample updates: Tweezer (gap: 2, times: 400), Fee (gap: 50, times: 0), Odd (gap: 1, times: 1)"
    )
    const first = db.song.upsert.mock.calls[0][0]
    expect(first.create).toMatchObject({ artist: "Phish", timesPlayed: 400 })
    // An existing song keeps its name and artist, so existing picks don't break
    expect(first.update).not.toHaveProperty("name")
    expect(first.update).not.toHaveProperty("artist")
    expect(first.update.lastPlayed.toISOString()).toBe(
      "2025-07-04T00:00:00.000Z"
    )
    expect(db.song.upsert.mock.calls[1][0].update.lastPlayed).toBeNull()
    expect(db.song.upsert.mock.calls[2][0].update.lastPlayed).toBeNull()
    expect(console.warn).toHaveBeenCalledTimes(1)
  })

  it("counts per-song failures without aborting the sync", async () => {
    songs(
      Array.from({ length: 7 }, (_, i) => ({
        song: `S${i}`,
        slug: `s${i}`,
        artist: "Phish",
        last_played: "",
        times_played: undefined,
        gap: 0,
      }))
    )
    db.song.upsert
      .mockRejectedValueOnce("not an Error")
      .mockRejectedValue(new Error("constraint"))
      .mockResolvedValueOnce({})

    expect(await syncSongStats()).toEqual({
      updated: 1,
      errors: 6,
      total: 7,
      recentlyPlayed: 1,
    })
    // Only the first 5 errors are logged, each with its message
    expect(console.error).toHaveBeenCalledTimes(5)
    expect(console.error).toHaveBeenNthCalledWith(
      1,
      "[Sync Song Stats] Error updating s0:",
      "not an Error"
    )
    expect(console.error).toHaveBeenNthCalledWith(
      2,
      "[Sync Song Stats] Error updating s2:",
      "constraint"
    )
  })

  describe("when the database is failing", () => {
    const threeSongs = Array.from({ length: 3 }, (_, i) => ({
      song: `S${i}`,
      slug: `s${i}`,
      artist: "Phish",
      last_played: "",
      times_played: 1,
      gap: 0,
    }))

    it("fails the run when not one song could be saved", async () => {
      songs(threeSongs)
      db.song.upsert.mockRejectedValue(new Error("constraint"))
      await expect(syncSongStats()).rejects.toThrow(
        "None of the 3 songs could be saved"
      )
    })

    it("stops at once when the database can't be reached", async () => {
      vi.useFakeTimers()
      try {
        songs(threeSongs)
        db.song.upsert
          .mockResolvedValueOnce({})
          .mockRejectedValue(new Error("Can't reach database server"))
        const run = expect(syncSongStats()).rejects.toThrow(
          "Can't reach database server"
        )
        await vi.runAllTimersAsync()
        await run
        // The first song, then three tries at the second, never the third
        expect(db.song.upsert).toHaveBeenCalledTimes(4)
      } finally {
        vi.useRealTimers()
      }
    })
  })

  it.each([
    [
      "missing API key",
      () => vi.stubEnv("PHISHNET_API_KEY", ""),
      "PHISHNET_API_KEY is not set",
    ],
    [
      "HTTP error",
      () =>
        fetchMock.mockResolvedValue({
          ok: false,
          status: 500,
          statusText: "Err",
        }),
      "API error: 500 Err",
    ],
    [
      "API error body",
      () =>
        fetchMock.mockResolvedValue({
          ok: true,
          json: async () => ({ error: true, error_message: "bad" }),
        }),
      "API error: bad",
    ],
  ])("throws on a phish.net %s", async (_label, setup, message) => {
    setup()
    await expect(syncSongStats()).rejects.toThrow(message)
    expect(db.song.upsert).not.toHaveBeenCalled()
  })

  it("treats a null payload as no songs", async () => {
    songs(null)
    expect(await syncSongStats()).toEqual({
      updated: 0,
      errors: 0,
      total: 0,
      recentlyPlayed: 1,
    })
  })

  describe("songs phish.net no longer lists", () => {
    const listed = {
      song: "Dancing in Midair",
      slug: "dancing-in-midair",
      artist: "Phish",
      last_played: "2026-01-29",
      times_played: 1,
      gap: 41,
    }
    const gapUpdates = () =>
      db.song.updateMany.mock.calls
        .map(([args]) => args)
        .filter(({ data }) => "gap" in data)

    it("clears their gap, which would never be updated again", async () => {
      db.song.updateMany.mockResolvedValue({ count: 1 })
      songs([listed])
      await syncSongStats()
      expect(gapUpdates()).toEqual([
        {
          where: { slug: { notIn: ["dancing-in-midair"] }, gap: { not: null } },
          data: { gap: null },
        },
      ])
      expect(console.log).toHaveBeenCalledWith(
        "[Sync Song Stats] Cleared the gap of 1 song(s) phish.net no longer lists"
      )
    })

    it("keeps every gap when phish.net returns no songs at all", async () => {
      songs([])
      await syncSongStats()
      expect(gapUpdates()).toEqual([])
    })
  })

  describe("recent plays", () => {
    /** The count each song was given, by slug */
    const savedCounts = () =>
      Object.fromEntries(
        db.song.updateMany.mock.calls.flatMap(([{ where, data }]) =>
          (where.slug.in ?? []).map((slug: string) => [
            slug,
            data.recentTimesPlayed,
          ])
        )
      )

    it("counts the shows each song was played at in the last 5 years", async () => {
      songs([], {
        2021: [play(1, "too-old")],
        2022: [play(2, "tweezer")],
        // Twice in one show counts once
        2025: [play(3, "tweezer"), play(3, "tweezer"), play(3, "sand")],
        // Another act's show doesn't count
        2026: [play(4, "tweezer"), play(5, "sand", 2)],
      })

      expect(await syncSongStats()).toMatchObject({ recentlyPlayed: 2 })
      expect(savedCounts()).toEqual({ tweezer: 3, sand: 1 })
      // Every other song goes back to 0
      expect(db.song.updateMany).toHaveBeenCalledWith({
        where: { slug: { notIn: ["tweezer", "sand"] } },
        data: { recentTimesPlayed: 0 },
      })
      expect(db.$transaction).toHaveBeenCalledTimes(1)
    })

    it("fails and keeps the old counts when a year can't be fetched", async () => {
      songs([])
      const answer = fetchMock.getMockImplementation()!
      fetchMock.mockImplementation(async (url: string) =>
        url.includes("/showyear/2024")
          ? { ok: false, status: 500, statusText: "Err" }
          : answer(url)
      )
      await expect(syncSongStats()).rejects.toThrow("500 Err")
      expect(db.song.updateMany).not.toHaveBeenCalled()
    })

    it("fails and keeps the old counts when there are no setlists at all", async () => {
      songs([], { 2026: null })
      await expect(syncSongStats()).rejects.toThrow(
        "phish.net returned no setlists for the last 5 years"
      )
      expect(db.song.updateMany).not.toHaveBeenCalled()
    })
  })
})

describe("syncStatsAfterShow", () => {
  const phishNetSong = (slug: string, last_played: string) => ({
    song: slug,
    slug,
    artist: "Phish",
    last_played,
    times_played: 1,
    gap: 0,
  })
  const run = () => syncStatsAfterShow({ logPrefix: "[Test]" })

  /** The latest final show, and which of its songs we have counted already. */
  function finalShow(slugs: string[], counted: string[] = []) {
    db.show.findFirst.mockResolvedValue({
      showDate: new Date("2026-12-30"),
      lastSongAt: new Date("2026-12-31T04:50:00Z"),
      setlistJson: { songs: slugs.map((slug) => ({ slug })) },
    })
    db.song.findMany.mockResolvedValue(counted.map((slug) => ({ slug })))
  }

  it("does nothing when no show became final in the last day", async () => {
    db.show.findFirst.mockResolvedValue(null)
    expect(await run()).toBe("up_to_date")
    expect(db.show.findFirst.mock.calls[0][0].where).toEqual({
      isComplete: true,
      lastSongAt: { gte: new Date("2026-12-30T07:00:00Z") },
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("never calls phish.net once every song from the show is counted", async () => {
    finalShow(["stash", "tube", "stash"], ["stash", "tube"])
    expect(await run()).toBe("up_to_date")
    expect(db.song.findMany.mock.calls[0][0].where).toEqual({
      slug: { in: ["stash", "tube"] },
      lastPlayed: { gte: new Date("2026-12-30") },
    })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("saves nothing while phish.net hasn't counted the show", async () => {
    finalShow(["stash", "tube"])
    songs([
      phishNetSong("stash", "2026-10-03"),
      phishNetSong("tube", ""),
      // Not in the show, so it says nothing about it
      phishNetSong("sand", "2026-12-30"),
    ])
    expect(await run()).toBe("waiting")
    expect(db.song.upsert).not.toHaveBeenCalled()
    expect(console.log).toHaveBeenCalledWith(
      "[Test] Song stats for 2026-12-30: phish.net has 0 of the 2 song(s) still behind, 130m after the last song"
    )
  })

  it("syncs every song once phish.net has counted the show, debuts included", async () => {
    finalShow(["stash", "letting-go"], ["stash"])
    songs([
      phishNetSong("stash", "2026-12-30"),
      phishNetSong("letting-go", "2026-12-30"),
      phishNetSong("sand", "2026-10-03"),
    ])
    expect(await run()).toBe("synced")
    expect(db.song.upsert).toHaveBeenCalledTimes(3)
    expect(db.song.updateMany).toHaveBeenCalled()
  })

  it("doesn't sync again for a song phish.net never counts", async () => {
    finalShow(["stash", "jam"], ["stash"])
    songs([phishNetSong("stash", "2026-12-30")])
    expect(await run()).toBe("waiting")
    expect(db.song.upsert).not.toHaveBeenCalled()
  })
})
