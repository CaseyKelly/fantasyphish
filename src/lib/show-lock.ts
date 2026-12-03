import type { Prisma } from "@prisma/client"
import { formatInTimeZone } from "date-fns-tz"
import { getSetlist, type PhishNetSetlist } from "@/lib/phishnet"
import {
  getShowLockTime,
  getTimezoneForLocation,
  isPastLockTime,
} from "@/lib/timezone"

interface ShowSchedule {
  showDate: Date
  timezone: string | null
  state: string | null
}

interface ShowLockTime extends ShowSchedule {
  lockTime: Date | null
}

export interface LockableShow extends ShowLockTime {
  setlistJson: Prisma.JsonValue
}

interface StartedOptions {
  now?: Date
  findSetlist?: (showDate: string) => Promise<PhishNetSetlist | null>
}

function getShowTimezone(show: ShowSchedule): string {
  return show.timezone || getTimezoneForLocation(show.state)
}

/**
 * The lock time to store for a show: the override if there is one, otherwise
 * 7 PM at the venue.
 */
export function computeLockTime(
  show: ShowSchedule & { lockTimeOverride: Date | null }
): Date {
  return (
    show.lockTimeOverride ??
    getShowLockTime(show.showDate, getShowTimezone(show))
  )
}

/** When a show's picks close by the clock. The stored lock time already includes any override. */
export function getLockTime(show: ShowLockTime): Date {
  return show.lockTime ?? getShowLockTime(show.showDate, getShowTimezone(show))
}

/**
 * Whether the lock time has passed. Leaderboards, streaks and scoring go by
 * this, so a show that starts early doesn't affect them until its lock time.
 */
export function hasLockTimePassed(
  show: ShowLockTime,
  now: Date = new Date()
): boolean {
  return isPastLockTime(getLockTime(show), now)
}

/** Whether a show's setlist has at least one song. Counts as not started if phish.net is down. */
export async function hasStarted(
  show: LockableShow,
  { now = new Date(), findSetlist = getSetlist }: StartedOptions = {}
): Promise<boolean> {
  const saved = show.setlistJson as { songs?: unknown[] } | null
  if (saved?.songs?.length) return true

  const showDate = show.showDate.toISOString().split("T")[0]
  const venueDate = formatInTimeZone(now, getShowTimezone(show), "yyyy-MM-dd")
  if (venueDate < showDate) return false

  const setlist = await findSetlist(showDate)
  return !!setlist?.songs.length
}

/**
 * Whether a show's picks are closed, because its lock time has passed or its
 * setlist has started.
 */
export async function isShowLocked(
  show: LockableShow,
  options: StartedOptions = {}
): Promise<boolean> {
  return (
    hasLockTimePassed(show, options.now) || (await hasStarted(show, options))
  )
}

export function lockTimePassedWhere(
  now: Date = new Date()
): Prisma.ShowWhereInput {
  return { lockTime: { lte: now } }
}

/**
 * Shows whose lock time is still ahead. SQL can't work out 7 PM for a show
 * with no stored lock time, so those match until their show date ends in UTC, which is the afternoon or
 * evening of the show in North America.
 */
export function lockTimeAheadWhere(
  now: Date = new Date()
): Prisma.ShowWhereInput {
  const today = new Date(now)
  today.setUTCHours(0, 0, 0, 0)
  return {
    OR: [
      { lockTime: { gt: now } },
      { lockTime: null, showDate: { gte: today } },
    ],
  }
}
