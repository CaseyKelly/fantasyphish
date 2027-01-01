import Link from "next/link"
import { Card } from "@/components/ui/card"
import type { LeaderboardEntry } from "@/lib/leaderboard"
import { HotDogSecret } from "./HotDogSecret"
import { NewYearCountdown } from "./NewYearCountdown"
import { podiumGroups, type PodiumGroup } from "./podium-groups"

// The hot dog podium: the players ride Phish's flying hot dog, first place up
// front. Which tours get it is up to loadLeaderboard(). Everything is drawn in
// one coordinate space, WIDTH across; the names above are HTML laid out in the
// same proportions.

const WIDTH = 354
/** Where the drawing starts, just above first place's hat */
const TOP = 56
const HEIGHT = 236
/** The riders sit, and their names line up, inside this much of each side */
const SIDE = 22
const SEATS_WIDTH = WIDTH - SIDE * 2

/** Degrees the front of the hot dog points up, turning about its middle */
const TILT = 9
const HOT_DOG_TILT = `rotate(${-TILT} ${WIDTH / 2} 205)`
/** How far a seat rises for each step toward the front, to match the tilt */
const SLOPE = Math.tan((TILT * Math.PI) / 180)
/** How high the seats are at the hot dog's middle, hidden by the sausage */
const SEAT_Y = 195

/** From a rider's seat up to the middle of their medal */
const SEAT_TO_HEAD = 62
/** From the top of a rider's medal to the tip of their hat's pompom */
const HAT_HEIGHT = 33

/** Most riders, and names, a tied spot has room for */
const MAX_RIDERS = 3
const MAX_NAMES = 3

const RANKS = {
  1: {
    place: "1st",
    head: "#facc15",
    ink: "#713f12",
    hat: "#c23a3a",
    trim: "#facc15",
    radius: 25,
    points: "text-4xl text-yellow-300",
  },
  2: {
    place: "2nd",
    head: "#cbd5e1",
    ink: "#334155",
    hat: "#4f86a8",
    trim: "#eef2f5",
    radius: 21,
    points: "text-3xl text-slate-200",
  },
  3: {
    place: "3rd",
    head: "#d97706",
    ink: "#2a1602",
    hat: "#facc15",
    trim: "#c23a3a",
    radius: 21,
    points: "text-3xl text-amber-400",
  },
} as const

/**
 * Tied riders share a seat, so they're smaller and side by side: by how many
 * there are, their size and how far each sits from the seat's middle. Three
 * across just fit the narrowest seat (a third of SEATS_WIDTH).
 */
const TIED_RIDERS: Record<number, { scale: number; offsets: number[] }> = {
  1: { scale: 1, offsets: [0] },
  2: { scale: 0.8, offsets: [-20, 20] },
  3: { scale: 0.66, offsets: [-29, 0, 29] },
}

interface Rider {
  x: number
  y: number
  scale: number
}

interface Seat extends PodiumGroup {
  riders: Rider[]
  /** The top of the highest hat, which the names sit above */
  hatTop: number
}

/** Where a rider sits at `x`: the middle of the bun, under the sausage. */
function seatY(x: number): number {
  return SEAT_Y - SLOPE * (x - WIDTH / 2)
}

/** Seats from the back of the hot dog to the front, first place in front. */
function seatsFor(podium: LeaderboardEntry[]): Seat[] {
  const groups = podiumGroups(podium).reverse()
  const seatWidth = SEATS_WIDTH / groups.length

  return groups.map((group, i) => {
    const center = SIDE + seatWidth * (i + 0.5)
    const { scale, offsets } =
      TIED_RIDERS[Math.min(group.entries.length, MAX_RIDERS)]
    const riders = offsets.map((offset) => ({
      x: center + offset,
      y: seatY(center + offset),
      scale,
    }))
    const riderHeight =
      (SEAT_TO_HEAD + RANKS[group.rank].radius + HAT_HEIGHT) * scale
    return {
      ...group,
      riders,
      hatTop: Math.min(...riders.map((rider) => rider.y)) - riderHeight,
    }
  })
}

/** A medal in a party hat and donut dress, drawn up from where it sits. */
function RiderFigure({ rank, rider }: { rank: 1 | 2 | 3; rider: Rider }) {
  const { head, ink, hat, trim, radius: r } = RANKS[rank]
  return (
    <g
      transform={`translate(${rider.x} ${rider.y}) scale(${rider.scale}) translate(0 ${-SEAT_TO_HEAD})`}
    >
      <path
        d={`M${-r * 0.75} 74Q${-r * 0.8} ${r - 4} 0 ${r - 6}Q${r * 0.8} ${r - 4} ${r * 0.75} 74Z`}
        fill="#3f6f9c"
      />
      <g fill="none" stroke="#e0524f" strokeWidth="3.4">
        <circle cx="-7" cy="41" r="4.5" />
        <circle cx="8" cy="34" r="4.5" />
      </g>
      <circle r={r} fill={head} />
      <path
        d={`M-13 ${5 - r}Q0 ${1 - r} 13 ${5 - r}L1 ${-r - 27}Z`}
        fill={hat}
      />
      <path
        d={`M-9 ${-r - 3}Q0 ${-r - 7} 10 ${-r - 2}L7 ${-r - 9}Q0 ${-r - 13} -6 ${-r - 11}Z`}
        fill={trim}
      />
      <circle cx="1" cy={-r - 28} r="4.5" fill={trim} />
      <text
        y="8"
        textAnchor="middle"
        fontSize={rank === 1 ? 26 : 22}
        fill={ink}
        className="font-display font-bold"
      >
        {rank}
      </text>
    </g>
  )
}

const MUSTARD = `M52 199${Array.from(
  { length: 12 },
  (_, i) => `Q${62 + i * 20} ${i % 2 === 0 ? 183 : 215} ${72 + i * 20} 199`
).join("")}`

function HotDog({ seats }: { seats: Seat[] }) {
  return (
    <svg
      viewBox={`0 ${TOP} ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
      className="block w-full"
    >
      <path
        d="M34 188Q34 164 62 164H292Q320 164 320 188V206H34Z"
        fill="#b9732f"
        transform={HOT_DOG_TILT}
      />
      {seats.map((seat) =>
        seat.riders.map((rider) => (
          <RiderFigure key={rider.x} rank={seat.rank} rider={rider} />
        ))
      )}
      <g transform={HOT_DOG_TILT}>
        <rect x="12" y="174" width="330" height="54" rx="27" fill="#8e2f20" />
        <rect x="12" y="174" width="330" height="44" rx="22" fill="#b8442e" />
        <g fill="none" strokeLinecap="round">
          <path d="M34 184H316" stroke="#dd7a5c" strokeWidth="4" />
          <path d={MUSTARD} stroke="#facc15" strokeWidth="7" />
        </g>
        <path
          d="M26 212Q177 224 328 212V226Q328 262 290 262H64Q26 262 26 226Z"
          fill="#c98540"
        />
        <path
          d="M26 212Q177 224 328 212V222Q328 250 290 250H64Q26 250 26 222Z"
          fill="#e5ab63"
        />
        <path
          d="M52 230Q177 239 300 230"
          fill="none"
          stroke="#f6d199"
          strokeWidth="5"
          strokeLinecap="round"
        />
      </g>
    </svg>
  )
}

/** Stage lights behind the hot dog, and the crowd below it. */
function Arena() {
  return (
    <>
      <svg
        viewBox="0 0 354 346"
        preserveAspectRatio="none"
        aria-hidden="true"
        className="absolute inset-0 h-full w-full"
      >
        <path d="M30 0H36L136 346H44Z" fill="#c23a3a" opacity=".34" />
        <path d="M105 0H111L70 346H-10Z" fill="#4f86a8" opacity=".38" />
        <path d="M175 0H181L240 346H140Z" fill="#facc15" opacity=".16" />
        <path d="M245 0H251L360 346H280Z" fill="#4f86a8" opacity=".38" />
        <path d="M320 0H326L296 346H204Z" fill="#c23a3a" opacity=".34" />
      </svg>
      <svg
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-[42px] w-full"
      >
        <defs>
          <pattern
            id="podium-crowd"
            width="118"
            height="42"
            patternUnits="userSpaceOnUse"
          >
            <g fill="none" strokeWidth="3.5" strokeLinecap="round">
              <path d="M22 18l4 -13" stroke="#7de3c3" />
              <path d="M62 20l-5 -13" stroke="#fde047" />
              <path d="M98 17l4 -13" stroke="#f58fb0" />
            </g>
            <g fill="#0a141a">
              <rect y="28" width="118" height="14" />
              <circle cx="6" cy="27" r="9" />
              <circle cx="22" cy="25" r="8" />
              <circle cx="38" cy="28" r="9" />
              <circle cx="54" cy="26" r="8" />
              <circle cx="69" cy="28" r="9" />
              <circle cx="84" cy="25" r="8" />
              <circle cx="99" cy="27" r="9" />
              <circle cx="112" cy="26" r="8" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="42" fill="url(#podium-crowd)" />
      </svg>
    </>
  )
}

/** One spot's points and names, just above its riders' hats. */
function SeatLabel({ seat, seats }: { seat: Seat; seats: Seat[] }) {
  const { place, points } = RANKS[seat.rank]
  const isTie = seat.entries.length > 1
  const hidden = seat.entries.length - MAX_NAMES
  // A percentage margin is a share of this grid column's width, so the label
  // keeps its distance from the hats at any size
  const drop = seat.hatTop - TOP - 4
  const columnWidth = SEATS_WIDTH / seats.length

  return (
    <div
      className="flex min-w-0 flex-col items-center px-0.5 text-center"
      style={{ marginBottom: `${(-drop / columnWidth) * 100}%` }}
    >
      <div className={`font-display font-bold leading-none ${points}`}>
        {seat.entries[0].totalPoints}
      </div>
      {isTie && (
        <div className="text-xs font-semibold text-amber-300">
          Tied for {place}
        </div>
      )}
      {seat.entries.slice(0, MAX_NAMES).map((entry) => (
        <Link
          key={entry.userId}
          href={`/user/${entry.username}`}
          title={entry.username}
          aria-label={`${isTie ? "Tied for " : ""}${place} place: ${entry.username}`}
          className={`max-w-full truncate font-semibold text-white hover:underline ${
            isTie ? "text-xs sm:text-sm" : "text-sm sm:text-base"
          }`}
        >
          {entry.username}
        </Link>
      ))}
      {hidden > 0 && (
        <div className="text-xs text-slate-300">+{hidden} more</div>
      )}
    </div>
  )
}

/**
 * Draws a podium the server worked out (everyone ranked 1 to 3). `newYear` is
 * set only for the New Year's Eve show, which counts down to it.
 */
export function HotDogPodium({
  podium,
  newYear = null,
}: {
  podium: LeaderboardEntry[]
  newYear?: Date | null
}) {
  const seats = seatsFor(podium)

  return (
    <Card className="overflow-hidden">
      {newYear && <NewYearCountdown newYear={newYear} />}
      <div
        className="relative bg-[#13222c] px-0 pt-5 pb-12"
        role="region"
        aria-label="Leaderboard podium"
      >
        <Arena />
        <div className="fp-hot-dog relative mx-auto max-w-[460px]">
          <div
            className="relative z-10 grid items-end"
            style={{
              gridTemplateColumns: `repeat(${seats.length}, minmax(0, 1fr))`,
              paddingInline: `${(SIDE / WIDTH) * 100}%`,
            }}
          >
            {seats.map((seat) => (
              <SeatLabel key={seat.rank} seat={seat} seats={seats} />
            ))}
          </div>
          <HotDogSecret>
            <HotDog seats={seats} />
          </HotDogSecret>
        </div>
      </div>
    </Card>
  )
}
