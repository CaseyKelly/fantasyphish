import { prisma } from "@/lib/prisma"
import { withRetry } from "@/lib/db-retry"
import { clockShowStatus } from "@/lib/show-lock"
import { EMPTY_PICK_VIEW, pickView, type PickView } from "@/lib/pick-view"
import { setlistView, type SetlistView } from "@/lib/setlist-matching"
import type { ShowStatus } from "@/lib/show-state"

// One show's results for whoever opens its page (terms are defined in
// CONTEXT.md). The page's first load and its refresh (/api/results) both
// come from here, so they always agree.

export interface ShowResults {
  show: {
    id: string
    venue: string
    /** "" when the show has none */
    city: string
    state: string
    /** ISO, midnight UTC on the show's date */
    showDate: string
    /** From the clock and the saved setlist, never phish.net */
    status: ShowStatus
  }
  /** Whether the visitor is signed in, as of this load */
  signedIn: boolean
  /** The visitor's submission: null when signed out or without picks */
  submission: { id: string } | null
  /** The visitor's picks, with no rows when they have no submission */
  pickView: PickView
  /** Each song marks the visitor's pick it matched. Null until there's a setlist */
  setlist: SetlistView | null
}

/**
 * A show's results as the player `userId` sees them, or as anyone signed out
 * does when it's null. Null for an unknown show. Reads only the database.
 */
export async function loadShowResults(
  showId: string,
  userId: string | null
): Promise<ShowResults | null> {
  const [show, submission] = await Promise.all([
    withRetry(() => prisma.show.findUnique({ where: { id: showId } }), {
      operationName: "find show for results",
    }),
    userId
      ? withRetry(
          () =>
            prisma.submission.findUnique({
              where: { userId_showId: { userId, showId } },
              // pickView() puts them in slot order
              include: { picks: { include: { song: true } } },
            }),
          { operationName: "find submission for results" }
        )
      : null,
  ])
  if (!show) return null

  return {
    show: {
      id: show.id,
      venue: show.venue,
      city: show.city ?? "",
      state: show.state ?? "",
      showDate: show.showDate.toISOString(),
      status: clockShowStatus(show),
    },
    signedIn: userId !== null,
    submission: submission && { id: submission.id },
    pickView: submission ? pickView(submission, show) : EMPTY_PICK_VIEW,
    setlist: setlistView(show.setlistJson, submission?.picks),
  }
}
