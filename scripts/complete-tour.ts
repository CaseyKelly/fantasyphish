/**
 * Mark a tour as COMPLETED to display final results/podium on leaderboard
 *
 * Run this script after the last show of a tour to:
 * 1. Mark the tour status as COMPLETED
 * 2. Display the final leaderboard with podium winners
 * 3. Keep results visible for a couple months
 *
 * Usage:
 *   npx tsx scripts/complete-tour.ts "NYE Run 2024-2025"
 *   npx tsx scripts/complete-tour.ts --tour-id <tourId>
 *
 * This script is idempotent - safe to run multiple times.
 */

import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { config } from "dotenv"

// Load environment variables from .env.local
config({ path: ".env.local" })
config({ path: ".env" })

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })

const prisma = new PrismaClient({ adapter })

/**
 * Get emoji for placement
 */
function getPlacementEmoji(placement: 1 | 2 | 3): string {
  const emojis = {
    1: "🥇",
    2: "🥈",
    3: "🥉",
  }
  return emojis[placement]
}

/**
 * Get ordinal suffix for placement (1st, 2nd, 3rd)
 */
function getOrdinalSuffix(placement: 1 | 2 | 3): string {
  const suffixes = {
    1: "st",
    2: "nd",
    3: "rd",
  }
  return suffixes[placement]
}

async function main() {
  const args = process.argv.slice(2)

  if (args.length === 0) {
    console.error("❌ Error: Tour name or --tour-id required")
    console.log("\nUsage:")
    console.log('  npx tsx scripts/complete-tour.ts "NYE Run 2024-2025"')
    console.log("  npx tsx scripts/complete-tour.ts --tour-id <tourId>")
    process.exit(1)
  }

  let tour

  if (args[0] === "--tour-id") {
    const tourId = args[1]
    if (!tourId) {
      console.error("❌ Error: Tour ID required after --tour-id")
      process.exit(1)
    }

    tour = await prisma.tour.findUnique({
      where: { id: tourId },
      include: {
        shows: {
          orderBy: { showDate: "asc" },
        },
      },
    })

    if (!tour) {
      console.error(`❌ Error: Tour with ID "${tourId}" not found`)
      process.exit(1)
    }
  } else {
    const tourName = args.join(" ")

    tour = await prisma.tour.findFirst({
      where: {
        name: {
          contains: tourName,
          mode: "insensitive",
        },
      },
      include: {
        shows: {
          orderBy: { showDate: "asc" },
        },
      },
    })

    if (!tour) {
      console.error(`❌ Error: Tour "${tourName}" not found`)
      console.log("\nAvailable tours:")
      const tours = await prisma.tour.findMany({
        orderBy: { startDate: "desc" },
        take: 10,
      })
      tours.forEach((t) => {
        console.log(`  - ${t.name} (${t.status})`)
      })
      process.exit(1)
    }
  }

  console.log(`\n🎆 Completing tour: ${tour.name}`)
  console.log(`   Tour ID: ${tour.id}`)
  console.log(`   Start Date: ${tour.startDate.toISOString().split("T")[0]}`)
  console.log(
    `   End Date: ${tour.endDate ? tour.endDate.toISOString().split("T")[0] : "N/A"}`
  )
  console.log(`   Total Shows: ${tour.shows.length}`)
  console.log(`   Current Status: ${tour.status}`)

  // Check if all shows are complete
  const incompleteShows = tour.shows.filter((show) => !show.isComplete)
  if (incompleteShows.length > 0) {
    console.log(
      `\n⚠️  Warning: ${incompleteShows.length} show(s) are not yet complete:`
    )
    incompleteShows.forEach((show) => {
      console.log(
        `   - ${show.showDate.toISOString().split("T")[0]} at ${show.venue}`
      )
    })
    console.log(
      "\nYou can still mark the tour as COMPLETED, but the leaderboard may not reflect final scores."
    )
  }

  // Final standings, counted and ranked exactly as the live leaderboard does
  // (ties share a rank: 1, 1, 3). Imported dynamically so .env is loaded first.
  const { getTourStandings, isOnPodium } =
    await import("../src/lib/leaderboard.js")
  const rankedStandings = await getTourStandings(tour.id)

  // Everyone ranked 1-10, so a tie at 10th isn't cut off partway through
  const standings = rankedStandings.filter((entry) => entry.rank <= 10)

  // Check if there are any participants
  if (standings.length === 0) {
    console.log(`\n⚠️  Warning: This tour has NO participants!`)
    console.log(
      `   Tours without participants will not appear in /leaderboard/history`
    )
    console.log(
      `   Consider skipping this tour or closing it directly with close-tour.ts`
    )
    process.exit(0)
  }

  // Update tour status to COMPLETED
  await prisma.tour.update({
    where: { id: tour.id },
    data: { status: "COMPLETED" },
  })

  console.log(`\n✅ Tour marked as COMPLETED`)
  console.log(
    `   The leaderboard will now display final results with a podium banner.`
  )
  console.log(
    `   This tour will remain on the main leaderboard until you run close-tour.ts`
  )

  console.log(`\n🏆 Final standings (ranks 1-10):`)
  standings.forEach((entry) => {
    const medal =
      entry.rank === 1
        ? "🥇"
        : entry.rank === 2
          ? "🥈"
          : entry.rank === 3
            ? "🥉"
            : "  "
    console.log(
      `   ${medal} #${entry.rank}: ${entry.username} - ${entry.totalPoints} pts (${entry.showsPlayed} shows)`
    )
  })

  // Award placement achievements to everyone on the podium (ties included)
  console.log(`\n🏅 Awarding placement achievements...`)
  let achievementsAwarded = 0

  // Dynamically import the achievement awards module
  const { grantAchievement, tourPlacementAchievement } =
    await import("../src/lib/achievement-awards.js")

  const podium = rankedStandings.filter(isOnPodium)

  for (const standing of podium) {
    const placement = standing.rank as 1 | 2 | 3

    try {
      const { awarded } = await grantAchievement(
        tourPlacementAchievement(tour, placement),
        [
          {
            userId: standing.userId,
            metadata: {
              totalPoints: standing.totalPoints,
              showsPlayed: standing.showsPlayed,
            },
          },
        ]
      )
      if (awarded > 0) {
        achievementsAwarded++
        console.log(
          `   ✓ Awarded ${getPlacementEmoji(placement)} ${placement}${getOrdinalSuffix(placement)} place achievement to ${standing.username}`
        )
      } else {
        console.log(`   - ${standing.username} already has this achievement`)
      }
    } catch (error) {
      console.error(
        `   ✗ Failed to award achievement to ${standing.username}:`,
        error instanceof Error ? error.message : String(error)
      )
    }
  }

  console.log(`\n🎖️  Total achievements awarded: ${achievementsAwarded}`)

  console.log(`\n📝 Next Steps:`)
  console.log(
    `   1. The leaderboard will now show "Tour Complete - Final Results" banner with podium`
  )
  console.log(`   2. Leave this status for a couple months to showcase winners`)
  console.log(
    `   3. Before the next tour starts, run: npx tsx scripts/close-tour.ts "${tour.name}"`
  )

  console.log(`\n🎉 Done!`)
}

main()
  .catch((error) => {
    console.error("Error running script:", error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
