/** Accounts' input mappings, read by the same rules as every reader (gizlet/device-input). */
import { defaultConfig, parseConfig, toFile } from "../public/sdk/input/1.4.0/rules.js";

/** The mapping as stored: device-input's reading of it, every target listed; null when it is the defaults. */
export function normalizeMapping(mapping: object): Record<string, unknown> | null {
  const file = toFile(parseConfig(mapping)) as Record<string, unknown>;
  return JSON.stringify(file) === JSON.stringify(toFile(defaultConfig())) ? null : file;
}
