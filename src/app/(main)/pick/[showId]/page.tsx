import { auth } from "@/lib/auth"
import { prisma } from "@/lib/prisma"
import { notFound, redirect } from "next/navigation"
import { PickClient } from "./PickClient"
import { Metadata } from "next"
import { withRetry } from "@/lib/db-retry"
import { loadPicker } from "../picker-data"
import { ReminderNudge } from "../ReminderNudge"

interface PickPageProps {
  params: Promise<{ showId: string }>
}

export async function generateMetadata({
  params,
}: PickPageProps): Promise<Metadata> {
  const { showId } = await params

  const show = await withRetry(
    () =>
      prisma.show.findUnique({
        where: { id: showId },
        include: { tour: true },
      }),
    { operationName: "find show for pick metadata" }
  )

  if (!show) {
    return {
      title: "Show Not Found",
    }
  }

  const showDateStr = new Date(show.showDate).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  })

  const title = `Make Picks for Phish at ${show.venue} - ${show.city}, ${show.state}`
  const tourInfo = show.tour ? ` Part of the ${show.tour.name}.` : ""
  const description = `Make your song picks for Phish at ${show.venue} in ${show.city}, ${show.state} on ${showDateStr}.${tourInfo}`

  return {
    title,
    description,
    openGraph: {
      title: `${title} | FantasyPhish`,
      description,
    },
    alternates: {
      canonical: `/pick/${showId}`,
    },
  }
}

export default async function PickPage({ params }: PickPageProps) {
  const session = await auth()
  if (!session?.user?.id) {
    redirect("/login")
  }

  const { showId } = await params
  const picker = await loadPicker(showId, session.user.id)
  if (!picker) {
    notFound()
  }

  return (
    <div className="max-w-4xl mx-auto">
      <PickClient
        show={picker.show}
        songs={picker.songs}
        existingPicks={picker.existingPicks}
        totalPoints={picker.totalPoints}
        isLocked={picker.show.isLocked}
        lockTime={picker.show.lockTime}
        userId={session.user.id}
      />
      {!picker.notificationsEnabled && (
        <ReminderNudge username={session.user.username} />
      )}
    </div>
  )
}
