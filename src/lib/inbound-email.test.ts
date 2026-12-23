import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"

vi.mock("@/lib/prisma", async () => {
  const { createPrismaMock } = await import("@/test-utils/prisma-mock")
  const prisma = createPrismaMock()
  return { prisma, default: prisma }
})

import { prisma } from "@/lib/prisma"
import { resetPrismaMock, type PrismaMock } from "@/test-utils/prisma-mock"
import {
  MAX_HTML_LENGTH,
  replyAddresses,
  suspectedSpamMessage,
  suspectedSpamReason,
} from "./inbound-email"

const db = prisma as unknown as PrismaMock

beforeEach(() => {
  resetPrismaMock(db)
  db.user.findUnique.mockResolvedValue(null)
  vi.spyOn(console, "error").mockImplementation(() => {})
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("suspectedSpamReason", () => {
  const reason = (headers: Record<string, string> | null, from = "a@b.com") =>
    suspectedSpamReason({ from, headers })

  it("passes mail addressed to us that passed Amazon's check", async () => {
    const verdict = { "x-ses-spam-verdict": "PASS" }
    expect(
      await reason({ ...verdict, to: "Chalupa <Chalupa@FantasyPhish.com>" })
    ).toBeNull()
    expect(
      await reason({
        ...verdict,
        to: "friend@x.com",
        cc: "chalupa@fantasyphish.com",
      })
    ).toBeNull()
    const parsed = { value: [{ address: "chalupa@fantasyphish.com" }] }
    expect(await reason({ to: parsed as unknown as string })).toBeNull()
    expect(db.user.findUnique).not.toHaveBeenCalled()
  })

  it("suspects mail that failed Amazon's check", async () => {
    expect(
      await reason({
        to: "chalupa@fantasyphish.com",
        "x-ses-spam-verdict": "FAIL",
      })
    ).toBe("Amazon's spam check failed")
  })

  it("suspects mail sent through a list or by BCC", async () => {
    expect(
      await reason({ to: "support@list.com", "x-ses-spam-verdict": "PASS" })
    ).toBe("It isn't addressed to @fantasyphish.com")
    expect(await reason({ to: "x@fantasyphish.com.example.net" })).toBe(
      "It isn't addressed to @fantasyphish.com"
    )
  })

  it("never suspects a player, whatever case their address is in", async () => {
    db.user.findUnique.mockResolvedValue({ id: "u1" })
    expect(
      await reason({ "x-ses-spam-verdict": "FAIL" }, "Fan <Fan@Example.com>")
    ).toBeNull()
    expect(db.user.findUnique.mock.calls[0][0].where).toEqual({
      email: "fan@example.com",
    })
  })

  it("doesn't look up a sender that isn't an address", async () => {
    expect(await reason({ "x-ses-spam-verdict": "FAIL" }, "nobody")).toBe(
      "Amazon's spam check failed"
    )
    expect(db.user.findUnique).not.toHaveBeenCalled()
  })

  it("passes mail it can't check", async () => {
    expect(await reason(null)).toBeNull()
    expect(await reason({})).toBeNull()
    db.user.findUnique.mockRejectedValue(new Error("db down"))
    expect(await reason({ "x-ses-spam-verdict": "FAIL" })).toBeNull()
  })
})

describe("replyAddresses", () => {
  it("uses Reply-To, then the sender", () => {
    const from = "Fan <fan@example.com>"
    expect(replyAddresses({ from, reply_to: ["Me <me@x.com>"] })).toEqual([
      "me@x.com",
    ])
    expect(replyAddresses({ from, reply_to: [] })).toEqual(["fan@example.com"])
    expect(replyAddresses({ from, reply_to: null })).toEqual([
      "fan@example.com",
    ])
  })

  it("leaves out anything that isn't an address", () => {
    expect(
      replyAddresses({ from: "fan@example.com", reply_to: ["not one"] })
    ).toEqual(["fan@example.com"])
    expect(
      replyAddresses({ from: "a@localhost", reply_to: ["a..b@x.com"] })
    ).toEqual([])
  })
})

describe("suspectedSpamMessage", () => {
  const email = {
    from: "a@b.com",
    reply_to: null,
    subject: "Offer",
    html: null,
    text: null,
    headers: null,
    attachments: [],
  }

  it("marks the subject and removes links", () => {
    expect(
      suspectedSpamMessage(
        {
          ...email,
          from: "www.spam.com <a@b.com>",
          subject: "See www.spam.com",
          text: "Buy<https://spam.com/x> at www.spam.com now",
        },
        "Why not"
      )
    ).toEqual({
      subject: "[Suspected spam] See [link removed]",
      text: "From: [link removed] <a@b.com>\nWhy: Why not\n\nBuy<[link removed]> at [link removed] now",
    })
  })

  it("reads HTML-only mail and names attachments", () => {
    const { text } = suspectedSpamMessage(
      {
        ...email,
        html: '<head><style>p{}</style></head><p>Hi&nbsp;there</p><a href="https://spam.com">Click</a><img src="x">',
        attachments: [{ filename: "a.pdf" }, { filename: null }],
      },
      "r"
    )
    expect(text).toBe(
      "From: a@b.com\nWhy: r\nAttachments (not forwarded): a.pdf, attachment\n\nHi there\n\nClick"
    )
  })

  it("falls back to HTML when the text is blank", () => {
    const { text } = suspectedSpamMessage(
      { ...email, text: " \n", html: "<p>It scored < 5</p><p>Real</p>" },
      "r"
    )
    expect(text).toContain("It scored < 5\n\nReal")
  })

  it("leaves out scripts, and survives deeply nested HTML", () => {
    const { text } = suspectedSpamMessage(
      {
        ...email,
        html: `<p>Hi</p><script>alert(1)</script>${"<div>".repeat(40_000)}`,
      },
      "r"
    )
    expect(text).toBe("From: a@b.com\nWhy: r\n\nHi\n\n...")
  })

  it("cuts HTML that's too long, and says so", () => {
    const { subject, text } = suspectedSpamMessage(
      { ...email, html: `<p>Hi</p>${"<b>".repeat(200_000)}<p>End</p>` },
      "r"
    )
    expect(subject).toBe("[Suspected spam] Offer")
    expect(text).toBe(
      "From: a@b.com\nWhy: r\nCut short: the email was too long to forward in full\n\nHi\n\n..."
    )
  })

  it.each([
    ["a link's tag", '<a href="https://spam.com/x">Click</a>', 15],
    ["an image's tag", '<img src="https://spam.com/x.png">', 15],
    ["an entity", "&nbsp;", 3],
    ["an emoji", "😀", 1],
  ])("survives a cut inside %s", (_, html, cutAt) => {
    const start = "<p>Hi</p>"
    const padding = " ".repeat(MAX_HTML_LENGTH - start.length - cutAt)
    const { text } = suspectedSpamMessage(
      { ...email, html: start + padding + html },
      "r"
    )
    expect(text).toContain("Cut short")
    expect(text).toContain("\n\nHi")
    expect(text).not.toContain("spam.com")
    expect(text.isWellFormed()).toBe(true)
  })

  it.each([
    ["images", '<img src="data:image/png;base64,DATA">'],
    ["fonts", "<style>p{src:url(data:font/woff2;base64,DATA)}</style>"],
  ])("doesn't count embedded %s towards the length", (_, embed) => {
    const data = embed.replace("DATA", "A".repeat(MAX_HTML_LENGTH))
    const { text } = suspectedSpamMessage(
      { ...email, html: `${data}<p>Hi</p>` },
      "r"
    )
    expect(text).toBe("From: a@b.com\nWhy: r\n\nHi")
  })

  it("doesn't cut long plain text", () => {
    const words = "word ".repeat(60_000).trim()
    const { text } = suspectedSpamMessage(
      { ...email, text: words, html: "<b>".repeat(200_000) },
      "r"
    )
    expect(text).toBe(`From: a@b.com\nWhy: r\n\n${words}`)
  })

  // Rescanning the letters would take minutes, well past the test timeout
  it("reads a long run of letters once", () => {
    const letters = "a".repeat(1_000_000)
    const { text } = suspectedSpamMessage(
      { ...email, text: `${letters} 1http://spam.com` },
      "r"
    )
    expect(text).toContain(`${letters} 1[link removed]`)
  })

  it("says when there's no content", () => {
    expect(suspectedSpamMessage(email, "r").text).toContain("No content")
  })
})
