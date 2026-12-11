/**
 * Gizlets whose older releases need root: before Gizlet OS ran apps and services as their own
 * unprivileged users, these did privileged work themselves (mounting their own root filesystem,
 * installing packages, configuring the network). Each key is a gizlet's key, `github.com/<owner>/<repo>`
 * or `gizlet.io/<owner>/<slug>` in lower case; each value the lowest version that runs without
 * root, compared by SemVer (`1.2.0-dev.3` is cleared by `1.2.0-dev.7` and `1.2.0`). Name a stable
 * release once there is one: a device on the stable channel updates only to stable releases.
 *
 * `POST /api/v1/updates` gives an installed release below it `min_unprivileged`, and the Launcher
 * marks it "Needs update". A gizlet is added once a release that runs without root is published.
 */
import { compareVersions } from "./schema.ts";

export const MIN_UNPRIVILEGED: Readonly<Record<string, string>> = {
  // Mounted runtime.sqfs as root, then dropped to nobody; now declare `rootfs`.
  "github.com/gizlet/browser": "0.1.5",
  "github.com/gizlet/ppsspp": "1.20.4.5",
  "github.com/gizlet/retroarch": "1.22.2.7",
  "github.com/gizlet/supertux": "0.7.0.4",
  // Installed emulators with `gizlet install FILE`; now asks through `gizlet store install`.
  "github.com/gizlet/emulation-center": "0.2.9",
  // Set up its TUN device and routes as root; now declares CAP_NET_ADMIN.
  "github.com/idy/tailsplit-gizlet": "0.1.2",
};

/** The version `installed` of the gizlet `key` must update to before it runs without root, or null when it needs none. */
export function minUnprivileged(key: string, installed: string, table: Readonly<Record<string, string>> = MIN_UNPRIVILEGED): string | null {
  const k = key.toLowerCase();
  const min = Object.hasOwn(table, k) ? table[k] : undefined;
  return min !== undefined && compareVersions(installed, min) < 0 ? min : null;
}
