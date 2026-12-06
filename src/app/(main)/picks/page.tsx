import { redirect } from "next/navigation"
import { Sparkles } from "lucide-react"
import { auth } from "@/lib/auth"
import { currentShow } from "@/lib/schedule"
import { Card, CardContent } from "@/components/ui/card"
import { DonutLogo } from "@/components/DonutLogo"
import { loadPicker } from "../pick/picker-data"
import { ReminderNudge } from "../pick/ReminderNudge"
import { CurrentPickClient } from "./CurrentPickClient"

/** The current show's picker (see `currentShow()`), or "opening soon". */
export default async function PicksPage() {
  const session = await auth()
  if (!session?.user?.id) {
    redirect("/login")
  }

  const show = await currentShow()
  const picker = show ? await loadPicker(show.id, session.user.id) : null

  if (!picker) {
    return (
      <div className="space-y-8">
        {/* Header */}
        <div>
          <h1 className="text-3xl font-bold font-display text-white">
            Make Your Picks
          </h1>
          <p className="text-slate-400 mt-1">
            Select your songs for the next show
          </p>
        </div>

        {/* Empty State - No Upcoming Shows */}
        <div className="min-h-[60vh] flex items-center justify-center px-4">
          <Card className="max-w-2xl w-full bg-gradient-to-br from-[#1e3340] to-[#2d4654] border-[#3d5a6c]/50">
            <CardContent className="py-16 px-8 text-center">
              {/* Animated Donut Logo */}
              <div className="mb-8 flex justify-center">
                <div className="relative">
                  <DonutLogo size="xl" />
                  <div className="absolute -top-2 -right-2">
                    <Sparkles className="h-6 w-6 text-[#c23a3a] animate-pulse" />
                  </div>
                </div>
              </div>

              {/* Main Message */}
              <h2 className="text-3xl sm:text-4xl font-bold font-display text-white mb-6">
                Picks Opening Soon!
              </h2>

              <p className="text-base text-gray-400 max-w-xl mx-auto mb-8 leading-relaxed">
                Check back before the first show to make your picks! Choose 13
                songs &mdash; an opener for each set, an encore, and regular
                picks &mdash; to compete for glory.
              </p>

              {/* Status Box */}
              <div className="inline-flex items-center space-x-3 px-6 py-4 bg-[#3d5a6c]/30 rounded-xl border border-[#3d5a6c]/50">
                <Sparkles className="h-5 w-5 text-[#c23a3a] animate-pulse" />
                <span className="text-gray-300 font-medium">
                  Picks open before first show
                </span>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <>
      <CurrentPickClient
        show={picker.show}
        songs={picker.songs}
        existingPicks={picker.existingPicks}
        totalPoints={picker.totalPoints}
        isLocked={picker.isLocked}
        lockTime={picker.lockTime}
        timezone={picker.timezone}
        tourName={picker.tour?.name ?? null}
        userId={session.user.id}
      />
      {!picker.notificationsEnabled && (
        <ReminderNudge username={session.user.username} />
      )}
    </>
  )
}
