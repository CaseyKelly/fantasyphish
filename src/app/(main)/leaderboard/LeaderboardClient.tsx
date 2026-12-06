"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import {
  Trophy,
  Medal,
  User,
  Users,
  TrendingUp,
  Calendar,
  MapPin,
  Check,
  ChevronDown,
  ChevronRight,
  Radio,
  ScrollText,
  Clock,
} from "lucide-react"
import { Card, CardContent, CardHeader } from "@/components/ui/card"
import { parseUTCDate } from "@/lib/date-utils"
import { useRefetchOnReturn } from "@/hooks/useRefetchOnReturn"
import { getOpenerLabel, getOpenerSet } from "@/lib/pick-rules"
import type { ShowStatus } from "@/lib/show-state"

interface Pick {
  songName: string
  wasPlayed: boolean | null
  pointsEarned: number
  pickType: string
  openerSet: number | null
}

interface ShowPicks {
  show: {
    id: string
    showDate: Date
    venue: string
    city: string | null
    state: string | null
    setCount: number
  }
  totalPoints: number
  picks: Pick[]
}

interface LeaderboardEntry {
  userId: string
  username: string
  totalPoints: number
  showsPlayed: number
  avgPoints: number
  rank: number
  showStreak: number | null
  picksByShow: ShowPicks[]
}

/**
 * The tour card: the tour the leaderboard is about, and its show still to
 * come (an empty venue when there is none).
 */
interface TourCard {
  venue: string
  city: string | null
  state: string | null
  showDate: Date
  tour: {
    name: string
    startDate: Date
    endDate: Date | null
    status: "FUTURE" | "ACTIVE" | "COMPLETED" | "CLOSED"
  } | null
}

interface CurrentShowInfo {
  showDate: Date
  venue: string
  city: string | null
  state: string | null
  status: ShowStatus
}

interface SetlistSong {
  song: string
  set: string
  position: number
  footnote: string
}

interface CurrentShowSetlist {
  songs: SetlistSong[]
  setlistNotes: string
}

interface LeaderboardClientProps {
  tourLeaderboard: LeaderboardEntry[]
  showLeaderboard: LeaderboardEntry[]
  currentShow: CurrentShowInfo | null
  currentShowSetlist: CurrentShowSetlist | null
  tourCard: TourCard | null
  currentUserId: string | null
  hasPastTours: boolean
}

type View = "show" | "tour"

function StreakFlame({ streak }: { streak: number | null }) {
  if (streak === null) return null
  return (
    <span
      className="ml-1.5 text-xs font-semibold text-orange-400"
      title={`${streak}-show streak`}
      aria-label={`${streak}-show streak`}
    >
      🔥{streak}
    </span>
  )
}

function getRankIcon(rank: number) {
  switch (rank) {
    case 1:
      return <Trophy className="h-6 w-6 text-yellow-500" />
    case 2:
      return <Medal className="h-6 w-6 text-gray-400" />
    case 3:
      return <Medal className="h-6 w-6 text-amber-600" />
    default:
      return (
        <span className="w-6 h-6 flex items-center justify-center text-slate-400 font-medium">
          {rank}
        </span>
      )
  }
}

function locationLabel(place: {
  venue: string
  city: string | null
  state: string | null
}) {
  return `${place.venue}${place.city ? `, ${place.city}` : ""}${
    place.state ? `, ${place.state}` : ""
  }`
}

const PODIUM_SPOT_STYLES = {
  2: {
    place: "2nd",
    rankLabel: "Silver",
    rankNum: 2,
    wrapClass: "flex-col items-center flex-1",
    avatarClass:
      "w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-gray-300 to-gray-500 flex items-center justify-center shadow-lg",
    badgeClass:
      "absolute -top-1 -right-1 w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-slate-700 border-2 border-gray-400 flex items-center justify-center",
    badgeTextClass: "text-xs sm:text-sm font-bold text-gray-300",
    nameClass:
      "font-semibold text-sm sm:text-base text-white hover:text-gray-300 transition-colors text-center mb-1 line-clamp-1 max-w-full",
    chipClass:
      "px-2.5 py-1 rounded-full bg-gray-300/10 border border-gray-400/40 text-white font-semibold text-xs sm:text-sm hover:bg-gray-300/20 hover:text-gray-300 transition-colors line-clamp-1 max-w-[9rem]",
    pointsClass: "text-xl sm:text-2xl font-bold text-gray-300 mb-2",
    podiumBarClass:
      "w-full bg-gradient-to-t from-gray-400/30 to-gray-300/30 rounded-t-lg border-2 border-gray-400/50 px-3 py-3 sm:py-4 flex flex-col items-center",
    rankLabelClass: "text-xs text-gray-300 font-medium",
    rankNumClass:
      "text-2xl sm:text-3xl font-bold font-display text-gray-200 mt-1",
    icon: <Medal className="h-8 w-8 sm:h-10 sm:w-10 text-white" />,
  },
  1: {
    place: "1st",
    rankLabel: "Gold",
    rankNum: 1,
    wrapClass: "flex-col items-center flex-1",
    avatarClass:
      "w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-gradient-to-br from-yellow-300 via-yellow-400 to-yellow-600 flex items-center justify-center shadow-2xl shadow-yellow-500/50 animate-pulse",
    badgeClass:
      "absolute -top-1 -right-1 w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-700 border-2 border-yellow-400 flex items-center justify-center",
    badgeTextClass: "text-sm sm:text-base font-bold text-yellow-400",
    nameClass:
      "font-bold text-base sm:text-lg text-yellow-400 hover:text-yellow-300 transition-colors text-center mb-1 line-clamp-1 max-w-full",
    chipClass:
      "px-2.5 py-1 rounded-full bg-yellow-400/10 border border-yellow-400/40 text-yellow-400 font-bold text-sm sm:text-base hover:bg-yellow-400/20 hover:text-yellow-300 transition-colors line-clamp-1 max-w-[9rem]",
    pointsClass: "text-2xl sm:text-3xl font-bold text-yellow-400 mb-2",
    podiumBarClass:
      "w-full bg-gradient-to-t from-yellow-600/30 to-yellow-400/30 rounded-t-lg border-2 border-yellow-400/50 px-3 py-5 sm:py-6 flex flex-col items-center",
    rankLabelClass: "text-xs text-yellow-300 font-medium",
    rankNumClass:
      "text-3xl sm:text-4xl font-bold font-display text-yellow-400 mt-1",
    icon: <Trophy className="h-10 w-10 sm:h-12 sm:w-12 text-yellow-900" />,
  },
  3: {
    place: "3rd",
    rankLabel: "Bronze",
    rankNum: 3,
    wrapClass: "flex-col items-center flex-1",
    avatarClass:
      "w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-amber-600 to-amber-800 flex items-center justify-center shadow-lg",
    badgeClass:
      "absolute -top-1 -right-1 w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-slate-700 border-2 border-amber-600 flex items-center justify-center",
    badgeTextClass: "text-xs sm:text-sm font-bold text-amber-400",
    nameClass:
      "font-semibold text-sm sm:text-base text-white hover:text-amber-300 transition-colors text-center mb-1 line-clamp-1 max-w-full",
    chipClass:
      "px-2.5 py-1 rounded-full bg-amber-600/10 border border-amber-600/40 text-white font-semibold text-xs sm:text-sm hover:bg-amber-600/20 hover:text-amber-300 transition-colors line-clamp-1 max-w-[9rem]",
    pointsClass: "text-xl sm:text-2xl font-bold text-amber-500 mb-2",
    podiumBarClass:
      "w-full bg-gradient-to-t from-amber-700/30 to-amber-600/30 rounded-t-lg border-2 border-amber-600/50 px-3 py-2 sm:py-3 flex flex-col items-center",
    rankLabelClass: "text-xs text-amber-400 font-medium",
    rankNumClass:
      "text-2xl sm:text-3xl font-bold font-display text-amber-500 mt-1",
    icon: <Medal className="h-8 w-8 sm:h-10 sm:w-10 text-amber-200" />,
  },
} as const

function Podium({ entries }: { entries: LeaderboardEntry[] }) {
  // Group entries by their actual competition rank (1, 2, 3) so ties land in
  // the same podium spot instead of being spread across positions 0/1/2.
  const groupedByRank = new Map<number, LeaderboardEntry[]>()
  for (const entry of entries) {
    if (entry.rank > 3) continue
    const group = groupedByRank.get(entry.rank)
    if (group) {
      group.push(entry)
    } else {
      groupedByRank.set(entry.rank, [entry])
    }
  }

  // With all three spots filled, use the classic 2-1-3 podium arrangement.
  // Otherwise (e.g. only 1st and 2nd), fall back to rank order so 1st place
  // is always on the left.
  const spotOrder = groupedByRank.has(3)
    ? ([2, 1, 3] as const)
    : ([1, 2, 3] as const)

  const podiumSpots = spotOrder
    .map((rankNum) => {
      const group = groupedByRank.get(rankNum)
      if (!group || group.length === 0) return null
      return { ...PODIUM_SPOT_STYLES[rankNum], tiedEntries: group }
    })
    .filter((spot): spot is NonNullable<typeof spot> => spot !== null)

  return (
    <Card className="bg-gradient-to-b from-[#233d4d]/80 to-[#1e3340]/80 border-2 border-[#4a6b7d]/60">
      <CardContent className="py-8 px-4">
        <div
          className="flex items-end justify-center gap-4 sm:gap-8 max-w-3xl mx-auto"
          role="region"
          aria-label="Leaderboard podium"
        >
          {podiumSpots.map((spot) => {
            const isTie = spot.tiedEntries.length > 1
            return (
              <div key={spot.place} className={`flex ${spot.wrapClass}`}>
                <div className="mb-3 relative">
                  <div className={spot.avatarClass}>{spot.icon}</div>
                  <div className={spot.badgeClass}>
                    <span className={spot.badgeTextClass}>{spot.rankNum}</span>
                  </div>
                </div>
                {isTie ? (
                  <div className="flex flex-wrap justify-center gap-1.5 mb-1 max-w-[10rem] sm:max-w-[13rem]">
                    {spot.tiedEntries.map((entry) => (
                      <Link
                        key={entry.userId}
                        href={`/user/${entry.username}`}
                        className={spot.chipClass}
                        aria-label={`Tied for ${spot.place} place: ${entry.username}`}
                      >
                        {entry.username}
                      </Link>
                    ))}
                  </div>
                ) : (
                  <Link
                    href={`/user/${spot.tiedEntries[0].username}`}
                    className={spot.nameClass}
                    aria-label={`${spot.place} place: ${spot.tiedEntries[0].username}`}
                  >
                    {spot.tiedEntries[0].username}
                  </Link>
                )}
                <div className={spot.pointsClass}>
                  {spot.tiedEntries[0].totalPoints}
                </div>
                <div className={spot.podiumBarClass}>
                  <div className="flex items-center gap-1.5">
                    <span className={spot.rankLabelClass}>
                      {spot.rankLabel}
                    </span>
                    {isTie && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-orange-500/15 border border-orange-400/40 text-orange-300 text-[10px] font-semibold uppercase tracking-wide">
                        <Users className="h-2.5 w-2.5" />
                        Tie
                      </span>
                    )}
                  </div>
                  <div className={spot.rankNumClass}>{spot.place}</div>
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function formatPoints(points: number): string {
  return `${points} ${points === 1 ? "pt" : "pts"}`
}

// Expanded rows start with only the most recent shows so a full-tour
// history (19+ shows) doesn't push the rest of the table thousands of
// pixels down the page
const INITIAL_SHOWS_VISIBLE = 3

function ShowPickDetail({ picksByShow }: { picksByShow: ShowPicks[] }) {
  const [showAll, setShowAll] = useState(false)
  // Hiding a single show saves nothing over just showing it
  const isCollapsible = picksByShow.length > INITIAL_SHOWS_VISIBLE + 1
  const visibleShows =
    showAll || !isCollapsible
      ? picksByShow
      : picksByShow.slice(0, INITIAL_SHOWS_VISIBLE)
  const hiddenCount = picksByShow.length - visibleShows.length

  return (
    <div className="space-y-4">
      {visibleShows.map((showPicks) => {
        const openerPicks = showPicks.picks
          .filter((p) => p.pickType === "OPENER")
          .sort((a, b) => getOpenerSet(a) - getOpenerSet(b))
        const encorePicks = showPicks.picks.filter(
          (p) => p.pickType === "ENCORE"
        )
        const regularPicks = showPicks.picks.filter(
          (p) => p.pickType === "REGULAR"
        )

        return (
          <div
            key={showPicks.show.id}
            className="border-2 border-[#4a6b7d]/40 rounded-lg p-3 bg-[#233d4d]/30"
          >
            <div className="flex items-start justify-between gap-3 mb-3 pb-2 border-b-2 border-[#4a6b7d]/40">
              <Link
                href={`/results_detail/${showPicks.show.id}`}
                className="group min-w-0 text-xs text-slate-400 hover:text-white transition-colors"
              >
                {new Date(showPicks.show.showDate).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "UTC",
                })}{" "}
                • {locationLabel(showPicks.show)}
                <span className="ml-1.5 inline-flex items-center gap-0.5 font-medium text-[#d64545] group-hover:underline whitespace-nowrap">
                  Setlist
                  <ChevronRight aria-hidden="true" className="h-3 w-3" />
                </span>
              </Link>
              <div className="text-xs font-semibold text-orange-400 whitespace-nowrap">
                {formatPoints(showPicks.totalPoints)}
              </div>
            </div>

            {openerPicks.map((openerPick) => (
              <div key={getOpenerSet(openerPick)} className="mb-2">
                <div className="text-xs font-medium text-slate-500 mb-1">
                  {getOpenerLabel(
                    openerPick.openerSet,
                    showPicks.show.setCount
                  )}
                </div>
                <div
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs ${
                    openerPick.pointsEarned > 0
                      ? "bg-green-500/20 text-green-400 border-2 border-green-500/30"
                      : "bg-[#4a6b7d]/30 text-slate-400 border-2 border-[#4a6b7d]/40"
                  }`}
                >
                  {openerPick.pointsEarned > 0 && <Check className="h-3 w-3" />}
                  <span>{openerPick.songName}</span>
                </div>
              </div>
            ))}

            {regularPicks.length > 0 && (
              <div className="mb-2">
                <div className="text-xs font-medium text-slate-500 mb-1">
                  Regular Picks
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {regularPicks.map((pick, idx) => (
                    <div
                      key={idx}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs ${
                        pick.pointsEarned > 0
                          ? "bg-green-500/20 text-green-400 border-2 border-green-500/30"
                          : "bg-[#4a6b7d]/30 text-slate-400 border-2 border-[#4a6b7d]/40"
                      }`}
                    >
                      {pick.pointsEarned > 0 && <Check className="h-3 w-3" />}
                      <span>{pick.songName}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {encorePicks.length > 0 && (
              <div>
                <div className="text-xs font-medium text-slate-500 mb-1">
                  Encore
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {encorePicks.map((pick, idx) => (
                    <div
                      key={idx}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs ${
                        pick.pointsEarned > 0
                          ? "bg-green-500/20 text-green-400 border-2 border-green-500/30"
                          : "bg-[#4a6b7d]/30 text-slate-400 border-2 border-[#4a6b7d]/40"
                      }`}
                    >
                      {pick.pointsEarned > 0 && <Check className="h-3 w-3" />}
                      <span>{pick.songName}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      })}
      {isCollapsible && (
        <button
          type="button"
          onClick={() => setShowAll((all) => !all)}
          className="w-full py-2 rounded-lg border-2 border-[#4a6b7d]/40 text-sm font-medium text-slate-300 hover:text-white hover:bg-[#4a6b7d]/20 transition-colors"
        >
          {showAll
            ? "Show fewer shows"
            : `Show ${hiddenCount} earlier ${hiddenCount === 1 ? "show" : "shows"}`}
        </button>
      )}
    </div>
  )
}

function formatSetName(set: string): string {
  const lower = set.toLowerCase()
  if (lower === "e") return "Encore"
  const encoreMatch = lower.match(/^e(\d+)$/)
  if (encoreMatch) return `Encore ${encoreMatch[1]}`
  return `Set ${set}`
}

function SetlistSection({ setlist }: { setlist: CurrentShowSetlist }) {
  const [isOpen, setIsOpen] = useState(false)

  const setlistBySets = setlist.songs.reduce(
    (acc, song) => {
      if (!acc[song.set]) {
        acc[song.set] = []
      }
      acc[song.set].push(song)
      return acc
    },
    {} as Record<string, SetlistSong[]>
  )

  return (
    <Card className="border-2 border-[#4a6b7d]/60">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        className="w-full flex items-center justify-between p-4 sm:p-6 text-left"
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-2">
          <ScrollText className="h-5 w-5 text-cyan-400" />
          <h2 className="text-lg font-bold font-display text-white">Setlist</h2>
        </div>
        <ChevronDown
          className={`h-5 w-5 text-slate-400 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>
      <div
        className={`grid transition-all duration-300 ease-in-out ${
          isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
        }`}
      >
        <div className="overflow-hidden">
          <div className="px-4 pt-1 pb-4 sm:px-6 sm:pb-6 space-y-4">
            {setlist.setlistNotes && setlist.setlistNotes.length > 0 && (
              <p className="text-sm text-slate-300 whitespace-pre-line leading-relaxed">
                {setlist.setlistNotes}
              </p>
            )}
            {Object.entries(setlistBySets).map(([setName, songs]) => (
              <div key={setName}>
                <h3 className="text-sm font-semibold text-slate-400 uppercase mb-2">
                  {formatSetName(setName)}
                </h3>
                <div className="space-y-1">
                  {songs.map((song, idx) => (
                    <div
                      key={idx}
                      className="flex items-center gap-3 py-1.5 border-b-2 border-[#4a6b7d]/40"
                    >
                      <span className="text-slate-500 w-6 text-right text-sm">
                        {song.position}
                      </span>
                      <span className="text-slate-200">{song.song}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Card>
  )
}

function LeaderboardTable({
  entries,
  currentUserId,
  showsColumn,
  expandedUserIds,
  onToggle,
}: {
  entries: LeaderboardEntry[]
  currentUserId: string | null
  showsColumn: boolean
  expandedUserIds: Set<string>
  onToggle: (userId: string) => void
}) {
  return (
    <Card>
      <CardHeader className="border-b-2 border-[#4a6b7d]/60 px-3 sm:px-6">
        <div className="grid grid-cols-12 text-sm font-medium text-slate-400 gap-2 items-center">
          <div className="col-span-1">
            <span className="sr-only">Rank</span>
          </div>
          {showsColumn ? (
            <>
              <div className="col-span-5 sm:col-span-3">Player</div>
              <div className="col-span-3 sm:col-span-2 text-center">Shows</div>
              <div className="col-span-2 text-center hidden sm:block">Avg</div>
              <div className="col-span-2 text-right">Points</div>
              <div className="col-span-1 sm:col-span-2">
                <span className="sr-only">View picks</span>
              </div>
            </>
          ) : (
            <>
              <div className="col-span-7 sm:col-span-8">Player</div>
              <div className="col-span-3 sm:col-span-2 text-right">Points</div>
              <div className="col-span-1">
                <span className="sr-only">View picks</span>
              </div>
            </>
          )}
        </div>
      </CardHeader>
      <CardContent className="p-0 sm:p-0 overflow-hidden">
        <div className="divide-y divide-[#4a6b7d]/40">
          {entries.map((user) => {
            const isCurrentUser = currentUserId === user.userId
            const isExpanded = expandedUserIds.has(user.userId)

            return (
              <div
                key={user.userId}
                className={`px-3 sm:px-6 py-3 sm:py-4 ${
                  isCurrentUser ? "bg-orange-500/5" : ""
                }`}
              >
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={isExpanded}
                  className="grid grid-cols-12 items-center gap-2 cursor-pointer hover:bg-[#4a6b7d]/20 -mx-3 sm:-mx-6 px-3 sm:px-6 py-2 rounded-lg transition-colors"
                  onClick={() => onToggle(user.userId)}
                  onKeyDown={(e) => {
                    if (
                      (e.key === "Enter" || e.key === " ") &&
                      e.target === e.currentTarget
                    ) {
                      e.preventDefault()
                      onToggle(user.userId)
                    }
                  }}
                >
                  <div className="col-span-1 flex justify-center">
                    {getRankIcon(user.rank)}
                  </div>
                  {showsColumn ? (
                    <>
                      <div className="col-span-5 sm:col-span-3">
                        <Link
                          href={`/user/${user.username}`}
                          className={`font-medium text-sm sm:text-base hover:underline ${
                            isCurrentUser ? "text-orange-400" : "text-white"
                          }`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {user.username}
                          <StreakFlame streak={user.showStreak} />
                          {isCurrentUser && (
                            <span className="ml-2 text-xs text-orange-400">
                              (You)
                            </span>
                          )}
                        </Link>
                        <p className="text-xs text-slate-500 sm:hidden">
                          {user.avgPoints} avg
                        </p>
                      </div>
                      <div className="col-span-3 sm:col-span-2 text-center text-slate-400 text-sm sm:text-base">
                        {user.showsPlayed}
                      </div>
                      <div className="col-span-2 text-center text-slate-400 hidden sm:block">
                        {user.avgPoints}
                      </div>
                      <div className="col-span-2 text-right">
                        <span className="text-lg sm:text-xl font-bold text-white">
                          {user.totalPoints}
                        </span>
                      </div>
                      <div className="col-span-1 sm:col-span-2 flex justify-center">
                        <div className="text-slate-400">
                          <ChevronDown
                            className={`h-4 w-4 transition-transform ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                          />
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="col-span-7 sm:col-span-8">
                        <Link
                          href={`/user/${user.username}`}
                          className={`font-medium text-sm sm:text-base hover:underline ${
                            isCurrentUser ? "text-orange-400" : "text-white"
                          }`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {user.username}
                          <StreakFlame streak={user.showStreak} />
                          {isCurrentUser && (
                            <span className="ml-2 text-xs text-orange-400">
                              (You)
                            </span>
                          )}
                        </Link>
                      </div>
                      <div className="col-span-3 sm:col-span-2 text-right">
                        <span className="text-lg sm:text-xl font-bold text-white">
                          {user.totalPoints}
                        </span>
                      </div>
                      <div className="col-span-1 flex justify-center">
                        <div className="text-slate-400">
                          <ChevronDown
                            className={`h-4 w-4 transition-transform ${
                              isExpanded ? "rotate-180" : ""
                            }`}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>

                {user.picksByShow.length > 0 && (
                  <div
                    className={`grid transition-all duration-300 ease-in-out ${
                      isExpanded
                        ? "grid-rows-[1fr] opacity-100 mt-3"
                        : "grid-rows-[0fr] opacity-0"
                    }`}
                    // Collapsed rows stay mounted for the height animation;
                    // inert keeps their setlist links and buttons out of
                    // the tab order and away from screen readers
                    inert={!isExpanded}
                  >
                    <div className="overflow-hidden">
                      <ShowPickDetail picksByShow={user.picksByShow} />
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function WaitingForScores() {
  return (
    <Card className="bg-[#233d4d]/60 border-2 border-[#4a6b7d]/40">
      <CardContent className="py-10 text-center">
        <Radio className="h-8 w-8 text-orange-400 mx-auto mb-3 animate-pulse" />
        <p className="text-white font-semibold mb-1">
          Waiting for the first song
        </p>
        <p className="text-sm text-slate-400">
          Standings will appear here once songs start being played.
        </p>
      </CardContent>
    </Card>
  )
}

function EmptyState({ message }: { message: string }) {
  return (
    <Card>
      <CardContent className="py-12 text-center">
        <Trophy className="h-12 w-12 text-slate-500 mx-auto mb-4" />
        <p className="text-slate-400">{message}</p>
      </CardContent>
    </Card>
  )
}

function YourRankCard({
  entry,
  subtitle,
}: {
  entry: LeaderboardEntry
  subtitle: string
}) {
  return (
    <Card className="bg-orange-500/10 border-2 border-orange-500/30">
      <CardContent className="py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-4">
            <div className="p-2 bg-orange-500/20 rounded-lg">
              <User className="h-5 w-5 text-orange-500" />
            </div>
            <div>
              <p className="font-semibold text-white">Your Rank</p>
              <p className="text-sm text-slate-400">{subtitle}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-3xl font-bold text-orange-500">#{entry.rank}</p>
            <p className="text-sm text-slate-400">
              {formatPoints(entry.totalPoints)}
            </p>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

export default function LeaderboardClient({
  tourLeaderboard,
  showLeaderboard,
  currentShow,
  currentShowSetlist,
  tourCard,
  currentUserId,
  hasPastTours,
}: LeaderboardClientProps) {
  const router = useRouter()
  const isActiveTour = tourCard?.tour?.status === "ACTIVE"
  // Past tours linked from History are CLOSED rather than COMPLETED; both
  // mean final results, not an upcoming "Next" show
  const isTourFinished =
    tourCard?.tour?.status === "COMPLETED" ||
    tourCard?.tour?.status === "CLOSED"
  const [view, setView] = useState<View>(isActiveTour ? "show" : "tour")
  const [expandedShow, setExpandedShow] = useState<Set<string>>(new Set())
  const [expandedTour, setExpandedTour] = useState<Set<string>>(new Set())

  // Leaderboard has no polling of its own (unlike results), so refetch
  // server data when the user returns to the tab/app during an active tour
  useRefetchOnReturn(() => router.refresh(), isActiveTour)

  const toggleShow = (userId: string) => {
    setExpandedShow((prev) => {
      const next = new Set(prev)
      if (next.has(userId)) {
        next.delete(userId)
      } else {
        next.add(userId)
      }
      return next
    })
  }

  const toggleTour = (userId: string) => {
    setExpandedTour((prev) => {
      const next = new Set(prev)
      if (next.has(userId)) {
        next.delete(userId)
      } else {
        next.add(userId)
      }
      return next
    })
  }

  const currentUserShowEntry = useMemo(
    () =>
      currentUserId
        ? showLeaderboard.find((u) => u.userId === currentUserId) || null
        : null,
    [showLeaderboard, currentUserId]
  )
  const hasShowScores = useMemo(
    () => showLeaderboard.some((entry) => entry.totalPoints > 0),
    [showLeaderboard]
  )
  const currentUserTourEntry = useMemo(
    () =>
      currentUserId
        ? tourLeaderboard.find((u) => u.userId === currentUserId) || null
        : null,
    [tourLeaderboard, currentUserId]
  )

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="text-3xl font-bold font-display text-white">
          Leaderboard
        </h1>

        {/* View toggle */}
        {isActiveTour && (
          <div className="inline-flex self-start rounded-lg border-2 border-[#4a6b7d]/60 bg-[#1e3340]/60 p-1">
            <button
              type="button"
              onClick={() => setView("show")}
              className={`px-4 py-1.5 rounded-md text-sm font-semibold transition-colors ${
                view === "show"
                  ? "bg-orange-500 text-white shadow"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              This Show
            </button>
            <button
              type="button"
              onClick={() => setView("tour")}
              className={`px-4 py-1.5 rounded-md text-sm font-semibold transition-colors ${
                view === "tour"
                  ? "bg-orange-500 text-white shadow"
                  : "text-slate-300 hover:text-white"
              }`}
            >
              Tour Standings
            </button>
          </div>
        )}
      </div>

      {isActiveTour && view === "show" ? (
        <>
          {/* This Show banner */}
          {currentShow ? (
            <Card
              className={
                currentShow.status !== "live"
                  ? "bg-[#233d4d]/90 border-2 border-[#4a6b7d]/60"
                  : "bg-gradient-to-r from-orange-500/20 to-red-500/20 border-2 border-orange-500/50"
              }
            >
              <CardContent className="py-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center space-x-4">
                    <div
                      className={
                        currentShow.status !== "live"
                          ? "p-2 bg-[#4a6b7d]/30 rounded-lg"
                          : "p-2 bg-orange-500/20 rounded-lg"
                      }
                    >
                      <MapPin
                        className={
                          currentShow.status !== "live"
                            ? "h-5 w-5 text-slate-400"
                            : "h-5 w-5 text-orange-500"
                        }
                      />
                    </div>
                    <div>
                      <p className="font-semibold text-white">
                        {locationLabel(currentShow)}
                      </p>
                      <p className="text-sm text-slate-400">
                        {parseUTCDate(currentShow.showDate, "MMM d, yyyy")}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center space-x-2 text-sm">
                    {currentShow.status === "final" ? (
                      <span className="font-semibold text-slate-300">
                        Final Results
                      </span>
                    ) : currentShow.status === "live" ? (
                      <>
                        <Radio className="h-4 w-4 text-orange-400 animate-pulse" />
                        <span className="font-semibold text-orange-400">
                          Live Scoring
                        </span>
                      </>
                    ) : (
                      <>
                        <Clock className="h-4 w-4 text-slate-400" />
                        <span className="font-semibold text-slate-300">
                          Waiting for setlist
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ) : (
            <EmptyState message="No show has locked yet. Check back after the next show's picks lock!" />
          )}

          {currentShow &&
            currentShowSetlist &&
            currentShowSetlist.songs.length > 0 && (
              <SetlistSection setlist={currentShowSetlist} />
            )}

          {currentShow &&
            (hasShowScores
              ? showLeaderboard.length >= 3 && (
                  <Podium entries={showLeaderboard} />
                )
              : currentShow.status !== "final" && <WaitingForScores />)}

          {currentUserShowEntry && (
            <YourRankCard
              entry={currentUserShowEntry}
              subtitle={`${
                currentUserShowEntry.picksByShow[0]?.picks.filter(
                  (p) => p.wasPlayed
                ).length ?? 0
              } of 13 picks correct`}
            />
          )}

          {currentShow &&
            (showLeaderboard.length === 0 ? (
              <EmptyState message="No picks were submitted for this show." />
            ) : (
              <LeaderboardTable
                entries={showLeaderboard}
                currentUserId={currentUserId}
                showsColumn={false}
                expandedUserIds={expandedShow}
                onToggle={toggleShow}
              />
            ))}

          <div className="flex items-center justify-center text-sm text-slate-500">
            <TrendingUp className="h-4 w-4 mr-1" />
            Points shown are for this show only
          </div>
        </>
      ) : (
        <>
          {/* Current Tour Info */}
          {tourCard?.tour && (
            <Card
              className={
                isTourFinished
                  ? "bg-gradient-to-r from-yellow-500/20 to-orange-500/20 border-2 border-yellow-500/50"
                  : "bg-[#233d4d]/90 border-2 border-[#4a6b7d]/60"
              }
            >
              <CardContent className="py-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <div className="flex items-center space-x-4">
                    <div
                      className={
                        isTourFinished
                          ? "p-2 bg-yellow-500/20 rounded-lg"
                          : "p-2 bg-orange-500/20 rounded-lg"
                      }
                    >
                      {isTourFinished ? (
                        <Trophy className="h-5 w-5 text-yellow-500" />
                      ) : (
                        <Calendar className="h-5 w-5 text-orange-500" />
                      )}
                    </div>
                    <div>
                      <p
                        className={
                          isTourFinished
                            ? "font-semibold text-yellow-400"
                            : "font-semibold text-white"
                        }
                      >
                        {tourCard.tour.name}
                      </p>
                      <p className="text-sm text-slate-400">
                        {parseUTCDate(tourCard.tour.startDate, "MMM d, yyyy")}
                        {tourCard.tour.endDate && (
                          <>
                            {" "}
                            -{" "}
                            {parseUTCDate(tourCard.tour.endDate, "MMM d, yyyy")}
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  {isTourFinished ? (
                    <div className="flex items-center space-x-2 text-sm">
                      <Trophy className="h-4 w-4 text-yellow-500" />
                      <span className="font-semibold text-yellow-400">
                        Tour Complete - Final Results
                      </span>
                    </div>
                  ) : (
                    tourCard.venue && (
                      <div className="flex items-center space-x-2 text-sm text-slate-400">
                        <MapPin className="h-4 w-4" />
                        <span>
                          Next: {locationLabel(tourCard)} •{" "}
                          {parseUTCDate(tourCard.showDate, "MMM d")}
                        </span>
                      </div>
                    )
                  )}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Podium Display for Completed Tours */}
          {isTourFinished && tourLeaderboard.length >= 3 && (
            <Podium entries={tourLeaderboard} />
          )}

          {/* Current User Rank */}
          {currentUserTourEntry && (
            <YourRankCard
              entry={currentUserTourEntry}
              subtitle={`${currentUserTourEntry.showsPlayed} shows played`}
            />
          )}

          {/* Leaderboard Table */}
          {tourLeaderboard.length === 0 ? (
            <EmptyState message="No scores yet for this tour." />
          ) : (
            <LeaderboardTable
              entries={tourLeaderboard}
              currentUserId={currentUserId}
              showsColumn={true}
              expandedUserIds={expandedTour}
              onToggle={toggleTour}
            />
          )}

          {/* Stats Legend and History Link */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500">
            <span className="flex items-center">
              <TrendingUp className="h-4 w-4 mr-1" />
              Points are cumulative per tour
            </span>
            {hasPastTours && (
              <Link
                href="/leaderboard/history"
                className="flex items-center gap-2 text-orange-400 hover:text-orange-300 transition-colors"
              >
                <Trophy className="h-4 w-4" />
                View Past Tour Winners
              </Link>
            )}
          </div>
        </>
      )}
    </div>
  )
}
