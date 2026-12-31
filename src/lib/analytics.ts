import type { CaptureResult, PostHog } from "posthog-js"
import { sendToPixel, type PixelEvent } from "@/lib/meta-pixel"

/**
 * Product analytics (PostHog). Every event the app sends itself goes through
 * `track()`; page views, clicks and session recordings are automatic.
 *
 * Off unless `NEXT_PUBLIC_POSTHOG_KEY` is set, which it only is in production,
 * so local, preview and CI traffic never reaches PostHog. The library loads in
 * its own chunk after the page, and nothing here ever throws or blocks: a
 * failed load just means no analytics.
 */

interface AnalyticsEvents {
  /**
   * The first song chosen on a picker, per visit. Carrying on from restored
   * picks sends nothing: they were started before.
   */
  picks_started: { show_id: string; guest: boolean; editing: boolean }
  /**
   * More songs chosen than at any point so far this visit, so the counts show
   * how far people get before giving up. Restored picks count as chosen
   * already. Swapping a song or adding one back sends nothing.
   */
  picks_progressed: {
    show_id: string
    guest: boolean
    picked: number
    total: number
  }
  /** A guest finished their picks and was asked to sign up or sign in */
  guest_signup_prompted: { show_id: string }
  /** Picks reached the server. `guest` means they were made before signing in */
  picks_saved: { show_id: string; guest: boolean; editing?: boolean }
  signed_up: { with_picks: boolean }
  email_verified: Record<string, never>
  logged_in: Record<string, never>
  /**
   * An invite handed over to be sent. For text and email that means the app
   * opened with the invite in it, not that it was sent.
   */
  invite_shared: {
    method: "text" | "email" | "copy" | "share_sheet"
    /** Opened from the menu, or the picker's line after a first save */
    source: "menu" | "picks_saved"
  }
}

/** The events Meta hears about too, by name only (see `meta-pixel.ts`) */
const PIXEL_EVENTS: Partial<Record<keyof AnalyticsEvents, PixelEvent>> = {
  picks_started: "PicksStarted",
  picks_saved: "PicksSaved",
  signed_up: "CompleteRegistration",
}

let client: Promise<PostHog | null> | null = null
let impersonating = false
/** Until then nobody can say whether this is an impersonation */
let sessionKnown = false

/** Verify and reset-password links carry one-time tokens in the URL */
export function redactTokens(text: string): string {
  return text.replace(/([?&]token=)[^&#\s"\\]+/g, "$1redacted")
}

function redactProperties<T extends object | undefined>(properties: T): T {
  return properties && JSON.parse(redactTokens(JSON.stringify(properties)))
}

/** The last stop before anything is sent, recordings included */
function beforeSend(event: CaptureResult | null): CaptureResult | null {
  if (!event || impersonating) return null
  // Recordings are large, and mask their own URLs through the config below
  if (event.event === "$snapshot") return event
  return {
    ...event,
    properties: redactProperties(event.properties),
    $set: redactProperties(event.$set),
    $set_once: redactProperties(event.$set_once),
  }
}

function load(): Promise<PostHog | null> | null {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (!key || impersonating) return null
  // PostHog's own `respect_dnt` still loads the library and calls its servers
  if (typeof navigator !== "undefined" && navigator.doNotTrack === "1") {
    return null
  }
  client ??= import("posthog-js")
    .then(({ default: posthog }) => {
      posthog.init(key, {
        api_host:
          process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://us.i.posthog.com",
        defaults: "2026-08-30",
        mask_personal_data_properties: true,
        custom_personal_data_properties: ["token"],
        before_send: beforeSend,
        session_recording: {
          maskAllInputs: true,
          maskCapturedNetworkRequestFn: (request) => ({
            ...request,
            name: request.name && redactTokens(request.name),
          }),
        },
      })
      return posthog
    })
    .catch(() => null)
  return client
}

/**
 * Starts analytics once the session is known. An admin impersonating a player
 * sends nothing, so their clicks never count as the player's.
 */
export function startAnalytics(session: {
  userId: string | undefined
  impersonating: boolean
}): void {
  impersonating = session.impersonating
  sessionKnown = true
  if (session.userId) identifyPlayer(session.userId)
  else void load()
}

/** Ties this browser's events to a player, by id only (never their email) */
export function identifyPlayer(userId: string): void {
  void load()?.then((posthog) => posthog?.identify(userId))
}

export function track<E extends keyof AnalyticsEvents>(
  event: E,
  ...[properties]: AnalyticsEvents[E] extends Record<string, never>
    ? []
    : [AnalyticsEvents[E]]
): void {
  void load()?.then((posthog) => posthog?.capture(event, properties))
  const pixelEvent = PIXEL_EVENTS[event]
  if (pixelEvent && sessionKnown && !impersonating) sendToPixel(pixelEvent)
}

/** A page view for the Meta Pixel. PostHog records its own */
export function trackPixelPageView(): void {
  if (sessionKnown && !impersonating) sendToPixel("PageView")
}

/**
 * On sign out, so the next person on this browser is someone new. An expired
 * session doesn't count: it's nearly always the same player coming back.
 */
export function resetAnalytics(): void {
  void client?.then((posthog) => posthog?.reset())
}
