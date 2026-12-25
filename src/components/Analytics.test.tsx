// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest"
import { render } from "@testing-library/react"

vi.mock("next-auth/react", () => ({ useSession: vi.fn() }))
vi.mock("@/lib/analytics", () => ({ startAnalytics: vi.fn() }))

import { useSession } from "next-auth/react"
import { startAnalytics } from "@/lib/analytics"
import { Analytics } from "./Analytics"
import AdminLayout from "@/app/(main)/admin/layout"
import PrivacyPage from "@/app/(main)/privacy/page"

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

describe("privacy", () => {
  it("keeps admin pages out of recordings", () => {
    const { getByText } = render(<AdminLayout>emails</AdminLayout>)
    expect(getByText("emails")).toHaveClass("ph-no-capture")
  })

  it("tells players about analytics and how to get in touch", () => {
    const { getByRole, getByText } = render(<PrivacyPage />)
    expect(getByText(/We use PostHog/)).toBeInTheDocument()
    expect(
      getByRole("link", { name: "chalupa@fantasyphish.com" })
    ).toHaveAttribute("href", expect.stringContaining("mailto:"))
  })
})
