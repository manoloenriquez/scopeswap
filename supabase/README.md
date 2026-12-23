# ScopeSwap on Supabase

The app still uses SQLite. **The Supabase adapter is not included.**

The `scopeswap` schema forces RLS and grants owners read access to their own workspace. Anonymous clients have no access. Owner RPCs check identity and serialize writes on the proposal. Versions, acceptance snapshots and activity are immutable. Deleting an unaccepted proposal removes its history. Any past acceptance prevents deletion. Service-only decisions check the live link, version, archive state, status and expiry under lock. Each version allows 20 configurations and one acceptance. The server remains responsible for validating documents, computing snapshots and pricing, and deriving the decision date from the frozen studio timezone.

## Local verification

Run `bash supabase/tests/run.sh` from the project root as a non-root user. It needs PostgreSQL 17 with pgcrypto. Set `PG_BIN` to the directory containing initdb and psql if it differs from `/opt/homebrew/opt/postgresql@17/bin`. Tests create and remove a disposable Unix-socket-only cluster with stub Auth roles. They do not connect to Supabase or an existing server.

## Migration order

1. Back up SQLite. In a staging Supabase project, apply `migrations/0001_scopeswap.sql` as the privileged migration role with BYPASSRLS. Confirm pgcrypto is in `extensions`.
2. Configure Supabase Auth, create the owner account and provision its workspace through a trusted migration. Add `scopeswap` to Data API **Exposed schemas**. Keep the migration’s narrow grants. Keep service credentials exclusively on the server.
3. Write an adapter behind `Repository`. Map snake_case records to camelCase, preserve JSON keys and check bigint conversions. Use the owner's JWT for workspace reads and owner RPCs. Use server credentials for public lookups, decisions and explicit activity logging. Only send the sanitized public projection to clients.
4. For `publish`, validate the exact draft revision server-side. Call `prepare_publish` as service_role, then `publish` as the owner. The second call consumes matching totals and freezes the version atomically. Use one database transaction with local role changes for strict single-transaction semantics. Separate HTTP calls can leave an unused input, which cannot publish a different revision.
5. Import a copy in a transaction. Map IDs to UUIDs, insert proposals as drafts, load versions, restore pointers and statuses, then load configurations, acceptances and activity. Preserve share tokens, timestamps, snapshots and frozen timezones. Compare counts and totals, test owner isolation and client workflows, then pause writes, repeat the verified import against the final backup and switch adapters.
