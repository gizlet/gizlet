import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as entry from "../../public/sdk/input/1.js";
import * as v2 from "../../public/sdk/input/2.0.0/index.js";

test("/sdk/input/1.js re-exports the 2.0.0 module", () => {
  assert.equal(entry.createHost, v2.createHost);
  assert.equal(entry.connectFrame, v2.connectFrame);
  assert.equal(entry.guest, v2.guest);
  assert.equal(entry.PROTOCOL, "gizlet-input/v1");
});

test("2.0.0 keeps legacy setTextMode/nextChar no-ops without forwarding textMode", async () => {
  // Starting in 2.0.0, textMode forwarding is intentionally removed so existing
  // web packages keep working via their built-in on-screen keyboards without
  // IME or textMode lockups; guest still exposes no-op shims so old callers
  // never throw.
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const target = {
    addEventListener(type: string, fn: (event: unknown) => void) {
      let set = listeners.get(type);
      if (!set) listeners.set(type, (set = new Set()));
      set.add(fn);
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
  };
  const emit = (type: string, event: Record<string, unknown>) => {
    for (const fn of listeners.get(type) ?? []) fn(event);
  };

  let lastState: { buttons: number; keyboardIsGamepad: boolean } | null = null;
  const host = entry.createHost({
    target: target as unknown as EventTarget,
    onState: (state: { buttons: number; keyboardIsGamepad: boolean }) => {
      lastState = state;
    },
  });
  try {
    host.setTextMode(true);
    let prevented = false;
    emit("keydown", {
      type: "keydown",
      code: "KeyK",
      key: "Process",
      isComposing: true,
      defaultPrevented: false,
      metaKey: false,
      ctrlKey: false,
      altKey: false,
      target: null,
      preventDefault() {
        prevented = true;
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(prevented, true);
    assert.ok(lastState && lastState.buttons !== 0);
    assert.equal(lastState.keyboardIsGamepad, true);
  } finally {
    host.stop();
  }
});

test("/controllers enables allowKeyboardWithPad for keyboard remapping tests", () => {
  const controllers = readFileSync(
    new URL("../../public/static/app/behaviors/controllers.js", import.meta.url),
    "utf8",
  );
  assert.match(controllers, /createHost\([^)]*allowKeyboardWithPad:\s*true/);
});
