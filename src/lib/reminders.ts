import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { sendShowReminderEmail } from "@/lib/email"
import { sendPushNotification } from "@/lib/push"
import { openShowWhere } from "@/lib/schedule"
import { getStreaksForUsers, STREAK_HIGHLIGHT_MIN } from "@/lib/streaks"

export interface ReminderRunResult {
  showsChecked: number
  eligibleUsers: number
  sent: number
  failed: number
  pushSent: number
  pushFailed: number
  errors: string[]
}

/**
 * Send show-day pick reminder emails and push notifications to opted-in
 * users who haven't submitted picks yet for today's show(s).
 */
export async function sendPickReminders(options?: {
  dryRunUserId?: string
}): Promise<ReminderRunResult> {
  const now = new Date()
  const todayStart = new Date(now)
  todayStart.setUTCHours(0, 0, 0, 0)
  const tomorrowStart = new Date(todayStart)
  tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1)

  const todaysShows = await withRetry(
    () =>
      prisma.show.findMany({
        where: {
          ...openShowWhere(now),
          showDate: { gte: todayStart, lt: tomorrowStart },
        },
      }),
    { operationName: "find todays shows for reminders" }
  )

  const result: ReminderRunResult = {
    showsChecked: todaysShows.length,
    eligibleUsers: 0,
    sent: 0,
    failed: 0,
    pushSent: 0,
    pushFailed: 0,
    errors: [],
  }

  for (const show of todaysShows) {
    const eligibleUsers = await withRetry(
      () =>
        prisma.user.findMany({
          where: {
            submissions: { none: { showId: show.id } },
            OR: [
              { emailPickReminders: true, emailVerified: { not: null } },
              { pushSubscriptions: { some: {} } },
            ],
            ...(options?.dryRunUserId ? { id: options.dryRunUserId } : {}),
          },
          select: {
            id: true,
            email: true,
            emailPickReminders: true,
            emailVerified: true,
            pushSubscriptions: true,
          },
        }),
      { operationName: `find eligible reminder users for show ${show.id}` }
    )

    result.eligibleUsers += eligibleUsers.length

    const streaks = await getStreaksForUsers(
      eligibleUsers.map((u) => u.id),
      now
    )

    for (const user of eligibleUsers) {
      const currentStreak = streaks.get(user.id)?.current ?? 0
      const streakAtRisk =
        currentStreak >= STREAK_HIGHLIGHT_MIN ? currentStreak : undefined

      if (user.emailPickReminders && user.emailVerified) {
        const { success, error } = await sendShowReminderEmail(user.email, {
          venue: show.venue,
          city: show.city,
          state: show.state,
          showDate: show.showDate,
          lockTime: show.lockTime,
          timezone: show.timezone,
          streakAtRisk,
        })

        if (success) {
          result.sent++
        } else {
          result.failed++
          result.errors.push(`${user.email}: ${error}`)
        }
      }

      for (const subscription of user.pushSubscriptions) {
        const pushResult = await sendPushNotification(subscription, {
          title: streakAtRisk
            ? `🔥 Keep your ${streakAtRisk}-show streak alive`
            : "Show tonight — pick your setlist",
          body: streakAtRisk
            ? `Pick for ${show.venue} before lock or your streak resets.`
            : `You haven't submitted picks for ${show.venue} yet.`,
          url: `/pick/${show.id}?utm_source=reminder&utm_medium=push`,
        })

        if (pushResult.success) {
          result.pushSent++
        } else {
          result.pushFailed++
          result.errors.push(`${user.email} (push): ${pushResult.error}`)
          if (pushResult.expired) {
            // deleteMany: the player may have just turned notifications off,
            // and a row that's already gone mustn't stop the run
            await withRetry(
              () =>
                prisma.pushSubscription.deleteMany({
                  where: { id: subscription.id },
                }),
              { operationName: "delete expired push subscription" }
            )
          }
        }
      }
    }
  }

  console.log(
    `[Reminders] ${result.eligibleUsers} eligible users — email: ${result.sent} sent/${result.failed} failed, push: ${result.pushSent} notifications sent/${result.pushFailed} failed`
  )
  return result
}
