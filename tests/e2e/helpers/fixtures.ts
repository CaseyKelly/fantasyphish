import { test as base } from "@playwright/test"
import { PrismaClient } from "@prisma/client"
import { PrismaPg } from "@prisma/adapter-pg"
import crypto from "crypto"
import { hash } from "bcryptjs"
import { computeLockTime } from "@/lib/show-lock"

// bcrypt's minimum cost, not the 12 registration uses. Signing in costs the
// server as much as the stored hash did, and 4 workers logging in at once
// share its one thread: at 12, that alone could take over 2s of a login's
// 10s timeout in CI. auth.spec.ts's registration test still covers a real hash.
const FIXTURE_BCRYPT_COST = 4

export async function hashPassword(password: string): Promise<string> {
  return hash(password, FIXTURE_BCRYPT_COST)
}

// Every show stores a lock time; fixtures get the default (7 PM at the venue).
export function defaultLockTime(
  showDate: Date,
  state: string | null = null
): Date {
  return computeLockTime({
    showDate,
    timezone: null,
    state,
    lockTimeOverride: null,
  })
}

// Date.now() alone isn't enough to keep usernames unique once spec files run
// concurrently across Playwright workers - two files calling this in the same
// millisecond would otherwise collide on the `username @unique` constraint.
export function uniqueUsername(prefix: string): string {
  return `${prefix}${Date.now()}${crypto.randomBytes(3).toString("hex")}`
}

// Helper function to create a user directly in the database (bypasses email sending)
export async function createTestUser(
  prisma: PrismaClient,
  options: {
    email: string
    username: string
    password: string
    verified?: boolean
    isAdmin?: boolean
  }
): Promise<{ email: string; username: string; password: string }> {
  const {
    email,
    username,
    password,
    verified = true,
    isAdmin = false,
  } = options

  const hashedPassword = await hashPassword(password)

  await prisma.user.create({
    data: {
      email: email.toLowerCase(),
      username,
      passwordHash: hashedPassword,
      emailVerified: verified ? new Date() : null,
      verificationToken: verified
        ? null
        : crypto.randomBytes(32).toString("hex"),
      isAdmin,
    },
  })

  return { email, username, password }
}

// Extend the base test with database cleanup
export const test = base.extend<{
  cleanupEmail: (email: string) => Promise<void>
  prisma: PrismaClient
  createUser: (options: {
    email: string
    username: string
    password: string
    verified?: boolean
  }) => Promise<{ email: string; username: string; password: string }>
  createAdmin: (options: {
    email: string
    username: string
    password: string
    verified?: boolean
  }) => Promise<{ email: string; username: string; password: string }>
}>({
  // Provide a Prisma client for tests
  prisma: async ({}, use) => {
    const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL })
    const prisma = new PrismaClient({ adapter })
    await use(prisma)
    await prisma.$disconnect()
  },

  // Automatically cleanup test users after each test
  cleanupEmail: async ({ prisma }, use) => {
    const emailsToCleanup: string[] = []

    // Provide the cleanup function to the test
    await use(async (email: string) => {
      emailsToCleanup.push(email)
    })

    // After the test completes, delete all registered test users
    for (const email of emailsToCleanup) {
      try {
        await prisma.user.delete({
          where: { email: email.toLowerCase() },
        })
      } catch (error) {
        // User might not exist, which is fine
        console.log(`Could not delete user ${email}:`, error)
      }
    }
  },

  // Helper to create test users directly in DB
  createUser: async ({ prisma, cleanupEmail }, use) => {
    await use(async (options) => {
      const result = await createTestUser(prisma, options)
      // Register for cleanup only after successful creation
      await cleanupEmail(options.email)
      return result
    })
  },

  // Helper to create admin users directly in DB
  createAdmin: async ({ prisma, cleanupEmail }, use) => {
    await use(async (options) => {
      const result = await createTestUser(prisma, { ...options, isAdmin: true })
      // Register for cleanup only after successful creation
      await cleanupEmail(options.email)
      return result
    })
  },
})

export { expect } from "@playwright/test"
