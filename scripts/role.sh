#!/usr/bin/env bash
# Give an account a staff role by its user id, or take it away: how the first admin is made, and how
# an admin is recovered. Admins give other accounts the editor and curator roles on /account (Users).
#
#   pnpm role <user-id> admin            # or editor (the blog), curator (apps' visibility)
#   pnpm role <user-id> curator revoke   # take the role away
#
# The user id is `user.id` in GET /api/v1/me for the signed-in account. Against gizlet.io the admin
# token comes from secrets/worker.enc.yaml; set GIZLET_ORIGIN and ADMIN_TOKEN for another site,
# such as `GIZLET_ORIGIN=http://localhost:8787 ADMIN_TOKEN=dev-admin` for `pnpm dev`.
set -euo pipefail
cd "$(dirname "$0")/.."

if [[ $# -lt 2 || $# -gt 3 || ! $2 =~ ^(admin|editor|curator)$ || ( $# -eq 3 && $3 != revoke ) ]]; then
  echo "usage: pnpm role <user-id> admin|editor|curator [revoke]" >&2
  exit 2
fi
method=$([[ ${3:-} == revoke ]] && echo DELETE || echo PUT)
origin=${GIZLET_ORIGIN:-https://gizlet.io}
token=${ADMIN_TOKEN:-$(scripts/sops.sh decrypt --extract '["ADMIN_TOKEN"]' secrets/worker.enc.yaml)}
user=$(node -p 'encodeURIComponent(process.argv[1])' "$1")

curl -fsS -X "$method" "$origin/api/v1/admin/users/$user/roles/$2" -H @<(printf 'authorization: Bearer %s\n' "$token")
echo
