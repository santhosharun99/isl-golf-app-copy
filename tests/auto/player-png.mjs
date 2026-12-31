/* Small PNG pictures for the tests: write one, and read the colours of one */
import { deflateSync, inflateSync, crc32 } from "node:zlib";
const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([l, b, c]); };
export function png(w, h, [r, g, b]) { const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]), ih = Buffer.alloc(13); ih.writeUInt32BE(w); ih.writeUInt32BE(h, 4); ih.set([8, 2, 0, 0, 0], 8); return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(Buffer.concat(Array(h).fill(row)))), chunk("IEND", Buffer.alloc(0))])); }
/** -> { w, h, at(x, y) -> [r, g, b] } for 8 bit RGB or RGBA */
export function readPng(buf) {
  buf = Buffer.from(buf); let i = 8, w, h, n; const d = []; while (i < buf.length) { const l = buf.readUInt32BE(i), t = buf.toString("latin1", i + 4, i + 8), x = buf.subarray(i + 8, i + 8 + l); if (t === "IHDR") { w = x.readUInt32BE(0); h = x.readUInt32BE(4); n = x[9] === 6 ? 4 : 3; } if (t === "IDAT") d.push(x); i += 12 + l; }
  const raw = inflateSync(Buffer.concat(d)), s = w * n, o = Buffer.alloc(s * h); for (let y = 0; y < h; y++) { const f = raw[y * (s + 1)]; for (let x = 0; x < s; x++) { const a = x >= n ? o[y * s + x - n] : 0, b = y ? o[(y - 1) * s + x] : 0, c = x >= n && y ? o[(y - 1) * s + x - n] : 0, p = a + b - c, q = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)]; o[y * s + x] = raw[y * (s + 1) + 1 + x] + [0, a, b, (a + b) >> 1, q[0] <= q[1] && q[0] <= q[2] ? a : q[1] <= q[2] ? b : c][f]; } }
  return { w, h, at: (x, y) => [...o.subarray((y * w + x) * n, (y * w + x) * n + 3)] };
}
