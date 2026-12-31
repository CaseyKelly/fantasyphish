import { config } from "dotenv"

// Load environment variables from .env.local (with override to take precedence over .env)
config({ path: ".env.local", override: true })
config({ path: ".env" })

/** Runs the song stats cron's job by hand. */
async function main() {
  // Imported here because the Prisma client reads DATABASE_URL as it loads
  const { prisma } = await import("../src/lib/prisma")
  const { syncSongStats } = await import("../src/lib/song-stats")

  try {
    console.log("[Sync Song Stats] Summary:", await syncSongStats())
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => {
  console.error("[Sync Song Stats] ✗ Sync failed:", error)
  process.exit(1)
})
