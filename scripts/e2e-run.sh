#!/bin/sh
set -eu

cd "$(dirname "$0")/.."

if [ "${E2E_DATABASE_READY:-}" != "1" ]; then
  printf 'The E2E database is not prepared. Run sh scripts/pre-push-e2e.sh instead.\n' >&2
  exit 1
fi

api_pid=''
api_log=$(mktemp "${TMPDIR:-/tmp}/hexoflat-push-api.XXXXXX")

cleanup() {
  result=$?
  trap - EXIT INT TERM
  if [ -n "$api_pid" ]; then
    kill "$api_pid" 2>/dev/null || true
    wait "$api_pid" 2>/dev/null || true
  fi
  if [ "$result" -ne 0 ]; then
    printf '\nPre-push checks failed.\n'
    if [ -s "$api_log" ]; then
      printf '\nAPI log: %s\n' "$api_log"
      tail -n 60 "$api_log"
    fi
  fi
  exit "$result"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

if [ "${HEXOFLAT_PRE_PUSH_LIST:-}" = "1" ]; then
  node scripts/pre-push-list.mjs unit
  if [ "${E2E_SKIP:-}" = "1" ]; then
    printf 'pre-push: WARNING — E2E_SKIP=1, e2e skipped.\n'
    exit 0
  fi
  list_grep=$(node scripts/pre-push-list.mjs e2e-grep)
  printf 'Pre-push list: Playwright --grep %s\n' "$list_grep"
  set -- "$@" --grep "$list_grep"
fi

printf '\nStarting a fresh API on port %s...\n' "$E2E_API_PORT"
(
  cd apps/api
  exec node --import tsx src/main.ts
) >"$api_log" 2>&1 &
api_pid=$!

api_is_ready() {
  lsof -nP -a -p "$api_pid" -iTCP:"$E2E_API_PORT" -sTCP:LISTEN >/dev/null 2>&1 &&
    curl --silent --fail --max-time 2 "$E2E_API_URL/health" >/dev/null
}

attempts=0
until api_is_ready; do
  if ! kill -0 "$api_pid" 2>/dev/null; then
    printf 'API exited before becoming healthy.\n' >&2
    exit 1
  fi
  attempts=$((attempts + 1))
  if [ "$attempts" -ge 30 ]; then
    printf 'API did not become healthy in time.\n' >&2
    exit 1
  fi
  sleep 1
done

printf '\nRunning local E2E with a fresh frontend on port %s...\n' "$E2E_WEB_PORT"
(
  cd apps/playwright
  E2E_PRE_PUSH=1 exec ./node_modules/.bin/playwright test "$@"
)
if [ "${HEXOFLAT_PRE_PUSH_LIST:-}" = "1" ]; then
  node scripts/pre-push-list.mjs e2e-passed
fi
printf '\nLocal checks passed. Git can continue the push.\n'
