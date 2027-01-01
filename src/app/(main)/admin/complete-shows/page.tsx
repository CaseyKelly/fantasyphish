import { auth } from "@/lib/auth"
import { isAdmin } from "@/lib/admin"
import { redirect, notFound } from "next/navigation"
import { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { lockTimePassedWhere } from "@/lib/show-lock"
import { hasEncore } from "@/lib/setlist-matching"
import CompleteShowsClient from "./CompleteShowsClient"
import RescoreShows from "./RescoreShows"

/** How many of the latest final shows can be rescored from this page. */
const RESCORE_LIST_SIZE = 10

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

  if (!isAdmin(session)) {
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

  const finalShows = await withRetry(
    () =>
      prisma.show.findMany({
        where: { isComplete: true },
        select: {
          id: true,
          venue: true,
          city: true,
          state: true,
          showDate: true,
          _count: { select: { submissions: true } },
        },
        orderBy: { showDate: "desc" },
        take: RESCORE_LIST_SIZE,
      }),
    { operationName: "find final shows for admin" }
  )

  const rows = shows.map((show) => ({
    id: show.id,
    venue: show.venue,
    city: show.city,
    state: show.state,
    showDate: show.showDate.toISOString(),
    lockTime: show.lockTime.toISOString(),
    hasSetlist: show.setlistJson !== null,
    hasEncore: hasEncore(show.setlistJson),
    lastSongAt: show.lastSongAt?.toISOString() ?? null,
    submissionCount: show._count.submissions,
  }))

  const finalRows = finalShows.map((show) => ({
    id: show.id,
    venue: show.venue,
    city: show.city,
    state: show.state,
    showDate: show.showDate.toISOString(),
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

      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold font-display text-white">
            Rescore Final Shows
          </h2>
          <p className="mt-1 text-gray-400">
            If phish.net corrects a setlist after a show is final, rescore it to
            pick up the change. The show stays final, and achievements already
            earned are kept.
          </p>
        </div>
        <RescoreShows shows={finalRows} />
      </section>
    </div>
  )
}
