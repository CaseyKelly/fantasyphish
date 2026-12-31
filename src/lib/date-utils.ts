import { format } from "date-fns"
import { formatInTimeZone } from "date-fns-tz"

// Timezone abbreviation mapping
const TIMEZONE_ABBR: Record<string, string> = {
  "America/New_York": "ET",
  "America/Chicago": "CT",
  "America/Denver": "MT",
  "America/Los_Angeles": "PT",
  "America/Phoenix": "MST",
  "America/Anchorage": "AKT",
  "America/Honolulu": "HST",
}

/**
 * Get a short, readable name for an IANA timezone: "ET", or what `Intl` calls
 * it ("India Time"). "local time" when `Intl` can't name it, as in browsers
 * from before `shortGeneric`. Never the raw identifier.
 */
export function getTimezoneAbbr(timezone: string): string {
  if (TIMEZONE_ABBR[timezone]) return TIMEZONE_ABBR[timezone]
  try {
    const name = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      timeZoneName: "shortGeneric",
    })
      .formatToParts()
      .find((part) => part.type === "timeZoneName")
    // Some have a country, "PT (Canada)", which is one bracket too many next to
    // a time that's already in brackets
    return name?.value.replace(/ \(.+\)$/, "") ?? "local time"
  } catch {
    return "local time"
  }
}

/**
 * Whether an IANA timezone identifier can be used for formatting. Some
 * browsers/WebViews report a placeholder like "Etc/Unknown" from
 * `Intl.DateTimeFormat().resolvedOptions().timeZone`, which date-fns-tz
 * can't format ("RangeError: Invalid time value").
 */
export function isValidTimeZone(timezone: string | undefined): boolean {
  if (!timezone || timezone === "Etc/Unknown") return false
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone })
    return true
  } catch {
    return false
  }
}

/**
 * Format a time-of-day in a given timezone as "7 PM", or "6:30 PM" when the
 * minutes aren't zero (e.g. a manually overridden show lock time).
 */
export function formatTimeOfDay(date: Date, timezone: string): string {
  const minutes = formatInTimeZone(date, timezone, "m")
  return formatInTimeZone(date, timezone, minutes === "0" ? "h a" : "h:mm a")
}

/**
 * Get the current hour (0-23) local to the given IANA timezone.
 * Used to make fixed-UTC cron schedules DST-safe: Vercel cron times
 * are UTC-only and don't shift with daylight saving, so a job that
 * needs to fire at a specific local time must be scheduled at both
 * possible UTC offsets and self-check the local hour before acting.
 */
export function getHourInTimezone(date: Date, timezone: string): number {
  const hourStr = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "numeric",
    hour12: false,
  }).format(date)
  // "24" is returned for midnight by some ICU implementations
  return parseInt(hourStr, 10) % 24
}

/**
 * Parse an ISO date string to a Date object in UTC
 * This avoids timezone conversion issues by parsing the date components directly
 *
 * @param isoDateString - ISO date string (e.g., "2025-12-28T00:00:00.000Z")
 * @returns Date object
 */
export function parseUTCDate(isoDateString: string): Date
/**
 * Parse a Date object to a Date object in UTC
 *
 * @param date - Date object
 * @returns Date object
 */
export function parseUTCDate(date: Date): Date
/**
 * Parse a Date object or ISO date string and format it
 *
 * @param date - Date object or ISO date string (e.g., "2025-12-28T00:00:00.000Z")
 * @param formatStr - Format string for date-fns format function
 * @returns Formatted date string
 */
export function parseUTCDate(date: Date | string, formatStr: string): string
export function parseUTCDate(
  dateInput: string | Date,
  formatStr?: string
): Date | string {
  // Convert Date objects to ISO strings
  const isoDateString =
    dateInput instanceof Date ? dateInput.toISOString() : dateInput

  // Validate input
  if (!isoDateString || typeof isoDateString !== "string") {
    throw new Error("Invalid date string provided")
  }

  // Extract YYYY-MM-DD from ISO string
  const datePart = isoDateString.split("T")[0]
  const [yearStr, monthStr, dayStr] = datePart.split("-")

  // Validate extracted components
  const year = parseInt(yearStr, 10)
  const month = parseInt(monthStr, 10)
  const day = parseInt(dayStr, 10)

  if (isNaN(year) || isNaN(month) || isNaN(day)) {
    throw new Error(`Invalid date components: ${datePart}`)
  }

  if (month < 1 || month > 12) {
    throw new Error(`Invalid month value: ${month}`)
  }

  if (day < 1 || day > 31) {
    throw new Error(`Invalid day value: ${day}`)
  }

  // Create date object (month is 0-indexed in JavaScript Date)
  // JavaScript's Date constructor will handle invalid dates by rolling over
  const dateObj = new Date(year, month - 1, day)

  // Validate that the date didn't roll over to a different month
  // (e.g., Feb 31 becomes Mar 3)
  if (
    dateObj.getFullYear() !== year ||
    dateObj.getMonth() !== month - 1 ||
    dateObj.getDate() !== day
  ) {
    throw new Error(
      `Invalid date: ${year}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")} does not exist`
    )
  }

  // Return formatted string or Date object
  return formatStr ? format(dateObj, formatStr) : dateObj
}
