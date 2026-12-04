import { auth } from "@/lib/auth"
import { redirect, notFound } from "next/navigation"
import { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { lockTimePassedWhere } from "@/lib/show-lock"
import { hasEncore } from "@/lib/show-state"
import type { PhishNetSetlist } from "@/lib/phishnet"
import CompleteShowsClient from "./CompleteShowsClient"

export const metadata: Metadata = {
  title: "Finalize Shows",
  robots: {
    index: false,
    follow: false,
  },
}

export default async function AdminCompleteShowsPage() {
  const session = await auth()
  if (!session?.user?.id) {
    redirect("/login")
  }

  const isAdmin = session.impersonating?.originalIsAdmin ?? session.user.isAdmin
  if (!isAdmin) {
    notFound()
  }

  const shows = await withRetry(
    () =>
      prisma.show.findMany({
        where: {
          isComplete: false,
          ...lockTimePassedWhere(),
        },
        select: {
          id: true,
          venue: true,
          city: true,
          state: true,
          showDate: true,
          lockTime: true,
          setlistJson: true,
          lastSongAt: true,
          _count: { select: { submissions: true } },
        },
        orderBy: { showDate: "asc" },
      }),
    { operationName: "find in-progress shows for admin" }
  )

  const rows = shows.map((show) => ({
    id: show.id,
    venue: show.venue,
    city: show.city,
    state: show.state,
    showDate: show.showDate.toISOString(),
    lockTime: show.lockTime.toISOString(),
    hasSetlist: show.setlistJson !== null,
    hasEncore: hasEncore(show.setlistJson as unknown as PhishNetSetlist | null),
    lastSongAt: show.lastSongAt?.toISOString() ?? null,
    submissionCount: show._count.submissions,
  }))

  return (
    <div className="space-y-8">
      <div>
        <Link
          href="/admin"
          className="inline-flex items-center gap-1 text-sm text-gray-400 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Admin
        </Link>
        <h1 className="mt-2 text-3xl font-bold font-display text-white">
          Finalize Shows
        </h1>
        <p className="mt-1 text-gray-400">
          Locked shows that aren&apos;t final yet. A show becomes final an hour
          after its last song once there&apos;s an encore, or three hours after
          it without one. Finalize one early if you&apos;ve confirmed it ended.
          Shows with no setlist a day after lock are no longer checked.
        </p>
      </div>

      <CompleteShowsClient initialShows={rows} />
    </div>
  )
}
