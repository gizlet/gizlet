set -m
LOCAL_JOBS=()

cleanup_local() {
  local attempt job running
  for job in "${LOCAL_JOBS[@]}"; do
    kill -TERM -- "-$job" 2>/dev/null || true
  done
  for attempt in $(seq 1 40); do
    running=false
    for job in "${LOCAL_JOBS[@]}"; do
      if kill -0 -- "-$job" 2>/dev/null; then running=true; fi
    done
    if ! "$running"; then break; fi
    sleep 0.1
  done
  for job in "${LOCAL_JOBS[@]}"; do
    kill -KILL -- "-$job" 2>/dev/null || true
    wait "$job" 2>/dev/null || true
  done
  rm -rf "$STATE"
}

trap cleanup_local EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

wait_for_address() {
  local job=$1 log=$2 pattern=$3 timeout=${4:-60} address
  local deadline=$((SECONDS + timeout))
  while kill -0 "$job" 2>/dev/null; do
    if [[ -f "$log" ]] && address=$(grep -Eom 1 "$pattern" "$log") && kill -0 "$job" 2>/dev/null; then
      printf '%s\n' "$address"
      return
    fi
    if (( SECONDS >= deadline )); then
      cat "$log" >&2
      echo "$(basename "$log" .log) did not report an address within ${timeout}s." >&2
      return 1
    fi
    sleep 0.25
  done
  if [[ -f "$log" ]]; then cat "$log" >&2; fi
  echo "$(basename "$log" .log) exited before reporting its address." >&2
  return 1
}

start_local_services() {
  local fixture_job pg_job pg_url
  node tests/fixtures/server.mjs "${FIXTURE_PORT:-0}" >"$STATE/fixture.log" 2>&1 &
  fixture_job=$!
  LOCAL_JOBS+=("$fixture_job")
  node scripts/pg.ts serve "${PG_PORT:-0}" >"$STATE/pg.log" 2>&1 &
  pg_job=$!
  LOCAL_JOBS+=("$pg_job")
  FIXTURE=$(wait_for_address "$fixture_job" "$STATE/fixture.log" 'http://127\.0\.0\.1:[0-9]+')
  pg_url=$(wait_for_address "$pg_job" "$STATE/pg.log" '^postgresql://[^[:space:]]+')
  DATABASE_URL="$pg_url" node scripts/pg.ts migrate
  export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE="$pg_url"
  export CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE_READ="$pg_url"
  APP_KEY=$(curl -fsS "$FIXTURE/_fixture/app-key" | awk '{printf "%s\\n", $0}')
  # The Wi-Fi Access ticket key (src/lan.ts), new each run, with literal \n for its newlines.
  LAN_KEY=$(node -e 'const { generateKeyPairSync } = require("node:crypto"); process.stdout.write(generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).replace(/\n/g, "\\n"))')
}

worker_address() {
  local ready
  ready=$(wait_for_address "$1" "$STATE/dev.log" 'Ready on http://127\.0\.0\.1:[0-9]+' 120) || return
  printf '%s\n' "${ready#Ready on }"
}
