import { NextRequest, NextResponse } from "next/server"
import { hash } from "bcryptjs"
import { randomBytes } from "crypto"
import { prisma } from "@/lib/prisma"
import { sendVerificationEmail } from "@/lib/email"
import { z } from "zod"
import { PickType } from "@prisma/client"
import { validatePicks } from "@/lib/pick-rules"
import { isShowLocked } from "@/lib/show-lock"
import {
  RATE_LIMITS,
  checkRateLimit,
  getClientIp,
  rateLimitResponse,
} from "@/lib/rate-limit"
import { registerSchema } from "./schema"

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { email, username, password, showId, picks } =
      registerSchema.parse(body)

    const rateLimit = await checkRateLimit(
      RATE_LIMITS.registerIp,
      getClientIp(request.headers)
    )
    if (!rateLimit.allowed) {
      return rateLimitResponse(
        rateLimit,
        "Too many sign-up attempts from this network. Please try again later."
      )
    }

    // Check if email already exists
    const existingEmail = await prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    })

    if (existingEmail) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 400 }
      )
    }

    // Check if username already exists
    const allUsers = await prisma.user.findMany()
    const existingUsername = allUsers.find(
      (u) => u.username.toLowerCase() === username.toLowerCase()
    )

    if (existingUsername) {
      return NextResponse.json(
        { error: "This username is already taken" },
        { status: 400 }
      )
    }

    // Picks made as a guest must match the show's set count. Once the show
    // has locked the account is still created, but without the picks.
    let picksLocked = false
    if (showId && picks) {
      const show = await prisma.show.findUnique({
        where: { id: showId },
      })
      if (!show) {
        return NextResponse.json({ error: "Show not found" }, { status: 404 })
      }
      picksLocked = await isShowLocked(show)
      const pickError = picksLocked ? null : validatePicks(picks, show.setCount)
      if (pickError) {
        return NextResponse.json({ error: pickError }, { status: 400 })
      }
    }

    // Hash password
    const passwordHash = await hash(password, 12)

    // Generate verification token
    const verificationToken = randomBytes(32).toString("hex")
    const verificationExpiry = new Date(Date.now() + 24 * 60 * 60 * 1000) // 24 hours

    // Create user and optionally their picks in a transaction
    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: email.toLowerCase(),
          username,
          passwordHash,
          verificationToken,
          verificationExpiry,
        },
      })

      let submission = null

      // If picks are provided, create submission
      if (showId && picks && !picksLocked) {
        submission = await tx.submission.create({
          data: {
            userId: user.id,
            showId,
            picks: {
              create: picks.map((pick) => ({
                songId: pick.songId,
                pickType: pick.pickType as PickType,
                openerSet:
                  pick.pickType === "OPENER" ? (pick.openerSet ?? 1) : null,
              })),
            },
          },
          include: {
            picks: {
              include: { song: true },
            },
          },
        })
      }

      return { user, submission }
    })

    // Send verification email
    const { success, error } = await sendVerificationEmail(
      result.user.email,
      verificationToken
    )

    if (!success) {
      console.error("Failed to send verification email:", error)
      // Don't fail registration, but log the error
    }

    return NextResponse.json({
      success: true,
      picksLocked,
      message: result.submission
        ? "Registration successful! Your picks have been saved. Please check your email to verify your account."
        : picksLocked
          ? "Your account was created, but this show has already locked so your picks weren't saved. Please check your email to verify your account."
          : "Registration successful! Please check your email to verify your account.",
    })
  } catch (error) {
    console.error("Registration error:", error)

    // Log more details for debugging
    if (error instanceof Error) {
      console.error("Error message:", error.message)
      console.error("Error stack:", error.stack)
    }

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: error.issues[0].message },
        { status: 400 }
      )
    }

    return NextResponse.json(
      {
        error: "An error occurred during registration",
        details: error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    )
  }
}
