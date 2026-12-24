import { unpack } from "./draw.js";

// Rest pose, largest vertical/depth extent for the turntable, spotlight RGB,
// and optional fallback mesh name (defaults to the platform key).
// The server nav alone supplies the options, order, names, counts and destinations.
const models = {
  all: [0.12, -0.24, 1.593, "90,117,238"],
  native: [0.135, -0.3, 1.881, "43,150,164"],
  port: [0.43, -0.39, 1.905, "174,110,168"],
  nes: [0.48, -0.45, 2.077, "224,101,80"],
  snes: [0.57, -0.44, 2.328, "119,122,214"],
  gb: [0.118, -0.29, 2.162, "139,169,80"],
  gba: [0.14, -0.3, 1.396, "130,108,228"],
  pce: [0.56, -0.39, 2.214, "204,107,154"],
  psp: [0.115, -0.23, 1.37, "91,147,216"],
  portmaster: [0.14, -0.32, 1.33, "56,189,181"],
  wswan: [0.14, -0.32, 1.33, "136,166,244"],
  dc: [0.14, -0.32, 1.33, "255,139,75"],
  naomi: [0.14, -0.32, 1.33, "244,198,78"],
  atomiswave: [0.14, -0.32, 1.33, "235,88,105"],
  fbneo: [0.12, -0.24, 1.593, "236,112,72", "all"],
  neogeo: [0.12, -0.24, 1.593, "218,174,64", "all"],
  mame: [0.12, -0.24, 1.593, "74,162,226", "all"],
  md: [0.12, -0.24, 1.593, "68,128,232", "all"],
  sms: [0.12, -0.24, 1.593, "216,74,88", "all"],
  gg: [0.12, -0.24, 1.593, "94,178,196", "all"],
  sega32x: [0.12, -0.24, 1.593, "228,186,62", "all"],
  segacd: [0.12, -0.24, 1.593, "86,116,214", "all"],
  saturn: [0.12, -0.24, 1.593, "114,142,228", "all"],
  psx: [0.12, -0.24, 1.593, "98,132,216", "all"],
  n64: [0.12, -0.24, 1.593, "78,178,126", "all"],
  nds: [0.12, -0.24, 1.593, "132,164,232", "all"],
  atari2600: [0.12, -0.24, 1.593, "214,132,74", "all"],
  lynx: [0.12, -0.24, 1.593, "226,154,68", "all"],
  ngp: [0.12, -0.24, 1.593, "72,184,164", "all"],
  msx: [0.12, -0.24, 1.593, "118,150,214", "all"],
  vb: [0.12, -0.24, 1.593, "224,62,74", "all"],
  gw: [0.12, -0.24, 1.593, "202,164,92", "all"],
  pico8: [0.12, -0.24, 1.593, "255,119,168", "all"],
  dos: [0.12, -0.24, 1.593, "98,176,122", "all"],
  j2me: [0.12, -0.24, 1.593, "226,128,72", "all"],
  openbor: [0.12, -0.24, 1.593, "222,94,114", "all"],
  easyrpg: [0.12, -0.24, 1.593, "138,118,224", "all"],
};

// Only completed, immutable geometry survives a route change. A new page must
// never wait on a request that belongs to the previous page's AbortSignal.
const loaded = new Map();

export function modelFor(platform, signal) {
  const id = Object.hasOwn(models, platform) ? platform : "all";
  const [pitch, yaw, extent, color, meshId = id] = models[id];
  const model = { pitch, yaw, extent, color, meshId, mesh: loaded.get(meshId) };
  model.load = async () => {
    const cached = loaded.get(meshId);
    if (cached) {
      model.mesh = cached;
      return;
    }
    if (model.mesh) return;
    const url = new URL(`../../museum/platforms/${meshId}.mesh`, import.meta.url);
    const response = await fetch(url, { signal });
    if (!response.ok) throw Error(`Cannot load platform model ${meshId}`);
    const raw = await response.arrayBuffer();
    if (signal.aborted) return;
    model.mesh = unpack(raw);
    loaded.set(meshId, model.mesh);
  };
  return model;
}
