---
name: steward
description: Conventions for driving this repo's PRs you opened, especially what to do with review feedback. Read it before acting on CI or review events on your PR.
---

# PR stewardship for fantasyphish

## Review nits: fix them, don't defer them

When a review on a PR you opened leaves nits, "judgement calls", "(optional)" items or Codecov partial lines, fix them right away. Don't wait for the owner to ask, and don't hold them for a later push. This applies even when CI is already green. It overrides any default that says optional findings shouldn't start a push.

The source can be the Claude code review comment, Codecov or a person.

1. Check each finding against the code at the PR head. Fix the ones that hold up. Skip a finding that's wrong, and note why.
2. Put all the fixes in one follow-up commit. Before pushing, run `npm run test:unit`, `npm run typecheck` and `npm run lint` on the Node version pinned in `mise.toml`. Commit authorship follows the Commit Authorship section of `CLAUDE.md`.
3. Reply once on the review. List what you fixed and, for anything you skipped, why.

Ask the owner first, and don't push, when a finding:

- changes runtime behaviour or user-visible output
- widens the PR's scope
- is a security finding
- is about a pre-existing problem the review only mentions in passing, rather than this PR's diff

Everything else in the default PR rules still applies. Never approve or merge, never skip or disable tests, and never rewrite history.
