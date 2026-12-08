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
 * Once a hosted gizlet's stable release is ready, its next version moves on to the next patch, in a
 * statement that changes it only while it is still that release's version: a version raised by
 * hand meanwhile, or a retry of this job, leaves it alone. A failed stable release leaves it as it was.
 */
export async function hostedSettled(env: Env, repo: string, tag: string, status: "ready" | "failed"): Promise<void> {
  const version = tag.replace(/^v/, "");
  if (status !== "ready" || channelOf(version) !== "stable") return;
  await env.DB.prepare("UPDATE hosted_gizlets SET version = ? WHERE repo = ? AND version = ?").bind(nextPatch(version), repo, version).run();
}
