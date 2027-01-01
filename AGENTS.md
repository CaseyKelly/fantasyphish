# Agent Guidelines

## Build & Test Commands

- **Build:** `npm run build` (includes prisma generate)
- **Lint:** `npm run lint`
- **Typecheck:** `npm run typecheck`
- **All tests:** `npm test`
- **Single test:** `npm test -- tests/e2e/auth.spec.ts` or `npm test -- -g "test name"`
- **Debug test:** `npm run test:debug`
- **View CI traces:** `npm run test:trace` (downloads and opens latest GitHub Actions test results)
- **Database:** `npm run db:push` (sync schema), `npm run db:migrate` (migrations)

## Code Style

- **TypeScript:** Strict mode enabled. Use explicit types for function params and returns.
- **Imports:** Use `@/*` path alias for src/ imports (e.g., `import { auth } from "@/lib/auth"`).
- **Formatting:** 2-space indent. Double quotes for strings. Omit semicolons in TypeScript and JavaScript files.
- **Components:** React functional components with "use client" directive for client components.
- **Naming:** camelCase for functions/variables, PascalCase for components/types, SCREAMING_SNAKE for enums.
- **Error handling:** API routes return `NextResponse.json({ error: "message" }, { status: code })`. Use try/catch with console.error for logging.
- **Validation:** Use Zod schemas for API request validation.
- **Framework:** Next.js 16 App Router, NextAuth v5, Prisma ORM, Tailwind CSS v4.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
