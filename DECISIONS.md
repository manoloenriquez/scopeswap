# Decisions and assumptions

## Platform

1. **Local database is Node's built-in `node:sqlite`.** No native module to compile, so install cannot fail on a toolchain. It needs Node 22.13 or later.
2. **TypeScript 6.0 and ESLint 9**, not 7 and 10. `typescript-eslint` supports TypeScript below 6.1, and three plugins inside `eslint-config-next` do not yet accept ESLint 10.
3. **Running Supabase stacks on this machine belong to other projects**, so they were left alone. The schema in `supabase/` is tested against a disposable Postgres instead.
4. **Hanken Grotesk, self-hosted.** Of the candidates tested, it was the only one with a real ₱ glyph and equal-width digits, which matter when prices animate. No font request leaves the machine.

## Access

5. **The local workspace opens without sign-in, but only on this computer.** The server binds to 127.0.0.1 and workspace access is refused for other hosts. Set `WORKSPACE_PASSPHRASE` to require sign-in and allow other hosts.
6. **Client links carry 192 bits of randomness**, are never indexed, and can be replaced, which kills the old link.
7. **Public pages receive a purpose-built object**, not the database row. Internal notes, the client's email, other versions, other clients' data and the activity log never reach the browser. Impact and effort do, because the client's browser computes budgets and dates.
8. **A view is recorded by the page after it loads**, not by the request, so link previews in chat apps do not mark a proposal as viewed.

## Pricing and schedule

9. **No tax engine.** Tax treatment varies; state it in payment terms.
10. **Dates assume one team working in sequence.** Total effort plus buffer, divided by weekly capacity over five weekdays. Dependencies affect what is included, not the length, because work is already serial. Public holidays are not modelled.
11. **A start date in the past moves to the next working day**, so an old proposal never promises a date that has gone.
12. **Suggested configuration** is every required item plus items the studio preselects.

## Metrics

13. **Proposed value** counts every unarchived proposal that has been published: the accepted total if accepted, otherwise the suggested configuration.
14. **Acceptance rate** is accepted ÷ (accepted + declined + expired). Open proposals are not counted as losses.
15. **Currencies are never added together.** The default currency leads; others are listed beside it.

## Lifecycle

16. **Accepted proposals cannot be deleted**, only archived, so an approval record is not lost by accident.
17. **Opening a new revision keeps the accepted version live** until the revision is published.
    Changes that were unpublished at the moment of acceptance are kept but locked. The studio can continue them in a revision.
18. **Clients can send a configuration without accepting it.** This is the negotiation step: the studio sees the exact scope and message, and can start a revision from it.
19. **Demo reset only touches sample proposals.** Proposals you create and your settings are kept.
20. **Approval is an application confirmation**, worded that way everywhere. It is not a certified electronic signature.
21. **An acceptance also states which date the client's page was quoting from.** If the schedule has moved since, they are asked to reload, so nobody agrees to dates they never saw.
22. **`/demo` is public only while the sample is untouched.** Once the owner publishes over it or replaces its link, only the owner is taken there. A reset restores it.
23. **The optimizer reports when it could not prove an answer.** Searches have a step limit. A scope too tangled to check cannot be published.

## Supabase

24. **SQLite stays the default.** Supabase is chosen by setting three variables. A partial set stops the app rather than quietly using the wrong store.
25. **Accounts are created by whoever runs the installation.** There is no sign-up or password reset page, because the app sends no email.
26. **Two credentials, split by caller.** The owner's own session does everything an owner can do. The secret key only publishes and acts for link holders, through functions, and cannot read a ScopeSwap table. It is still an administrator's key for the rest of the Supabase project.
27. **Database functions hold the lifecycle rules**, as SQLite transactions do locally. One contract suite runs against both, so they can't drift apart unnoticed.
28. **An outage is an error, not a sign-out.** If Supabase can't be reached, a signed-in person sees an error page and keeps their session.
29. **Failed sign-ins are limited per server**, ten a minute. Supabase counts sign-ins and session renewals against one limit per address, and every request comes from the server's, so guesses must not use it up. Someone guessing passwords can therefore delay other people's sign-ins, but not their open sessions.
