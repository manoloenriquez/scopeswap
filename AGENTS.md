# scopeswap: agent guide

## Purpose
Interactive proposals. A studio publishes a scope, and its client configures it against a budget, compares, then accepts or declines through a private link. Status (2026-12-23): local MVP complete. Runs on SQLite by default, or on Supabase when configured.

## Rules to keep
- Money is integer minor units, percentages are basis points. Round only in `src/domain/pricing.ts` and `money.ts`.
- Never accept a total from the browser. Actions take a version id and item ids; services recompute.
- Every private page, route and action starts with `openWorkspace()`. Token holders go through `openClientDesk()`.
- The Supabase secret key is used only in `src/server/supabase`, only through its own functions, and has no access to the app's tables. Owner reads and writes use the owner's session.
- Public pages get `toPublicProposal()`, never a database row. Internal notes and the client's email stay private.
- Versions, acceptances and activity are immutable, by database trigger. Change behaviour by publishing a new version.
- `src/domain` stays pure: no I/O, no React, and "today" is always passed in.
- Do not call acceptance a signature.

## Stack
Next.js 16 App Router, React 19, TypeScript 6.0 (pinned below 6.1 for typescript-eslint), ESLint 9, Tailwind 4, Zod 4, Motion, Radix, dnd-kit, `node:sqlite`, Supabase (optional), Vitest, Playwright. pnpm only. Read `node_modules/next/dist/docs` before using a Next API from memory.

## Where things are
- `src/domain`: `schema.ts` is the document shape. `selection`, `pricing`, `timeline`, `optimizer`, `quote`.
- `src/server`: `repository.ts` (interfaces), `sqlite/`, `supabase/`, `services.ts`, `views.ts` (public projection), `access.ts`, `demo/`.
- `src/app/actions`: `workspace.ts` (private), `client.ts` (public).
- `src/components`: `ui`, `builder`, `configurator`, `workspace`.
- `src/proxy.ts`: renews Supabase sessions. It does nothing with SQLite and decides nothing about access.
- `supabase`: migration, local stack settings and SQL tests.
- `tests/contract/store.ts`: behaviour every store must have. It runs against both.

## Commands
- Run: `pnpm dev` (port 4460)
- Validate everything: `pnpm check`
- After editing the migration or `src/server/supabase`: `bash supabase/tests/run.sh`, `pnpm db:start`, `pnpm exec supabase db reset`, `pnpm build`, `pnpm test:supabase`. Then `pnpm db:stop`
- One Playwright file: `pnpm test:e2e tests/e2e/client.spec.ts` (serves the last `pnpm build`)

## Environment
Optional `SCOPESWAP_DB` and `WORKSPACE_PASSPHRASE`, or the three `SUPABASE_` variables. See `.env.example`.

## Cautions
- `data/` holds the user's real local proposals. Point `SCOPESWAP_DB` elsewhere for experiments.
- The configurator lays itself out with container queries, because the builder shows it in a phone-width panel. Do not use viewport breakpoints in it.
- A schema change needs both `src/server/sqlite/schema.ts` and the Supabase migration.
- Lifecycle changes in the SQLite repository need the same change in the Postgres functions. Add the case to `tests/contract/store.ts` first.
- Apply nothing to a hosted Supabase project without being asked. The tests refuse any address but 127.0.0.1.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
