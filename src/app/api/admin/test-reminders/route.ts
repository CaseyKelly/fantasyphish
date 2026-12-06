import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { sendPickReminders } from "@/lib/reminders"

export async function POST(request: NextRequest) {
  try {
    const guard = await requireAdmin()
    if (guard instanceof NextResponse) return guard
    const { adminId } = guard

    const body = await request.json().catch(() => ({}))

    console.log(
      `[Admin] Test reminders triggered by ${adminId}${
        body.dryRunSelf ? " (self only)" : ""
      }`
    )

    const result = await sendPickReminders(
      body.dryRunSelf ? { dryRunUserId: adminId } : undefined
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
