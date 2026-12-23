# ScopeSwap: implementation plan

ScopeSwap lets a freelancer publish a proposal made of modular deliverables. The client opens a private link, configures scope against a budget, sees every tradeoff, and accepts one exact configuration.

## Architecture

```
src/domain/      Pure TypeScript. No I/O, no React, no clock. Schema, graph, selection, pricing, timeline, optimizer, publish checks.
src/server/      Repository interface, SQLite adapter, services, access control, seed.
src/app/         Routes. Pages read through services; writes are Server Actions that validate with Zod.
src/components/  UI kit, workspace, builder, configurator.
supabase/        Postgres schema, RLS policies, transactional functions, RLS tests.
tests/           Vitest (domain, persistence, access) and Playwright (workflows).
```

The same domain code runs in the browser (instant feedback) and on the server (authority). The browser never submits a total: it submits a version id and a list of deliverable ids.

## Data model

A proposal is a JSON document that is edited and frozen as a whole, so its content lives in one validated JSON column rather than a dozen child tables.

| Table | Purpose |
|---|---|
| `workspace` | Profile, defaults, brand |
| `proposals` | Status, share token, draft content, optimistic `revision`, pointer to current version |
| `proposal_versions` | Immutable published content plus the studio identity at publish time |
| `configurations` | Snapshots a client sends to the studio before committing |
| `acceptances` | Immutable accepted snapshot: selection, line items, totals, schedule, name, timestamp |
| `activity` | Append-only log |

Triggers reject updates and direct deletes on versions and acceptances.

## Engine rules

- **Money**: integer minor units. Percentages in basis points, rounded half up, computed with BigInt.
- **Discounts**: applied in listed order to the running total, each capped at what is left. Total is never negative and is monotonic in the subtotal.
- **Selection**: always valid. Selecting adds the dependency closure and swaps out conflicting choices; deselecting removes dependents. Every knock-on change carries a reason.
- **Choice groups**: at most one, or exactly one.
- **Timeline**: one serial capacity pool, Monday to Friday, contingency buffer, no holidays.
- **Payments**: milestone shares total 100%; rounding is cumulative, so no payment is negative and the sum is exact.
- **Optimizer**: exact branch and bound with a node cap. Essential is the cheapest valid scope; Recommended takes high and medium impact work and holds back 10% of the budget; Maximum takes all scope up to the budget.

## Lifecycle

`draft → published → viewed → accepted | declined`, with `expired` derived from the version's expiry date in the timezone frozen with that version. Archive is a separate flag. Publishing creates version n+1 and makes earlier versions stale. Accepted proposals are locked until a new revision is opened; the earlier acceptance is kept.

Acceptance is one atomic operation that rechecks current version, status, expiry and archive state, then writes the snapshot, the status and the log entry.

## Milestones

1. Scaffold, tokens, contracts, plan review
2. Domain engine with unit tests
3. SQLite adapter, services, access control, seed, with tests
4. Workspace: dashboard, proposal overview, settings
5. Builder: autosave, reorder, live preview, publish checks
6. Client configurator: selection, budget, compare, accept, decline, print
7. Supabase schema, RLS and tests
8. Playwright workflows, visual pass at desktop and mobile, independent review, docs

## Acceptance

`pnpm check` runs lint, typecheck, unit tests, production build and end-to-end tests, all without credentials.

## Supabase adapter

A second, optional store. With no environment file the app stays exactly as it is: SQLite, sample data, no sign-in on this computer.

**Switch.** `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY`, all server-only. All three select Supabase. Some but not all is an error naming the missing one. None means SQLite. Swapped keys are also refused.

**Interface.** `Repository` splits into `WorkspaceRepository` (owner) and `ClientRepository` (link holder), and each service takes the narrower one. SQLite implements both. Supabase has one class for each, because they hold different credentials:

| Class | Credentials | Reads | Writes |
|---|---|---|---|
| `SupabaseWorkspaceRepository` | The signed-in owner's JWT | Tables under RLS | Owner RPCs that check `auth.uid()` |
| `SupabaseClientRepository` | Secret key, which has no table access | One token-bound RPC, `open_link`. Tokens travel in the body, so they stay out of request logs | Decision RPCs that check the token under a row lock |

`publish` is the one owner operation that uses the secret key: `publish(owner, id, revision, studio, totals)` is executable by `service_role` only, takes the owner id from verified claims, and checks ownership and revision under the row lock. An owner calling the API directly therefore can't publish invented totals. This replaces the two-step `prepare_publish` + `publish` and its table.

**Schema.** `0001_scopeswap.sql` was never applied anywhere, so it is corrected in place (and renamed by the CLI's convention) to match SQLite exactly: activity wording, `duplicated` events, computed `draft_dirty`, archived drafts stay editable, `revision_open` only on accepted proposals, acceptance bumps `revision`, archive/link/view leave `updated_at` alone, activity ids are a sequence. RLS stays forced, `anon` has no access, functions are revoked from PUBLIC.

**Accounts.** Supabase Auth, email and password, no sign-up page: the operator creates users in the dashboard. `@supabase/ssr` keeps the session in httpOnly cookies under an app-specific name. `openWorkspace()` stays the only gate and verifies with `getClaims()`. Anonymous users are refused in the app and in SQL. `src/proxy.ts` only refreshes tokens, only on workspace routes, and does nothing in SQLite mode. A new user gets an empty workspace with neutral settings on first visit. Each user has one isolated workspace. No team accounts.

**Not in Supabase mode.** Sample data, `/demo`, `WORKSPACE_PASSPHRASE`, and importing an existing SQLite file.

**Details.** Ids that aren't UUIDs are "not found", not a database error. Timestamps are normalised to ISO with milliseconds. Lists page past PostgREST's 1000-row cap. NUL and lone surrogates, which `jsonb` rejects, are cleaned before writing. The dashboard fetches versions in batches (`getVersions`) instead of one per proposal. Timestamps are read after the row lock, and sequences give history its order.

**Unchecked writes.** An owner can call the draft and settings functions without the app, so `publish` validates the stored document and logo again. The revision check under the lock makes that the document that is frozen.

**Tests.** The behaviour tests become a contract suite that runs against SQLite in `pnpm test` and against a real local Supabase stack in `pnpm test:supabase`, which adds tenant isolation, direct-API abuse and concurrency, then drives the built app in a browser. The SQL assertions stay. Nothing is applied to a hosted project.
