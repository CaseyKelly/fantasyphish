/**
 * Award Founding Member achievement to all existing users
 *
 * This script is idempotent - safe to run multiple times.
 * It will skip users who already have the achievement.
 *
 * Usage:
 *   npx tsx scripts/award-founding-member-all-users.ts
 *
 * Optional: Award only to users created before a certain date:
 *   npx tsx scripts/award-founding-member-all-users.ts --before="2025-01-01"
 */

import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { config } from "dotenv"

// Load environment variables from .env.local
config({ path: ".env.local" })
config({ path: ".env" })

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })

const prisma = new PrismaClient({ adapter })

async function main() {
  console.log("⭐ Awarding Founding Member achievements to all users...")

  // Parse optional --before argument
  const beforeArg = process.argv.find((arg) => arg.startsWith("--before="))
  const beforeDate = beforeArg
    ? new Date(beforeArg.split("=")[1])
    : new Date("2099-12-31") // Far future date = include all users

  if (beforeArg) {
    console.log(
      `   Filtering users created before: ${beforeDate.toISOString()}`
    )
  }

  const users = await prisma.user.findMany({
    where: { createdAt: { lt: beforeDate } },
    select: { id: true, createdAt: true },
  })

  console.log(`Found ${users.length} users to process`)

  const { grantAchievement } = await import("../src/lib/achievement-awards.js")
  const { awarded, skipped } = await grantAchievement(
    "FOUNDING_MEMBER",
    users.map((user) => ({
      userId: user.id,
      metadata: {
        awardedBy: "founding-member-script",
        userCreatedAt: user.createdAt.toISOString(),
      },
    }))
  )

  console.log(`\n✨ Results:`)
  console.log(`  - Awarded to ${awarded} new users`)
  console.log(`  - Skipped ${skipped} users (already had achievement)`)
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
