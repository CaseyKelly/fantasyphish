import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { loadShowResults } from "@/lib/show-results"

/**
 * A show's results for whoever asks, signed in or not: the same data the
 * results page loads with (see `loadShowResults()`), for its refresh and the
 * picker's locked panel.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ showId: string }> }
) {
  try {
    const session = await auth()
    const { showId } = await params

    const results = await loadShowResults(showId, session?.user?.id ?? null)
    if (!results) {
      return NextResponse.json({ error: "Show not found" }, { status: 404 })
    }

    return NextResponse.json(results)
  } catch (error) {
    console.error("Error fetching results:", error)
    return NextResponse.json(
      { error: "Failed to fetch results" },
      { status: 500 }
    )
  }
}
