import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/show-results", () => ({ loadShowResults: vi.fn() }))

import { auth } from "@/lib/auth"
import { loadShowResults } from "@/lib/show-results"
import { makeRequest, routeParams, sessionFor } from "@/test-utils/request"
import { GET } from "./route"

const authMock = vi.mocked(auth)
const load = vi.mocked(loadShowResults)
const results = { show: { id: "show-1" } } as never

function get() {
  return GET(
    makeRequest("/api/results/show-1"),
    routeParams({ showId: "show-1" })
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  authMock.mockResolvedValue(sessionFor())
  vi.spyOn(console, "error").mockImplementation(() => {})
})

describe("GET /api/results/[showId]", () => {
  it("returns the show's results for the signed-in player", async () => {
    load.mockResolvedValue(results)
    const res = await get()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(results)
    expect(load).toHaveBeenCalledWith("show-1", "user-1")
  })

  it("returns them to anyone signed out too", async () => {
    authMock.mockResolvedValue(null as never)
    load.mockResolvedValue(results)
    expect((await get()).status).toBe(200)
    expect(load).toHaveBeenCalledWith("show-1", null)
  })

  it("404s for an unknown show", async () => {
    load.mockResolvedValue(null)
    expect((await get()).status).toBe(404)
  })

  it("returns 500 on errors", async () => {
    load.mockRejectedValue(new Error("x"))
    expect((await get()).status).toBe(500)
  })
})
