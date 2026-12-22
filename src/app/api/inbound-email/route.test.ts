import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

const resend = vi.hoisted(() => ({
  verify: vi.fn(),
  get: vi.fn(),
  listAttachments: vi.fn(),
  send: vi.fn(),
}))

vi.mock("resend", () => ({
  Resend: vi.fn(function () {
    return {
      webhooks: { verify: resend.verify },
      emails: {
        send: resend.send,
        receiving: {
          get: resend.get,
          attachments: { list: resend.listAttachments },
        },
      },
    }
  }),
}))

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  const prisma = createPrismaMock()
  return { prisma, default: prisma }
})

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import { makeRequest } from "@/test-utils/request"
import { POST } from "./route"

const db = prisma as unknown as PrismaMock

const content = {
  from: "fan@example.com",
  reply_to: null,
  subject: "Hi",
  html: "<p>hello</p>",
  text: null,
  headers: { to: "chalupa@fantasyphish.com", "x-ses-spam-verdict": "PASS" },
  attachments: [],
}

const received = {
  type: "email.received",
  data: {
    email_id: "em_1",
    from: "fan@example.com",
    to: ["hello@fantasyphish.com"],
    subject: "Hi",
    cc: [],
    attachments: [],
  },
}

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(
    makeRequest("/api/inbound-email", {
      method: "POST",
      body: JSON.stringify(body),
      headers,
    })
  )
}

const svix = {
  "svix-id": "id",
  "svix-timestamp": "ts",
  "svix-signature": "sig",
}

beforeEach(() => {
  Object.values(resend).forEach((fn) => fn.mockReset())
  resetPrismaMock(db)
  db.user.findUnique.mockResolvedValue(null)
  resend.get.mockResolvedValue({ data: content, error: null })
  resend.send.mockResolvedValue({ data: { id: "fwd_1" }, error: null })
  vi.stubEnv("RESEND_WEBHOOK_SECRET", "")
  vi.spyOn(console, "log").mockImplementation(() => {})
  vi.spyOn(console, "warn").mockImplementation(() => {})
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("POST /api/inbound-email", () => {
  it("acknowledges non-received events without forwarding", async () => {
    const json = await (await post({ type: "email.sent", data: {} })).json()
    expect(json).toEqual({ received: true })
    expect(resend.send).not.toHaveBeenCalled()
  })

  it("forwards received emails with their HTML body", async () => {
    const json = await (await post(received)).json()
    expect(json).toEqual({ received: true, forwarded: "fwd_1" })
    const args = resend.send.mock.calls[0][0]
    expect(args.subject).toBe("FWD: Hi")
    expect(args.html).toContain("<p>hello</p>")
    expect(args.html).toContain("fan@example.com")
    expect(args.html).not.toContain("CC:")
  })

  it("falls back to text, then a placeholder, and includes CC and attachments", async () => {
    resend.get.mockResolvedValueOnce({
      data: { ...content, html: null, text: "line1\nline2" },
      error: null,
    })
    resend.listAttachments.mockResolvedValue({
      data: {
        data: [
          { download_url: "https://dl/1", filename: "a.pdf", size: 2048 },
          { download_url: "https://dl/2" },
        ],
      },
    })
    await post({
      ...received,
      data: { ...received.data, cc: ["cc@x.com"], attachments: [{}] },
    })
    const html = resend.send.mock.calls[0][0].html
    expect(html).toContain("line1<br>line2")
    expect(html).toContain("CC:</strong> cc@x.com")
    expect(html).toContain("📎 a.pdf (2KB)")
    expect(html).toContain("📎 attachment (0KB)")

    resend.get.mockResolvedValueOnce({
      data: { ...content, html: null },
      error: null,
    })
    resend.listAttachments.mockResolvedValueOnce({ data: null })
    await post({ ...received, data: { ...received.data, attachments: [{}] } })
    expect(resend.send.mock.calls[1][0].html).toContain("<p>No content</p>")
  })

  it("sends replies to the person who wrote", async () => {
    resend.get.mockResolvedValue({
      data: { ...content, reply_to: ["Fan <other@example.com>"] },
      error: null,
    })
    await post(received)
    expect(resend.send.mock.calls[0][0].replyTo).toEqual(["other@example.com"])
  })

  it("still forwards when the reply address is refused", async () => {
    resend.send.mockResolvedValueOnce({ data: null, error: { message: "x" } })
    const json = await (await post(received)).json()
    expect(json).toEqual({ received: true, forwarded: "fwd_1" })
    expect(resend.send.mock.calls[1][0].replyTo).toBeUndefined()
    expect(resend.send.mock.calls[1][0].html).toContain("<p>hello</p>")
  })

  it("forwards a player's email in full even if it looks like spam", async () => {
    db.user.findUnique.mockResolvedValue({ id: "u1" })
    resend.get.mockResolvedValue({
      data: {
        ...content,
        headers: { ...content.headers, "x-ses-spam-verdict": "FAIL" },
      },
      error: null,
    })
    await post(received)
    const args = resend.send.mock.calls[0][0]
    expect(args.subject).toBe("FWD: Hi")
    expect(args.html).toContain("<p>hello</p>")
  })

  it("forwards suspected spam as marked plain text", async () => {
    resend.get.mockResolvedValue({
      data: {
        ...content,
        headers: { ...content.headers, "x-ses-spam-verdict": "FAIL" },
      },
      error: null,
    })
    const json = await (
      await post({ ...received, data: { ...received.data, attachments: [{}] } })
    ).json()
    expect(json).toEqual({ received: true, forwarded: "fwd_1" })
    const args = resend.send.mock.calls[0][0]
    expect(args.subject).toBe("[Suspected spam] Hi")
    expect(args.text).toContain("hello")
    expect(args.html).toBeUndefined()
    expect(args.replyTo).toEqual(["fan@example.com"])
    expect(resend.listAttachments).not.toHaveBeenCalled()
  })

  it("500s when fetching or forwarding fails", async () => {
    resend.get.mockResolvedValueOnce({ data: null, error: { message: "x" } })
    expect((await post(received)).status).toBe(500)
    resend.send.mockResolvedValue({ data: null, error: { message: "x" } })
    expect((await post(received)).status).toBe(500)
  })

  it("500s on malformed JSON", async () => {
    const res = await POST(
      makeRequest("/api/inbound-email", { method: "POST", body: "{bad" })
    )
    expect(res.status).toBe(500)
  })

  it("refuses everything in production without a webhook secret", async () => {
    vi.stubEnv("VERCEL_ENV", "production")
    expect((await post(received, svix)).status).toBe(503)
    expect(resend.get).not.toHaveBeenCalled()
    expect(resend.send).not.toHaveBeenCalled()
  })

  describe("with a webhook secret", () => {
    beforeEach(() => {
      vi.stubEnv("RESEND_WEBHOOK_SECRET", "whsec")
    })

    it("requires svix headers", async () => {
      expect((await post(received)).status).toBe(401)
    })

    it("rejects bad signatures", async () => {
      resend.verify.mockImplementation(() => {
        throw new Error("bad sig")
      })
      const res = await post(received, svix)
      expect((await res.json()).error).toBe("Invalid webhook signature")
    })

    it("accepts valid signatures", async () => {
      expect((await post(received, svix)).status).toBe(200)
      expect(resend.verify.mock.calls[0][0]).toMatchObject({
        headers: { id: "id", timestamp: "ts", signature: "sig" },
        webhookSecret: "whsec",
      })
    })
  })
})
