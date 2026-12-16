# Fieldbook worker image (ADR 0003: Railway, Singapore region).
# Build from the repository root:  docker build -f apps/worker/Dockerfile .
# Official Node image via its public mirror: Docker Hub refused GitHub runners on Dec 16.
FROM public.ecr.aws/docker/library/node:22.23-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable

FROM base AS build
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .npmrc ./
COPY packages ./packages
COPY apps/worker ./apps/worker
RUN pnpm install --frozen-lockfile --filter @fieldbook/worker...
RUN pnpm --filter @fieldbook/worker... build
RUN pnpm deploy --filter @fieldbook/worker --prod --legacy /out

FROM public.ecr.aws/docker/library/node:22.23-bookworm-slim AS runtime
# ffmpeg makes the video derivatives (jobs/video.ts): the scrubbed copy and three frames.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /out ./
USER node
CMD ["node", "dist/index.js"]
