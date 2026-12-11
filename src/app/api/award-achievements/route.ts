import { CRON_JOBS, cronRoute } from "@/lib/cron"
import { awardRuleAchievements } from "@/lib/achievement-awards"

// Daily safety net for every rule-based achievement
const handler = cronRoute(CRON_JOBS.awardAchievements, awardRuleAchievements)

export { handler as GET, handler as POST }
