import { NextResponse } from "next/server"
import { getPickerSongs } from "@/lib/picker-songs"

export async function GET() {
  try {
    const songs = await getPickerSongs()
    return NextResponse.json({ songs })
  } catch (error) {
    console.error("Error fetching songs:", error)
    return NextResponse.json(
      { error: "Failed to fetch songs" },
      { status: 500 }
    )
  }
}
