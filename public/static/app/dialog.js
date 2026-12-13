// Dialog openers (`.dialog-opener` with `data-dialog`, the id of a `<dialog>`): pressing one opens that
// dialog, closing the one it is in first. A link opener keeps its address, where it goes without this
// script (the Discord invite, say).

export function opener(node) {
  node.addEventListener("click", (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const dialog = document.getElementById(node.dataset.dialog);
    if (!dialog?.showModal) return;
    e.preventDefault();
    node.closest("dialog[open]")?.close();
    const menu = node.closest("[popover]");
    if (menu?.hidePopover && menu.matches(":popover-open")) {
      menu.hidePopover();
      document.querySelector(`[popovertarget="${menu.id}"]`)?.focus({ preventScroll: true });
    }
    if (!dialog.open) {
      dialog.showModal();
      dialog.dispatchEvent(new Event("dialogopen"));
    }
  });
}
