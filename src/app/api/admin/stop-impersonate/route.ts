import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"

export async function POST() {
  // Passes while impersonating a player: requireAdmin() checks the admin
  const guard = await requireAdmin()
  if (guard instanceof NextResponse) return guard
  const { session, adminId, adminUsername } = guard

  if (!session.impersonating) {
    return NextResponse.json(
      { error: "Not currently impersonating" },
      { status: 400 }
    )
  }

  // Return success - the client will update the session
  return NextResponse.json({
    success: true,
    originalUser: { id: adminId, username: adminUsername, isAdmin: true },
  })
}
