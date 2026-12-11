import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { config } from "dotenv"

config({ path: ".env.local" })
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })
const prisma = new PrismaClient({ adapter })

async function main() {
  // Check all picks with pickType ENCORE
  const encorePicks = await prisma.pick.findMany({
    where: {
      pickType: "ENCORE",
    },
    include: {
      song: { select: { name: true } },
      submission: {
        include: {
          user: { select: { username: true } },
          show: { select: { showDate: true, venue: true, isComplete: true } },
        },
      },
    },
  })

  console.log(`\nTotal ENCORE picks: ${encorePicks.length}`)

  const played = encorePicks.filter((p) => p.wasPlayed === true)
  const missed = encorePicks.filter((p) => p.wasPlayed === false)
  const pending = encorePicks.filter((p) => p.wasPlayed === null)

  console.log(`- Played (wasPlayed=true): ${played.length}`)
  console.log(`- Missed (wasPlayed=false): ${missed.length}`)
  console.log(`- Pending (wasPlayed=null): ${pending.length}`)

  if (played.length > 0) {
    console.log(`\nPlayed encore picks:`)
    played.forEach((p) => {
      console.log(
        `  - ${p.submission.user.username}: ${p.song.name} at ${p.submission.show.venue}`
      )
    })
  }

  if (pending.length > 0) {
    console.log(`\nPending encore picks (their shows aren't final yet):`)
    pending.slice(0, 5).forEach((p) => {
      console.log(
        `  - ${p.submission.user.username}: ${p.song.name} at ${p.submission.show.venue} (complete: ${p.submission.show.isComplete})`
      )
    })
  }
}

main().finally(async () => {
  await prisma.$disconnect()
})
