import { describe, it, expect } from "vitest"
import { sessionFor } from "@/test-utils/request"
import { isAdmin } from "./admin"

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
