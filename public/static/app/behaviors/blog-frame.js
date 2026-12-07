// Blog posts' sandboxed frames (frames.js): an HTML post's, a Markdown post's live blocks, and the
// editor's previews of them. The script each frame ends with (/static/blog-frame.js) says how tall its
// document is; the frame takes that height, within bounds. Only messages from a frame on this page count,
// and they can change nothing but its height.

const MIN = 160;
const MAX = 20000;

export function mount(root, signal) {
  addEventListener("message", (event) => {
    const d = event.data;
    if (!d || typeof d !== "object" || d.type !== "gizlet:frame-height" || typeof d.height !== "number" || !Number.isFinite(d.height)) return;
    const frame = [...root.querySelectorAll("iframe.blog-frame")].find((f) => f.contentWindow === event.source);
    if (!frame) return;
    // The site's CSP allows no style attributes in markup, but does allow setting styles from a script.
    frame.style.height = `${Math.min(MAX, Math.max(MIN, Math.ceil(d.height)))}px`;
  }, { signal });
  // Frames that loaded before this script tell their height again.
  for (const frame of root.querySelectorAll("iframe.blog-frame")) frame.contentWindow?.postMessage({ type: "gizlet:frame-height?" }, "*");
}
