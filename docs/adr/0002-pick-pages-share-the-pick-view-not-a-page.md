# Pages that draw picks share the pick view, not a page

The results list (`/results`) and one show's results (`/results_detail/[showId]`) stay two pages with two client components. Every page that draws a player's picks for a show shares three things instead: the pick view the server builds (`pickView()` in `src/lib/pick-view.ts`), `<PickOutcomeMark>` for how an outcome looks, and `useLiveRefresh` for when to refresh.

The two ResultsClients changed together in 12 commits by late 2026, which reads like a case for merging them. The commits say otherwise. The domain changes among them (one opener per set, refreshing when a player returns, the show's status from the server) happened because each page worked out grouping, outcomes and refresh timing itself, and the three shared pieces above now own that. What still changes both pages at once is app-wide styling (fonts, spinners, contrast, accessibility), which touches every page and which a merge wouldn't keep in one place.

## Considered Options

- **One ResultsClient with a list mode and a detail mode.** Two unrelated layouts (every show with stats, versus one show with its setlist and notes) behind a mode flag: a component whose interface is nearly as big as its implementation.
- **One component that draws a whole pick view, with a variant for each page** (results list, results detail, the picker's locked panel, the leaderboard). The same shape with four variants.

## Consequences

- Git history will keep showing these pages changing together. Before reading that as a reason to merge them, check what the commits changed.
- Pick logic that two pages need goes into the pick view, the outcome mark or the refresh hook, not into a shared page or layout.
