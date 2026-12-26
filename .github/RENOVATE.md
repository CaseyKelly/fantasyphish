# Renovate Configuration

FantasyPhish uses Renovate for automated dependency updates.

## Schedule

Updates run **anytime** — there's no weekly window and no cap on concurrent PRs or branches (`prConcurrentLimit`/`branchConcurrentLimit` are both `0`). Renovate opens a PR as soon as an update clears the stability period below.

## Automerge Policy

Every update that isn't a major version bump merges automatically once **all** of its checks pass. That covers minor, patch and digest updates, lockfile maintenance and security fixes, for every package and GitHub Action.

Major updates always need a manual merge and get the `major-update` label. That includes major security fixes, which are labelled `security` instead.

Two things to know:

- **Renovate does the merging, not GitHub** (`platformAutomerge: false`). GitHub's own auto-merge only waits for the checks branch protection requires, which is just `test`, so it could merge an update whose lint, unit tests or Vercel build failed. Renovate waits for every check, then merges on its next run.
- **`0.x` packages count as non-major** when their minor version changes, even though semver allows breaking changes there.

To hold a package back for manual review, add `"automerge": false` to its `packageRules` entry.

## Monitoring

**Dependency Dashboard**: Check the pinned GitHub issue titled "Dependency Updates Dashboard" for all pending updates, grouped by category.

## Package Groups

Updates are grouped intelligently:

- **Next.js ecosystem** - Next.js and `@next/*` packages (prevents version mismatches)
- **React** - React + React DOM + types (coordinated updates)
- **Prisma** - Client + CLI (database layer)
- **TypeScript and types** - TypeScript + all type definitions
- **Linting and formatting** - oxlint + Prettier + git hooks
- **Build and CSS** - Tailwind CSS and PostCSS
- **Utilities** - Helper libraries (date-fns, zod, etc.)
- **Vercel** - Vercel-specific packages

## Special Features

### Stability Period

All updates wait **1 day** (`minimumReleaseAge`) after a new version is published before creating a PR. This avoids bleeding-edge bugs, even though PRs otherwise open anytime.

### Security Alerts

Security vulnerability patches run **immediately**, bypassing the stability period. They automerge once all checks pass, unless the fix is a major version bump.

### Lockfile Maintenance

On the **first Monday of each month**, Renovate updates `package-lock.json` to pull in the latest transitive dependencies.

## Testing Critical Updates

Minor and patch updates to these packages merge on their own, so these steps are for major updates and for checking a problem afterwards.

### Prisma Updates

1. Review PR description for schema changes
2. Check migration notes in PR body
3. Test locally:
   ```bash
   npm install
   npm run db:push
   npm test
   ```
4. Run E2E tests: `npm test -- tests/e2e/`
5. Merge only if tests pass

After any Prisma update, minor ones included, check whether the `effect` and `mysql2` pins in `package.json` `overrides` can go. They're there because Prisma 7.10.1 asks for versions with security advisories. Remove each one once `npm view @prisma/config@<version> dependencies.effect` shows 3.22.1 or later, and `npm view prisma@<version> dependencies.mysql2` shows 3.25.0 or later.

`renovate.json` holds `prisma`, `@prisma/client` and `@prisma/adapter-pg` below 8, and `effect` below 4 (`allowedVersions`). Prisma 8 replaces the client, the `prisma generate` step and the migration history, so it needs a migration of its own rather than a version bump, and Prisma 7's config loader fails on `effect` 4. Remove both rules as part of that migration.

### NextAuth Updates

1. Review beta changelog for breaking changes
2. Test authentication flows:
   - User registration
   - Login/logout
   - Email verification
   - Password reset
3. Check session handling still works
4. Merge only if all auth flows work

### Next.js Updates

1. Review Next.js changelog
2. Test locally: `npm run dev`
3. Check critical pages load correctly
4. Run E2E tests
5. Verify Vercel deployment works

## Troubleshooting

### Too Many PRs

PRs and branches are currently unlimited (`prConcurrentLimit`/`branchConcurrentLimit` set to `0`). If you're getting overwhelmed, cap them:

Edit `renovate.json`:

```json
"prConcurrentLimit": 20,
"branchConcurrentLimit": 5
```

### Updates Too Frequent

There's no schedule restriction on package rules by default. To batch updates again, add a `schedule` back to a `packageRules` entry (or to the top level for everything):

Edit `renovate.json`:

```json
"schedule": ["before 10am on monday"]
```

### Automerge Not Working

Check the following:

1. Every check on the PR is passing, not just the required `test` check
2. The update isn't a major version bump
3. Check GitHub App has correct permissions
4. Review Renovate logs in dependency dashboard

### Renovate Not Creating PRs

Possible causes:

1. GitHub App not installed or lacking permissions
2. Review logs in dependency dashboard issue
3. Validate `renovate.json` syntax with `jsonlint`
4. Check schedule hasn't been missed

## Workflow

**As PRs arrive (anytime):**

1. Check dependency dashboard for new PRs
2. Let automerge handle everything that isn't a major bump
3. Review major updates, and any PR with a failing check
4. Test locally if needed: `npm install` → `npm test`
5. Merge manually reviewed PRs after all checks pass

**First Monday of month:**

- Lockfile maintenance PR appears
- Automerges after all checks pass
- Updates transitive dependencies

## Configuration

The main configuration is in `renovate.json` at the project root. See comments in the file for details on each rule.

## Rollback

If Renovate causes issues:

1. Disable the Renovate GitHub App (Settings → Integrations)
2. Re-enable Dependabot (Settings → Code security)
3. Keep `renovate.json` for future reference

## Benefits

- **Intelligent grouping** - Related packages updated together
- **Conditional automerge** - Non-major updates auto, majors manual
- **Unlimited PRs anytime** - No weekly window, no concurrency caps
- **Custom warnings** - Reminds you to test migrations, auth, email
- **Stability period** - Avoids bleeding-edge bugs
- **Security patches** - Immediate fixes for vulnerabilities
- **Central dashboard** - One place to see all updates

## Questions

For questions or issues with Renovate, check the dependency dashboard issue for logs and details.
