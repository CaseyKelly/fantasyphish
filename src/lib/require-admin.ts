import { NextResponse } from "next/server"
import type { Session } from "next-auth"
import { auth } from "@/lib/auth"
import { isAdmin } from "@/lib/admin"

export interface AdminGuard {
  session: Session
  /** The admin's own id, even while they impersonate someone */
  adminId: string
  /** The admin's own username, even while they impersonate someone */
  adminUsername: string
}

/**
 * The guard at the top of every admin API route: the session when the person
 * signed in is an admin (see `isAdmin()`), else a 401 (signed out) or 403
 * (not an admin) response to return as is.
 *
 * ```ts
 * const guard = await requireAdmin()
 * if (guard instanceof NextResponse) return guard
 * ```
 */
export async function requireAdmin(): Promise<AdminGuard | NextResponse> {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!isAdmin(session)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }
  return {
    session,
    adminId: session.impersonating?.originalUserId ?? session.user.id,
    adminUsername:
      session.impersonating?.originalUsername ?? session.user.username,
  }
}
