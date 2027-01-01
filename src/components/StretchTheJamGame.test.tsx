// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react"

vi.mock("next-auth/react", () => ({ useSession: vi.fn() }))

import { useSession } from "next-auth/react"
import { StretchTheJamGame } from "./StretchTheJamGame"

const fetchMock = vi.fn()
let rafCallback: FrameRequestCallback | null = null
let now = 0
let random: ReturnType<typeof vi.spyOn>

// Every CanvasRenderingContext2D method/property the game touches is a no-op
const ctx = new Proxy({} as Record<string | symbol, unknown>, {
  get: (target, prop) => (prop in target ? target[prop] : () => {}),
  set: (target, prop, value) => {
    target[prop] = value
    return true
  },
})

function json(body: unknown, ok = true) {
  return { ok, json: async () => body }
}

/** Advance the game loop by `count` 50ms frames. */
function frames(count: number) {
  act(() => {
    for (let i = 0; i < count; i++) {
      const cb = rafCallback
      if (!cb) return
      now += 50
      cb(now)
    }
  })
}

const field = () => document.querySelector("canvas")!.parentElement!
const jamTime = () => screen.getByLabelText("Jam time").textContent
const landButton = () => screen.getByRole("button", { name: /^Land it/ })
const posts = () => fetchMock.mock.calls.filter((c) => c[1]?.method === "POST")

/** Start the next jam, hold for a moment so the clock runs, and land it. */
function landAJam() {
  frames(11)
  fireEvent.pointerDown(field())
  frames(3)
  fireEvent.pointerUp(field())
  fireEvent.pointerDown(landButton())
}

/** Start the next jam, hold for `holdFrames`, then let the marker drop until it wrecks. */
function wreckAJam(holdFrames = 0) {
  frames(11)
  fireEvent.pointerDown(field())
  frames(holdFrames)
  fireEvent.pointerUp(field())
  // 1.5s count-in, then 0.9s out of the groove
  frames(55)
}

beforeEach(() => {
  vi.clearAllMocks()
  now = 0
  rafCallback = null
  vi.stubGlobal("fetch", fetchMock)
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    rafCallback = cb
    return 1
  })
  vi.stubGlobal("cancelAnimationFrame", vi.fn())
  HTMLCanvasElement.prototype.getContext = vi.fn(function (
    this: HTMLCanvasElement
  ) {
    ctx.canvas = this
    return ctx
  }) as never
  random = vi.spyOn(Math, "random").mockReturnValue(0)
  window.localStorage.clear()
  vi.mocked(useSession).mockReturnValue({
    data: { user: { username: "alice" } },
    status: "authenticated",
  } as never)
  fetchMock.mockResolvedValue(json({ leaderboard: [], yourBest: null }))
})

afterEach(() => {
  vi.unstubAllGlobals()
  // Most tests play in a browser that can't vibrate
  Reflect.deleteProperty(navigator, "vibrate")
  random.mockRestore()
})

describe("StretchTheJamGame", () => {
  it("loads the leaderboard and best set, highlighting the current user", async () => {
    window.localStorage.setItem("fantasyphish_jam_best", "240")
    fetchMock.mockResolvedValue(
      json({
        leaderboard: [
          { username: "bob", score: 3000 },
          { username: "alice", score: 1122 },
        ],
        yourBest: 1122,
      })
    )
    render(<StretchTheJamGame />)
    expect(await screen.findByText("bob")).toBeInTheDocument()
    expect(screen.getByText("50:00")).toBeInTheDocument()
    expect(screen.getByText("alice").closest("li")!.className).toContain(
      "text-white"
    )
    expect(screen.getByText(/^Best:/)).toHaveTextContent("Best: 18:42")
    expect(screen.getByRole("button", { name: "Start" })).toBeInTheDocument()
  })

  it("handles a failed or malformed leaderboard response", async () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      status: "unauthenticated",
    } as never)
    fetchMock
      .mockResolvedValueOnce(json({}, false))
      .mockResolvedValueOnce(json({ leaderboard: "nope" }))
      .mockRejectedValueOnce(new Error("offline"))
    render(<StretchTheJamGame />)
    render(<StretchTheJamGame />)
    render(<StretchTheJamGame />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(screen.getAllByText("Log in to save your set")).toHaveLength(3)
    expect(screen.getAllByText("No sets yet. Be the first!")).toHaveLength(3)
  })

  it("draws at 1x when the browser reports no pixel ratio", () => {
    vi.stubGlobal("devicePixelRatio", 0)
    render(<StretchTheJamGame />)
    expect(document.querySelector("canvas")!.width).toBe(360)
  })

  it("does nothing without a 2D context", () => {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => null) as never
    render(<StretchTheJamGame />)
    expect(rafCallback).toBeNull()
  })

  it("plays a full set: five landed jams, then the recap and score", async () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    })
    fetchMock
      .mockResolvedValueOnce(json({ leaderboard: [], yourBest: null }))
      .mockResolvedValueOnce(
        json({ isNewBest: true, achievementAwarded: true })
      )
      .mockResolvedValueOnce(
        json({
          leaderboard: [{ username: "alice", score: 5000 }],
          yourBest: 5000,
        })
      )
    const { unmount } = render(<StretchTheJamGame />)
    // Presses before the set starts do nothing
    fireEvent.pointerDown(field())
    frames(2)
    fireEvent.click(screen.getByRole("button", { name: "Start" }))

    // Math.random is 0, so the set is the first five songs in order
    expect(screen.getByText("Tweezer")).toBeInTheDocument()
    expect(
      screen.getByText("Press and hold to start Tweezer")
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Set so far · 0:00" })
    ).toBeDisabled()

    // The first jam starts on the first press, with no wait
    fireEvent.pointerDown(field())
    frames(3)
    expect(jamTime()).not.toBe("0:00")
    expect(screen.getByText(/^Ripcord · 1\.\dx$/)).toBeInTheDocument()
    fireEvent.pointerCancel(field())
    fireEvent.pointerDown(landButton())
    expect(screen.getByText(/^Landed Tweezer at 0:0\d$/)).toBeInTheDocument()
    expect(vibrate).toHaveBeenLastCalledWith(20)
    expect(jamTime()).toBe("0:00")

    // A press straight after a jam ends doesn't start the next one
    fireEvent.pointerDown(field())
    frames(2)
    expect(
      screen.getByText("Press and hold to start Ghost")
    ).toBeInTheDocument()

    landAJam()
    landAJam()
    landAJam()
    expect(screen.getByText(/Song 5 of 5/)).toBeInTheDocument()
    landAJam()

    expect(screen.getByText("Set break!")).toBeInTheDocument()
    expect(screen.queryByText("Trainwreck")).toBeNull()
    const { score, longestJam } = JSON.parse(posts()[0][1].body)
    expect(score).toBeGreaterThan(0)
    expect(longestJam).toBeGreaterThan(0)
    expect(longestJam).toBeLessThan(score)
    expect(window.localStorage.getItem("fantasyphish_jam_best")).toBe(
      String(score)
    )
    expect(await screen.findByText("🎉 New personal best!")).toBeInTheDocument()
    expect(
      screen.getByText("🏆 Achievement unlocked: Type II!")
    ).toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByText(/^Best:/)).toHaveTextContent("Best: 83:20")
    )

    // A second set starts clean
    fireEvent.click(screen.getByRole("button", { name: "Play Again" }))
    expect(screen.queryByText("🎉 New personal best!")).toBeNull()
    expect(screen.getByText(/Song 1 of 5/)).toBeInTheDocument()
    unmount()
  })

  it("plays from the keyboard: Space or Up to lift, Enter to land", () => {
    // A browser that refuses to vibrate doesn't stop the game
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: () => {
        throw new Error("not allowed")
      },
    })
    render(<StretchTheJamGame />)
    // Keys do nothing before the set starts
    fireEvent.keyDown(window, { key: " " })
    fireEvent.keyDown(window, { key: "Enter" })
    fireEvent.keyUp(window, { key: " " })
    fireEvent.click(screen.getByRole("button", { name: "Start" }))

    fireEvent.keyDown(window, { key: " " })
    // A held key repeats; only the first one counts
    fireEvent.keyDown(window, { key: " ", repeat: true })
    fireEvent.keyDown(window, { key: "x" })
    frames(3)
    fireEvent.keyUp(window, { key: " " })
    fireEvent.keyUp(window, { key: "x" })
    expect(jamTime()).not.toBe("0:00")
    fireEvent.keyDown(window, { key: "Enter" })
    expect(screen.getByText(/^Landed Tweezer at/)).toBeInTheDocument()
    // Enter between jams has nothing to land
    fireEvent.keyDown(window, { key: "Enter" })
    expect(screen.getByText(/Song 2 of 5/)).toBeInTheDocument()
    // A long press doesn't open the browser's menu over the game
    expect(fireEvent.contextMenu(field())).toBe(false)

    frames(11)
    fireEvent.keyDown(window, { key: "ArrowUp" })
    frames(2)
    expect(landButton()).toBeEnabled()
    // Clicking the button lands it too
    fireEvent.click(landButton())
    expect(screen.getByText(/^Landed Ghost at/)).toBeInTheDocument()
  })

  it("ends the set on a trainwreck, which banks half its jam", async () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    })
    render(<StretchTheJamGame />)
    fireEvent.click(screen.getByRole("button", { name: "Start" }))
    landAJam()
    const landed = Number(
      screen.getByText(/^Landed Tweezer at/).textContent!.slice(-2)
    )
    wreckAJam(6)
    const [, minutes, seconds] = screen
      .getByText(/^Trainwreck · /)
      .textContent!.match(/(\d+):(\d\d)$/)!
    const banked = Number(minutes) * 60 + Number(seconds)

    expect(vibrate).toHaveBeenLastCalledWith(120)
    expect(screen.getByText("Trainwreck! Ghost fell apart")).toBeInTheDocument()
    expect(screen.queryByText("Set break!")).toBeNull()
    // The wrecked jam adds half its time to the set but can't be the longest
    // jam, and the other three songs are never played
    const { score, longestJam } = JSON.parse(posts()[0][1].body)
    expect(banked).toBeGreaterThan(0)
    expect(longestJam).toBe(landed)
    expect(score).toBe(landed + banked)
    expect(screen.getByRole("button", { name: "Play Again" })).toBeVisible()
  })

  it("doesn't submit a set with nothing landed or a signed-out one", () => {
    vi.mocked(useSession).mockReturnValue({
      data: null,
      status: "unauthenticated",
    } as never)
    const { rerender } = render(<StretchTheJamGame />)
    fireEvent.click(screen.getByRole("button", { name: "Start" }))
    // Landing a jam the moment it starts banks nothing
    for (let i = 0; i < 5; i++) {
      frames(11)
      fireEvent.pointerDown(field())
      fireEvent.pointerDown(landButton())
    }
    expect(screen.getByText("Set break!")).toBeInTheDocument()
    expect(posts()).toHaveLength(0)
    expect(window.localStorage.getItem("fantasyphish_jam_best")).toBeNull()

    // Signed out with a real score: kept in this browser only
    rerender(<StretchTheJamGame />)
    fireEvent.click(screen.getByRole("button", { name: "Play Again" }))
    for (let i = 0; i < 5; i++) landAJam()
    expect(posts()).toHaveLength(0)
    expect(window.localStorage.getItem("fantasyphish_jam_best")).not.toBeNull()
  })

  it("ignores a failed score submission", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ leaderboard: [] }))
      .mockResolvedValueOnce(json({}, false))
    render(<StretchTheJamGame />)
    fireEvent.click(screen.getByRole("button", { name: "Start" }))
    for (let i = 0; i < 5; i++) landAJam()
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(screen.queryByText("🎉 New personal best!")).toBeNull()
  })

  it("says nothing extra when the set isn't a new best", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ leaderboard: [] }))
      .mockResolvedValueOnce(
        json({ score: 9000, isNewBest: false, achievementAwarded: false })
      )
    render(<StretchTheJamGame />)
    fireEvent.click(screen.getByRole("button", { name: "Start" }))
    for (let i = 0; i < 5; i++) landAJam()
    // The leaderboard is fetched again once the score is in
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3))
    expect(screen.queryByText("🎉 New personal best!")).toBeNull()
    expect(screen.queryByText(/Achievement unlocked/)).toBeNull()
  })

  it("keeps going when the score request can't be sent", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ leaderboard: [] }))
      .mockRejectedValueOnce(new Error("offline"))
    render(<StretchTheJamGame />)
    fireEvent.click(screen.getByRole("button", { name: "Start" }))
    for (let i = 0; i < 5; i++) landAJam()
    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(screen.getByRole("button", { name: "Play Again" })).toBeEnabled()
  })
})
