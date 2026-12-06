// gizlet.io/blog's four sections, shared by the Worker (src/blog.ts) and the browser. Every post is
// in one, read at /blog/<category>; the blog shows them in this order.

export const CATEGORIES = /** @type {const} */ (["news", "users", "developers", "agents"]);

/** Each section's icon (site.css `.ph-*`) and colour (site.css `.cat-<category>`). */
export const CATEGORY_ICONS = { news: "megaphone", users: "game-controller", developers: "code", agents: "robot" };

/**
 * The overview's map (views/blog.js): the posts each guide leads with, by address, in the groups its
 * branch shows, in order; the news branch shows the newest news instead. Every group and address here
 * has a short label in each language (i18n `blog.map`). A post that is not published in its section is
 * left out, and a section with none of them published shows its newest posts (src/blog-page.ts).
 * @type {Partial<Record<typeof CATEGORIES[number], { group: string, posts: string[] }[]>>}
 */
export const BLOG_MAP = {
  users: [
    { group: "desktop", posts: ["flash-gizlet-os-r36s", "desktop-launcher"] },
    { group: "website", posts: ["device-sign-in", "openrouter", "earn-fame", "follow-gizlet"] },
    { group: "handheld", posts: ["handhelds", "launcher-basics"] },
  ],
  developers: [
    { group: "start", posts: ["your-first-gizlet-in-one-sentence", "how-gizlet-works"] },
    { group: "make", posts: ["choose-a-stack", "handheld-game-design"] },
    { group: "publish", posts: ["publish-a-playable-gizlet", "publish-to-store"] },
  ],
  agents: [
    { group: "start", posts: ["skill-for-agents", "agent-repo-map"] },
    { group: "reference", posts: ["agent-gizlet-toml", "agent-runtime", "agent-raylib-performance"] },
  ],
};
