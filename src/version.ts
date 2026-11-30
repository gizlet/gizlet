import type { Env } from "./env";

/**
 * This deploy's name in the paths of the site's scripts and stylesheet (/static/v-<version>/...): the
 * start of the Worker's version id, so each deploy's files are cached for good under their own paths
 * and a page never pairs with another deploy's scripts. "dev" on local runs, whose files change
 * without a deploy, and are not cached.
 */
export function siteVersion(env: Env): string {
  const id = (env.CF_VERSION_METADATA?.id ?? "").replace(/-/g, "").toLowerCase();
  return env.DEV_HOST_OVERRIDE === "1" || !/^[0-9a-f]{12}/.test(id) ? "dev" : id.slice(0, 12);
}
