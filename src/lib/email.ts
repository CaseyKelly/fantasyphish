import { Resend } from "resend"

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
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          <div style="background: #2d4654; padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 30px;">
            <h1 style="color: #c23a3a; margin: 0; font-size: 28px;">FantasyPhish</h1>
            <p style="color: #94a3b8; margin: 10px 0 0 0;">Predict the setlist. Score the points.</p>
          </div>
          
          <div style="background: white; padding: 30px; border-radius: 12px;">
            <h2 style="color: #2d4654; margin-top: 0;">Verify your email address</h2>
            
            <p style="color: #333;">Welcome to FantasyPhish! Click the button below to verify your email address and start making your picks.</p>
            
            <div style="text-align: center; margin: 30px 0;">
              <a href="${verificationUrl}" style="background: #c23a3a; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; display: inline-block;">Verify Email</a>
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
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          <div style="background: #2d4654; padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 30px;">
            <h1 style="color: #c23a3a; margin: 0; font-size: 28px;">FantasyPhish</h1>
            <p style="color: #94a3b8; margin: 10px 0 0 0;">Predict the setlist. Score the points.</p>
          </div>
          
          <div style="background: white; padding: 30px; border-radius: 12px;">
            <h2 style="color: #2d4654; margin-top: 0;">Reset your password</h2>
            
            <p style="color: #333;">Click the button below to reset your password. This link will expire in 1 hour.</p>
            
            <div style="text-align: center; margin: 30px 0;">
              <a href="${resetUrl}" style="background: #c23a3a; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; display: inline-block;">Reset Password</a>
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
        </head>
        <body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f5f5f5;">
          <div style="background: #2d4654; padding: 30px; border-radius: 12px; text-align: center; margin-bottom: 30px;">
            <h1 style="color: #c23a3a; margin: 0; font-size: 28px;">FantasyPhish</h1>
            <p style="color: #94a3b8; margin: 10px 0 0 0;">Predict the setlist. Score the points.</p>
          </div>

          <div style="background: white; padding: 30px; border-radius: 12px;">
            <h2 style="color: #2d4654; margin-top: 0;">Don't forget to make your picks!</h2>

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
              <a href="${picksUrl}?utm_source=reminder&amp;utm_medium=email" style="background: #c23a3a; color: white; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: 600; display: inline-block;">Make Your Picks</a>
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
