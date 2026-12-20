/** Checks native libraries for 16 KB page support, alone or inside an .apk or .aab. */

import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { constants, inflateRawSync } from "node:zlib";

const PAGE = 16_384;
const HEAD = 65_536;

function withFile(path, use) {
  const file = openSync(path, "r");
  try {
    const size = fstatSync(file).size;
    return use((offset, length) => {
      const buffer = Buffer.alloc(Math.max(0, Math.min(length, size - offset)));
      readSync(file, buffer, 0, buffer.length, offset);
      return buffer;
    }, size);
  } finally {
    closeSync(file);
  }
}

/** Returns false when a 64-bit library can't load with 16 KB pages, or null when it isn't one. */
export function supportsLargePages(head) {
  if (head.length < 64 || head.readUInt32BE(0) !== 0x7f454c46 || head[4] !== 2 || head[5] !== 1) return null;
  const start = Number(head.readBigUInt64LE(32));
  const size = head.readUInt16LE(54);
  const count = head.readUInt16LE(56);
  for (let i = 0; i < count; i += 1) {
    const at = start + i * size;
    if (at + 56 > head.length) return null;
    if (head.readUInt32LE(at) === 1 && head.readBigUInt64LE(at + 48) < BigInt(PAGE)) return false;
  }
  return count > 0;
}

export const checkLibrary = (path) => withFile(path, (read) => supportsLargePages(read(0, HEAD)));

/** Returns the 64-bit libraries in an .apk or .aab: [{ name, problem }]. Throws when it isn't a zip file. */
export function checkArchive(path) {
  return withFile(path, (read, size) => {
    const tailStart = Math.max(0, size - 65_557);
    const tail = read(tailStart, 65_557);
    const end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    if (end < 0 || end + 22 > tail.length) throw new Error("not a zip file");
    const list = read(tail.readUInt32LE(end + 16), tail.readUInt32LE(end + 12));
    const libraries = [];
    for (let at = 0; at + 46 <= list.length && list.readUInt32LE(at) === 0x02014b50; ) {
      const method = list.readUInt16LE(at + 10);
      const compressed = list.readUInt32LE(at + 20);
      const nameLength = list.readUInt16LE(at + 28);
      const offset = list.readUInt32LE(at + 42);
      const name = list.toString("utf8", at + 46, at + 46 + nameLength);
      at += 46 + nameLength + list.readUInt16LE(at + 30) + list.readUInt16LE(at + 32);
      if (!/(?:^|\/)lib\/(?:arm64-v8a|x86_64)\/[^/]+\.so$/.test(name)) continue;
      const local = read(offset, 30);
      if (local.length < 30) throw new Error("the zip file is damaged");
      const start = offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
      const data = read(start, Math.min(compressed, HEAD));
      const head = method === 0 ? data : inflateRawSync(data, { finishFlush: constants.Z_SYNC_FLUSH });
      const supported = supportsLargePages(head);
      if (supported === false) libraries.push({ name, problem: "library" });
      else if (method === 0 && name.startsWith("lib/") && start % PAGE !== 0) libraries.push({ name, problem: "packaging" });
      else libraries.push({ name, problem: null });
    }
    return libraries;
  });
}
