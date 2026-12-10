#!/usr/bin/env bash
# Print environment variables for the LOCAL stack (pnpm db:start), for integration and e2e tests:
#   eval "$(scripts/local-supabase-env.sh)"
# These are the CLI's fixed local-development values, never hosted credentials.
set -euo pipefail
env_out=$(pnpm exec supabase status -o env 2>/dev/null)
val() { printf '%s\n' "$env_out" | sed -n "s/^$1=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p"; }
api=$(val API_URL)
case "$api" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "refusing: not a local API URL" >&2; exit 1 ;; esac
echo "export SUPABASE_URL=$api"
echo "export SUPABASE_SECRET_KEY=$(val SECRET_KEY)"
echo "export NEXT_PUBLIC_SUPABASE_URL=$api"
echo "export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=$(val PUBLISHABLE_KEY)"
echo "export MAILPIT_URL=$(val MAILPIT_URL)"
echo "export APP_ENV=local"
