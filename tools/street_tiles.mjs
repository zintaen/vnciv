// tools/street_tiles.mjs: a street archive (z12 tiles, pipeline/build/game_streets.py) read by the node tools: which tiles it holds, and one of them.
import { openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { parseDirectory, parseHeader, zxyToTileId } from "../web/js/ext/h3/pmtiles.js";
import { configure, getTile } from "../web/js/ext/game/detail/archive.js";

const WEB = fileURLToPath(new URL("../web/", import.meta.url));
/** → {tiles: [[x, y] …] in runs of neighbours, getTile(x, y)} */
export function openStreets(file) {
  const fd = openSync(file), bytes = (o, n) => { const b = Buffer.alloc(n); readSync(fd, b, 0, n, o); return b; };
  configure({ base: "http://127.0.0.1/", host: "127.0.0.1", search: "", fetch: async (u, o = {}) => { const m = /bytes=(\d+)-(\d+)/.exec(o.headers?.Range || ""); return m ? new Response(bytes(+m[1], +m[2] - +m[1] + 1), { status: 206 }) : new Response(readFileSync(WEB + new URL(u).pathname.slice(1))); } });
  const h = parseHeader(new Uint8Array(bytes(0, 127)).buffer), dir = (o, n) => parseDirectory(gunzipSync(bytes(o, n))), ids = new Set(), tiles = [];
  for (const r of dir(h.rootOffset, h.rootLength)) for (const q of r.runLength ? [r] : dir(h.leafOffset + r.offset, r.length)) for (let i = 0; i < q.runLength; i++) ids.add(q.tileId + i);
  for (let x = 0; x < 4096; x++) for (let y = 0; y < 4096; y++) if (ids.has(zxyToTileId(12, x, y))) tiles.push([x, y]);
  return { tiles, getTile };
}
/** Every place [X, Y] where row crosses a railway (kind 0) of rails, inside the half side h. */
export function crossingsOf(row, rails, h = Infinity) {
  const out = [];
  for (let i = 1; i + 3 < row.length; i += 2) for (const r of rails) if (r[0] === 0) for (let j = 1; j + 3 < r.length; j += 2) {
    const [ax, ay, bx, by] = row.slice(i, i + 4), ux = bx - ax, uy = by - ay, vx = r[j + 2] - r[j], vy = r[j + 3] - r[j + 1], k = ux * vy - uy * vx; if (Math.abs(k) < 1e-6) continue;
    const t = ((r[j] - ax) * vy - (r[j + 1] - ay) * vx) / k, q = ((r[j] - ax) * uy - (r[j + 1] - ay) * ux) / k, X = ax + ux * t, Y = ay + uy * t;
    if (t >= 0 && t <= 1 && q >= 0 && q <= 1 && Math.abs(X) <= h && Math.abs(Y) <= h) out.push([X, Y, ux, uy]);
  }
  return out;
}
/** A line with only the points it needs: 0.15 m in place, 0.03 m in height. */
export function thin(p) {
  if (p.length < 3) return p; const [a, b] = [p[0], p.at(-1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; let w = 0, m = 0;
  p.forEach((q, i) => { const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * (b[0] - a[0]) + (q[1] - a[1]) * (b[1] - a[1])) / (L * L))), e = Math.max(Math.hypot(a[0] + (b[0] - a[0]) * t - q[0], a[1] + (b[1] - a[1]) * t - q[1]) / 0.15, Math.abs(a[2] + (b[2] - a[2]) * t - q[2]) / 0.03); if (e > w) { w = e; m = i; } });
  return w <= 1 ? [a, b] : [...thin(p.slice(0, m + 1)), ...thin(p.slice(m)).slice(1)];
}
