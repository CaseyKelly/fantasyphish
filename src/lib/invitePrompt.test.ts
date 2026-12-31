// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  carryInvitePrompt,
  claimInvitePrompt,
  dropCarriedInvitePrompt,
  isInvitePromptCarried,
  settleCarriedInvitePrompt,
} from "./invitePrompt"

beforeEach(() => {
  window.localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("claimInvitePrompt", () => {
  it("says yes once per player and tour", () => {
    expect(claimInvitePrompt("u1", "t1", false)).toBe(true)
    expect(claimInvitePrompt("u1", "t1", false)).toBe(false)
    expect(claimInvitePrompt("u1", "t2", false)).toBe(true)
    expect(claimInvitePrompt("u2", "t1", false)).toBe(true)
  })

  it("uses the tour up on an update to picks saved before", () => {
    expect(claimInvitePrompt("u1", "t1", true)).toBe(false)
    expect(claimInvitePrompt("u1", "t1", false)).toBe(false)
  })

  it("leaves everything else in localStorage alone", () => {
    window.localStorage.setItem("fp:draft-picks:v1:u1:show-1", "draft")
    claimInvitePrompt("u1", "t1", false)
    expect(window.localStorage.getItem("fp:draft-picks:v1:u1:show-1")).toBe(
      "draft"
    )
  })

  it("says no when localStorage is unavailable", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied")
    })
    expect(claimInvitePrompt("u1", "t1", false)).toBe(false)
  })
})

describe("carryInvitePrompt", () => {
  it("hands the line to a picker on the same tour until it's dropped", () => {
    expect(isInvitePromptCarried("t1")).toBe(false)
    expect(isInvitePromptCarried(undefined)).toBe(false)
    carryInvitePrompt("u1", "t1")
    expect(isInvitePromptCarried("t1")).toBe(true)
    expect(isInvitePromptCarried("t2")).toBe(false)
    expect(isInvitePromptCarried(undefined)).toBe(false)
    dropCarriedInvitePrompt()
    expect(isInvitePromptCarried("t1")).toBe(false)
  })
})

describe("settleCarriedInvitePrompt", () => {
  it("leaves the tour used up when the line was shown", () => {
    claimInvitePrompt("u1", "t1", false)
    carryInvitePrompt("u1", "t1")
    settleCarriedInvitePrompt(true)
    expect(isInvitePromptCarried("t1")).toBe(false)
    expect(claimInvitePrompt("u1", "t1", false)).toBe(false)
  })

  it("holds an unseen line for the next first save, not an update", () => {
    claimInvitePrompt("u1", "t1", false)
    carryInvitePrompt("u1", "t1")
    settleCarriedInvitePrompt(false)
    expect(isInvitePromptCarried("t1")).toBe(false)
    expect(claimInvitePrompt("u1", "t1", true)).toBe(false)
    expect(claimInvitePrompt("u1", "t1", false)).toBe(true)
    expect(claimInvitePrompt("u1", "t1", false)).toBe(false)
  })

  it("does nothing without a carried line", () => {
    settleCarriedInvitePrompt(false)
    expect(window.localStorage).toHaveLength(0)
  })

  it("survives localStorage being unavailable", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("denied")
    })
    carryInvitePrompt("u1", "t1")
    settleCarriedInvitePrompt(false)
    expect(warn).toHaveBeenCalled()
    expect(isInvitePromptCarried("t1")).toBe(false)
  })
})
