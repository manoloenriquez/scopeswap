# ScopeSwap on Supabase

Optional. Without it the app uses a local SQLite file and needs no accounts. With it, each person signs in and gets a workspace of their own.

## Connect a project

Use a Supabase project of its own. The registration setting in step 3 applies to every app in a project, and so does the secret key. Try a staging project first.

1. **Create the tables.** `pnpm exec supabase link --project-ref <ref>`, then `pnpm exec supabase db push --remote`. Without `--remote` the CLI updates the local stack instead. Or paste `migrations/*.sql` into the SQL editor.
2. **Expose the schema.** In Data API settings, add `scopeswap` to **Exposed schemas**. Don't add the broad grants Supabase's guide suggests: the migration already grants exactly what is needed.
3. **Close registration.** In Authentication settings, turn off **Allow new users to sign up** and anonymous sign-ins. If you leave sign-ups on, anyone who learns the publishable key can create an account and an empty workspace. They still can't see yours.
4. **Create accounts** under Authentication → Users → **Add user**, with a password. Email invitations won't work, because the app has no page to set a password.
5. **Set three variables** in the app's environment and restart. All are read on the server only.

   ```
   SUPABASE_URL=https://<ref>.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_…
   SUPABASE_SECRET_KEY=sb_secret_…
   ```

`WORKSPACE_PASSPHRASE` and `SCOPESWAP_DB` are ignored from then on, there is no sample data, and `/demo` leads to the dashboard. Existing SQLite proposals are not copied across.

Serve the app over https behind a proxy that sets `X-Forwarded-Proto`, which is what marks the session cookie as secure. Client links carry their secret in the path, so keep `/p/…` out of any access logs you share.

## Who can do what

| Caller | Tables | Functions |
|---|---|---|
| Visitor, publishable key only | None | None |
| Signed-in owner | Read their own rows | Edit their own workspace and proposals |
| The app's server, secret key | None | `publish`, `open_link`, `record_view`, and the three client decisions |

- The table above is about the `scopeswap` schema. The secret key also controls the rest of the project, including creating and deleting Auth users, so treat it like an admin password.
- Row level security is forced on every table. No role can write to a table directly.
- Owners can't publish by calling the API themselves, because the server works out the totals. It also re-checks the stored draft first.
- Client decisions check the link, live version, status, expiry and archive state while holding the proposal's row lock.
- Versions, acceptances and activity can't be changed. A proposal that was ever accepted can't be deleted. Supabase also refuses to delete a user who has a workspace, so turn off their access by banning them.
- Signing out ends that device's session. An access token already copied elsewhere works until it expires, one hour by default.

## Work on it

| Command | Does |
|---|---|
| `pnpm db:start` / `pnpm db:stop` | Local stack on ports 57020 to 57027. Needs Docker |
| `pnpm test:supabase` | Adapter, isolation and race tests, then the built app in a browser. Needs the stack and `pnpm build` |
| `bash supabase/tests/run.sh` | SQL assertions in a throwaway cluster. Needs PostgreSQL 17, not Docker. `PG_BIN` sets its location |
| `pnpm exec supabase db reset` | Rebuilds the local database, for example after editing the migration |

To run the app against the local stack, copy the values from `pnpm exec supabase status -o env` into `.env.local`.

The migration hasn't been applied to any hosted project yet. Until it has, edit it in place. After that, add new ones with `supabase migration new`.
