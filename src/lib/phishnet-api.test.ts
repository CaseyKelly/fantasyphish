import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  getRecentShows,
  getSetlist,
  getAllSongs,
  getShowsByYear,
} from "./phishnet"

const fetchMock = vi.fn()

function jsonResponse(body: unknown, init: { ok?: boolean } = {}): Response {
  return {
    ok: init.ok ?? true,
    status: init.ok === false ? 500 : 200,
    statusText: init.ok === false ? "Server Error" : "OK",
    json: async () => body,
  } as Response
}

function apiData(data: unknown): Response {
  return jsonResponse({ error: false, error_message: "", data })
}

const song = {
  songid: 1,
  song: "Tweezer",
  slug: "tweezer",
  position: 1,
  set: "1",
  isjam: 0,
  isreprise: 0,
  transition: "",
  footnote: "",
  showid: 99,
  showdate: "2025-07-04",
  venue: "MSG",
  city: "New York",
  state: "NY",
  country: "USA",
  setlistnotes: "notes",
  tourname: "Summer Tour",
  tourid: 7,
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock)
  vi.stubEnv("PHISHNET_API_KEY", "test-key")
  vi.spyOn(console, "error").mockImplementation(() => {})
  vi.spyOn(console, "log").mockImplementation(() => {})
  fetchMock.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("fetchPhishNet (via public helpers)", () => {
  it("appends the API key and uses a 5 minute revalidate by default", async () => {
    fetchMock.mockResolvedValue(apiData([]))
    await getRecentShows()
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.phish.net/v5/shows/recent?apikey=test-key",
      { cache: undefined, next: { revalidate: 300 } }
    )
  })

  it("returns [] when the API key is missing", async () => {
    vi.stubEnv("PHISHNET_API_KEY", "")
    expect(await getRecentShows()).toEqual([])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("returns [] on a non-OK HTTP response", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, { ok: false }))
    expect(await getAllSongs()).toEqual([])
  })

  it("returns [] when phish.net reports an error in the body", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: true, error_message: "bad key", data: null })
    )
    expect(await getAllSongs()).toEqual([])
  })

  it("getShowsByYear throws instead, so tour sync can't mistake an outage for no shows", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ error: true, error_message: "bad key", data: null })
    )
    await expect(getShowsByYear(2025)).rejects.toThrow("bad key")
  })
})

describe("list endpoints", () => {
  it("getRecentShows slices to the limit", async () => {
    fetchMock.mockResolvedValue(
      apiData([{ showid: 1 }, { showid: 2 }, { showid: 3 }])
    )
    expect(await getRecentShows(2)).toEqual([{ showid: 1 }, { showid: 2 }])
  })

  it("getRecentShows handles null data and fetch failures", async () => {
    fetchMock.mockResolvedValueOnce(apiData(null))
    expect(await getRecentShows()).toEqual([])
    fetchMock.mockRejectedValueOnce(new Error("network"))
    expect(await getRecentShows()).toEqual([])
  })

  it("getAllSongs returns songs, or [] for a null payload", async () => {
    fetchMock.mockResolvedValueOnce(apiData([{ songid: 1 }]))
    expect(await getAllSongs()).toEqual([{ songid: 1 }])
    fetchMock.mockResolvedValueOnce(apiData(null))
    expect(await getAllSongs()).toEqual([])
  })

  it("getShowsByYear hits the showyear endpoint without caching", async () => {
    fetchMock.mockResolvedValueOnce(apiData([{ showid: 5 }]))
    expect(await getShowsByYear(2024)).toEqual([{ showid: 5 }])
    expect(fetchMock.mock.calls[0][0]).toContain("/shows/showyear/2024?")
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ cache: "no-store" })
    fetchMock.mockResolvedValueOnce(apiData(null))
    expect(await getShowsByYear(2024)).toEqual([])
  })
})

describe("getSetlist", () => {
  it("builds a setlist object from the first song's show metadata", async () => {
    fetchMock.mockResolvedValue(apiData([song, { ...song, position: 2 }]))
    const setlist = await getSetlist("2025-07-04")
    expect(setlist).toMatchObject({
      showid: 99,
      showdate: "2025-07-04",
      venue: "MSG",
      tour_name: "Summer Tour",
      tourid: 7,
    })
    expect(setlist?.songs).toHaveLength(2)
  })

  it("defaults tour_name to an empty string", async () => {
    fetchMock.mockResolvedValue(apiData([{ ...song, tourname: "" }]))
    expect((await getSetlist("2025-07-04"))?.tour_name).toBe("")
  })

  it("passes cache: no-store when noCache is set", async () => {
    fetchMock.mockResolvedValue(apiData([song]))
    await getSetlist("2025-07-04", { noCache: true })
    expect(fetchMock.mock.calls[0][1]).toEqual({
      cache: "no-store",
      next: undefined,
    })
  })

  it("returns null for an empty setlist", async () => {
    fetchMock.mockResolvedValue(apiData([]))
    expect(await getSetlist("2025-07-04")).toBeNull()
  })

  it("returns null when the request fails", async () => {
    fetchMock.mockRejectedValue(new Error("down"))
    expect(await getSetlist("2025-07-04")).toBeNull()
  })
})
