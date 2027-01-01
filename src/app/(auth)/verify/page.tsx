"use client"

import { useEffect, useRef, useState, Suspense } from "react"
import { useSearchParams, useRouter } from "next/navigation"

import Link from "next/link"
import { CheckCircle, XCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { DonutLogo } from "@/components/DonutLogo"
import { LoadingDonut } from "@/components/LoadingDonut"
import { identifyPlayer, track } from "@/lib/analytics"

function VerifyContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const [status, setStatus] = useState<"loading" | "success" | "error">(
    "loading"
  )
  const [message, setMessage] = useState("")
  const token = searchParams.get("token")
  const verifiedTokenRef = useRef<string | null>(null)

  useEffect(() => {
    const verifyEmail = async () => {
      if (!token) {
        setStatus("error")
        setMessage("No verification token provided")
        return
      }

      // The verify endpoint consumes the token (nulling it on success), so
      // it isn't safe to call twice for the same token. Guard per-token
      // (rather than relying on effect cleanup) because React's StrictMode
      // double-invokes this effect in dev, and both invocations would
      // otherwise race real requests against that non-idempotent endpoint.
      // Tracking the token itself (not just a boolean) means a client-side
      // navigation to a new verify link still triggers a fresh check.
      if (verifiedTokenRef.current === token) {
        return
      }
      verifiedTokenRef.current = token

      try {
        const response = await fetch(`/api/auth/verify?token=${token}`)
        const data = await response.json()

        if (response.ok) {
          setStatus("success")
          setMessage(data.message)
          // The link often opens in another browser than the one they signed
          // up in, so say who this is here too
          identifyPlayer(data.userId)
          track("email_verified")

          // Auto-login the user after verification
          // The user's email is now verified, but we need them to enter their password
          // OR we can redirect them to login with a special flag
          // Since we don't have their password stored in plaintext,
          // we'll redirect to a pre-filled login
          const email = data.email
          if (email) {
            // Store email in sessionStorage for the login page to use
            sessionStorage.setItem("verified-email", email)
          }

          // Redirect to login after 2 seconds
          setTimeout(() => {
            router.push("/login?verified=true")
          }, 2000)
        } else {
          setStatus("error")
          setMessage(data.error)
        }
      } catch {
        setStatus("error")
        setMessage("An error occurred during verification")
      }
    }

    verifyEmail()
  }, [token, router])

  return (
    <Card>
      <CardContent className="pt-6">
        <div className="text-center">
          {status === "loading" && (
            <>
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-white/10 border border-white/15 mb-6">
                <LoadingDonut size="sm" />
              </div>
              <h1 className="text-2xl font-bold font-display text-white mb-4">
                Verifying your email...
              </h1>
              <p className="text-gray-400">Please wait a moment.</p>
            </>
          )}

          {status === "success" && (
            <>
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-green-500/20 mb-6">
                <CheckCircle className="h-8 w-8 text-green-400" />
              </div>
              <h1 className="text-2xl font-bold font-display text-white mb-4">
                Email verified!
              </h1>
              <p className="text-gray-400 mb-6">
                Your account is now active. Redirecting you to login...
              </p>
              <div className="inline-flex items-center justify-center">
                <LoadingDonut size="xs" />
              </div>
            </>
          )}

          {status === "error" && (
            <>
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-[#c23a3a]/20 mb-6">
                <XCircle className="h-8 w-8 text-[#d64545]" />
              </div>
              <h1 className="text-2xl font-bold font-display text-white mb-4">
                Verification failed
              </h1>
              <p className="text-gray-400 mb-6">{message}</p>
              <Link href="/register">
                <Button>Try Again</Button>
              </Link>
            </>
          )}
        </div>
      </CardContent>
    </Card>
  )
}

export default function VerifyPage() {
  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center space-x-2">
            <DonutLogo size="lg" />
            <span className="text-2xl font-bold font-display text-white">
              FantasyPhish
            </span>
          </Link>
        </div>
        <Suspense
          fallback={
            <Card>
              <CardContent className="pt-6">
                <div className="text-center">
                  <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-white/10 border border-white/15 mb-6">
                    <LoadingDonut size="sm" />
                  </div>
                  <h1 className="text-2xl font-bold font-display text-white mb-4">
                    Loading...
                  </h1>
                </div>
              </CardContent>
            </Card>
          }
        >
          <VerifyContent />
        </Suspense>
      </div>
    </div>
  )
}
