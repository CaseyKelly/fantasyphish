import { convert } from "html-to-text"
import { z } from "zod"
import { prisma } from "@/lib/prisma"

const OUR_DOMAIN = "@fantasyphish.com"
// Not @fantasyphish.com.example.net
const OUR_ADDRESS = /@fantasyphish\.com(?![\w-]|\.\w)/i
// Parsing time grows with the square of how deeply tags nest
export const MAX_HTML_LENGTH = 250_000

/** The parts of a received email that sorting and forwarding read. */
export interface InboundEmail {
  from: string
  reply_to: string[] | null
  subject: string
  html: string | null
  text: string | null
  headers: Record<string, string> | null
  attachments: { filename: string | null }[]
}

/** "Name <a@b.com>" or "a@b.com" as "a@b.com", or null if it isn't one. */
function bareAddress(address: string): string | null {
  const bare = (address.match(/<([^<>]*)>\s*$/)?.[1] ?? address).trim()
  return z.string().email().safeParse(bare).success ? bare : null
}

/**
 * Who a reply to the forwarded email should go to. Anything that isn't an
 * address is left out, since Resend would refuse to send the whole email.
 */
export function replyAddresses(
  email: Pick<InboundEmail, "from" | "reply_to">
): string[] {
  const valid = (addresses: string[]): string[] =>
    addresses.map(bareAddress).filter((address) => address !== null)

  const replyTo = valid(email.reply_to ?? [])
  return replyTo.length > 0 ? replyTo : valid([email.from])
}

/** What looks like spam about an email, or null if nothing does. */
function spamSign(headers: InboundEmail["headers"]): string | null {
  if (!headers) return null

  if (headers["x-ses-spam-verdict"] === "FAIL") {
    return "Amazon's spam check failed"
  }

  // The addresses the sender wrote, not the one it was delivered to. Spam sent
  // through someone else's mailing list or by BCC doesn't name us here.
  // Stringified because Resend sends some headers as objects, whatever its types say.
  const { to, cc } = headers
  if ((to || cc) && !OUR_ADDRESS.test(JSON.stringify([to, cc]))) {
    return `It isn't addressed to ${OUR_DOMAIN}`
  }

  return null
}

async function isFromPlayer(from: string): Promise<boolean> {
  const email = bareAddress(from)?.toLowerCase()
  if (!email) return false
  const player = await prisma.user.findUnique({
    where: { email },
    select: { id: true },
  })
  return player !== null
}

/**
 * Why an email is suspected spam, or null to forward it as normal. Mail from a
 * player's address is never suspected, and neither is mail we can't check.
 */
export async function suspectedSpamReason(
  email: Pick<InboundEmail, "from" | "headers">
): Promise<string | null> {
  const sign = spamSign(email.headers)
  if (!sign) return null

  try {
    return (await isFromPlayer(email.from)) ? null : sign
  } catch (error) {
    console.error("Couldn't check whether the sender is a player:", error)
    return null
  }
}

function withoutLinks(text: string): string {
  // The lookbehind keeps a long run of letters from being rescanned at each one
  return text.replace(
    /((?<![a-z])[a-z]+:\/\/|www\.)[^\s<>]+/gi,
    "[link removed]"
  )
}

/**
 * HTML without its base64 data. Resend puts inline images in the HTML, where
 * one can be longer than everything the sender wrote.
 */
function withoutEmbeddedData(html: string): string {
  return html.replace(/data:[^\s"'<>:,]+;base64,[\w+/=]+/gi, "")
}

function htmlToText(html: string): string {
  return convert(html, {
    wordwrap: false,
    // Without a limit, deeply nested HTML overflows the stack and loses the email
    limits: { maxDepth: 200 },
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
    ],
  }).replace(/\u00a0/g, " ")
}

/**
 * Suspected spam as it's forwarded: plain text without web links, images or
 * attachments, because it goes out from the domain that sends our own email.
 */
export function suspectedSpamMessage(
  email: InboundEmail,
  reason: string
): { subject: string; text: string } {
  const plainText = email.text?.trim()
  const html = plainText ? "" : withoutEmbeddedData(email.html ?? "")
  const isCut = html.length > MAX_HTML_LENGTH
  // Well formed because the cut can split an emoji in half
  const body =
    plainText ||
    htmlToText(html.slice(0, MAX_HTML_LENGTH).toWellFormed()).trim()
  const attachments = email.attachments.map((a) => a.filename ?? "attachment")

  return {
    subject: `[Suspected spam] ${withoutLinks(email.subject)}`,
    text: withoutLinks(
      [
        `From: ${email.from}`,
        `Why: ${reason}`,
        ...(attachments.length > 0
          ? [`Attachments (not forwarded): ${attachments.join(", ")}`]
          : []),
        ...(isCut
          ? ["Cut short: the email was too long to forward in full"]
          : []),
        "",
        body || "No content",
      ].join("\n")
    ),
  }
}
