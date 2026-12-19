# Gizlet Agent Guide

`gizlet/gizlet` is one public Cloudflare Worker (Hono, TypeScript) serving `gizlet.io`: the site, the JSON API under `/api/v1` and downloads under `/assets`. [README.md](README.md) is the overview; `gizlet.toml` and `manifest.json` are specified in [docs/gizlet-toml.md](docs/gizlet-toml.md), hosted uploads in [docs/hosted-publish.md](docs/hosted-publish.md).

## Layout

- `src/`: the Worker (`index.ts` routes hosts, the queue and crons; `api.ts`, `site.ts`, `dl.ts`; one module per feature).
- `public/static/app/`: page templates (`views/`) rendered by both the Worker and the browser, page scripts (`behaviors/`), strings (`i18n/`). No build step: files are served as written and minified in CI.
- `migrations/pg/`: the only schema. Add a new numbered file; never edit an applied one.
- `tests/unit/` (node:test), `tests/hurl/` (API suite), `tests/sim/` (device simulation), `tests/e2e/` (Playwright), `tests/prod/` (smoke checks after deploy).

## Invariants

- **Postgres only**: all data is in Neon Postgres through Hyperdrive (`HYPERDRIVE` for writes and consistent reads, `HYPERDRIVE_READ` for cached public reads). There is no D1.
- **No staff tools here**: listing, take-downs, the blog editor and roles live in `gizlet/gizlet-dashboard` (`dashboard.gizlet.io`). `/api/v1/dev/*` are local test hooks, 404 unless `DEV_HOST_OVERRIDE=1`.
- **Visibility tiers** are `listed`, `published`, `unpublished` and `blocked`; never serve a package from a failed or blocked release.
- Writes from browsers need the site's `Origin` and `application/json`; untrusted HTML (blog HTML posts, web games) runs only in sandboxed frames without `allow-same-origin`.
- Secrets are SOPS files in `secrets/`; never commit or log decrypted values.
- Docs state how things are now. Keep README an overview; put reference material in `docs/`.

## Checks

Before pushing: `pnpm typecheck`, `pnpm test:unit`, and `pnpm test:hurl` (or a pattern, e.g. `pnpm test:hurl 02-publish`) for API changes; `pnpm test:e2e` for site changes. Local runs need no network or credentials.
