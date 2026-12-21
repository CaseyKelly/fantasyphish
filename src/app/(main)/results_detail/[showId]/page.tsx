import { auth } from "@/lib/auth"
import { isAdmin } from "@/lib/admin"
import { prisma } from "@/lib/prisma"
import { Metadata } from "next"
import { notFound } from "next/navigation"
import ResultsClient from "./ResultsClient"
import { withRetry } from "@/lib/db-retry"
import { loadShowResults } from "@/lib/show-results"
import { parseUTCDate } from "@/lib/date-utils"

interface ResultsPageProps {
  params: Promise<{ showId: string }>
}

export async function generateMetadata({
  params,
}: ResultsPageProps): Promise<Metadata> {
  const { showId } = await params

  const show = await withRetry(
    () =>
      prisma.show.findUnique({
        where: { id: showId },
        include: {
          tour: true,
        },
      }),
    { operationName: "find show for results metadata" }
  )

  if (!show) {
    return {
      title: "Show Not Found",
    }
  }

  const place = [show.city, show.state].filter(Boolean).join(", ")
  const title = `Phish at ${show.venue}${place ? ` - ${place}` : ""}`
  const tourInfo = show.tour ? ` Part of the ${show.tour.name}.` : ""
  const description = `Setlist and results for Phish at ${show.venue}${
    place ? ` in ${place}` : ""
  } on ${parseUTCDate(show.showDate, "MMMM d, yyyy")}.${tourInfo}`

  return {
    title,
    description,
    openGraph: {
      title: `${title} | FantasyPhish`,
      description,
      type: "website",
    },
    twitter: {
      card: "summary_large_image",
      title: `${title} | FantasyPhish`,
      description,
    },
    alternates: {
      canonical: `/results_detail/${showId}`,
    },
    robots: {
      index: true,
      follow: true,
    },
  }
}

// Open to everyone: signed out, or without picks, it's the same page with no
// picks (see loadShowResults())
export default async function ResultsPage({ params }: ResultsPageProps) {
  const { showId } = await params
  const session = await auth()

  const results = await loadShowResults(showId, session?.user?.id ?? null)
  if (!results) notFound()

  return <ResultsClient initialResults={results} isAdmin={isAdmin(session)} />
}
