// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  carryInvitePrompt,
  claimInvitePrompt,
  dropCarriedInvitePrompt,
  isInvitePromptCarried,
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
    carryInvitePrompt("t1")
    expect(isInvitePromptCarried("t1")).toBe(true)
    expect(isInvitePromptCarried("t2")).toBe(false)
    expect(isInvitePromptCarried(undefined)).toBe(false)
    dropCarriedInvitePrompt()
    expect(isInvitePromptCarried("t1")).toBe(false)
  })
})
