import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin } from "@/lib/require-admin"
import { sendPickReminders } from "@/lib/reminders"

// Required either way, so a missing or malformed body can't email everyone
const testRemindersSchema = z.object({ dryRunSelf: z.boolean() })

export async function POST(request: NextRequest) {
  try {
    const guard = await requireAdmin()
    if (guard instanceof NextResponse) return guard
    const { adminId } = guard

    const parsed = testRemindersSchema.safeParse(
      await request.json().catch(() => null)
    )
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            "dryRunSelf is required: true sends only to you, false to every eligible player",
        },
        { status: 400 }
      )
    }
    const { dryRunSelf } = parsed.data

    console.log(
      `[Admin] Test reminders triggered by ${adminId}${
        dryRunSelf ? " (self only)" : ""
      }`
    )

    const result = await sendPickReminders(
      dryRunSelf ? { dryRunUserId: adminId } : undefined
    )

    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    console.error("[Admin] Test reminders error:", error)
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Test reminder send failed",
      },
      { status: 500 }
    )
  }
}
