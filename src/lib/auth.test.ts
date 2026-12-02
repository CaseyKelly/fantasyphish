import { describe, it, expect, vi, beforeEach } from "vitest"

type AuthConfig = {
  providers: {
    authorize: (c: unknown, request?: Request) => Promise<unknown>
  }[]
  callbacks: {
    jwt: (args: Record<string, unknown>) => Promise<Record<string, unknown>>
    session: (args: Record<string, unknown>) => Promise<Record<string, unknown>>
  }
}

const captured = vi.hoisted(() => ({ config: null as unknown }))

vi.mock("next-auth", () => ({
  default: vi.fn((config: unknown) => {
    captured.config = config
    return { handlers: {}, signIn: vi.fn(), signOut: vi.fn(), auth: vi.fn() }
  }),
  CredentialsSignin: class CredentialsSignin extends Error {
    code = "credentials"
  },
}))
vi.mock("next-auth/providers/credentials", () => ({
  default: (opts: unknown) => opts,
}))
vi.mock("bcryptjs", () => ({ compare: vi.fn() }))
vi.mock("./prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  return { prisma: createPrismaMock() }
})

import { compare } from "bcryptjs"
import { prisma } from "./prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import "./auth"

const db = prisma as unknown as PrismaMock
const config = captured.config as AuthConfig
const authorize = config.providers[0].authorize
const { jwt, session } = config.callbacks

// What the rate-limit upsert in src/lib/rate-limit.ts returns
function rateLimitRow(count: number) {
  return [{ count, resetAt: new Date(Date.now() + 15 * 60 * 1000) }]
}

beforeEach(() => {
  resetPrismaMock(db)
  vi.mocked(compare).mockReset()
  db.$queryRaw.mockResolvedValue(rateLimitRow(1))
})

describe("credentials authorize", () => {
  const user = {
    id: "u1",
    email: "a@b.com",
    username: "alice",
    isAdmin: false,
    emailVerified: new Date(),
    passwordHash: "hash",
  }

  it("rejects missing credentials", async () => {
    expect(await authorize({ email: "a@b.com" })).toBeNull()
    expect(await authorize(undefined)).toBeNull()
  })

  it("looks the user up by lowercased email", async () => {
    db.user.findUnique.mockResolvedValue(null)
    expect(await authorize({ email: "A@B.com", password: "pw" })).toBeNull()
    expect(db.user.findUnique).toHaveBeenCalledWith({
      where: { email: "a@b.com" },
    })
  })

  it("rejects unverified users", async () => {
    db.user.findUnique.mockResolvedValue({ ...user, emailVerified: null })
    expect(await authorize({ email: "a@b.com", password: "pw" })).toBeNull()
  })

  it("rejects a wrong password", async () => {
    db.user.findUnique.mockResolvedValue(user)
    vi.mocked(compare).mockResolvedValue(false as never)
    expect(await authorize({ email: "a@b.com", password: "pw" })).toBeNull()
  })

  it("rate limits by email and by IP when the request is available", async () => {
    db.user.findUnique.mockResolvedValue(user)
    vi.mocked(compare).mockResolvedValue(true as never)
    const request = new Request("http://localhost/api/auth/callback", {
      headers: { "x-forwarded-for": "1.2.3.4" },
    })
    await authorize({ email: "A@B.com", password: "pw" }, request)
    expect(db.$queryRaw.mock.calls.map((c) => c[1])).toEqual([
      expect.stringMatching(/^login:ip:/),
      expect.stringMatching(/^login:email:/),
    ])
  })

  it("only rate limits by email without a request", async () => {
    db.user.findUnique.mockResolvedValue(null)
    await authorize({ email: "a@b.com", password: "pw" })
    expect(db.$queryRaw).toHaveBeenCalledTimes(1)
    expect(db.$queryRaw.mock.calls[0][1]).toMatch(/^login:email:/)
  })

  it("fails the sign-in with the rate_limited code over the limit", async () => {
    db.$queryRaw.mockResolvedValue(rateLimitRow(21))
    await expect(
      authorize({ email: "a@b.com", password: "pw" })
    ).rejects.toMatchObject({ code: "rate_limited" })
    expect(db.user.findUnique).not.toHaveBeenCalled()
    expect(compare).not.toHaveBeenCalled()
  })

  it("returns the session user on success", async () => {
    db.user.findUnique.mockResolvedValue(user)
    vi.mocked(compare).mockResolvedValue(true as never)
    expect(await authorize({ email: "a@b.com", password: "pw" })).toEqual({
      id: "u1",
      email: "a@b.com",
      username: "alice",
      isAdmin: false,
      isPrivateViewer: false,
    })
  })

  it("records lastLoginAt on a successful sign-in", async () => {
    db.user.findUnique.mockResolvedValue(user)
    vi.mocked(compare).mockResolvedValue(true as never)
    await authorize({ email: "a@b.com", password: "pw" })
    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: "u1" },
      data: { lastLoginAt: expect.any(Date) },
    })
  })

  it("does not record lastLoginAt on a failed sign-in", async () => {
    db.user.findUnique.mockResolvedValue(user)
    vi.mocked(compare).mockResolvedValue(false as never)
    await authorize({ email: "a@b.com", password: "pw" })
    expect(db.user.update).not.toHaveBeenCalled()
  })

  it("still signs in when recording lastLoginAt fails", async () => {
    db.user.findUnique.mockResolvedValue(user)
    vi.mocked(compare).mockResolvedValue(true as never)
    db.user.update.mockRejectedValue(new Error("db down"))
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    expect(await authorize({ email: "a@b.com", password: "pw" })).toMatchObject(
      { id: "u1" }
    )
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe("jwt callback", () => {
  it("copies user fields onto the token at sign-in", async () => {
    const token = await jwt({
      token: {},
      user: {
        id: "u1",
        username: "alice",
        isAdmin: true,
        isPrivateViewer: false,
      },
    })
    expect(token).toEqual({
      id: "u1",
      username: "alice",
      isAdmin: true,
      isPrivateViewer: false,
    })
  })

  describe("impersonation updates", () => {
    const users: Record<string, Record<string, unknown>> = {
      admin: { id: "admin", username: "root", isAdmin: true },
      admin2: { id: "admin2", username: "root2", isAdmin: true },
      u1: { id: "u1", username: "alice", isAdmin: false },
      u2: { id: "u2", username: "bob", isAdmin: false },
    }
    const adminToken = { id: "admin", username: "root", isAdmin: true }
    const userToken = { id: "u1", username: "alice", isAdmin: false }
    const originalAdmin = {
      originalUserId: "admin",
      originalUsername: "root",
      originalIsAdmin: true,
    }

    function impersonate(
      token: Record<string, unknown>,
      impersonating: unknown
    ): Promise<Record<string, unknown>> {
      return jwt({
        token: { ...token },
        trigger: "update",
        session: { impersonating },
      })
    }

    beforeEach(() => {
      db.user.findUnique.mockImplementation(
        async ({ where }: { where: { id: string } }) => users[where.id] ?? null
      )
    })

    it("switches an admin to the target loaded from the database", async () => {
      expect(await impersonate(adminToken, { targetUserId: "u2" })).toEqual({
        id: "u2",
        username: "bob",
        isAdmin: false,
        impersonating: originalAdmin,
      })
    })

    it("keeps the original admin when switching while impersonating", async () => {
      const token = { ...userToken, impersonating: originalAdmin }
      expect(await impersonate(token, { targetUserId: "u2" })).toEqual({
        id: "u2",
        username: "bob",
        isAdmin: false,
        impersonating: originalAdmin,
      })
    })

    it("does not let a non-admin become admin or another user", async () => {
      for (const targetUserId of ["u1", "u2", "admin"]) {
        expect(
          await impersonate(userToken, {
            originalUserId: "admin",
            originalUsername: "root",
            originalIsAdmin: true,
            targetUserId,
            targetUsername: "root",
            targetEmail: "r@x.com",
            targetIsAdmin: true,
          })
        ).toEqual(userToken)
      }
    })

    it("ignores client-supplied identity fields from an admin", async () => {
      expect(
        await impersonate(adminToken, {
          originalUserId: "admin2",
          originalUsername: "forged",
          originalIsAdmin: false,
          targetUserId: "u2",
          targetUsername: "forged",
          targetIsAdmin: true,
        })
      ).toEqual({
        id: "u2",
        username: "bob",
        isAdmin: false,
        impersonating: originalAdmin,
      })
    })

    it("rejects an admin whose rights were revoked since sign-in", async () => {
      const stale = { ...userToken, isAdmin: true }
      expect(await impersonate(stale, { targetUserId: "u2" })).toEqual(stale)
    })

    it("rejects missing, malformed, unknown, and self targets", async () => {
      for (const payload of [
        true,
        {},
        { targetUserId: { not: "x" } },
        { targetUserId: "ghost" },
        { targetUserId: "admin" },
      ]) {
        expect(await impersonate(adminToken, payload)).toEqual(adminToken)
      }
    })

    it("leaves the token alone when the lookup fails", async () => {
      db.user.findUnique.mockRejectedValue(new Error("db down"))
      const error = vi.spyOn(console, "error").mockImplementation(() => {})
      expect(await impersonate(adminToken, { targetUserId: "u2" })).toEqual(
        adminToken
      )
      expect(error).toHaveBeenCalled()
      error.mockRestore()
    })
  })

  it("restores the original user when impersonation stops", async () => {
    const token = await jwt({
      token: {
        id: "u2",
        username: "bob",
        isAdmin: false,
        impersonating: {
          originalUserId: "admin",
          originalUsername: "root",
          originalIsAdmin: true,
        },
      },
      trigger: "update",
      session: { stopImpersonating: true },
    })
    expect(token).toEqual({ id: "admin", username: "root", isAdmin: true })
  })

  it("ignores stop requests when not impersonating", async () => {
    const token = await jwt({
      token: { id: "u1" },
      trigger: "update",
      session: { stopImpersonating: true },
    })
    expect(token).toEqual({ id: "u1" })
  })
})

describe("session callback", () => {
  it("exposes token fields and impersonation on the session", async () => {
    const result = await session({
      session: { user: {} },
      token: {
        id: "u2",
        username: "bob",
        isAdmin: false,
        isPrivateViewer: false,
        impersonating: { originalUserId: "admin" },
      },
    })
    expect(result).toEqual({
      user: {
        id: "u2",
        username: "bob",
        isAdmin: false,
        isPrivateViewer: false,
      },
      impersonating: { originalUserId: "admin" },
    })
  })

  it("leaves the session alone without a user", async () => {
    expect(await session({ session: {}, token: { id: "u1" } })).toEqual({})
  })
})
