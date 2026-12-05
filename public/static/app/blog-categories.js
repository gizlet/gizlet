// gizlet.io/blog's four sections, shared by the Worker (src/blog.ts) and the browser. Every post is
// in one, read at /blog/<category>; the blog shows them in this order.

export const CATEGORIES = /** @type {const} */ (["news", "users", "developers", "agents"]);

/** Each section's icon (site.css `.ph-*`) and colour (site.css `.cat-<category>`). */
export const CATEGORY_ICONS = { news: "megaphone", users: "game-controller", developers: "code", agents: "robot" };
