/** Where signing in leads when there is nowhere better to go. */
const DEFAULT_PATH = "/picks"

/**
 * Where to send a player after signing in: the page in `callbackUrl` when it
 * is on this site, else /picks. The value comes from the address bar, so
 * anyone can write a login link with another site in it. `origin` is this
 * site's (NextAuth sends absolute URLs, so those are accepted too).
 */
export function safeCallbackPath(
  callbackUrl: string | null,
  origin: string
): string {
  if (!callbackUrl) return DEFAULT_PATH

  let url: URL
  try {
    url = new URL(callbackUrl, origin)
  } catch {
    return DEFAULT_PATH
  }

  if (url.origin !== origin) return DEFAULT_PATH
  // "/..//other.site" is on this origin, but its path alone reads as a link to
  // the other site
  if (url.pathname.startsWith("//")) return DEFAULT_PATH

  return url.pathname + url.search + url.hash
}
