/**
 * Award Founding Member achievement to a specific user
 *
 * This script is idempotent - safe to run multiple times.
 *
 * Usage: npx tsx scripts/award-founding-member.ts [username]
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
  const username = process.argv[2] || "chalupa"

  console.log(`⭐ Awarding Founding Member achievement to: ${username}`)

  const user = await prisma.user.findUnique({ where: { username } })
  if (!user) {
    console.error(`❌ User not found: ${username}`)
    process.exit(1)
  }

  const { grantAchievement } = await import("../src/lib/achievement-awards.js")
  const { achievement, awarded } = await grantAchievement("FOUNDING_MEMBER", [
    {
      userId: user.id,
      metadata: { awardedBy: "script", awardedAt: new Date().toISOString() },
    },
  ])

  console.log(
    awarded > 0
      ? `✨ ${achievement} awarded to ${user.username}`
      : `✓ ${user.username} already has this achievement`
  )
}

main()
  .catch((error) => {
    console.error("Error running script:", error)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
