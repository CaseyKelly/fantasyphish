/**
 * Award NYE Run 2025 Participant achievement to all users who submitted picks
 * for any show during the NYE Run (Dec 28, 2024 - Jan 1, 2025)
 *
 * This script is idempotent - safe to run multiple times.
 *
 * Usage: npx tsx scripts/award-nye-run-achievement.ts
 */

import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { config } from "dotenv"

// Load environment variables from .env.local
config({ path: ".env.local" })
config({ path: ".env" })

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })

const prisma = new PrismaClient({ adapter })

const NYE_RUN_START = new Date("2024-12-28T00:00:00.000Z")
const NYE_RUN_END = new Date("2025-01-02T00:00:00.000Z") // Exclusive

async function main() {
  console.log("🎆 Awarding NYE Run 2025 Participant achievements...")

  // One submission per user who picked for an NYE Run show
  const nyeSubmissions = await prisma.submission.findMany({
    where: { show: { showDate: { gte: NYE_RUN_START, lt: NYE_RUN_END } } },
    select: {
      userId: true,
      show: { select: { showDate: true, venue: true } },
    },
    distinct: ["userId"],
  })

  console.log(
    `Found ${nyeSubmissions.length} users who participated in NYE Run 2025`
  )

  const { grantAchievement } = await import("../src/lib/achievement-awards.js")
  const { awarded, skipped } = await grantAchievement(
    "NYE_RUN_2025_PARTICIPANT",
    nyeSubmissions.map(({ userId, show }) => ({
      userId,
      metadata: {
        firstShowDate: show.showDate.toISOString(),
        venue: show.venue,
      },
    }))
  )

  console.log(`\n✨ Results:`)
  console.log(`  - Awarded to ${awarded} new users`)
  console.log(`  - Skipped ${skipped} users (already have achievement)`)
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
