import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as entry from "../../public/sdk/input/1.js";
import * as v20 from "../../public/sdk/input/2.0.0/index.js";
import * as v21Guest from "../../public/sdk/input/2.1.0/guest.js";
import * as v21 from "../../public/sdk/input/2.1.0/index.js";
import { sdkAsset } from "../../src/sdk.ts";

test("/sdk/input/1.js re-exports the 2.1.0 module and preserves 2.0.0", () => {
  assert.equal(entry.createHost, v21.createHost);
  assert.equal(entry.connectFrame, v21.connectFrame);
  assert.equal(entry.guest, v21.guest);
  assert.equal(entry.guest, v21Guest.guest);
  assert.equal(entry.PROTOCOL, "gizlet-input/v1");
  assert.equal(typeof v20.createHost, "function");
  assert.equal(typeof v20.guest, "function");
});

test("2.1.0 keeps legacy setTextMode/nextChar no-ops without forwarding textMode", async () => {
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

test("2.1.0 host and guest expose capabilities and rumble controls", async () => {
  const effects: Array<{ type: string; params: Record<string, number> }> = [];
  let resets = 0;
  const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      getGamepads: () => [{
        connected: true,
        mapping: "standard",
        buttons: [],
        axes: [],
        vibrationActuator: {
          effects: ["dual-rumble"],
          playEffect(type: string, params: Record<string, number>) {
            effects.push({ type, params });
            return Promise.resolve("complete");
          },
          reset() {
            resets++;
            return Promise.resolve("complete");
          },
        },
      }],
    },
  });

  const noopTarget = { addEventListener() {}, removeEventListener() {} } as unknown as EventTarget;
  const host = entry.createHost({ target: noopTarget });
  try {
    assert.deepEqual(host.capabilities(), { rumble: true, ledCount: 0 });
    host.rumble(0.75, 0.25, 120);
    assert.deepEqual(effects, [{
      type: "dual-rumble",
      params: { startDelay: 0, duration: 120, strongMagnitude: 0.75, weakMagnitude: 0.25 },
    }]);
    host.stopRumble();
    assert.equal(resets, 1);
  } finally {
    host.stop();
    if (prevNavigator) Object.defineProperty(globalThis, "navigator", prevNavigator);
    else delete (globalThis as Record<string, unknown>).navigator;
  }

  const prevParent = Object.getOwnPropertyDescriptor(globalThis, "parent");
  const prevAdd = Object.getOwnPropertyDescriptor(globalThis, "addEventListener");
  const prevGizletInput = Object.getOwnPropertyDescriptor(globalThis, "gizletInput");
  const posted: unknown[] = [];
  let onMessage: ((event: { source: unknown; data: unknown }) => void) | null = null;
  const mockParent = {
    postMessage(msg: unknown) {
      posted.push(msg);
    },
  };
  Object.defineProperty(globalThis, "parent", { configurable: true, value: mockParent });
  Object.defineProperty(globalThis, "addEventListener", {
    configurable: true,
    value(type: string, fn: (event: { source: unknown; data: unknown }) => void) {
      if (type === "message") onMessage = fn;
    },
  });
  delete (globalThis as Record<string, unknown>).gizletInput;

  try {
    const handle = v21Guest.guest();
    assert.equal(handle.hosted, true);
    assert.deepEqual(posted[0], { protocol: entry.PROTOCOL, hello: true });
    onMessage?.({
      source: mockParent,
      data: { protocol: entry.PROTOCOL, capabilities: { rumble: true, ledCount: 3 }, saves: {} },
    });
    await handle.ready;
    assert.deepEqual(handle.capabilities(), { rumble: true, ledCount: 0 });
    handle.rumble(0.8, 0.2, 150);
    handle.stopRumble();
    handle.setLed(255, 0, 0);
    handle.setLedZone(0, 1, 2, 3);
    handle.clearLeds();
    handle.setTextMode(true);
    assert.equal(handle.nextChar(), "");
    assert.deepEqual(posted.slice(1), [
      { protocol: entry.PROTOCOL, rumble: { strong: 0.8, weak: 0.2, durationMs: 150 } },
      { protocol: entry.PROTOCOL, stopRumble: true },
    ]);
  } finally {
    if (prevParent) Object.defineProperty(globalThis, "parent", prevParent);
    else delete (globalThis as Record<string, unknown>).parent;
    if (prevAdd) Object.defineProperty(globalThis, "addEventListener", prevAdd);
    else delete (globalThis as Record<string, unknown>).addEventListener;
    if (prevGizletInput) Object.defineProperty(globalThis, "gizletInput", prevGizletInput);
    else delete (globalThis as Record<string, unknown>).gizletInput;
  }
});

test("sdkAsset serves /sdk/input/1.js and /sdk/input/2.1.0/guest.js with CORS headers", async () => {
  const sdkRoot = new URL("../../public/", import.meta.url);
  const env = {
    ASSETS: {
      async fetch(req: Request) {
        const path = new URL(req.url).pathname;
        return new Response(readFileSync(new URL(path.slice(1), sdkRoot), "utf8"), { status: 200 });
      },
    },
  } as unknown as Parameters<typeof sdkAsset>[1];

  const entryRes = await sdkAsset(new Request("https://gizlet.io/sdk/input/1.js"), env);
  assert.equal(entryRes.status, 200);
  assert.equal(entryRes.headers.get("access-control-allow-origin"), "*");
  assert.equal(entryRes.headers.get("cross-origin-resource-policy"), "cross-origin");
  assert.equal(entryRes.headers.get("content-type"), "text/javascript; charset=utf-8");
  assert.equal(entryRes.headers.get("cache-control"), "public, max-age=300");
  assert.match(await entryRes.text(), /export \* from "\.\/2\.1\.0\/index\.js";/);

  for (const [path, pattern] of [
    ["/sdk/input/2.1.0/guest.js", /\brumble\(/],
    ["/sdk/input/2.0.0/guest.js", /\bexport function guest\b/],
  ] as const) {
    const res = await sdkAsset(new Request(`https://gizlet.io${path}`), env);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(res.headers.get("cross-origin-resource-policy"), "cross-origin");
    assert.equal(res.headers.get("content-type"), "text/javascript; charset=utf-8");
    assert.equal(res.headers.get("cache-control"), "public, max-age=31536000, immutable");
    assert.match(await res.text(), pattern);
  }

  const traversalRes = await sdkAsset(new Request("https://gizlet.io/sdk/input/../wrangler.jsonc"), env);
  assert.equal(traversalRes.status, 404);
});

test("/controllers enables allowKeyboardWithPad for keyboard remapping tests", () => {
  const controllers = readFileSync(
    new URL("../../public/static/app/behaviors/controllers.js", import.meta.url),
    "utf8",
  );
  assert.match(controllers, /createHost\([^)]*allowKeyboardWithPad:\s*true/);
});
