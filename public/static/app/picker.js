// The site's own drop-down for a <select>: a button that opens a list in the site's look, in place of
// the system's menu. The <select> stays in its form, hidden, and holds the value: the list sets it and
// sends `change`, so forms and the scripts that read them work as before. Without this script the
// <select> shows as it is, styled like the button (site.css, "Drop-downs").
//
// Pages never call it: the router starts `watch`, so every single-choice <select> on the page, whether
// a view rendered it, a sheet holds it or a page script added it, becomes one. `data-native` keeps the
// system's menu.
//
// The list follows the select-only combobox pattern: Enter, Space or the arrows open it; the arrows,
// Home, End and typed letters move through it; Enter or Space chooses; Escape or Tab closes it.

let count = 0;

// Every <select> in the document, kept current by the browser: a page has a handful, so checking them
// all when the page changes costs less than searching what was added.
const selects = document.getElementsByTagName("select");
const done = new WeakSet();

function enhance() {
  for (const select of [...selects]) {
    if (done.has(select) || select.multiple || select.size > 1 || select.hasAttribute("data-native")) continue;
    done.add(select);
    picker(select);
  }
}

/** Give the site's drop-down to the <select>s in `root` now and to any added to it later. */
export function watch(root) {
  enhance();
  new MutationObserver(enhance).observe(root, { childList: true, subtree: true });
}

/** Replace a <select>'s menu with the site's; the select stays inside, in its place. */
function picker(select) {
  const id = `pick-${++count}`;
  const wrap = document.createElement("div");
  wrap.className = "pick";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "pick-button";
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-controls", `${id}-list`);
  const label = select.getAttribute("aria-label");
  if (label) button.setAttribute("aria-label", label);
  const value = document.createElement("span");
  value.className = "pick-value";
  const caret = document.createElement("span");
  caret.className = "ph-icon ph-caret-down";
  caret.setAttribute("aria-hidden", "true");
  button.append(value, caret);

  const list = document.createElement("ul");
  list.className = "pick-list";
  list.id = `${id}-list`;
  list.setAttribute("role", "listbox");
  list.tabIndex = -1;
  if (label) list.setAttribute("aria-label", label);
  const items = [...select.options].map((option, i) => {
    const li = document.createElement("li");
    li.id = `${id}-${i}`;
    li.setAttribute("role", "option");
    li.dataset.value = option.value;
    const check = document.createElement("span");
    check.className = "ph-icon ph-check-regular";
    check.setAttribute("aria-hidden", "true");
    li.append(Object.assign(document.createElement("span"), { textContent: option.textContent, lang: option.lang }), check);
    return li;
  });
  list.append(...items);

  // The select's labels now name and focus the button.
  if (select.labels.length) {
    button.id = `${id}-button`;
    for (const l of select.labels) l.htmlFor = button.id;
  }

  select.replaceWith(wrap);
  select.hidden = true;
  select.tabIndex = -1;
  wrap.append(select, button, list);

  let active = 0;
  const isOpen = () => wrap.hasAttribute("data-open");

  function sync() {
    const at = Math.max(0, select.selectedIndex);
    value.textContent = select.options[at]?.textContent ?? "";
    value.lang = select.options[at]?.lang ?? "";
    items.forEach((li, i) => li.setAttribute("aria-selected", String(i === at)));
  }

  function point(i) {
    active = Math.min(items.length - 1, Math.max(0, i));
    items.forEach((li, j) => li.classList.toggle("active", j === active));
    list.setAttribute("aria-activedescendant", items[active].id);
    const li = items[active];
    if (li.offsetTop < list.scrollTop) list.scrollTop = li.offsetTop;
    else if (li.offsetTop + li.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = li.offsetTop + li.offsetHeight - list.clientHeight;
  }

  function open() {
    if (isOpen() || select.disabled) return;
    // A script may have set the value without saying so.
    sync();
    // Upwards when there is no room below and more above.
    const box = button.getBoundingClientRect();
    const below = innerHeight - box.bottom;
    wrap.classList.toggle("up", below < Math.min(280, list.scrollHeight + 16) && box.top > below);
    wrap.setAttribute("data-open", "");
    button.setAttribute("aria-expanded", "true");
    point(Math.max(0, select.selectedIndex));
    list.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
  }

  function close(focus = true) {
    if (!isOpen()) return;
    wrap.removeAttribute("data-open");
    button.setAttribute("aria-expanded", "false");
    list.removeAttribute("aria-activedescendant");
    document.removeEventListener("pointerdown", outside, true);
    if (focus) button.focus({ preventScroll: true });
  }

  function choose(i) {
    const changed = select.selectedIndex !== i;
    select.selectedIndex = i;
    sync();
    close();
    if (changed) {
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function outside(e) {
    if (!wrap.contains(e.target)) close(false);
  }

  let typed = "";
  let typedAt = 0;
  function typeAhead(key) {
    const now = Date.now();
    typed = now - typedAt > 700 ? key : typed + key;
    typedAt = now;
    const text = (li) => li.textContent.trim().toLocaleLowerCase();
    const from = typed.length === 1 ? active + 1 : active;
    for (let k = 0; k < items.length; k++) {
      const i = (from + k) % items.length;
      if (text(items[i]).startsWith(typed.toLocaleLowerCase())) return i;
    }
    return -1;
  }

  button.addEventListener("click", () => (isOpen() ? close() : open()));
  button.addEventListener("keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      open();
      if (e.key === "ArrowUp") point(active - 1);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const i = typeAhead(e.key);
      if (i >= 0) choose(i);
    }
  });
  list.addEventListener("keydown", (e) => {
    const moves = { ArrowDown: active + 1, ArrowUp: active - 1, Home: 0, End: items.length - 1, PageDown: active + 5, PageUp: active - 5 };
    if (e.key in moves) {
      e.preventDefault();
      point(moves[e.key]);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") {
      close(false);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const i = typeAhead(e.key);
      if (i >= 0) point(i);
    }
  });
  list.addEventListener("pointermove", (e) => {
    const li = e.target.closest?.('[role="option"]');
    if (li) point(items.indexOf(li));
  });
  list.addEventListener("click", (e) => {
    // A <label> around the drop-down would pass the click on to the button, opening the list again.
    e.preventDefault();
    const li = e.target.closest?.('[role="option"]');
    if (li) choose(items.indexOf(li));
  });
  list.addEventListener("focusout", (e) => {
    if (!wrap.contains(e.relatedTarget)) close(false);
  });
  // A script that sets the value and says so, and a form reset, show in the button too.
  select.addEventListener("change", sync);
  select.form?.addEventListener("reset", () => setTimeout(sync));
  sync();
}
