# 0003: Worker hosting: Railway, same region as Supabase

- **Status:** Accepted (Rod, Dec 9, 2026: option A)
- **Spec:** "Architecture and background jobs" (worker: a small Node.js service in a container,
  hosted outside Vercel; host to be chosen); "Dataset Studio" > deterministic builds (QA-062)

## Context

The worker is a long-running container (Node 22, later ffmpeg and image tools) that polls the
Postgres job queue (ADR 0002). Serverless time limits rule out Vercel for it. It should sit in
the same region as Supabase to keep queue polling and file transfers fast.

## Options considered

- **A. Railway** (chosen): deploys the repository's Dockerfile from GitHub, Asia-Pacific regions,
  simple per-service secrets, least operations work for one developer.
- B. Fly.io: equally capable, more configuration.
- C. Google Cloud Run with one always-on instance: fits if Datafield standardises on GCP.
- D. Render background worker: similar to A.

## Decision

- One Railway project, **one service per environment**: `worker-demo`, `worker-staging`, and
  `worker-production` (later). Region: the Railway region nearest that environment's Supabase
  project (demo: Tokyo, `ap-northeast-1`). Each service has only its own environment's
  variables (docs/environments.md); no credential is shared between environments.
- Build: `apps/worker/Dockerfile` from the repository root (Railway "Dockerfile path"). The image
  runs as the non-root `node` user and refuses to start without a valid `APP_ENV`.
- No public networking: the worker only makes outbound connections.
- Restart policy: on failure. Health and liveness are added with the job loop in M1.
- Deploys: staging and demo follow `main` once CI is green; production deploys are manual until
  Gate 3.
- **Pinned dataset generator images (QA-062)** are published to the GitHub Container Registry
  (GHCR) with immutable tags, independent of where the worker runs, so an old release can always
  be rebuilt with its exact generator.

## Update, Dec 10, 2026

- The demo Supabase project was created in Tokyo (`ap-northeast-1`) and Rod kept it there,
  because it is demo-only for now. The worker follows its Supabase project's region.
- **The Railway account is deferred** until a hosted worker is needed (the M3 demo at the
  latest). Until then the worker runs locally and in CI only.

## Consequences

- Rod creates the Railway project and services and sets their variables; Claude Code never sees
  the values.
- ffmpeg and image tools join the image in M7 with the first job that uses them.
- Cost is priced once usage is known (spec: "Feasibility and running costs").
