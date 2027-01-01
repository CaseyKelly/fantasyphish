// How the hidden game gets opened from anywhere on a page. EasterEgg listens
// and shows the game; whatever a player has to find (the hot dog on the
// leaderboard's podium) only has to call openHiddenGame().

const OPEN_EVENT = "fantasyphish:open-hidden-game"

export function openHiddenGame(): void {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

/** Calls `onOpen` whenever the game is asked for. Returns the unsubscribe. */
export function onHiddenGameOpen(onOpen: () => void): () => void {
  window.addEventListener(OPEN_EVENT, onOpen)
  return () => window.removeEventListener(OPEN_EVENT, onOpen)
}
