// HTML templates shared by the Worker and the browser. html`...` escapes what it interpolates unless
// it is already markup (from html`` or raw()); arrays are joined, and null, undefined and booleans
// render nothing. Templates are synchronous: a page's data is loaded before it is rendered.

export class Html {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escape = (s) => String(s).replace(/[&<>"']/g, (ch) => ENTITIES[ch]);

function append(out, value) {
  if (value == null || typeof value === "boolean") return out;
  if (value instanceof Html) return out + value.s;
  if (Array.isArray(value)) {
    for (const v of value) out = append(out, v);
    return out;
  }
  return out + escape(value);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out = append(out, values[i]) + strings[i + 1];
  return new Html(out);
}

export const raw = (s) => new Html(String(s));
