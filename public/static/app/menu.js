// A menu that opens from a button: a <details class="menu-host"> whose <summary> is the button and
// whose `.menu` lists the choices (the header's language menu). It opens and closes without scripts;
// with this one (components.js) it also closes on Escape, which gives the focus back to its button,
// and when the pointer goes down anywhere else.

export function menu(details) {
  const summary = details.querySelector("summary");
  const outside = (e) => {
    if (!details.contains(e.target)) details.open = false;
  };
  details.addEventListener("toggle", () => {
    if (details.open) document.addEventListener("pointerdown", outside, true);
    else document.removeEventListener("pointerdown", outside, true);
  });
  details.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !details.open) return;
    e.preventDefault();
    details.open = false;
    summary.focus();
  });
}
