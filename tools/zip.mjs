// Packs dist/ into small-hours-web.zip (store + deflate, no dependencies) with index.html at the archive root, as itch.io expects.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { deflateRawSync, crc32 } from 'node:zlib';
const root = 'dist', files = [];
(function walk(d) { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } })(root);
const parts = [], dir = []; let off = 0;
for (const f of files) {
  const name = Buffer.from(relative(root, f).split(sep).join('/')), raw = readFileSync(f), z = deflateRawSync(raw, { level: 9 });
  const m = z.length < raw.length ? 8 : 0, data = m ? z : raw, crc = crc32(raw);
  const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(m, 8); h.writeUInt16LE(0x5a21, 12);
  h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(name.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(off, 42);
  parts.push(h, name, data); dir.push(c, name); off += 30 + name.length + data.length;
}
const cd = Buffer.concat(dir), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
writeFileSync('small-hours-web.zip', Buffer.concat([...parts, cd, end]));
console.log(`small-hours-web.zip: ${files.length} files, ${((off + cd.length) / 1048576).toFixed(1)} MB`);
