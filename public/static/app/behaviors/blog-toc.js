// A blog post's contents list (views/post.js): marks the heading being read, the last one scrolled
// past the top of the screen, and keeps it in view in the list. At the end of the page, where the
// last headings can no longer reach the top, it marks the heading the reader went to, else the last.

/** How far below the top of the screen a heading counts as reached. */
const REACHED = 120;

/** The element the address's hash names, or null: a hash such as "#100%" is no heading at all. */
function hashTarget() {
  try {
    return document.getElementById(decodeURIComponent(location.hash.slice(1)));
  } catch {
    return null;
  }
}

export function mount(root, signal) {
  const nav = root.querySelector(".blog-toc");
  if (!nav) return;
  const links = [...nav.querySelectorAll("a[data-toc]")];
  const headings = links.map((a) => document.getElementById(a.dataset.toc));
  let current = null;
  let queued = false;

  function mark() {
    queued = false;
    let i = 0;
    for (let n = 0; n < headings.length; n++) if (headings[n]?.getBoundingClientRect().top <= REACHED) i = n;
    if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) {
      const asked = headings.indexOf(hashTarget());
      i = asked >= i ? asked : headings.length - 1;
    }
    const link = links[i];
    if (link === current) return;
    current?.removeAttribute("aria-current");
    link.setAttribute("aria-current", "true");
    current = link;
    if (nav.scrollHeight > nav.clientHeight) {
      const top = link.offsetTop - nav.clientHeight / 2;
      nav.scrollTo({ top, behavior: "instant" });
    }
  }

  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(mark);
  };
  addEventListener("scroll", later, { passive: true, signal });
  addEventListener("resize", later, { passive: true, signal });
  // Going to a heading at the end of the page may not scroll at all.
  addEventListener("hashchange", later, { signal });
  mark();
}
