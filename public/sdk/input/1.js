// gizlet-input entry: the newest release, 2.0.0. Each release stays at /sdk/input/<version>/index.js.
// Since 2.0.0, textMode forwarding is intentionally removed (setTextMode is a no-op, nextChar returns "")
// so existing web packages keep working via their on-screen keyboards without IME/textMode lockups.
export * from "./2.0.0/index.js";
