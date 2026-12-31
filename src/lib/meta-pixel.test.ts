// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { sendToPixel } from "./meta-pixel"

const scripts = () =>
  document.querySelectorAll('script[src*="connect.facebook.net"]')

function setReferrer(value: string) {
  Object.defineProperty(document, "referrer", { value, configurable: true })
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "123")
  window.history.replaceState(null, "", "/")
  setReferrer("")
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  delete window.fbq
  delete window._fbq
  scripts().forEach((script) => script.remove())
})

describe("sendToPixel", () => {
  it("loads once, with automatic events off, and queues what it's sent", () => {
    sendToPixel("PageView")
    sendToPixel("PicksStarted")
    expect(scripts()).toHaveLength(1)
    expect(window.fbq?.disablePushState).toBe(true)
    expect(window.fbq?.queue).toEqual([
      ["set", "autoConfig", false, "123"],
      ["init", "123"],
      ["trackSingle", "123", "PageView"],
      ["trackSingleCustom", "123", "PicksStarted"],
    ])
  })

  it("hands over to Meta's script once that has loaded", () => {
    sendToPixel("PageView")
    const callMethod = vi.fn()
    window.fbq!.callMethod = callMethod
    sendToPixel("CompleteRegistration")
    expect(callMethod).toHaveBeenCalledWith(
      "trackSingle",
      "123",
      "CompleteRegistration"
    )
  })

  it.each([
    ["no pixel id", () => vi.stubEnv("NEXT_PUBLIC_META_PIXEL_ID", "")],
    ["Do Not Track", () => vi.stubGlobal("navigator", { doNotTrack: "1" })],
    [
      "Global Privacy Control",
      () => vi.stubGlobal("navigator", { globalPrivacyControl: true }),
    ],
    [
      "a token in the address",
      () => window.history.replaceState(null, "", "/verify?token=secret"),
    ],
    [
      "a token in the referrer",
      () => setReferrer("https://fp.test/reset-password?a=1&token=secret"),
    ],
    [
      "a token whose name is encoded",
      () => window.history.replaceState(null, "", "/verify?%74oken=secret"),
    ],
    [
      "a player's profile in the address",
      () => window.history.replaceState(null, "", "/user/someone"),
    ],
    [
      "a player's profile in the referrer",
      () => setReferrer("https://fp.test/user/someone"),
    ],
    [
      "a profile to come back to after signing in",
      () =>
        window.history.replaceState(
          null,
          "",
          "/login?callbackUrl=%2Fuser%2Fsomeone"
        ),
    ],
    ["no window", () => vi.stubGlobal("window", undefined)],
  ])("sends nothing with %s", (_, arrange) => {
    arrange()
    sendToPixel("PageView")
    vi.unstubAllGlobals()
    expect(window.fbq).toBeUndefined()
    expect(scripts()).toHaveLength(0)
  })
})
