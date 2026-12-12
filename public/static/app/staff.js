// Shared by the account page's staff tabs (behaviors/blog-admin.js, apps-admin.js, staff-admin.js):
// their strings, JSON calls to the API with errors in the page's language, the toast, and elements
// built without parsing text as HTML.
import { fmt, message } from "./auth.js";

/** The strings of this page's language (i18n/<lang>.js), which router.js has loaded already. */
export const strings = async () => (await import(new URL(`./i18n/${document.documentElement.lang}.js`, import.meta.url).href)).default;

export class ApiError extends Error {
  constructor(text, code, field, extra) {
    super(text);
    this.code = code;
    this.field = field;
    if (extra) {
      if (extra.missing !== undefined) this.missing = extra.missing;
      if (extra.files !== undefined) this.files = extra.files;
      if (extra.packages !== undefined) this.packages = extra.packages;
      if (extra.status !== undefined) this.status = extra.status;
    }
  }
}

/** Calls to this site's API, with a JSON body or a file's bytes; `t` holds `errors` by code and `requestFailed`. */
export const caller = (t) =>
  async function api(method, path, body, extraHeaders) {
    const file = body instanceof Blob;
    const headers = {
      ...(body === undefined ? {} : { "content-type": file ? body.type : "application/json" }),
      ...(extraHeaders ?? {}),
    };
    const hasAuth = Object.keys(headers).some((k) => k.toLowerCase() === "authorization");
    const res = await fetch(path, {
      method,
      credentials: hasAuth ? "omit" : "same-origin",
      headers,
      body: body === undefined ? undefined : file ? body : JSON.stringify(body),
    });
    if (res.ok) return res.status === 204 ? null : res.json();
    const error = (await res.json().catch(() => null))?.error;
    throw new ApiError(
      t.errors?.[error?.code] ?? error?.message ?? fmt(t.requestFailed, { status: res.status }),
      error?.code,
      error?.field,
      { ...error, status: res.status },
    );
  };

let hideToast;
/** Say something in the toast at the bottom of the screen for a few seconds. */
export function say(text) {
  const toast = document.querySelector("#message");
  message(text);
  toast.classList.add("on");
  clearTimeout(hideToast);
  hideToast = setTimeout(() => toast.classList.remove("on"), 6000);
}

/** Run a button's action with the button disabled; errors become the toast. */
export async function busy(button, action) {
  button.disabled = true;
  try {
    await action();
  } catch (err) {
    say(err.message);
  } finally {
    button.disabled = false;
  }
}

/** An element with attributes and children; text is never parsed as HTML. */
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children.flat().filter((c) => c != null && c !== false));
  return node;
}
