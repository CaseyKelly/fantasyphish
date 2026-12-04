/**
 * Whether a request value looks like a show id (a cuid: letters and digits,
 * allowing `-` and `_`). Admin routes check this before using an id from a
 * request body, so nothing else (newlines included) reaches a query or a log.
 */
export function isShowId(value: unknown): value is string {
  return typeof value === "string" && /^[\w-]{1,64}$/.test(value)
}
