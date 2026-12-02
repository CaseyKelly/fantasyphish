import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { isAdminFeaturesEnabled } from "@/lib/env"
import {
  computeLockTime,
  getLockTime,
  hasLockTimePassed,
  hasStarted,
} from "@/lib/show-lock"
import { z } from "zod"

const setLockOverrideSchema = z.object({
  showId: z.string().min(1),
  lockTime: z.string().datetime().nullable(),
})

export async function POST(request: NextRequest) {
  try {
    const session = await auth()
    const isAdmin =
      session?.impersonating?.originalIsAdmin ?? session?.user?.isAdmin
    if (!session?.user?.id || !isAdmin || !isAdminFeaturesEnabled()) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const body = await request.json()
    const { showId, lockTime } = setLockOverrideSchema.parse(body)

    const show = await prisma.show.findUnique({ where: { id: showId } })
    if (!show) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }
    if (show.isComplete) {
      return NextResponse.json(
        { error: "Cannot change lock time for a completed show" },
        { status: 400 }
      )
    }

    const lockTimeOverride = lockTime ? new Date(lockTime) : null
    const newLockTime = computeLockTime({ ...show, lockTimeOverride })

    // A show can be reopened only until its setlist starts. Moving the lock
    // time earlier never reopens it.
    if (
      newLockTime > getLockTime(show) &&
      !hasLockTimePassed({ ...show, lockTime: newLockTime }) &&
      (await hasStarted(show))
    ) {
      return NextResponse.json(
        { error: "This show has already started, so it can't be reopened" },
        { status: 400 }
      )
    }

    const updated = await withRetry(
      () =>
        prisma.show.update({
          where: { id: showId },
          data: { lockTime: newLockTime, lockTimeOverride },
        }),
      { operationName: "set show lock time" }
    )
    return NextResponse.json({ success: true, show: updated })
  } catch (error) {
    console.error("[Admin] Set show lock override error:", error)

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0].message },
        { status: 400 }
      )
    }

    return NextResponse.json(
      { error: "Failed to update show lock time" },
      { status: 500 }
    )
  }
}
