# Database tests (pgTAP)

Run with `pnpm db:start && pnpm db:test`. Each file in `database/` runs in its own transaction and
rolls back, so tests never leave data behind. Files run in name order; prefix them with a number.

## RLS harness (`helpers/rls.psql`)

Include it at the top of a test, after `begin;`:

```sql
begin;
create extension if not exists pgtap with schema extensions;
\ir ../helpers/rls.psql
select pg_temp.reset_app_data();
select plan(n);
```

| Helper                                    | What it does                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| `pg_temp.create_user(email)`              | Creates a confirmed auth user (and, by trigger, its profile); returns the id |
| `pg_temp.create_org(kind, code [, name])` | Creates an organisation; returns the id                                      |
| `pg_temp.add_member(user, org, roles[])`  | Creates an active membership with roles; returns the membership id           |
| `pg_temp.act_as(user)`                    | Runs the rest of the transaction as that authenticated user (RLS applies)    |
| `pg_temp.act_as_anon()`                   | Runs as the anonymous role                                                   |
| `reset role;`                             | Back to `postgres` for more setup or checks                                  |

Call setup helpers as `postgres` (before `act_as` or after `reset role`). The helpers live in
`pg_temp`, so nothing test-only is ever part of a migration.

Use synthetic data only: `example.test` email addresses and codes like `MFR-001`.

Every new table needs, in the same PR: RLS enabled in its migration, and tests here for each role
that may or may not touch it, including anon and a user from another organisation.
