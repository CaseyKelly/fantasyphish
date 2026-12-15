import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("next-auth/react", () => ({ signIn: vi.fn() }))

import { signIn } from "next-auth/react"
import { isProduction } from "./env"
import { signInWithRetry } from "./auth-client"
import { cn } from "./cn"

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("isProduction", () => {
  it("is true only for the Vercel production environment", () => {
    vi.stubEnv("VERCEL_ENV", "production")
    expect(isProduction()).toBe(true)
  })

  it("treats a local production build as dev", () => {
    vi.stubEnv("VERCEL_ENV", "")
    vi.stubEnv("NODE_ENV", "production")
    expect(isProduction()).toBe(false)
  })

  it("is false for preview deployments", () => {
    vi.stubEnv("VERCEL_ENV", "preview")
    expect(isProduction()).toBe(false)
  })
})

describe("signInWithRetry", () => {
  const signInMock = vi.mocked(signIn)

  beforeEach(() => {
    signInMock.mockReset()
  })

  it("returns the first result when it succeeds", async () => {
    signInMock.mockResolvedValueOnce({ ok: true, error: undefined } as never)
    expect(await signInWithRetry("a@b.com", "pw")).toEqual({
      ok: true,
      error: undefined,
    })
    expect(signInMock).toHaveBeenCalledTimes(1)
    expect(signInMock).toHaveBeenCalledWith("credentials", {
      email: "a@b.com",
      password: "pw",
      redirect: false,
    })
  })

  it("retries once after a returned error", async () => {
    signInMock
      .mockResolvedValueOnce({ error: "CredentialsSignin" } as never)
      .mockResolvedValueOnce({ ok: true } as never)
    expect(await signInWithRetry("a@b.com", "pw")).toEqual({ ok: true })
    expect(signInMock).toHaveBeenCalledTimes(2)
  })

  it("does not retry a rate-limited sign-in", async () => {
    signInMock.mockResolvedValueOnce({
      error: "CredentialsSignin",
      code: "rate_limited",
    } as never)
    expect(await signInWithRetry("a@b.com", "pw")).toMatchObject({
      code: "rate_limited",
    })
    expect(signInMock).toHaveBeenCalledTimes(1)
  })

  it("retries once after a thrown error", async () => {
    signInMock
      .mockRejectedValueOnce(new Error("csrf"))
      .mockResolvedValueOnce({ ok: true } as never)
    expect(await signInWithRetry("a@b.com", "pw")).toEqual({ ok: true })
  })
})

describe("cn", () => {
  it("drops falsy values and lets later Tailwind classes win", () => {
    expect(cn("px-4 py-3", false, null, undefined, "p-0")).toBe("p-0")
    expect(cn("a", "b")).toBe("a b")
  })
})
