import { describe, it, expect } from "vitest"
import { safeCallbackPath } from "@/lib/callback-path"

const ORIGIN = "https://fantasyphish.com"

describe("safeCallbackPath", () => {
  it.each([
    ["/leaderboard", "/leaderboard"],
    ["/pick/show-1?from=email#encore", "/pick/show-1?from=email#encore"],
    // NextAuth sends absolute URLs
    [`${ORIGIN}/results?x=1`, "/results?x=1"],
  ])("keeps a page on this site: %s", (callbackUrl, path) => {
    expect(safeCallbackPath(callbackUrl, ORIGIN)).toBe(path)
  })

  it.each([
    null,
    "",
    "https://evil.example/login",
    "//evil.example",
    "/\\evil.example",
    "/\t/evil.example",
    "https://fantasyphish.com.evil.example/",
    "http://fantasyphish.com/picks",
    "javascript:alert(1)",
    "http://[bad",
    // On this origin, but the path alone links to the other site
    "/..//evil.example",
    `${ORIGIN}//evil.example`,
  ])("falls back to /picks for %j", (callbackUrl) => {
    expect(safeCallbackPath(callbackUrl, ORIGIN)).toBe("/picks")
  })
})
