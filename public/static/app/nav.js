// How page scripts move around the site: through the router once router.js has started (it replaces
// these), else by loading pages the ordinary way.
export const router = {
  /** Open a page of the site in place; `replace` swaps the current history entry. */
  navigate(url, { replace = false } = {}) {
    if (replace) location.replace(url);
    else location.assign(url);
  },
  /** Load the current page's data again and show it. */
  reload() {
    location.reload();
  },
  /** Forget what is kept of pages that depend on who is signed in, after signing in or out. */
  async forget() {},
};
