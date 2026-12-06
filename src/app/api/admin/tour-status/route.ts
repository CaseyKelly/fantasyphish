import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { requireAdmin } from "@/lib/require-admin"
import { changeTourStatus } from "@/lib/tour-status"

const tourStatusSchema = z.object({
  tourId: z.string().min(1),
  action: z.enum(["activate", "complete", "close"]),
})

/** Moves a tour one step forward: activate, complete or close. */
export async function POST(request: NextRequest) {
  try {
    const guard = await requireAdmin()
    if (guard instanceof NextResponse) return guard

    let body: unknown
    try {
      body = await request.json()
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 })
    }
    const parsed = tourStatusSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: "tourId and a valid action are required" },
        { status: 400 }
      )
    }
    const { tourId, action } = parsed.data

    const result = await changeTourStatus(tourId, action)
    switch (result.outcome) {
      case "not_found":
        return NextResponse.json({ error: "Tour not found" }, { status: 404 })
      case "blocked":
        return NextResponse.json({ error: result.reason }, { status: 409 })
    }

    console.log(
      `[Admin:TourStatus] ${guard.adminUsername} moved ${result.tour.name} to ${result.tour.status} (${result.awarded} placement achievements awarded)`
    )
    return NextResponse.json({ success: true, ...result })
  } catch (error) {
    console.error("[Admin:TourStatus] Error changing tour status:", error)
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Failed to change tour status",
      },
      { status: 500 }
    )
  }
}
