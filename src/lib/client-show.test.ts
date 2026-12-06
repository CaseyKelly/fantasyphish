import { describe, it, expect, vi } from "vitest"

vi.mock("@/lib/show-lock", () => ({ isShowLocked: vi.fn(async () => true) }))

import { toClientShow } from "./client-show"

const show = {
  id: "s1",
  venue: "MSG",
  city: null,
  state: null,
  country: null,
  showDate: new Date("2030-12-30T00:00:00Z"),
  isComplete: false,
  setlistJson: null,
  lockTime: new Date("2030-12-31T00:00:00Z"),
  timezone: "America/New_York",
  setCount: 3,
}

describe("toClientShow", () => {
  it("sends dates as ISO strings, missing places as empty and the status", async () => {
    expect(await toClientShow({ ...show, tour: null } as never)).toEqual({
      id: "s1",
      venue: "MSG",
      city: "",
      state: "",
      country: "",
      showDate: "2030-12-30T00:00:00.000Z",
      lockTime: "2030-12-31T00:00:00.000Z",
      status: "locked",
      timezone: "America/New_York",
      setCount: 3,
      tour: null,
    })
  })

  it("is live once the saved setlist has a song, and final once complete", async () => {
    const setlistJson = { songs: [{ song: "Tweezer", set: "1", position: 1 }] }
    expect(
      (await toClientShow({ ...show, setlistJson, tour: null } as never)).status
    ).toBe("live")
    expect(
      (
        await toClientShow({
          ...show,
          setlistJson,
          isComplete: true,
          tour: null,
        } as never)
      ).status
    ).toBe("final")
  })

  it("keeps the tour's name and dates", async () => {
    const tour = {
      id: "t",
      name: "NYE Run",
      startDate: new Date("2030-12-28T00:00:00Z"),
      endDate: null,
    }
    expect(
      (await toClientShow({ ...show, city: "New York", tour } as never)).tour
    ).toEqual({
      id: "t",
      name: "NYE Run",
      startDate: "2030-12-28T00:00:00.000Z",
      endDate: null,
    })
    const ended = { ...tour, endDate: new Date("2030-12-31T00:00:00Z") }
    expect(
      (await toClientShow({ ...show, tour: ended } as never)).tour?.endDate
    ).toBe("2030-12-31T00:00:00.000Z")
  })
})
