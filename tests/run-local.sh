#!/usr/bin/env bash
# Run the Hurl suite in tests/hurl and the device simulation in tests/sim against
# `wrangler dev`, with a fake GitHub (tests/fixtures/server.mjs) and an in-memory
# Postgres (PGlite) for accounts.
#
#   pnpm test:hurl            # all files
#   pnpm test:hurl 05-auth    # Hurl files matching a pattern
#   pnpm test:hurl sim        # the device simulation only
set -euo pipefail
cd "$(dirname "$0")/.."

STATE=$(mktemp -d "${TMPDIR:-/tmp}/gizlet-test.XXXXXX")
# The site origin the Worker believes it serves. Not the dev server itself: wrangler dev drops
# Access-Control-Allow-Origin headers that name its own origin. Cookies for it never reach
# 127.0.0.1, so the tests authenticate with bearer tokens only.
SITE="http://gizlet.test"
ADMIN_TOKEN="test-admin-$(date +%s)"
source scripts/local-env.sh
start_local_services

pnpm exec wrangler d1 migrations apply gizlet --local --persist-to "$STATE/wrangler" >"$STATE/migrate.log" 2>&1 \
  || { cat "$STATE/migrate.log"; exit 1; }

pnpm exec wrangler r2 object put gizlet-assets/releases/v0.2.10/manifest.json \
  --file tests/fixtures/os-release.json --local --persist-to "$STATE/wrangler"
pnpm exec wrangler r2 object put gizlet-assets/releases/v0.2.10/manifest.json.sig \
  --file tests/fixtures/os-release.json --local --persist-to "$STATE/wrangler"
pnpm exec wrangler r2 object put gizlet-assets/releases/v0.3.0/manifest.json.sig \
  --file tests/fixtures/os-release.json --local --persist-to "$STATE/wrangler"
# Development releases (tests/hurl/20-channels.hurl): a complete one, and a newer one whose manifest is not uploaded yet.
for key in releases/v0.2.11-dev.5/manifest.json releases/v0.2.11-dev.5/manifest.json.sig releases/v0.2.11-dev.6/manifest.json.sig; do
  pnpm exec wrangler r2 object put "gizlet-assets/$key" \
    --file tests/fixtures/os-release.json --local --persist-to "$STATE/wrangler"
done
for key in macos/latest.json macos/releases/v0.1.1/{manifest.json,Gizlet-0.1.1-arm64.dmg,Gizlet-0.1.1-x86_64.dmg} macos/releases/v0.2.0/Gizlet-0.2.0.dmg; do
  pnpm exec wrangler r2 object put "gizlet-assets/$key" \
    --file tests/fixtures/macos-latest.json --local --persist-to "$STATE/wrangler"
done
pnpm exec wrangler r2 object put gizlet-assets/windows/update.json \
  --file tests/fixtures/windows-update.json --content-type application/json --local --persist-to "$STATE/wrangler"
pnpm exec wrangler r2 object put gizlet-assets/windows/releases/v0.1.0/GizletSetup-0.1.0-x64.exe \
  --file tests/fixtures/windows-installer.exe --local --persist-to "$STATE/wrangler"

pnpm exec wrangler dev --port "${DEV_PORT:-0}" --inspector-port 0 --ip 127.0.0.1 --persist-to "$STATE/wrangler" --show-interactive-dev-session=false --log-level info \
  --var DEV_HOST_OVERRIDE:1 \
  --var "SITE_ORIGIN:$SITE" \
  --var "SITE_DOMAINS:mirror.test" \
  --var 'FEATURED_JSON:[{"id":"hero","title":"Hero","layout":"hero","repos":["fixture-org/on-demand","fixture-org/hello-gizlet"]},{"id":"picks","title":"Picks","titles":{"zh-CN":"编辑精选"},"repos":["fixture-org/on-demand","fixture-org/missing","fixture-org/hello-gizlet"]}]' \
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
  --var "GITHUB_OAUTH_MIRRORS:mirror.test" \
  --var "REFRESH_AFTER_SECONDS:3" \
  --var "CLOUD_QUOTA_BYTES:32768" \
  --var "HOSTED_PART_SIZE:5242880" \
  --var "EXPLORE_PAGE_SIZE:2" \
  --var "OIDC_ISSUER:$FIXTURE" \
  --var "OIDC_JWKS_URL:$FIXTURE/.well-known/jwks" \
  --var "ADMIN_TOKEN:$ADMIN_TOKEN" \
  --var "BETTER_AUTH_SECRET:test-secret-$(openssl rand -hex 16)" \
  --var "LAN_TICKET_KEY:$LAN_KEY" \
  >"$STATE/dev.log" 2>&1 &
worker_job=$!
LOCAL_JOBS+=("$worker_job")
API=$(worker_address "$worker_job")

pattern=${1:-}
status=0
shopt -s nullglob
files=(tests/hurl/*${pattern}*.hurl)
if [[ ${#files[@]} -gt 0 ]]; then
  hurl --test --jobs 1 --file-root tests \
    --variable "base=$API" \
    --variable "site=$SITE" \
    --variable "fixture=$FIXTURE" \
    --variable "admin_token=$ADMIN_TOKEN" \
    --variable "run=$(date +%s)" \
    "${files[@]}" || status=$?
fi
# The device simulation runs with the full suite, or alone with `pnpm test:hurl sim`.
if [[ $status -eq 0 && ( -z $pattern || $pattern == sim ) ]]; then
  echo "--- device simulation (tests/sim/device.mjs) ---"
  BASE="$API" FIXTURE="$FIXTURE" SITE="$SITE" node tests/sim/device.mjs || status=$?
fi
# The hosted gizlet simulation runs with the full suite, or alone with `pnpm test:hurl hosted`.
if [[ $status -eq 0 && ( -z $pattern || $pattern == hosted ) ]]; then
  echo "--- hosted gizlet simulation (tests/sim/hosted.mjs) ---"
  BASE="$API" FIXTURE="$FIXTURE" SITE="$SITE" ADMIN_TOKEN="$ADMIN_TOKEN" node tests/sim/hosted.mjs || status=$?
fi
if [[ $status -ne 0 ]]; then
  echo "--- wrangler dev log (tail) ---"
  tail -80 "$STATE/dev.log"
fi
exit $status
