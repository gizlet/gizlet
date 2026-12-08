// Folded help on a page (views/create.js): the <details> the address's hash names opens and comes
// into view, so a link such as /create#account lands on what it points to.

/** The <details> the address's hash names inside `root`, or null. */
function target(root) {
  try {
    const el = document.getElementById(decodeURIComponent(location.hash.slice(1)));
    return el instanceof HTMLDetailsElement && root.contains(el) ? el : null;
  } catch {
    return null;
  }
}

export function mount(root, signal) {
  const open = () => {
    const details = target(root);
    if (!details) return;
    details.open = true;
    details.scrollIntoView({ block: "start" });
  };
  open();
  addEventListener("hashchange", open, { signal });
}
