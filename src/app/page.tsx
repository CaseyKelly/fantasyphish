import { auth } from "@/lib/auth"
import { redirect } from "next/navigation"
import { HomeClient, type HomeShow } from "./HomeClient"
import { currentShow } from "@/lib/schedule"
import { isShowLocked } from "@/lib/show-lock"
import { Metadata } from "next"

export const metadata: Metadata = {
  alternates: {
    canonical: "/",
  },
}

export default async function LandingPage() {
  // Redirect logged-in users to dashboard
  const session = await auth()
  if (session?.user?.id) {
    redirect("/picks")
  }
  return <HomeClient nextShow={await homeShow()} />
}

/** The current show, for the guest picker. */
async function homeShow(): Promise<HomeShow | null> {
  const show = await currentShow()
  if (!show) return null
  return {
    id: show.id,
    venue: show.venue,
    city: show.city ?? "",
    state: show.state ?? "",
    country: show.country ?? "",
    showDate: show.showDate.toISOString(),
    isComplete: show.isComplete,
    lockTime: show.lockTime.toISOString(),
    isLocked: await isShowLocked(show),
    timezone: show.timezone,
    setCount: show.setCount,
    tour: show.tour && {
      id: show.tour.id,
      name: show.tour.name,
      startDate: show.tour.startDate.toISOString(),
      endDate: show.tour.endDate?.toISOString() ?? null,
    },
  }
}
