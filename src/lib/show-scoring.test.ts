import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/achievement-awards", () => ({
  awardShowPickAchievements: vi.fn(),
}))
vi.mock("@/lib/song-stats", () => ({ syncStatsAfterShow: vi.fn() }))
vi.mock("@/lib/phishnet", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/phishnet")>()),
  getSetlist: vi.fn(),
}))

import { prisma } from "@/lib/prisma"
import { awardShowPickAchievements } from "@/lib/achievement-awards"
import { getSetlist } from "@/lib/phishnet"
import { syncStatsAfterShow } from "@/lib/song-stats"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import {
  resetShow,
  scoreLockedShows,
  scoreShow,
  showsToScoreWhere,
  type ScoredShow,
  type ShowWithSubmissions,
} from "./show-scoring"
import { ENCORE_FINAL_DELAY_MS, NO_ENCORE_FINAL_DELAY_MS } from "./show-state"
import type { PhishNetSetlist, PhishNetSetlistSong } from "./phishnet"

const db = prisma as unknown as PrismaMock
const awardMock = vi.mocked(awardShowPickAchievements)
const getSetlistMock = vi.mocked(getSetlist)

const NOW = new Date("2025-07-05T03:00:00Z")

function song(
  name: string,
  set: string,
  position: number
): PhishNetSetlistSong {
  return {
    songid: position,
    song: name,
    slug: name.toLowerCase(),
    position,
    set,
    isjam: 0,
    isreprise: 0,
    transition: "",
    footnote: "",
    artistid: 1,
    artist_name: "Phish",
    showid: 1,
    showdate: "2025-07-04",
    venue: "MSG",
    city: "New York",
    state: "NY",
    country: "USA",
    setlistnotes: "",
    tourname: "Summer",
    tourid: 1,
  }
}

function setlist(songs: PhishNetSetlistSong[]): PhishNetSetlist {
  return {
    showid: 1,
    showdate: "2025-07-04",
    venue: "MSG",
    city: "New York",
    state: "NY",
    country: "USA",
    setlistnotes: "",
    tour_name: "Summer",
    tourid: 1,
    songs,
  }
}

const set1Only = setlist([song("Tweezer", "1", 1), song("Fee", "1", 2)])
const withEncore = setlist([
  song("Tweezer", "1", 1),
  song("Fee", "1", 2),
  song("Harpua", "e", 1),
])
const withTwoEncores = setlist([
  ...withEncore.songs,
  song("Tweezer Reprise", "e", 2),
])

function makeShow(
  overrides: Partial<ShowWithSubmissions> = {}
): ShowWithSubmissions {
  return {
    id: "show-1",
    showDate: new Date("2025-07-04"),
    venue: "MSG",
    setlistJson: null,
    lastSongAt: null,
    submissions: [
      {
        id: "sub-1",
        userId: "user-1",
        isScored: false,
        lastSongCount: 0,
        picks: [
          {
            id: "pick-1",
            pickType: "OPENER",
            wasPlayed: null,
            song: { name: "Tweezer" },
          },
          {
            id: "pick-2",
            pickType: "ENCORE",
            wasPlayed: null,
            song: { name: "Harpua" },
          },
        ],
      },
    ],
    ...overrides,
  } as unknown as ShowWithSubmissions
}

/** Scores `show` with phish.net answering `setlist` */
async function score(
  show: ShowWithSubmissions,
  phishnetSetlist: PhishNetSetlist,
  options?: Parameters<typeof scoreShow>[1]
): Promise<ScoredShow> {
  getSetlistMock.mockResolvedValue(phishnetSetlist)
  return (await scoreShow(show, options)) as ScoredShow
}

beforeEach(() => {
  resetPrismaMock(db)
  getSetlistMock.mockReset()
  awardMock.mockReset()
  awardMock.mockResolvedValue([])
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe("scoreShow", () => {
  it("scores new songs and starts the timer without making the show final", async () => {
    const result = await score(makeShow(), set1Only)

    expect(result).toMatchObject({
      status: "live",
      showDate: "2025-07-04",
      songCount: 2,
      submissionsProcessed: 1,
      submissionsUpdated: 1,
    })
    // The names only: songs is for matching picks
    expect(Object.keys((result as ScoredShow).setlist).sort()).toEqual([
      "allSongs",
      "encoreSongs",
      "setOpeners",
    ])
    expect(db.show.update).toHaveBeenCalledTimes(1)
    const showUpdate = db.show.update.mock.calls[0][0]
    expect(showUpdate.data).not.toHaveProperty("isComplete")
    expect(showUpdate.data.lastSongAt).toEqual(NOW)
    expect(db.pick.update).toHaveBeenCalledTimes(2)
    expect(db.submission.update.mock.calls[0][0].data).toMatchObject({
      isScored: false,
      lastSongCount: 2,
    })
    expect(awardMock).toHaveBeenCalledTimes(1)
    expect(awardMock).toHaveBeenCalledWith("show-1")
  })

  it("restarts the timer whenever the setlist changes", async () => {
    const show = makeShow({
      setlistJson: withEncore as never,
      lastSongAt: new Date(NOW.getTime() - ENCORE_FINAL_DELAY_MS - 60_000),
    })

    const result = await score(show, withTwoEncores)

    expect(result.status).toBe("live")
    expect(db.show.update).toHaveBeenCalledTimes(1)
    expect(db.show.update.mock.calls[0][0].data.lastSongAt).toEqual(NOW)
    expect(db.submission.update.mock.calls[0][0].data.isScored).toBe(false)
  })

  it("keeps the timer while the setlist is unchanged", async () => {
    const lastSongAt = new Date(NOW.getTime() - 10 * 60 * 1000)
    const show = makeShow({ setlistJson: withEncore as never, lastSongAt })
    const result = await score(show, withEncore)
    expect(db.show.update.mock.calls[0][0].data.lastSongAt).toEqual(lastSongAt)
    expect(result.status).toBe("live")
  })

  it("becomes final an hour after the last song once there's an encore", async () => {
    const show = makeShow({
      setlistJson: withEncore as never,
      lastSongAt: new Date(NOW.getTime() - ENCORE_FINAL_DELAY_MS),
    })
    show.submissions[0].lastSongCount = 3

    const result = await score(show, withEncore)

    expect(result.status).toBe("final")
    // No new songs, but the submission wasn't scored yet, so it's finalized
    expect(db.submission.update.mock.calls[0][0].data.isScored).toBe(true)
    // The show is marked final last, once every submission is scored
    expect(db.show.update.mock.calls.at(-1)![0].data).toEqual({
      isComplete: true,
    })
    expect(db.show.update.mock.invocationCallOrder.at(-1)).toBeGreaterThan(
      db.submission.update.mock.invocationCallOrder.at(-1)!
    )
  })

  it("waits three hours after the last song when there's no encore", async () => {
    const at = (ms: number) =>
      makeShow({
        setlistJson: set1Only as never,
        lastSongAt: new Date(NOW.getTime() - ms),
      })

    expect((await score(at(ENCORE_FINAL_DELAY_MS), set1Only)).status).toBe(
      "live"
    )
    const result = await score(at(NO_ENCORE_FINAL_DELAY_MS), set1Only)
    expect(result.status).toBe("final")
    // Every pick is settled: the encore pick is a miss, not left unscored
    const picks = db.pick.update.mock.calls.map((c) => c[0].data)
    expect(picks.at(-1)).toEqual({ wasPlayed: false, pointsEarned: 0 })
  })

  it("stays live with no timer while the setlist has no songs", async () => {
    const result = await score(makeShow(), setlist([]))
    expect(result.status).toBe("live")
    expect(db.show.update.mock.calls[0][0].data.lastSongAt).toBeNull()
  })

  it("leaves the show live when scoring a submission fails", async () => {
    const show = makeShow({
      setlistJson: withEncore as never,
      lastSongAt: new Date(NOW.getTime() - ENCORE_FINAL_DELAY_MS),
    })
    db.submission.update.mockRejectedValue(new Error("db down"))

    await expect(score(show, withEncore)).rejects.toThrow()
    expect(
      db.show.update.mock.calls.some((c) => "isComplete" in c[0].data)
    ).toBe(false)
  })

  it("rescores everyone when a song is corrected without adding one", async () => {
    const show = makeShow({
      setlistJson: set1Only as never,
      lastSongAt: new Date(NOW.getTime() - 60_000),
    })
    show.submissions[0].lastSongCount = 2
    const corrected = setlist([song("Tweezer", "1", 1), song("Harpua", "1", 2)])

    const result = await score(show, corrected)

    expect(result.submissionsUpdated).toBe(1)
    expect(db.show.update.mock.calls[0][0].data.lastSongAt).toEqual(NOW)
  })

  it("skips submissions with no new songs before the show is final", async () => {
    const show = makeShow({
      setlistJson: set1Only as never,
      lastSongAt: new Date(NOW.getTime() - 60_000),
    })
    show.submissions[0].lastSongCount = 2
    const result = await score(show, set1Only)
    expect(result.submissionsUpdated).toBe(0)
    expect(db.submission.update).not.toHaveBeenCalled()
    expect(awardMock).not.toHaveBeenCalled()
  })

  it("finalize makes the show final right away", async () => {
    const result = await score(makeShow(), set1Only, {
      finalize: true,
      logPrefix: "[Admin]",
    })
    expect(result.status).toBe("final")
    expect(db.show.update.mock.calls[0][0].data.lastSongAt).toEqual(NOW)
    expect(db.show.update.mock.calls[1][0].data).toEqual({ isComplete: true })
    expect(db.submission.update.mock.calls[0][0].data.isScored).toBe(true)
  })

  it("logs the achievements the show's picks earned", async () => {
    awardMock.mockResolvedValueOnce([
      { achievement: "Perfect Opener", awarded: 1, skipped: 3 },
      { achievement: "Jackpot", awarded: 1, skipped: 0 },
    ])
    await score(makeShow(), set1Only)
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining("Awarded 2 achievement")
    )
  })

  it("swallows achievement processing exceptions", async () => {
    awardMock.mockRejectedValueOnce(new Error("kaboom"))
    const result = await score(makeShow(), set1Only)
    expect(result.submissionsUpdated).toBe(1)
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("Achievement processing error"),
      "kaboom"
    )

    awardMock.mockRejectedValueOnce("plain")
    await score(makeShow(), set1Only)
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("Achievement processing error"),
      "plain"
    )
  })

  it("treats a null lastSongCount as zero", async () => {
    const show = makeShow()
    show.submissions[0].lastSongCount = null as unknown as number
    const result = await score(show, set1Only)
    expect(result.submissionsUpdated).toBe(1)
  })
})

describe("rescoring a final show", () => {
  const possum = setlist([
    song("Possum", "1", 1),
    song("Fee", "1", 2),
    song("Harpua", "e", 1),
  ])
  function finalShow(): ShowWithSubmissions {
    const show = makeShow({
      isComplete: true,
      setlistJson: withEncore as never,
      lastSongAt: new Date(NOW.getTime() - 24 * 60 * 60 * 1000),
    })
    // Tweezer opened and Harpua was the encore
    Object.assign(show.submissions[0], {
      isScored: true,
      lastSongCount: 3,
      totalPoints: 6,
    })
    return show
  }

  it("scores everyone against the corrected setlist and stays final", async () => {
    const result = await score(finalShow(), possum, { rescore: true })

    expect(result).toMatchObject({
      status: "final",
      setlistChanged: true,
      totalsChanged: 1,
      submissionsUpdated: 1,
    })
    expect(db.pick.update.mock.calls[0][0].data).toEqual({
      wasPlayed: false,
      pointsEarned: 0,
    })
    expect(db.submission.update.mock.calls[0][0].data).toEqual({
      isScored: true,
      totalPoints: 3,
      lastSongCount: 3,
    })
    expect(
      db.show.update.mock.calls.some((c) => "isComplete" in c[0].data)
    ).toBe(false)
    expect(awardMock).toHaveBeenCalledWith("show-1")
  })

  it("scores everyone even when the setlist was already saved", async () => {
    // An earlier rescore saved the setlist, then died before this submission
    const show = finalShow()
    show.setlistJson = possum as never

    const result = await score(show, possum, { rescore: true })

    expect(result).toMatchObject({ setlistChanged: false, totalsChanged: 1 })
    expect(db.submission.update.mock.calls[0][0].data.totalPoints).toBe(3)
  })

  it("counts no changed totals when the setlist is the same", async () => {
    const result = await score(finalShow(), withEncore, { rescore: true })

    expect(result).toMatchObject({ setlistChanged: false, totalsChanged: 0 })
    expect(db.submission.update.mock.calls[0][0].data.totalPoints).toBe(6)
  })

  it("changes nothing when phish.net has no setlist", async () => {
    getSetlistMock.mockResolvedValue(null)
    expect(await scoreShow(finalShow(), { rescore: true })).toMatchObject({
      status: "no_setlist",
    })
    expect(db.show.update).not.toHaveBeenCalled()
    expect(db.submission.update).not.toHaveBeenCalled()
  })
})

describe("scoreShow loading and fetching", () => {
  it("loads a show by id and fetches its setlist fresh by UTC date", async () => {
    db.show.findUnique.mockResolvedValue(makeShow())
    getSetlistMock.mockResolvedValue(set1Only)

    const result = await scoreShow("show-1", { finalize: true })

    expect(result.status).toBe("final")
    expect(db.show.findUnique.mock.calls[0][0].where).toEqual({ id: "show-1" })
    expect(getSetlistMock).toHaveBeenCalledWith("2025-07-04", {
      noCache: true,
    })
  })

  it("does nothing for an unknown or final show", async () => {
    db.show.findUnique.mockResolvedValue(null)
    expect(await scoreShow("nope")).toEqual({ status: "not_found" })
    expect(await scoreShow(makeShow({ isComplete: true }))).toEqual({
      status: "already_final",
      showDate: "2025-07-04",
    })
    expect(getSetlistMock).not.toHaveBeenCalled()
  })

  it("writes nothing while phish.net has no setlist", async () => {
    getSetlistMock.mockResolvedValue(null)
    expect(await scoreShow(makeShow())).toEqual({
      status: "no_setlist",
      showDate: "2025-07-04",
    })
    expect(db.show.update).not.toHaveBeenCalled()
  })

  it("saves each submission's picks and total in one transaction", async () => {
    await score(makeShow(), set1Only)
    expect(db.$transaction).toHaveBeenCalledTimes(1)
    expect(db.$transaction.mock.calls[0][0]).toHaveLength(3)
  })
})

describe("scoreLockedShows", () => {
  it("scores each show the cron checks, as loaded", async () => {
    const show2 = makeShow({ id: "show-2", showDate: new Date("2025-07-05") })
    db.show.findMany.mockResolvedValue([makeShow(), show2])
    getSetlistMock.mockResolvedValueOnce(set1Only).mockResolvedValueOnce(null)

    const { showsProcessed, results } = await scoreLockedShows({
      logPrefix: "[Test]",
    })

    const query = db.show.findMany.mock.calls[0][0]
    expect(query.where).toEqual(showsToScoreWhere(NOW))
    expect(query.include.submissions.include.picks.include.song).toBe(true)
    // The loaded shows are scored as they are, never fetched again
    expect(db.show.findUnique).not.toHaveBeenCalled()
    expect(getSetlistMock.mock.calls.map(([date]) => date)).toEqual([
      "2025-07-04",
      "2025-07-05",
    ])
    expect(showsProcessed).toBe(2)
    expect(results[0]).toMatchObject({ showId: "show-1", status: "live" })
    expect(results[1]).toEqual({
      showId: "show-2",
      showDate: "2025-07-05",
      status: "no_setlist",
    })
    expect(console.log).toHaveBeenCalledWith("[Test] Summary: 1 live, 0 final")
  })

  it("scores nothing when no show needs it", async () => {
    db.show.findMany.mockResolvedValue([])
    expect(await scoreLockedShows({ logPrefix: "[Test]" })).toEqual({
      showsProcessed: 0,
      results: [],
    })
    expect(getSetlistMock).not.toHaveBeenCalled()
  })

  it("syncs song stats after scoring, even with no show left to score", async () => {
    db.show.findMany.mockResolvedValue([])
    await scoreLockedShows({ logPrefix: "[Test]" })
    expect(syncStatsAfterShow).toHaveBeenCalledWith({ logPrefix: "[Test]" })
  })

  it("still reports its scores when the song stats sync fails", async () => {
    db.show.findMany.mockResolvedValue([makeShow()])
    getSetlistMock.mockResolvedValue(set1Only)
    const error = new Error("API error: 500 Err")
    vi.mocked(syncStatsAfterShow).mockRejectedValueOnce(error)

    const { results } = await scoreLockedShows({ logPrefix: "[Test]" })

    expect(results).toMatchObject([{ showId: "show-1", status: "live" }])
    expect(console.error).toHaveBeenCalledWith(
      "[Test] Song stats sync failed:",
      error
    )
  })
})

describe("resetShow", () => {
  it("returns null for an unknown show", async () => {
    db.show.findUnique.mockResolvedValue(null)
    expect(await resetShow("nope")).toBeNull()
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it("clears every pick, submission and the show in one transaction", async () => {
    db.show.findUnique.mockResolvedValue({ id: "show-1", lockTime: NOW })
    db.pick.updateMany.mockResolvedValue({ count: 26 })
    db.submission.updateMany.mockResolvedValue({ count: 2 })

    expect(await resetShow("show-1")).toEqual({
      submissionsReset: 2,
      scoredAfterReset: null,
    })
    // Still within the cron's reach, so scoring is left to its next run
    expect(getSetlistMock).not.toHaveBeenCalled()

    expect(db.$transaction).toHaveBeenCalledTimes(1)
    expect(db.pick.updateMany).toHaveBeenCalledWith({
      where: { submission: { showId: "show-1" } },
      data: { wasPlayed: null, pointsEarned: 0 },
    })
    expect(db.submission.updateMany).toHaveBeenCalledWith({
      where: { showId: "show-1" },
      data: { totalPoints: 0, lastSongCount: 0, isScored: false },
    })
    expect(db.show.update.mock.calls[0][0]).toMatchObject({
      where: { id: "show-1" },
      data: { lastSongAt: null, isComplete: false, fetchedAt: null },
    })
  })

  describe("a show the cron no longer checks, over a day past its lock time", () => {
    const longLocked = new Date(NOW.getTime() - 25 * 60 * 60 * 1000)

    beforeEach(() => {
      db.show.findUnique
        .mockResolvedValueOnce({ id: "show-1", lockTime: longLocked })
        .mockResolvedValueOnce(makeShow({ lockTime: longLocked }))
      db.submission.updateMany.mockResolvedValue({ count: 2 })
    })

    it("is scored and made final again, so it's never the current show", async () => {
      getSetlistMock.mockResolvedValue(set1Only)
      expect(await resetShow("show-1")).toEqual({
        submissionsReset: 2,
        scoredAfterReset: "final",
      })
      const updates = db.show.update.mock.calls.map((c) => c[0].data)
      expect(updates[0]).toMatchObject({ isComplete: false, lastSongAt: null })
      expect(updates[1].setlistJson).toEqual(set1Only)
      expect(updates.at(-1)).toMatchObject({ isComplete: true })
    })

    it("says so when phish.net has no setlist", async () => {
      getSetlistMock.mockResolvedValue(null)
      expect(await resetShow("show-1")).toEqual({
        submissionsReset: 2,
        scoredAfterReset: "no_setlist",
      })
    })

    it("reports scoring that throws as failed, since the reset is already saved", async () => {
      const logged = vi.spyOn(console, "error").mockImplementation(() => {})
      getSetlistMock.mockRejectedValue(new Error("phish.net is down"))

      expect(await resetShow("show-1")).toEqual({
        submissionsReset: 2,
        scoredAfterReset: "failed",
      })
      expect(db.$transaction).toHaveBeenCalledTimes(1)
      expect(logged).toHaveBeenCalled()
      logged.mockRestore()
    })
  })
})

describe("showsToScoreWhere", () => {
  it("checks locked shows that aren't final, except ones a day past lock with no setlist", () => {
    expect(showsToScoreWhere(NOW)).toEqual({
      lockTime: { lte: NOW },
      isComplete: false,
      NOT: {
        setlistJson: { equals: expect.anything() },
        lockTime: { lt: new Date("2025-07-04T03:00:00Z") },
      },
    })
  })
})
