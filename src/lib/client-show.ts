import type { Show, Tour } from "@prisma/client"
import { isShowLocked } from "@/lib/show-lock"

/**
 * A show as the browser gets it: dates as ISO strings, missing places as "",
 * and whether it's locked worked out on the server (`isShowLocked()`), for
 * `useShowLock()` to flip once the lock time passes.
 */
export interface ClientShow {
  id: string
  venue: string
  city: string
  state: string
  country: string
  showDate: string
  isComplete: boolean
  lockTime: string
  isLocked: boolean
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
