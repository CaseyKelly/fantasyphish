const SHOWN_KEY_PREFIX = "fp:invite-prompt:v1"

function shownKey(userId: string, tourId: string): string {
  return `${SHOWN_KEY_PREFIX}:${userId}:${tourId}`
}

/**
 * Whether a player's save should show the picker's invite line: only their
 * first save on a tour, as far as this browser knows. Asking uses it up for
 * the tour, whatever the answer, unless it's held (see
 * `settleCarriedInvitePrompt()`). When the browser can't remember that, the
 * answer is no, so the line never nags.
 */
export function claimInvitePrompt(
  userId: string,
  tourId: string,
  editing: boolean
): boolean {
  try {
    const key = shownKey(userId, tourId)
    const stored = window.localStorage.getItem(key)
    if (stored === "shown") return false
    // A held line waits for the next show they pick, not an update
    if (stored === "held" && editing) return false
    window.localStorage.setItem(key, "shown")
    // Saved picks from before this browser kept track: not a first save
    return !editing
  } catch (err) {
    console.warn("Failed to remember the invite prompt in localStorage", err)
    return false
  }
}

// Saving on /pick/[showId] moves the player to /picks, which is a new picker.
// This carries the line across. It's in memory only, so a reload drops it.
let carried: { userId: string; tourId: string } | null = null

/** Keeps the line for the picker a save is about to redirect to. */
export function carryInvitePrompt(userId: string, tourId: string): void {
  carried = { userId, tourId }
}

/** Whether a save just redirected here with the line showing. */
export function isInvitePromptCarried(tourId: string | undefined): boolean {
  return carried !== null && carried.tourId === tourId
}

/** When the player dismisses the line before the redirect finishes. */
export function dropCarriedInvitePrompt(): void {
  carried = null
}

/**
 * Once the redirect has landed. A picker that can't show the line (an earlier
 * show, already locked) holds it for the player's next new show instead, so
 * the tour's one showing isn't spent on a line nobody saw.
 */
export function settleCarriedInvitePrompt(shown: boolean): void {
  if (carried && !shown) {
    try {
      window.localStorage.setItem(
        shownKey(carried.userId, carried.tourId),
        "held"
      )
    } catch (err) {
      console.warn("Failed to hold the invite prompt in localStorage", err)
    }
  }
  carried = null
}
