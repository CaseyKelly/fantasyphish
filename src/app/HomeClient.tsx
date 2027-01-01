"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { format } from "date-fns"
import { formatInTimeZone } from "date-fns-tz"
import * as Sentry from "@sentry/nextjs"
import { Target, ArrowRight, Trophy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DonutLogo } from "@/components/DonutLogo"
import { SongPicker } from "@/components/SongPicker"
import { getMaxPoints } from "@/lib/pick-rules"
import { GuestRegistrationModal } from "@/components/GuestRegistrationModal"
import { ShowStatusHeading } from "@/components/ShowStatusHeading"
import { useShowStatus } from "@/hooks/useShowStatus"
import type { ClientShow } from "@/lib/client-show"
import type { PickerSong } from "@/lib/picker-songs"
import {
  getTimezoneAbbr,
  parseUTCDate,
  formatTimeOfDay,
  isValidTimeZone,
} from "@/lib/date-utils"

/** The landing page, with a guest picker for the current show. */
export function HomeClient({ show }: { show: ClientShow | null }) {
  const [songs, setSongs] = useState<PickerSong[]>([])
  const [loading, setLoading] = useState(true)
  const status = useShowStatus(show)
  const [guestPicks, setGuestPicks] = useState<Array<{
    songId: string
    songName: string
    pickType: "OPENER" | "ENCORE" | "REGULAR"
    openerSet?: number | null
  }> | null>(null)

  const showId = show?.id
  useEffect(() => {
    async function fetchData() {
      try {
        const songsRes = await fetch(
          showId ? `/api/songs?showId=${showId}` : "/api/songs"
        )
        const songsData = await songsRes.json()
        setSongs(songsData.songs || [])
      } catch (error) {
        console.error("Error fetching data:", error)
      } finally {
        setLoading(false)
      }
    }

    fetchData()
  }, [showId])

  // Helper to format lock time with both venue and user local times
  const formatLockTime = (
    lockTime: string,
    timezone: string | null,
    showDate: string
  ) => {
    const lockDate = new Date(lockTime)

    // Parse showDate as UTC to avoid timezone conversion issues
    const formattedDate = parseUTCDate(showDate, "MMM d")

    if (timezone) {
      // Show venue time (7 PM MT)
      const venueTimeStr = formatTimeOfDay(lockDate, timezone)
      const venueTime = `${venueTimeStr} ${getTimezoneAbbr(timezone)}`

      // Get user's timezone. Some browsers/WebViews resolve this to a
      // bogus value (e.g. "Etc/Unknown") that date-fns-tz can't format,
      // so fall back to venue-only time if it can't be used.
      try {
        const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone

        if (isValidTimeZone(userTz)) {
          const userTimeStr = formatTimeOfDay(lockDate, userTz)
          const userTime = `${userTimeStr} ${getTimezoneAbbr(userTz)}`
          const userDate = formatInTimeZone(lockDate, userTz, "MMM d")

          if (userDate !== formattedDate) {
            return `${venueTime} on ${formattedDate} (${userTime} on ${userDate})`
          }
          // Only show local time if it's different from venue time
          if (userTimeStr !== venueTimeStr) {
            return `${venueTime} (${userTime}) on ${formattedDate}`
          }
        }
      } catch (err) {
        // Fall through to venue-only time below, but still report unexpected
        // failures so regressions beyond the known invalid-timezone case
        // don't go unnoticed.
        Sentry.captureException(err)
      }

      return `${venueTime} on ${formattedDate}`
    }

    return format(lockDate, "h:mm a 'on' MMM d, yyyy")
  }

  return (
    <div className="min-h-screen relative">
      {/* Repeating donut pattern background */}
      <div className="fixed inset-0 opacity-[0.09] pointer-events-none [mask-image:radial-gradient(120%_90%_at_50%_0%,black_35%,transparent_85%)]">
        <svg width="100%" height="100%">
          <defs>
            <pattern
              id="donut-pattern"
              x="0"
              y="0"
              width="120"
              height="120"
              patternUnits="userSpaceOnUse"
            >
              <circle
                cx="30"
                cy="30"
                r="22"
                stroke="#c23a3a"
                strokeWidth="12"
                fill="none"
              />
              <circle
                cx="150"
                cy="30"
                r="22"
                stroke="#c23a3a"
                strokeWidth="12"
                fill="none"
              />
              <circle
                cx="90"
                cy="90"
                r="22"
                stroke="#c23a3a"
                strokeWidth="12"
                fill="none"
              />
              <circle
                cx="-30"
                cy="90"
                r="22"
                stroke="#c23a3a"
                strokeWidth="12"
                fill="none"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#donut-pattern)" />
        </svg>
      </div>

      {/* Hero Section */}
      <header className="relative overflow-hidden">
        <nav className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center space-x-2 min-w-0">
              <DonutLogo size="md" className="sm:w-10 sm:h-10 flex-shrink-0" />
              <span className="text-lg sm:text-xl font-extrabold font-display text-white">
                FantasyPhish
              </span>
            </div>
            <div className="flex items-center gap-2 sm:gap-4 lg:gap-6">
              <Link
                href="/leaderboard"
                aria-label="Leaderboard"
                className="flex items-center space-x-2 p-2.5 sm:px-4 sm:py-2 bg-white/[0.06] border border-white/15 rounded-[10px] text-gray-100 hover:bg-white/[0.12] hover:border-white/25 backdrop-blur-md transition-all"
              >
                <Trophy
                  aria-hidden="true"
                  className="h-4 w-4 flex-shrink-0 text-phish-gold"
                />
                <span className="hidden sm:inline font-semibold">
                  Leaderboard
                </span>
              </Link>
              <div className="flex items-center gap-2 sm:gap-3">
                <Link
                  href="/login"
                  className="px-1 text-sm sm:text-base font-medium text-gray-200 hover:text-white transition-colors whitespace-nowrap"
                >
                  Log In
                </Link>
                <Link href="/register">
                  <Button className="whitespace-nowrap px-3 sm:px-4">
                    Sign Up
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </nav>

        <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-20 pb-8 sm:pb-12">
          <div className="text-center">
            <p className="inline-flex items-center gap-2 mb-6 px-3.5 py-1.5 rounded-full bg-white/[0.06] border border-white/15 backdrop-blur-md text-[11px] sm:text-sm font-semibold uppercase tracking-[0.14em] whitespace-nowrap text-gray-200">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-phish-gold"
              />
              Fantasy setlists for Phish fans
            </p>
            <h1 className="text-4xl sm:text-6xl lg:text-7xl font-extrabold font-display leading-[1.02] text-white mb-6 text-balance">
              You Knew{" "}
              <span className="bg-gradient-to-b from-[#f06a6a] to-[#cf3f3f] bg-clip-text text-transparent">
                They&apos;d Bust Out Fluffhead
              </span>
            </h1>
            <p className="text-lg sm:text-xl text-slate-200/90 max-w-2xl mx-auto text-pretty">
              Now prove it. Pick 13 songs before showtime, rack up points when
              Trey plays your calls, and show the lot who really knows
              what&apos;s coming.
            </p>
          </div>
        </div>
      </header>

      {/* Next Show Picker Section */}
      <section className="py-6 relative z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Solid background container */}
          <div className="surface backdrop-blur-xl rounded-3xl p-4 sm:p-8 relative">
            {loading ? (
              // Loading Skeleton
              <>
                {/* Header Skeleton */}
                <div className="text-center mb-6">
                  <div className="h-10 w-64 bg-white/[0.07] rounded-lg mx-auto mb-2 animate-pulse" />
                  <div className="h-6 w-48 bg-white/[0.07] rounded-lg mx-auto mb-2 animate-pulse" />
                  <div className="h-5 w-96 bg-white/[0.07] rounded-lg mx-auto mb-2 animate-pulse" />
                  <div className="h-4 w-72 bg-white/[0.07] rounded-lg mx-auto animate-pulse" />
                </div>

                {/* Search Bar Skeleton */}
                <div className="mb-6">
                  <div className="h-12 w-full bg-white/[0.07] rounded-lg animate-pulse" />
                </div>

                {/* Pick Sections Skeleton */}
                <div className="space-y-4">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="well rounded-xl overflow-hidden">
                      {/* Section Header */}
                      <div className="p-4 border-b border-white/10">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center space-x-3">
                            <div className="w-8 h-8 bg-white/10 rounded animate-pulse" />
                            <div className="h-6 w-32 bg-white/10 rounded animate-pulse" />
                          </div>
                          <div className="w-6 h-6 bg-white/10 rounded animate-pulse" />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Submit Button Skeleton */}
                <div className="mt-6">
                  <div className="h-12 w-full bg-white/[0.07] rounded-lg animate-pulse" />
                </div>
              </>
            ) : (
              show &&
              songs.length > 0 && (
                <>
                  {/* Header inside container */}
                  <div className="text-center mb-6">
                    <ShowStatusHeading
                      status={status}
                      as="h2"
                      className="text-3xl sm:text-4xl font-bold font-display text-white mb-2"
                    />
                    {show.tour && (
                      <p className="text-gray-400 text-lg mb-2">
                        {show.tour.name}
                      </p>
                    )}
                    <p className="text-gray-400 mb-2">
                      {show.venue} • {show.city}
                      {show.state && `, ${show.state}`} •{" "}
                      {parseUTCDate(show.showDate, "MMMM d, yyyy")}
                    </p>
                    {status === "open" && (
                      <p className="text-sm text-slate-400">
                        Picks lock at{" "}
                        {formatLockTime(
                          show.lockTime,
                          show.timezone,
                          show.showDate
                        )}
                      </p>
                    )}
                  </div>

                  {/* Song Picker */}
                  <SongPicker
                    show={show}
                    songs={songs}
                    guestMode={true}
                    onGuestSubmit={(picks) => setGuestPicks(picks)}
                  />
                </>
              )
            )}
          </div>
        </div>
      </section>

      {/* Guest Registration Modal */}
      {guestPicks && show && (
        <GuestRegistrationModal
          showId={show.id}
          picks={guestPicks}
          onClose={() => setGuestPicks(null)}
        />
      )}

      {/* Scoring Section */}
      <section className="py-20 bg-[#14232c]/55 border-y border-white/[0.06] relative z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mx-auto">
            <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-phish-gold mb-3">
              How it works
            </p>
            <h2 className="text-3xl sm:text-4xl font-bold font-display text-center text-white mb-10">
              Scoring
            </h2>

            <div className="surface backdrop-blur-xl rounded-2xl overflow-hidden relative z-10">
              <div className="divide-y divide-white/[0.07]">
                <div className="flex items-center justify-between gap-4 p-4 sm:p-6">
                  <div className="flex items-center space-x-4 min-w-0">
                    <Target className="h-6 w-6 text-[#e86a6a] flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-white">
                        Set Opener Picks
                      </p>
                      <p className="text-sm text-gray-400">
                        Call the first song of each set &mdash; still 1 pt if
                        it&apos;s played anywhere else
                      </p>
                    </div>
                  </div>
                  <span className="text-2xl font-bold font-display text-phish-gold whitespace-nowrap flex-shrink-0">
                    3 pts each
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4 p-4 sm:p-6">
                  <div className="flex items-center space-x-4 min-w-0">
                    <Target className="h-6 w-6 text-[#e86a6a] flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-white">Encore Pick</p>
                      <p className="text-sm text-gray-400">
                        Pick any song from the encore &mdash; still 1 pt if
                        it&apos;s played anywhere else
                      </p>
                    </div>
                  </div>
                  <span className="text-2xl font-bold font-display text-phish-gold whitespace-nowrap flex-shrink-0">
                    3 pts
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4 p-4 sm:p-6">
                  <div className="flex items-center space-x-4 min-w-0">
                    <Target className="h-6 w-6 text-gray-400 flex-shrink-0" />
                    <div className="min-w-0">
                      <p className="font-semibold text-white">Regular Picks</p>
                      <p className="text-sm text-gray-400">
                        The rest of your 13 picks &mdash; any song played
                        anywhere in the show
                      </p>
                    </div>
                  </div>
                  <span className="text-2xl font-bold font-display text-gray-200 whitespace-nowrap flex-shrink-0">
                    1 pt each
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4 p-6 bg-white/[0.05]">
                  <div className="min-w-0">
                    <p className="font-semibold text-white">Maximum Points</p>
                    <p className="text-sm text-gray-400">
                      Typical two-set show ({getMaxPoints(1)} for one set,{" "}
                      {getMaxPoints(3)} for three)
                    </p>
                  </div>
                  <span className="text-2xl font-bold font-display text-white whitespace-nowrap flex-shrink-0">
                    {getMaxPoints(2)} pts
                  </span>
                </div>
              </div>
            </div>
            <p className="mt-4 text-sm text-gray-400 text-center">
              Every show gets one opener pick per set, so single-set and
              three-set shows adjust how many regular picks you make. Opener and
              encore picks are never a penalty: they score like a regular pick
              when the song is played outside their slot.
            </p>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="relative py-20 bg-[radial-gradient(60%_80%_at_50%_100%,rgb(194_58_58/0.22),transparent_70%)]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
          <h2 className="text-3xl sm:text-4xl font-bold font-display text-white mb-6">
            Your Couch Tour Just Got Competitive
          </h2>
          <p className="text-lg text-gray-300 mb-8 max-w-xl mx-auto">
            Stop arguing in the group chat about who called it. Join the game,
            make your picks, and let the scoreboard do the talking.
          </p>
          <Link href="/register">
            <Button size="lg">
              Create Your Account
              <ArrowRight className="ml-2 h-5 w-5" />
            </Button>
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 py-8 bg-[#14232c] relative z-10 shadow-[0_100vh_0_100vh_#14232c]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-3">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center space-x-2">
              <DonutLogo size="sm" />
              <span className="font-bold font-display text-white">
                FantasyPhish
              </span>
            </div>
            <p className="text-sm text-gray-400">
              Setlist data provided by{" "}
              <a
                href="https://phish.net"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#f08a8a] underline decoration-[#f08a8a]/40 underline-offset-2 hover:text-white"
              >
                phish.net
              </a>
            </p>
          </div>
        </div>
      </footer>
    </div>
  )
}
