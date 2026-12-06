import { NextRequest, NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { prisma } from "@/lib/prisma"

export async function POST(request: NextRequest) {
  const guard = await requireAdmin()
  if (guard instanceof NextResponse) return guard
  const { session, adminId: originalUserId } = guard

  // The admin's own identity, even when switching while already impersonating
  const originalUsername =
    session.impersonating?.originalUsername ?? session.user.username

  const body = await request.json()
  const { userId } = body

  if (!userId) {
    return NextResponse.json({ error: "userId is required" }, { status: 400 })
  }

  // Don't allow impersonating yourself
  if (userId === originalUserId) {
    return NextResponse.json(
      { error: "Cannot impersonate yourself" },
      { status: 400 }
    )
  }

  // Find the user to impersonate
  const targetUser = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      email: true,
      isAdmin: true,
    },
  })

  if (!targetUser) {
    return NextResponse.json({ error: "User not found" }, { status: 404 })
  }

  // Informational only: the session switch is authorized in the jwt callback
  return NextResponse.json({
    success: true,
    impersonation: {
      originalUserId,
      originalUsername,
      originalIsAdmin: true,
      targetUser: {
        id: targetUser.id,
        username: targetUser.username,
        email: targetUser.email,
        isAdmin: targetUser.isAdmin,
      },
    },
  })
}
