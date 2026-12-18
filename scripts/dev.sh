#!/usr/bin/env bash
# A throwaway local Gizlet with sample content, for trying the site in a browser:
#
#   pnpm dev            # http://localhost:8787
#
# GitHub is the test fixture server (tests/fixtures/server.mjs) and Postgres is in-memory
# PGlite, so nothing touches the network and every start is fresh. A few fixture gizlets are
# published on start, among them tests/fixtures/repos/rocket-snail, a service, and two-channels and
# dev-only for release channels, and approved for listing via the dev-only fixture route.
# Linking GitHub on /account goes to the fixture's GitHub, which lets you pick a fixture user;
# fixture-dev administers every fixture-org repository.
set -euo pipefail
cd "$(dirname "$0")/.."

STATE=$(mktemp -d "${TMPDIR:-/tmp}/gizlet-dev.XXXXXX")
source scripts/local-env.sh
start_local_services
# Fame cards' PNGs (src/card.ts): drawn by a local Chromium where Browser Run draws them in production.
node scripts/card-renderer.ts 0 >"$STATE/renderer.log" 2>&1 &
renderer_job=$!
LOCAL_JOBS+=("$renderer_job")
RENDERER=$(wait_for_address "$renderer_job" "$STATE/renderer.log" 'http://127\.0\.0\.1:[0-9]+')
pnpm exec wrangler d1 migrations apply gizlet --local --persist-to "$STATE/wrangler" >/dev/null
pnpm exec wrangler r2 object put gizlet-assets/releases/v0.2.10/manifest.json \
  --file tests/fixtures/os-release.json --local --persist-to "$STATE/wrangler" >/dev/null
pnpm exec wrangler r2 object put gizlet-assets/releases/v0.2.10/manifest.json.sig \
  --file tests/fixtures/os-release.json --local --persist-to "$STATE/wrangler" >/dev/null

requested_port=${PORT:-8787}
pick_port() {
  node --input-type=module - "$requested_port" <<'EOF'
import { createServer } from "node:net";
const port = Number(process.argv[2]);
const server = createServer();
server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE" ? `Port ${port} is busy. Set PORT=0 or choose another port.` : error.message);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  process.stdout.write(`${server.address().port}\n`);
  server.close();
});
EOF
}

# --local-upstream keeps the browser's Host and Origin; by default wrangler rewrites them to gizlet.io.
launch_worker() {
  local deadline
  pnpm exec wrangler dev --port "$PORT" --inspector-port 0 --ip 127.0.0.1 --local-upstream "localhost:$PORT" --persist-to "$STATE/wrangler" --show-interactive-dev-session=false --log-level info \
    --var DEV_HOST_OVERRIDE:1 \
    --var "SITE_ORIGIN:$SITE" \
    --var "DL_ORIGIN:$SITE/assets" \
    --var "GITHUB_WEB:$FIXTURE" \
    --var "GITHUB_RAW:$FIXTURE" \
    --var "GITHUB_API:$FIXTURE" \
    --var "GITHUB_APP_CLIENT_ID:Iv-fixture" \
    --var "GITHUB_APP_PRIVATE_KEY:$APP_KEY" \
    --var "GITHUB_CLIENT_ID:Ov-fixture" \
    --var "GITHUB_CLIENT_SECRET:fixture-oauth-secret" \
    --var "X_CLIENT_ID:fixture-x" \
    --var "X_CLIENT_SECRET:fixture-x-secret" \
    --var "DISCORD_CLIENT_ID:fixture-discord" \
    --var "DISCORD_CLIENT_SECRET:fixture-discord-secret" \
    --var "OIDC_ISSUER:$FIXTURE" \
    --var "OIDC_JWKS_URL:$FIXTURE/.well-known/jwks" \
    --var "CARD_RENDERER_URL:$RENDERER" \
    --var "BETTER_AUTH_SECRET:dev-secret-$(openssl rand -hex 16)" \
    --var "LAN_TICKET_KEY:$LAN_KEY" \
    >"$STATE/dev.log" 2>&1 &
  worker_job=$!
  LOCAL_JOBS+=("$worker_job")
  deadline=$((SECONDS + 120))
  while kill -0 "$worker_job" 2>/dev/null && (( SECONDS < deadline )); do
    if curl -fsS --max-time 2 "$API/api/v1/healthz" >/dev/null 2>&1 && kill -0 "$worker_job" 2>/dev/null; then
      return 0
    fi
    sleep 0.25
  done
  return 1
}

for attempt in 1 2 3 4 5; do
  PORT=$(pick_port)
  SITE="http://localhost:$PORT"
  API="http://127.0.0.1:$PORT"
  if launch_worker; then break; fi
  if [[ "$requested_port" == 0 && "$attempt" != 5 ]] && grep -Eq 'Address already in use|EADDRINUSE' "$STATE/dev.log"; then
    kill -TERM -- "-$worker_job" 2>/dev/null || true
    wait "$worker_job" 2>/dev/null || true
    echo "Port $PORT became busy, trying a different port." >&2
    continue
  fi
  cat "$STATE/dev.log" >&2
  echo "Wrangler did not become ready at $API." >&2
  exit 1
done

tail -n +1 -f "$STATE/dev.log" &
LOCAL_JOBS+=("$!")

publish() {
  local token
  token=$(curl -fsS "$FIXTURE/token?repo=$1&ref=refs/tags/$2" | node -e 'console.log(JSON.parse(require("node:fs").readFileSync(0)).value)')
  curl -fsS -o /dev/null -X POST -H "authorization: Bearer $token" "$API/api/v1/publish" -d '{}'
}
# A development release, as CI publishes one from main on every push: its tag in the body.
publish_dev() {
  local token
  token=$(curl -fsS "$FIXTURE/token?repo=$1&ref=refs/heads/main" | node -e 'console.log(JSON.parse(require("node:fs").readFileSync(0)).value)')
  curl -fsS -o /dev/null -X POST -H "authorization: Bearer $token" "$API/api/v1/publish" -d "{\"tag\": \"$2\"}"
}
publish fixture-org/rocket-snail v0.1.0
publish fixture-org/hello-gizlet v0.1.0
publish fixture-org/hello-gizlet v0.2.0
# Release channels: two-channels has a stable release and a newer development release, dev-only
# only a development release, so handhelds that name no channel do not list it.
publish fixture-org/two-channels v0.4.1
publish_dev fixture-org/two-channels v0.4.2-dev.17
publish_dev fixture-org/dev-only v0.1.0-dev.3
for repo in on-demand voting-demo symlink clock-service v2-app web-game; do curl -fsS -o /dev/null "$API/api/v1/gizlets/github.com/fixture-org/$repo" || true; done
# Listing takes an editor's approval; on-demand and voting-demo stay published, on the web only.
for repo in rocket-snail hello-gizlet clock-service v2-app two-channels dev-only; do
  curl -fsS -o /dev/null -X POST -H 'content-type: application/json' \
    "$API/api/v1/dev/gizlets/github.com/fixture-org/$repo/visibility" -d '{"visibility": "listed"}' || true
done
echo "==> Sample gizlets published: $SITE/github.com/fixture-org/rocket-snail"
wait "$worker_job"
