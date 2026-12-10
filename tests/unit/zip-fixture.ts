import { deflateRawSync } from "node:zlib";
import type { Env } from "../../src/env.ts";

/**
 * A zip of `files`, deflated when `deflate`, as the packers write them: Unix mode 0644, or the
 * full mode (type bits included) `modes` gives a file.
 */
export function zip(files: Record<string, string | Uint8Array>, deflate = false, modes: Record<string, number> = {}): Uint8Array {
  const local: number[] = [];
  const central: number[] = [];
  const u16 = (out: number[], v: number) => out.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (out: number[], v: number) => out.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  let count = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const data = deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const nameBytes = new TextEncoder().encode(name);
    const offset = local.length;
    u32(local, 0x04034b50); u16(local, 20); u16(local, 0); u16(local, deflate ? 8 : 0); u16(local, 0); u16(local, 0);
    u32(local, 0); u32(local, data.length); u32(local, raw.length); u16(local, nameBytes.length); u16(local, 0);
    local.push(...nameBytes, ...data);
    u32(central, 0x02014b50); u16(central, 0x031e); u16(central, 20); u16(central, 0); u16(central, deflate ? 8 : 0);
    u16(central, 0); u16(central, 0); u32(central, 0); u32(central, data.length); u32(central, raw.length);
    u16(central, nameBytes.length); u16(central, 0); u16(central, 0); u16(central, 0); u16(central, 0);
    u32(central, ((modes[name] ?? 0o100644) << 16) >>> 0); u32(central, offset);
    central.push(...nameBytes);
    count++;
  }
  const end: number[] = [];
  u32(end, 0x06054b50); u16(end, 0); u16(end, 0); u16(end, count); u16(end, count);
  u32(end, central.length); u32(end, local.length); u16(end, 0);
  return Uint8Array.from([...local, ...central, ...end]);
}

/** An Env whose BUCKET holds `objects`, with range reads. */
export function bucketEnv(objects: Record<string, Uint8Array>): Env {
  const get = async (key: string, opts?: { range?: { offset: number; length: number } }) => {
    const all = objects[key];
    if (!all) return null;
    const part = opts?.range ? all.slice(opts.range.offset, opts.range.offset + opts.range.length) : all;
    return { arrayBuffer: async () => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength), body: new Blob([part]).stream() };
  };
  return { BUCKET: { get } } as unknown as Env;
}
