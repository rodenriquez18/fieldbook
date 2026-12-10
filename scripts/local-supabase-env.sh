#!/usr/bin/env bash
# Print SUPABASE_URL and SUPABASE_SECRET_KEY for the LOCAL stack (pnpm db:start), for
# integration tests:  eval "$(scripts/local-supabase-env.sh)" && pnpm test:integration
# These are the CLI's fixed local-development values, never hosted credentials.
set -euo pipefail
env_out=$(pnpm exec supabase status -o env 2>/dev/null)
api=$(printf '%s\n' "$env_out" | sed -n 's/^API_URL="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
secret=$(printf '%s\n' "$env_out" | sed -n 's/^SECRET_KEY="\{0,1\}\([^"]*\)"\{0,1\}$/\1/p')
case "$api" in http://127.0.0.1:*|http://localhost:*) ;; *) echo "refusing: not a local API URL" >&2; exit 1 ;; esac
echo "export SUPABASE_URL=$api"
echo "export SUPABASE_SECRET_KEY=$secret"
