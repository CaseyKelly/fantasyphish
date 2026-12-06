import type { Session } from "next-auth"

/**
 * Whether the person signed in is an admin (terms are defined in
 * `CONTEXT.md`). Impersonating someone never changes this: an admin acting as
 * a player is still an admin, and a player can't impersonate anyone.
 *
 * Every admin check goes through here (or `requireAdmin()` in API routes). No
 * server imports, so client components (the Navbar) use it too.
 */
export function isAdmin(session: Session | null | undefined): boolean {
  if (!session?.user?.id) return false
  return session.impersonating?.originalIsAdmin ?? session.user.isAdmin ?? false
}
