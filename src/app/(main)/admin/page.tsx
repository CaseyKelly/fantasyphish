import { auth } from "@/lib/auth"
import { isAdmin } from "@/lib/admin"
import { redirect, notFound } from "next/navigation"
import { Metadata } from "next"
import Link from "next/link"
import {
  BarChart3,
  Clock,
  Eye,
  ChevronRight,
  CheckCircle2,
  Users,
  Map as MapIcon,
} from "lucide-react"
import { Card, CardContent } from "@/components/ui/card"
import { getUpcomingTourWarnings } from "@/lib/tour-status"
import { UpcomingTourWarnings } from "./UpcomingTourWarnings"

export const metadata: Metadata = {
  title: "Admin",
  robots: {
    index: false,
    follow: false,
  },
}

export default async function AdminHubPage() {
  const session = await auth()
  if (!session?.user?.id) {
    redirect("/login")
  }

  const admin = isAdmin(session)
  const isPrivateViewer = session.user.isPrivateViewer

  if (!admin && !isPrivateViewer) {
    notFound()
  }

  const now = new Date()
  const tourWarnings = admin ? await getUpcomingTourWarnings(now) : []

  const tools = [
    ...(admin
      ? [
          {
            href: "/admin/tours",
            title: "Tours",
            description:
              "Activate, complete and close tours to switch what the leaderboard shows, and sync new tours from phish.net.",
            icon: MapIcon,
          },
          {
            href: "/admin/usage",
            title: "Feature Usage",
            description: "Internal view of who's using what across the app.",
            icon: BarChart3,
          },
          {
            href: "/admin/shows",
            title: "Show Settings",
            description:
              "Set a show's number of sets (one opener pick per set), or a manual pick lock time overriding the standard 7 PM venue-time rule.",
            icon: Clock,
          },
          {
            href: "/admin/complete-shows",
            title: "Finalize Shows",
            description:
              "See which locked shows aren't final yet, and finalize one early once you've confirmed it ended. Rescore a final show if phish.net corrects its setlist.",
            icon: CheckCircle2,
          },
          {
            href: "/admin/impersonate",
            title: "Impersonate User",
            description:
              "View the app as another user for debugging or support.",
            icon: Users,
          },
        ]
      : []),
    ...(isPrivateViewer
      ? [
          {
            href: "/submissions",
            title: "Submissions",
            description: "View every submitted pick sheet for the next show.",
            icon: Eye,
          },
        ]
      : []),
  ]

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold font-display text-white">Admin</h1>
        <p className="mt-1 text-gray-400">Tools and internal views.</p>
      </div>

      <UpcomingTourWarnings warnings={tourWarnings} now={now} linkToTours />

      <div className="grid gap-4 sm:grid-cols-2">
        {tools.map((tool) => (
          <Link key={tool.href} href={tool.href}>
            <Card className="h-full transition-colors hover:border-[#5a7b8d]">
              <CardContent className="flex flex-row items-start justify-between gap-4">
                <div className="flex gap-3">
                  <tool.icon className="h-6 w-6 flex-shrink-0 text-gray-400" />
                  <div>
                    <p className="font-semibold text-white">{tool.title}</p>
                    <p className="mt-1 text-sm text-gray-400">
                      {tool.description}
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 flex-shrink-0 text-slate-400" />
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  )
}
