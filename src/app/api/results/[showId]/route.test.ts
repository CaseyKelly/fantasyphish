import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})
vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { makeRequest, routeParams, sessionFor } from "@/test-utils/request"
import { GET } from "./route"

const db = prisma as unknown as PrismaMock
const authMock = vi.mocked(auth)

const baseShow = {
  id: "show-1",
  venue: "MSG",
  city: "New York",
  state: "NY",
  showDate: new Date("2025-07-04T00:00:00Z"),
  isComplete: true,
  setCount: 2,
  lockTime: new Date("2025-07-04T23:00:00Z"),
  lastScoredAt: null,
  setlistJson: null,
  submissions: [
    {
      id: "sub-1",
      totalPoints: 5,
      isScored: true,
      user: { username: "alice" },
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
    },
  ],
}

function get(url = "/api/results/show-1") {
  return GET(makeRequest(url), routeParams({ showId: "show-1" }))
}

beforeEach(() => {
  resetPrismaMock(db)
  authMock.mockReset()
  authMock.mockResolvedValue(sessionFor())
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("GET /api/results/[showId]", () => {
  it("requires a session", async () => {
    authMock.mockResolvedValue(null as never)
    expect((await get()).status).toBe(401)
  })

  it("404s for unknown shows", async () => {
    db.show.findUnique.mockResolvedValue(null)
    expect((await get()).status).toBe(404)
  })

  it("404s when the user has no submission", async () => {
    db.show.findUnique.mockResolvedValue({ ...baseShow, submissions: [] })
    const res = await get()
    expect(res.status).toBe(404)
    expect((await res.json()).error).toContain("No submission")
  })

  it("returns the pick view without a setlist when none is stored", async () => {
    db.show.findUnique.mockResolvedValue(baseShow)
    const json = await (await get()).json()
    expect(json.setlist).toBeNull()
    // 7 PM venue time when none is stored
    expect(json.show.lockTime).toBe("2025-07-04T23:00:00.000Z")
    expect(json.show.status).toBe("final")
    expect(json.submission).toEqual({ id: "sub-1", username: "alice" })
    expect(json.pickView).toEqual({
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
      totalPoints: 5,
    })
    expect(
      db.show.findUnique.mock.calls[0][0].include.submissions.where
    ).toEqual({ userId: "user-1" })
  })

  it("reports the show's status from the clock and the saved setlist, never phish.net", async () => {
    const future = new Date(Date.now() + 60 * 60 * 1000)
    db.show.findUnique.mockResolvedValue({
      ...baseShow,
      isComplete: false,
      lockTime: future,
    })
    expect((await (await get()).json()).show.status).toBe("open")
    db.show.findUnique.mockResolvedValue({ ...baseShow, isComplete: false })
    expect((await (await get()).json()).show.status).toBe("locked")
    db.show.findUnique.mockResolvedValue({
      ...baseShow,
      isComplete: false,
      setlistJson: { songs: [{ song: "Tweezer", set: "1", position: 1 }] },
    })
    expect((await (await get()).json()).show.status).toBe("live")
  })

  it("strips HTML from the stored setlist, marks matched picks, and supports admin submissionId lookups", async () => {
    authMock.mockResolvedValue(sessionFor({ isAdmin: true }))
    db.show.findUnique.mockResolvedValue({
      ...baseShow,
      setlistJson: {
        setlistnotes: "<p>Great &amp; long</p>",
        songs: [
          { song: "Tweezer", set: "1", position: 1, footnote: "<b>tease</b>" },
        ],
      },
    })
    const json = await (
      await get("/api/results/show-1?submissionId=sub-9")
    ).json()
    expect(json.setlist).toEqual({
      setlistNotes: "Great & long",
      songs: [
        {
          song: "Tweezer",
          set: "1",
          position: 1,
          footnote: "tease",
          pickId: "p1",
        },
      ],
    })
    expect(
      db.show.findUnique.mock.calls[0][0].include.submissions.where
    ).toEqual({ id: "sub-9" })
  })

  it("does not let non-admins look up a submission by id", async () => {
    db.show.findUnique.mockResolvedValue(baseShow)
    expect((await get("/api/results/show-1?submissionId=sub-1")).status).toBe(
      403
    )
    expect(db.show.findUnique).not.toHaveBeenCalled()
  })

  it("lets an impersonating admin look up a submission by id", async () => {
    authMock.mockResolvedValue(
      sessionFor(
        { isAdmin: false },
        { impersonating: { originalIsAdmin: true } }
      )
    )
    db.show.findUnique.mockResolvedValue(baseShow)
    expect((await get("/api/results/show-1?submissionId=sub-1")).status).toBe(
      200
    )
  })

  it("returns 500 on errors", async () => {
    db.show.findUnique.mockRejectedValue(new Error("x"))
    expect((await get()).status).toBe(500)
  })
})
