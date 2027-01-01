#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

# E2E runs on its own ports so it never touches the dev stack (dev API :3000/:3001,
# dev web :5173). It shares the local compose Postgres server, not the dev database,
# and never stops the server.
export E2E_API_PORT="${E2E_API_PORT:-3101}"
export E2E_WEB_PORT="${E2E_WEB_PORT:-5273}"

export NODE_ENV=development
export HEXOFLAT_E2E_FIXTURES=1
export PORT="$E2E_API_PORT"
export CORS_ORIGIN="http://localhost:$E2E_WEB_PORT"
export E2E_API_URL="http://127.0.0.1:$E2E_API_PORT"
export E2E_WEB_URL="http://localhost:$E2E_WEB_PORT"
export E2E_BROWSER_API_URL="http://localhost:$E2E_API_PORT"

for port in "$E2E_API_PORT" "$E2E_WEB_PORT"; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    printf 'E2E port %s is busy. Free it or set E2E_API_PORT / E2E_WEB_PORT.\n' "$port" >&2
    exit 1
  fi
done

if [ "${HEXOFLAT_PRE_PUSH_LIST:-}" != "1" ]; then
  pnpm typecheck
  pnpm exec turbo run build --filter=@hexoflat/engine
fi

printf '\nEnsuring PostgreSQL is up...\n'
docker compose -f docker-compose.dev.yml up -d --wait --wait-timeout 60 postgres

cd apps/api
exec node --import tsx src/cli/with-e2e-database.ts sh ../../scripts/e2e-run.sh "$@"
