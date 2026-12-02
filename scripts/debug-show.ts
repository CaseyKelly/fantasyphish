import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import { config } from "dotenv"

config({ path: ".env.local" })
config({ path: ".env" })

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })

const prisma = new PrismaClient({ adapter })

async function main() {
  // Get the first upcoming show
  const show = await prisma.show.findFirst({
    where: {
      showDate: {
        gte: new Date(),
      },
    },
    orderBy: {
      showDate: "asc",
    },
  })

  if (!show) {
    console.log("No upcoming shows found")
    return
  }

  console.log(
    "DATABASE_URL:",
    process.env.DATABASE_URL?.replace(/:[^:@]+@/, ":****@")
  )
  console.log()
  console.log("Testing show lock logic for:", show.venue)
  console.log("Show date (UTC):", show.showDate.toISOString())
  console.log("Show date (local):", show.showDate.toString())
  console.log()

  const { getLockTime, hasStarted, isShowLocked } =
    await import("../src/lib/show-lock")

  console.log("Lock time:", getLockTime(show).toISOString())
  console.log("Started:", await hasStarted(show))
  console.log("Locked:", await isShowLocked(show))

  await prisma.$disconnect()
}

main()
