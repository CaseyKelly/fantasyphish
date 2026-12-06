import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"

export async function GET() {
  try {
    const guard = await requireAdmin()
    if (guard instanceof NextResponse) return guard

    // Check if PHISHNET_API_KEY is loaded
    const hasApiKey = !!process.env.PHISHNET_API_KEY
    const keyLength = process.env.PHISHNET_API_KEY?.length || 0

    return NextResponse.json({
      hasApiKey,
      keyLength,
      // Don't expose the actual key, just debug info
      keyStart: process.env.PHISHNET_API_KEY?.substring(0, 4) || "none",
    })
  } catch {
    return NextResponse.json({ error: "Debug check failed" }, { status: 500 })
  }
}
