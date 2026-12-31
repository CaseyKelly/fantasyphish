/**
 * The Meta Pixel, which tells Meta what people do here after seeing an ad.
 * Only `analytics.ts` uses it, and decides whether anything may be sent.
 *
 * Off unless `NEXT_PUBLIC_META_PIXEL_ID` is set, which it only should be in
 * production. Nothing about a player is ever sent: no email, name or id.
 */

const SCRIPT_URL = "https://connect.facebook.net/en_US/fbevents.js"

/** The names Meta knows these by. CompleteRegistration is one of its own */
const STANDARD_EVENTS = new Set<PixelEvent>([
  "PageView",
  "CompleteRegistration",
])

export type PixelEvent =
  "PageView" | "CompleteRegistration" | "PicksStarted" | "PicksSaved"

interface Fbq {
  (...args: unknown[]): void
  callMethod?: (...args: unknown[]) => void
  queue: unknown[][]
  push: Fbq
  loaded: boolean
  version: string
  disablePushState: boolean
}

declare global {
  interface Window {
    fbq?: Fbq
    _fbq?: Fbq
  }
}

/** Someone who asked not to be tracked, by either browser setting */
function optedOut(): boolean {
  const { doNotTrack, globalPrivacyControl } = navigator as Navigator & {
    globalPrivacyControl?: boolean
  }
  return doNotTrack === "1" || globalPrivacyControl === true
}

/**
 * The pixel sends the page's address and the one before it, and has no way to
 * redact them, so it stays quiet while either holds a one-time token or a
 * player's name, as profile pages do.
 */
function addressIsPrivate(): boolean {
  return [window.location.href, document.referrer].some((address) => {
    if (!address) return false
    const { pathname, searchParams } = new URL(address)
    return (
      searchParams.has("token") ||
      [pathname, ...searchParams.values()].some((part) =>
        part.includes("/user/")
      )
    )
  })
}

/** Meta's own loader: calls queue up until the script arrives */
function load(pixelId: string): Fbq {
  if (window.fbq) return window.fbq
  const fbq = ((...args: unknown[]) => {
    if (fbq.callMethod) fbq.callMethod(...args)
    else fbq.queue.push(args)
  }) as Fbq
  fbq.queue = []
  fbq.push = fbq
  fbq.loaded = true
  fbq.version = "2.0"
  // Page views are sent from here, so the checks above cover each one
  fbq.disablePushState = true
  window.fbq = fbq
  window._fbq = fbq

  const script = document.createElement("script")
  script.async = true
  script.src = SCRIPT_URL
  document.head.appendChild(script)

  // Without this it also sends button clicks and page details by itself
  fbq("set", "autoConfig", false, pixelId)
  fbq("init", pixelId)
  return fbq
}

export function sendToPixel(event: PixelEvent): void {
  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID
  if (!pixelId || typeof window === "undefined") return
  if (optedOut() || addressIsPrivate()) return
  load(pixelId)(
    STANDARD_EVENTS.has(event) ? "trackSingle" : "trackSingleCustom",
    pixelId,
    event
  )
}
