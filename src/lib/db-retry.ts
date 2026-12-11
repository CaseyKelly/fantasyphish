/**
 * Retry utility for database operations to handle intermittent connection issues
 * Common with serverless functions and Neon connection pooler
 */

const CONNECTION_ERROR_MESSAGES = [
  "Can't reach database server",
  "Connection",
  "P1001",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "Error in PostgreSQL connection",
  "Engine is not yet connected",
  "Response from the Engine was empty",
]

/**
 * Whether `error` means the database couldn't be reached (including Prisma
 * cold starts), the only kind of failure `withRetry()` retries. The one
 * connection-error rule: anything that survives the retries is a real
 * failure, so don't catch these elsewhere to treat them as anything else.
 */
export function isConnectionError(error: Error): boolean {
  return CONNECTION_ERROR_MESSAGES.some((message) =>
    error.message.includes(message)
  )
}

export async function withRetry<T>(
  operation: () => Promise<T>,
  options: {
    maxRetries?: number
    delayMs?: number
    operationName?: string
  } = {}
): Promise<T> {
  const {
    maxRetries = 3,
    delayMs = 1000,
    operationName = "operation",
  } = options
  let lastError: Error | undefined

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await operation()
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error))

      if (!isConnectionError(lastError) || attempt === maxRetries) {
        throw lastError
      }

      console.log(
        `[DB Retry] ${operationName} failed on attempt ${attempt}/${maxRetries}: ${lastError.message}`
      )
      console.log(`[DB Retry] Retrying in ${delayMs}ms...`)

      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }

  throw lastError
}
