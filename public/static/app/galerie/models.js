import { unpack } from "./draw.js";

// Rest pose, largest vertical/depth extent for the turntable, and spotlight RGB.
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
};

// Only completed, immutable geometry survives a route change. A new page must
// never wait on a request that belongs to the previous page's AbortSignal.
const loaded = new Map();

export function modelFor(platform, signal) {
  const id = Object.hasOwn(models, platform) ? platform : "all";
  const [pitch, yaw, extent, color] = models[id];
  const model = { pitch, yaw, extent, color, mesh: loaded.get(id) };
  model.load = async () => {
    if (model.mesh) return;
    const url = new URL(`../../museum/platforms/${id}.mesh`, import.meta.url);
    const response = await fetch(url, { signal });
    if (!response.ok) throw Error(`Cannot load platform model ${id}`);
    const raw = await response.arrayBuffer();
    if (signal.aborted) return;
    model.mesh = unpack(raw);
    loaded.set(id, model.mesh);
  };
  return model;
}
