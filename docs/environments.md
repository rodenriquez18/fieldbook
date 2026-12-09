# Environments

Fieldbook runs in three separate hosted environments plus local development
(spec: "Payments" > environments; "Testing and QA" > environments; engineering.md section 5).
**No credential is ever shared between environments.**

| Environment  | Data                             | Supabase project                                      | Web (Vercel)                                                  | Worker (Railway)                        |
| ------------ | -------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------- |
| `local`      | Synthetic seed, reset at will    | Local stack (`pnpm db:start`, Docker)                 | `pnpm dev`                                                    | `pnpm --filter @fieldbook/worker start` |
| `demo`       | **Synthetic only** (Program 000) | `fieldbook-demo`, Singapore                           | Project `fieldbook-demo` (production deployments from `main`) | Service `worker-demo`                   |
| `staging`    | Test data for manual QA          | `fieldbook-staging`, Singapore                        | Project `fieldbook`, **Preview** environment (every PR)       | Service `worker-staging`                |
| `production` | Real programs only; no test data | `fieldbook-production`, Singapore (**created later**) | Project `fieldbook`, **Production** environment               | Service `worker-production`             |

CI does not use any hosted project: every CI run starts its own local Supabase stack, isolated
and reset each run.

## Status

| Item                            | Value                                                                               | Status  |
| ------------------------------- | ----------------------------------------------------------------------------------- | ------- |
| Supabase region                 | Singapore (`ap-southeast-1`)                                                        | Decided |
| Supabase demo project ref       | _pending from Rod_                                                                  | Pending |
| Supabase staging project ref    | _pending from Rod_                                                                  | Pending |
| Supabase production project ref | _later_                                                                             | Pending |
| Vercel team                     | _pending from Rod_                                                                  | Pending |
| Vercel projects                 | `fieldbook` (Preview → staging, Production → production), `fieldbook-demo` (→ demo) | Decided |
| Worker host                     | Railway, Singapore region (ADR 0003)                                                | Decided |
| GitHub repository               | _pending from Rod_                                                                  | Pending |

Project refs and URLs are not secret, but keys are: they go only into the host settings below,
never into the repository, logs or chat.

## Variables

Names are listed in [`.env.example`](../.env.example).

| Variable                                | Web: `fieldbook` Preview | Web: `fieldbook` Production | Web: `fieldbook-demo` | Worker         | Notes                                                              |
| --------------------------------------- | ------------------------ | --------------------------- | --------------------- | -------------- | ------------------------------------------------------------------ |
| `APP_ENV`                               | `staging`                | `production`                | `demo`                | per service    | Required; the app refuses to start without a valid value           |
| `NEXT_PUBLIC_SUPABASE_URL`              | staging URL              | production URL              | demo URL              | —              | Public                                                             |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`  | staging                  | production                  | demo                  | —              | Public (`sb_publishable_…`)                                        |
| `SUPABASE_SECRET_KEY`                   | staging                  | production                  | demo                  | same env's key | **Secret** (`sb_secret_…`). Server routes and worker only          |
| `SUPABASE_URL`                          | —                        | —                           | —                     | per env        | Worker                                                             |
| `SUPABASE_DB_URL`                       | —                        | —                           | —                     | per env        | **Secret.** Direct (session) Postgres connection for the job queue |
| `NEXT_PUBLIC_SENTRY_DSN` / `SENTRY_DSN` | per env                  | per env                     | per env               | per env        | From M1                                                            |
| `SENTRY_AUTH_TOKEN`                     | build                    | build                       | build                 | —              | **Secret.** Source-map upload only                                 |

In Vercel, scope each variable to exactly one environment (Preview or Production) in the
`fieldbook` project; `fieldbook-demo` uses its Production environment only.

## Supabase settings (each hosted project)

These match `supabase/config.jsonc` for the local stack. Hosted projects are configured in the
dashboard, so Rod sets them by hand and they are re-checked at each milestone.

1. **Authentication → Sign In / Providers:** allow new users to sign up **off** (invite-only);
   email provider on; anonymous sign-ins off.
2. **Authentication → Multi-Factor:** TOTP enabled (required for admins and payment approvers; enforced in the app from M2).
3. **Authentication → URL Configuration:**
   - demo: Site URL = the `fieldbook-demo` production domain.
   - staging: Site URL = the staging/preview domain; redirect URLs include the Vercel preview
     pattern for the `fieldbook` project only.
   - production: Site URL = the production domain; no preview patterns.
4. **Authentication → SMTP:** custom SMTP once the email provider is chosen (the built-in sender is rate-limited and for testing only).
5. **Database:** schema changes only through migrations in `supabase/migrations` (no dashboard edits).
6. **Storage:** buckets are created by migrations (private only).

## Deploying migrations

Migrations are applied with the Supabase CLI (`supabase link --project-ref <ref>` then
`supabase db push`). Automating this from CI needs a `SUPABASE_ACCESS_TOKEN` GitHub secret and a
decision on approvals; it is proposed when M1 adds the first migration, not before.

## Synthetic isolation

The demo project holds synthetic data only. This is enforced in the database and server as well
(QA-053, QA-059); the separate project is an extra layer, not the only one.
