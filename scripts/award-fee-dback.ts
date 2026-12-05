/**
 * Award the Fee-dback achievement to users who emailed Chalupa
 * (chalupa@fantasyphish.com) with an idea to make the site better.
 *
 * This script is idempotent - safe to run multiple times.
 *
 * Usage: npx tsx scripts/award-fee-dback.ts <username> [username...]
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
  const usernames = process.argv.slice(2)

  if (usernames.length === 0) {
    console.error(
      "Usage: npx tsx scripts/award-fee-dback.ts <username> [username...]"
    )
    process.exit(1)
  }

  const { grantAchievement } = await import("../src/lib/achievement-awards.js")
  let failed = false

  for (const username of usernames) {
    const user = await prisma.user.findUnique({ where: { username } })

    if (!user) {
      console.error(`❌ User not found: ${username}`)
      failed = true
      continue
    }

    try {
      const { achievement, awarded } = await grantAchievement("FEE_DBACK", [
        {
          userId: user.id,
          metadata: {
            awardedBy: "script",
            awardedAt: new Date().toISOString(),
          },
        },
      ])
      console.log(
        awarded > 0
          ? `✨ ${achievement} awarded to ${user.username}`
          : `✓ ${user.username} already has this achievement`
      )
    } catch (error) {
      console.error(`❌ Error awarding to ${user.username}:`, error)
      failed = true
    }
  }

  if (failed) process.exit(1)
}

main()
  .catch((error) => {
    console.error("Error running script:", error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
