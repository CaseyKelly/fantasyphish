/**
 * The 2026 New Year's run: four nights at Madison Square Garden, the last of
 * them Phish's 100th show there. The leaderboard hangs a banner for the run,
 * counts down to midnight on New Year's Eve, and keeps the hot dog podium after
 * the tour is closed. No server imports. For another year's run, change the
 * dates here.
 */
const FIRST_NIGHT = new Date("2026-12-30T00:00:00Z")
const LAST_NIGHT = new Date("2027-01-02T00:00:00Z")
const NEW_YEARS_EVE = new Date("2026-12-31T00:00:00Z")

/** Midnight in New York, when the year changes at the show */
const NEW_YEAR = new Date("2027-01-01T05:00:00Z")

/**
 * Whether a tour is the New Year's run, going by its dates rather than its
 * name, which phish.net can word any way it likes.
 */
export function isNyeRun(tour: { startDate: Date }): boolean {
  return tour.startDate >= FIRST_NIGHT && tour.startDate <= LAST_NIGHT
}

/** When the year changes during a show, or null for any other night. */
export function newYearDuring(show: { showDate: Date }): Date | null {
  return show.showDate.getTime() === NEW_YEARS_EVE.getTime() ? NEW_YEAR : null
}
