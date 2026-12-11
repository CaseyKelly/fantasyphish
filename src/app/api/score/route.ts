import { CRON_JOBS, cronRoute } from "@/lib/cron"
import { scoreLockedShows } from "@/lib/show-scoring"

// Scores every locked show progressively, every 10 minutes during tours
const handler = cronRoute(CRON_JOBS.score, () =>
  scoreLockedShows({ logPrefix: CRON_JOBS.score.logPrefix })
)

export { handler as GET, handler as POST }
