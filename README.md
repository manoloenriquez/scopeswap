# ScopeSwap

Interactive proposals for freelancers and agencies. Your client opens a private link, switches parts of the project on and off, and sees the price and delivery date follow. They can enter a budget, compare configurations, propose one back to you, or accept.

Clients negotiate scope, not just price.

## Run it

You need Node 22.13 or later and pnpm 10. No accounts, keys or other services.

```bash
pnpm install
pnpm dev
```

Open **http://127.0.0.1:4460**. The first visit creates a local database with seven sample proposals from a fictional Manila studio.

| Where | What |
|---|---|
| `/dashboard` | The studio's workspace |
| `/demo` | The sample proposal as a client sees it: 24 deliverables, in pesos |
| `/settings` | Studio profile, brand, defaults, and **Reset samples** |

Reset restores only the samples. Your own proposals and settings stay. If you publish over the sample or replace its link, `/demo` keeps working for you but not for visitors, until a reset.

## Try the main idea

1. Open `/demo` and enter a budget of 700,000. Compare the three plans.
2. Turn on **Filipino language edition**. It brings the editorial workspace with it, and says so.
3. Enter 300,000 to see how an impossible budget is explained.
4. Accept, then open the same proposal from the dashboard to see the record.

## Commands

| Command | Does |
|---|---|
| `pnpm dev` | Development server on port 4460 |
| `pnpm build` then `pnpm start` | Production build on the same port |
| `pnpm test` | Unit and persistence tests |
| `pnpm test:e2e` | Playwright. Needs `pnpm build` first, and `pnpm exec playwright install chromium` once |
| `pnpm check` | Lint, types, tests, build and Playwright in order |
| `pnpm db:start` then `pnpm test:supabase` | The same behaviour on a local Supabase stack. Needs Docker and `pnpm build` |
| `bash supabase/tests/run.sh` | Tests the Postgres migration in a throwaway cluster. Needs PostgreSQL 17 |

Playwright uses its own temporary database on port 4461, so it never touches your data.

## Settings

Every variable is optional. See `.env.example`.

- `SCOPESWAP_DB`: path of the SQLite file. Defaults to `data/scopeswap.db`.
- `WORKSPACE_PASSPHRASE`: requires sign-in. Without it, the workspace opens only on this computer. Client links work from any host either way.
- `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`: set all three to use Supabase instead of SQLite. See below.

To let someone on your network open a client link, set a passphrase, then run `pnpm build` and `pnpm exec next start -p 4460`, which listens on all interfaces.

## Use Supabase instead

By default there is one workspace in a local file. Connected to Supabase, people sign in with an email and password, and each has a private workspace. `supabase/README.md` lists the five setup steps. Your SQLite proposals stay in the file and are not copied over.

## How it fits together

```
src/domain      Pure rules: selection, pricing, schedule, optimizer. No I/O.
src/server      Services, access control, and the repository interfaces with SQLite and Supabase versions.
src/app         Pages and Server Actions.
src/components  ui, builder, configurator, workspace.
supabase        Postgres schema with row level security, local stack settings, SQL tests.
```

- The browser and server share one pricing engine. The browser uses it for instant feedback. On acceptance it sends only a version id and item ids, and the server works out the total again.
- Publishing freezes a version. Database triggers block changes to versions and acceptances.
- An acceptance must name the live version, so an old tab cannot accept outdated terms.
- The budget optimizer is an exact search over valid scopes. It uses no AI service.

`PLAN.md` holds the design and `DECISIONS.md` the reasons and assumptions.

## Limits

- One workspace per installation, or per account with Supabase. There are no team accounts.
- With Supabase, accounts are created in its dashboard. The app has no sign-up or password reset page.
- The Supabase version is tested on a local stack. It has not been run against a hosted project.
- Acceptance is an in-app confirmation, not a certified electronic signature.
- PDF export uses the browser's print dialog.
- Delivery dates assume work happens in sequence and ignore public holidays. There is no tax calculation.
- The app sends no email. You share the link yourself.
