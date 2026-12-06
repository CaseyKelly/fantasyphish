import { NextResponse } from "next/server"
import { requireAdmin } from "@/lib/require-admin"
import { prisma } from "@/lib/prisma"

export async function GET() {
  const guard = await requireAdmin()
  if (guard instanceof NextResponse) return guard
  const { adminId } = guard

  // Get all users except the current admin
  const users = await prisma.user.findMany({
    where: {
      id: { not: adminId },
    },
    select: {
      id: true,
      username: true,
      email: true,
      isAdmin: true,
      createdAt: true,
    },
    orderBy: {
      username: "asc",
    },
  })

  return NextResponse.json({ users })
}
