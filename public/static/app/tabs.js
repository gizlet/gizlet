// Tabs: a `.tablist` of role="tab" links or buttons, each naming its panel with aria-controls, rendered
// with `tablist` (ui.js). components.js gives every tablist this script; pages never wire one up.
//
// Pressing a tab, or moving to it with the arrow keys, Home or End, shows its panel and hides the
// others; only the selected tab is in the tab order, and a list that scrolls sideways keeps it in
// view. Before a tab is chosen it gets a cancelable `tabselect` event: a page that must load something
// first cancels it, and calls `selectTab` once it has. Without this script, tabs that are links still
// go to their panel.

const tabsIn = (list) => [...list.querySelectorAll('[role="tab"]')];

function keepVisible(list, tab) {
  if (list.scrollWidth <= list.clientWidth) return;
  const left = tab.getBoundingClientRect().left - list.getBoundingClientRect().left + list.scrollLeft;
  if (left < list.scrollLeft || left + tab.offsetWidth > list.scrollLeft + list.clientWidth) list.scrollLeft = left - 16;
}

/** Show `tab`'s panel and select it, as if it had been chosen. */
export function selectTab(tab, focus = false) {
  const list = tab.closest(".tablist");
  for (const other of tabsIn(list)) {
    const on = other === tab;
    other.setAttribute("aria-selected", String(on));
    other.tabIndex = on ? 0 : -1;
    const panel = document.getElementById(other.getAttribute("aria-controls"));
    if (panel) panel.hidden = !on;
  }
  if (focus) tab.focus();
  keepVisible(list, tab);
}

function choose(tab, focus) {
  if (tab.getAttribute("aria-selected") !== "true" && tab.dispatchEvent(new Event("tabselect", { bubbles: true, cancelable: true }))) selectTab(tab, focus);
  else if (focus) tab.focus();
}

export function tabs(list) {
  if (list.classList.contains("rail")) {
    const mq = matchMedia("(max-width: 959px)");
    const sync = () => {
      list.setAttribute("aria-orientation", mq.matches ? "horizontal" : "vertical");
      const current = list.querySelector('[role="tab"][aria-selected="true"]');
      if (current) keepVisible(list, current);
    };
    const onChange = () => {
      if (!list.isConnected) return mq.removeEventListener("change", onChange);
      sync();
    };
    sync();
    mq.addEventListener("change", onChange);
  }
  list.addEventListener("click", (e) => {
    const tab = e.target.closest('[role="tab"]');
    if (!tab) return;
    e.preventDefault();
    choose(tab, false);
  });
  list.addEventListener("keydown", (e) => {
    const all = tabsIn(list);
    const i = all.indexOf(e.target);
    const keys = list.getAttribute("aria-orientation") === "vertical"
      ? { ArrowDown: i + 1, ArrowUp: i - 1 }
      : { ArrowRight: i + 1, ArrowLeft: i - 1 };
    const to = { ...keys, Home: 0, End: all.length - 1 }[e.key];
    if (i < 0 || to === undefined) return;
    e.preventDefault();
    choose(all[(to + all.length) % all.length], true);
  });
}
