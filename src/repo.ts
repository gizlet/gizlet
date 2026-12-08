/**
 * The identity of a gizlet: a GitHub repository (`github.com/<owner>/<repo>`), or a hosted gizlet
 * (`gizlet.io/<owner>/<slug>`), which its developer publishes by uploading packages to Gizlet
 * (src/hosted.ts, docs/hosted-publish.md). The key's host tells them apart.
 */
export interface RepoRef {
  owner: string;
  name: string;
  /** Canonical key: github.com/<owner>/<name> or gizlet.io/<owner>/<slug>, lowercase. */
  key: string;
}

/** The host in a hosted gizlet's key. It is an identity, not an address: mirrors never change it. */
export const HOSTED_HOST = "gizlet.io";

// GitHub: owner up to 39 chars of [A-Za-z0-9-]; repo names [A-Za-z0-9._-], not "." or "..".
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const NAME = /^[A-Za-z0-9._-]{1,100}$/;
// A hosted gizlet's owner is its account's handle (src/handles.ts): GitHub's user-name rules.
const HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

export function repoRef(owner: string, name: string): RepoRef | null {
  const n = name.replace(/\.git$/i, "");
  if (!OWNER.test(owner) || !NAME.test(n) || n === "." || n === "..") return null;
  return { owner, name: n, key: `github.com/${owner}/${n}`.toLowerCase() };
}

/** Whether a slug is one a hosted gizlet may have: GitHub's repository-name rules. */
export function slugOk(slug: string): boolean {
  return NAME.test(slug) && slug !== "." && slug !== "..";
}

/** A hosted gizlet's ref: `gizlet.io/<owner>/<slug>`, lowercase. */
export function hostedRef(owner: string, slug: string): RepoRef | null {
  if (!HANDLE.test(owner) || !slugOk(slug)) return null;
  const o = owner.toLowerCase();
  const s = slug.toLowerCase();
  return { owner: o, name: s, key: `${HOSTED_HOST}/${o}/${s}` };
}

/** Whether a key is a hosted gizlet's. */
export const isHostedKey = (key: string): boolean => key.startsWith(`${HOSTED_HOST}/`);

/** The ref a stored key names, for either host. */
export function refOfKey(key: string): RepoRef | null {
  const [host, owner, name, ...rest] = key.split("/");
  if (rest.length || !owner || !name) return null;
  if (host === "github.com") return repoRef(owner, name);
  if (host === HOSTED_HOST) return hostedRef(owner, name);
  return null;
}

/** The site's page of a gizlet, under `origin`: hosted gizlets' pages are their key's path. */
export function pagePath(key: string): string {
  return isHostedKey(key) ? `/${key.slice(HOSTED_HOST.length + 1)}` : `/${key}`;
}

/**
 * Parse any common way of writing a gizlet's address:
 * `github.com/o/r`, `https://github.com/o/r/...`, `git@github.com:o/r.git`, `o/r`,
 * and share, API or download URLs: any `<host>/.../github.com/o/r`, such as
 * `gizlet.io/github.com/o/r` or a self-hosted or local copy of the site. A hosted gizlet is
 * `gizlet.io/<owner>/<slug>`, or the same path on any of `siteHosts` (the site's mirrors, which
 * serve hosted gizlets' pages at their key's path), and inside an API or download URL.
 */
export function parseRepoAddress(input: string, siteHosts: readonly string[] = []): RepoRef | null {
  let s = input.trim();
  if (!s) return null;
  s = s.replace(/^git\+/, "");
  const ssh = /^(?:ssh:\/\/)?git@github\.com[:/]([^/]+)\/([^/#?]+)/i.exec(s);
  if (ssh) return repoRef(ssh[1]!, ssh[2]!);
  s = s.replace(/^[a-z]+:\/\//i, "");
  const parts = s.split(/[?#]/)[0]!.split("/").filter(Boolean);
  const at = parts.findIndex((p) => /^(?:www\.)?github\.com$/i.test(p));
  if (at >= 0) {
    parts.splice(0, at + 1);
    if (parts.length < 2) return null;
    return repoRef(parts[0]!, parts[1]!);
  }
  const hosts = new Set([HOSTED_HOST, `www.${HOSTED_HOST}`, ...siteHosts.map((h) => h.toLowerCase())]);
  // The last hosted host followed by an owner and a slug: `gizlet.io/api/v1/gizlets/gizlet.io/o/s/install` is o/s.
  for (let i = parts.length - 3; i >= 0; i--) {
    if (!hosts.has(parts[i]!.toLowerCase())) continue;
    const r = hostedRef(parts[i + 1]!, parts[i + 2]!);
    if (r) return r;
  }
  if (parts.length !== 2 || parts[0]!.includes(".")) return null;
  return repoRef(parts[0]!, parts[1]!);
}
