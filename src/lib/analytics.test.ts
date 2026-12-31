import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import type { CaptureResult, PostHogConfig } from "posthog-js"

const posthog = {
  init: vi.fn(),
  identify: vi.fn(),
  capture: vi.fn(),
  reset: vi.fn(),
}
vi.mock("posthog-js", () => ({ default: posthog }))

const sendToPixel = vi.fn()
vi.mock("./meta-pixel", () => ({ sendToPixel }))

const SIGNED_OUT = { userId: undefined, impersonating: false }

// The module keeps the loaded client, so each test gets a fresh copy
let analytics: typeof import("./analytics")

beforeEach(async () => {
  vi.resetAllMocks()
  vi.resetModules()
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_test")
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "")
  analytics = await import("./analytics")
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

async function started() {
  analytics.startAnalytics(SIGNED_OUT)
  await vi.waitFor(() => expect(posthog.init).toHaveBeenCalled())
  return posthog.init.mock.calls[0][1] as PostHogConfig
}

function send(config: PostHogConfig, event: Partial<CaptureResult>) {
  const beforeSend = config.before_send as (
    e: CaptureResult | null
  ) => CaptureResult | null
  return beforeSend(event as CaptureResult)
}

describe("without a PostHog key", () => {
  it("does nothing", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "")
    analytics.startAnalytics({ userId: "u1", impersonating: false })
    analytics.track("logged_in")
    analytics.resetAnalytics()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(posthog.init).not.toHaveBeenCalled()
    expect(posthog.capture).not.toHaveBeenCalled()
  })
})

describe("with Do Not Track on", () => {
  it("never loads PostHog", async () => {
    vi.stubGlobal("navigator", { doNotTrack: "1" })
    analytics.startAnalytics({ userId: "u1", impersonating: false })
    analytics.track("logged_in")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(posthog.init).not.toHaveBeenCalled()
  })
})

describe("starting", () => {
  it("starts once, without identifying a signed-out visitor", async () => {
    const config = await started()
    analytics.startAnalytics(SIGNED_OUT)
    analytics.track("logged_in")
    await vi.waitFor(() => expect(posthog.capture).toHaveBeenCalled())
    expect(posthog.init).toHaveBeenCalledTimes(1)
    expect(posthog.init.mock.calls[0][0]).toBe("phc_test")
    expect(config.api_host).toBe("https://us.i.posthog.com")
    expect(config.session_recording.maskAllInputs).toBe(true)
    expect(posthog.identify).not.toHaveBeenCalled()
  })

  it("identifies a signed-in player by id only", async () => {
    analytics.startAnalytics({ userId: "u1", impersonating: false })
    await vi.waitFor(() => expect(posthog.identify).toHaveBeenCalled())
    expect(posthog.identify.mock.calls).toEqual([["u1"]])
  })

  it("uses the configured host", async () => {
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com")
    expect((await started()).api_host).toBe("https://eu.i.posthog.com")
  })

  it("survives a failed start", async () => {
    posthog.init.mockImplementation(() => {
      throw new Error("blocked")
    })
    await started()
    analytics.track("logged_in")
    analytics.identifyPlayer("u1")
    analytics.resetAnalytics()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(posthog.capture).not.toHaveBeenCalled()
  })
})

describe("events", () => {
  it("sends events with their properties, and resets on sign out", async () => {
    await started()
    const properties = { show_id: "s1", guest: false, editing: true }
    analytics.track("picks_saved", properties)
    analytics.resetAnalytics()
    await vi.waitFor(() => expect(posthog.reset).toHaveBeenCalled())
    expect(posthog.capture).toHaveBeenCalledWith("picks_saved", properties)
  })

  it("sends nothing while impersonating", async () => {
    const config = await started()
    analytics.startAnalytics({ userId: "target", impersonating: true })
    analytics.track("logged_in")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(posthog.identify).not.toHaveBeenCalled()
    expect(posthog.capture).not.toHaveBeenCalled()
    // Automatic events and recordings are dropped too
    expect(send(config, { event: "$pageview", properties: {} })).toBeNull()
    expect(send(config, { event: "$snapshot", properties: {} })).toBeNull()
  })
})

describe("the Meta Pixel", () => {
  it("hears about page views, picks and signups, by name only", () => {
    analytics.startAnalytics(SIGNED_OUT)
    analytics.trackPixelPageView()
    analytics.track("picks_started", {
      show_id: "s1",
      guest: true,
      editing: false,
    })
    analytics.track("picks_saved", { show_id: "s1", guest: true })
    analytics.track("signed_up", { with_picks: true })
    analytics.track("logged_in")
    expect(sendToPixel.mock.calls).toEqual([
      ["PageView"],
      ["PicksStarted"],
      ["PicksSaved"],
      ["CompleteRegistration"],
    ])
  })

  it("hears nothing until the session is known", () => {
    analytics.trackPixelPageView()
    analytics.track("signed_up", { with_picks: true })
    expect(sendToPixel).not.toHaveBeenCalled()
  })

  it("hears nothing while impersonating", () => {
    analytics.startAnalytics({ userId: "target", impersonating: true })
    analytics.trackPixelPageView()
    analytics.track("picks_saved", { show_id: "s1", guest: false })
    expect(sendToPixel).not.toHaveBeenCalled()
  })
})

describe("redacting tokens", () => {
  it("takes verify and reset tokens out of every property", async () => {
    const config = await started()
    const sent = send(config, {
      event: "$pageview",
      properties: {
        token: "phc_test",
        $referrer: "https://fp.test/verify?token=secret",
        nested: [{ href: "/reset-password?a=1&token=secret#x" }],
      },
      $set: { url: "/verify?token=secret" },
      $set_once: { $initial_current_url: "/verify?token=secret&b=2" },
    })
    expect(JSON.stringify(sent)).not.toContain("secret")
    expect(sent).toMatchObject({
      properties: {
        // PostHog's own project token has to stay
        token: "phc_test",
        nested: [{ href: "/reset-password?a=1&token=redacted#x" }],
      },
      $set_once: { $initial_current_url: "/verify?token=redacted&b=2" },
    })
  })

  it("masks them in recordings and passes the rest through", async () => {
    const config = await started()
    expect(config.mask_personal_data_properties).toBe(true)
    expect(config.custom_personal_data_properties).toContain("token")
    const mask = config.session_recording.maskCapturedNetworkRequestFn!
    expect(
      mask({ name: "/api/auth/verify?token=secret" } as Parameters<
        typeof mask
      >[0])
    ).toMatchObject({ name: "/api/auth/verify?token=redacted" })
    const snapshot = { event: "$snapshot", properties: { data: 1 } }
    expect(send(config, snapshot)).toBe(snapshot)
    const bare = send(config, { event: "x", properties: {} })
    expect(bare).toMatchObject({ event: "x", $set: undefined })
  })
})
