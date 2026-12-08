/** What the mirror job does differently for hosted gizlets (src/hosted.ts). Kept free of the registry to avoid import cycles. */
import type { Env } from "./env";
import { channelOf } from "./schema";

/** A hosted gizlet keeps its newest 2 stable and 2 dev releases: the older dev one can still be published as stable. */
export const KEEP_HOSTED = { stable: 2, dev: 2 } as const;

/** The version after a stable X.Y.Z: X.Y.(Z+1). */
export function nextPatch(version: string): string {
  const [x, y, z] = version.split(".").map(Number);
  return `${x}.${y}.${z! + 1}`;
}

/**
 * Once a hosted gizlet's stable release is settled, release its promotion lock and, if ready, move
 * its next version on to the next patch, in a statement that changes it only while it is still that
 * release's version: a version raised by hand meanwhile, or a retry of this job, leaves it alone. A
 * failed stable release leaves the next version as it was.
 */
export async function hostedSettled(env: Env, repo: string, tag: string, status: "ready" | "failed"): Promise<void> {
  const version = tag.replace(/^v/, "");
  if (channelOf(version) !== "stable") return;
  if (status === "ready") {
    await env.DB.prepare(
      `UPDATE hosted_gizlets
        SET version = CASE WHEN version = ?1 THEN ?2 ELSE version END,
            promoting_tag = CASE WHEN promoting_tag = ?3 THEN NULL ELSE promoting_tag END,
            promoting_at = CASE WHEN promoting_tag = ?3 THEN NULL ELSE promoting_at END
        WHERE repo = ?4`,
    ).bind(version, nextPatch(version), tag, repo).run();
    return;
  }
  await env.DB.prepare("UPDATE hosted_gizlets SET promoting_tag = NULL, promoting_at = NULL WHERE repo = ?1 AND promoting_tag = ?2").bind(repo, tag).run();
}
