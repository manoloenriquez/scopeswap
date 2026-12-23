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
