const SHOWN_KEY_PREFIX = "fp:invite-prompt:v1"

/**
 * Whether a player's save should show the picker's invite line: only their
 * first save on a tour, as far as this browser knows. Asking uses it up for
 * the tour, whatever the answer. When the browser can't remember that, the
 * answer is no, so the line never nags.
 */
export function claimInvitePrompt(
  userId: string,
  tourId: string,
  editing: boolean
): boolean {
  try {
    const key = `${SHOWN_KEY_PREFIX}:${userId}:${tourId}`
    if (window.localStorage.getItem(key)) return false
    window.localStorage.setItem(key, "1")
    // Saved picks from before this browser kept track: not a first save
    return !editing
  } catch (err) {
    console.warn("Failed to remember the invite prompt in localStorage", err)
    return false
  }
}

// Saving on /pick/[showId] moves the player to /picks, which is a new picker.
// This carries the line across. It's in memory only, so a reload drops it.
let carriedTourId: string | null = null

/** Keeps the line for the picker a save is about to redirect to. */
export function carryInvitePrompt(tourId: string): void {
  carriedTourId = tourId
}

/** Whether a save just redirected here with the line showing. */
export function isInvitePromptCarried(tourId: string | undefined): boolean {
  return carriedTourId !== null && carriedTourId === tourId
}

/** Once the new picker has the line, or the player dismissed it. */
export function dropCarriedInvitePrompt(): void {
  carriedTourId = null
}
