// @vitest-environment jsdom
import { describe, it, expect } from "vitest"
import { render } from "@testing-library/react"
import { PickOutcomeMark } from "./PickOutcomeMark"
import type { PickOutcome } from "@/lib/pick-view"

/** What a screen reader hears, and what a sighted player reads. */
function mark(outcome: PickOutcome, points: number, hasSlot = false) {
  const { container } = render(
    <PickOutcomeMark outcome={outcome} points={points} hasSlot={hasSlot} />
  )
  const spoken = container.querySelector(".sr-only")?.textContent
  const shown = [...container.querySelectorAll('[aria-hidden="true"]')]
    .map((el) => el.textContent)
    .join("")
  return { spoken, shown }
}

describe("PickOutcomeMark", () => {
  it("shows no points for a pending pick", () => {
    expect(mark("pending", 0)).toEqual({ spoken: "Pending", shown: "" })
  })

  it("shows 0 for a missed pick", () => {
    expect(mark("missed", 0)).toEqual({
      spoken: "Missed, 0 points",
      shown: "0",
    })
  })

  it("shows the point a played pick earned", () => {
    expect(mark("played", 1)).toEqual({
      spoken: "Played, 1 point",
      shown: "+1",
    })
  })

  it("names a slot hit and its full points", () => {
    expect(mark("slotHit", 3)).toEqual({
      spoken: "Slot hit, 3 points",
      shown: "+3",
    })
    expect(mark("slotHit", 3, true).spoken).toBe("Slot hit, 3 points")
  })

  it("sets an opener or encore pick played outside its slot apart", () => {
    expect(mark("played", 1, true)).toEqual({
      spoken: "Played elsewhere, 1 point",
      shown: "+1",
    })
  })
})
