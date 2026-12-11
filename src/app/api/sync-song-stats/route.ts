import { CRON_JOBS, cronRoute } from "@/lib/cron"
import { syncSongStats } from "@/lib/song-stats"

// Updates every song's play stats from phish.net
const handler = cronRoute(CRON_JOBS.syncSongStats, syncSongStats)

export { handler as GET, handler as POST }
