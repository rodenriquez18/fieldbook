# Environments

Fieldbook runs in three separate hosted environments plus local development
(spec: "Payments" > environments; "Testing and QA" > environments; engineering.md section 5).
**No credential is ever shared between environments.**

| Environment  | Data                             | Supabase project                                               | Web (Vercel)                                                                   | Worker (Railway)                        |
| ------------ | -------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------- |
| `local`      | Synthetic seed, reset at will    | Local stack (`pnpm db:start`, Docker)                          | `pnpm dev`                                                                     | `pnpm --filter @fieldbook/worker start` |
| `demo`       | **Synthetic only** (Program 000) | `zgaymjcxizjlhbjmwktp` ("Fieldbook"), Tokyo `ap-northeast-1`   | Project `fieldbook` (Rod's Vercel account; production deployments from `main`) | Service `worker-demo` (deferred)        |
| `staging`    | Test data for manual QA          | `fieldbook-staging`, region chosen when created (**later**)    | Separate Vercel project, created later                                         | Service `worker-staging` (deferred)     |
| `production` | Real programs only; no test data | `fieldbook-production`, region chosen when created (**later**) | Separate Vercel project, created later                                         | Service `worker-production` (deferred)  |

CI does not use any hosted project: every CI run starts its own local Supabase stack, isolated
and reset each run.

## Status

| Item                            | Value                                                                                                                                                                                                                                                          | Status            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| Supabase region                 | Demo: Tokyo (`ap-northeast-1`), accepted by Rod Dec 10, 2026 because the project is demo-only for now. Staging and production: chosen when created                                                                                                             | Decided (demo)    |
| Supabase demo project ref       | `zgaymjcxizjlhbjmwktp` (URL `https://zgaymjcxizjlhbjmwktp.supabase.co`)                                                                                                                                                                                        | Created           |
| Supabase staging project ref    | _later_                                                                                                                                                                                                                                                        | Pending           |
| Supabase production project ref | _later_                                                                                                                                                                                                                                                        | Pending           |
| Vercel account                  | Rod's Vercel account (not the one visible to Claude Code's Vercel connector)                                                                                                                                                                                   | Created           |
| Vercel projects                 | `fieldbook` → demo (Root Directory `apps/web`; demo env vars set by Rod Dec 10, 2026). Server code pinned to Tokyo (`hnd1`, `apps/web/vercel.json`), next to the Tokyo database: each database call stays in the region. Staging and production projects later | Demo created      |
| Worker host                     | Railway, in the region nearest the environment's Supabase project (ADR 0003); **account deferred** until a hosted worker is needed (M3 demo at the latest)                                                                                                     | Decided, deferred |
| GitHub repository               | `rodenriquez18/fieldbook` (private)                                                                                                                                                                                                                            | Created           |

Project refs and URLs are not secret, but keys are: they go only into the host settings below,
never into the repository, logs or chat.

## Variables

Names are listed in [`.env.example`](../.env.example).

| Variable                                | Web: `fieldbook` (demo)                    | Web: staging / production projects (later) | Worker         | Notes                                                       |
| --------------------------------------- | ------------------------------------------ | ------------------------------------------ | -------------- | ----------------------------------------------------------- |
| `APP_ENV`                               | `demo`                                     | `staging` / `production`                   | per service    | Required; the app refuses to start without a valid value    |
| `NEXT_PUBLIC_SUPABASE_URL`              | `https://zgaymjcxizjlhbjmwktp.supabase.co` | that project's URL                         | —              | Public                                                      |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`  | demo key                                   | that project's key                         | —              | Public (`sb_publishable_…`)                                 |
| `SUPABASE_SECRET_KEY`                   | demo key (from M1/M2)                      | that project's key                         | same env's key | **Secret** (`sb_secret_…`). Server routes and worker only   |
| `SUPABASE_URL`                          | —                                          | —                                          | per env        | Worker                                                      |
| `NEXT_PUBLIC_SENTRY_DSN` / `SENTRY_DSN` | Sentry project DSN                         | per env                                    | per env        | Error reporting is off while empty                          |
| `SENTRY_AUTH_TOKEN`                     | build                                      | build                                      | —              | **Secret.** Source-map upload only; skipped while empty     |
| `SENTRY_ORG` / `SENTRY_PROJECT`         | build                                      | build                                      | —              | Sentry organisation and project slugs for source-map upload |

### Worker (Railway) variables

Set in the Railway dashboard only. Everything below the first three is optional: without it, that
feature records "not configured" and the rest of Fieldbook keeps working.

| Variable                                                               | Needed for                            | Notes                                                                     |
| ---------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------- |
| `APP_ENV`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`                       | Everything                            | Required; the worker refuses to start without them. The key is **secret** |
| `SENTRY_DSN`                                                           | Error reporting                       | Off while empty                                                           |
| `APP_URL`                                                              | Sign-in links in emails and Slack     | The web app's address, e.g. the production domain                         |
| `ANTHROPIC_API_KEY`                                                    | AI photo review (M7)                  | **Secret.** Without it, photos are recorded as not AI-reviewed (QA-012)   |
| `RESEND_API_KEY`, `REMINDER_FROM`                                      | Reminder and payment emails (M8, M11) | **Secret** key; `REMINDER_FROM` is the sender address                     |
| `SLACK_BOT_TOKEN`                                                      | Slack notifications (M10)             | **Secret.** Post-only bot token                                           |
| `SLACK_CHANNEL_REVIEW`, `SLACK_CHANNEL_PAYMENTS`, `SLACK_CHANNEL_DEMO` | Slack channel names                   | Default `#fieldbook-review`, `#fieldbook-payments`, `#fieldbook-demo`     |
| `SLACK_DAILY_DIGEST`                                                   | The optional daily digest             | Off unless `on` (or `true`/`1`)                                           |
| `SLACK_DIGEST_HOUR_UTC`                                                | When the digest is sent               | Hour of day in UTC, default 7                                             |
| `GOOGLE_SERVICE_ACCOUNT_KEY`, `DRIVE_SHARED_DRIVE_ID`                  | Google Drive copies (M13)             | **Secret** JSON key (raw or base64) and the Shared Drive "Fieldbook" ID   |
| `SCHEDULE_TICK_MS`, `WORKER_POLL_INTERVAL_MS`                          | Tuning                                | Defaults: 10 minutes and 2 seconds                                        |

The demo seed workflow (M14) reads `DEMO_SUPABASE_URL`, `DEMO_SUPABASE_PUBLISHABLE_KEY` and
`DEMO_SUPABASE_SECRET_KEY` from GitHub repository secrets, not from Railway.

Until a staging project exists, the `fieldbook` project's **Preview** deployments (one per pull
request) use the same demo values as Production, so set each variable for both Production and
Preview. Previews then read and write the demo database, which holds synthetic data only. When
staging is created, Preview moves to staging and keys are never shared between projects.

## Supabase settings (each hosted project)

These match `supabase/config.jsonc` for the local stack. Hosted projects are configured in the
dashboard, so Rod sets them by hand and they are re-checked at each milestone.

1. **Authentication → Sign In / Providers:** allow new users to sign up **off** (invite-only);
   email provider on; anonymous sign-ins off.
2. **Authentication → Multi-Factor:** TOTP enabled (required for admins and payment approvers; enforced in the app from M2).
3. **Authentication → URL Configuration:**
   - demo: Site URL = the `fieldbook` production domain; redirect URLs include its Vercel preview
     pattern until a staging project exists.
   - staging (later): Site URL = the staging domain; redirect URLs include its preview pattern.
   - production: Site URL = the production domain; no preview patterns.
4. **Authentication → SMTP:** custom SMTP once the email provider is chosen (the built-in sender is rate-limited and for testing only).
5. **Database:** schema changes only through migrations in `supabase/migrations` (no dashboard edits).
6. **Storage:** buckets are created by migrations (private only).

## Sign-in emails (each hosted project)

Fieldbook signs people in with one-time email links that land on the app's `/auth/confirm` page
(M2). Each hosted Supabase project needs, in the dashboard:

1. **Authentication → URL Configuration → Redirect URLs:** the app's address followed by `/**`, for
   example `https://fieldbook-seven-rust.vercel.app/**` for the demo, plus the Vercel preview pattern
   for the same project while previews use the demo database.
2. **Authentication → Emails → Templates:**
   - _Magic link_: subject "Your Fieldbook sign-in link"; body from `supabase/templates/magic_link.html`.
   - _Invite user_: subject "You have been invited to Fieldbook"; body from `supabase/templates/invite.html`.

   Both link to `{{ .RedirectTo }}&token_hash={{ .TokenHash }}&type=…`; the app always sets the
   redirect to its own `/auth/confirm`, so the same template works on every host.

3. **Authentication → Sign In / Providers:** new sign-ups **off** (invite-only).

Supabase's built-in email sender is for testing and is heavily limited on hosted projects. A
transactional email provider, connected through **Authentication → SMTP**, is needed before real
users are invited; no code change is involved.

## Deploying migrations

Migrations are applied with the Supabase CLI (`supabase link --project-ref <ref>` then
`supabase db push`). Automating this from CI needs a `SUPABASE_ACCESS_TOKEN` GitHub secret and a
decision on approvals; it is proposed when M1 adds the first migration, not before.

## Synthetic isolation

The demo project holds synthetic data only. This is enforced in the database and server as well
(QA-053, QA-059); the separate project is an extra layer, not the only one.
