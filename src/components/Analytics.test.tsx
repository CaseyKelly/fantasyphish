// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render } from "@testing-library/react"

vi.mock("next-auth/react", () => ({ useSession: vi.fn() }))
vi.mock("next/navigation", () => ({ usePathname: vi.fn(() => "/") }))
vi.mock("@/lib/analytics", () => ({
  startAnalytics: vi.fn(),
  trackPixelPageView: vi.fn(),
}))

import { useSession } from "next-auth/react"
import { usePathname } from "next/navigation"
import { startAnalytics, trackPixelPageView } from "@/lib/analytics"
import { Analytics } from "./Analytics"
import AdminLayout from "@/app/(main)/admin/layout"

const session = (value: unknown) =>
  vi.mocked(useSession).mockReturnValue(value as never)

beforeEach(() => {
  vi.clearAllMocks()
})

describe("Analytics", () => {
  it("waits for the session, then starts for whoever is signed in", () => {
    session({ data: undefined, status: "loading" })
    const { rerender } = render(<Analytics />)
    expect(startAnalytics).not.toHaveBeenCalled()

    session({ data: null, status: "unauthenticated" })
    rerender(<Analytics />)
    expect(startAnalytics).toHaveBeenLastCalledWith({
      userId: undefined,
      impersonating: false,
    })

    session({ data: { user: { id: "u1" } }, status: "authenticated" })
    rerender(<Analytics />)
    // A refetched session for the same player changes nothing
    session({ data: { user: { id: "u1" } }, status: "authenticated" })
    rerender(<Analytics />)
    expect(startAnalytics).toHaveBeenCalledTimes(2)
    expect(startAnalytics).toHaveBeenLastCalledWith({
      userId: "u1",
      impersonating: false,
    })
  })

  it("sends the pixel one page view per page, once the session is known", () => {
    session({ data: undefined, status: "loading" })
    const { rerender } = render(<Analytics />)
    expect(trackPixelPageView).not.toHaveBeenCalled()

    session({ data: null, status: "unauthenticated" })
    rerender(<Analytics />)
    rerender(<Analytics />)
    expect(trackPixelPageView).toHaveBeenCalledTimes(1)
    // An impersonation has to be known before the page view goes out
    expect(vi.mocked(startAnalytics).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(trackPixelPageView).mock.invocationCallOrder[0]
    )

    vi.mocked(usePathname).mockReturnValue("/leaderboard")
    rerender(<Analytics />)
    expect(trackPixelPageView).toHaveBeenCalledTimes(2)
  })

  it("says when an admin is impersonating", () => {
    session({
      data: { user: { id: "u2" }, impersonating: { originalUserId: "a1" } },
      status: "authenticated",
    })
    render(<Analytics />)
    expect(startAnalytics).toHaveBeenCalledWith({
      userId: "u2",
      impersonating: true,
    })
  })
})

describe("admin layout", () => {
  it("keeps admin pages out of recordings", () => {
    const { getByText } = render(<AdminLayout>emails</AdminLayout>)
    expect(getByText("emails")).toHaveClass("ph-no-capture")
  })
})
