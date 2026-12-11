import { CRON_JOBS, cronRoute } from "@/lib/cron"
import { sendPickReminders } from "@/lib/reminders"

// Show-day pick reminders, sent at noon Mountain
const handler = cronRoute(CRON_JOBS.sendReminders, () => sendPickReminders())

export { handler as GET, handler as POST }
