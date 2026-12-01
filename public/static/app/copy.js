// Copy buttons (`copyButton` in ui.js): pressing one puts its `data-copy` on the clipboard and says so
// with `data-done` for a moment. They are hidden until this script (components.js) shows them, since
// nothing else can copy; the text to copy is beside them, to select by hand.

export function copy(button) {
  button.hidden = false;
  const label = button.textContent;
  let timer;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = button.dataset.done;
      clearTimeout(timer);
      timer = setTimeout(() => (button.textContent = label), 1600);
    } catch {
      // No clipboard access: the text is still there to select.
    }
  });
}
