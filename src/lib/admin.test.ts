import { describe, it, expect, vi, beforeEach } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))

import { NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { sessionFor } from "@/test-utils/request"
import { isAdmin } from "./admin"
import { requireAdmin } from "./require-admin"

const authMock = vi.mocked(auth)

const impersonating = (originalIsAdmin: boolean, isAdminNow = false) =>
  sessionFor(
    { id: "u2", isAdmin: isAdminNow },
    {
      impersonating: {
        originalUserId: "admin-1",
        originalUsername: "root",
        originalIsAdmin,
      },
    }
  )

describe("isAdmin", () => {
  it("is false when signed out", () => {
    expect(isAdmin(null)).toBe(false)
    expect(isAdmin(undefined)).toBe(false)
    expect(isAdmin({ user: { isAdmin: true } } as never)).toBe(false)
  })

  it("follows User.isAdmin", () => {
    expect(isAdmin(sessionFor({ isAdmin: true }))).toBe(true)
    expect(isAdmin(sessionFor({ isAdmin: false }))).toBe(false)
  })

  it("keeps an admin an admin while impersonating a player", () => {
    expect(isAdmin(impersonating(true))).toBe(true)
  })

  it("never comes from the identity being impersonated", () => {
    expect(isAdmin(impersonating(false, true))).toBe(false)
  })
})

describe("requireAdmin", () => {
  beforeEach(() => vi.clearAllMocks())

  async function status(): Promise<number | "ok"> {
    const guard = await requireAdmin()
    return guard instanceof NextResponse ? guard.status : "ok"
  }

  it("401s when signed out and 403s for players", async () => {
    authMock.mockResolvedValue(null as never)
    expect(await status()).toBe(401)
    authMock.mockResolvedValue(sessionFor({ isAdmin: false }))
    expect(await status()).toBe(403)
  })

  it("returns the session and the admin's id", async () => {
    const session = sessionFor({ id: "admin-1", isAdmin: true })
    authMock.mockResolvedValue(session)
    expect(await requireAdmin()).toEqual({ session, adminId: "admin-1" })
  })

  it("gives the admin's own id while impersonating", async () => {
    authMock.mockResolvedValue(impersonating(true))
    expect(await requireAdmin()).toMatchObject({ adminId: "admin-1" })
  })
})
