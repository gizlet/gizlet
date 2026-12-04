// The player's keyboard and controller mapping (gizlet/device-input's input.json), for the web
// player (player.js) and the controls page (behaviors/controllers.js). Signed in, it is the
// account's (/api/v1/me/input); signed out, this browser's. A mapping made signed out moves into the
// account on the next visit signed in, unless the account has one already.
const LOCAL = "gizlet.input.v1";

function readLocal() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL) ?? "null");
  } catch {
    return null;
  }
}

function writeLocal(mapping) {
  try {
    if (mapping) localStorage.setItem(LOCAL, JSON.stringify(mapping));
    else localStorage.removeItem(LOCAL);
  } catch {
    // No storage: the mapping lasts until the page closes.
  }
}

async function put(mapping) {
  const res = await fetch("/api/v1/me/input", {
    method: mapping ? "PUT" : "DELETE",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: mapping ? JSON.stringify({ mapping }) : undefined,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()).mapping;
}

/** `{ mapping, signedIn }`: the mapping to use (null for the defaults) and where it is kept. */
export async function loadMapping() {
  const local = readLocal();
  let res;
  try {
    res = await fetch("/api/v1/me/input", { credentials: "same-origin" });
  } catch {
    return { mapping: local, signedIn: false };
  }
  if (!res.ok) return { mapping: local, signedIn: false };
  const { mapping } = await res.json();
  if (local) {
    writeLocal(null);
    if (!mapping) {
      try {
        return { mapping: await put(local), signedIn: true };
      } catch {
        writeLocal(local);
        return { mapping: local, signedIn: true };
      }
    }
  }
  return { mapping, signedIn: true };
}

/** Keeps `mapping` (null for the defaults) where `signedIn` says; resolves to what was kept. */
export async function saveMapping(mapping, signedIn) {
  if (!signedIn) {
    writeLocal(mapping);
    return mapping;
  }
  return put(mapping);
}

/** A key's name as printed on it, from its KeyboardEvent.code. */
export function keyCap(code) {
  const caps = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Space: "Space", Enter: "Enter", Backspace: "⌫", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";", Quote: "'", Backquote: "`", Comma: ",", Period: ".", Slash: "/" };
  return caps[code] ?? code.replace(/^Key/, "").replace(/^Digit/, "");
}
