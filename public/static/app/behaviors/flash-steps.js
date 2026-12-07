// A handheld's guide (views/handheld.js): one step at a time, the one its address names (#step-N; the
// old #flash is step 3, anything else step 1). The step bar and the buttons are links within the page,
// so each step gets its own history entry and Back returns to the one before. Step 2 marks the
// visitor's own kind of computer.

/** "mac", "win" or null: phones and tablets get no mark (iPadOS says it is a Mac, with touch points). */
function computer() {
  const platform = navigator.userAgentData?.platform ?? navigator.platform ?? "";
  if (/^win/i.test(platform)) return "win";
  if (/^mac/i.test(platform) && !(navigator.maxTouchPoints > 1)) return "mac";
  return null;
}

export function mount(root, signal) {
  const flow = root.querySelector(".flash-flow");
  const bar = root.querySelector(".flow-steps");
  if (!flow || !bar) return;
  const steps = [...flow.children].filter((li) => /^step-\d$/.test(li.id));
  const links = [...bar.querySelectorAll("a.flow-link")];

  const asked = () => (location.hash === "#flash" ? "step-3" : decodeURIComponent(location.hash.slice(1)));
  function show() {
    const at = Math.max(0, steps.findIndex((li) => li.id === asked()));
    steps.forEach((li, i) => (li.hidden = i !== at));
    links.forEach((a, i) => {
      a.classList.toggle("done", i < at);
      if (i === at) a.setAttribute("aria-current", "step");
      else a.removeAttribute("aria-current");
    });
    return at;
  }
  // The step bar stays in sight above the step it opened, wherever the page was scrolled.
  const reveal = () => bar.scrollIntoView({ block: "start" });

  flow.classList.add("one-at-a-time");
  show();
  if (steps.some((li) => li.id === asked()) || location.hash === "#flash") reveal();
  addEventListener("hashchange", () => {
    show();
    reveal();
  }, { signal });

  const mine = computer();
  const platform = mine && flow.querySelector(`.platform.${mine}`);
  if (platform) {
    platform.classList.add("is-yours");
    platform.querySelector(".yours")?.removeAttribute("hidden");
  }
}
