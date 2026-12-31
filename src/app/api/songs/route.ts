import { NextRequest, NextResponse } from "next/server"
import { getPickerSongs } from "@/lib/picker-songs"

/** The guest picker's songs, for the show in `?showId=`. */
export async function GET(request: NextRequest) {
  try {
    const songs = await getPickerSongs(
      request.nextUrl.searchParams.get("showId")
    )
    return NextResponse.json({ songs })
  } catch (error) {
    console.error("Error fetching songs:", error)
    return NextResponse.json(
      { error: "Failed to fetch songs" },
      { status: 500 }
    )
  }
}
