import { prisma } from "@/lib/prisma"
import { CRON_JOBS, cronRoute } from "@/lib/cron"
import { syncCurrentAndNextYear } from "@/lib/tour-sync"

// Syncs this year's and next year's tours and shows from phish.net
const handler = cronRoute(CRON_JOBS.syncTours, () =>
  syncCurrentAndNextYear(prisma)
)

export { handler as GET, handler as POST }
