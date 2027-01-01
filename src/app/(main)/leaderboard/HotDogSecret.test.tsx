// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest"
import { fireEvent, render, screen } from "@testing-library/react"
import { HotDogSecret, TAPS_TO_OPEN } from "./HotDogSecret"
import { onHiddenGameOpen } from "@/lib/hidden-game"

const opened = vi.fn()
let unsubscribe: () => void

const hotDog = () => screen.getByText("hot dog")
const tap = (times = 1) => {
  for (let i = 0; i < times; i++) fireEvent.click(hotDog())
}
/** How hard the hot dog is shaking: 0 is still */
const shake = () => {
  const shaker = hotDog().parentElement!
  return shaker.classList.contains("fp-hot-dog-shake")
    ? Number(shaker.style.getPropertyValue("--fp-hot-dog-shake"))
    : 0
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  unsubscribe = onHiddenGameOpen(opened)
})

afterEach(() => {
  unsubscribe()
  opened.mockClear()
  vi.useRealTimers()
  Reflect.deleteProperty(navigator, "vibrate")
})

describe("HotDogSecret", () => {
  it("shakes harder with each tap, then opens the game and settles", () => {
    const vibrate = vi.fn()
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: vibrate,
    })
    render(
      <HotDogSecret>
        <span>hot dog</span>
      </HotDogSecret>
    )
    expect(shake()).toBe(0)

    for (let taps = 1; taps < TAPS_TO_OPEN; taps++) {
      tap()
      expect(shake()).toBe(taps)
      expect(vibrate).toHaveBeenLastCalledWith(10 * taps)
    }
    expect(opened).not.toHaveBeenCalled()

    tap()
    expect(opened).toHaveBeenCalledTimes(1)
    expect(shake()).toBe(0)
  })

  it("starts over after a pause", () => {
    render(
      <HotDogSecret>
        <span>hot dog</span>
      </HotDogSecret>
    )
    tap(TAPS_TO_OPEN - 1)
    vi.advanceTimersByTime(2000)
    tap()
    expect(shake()).toBe(1)
    expect(opened).not.toHaveBeenCalled()

    tap(TAPS_TO_OPEN - 1)
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it("keeps working where vibrating is refused", () => {
    Object.defineProperty(navigator, "vibrate", {
      configurable: true,
      value: () => {
        throw new Error("not allowed")
      },
    })
    render(
      <HotDogSecret>
        <span>hot dog</span>
      </HotDogSecret>
    )
    tap(TAPS_TO_OPEN)
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it("is skipped by the keyboard and screen readers", () => {
    render(
      <HotDogSecret>
        <span>hot dog</span>
      </HotDogSecret>
    )
    expect(screen.queryByRole("button")).toBeNull()
    expect(hotDog().closest("button")).toHaveAttribute("tabindex", "-1")
  })
})
