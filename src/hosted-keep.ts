/** Retention policy for hosted gizlets (src/hosted.ts). Kept free of the registry to avoid import cycles. */

/** A hosted gizlet keeps its newest 2 dev releases alongside stable_tag and previous_stable_tag. */
export const KEEP_HOSTED = { stable: 2, dev: 2 } as const;
