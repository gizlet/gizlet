// Every code block of a rendered Markdown text (`.prose`: blog posts, a gizlet's about page, the
// blog editor's preview) gets a Copy button, so a command or a prompt can be taken whole. The
// server's Markdown has none (src/markdown.ts), so readers without scripts see plain blocks, and
// the button never reaches the copied text. Blocks that appear later, such as a new preview, get one too.
// The button is the site's copy button (copy.js, wired by components.js): this only makes one with
// the block's text, and it needs no click handler of its own.
import { t } from "../auth.js";

const BLOCKS = ".prose pre";

function addButton(pre) {
  if (pre.parentElement?.classList.contains("code-block")) return;
  const code = pre.querySelector("code") ?? pre;
  const wrap = document.createElement("div");
  wrap.className = "code-block";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-btn code-copy";
  button.hidden = true;
  button.dataset.copy = code.textContent;
  button.dataset.done = t.copied;
  button.textContent = t.copy;
  pre.replaceWith(wrap);
  wrap.append(pre, button);
}

export function mount(root, signal) {
  const addAll = () => {
    for (const pre of root.querySelectorAll(BLOCKS)) addButton(pre);
  };
  addAll();
  const observer = new MutationObserver(addAll);
  observer.observe(root, { childList: true, subtree: true });
  signal.addEventListener("abort", () => {
    observer.disconnect();
    for (const wrap of root.querySelectorAll(".code-block")) wrap.replaceWith(wrap.querySelector("pre"));
  });
}
