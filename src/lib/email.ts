import { Resend } from "resend"

// Emails follow the site's look: its two fonts where the mail app loads web
// fonts (Apple Mail does; Gmail and Outlook fall back to the system font), the
// dark header with the donut, and the red button
const EMAIL_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&amp;family=Instrument+Sans:wght@400;600&amp;display=swap"
const BODY_FONT =
  "'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif"
const DISPLAY_FONT = `'Bricolage Grotesque', ${BODY_FONT}`
const BUTTON_STYLE =
  "background-color: #c23a3a; background-image: linear-gradient(180deg, #d84848, #b83434); color: white; padding: 14px 28px; text-decoration: none; border-radius: 10px; font-weight: 600; display: inline-block;"
const EMAIL_HEADER = `
          <div style="background-color: #1d3442; background-image: linear-gradient(180deg, #1d3442, #162731); padding: 30px; border-radius: 16px; text-align: center; margin-bottom: 30px;">
            <div style="width: 20px; height: 20px; border: 10px solid #c23a3a; border-radius: 50%; margin: 0 auto 14px auto;"></div>
            <h1 style="font-family: ${DISPLAY_FONT}; color: #ffffff; margin: 0; font-size: 30px; font-weight: 800; letter-spacing: -0.02em;">FantasyPhish</h1>
            <p style="color: #a8b5c7; margin: 10px 0 0 0;">Predict the setlist. Score the points.</p>
          </div>`

const FROM_EMAIL =
  process.env.FROM_EMAIL || "FantasyPhish <noreply@fantasyphish.com>"

// Lets e2e runs skip the real Resend API call for verification emails so
// CI doesn't burn Resend's daily send quota. The verification token is
// already persisted to the DB before this is called, so tests can read it
// there instead of polling a real inbox. A separate scheduled workflow
// runs without this flag to confirm the real Resend integration still works.
const SKIP_EMAIL_SEND = process.env.SKIP_EMAIL_SEND === "true"

function getResendClient() {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    throw new Error("RESEND_API_KEY is not configured")
  }
  return new Resend(apiKey)
}

export async function sendVerificationEmail(
  email: string,
  token: string
): Promise<{ success: boolean; error?: string }> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
  const verificationUrl = `${appUrl}/verify?token=${token}`

  if (SKIP_EMAIL_SEND) {
    console.log("SKIP_EMAIL_SEND set - skipping verification email")
    return { success: true }
  }

  try {
    const resend = getResendClient()
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject: "Verify your FantasyPhish account",
      tags: [
        {
          name: "category",
          value: "verification",
        },
      ],
      headers: {
        "X-Entity-Ref-ID": token,
      },
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <link href="${EMAIL_FONTS_URL}" rel="stylesheet">
        </head>
        <body style="font-family: ${BODY_FONT}; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          ${EMAIL_HEADER}
          
          <div style="background: white; padding: 30px; border-radius: 12px;">
            <h2 style="font-family: ${DISPLAY_FONT}; color: #1d3442; margin-top: 0; letter-spacing: -0.02em;">Verify your email address</h2>
            
            <p style="color: #333;">Welcome to FantasyPhish! Click the button below to verify your email address and start making your picks.</p>
            
            <div style="text-align: center; margin: 30px 0;">
              <a href="${verificationUrl}" style="${BUTTON_STYLE}">Verify Email</a>
            </div>
            
            <p style="color: #666; font-size: 14px;">Or copy and paste this link into your browser:</p>
            <p style="color: #666; font-size: 14px; word-break: break-all;">${verificationUrl}</p>
            
            <p style="color: #666; font-size: 14px;">This link will expire in 24 hours.</p>
            
            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 30px 0;">
            
            <p style="color: #999; font-size: 12px; text-align: center;">
              If you didn't create a FantasyPhish account, you can safely ignore this email.
            </p>
          </div>
        </body>
        </html>
      `,
    })

    if (error) {
      console.error("Error sending verification email:", error)
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch (error) {
    console.error("Error sending verification email:", error)
    return { success: false, error: "Failed to send verification email" }
  }
}

export async function sendPasswordResetEmail(
  email: string,
  token: string
): Promise<{ success: boolean; error?: string }> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
  const resetUrl = `${appUrl}/reset-password?token=${token}`

  try {
    const resend = getResendClient()
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject: "Reset your FantasyPhish password",
      tags: [
        {
          name: "category",
          value: "password-reset",
        },
      ],
      headers: {
        "X-Entity-Ref-ID": token,
      },
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <link href="${EMAIL_FONTS_URL}" rel="stylesheet">
        </head>
        <body style="font-family: ${BODY_FONT}; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          ${EMAIL_HEADER}
          
          <div style="background: white; padding: 30px; border-radius: 12px;">
            <h2 style="font-family: ${DISPLAY_FONT}; color: #1d3442; margin-top: 0; letter-spacing: -0.02em;">Reset your password</h2>
            
            <p style="color: #333;">Click the button below to reset your password. This link will expire in 1 hour.</p>
            
            <div style="text-align: center; margin: 30px 0;">
              <a href="${resetUrl}" style="${BUTTON_STYLE}">Reset Password</a>
            </div>
            
            <p style="color: #666; font-size: 14px;">Or copy and paste this link into your browser:</p>
            <p style="color: #666; font-size: 14px; word-break: break-all;">${resetUrl}</p>
            
            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 30px 0;">
            
            <p style="color: #999; font-size: 12px; text-align: center;">
              If you didn't request a password reset, you can safely ignore this email.
            </p>
          </div>
        </body>
        </html>
      `,
    })

    if (error) {
      console.error("Error sending password reset email:", error)
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch (error) {
    console.error("Error sending password reset email:", error)
    return { success: false, error: "Failed to send password reset email" }
  }
}

export async function sendShowReminderEmail(
  email: string,
  show: {
    venue: string
    city: string | null
    state: string | null
    showDate: Date
    lockTime: Date
    timezone: string | null
    /** Current show streak to call out, if it's long enough to be worth protecting */
    streakAtRisk?: number
  }
): Promise<{ success: boolean; error?: string }> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
  const picksUrl = `${appUrl}/picks`
  const location = [show.city, show.state].filter(Boolean).join(", ")
  const lockTimeStr = show.timezone
    ? new Intl.DateTimeFormat("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
        timeZone: show.timezone,
      }).format(show.lockTime)
    : show.lockTime.toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      })

  try {
    const resend = getResendClient()
    const { error } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject: show.streakAtRisk
        ? `🔥 Keep your ${show.streakAtRisk}-show streak alive: pick for ${show.venue} tonight`
        : `Reminder: Submit your picks for tonight's show at ${show.venue}`,
      tags: [
        {
          name: "category",
          value: "pick-reminder",
        },
      ],
      html: `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <link href="${EMAIL_FONTS_URL}" rel="stylesheet">
        </head>
        <body style="font-family: ${BODY_FONT}; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          ${EMAIL_HEADER}

          <div style="background: white; padding: 30px; border-radius: 12px;">
            <h2 style="font-family: ${DISPLAY_FONT}; color: #1d3442; margin-top: 0; letter-spacing: -0.02em;">Don't forget to make your picks!</h2>

            <p style="color: #333;">Phish plays tonight at <strong>${show.venue}</strong>${location ? ` in ${location}` : ""}, and you haven't submitted your picks yet.</p>

            <p style="color: #333;">Picks lock tonight at <strong>${lockTimeStr}</strong> &mdash; get them in before then to compete for points.</p>
${
  show.streakAtRisk
    ? `
            <p style="color: #333;">🔥 You've picked <strong>${show.streakAtRisk} shows in a row</strong>. Miss tonight and your streak resets to zero.</p>
`
    : ""
}
            <div style="text-align: center; margin: 30px 0;">
              <a href="${picksUrl}?utm_source=reminder&amp;utm_medium=email" style="${BUTTON_STYLE}">Make Your Picks</a>
            </div>

            <p style="color: #666; font-size: 14px;">Or copy and paste this link into your browser:</p>
            <p style="color: #666; font-size: 14px; word-break: break-all;">${picksUrl}</p>

            <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 30px 0;">

            <p style="color: #999; font-size: 12px; text-align: center;">
              You're receiving this because you opted in to show-day pick reminders. You can turn this off from your profile.
            </p>
          </div>
        </body>
        </html>
      `,
    })

    if (error) {
      console.error("Error sending show reminder email:", error)
      return { success: false, error: error.message }
    }

    return { success: true }
  } catch (error) {
    console.error("Error sending show reminder email:", error)
    return { success: false, error: "Failed to send show reminder email" }
  }
}
