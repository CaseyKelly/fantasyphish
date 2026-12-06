import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { prisma } from "@/lib/prisma"
import { syncCurrentAndNextYear } from "@/lib/tour-sync"

/** The admin "Sync from phish.net" button: the same sync the daily cron runs. */
export async function POST() {
  try {
    const guard = await requireAdmin()
    if (guard instanceof NextResponse) return guard

    const summary = await syncCurrentAndNextYear(prisma)
    console.log(
      `[Admin:SyncTours] ${guard.adminUsername} synced tours: ${summary.totalToursCreated} tours created, ${summary.totalShowsCreated} shows created, ${summary.totalShowsUpdated} shows updated`
    )
    return NextResponse.json({ success: true, ...summary })
  } catch (error) {
    console.error("[Admin:SyncTours] Error syncing tours:", error)
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Failed to sync tours",
      },
      { status: 500 }
    )
  }
}
