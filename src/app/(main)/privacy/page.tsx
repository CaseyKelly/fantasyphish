import { Metadata } from "next"

export const metadata: Metadata = {
  title: "Privacy",
  description: "What FantasyPhish collects, why, and who handles it.",
  alternates: {
    canonical: "/privacy",
  },
}

const HEADING = "text-xl font-semibold font-display text-white"

export default function PrivacyPage() {
  return (
    <div className="max-w-2xl mx-auto space-y-8 text-gray-300">
      <div>
        <h1 className="text-3xl font-bold font-display text-white">Privacy</h1>
        <p className="mt-2 text-sm text-gray-400">
          Last updated December 25, 2026
        </p>
      </div>

      <section className="space-y-3">
        <h2 className={HEADING}>Your account</h2>
        <p>
          When you sign up we store your email address, username and a scrambled
          (hashed) version of your password, plus the picks you make and the
          scores and achievements they earn. Your username, picks and scores can
          be seen by other people. Your email address isn&apos;t shown to other
          players.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className={HEADING}>How the site is used</h2>
        <p>
          We use PostHog to see which pages and features get used and where
          people get stuck. It records page views, clicks, your device and
          browser type, and your rough location, and it may record your visit so
          we can replay how the page behaved. What you type into forms is hidden
          in those recordings. If you&apos;re signed in, this is linked to your
          account by an ID, not your email address.
        </p>
        <p>
          PostHog keeps a cookie and similar storage in your browser to
          recognize it between visits. If your browser sends a Do Not Track
          signal, we don&apos;t collect any of this.
        </p>
        <p>
          We also use Vercel to measure how fast pages load and Sentry to find
          out about errors.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className={HEADING}>Emails and notifications</h2>
        <p>
          We email you to verify your account and reset your password. Show-day
          reminders can be turned on or off from your profile.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className={HEADING}>Questions</h2>
        <p>
          To ask about your data or have it deleted, email{" "}
          <a
            href="mailto:chalupa@fantasyphish.com?subject=Privacy"
            className="text-red-400 underline hover:text-[#d64545]"
          >
            chalupa@fantasyphish.com
          </a>
          .
        </p>
      </section>
    </div>
  )
}
