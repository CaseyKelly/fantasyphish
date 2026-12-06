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
  lockTime: new Date("2030-12-31T00:00:00Z"),
  timezone: "America/New_York",
  setCount: 3,
}

describe("toClientShow", () => {
  it("sends dates as ISO strings, missing places as empty and the lock state", async () => {
    expect(await toClientShow({ ...show, tour: null } as never)).toEqual({
      id: "s1",
      venue: "MSG",
      city: "",
      state: "",
      country: "",
      showDate: "2030-12-30T00:00:00.000Z",
      isComplete: false,
      lockTime: "2030-12-31T00:00:00.000Z",
      isLocked: true,
      timezone: "America/New_York",
      setCount: 3,
      tour: null,
    })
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
