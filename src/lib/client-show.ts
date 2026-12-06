import type { Show, Tour } from "@prisma/client"
import { isShowLocked } from "@/lib/show-lock"
import { showStatus, type ShowStatus } from "@/lib/show-state"

/**
 * A show as the browser gets it: dates as ISO strings, missing places as "",
 * and its status worked out on the server (`showStatus()` with
 * `isShowLocked()`), for `useShowStatus()` to lock once the lock time passes.
 */
export interface ClientShow {
  id: string
  venue: string
  city: string
  state: string
  country: string
  showDate: string
  lockTime: string
  status: ShowStatus
  timezone: string | null
  setCount: number
  tour: {
    id: string
    name: string
    startDate: string
    endDate: string | null
  } | null
}

export async function toClientShow(
  show: Show & { tour: Tour | null }
): Promise<ClientShow> {
  return {
    id: show.id,
    venue: show.venue,
    city: show.city ?? "",
    state: show.state ?? "",
    country: show.country ?? "",
    showDate: show.showDate.toISOString(),
    lockTime: show.lockTime.toISOString(),
    status: showStatus({
      isComplete: show.isComplete,
      isLocked: await isShowLocked(show),
      setlistJson: show.setlistJson,
    }),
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
