#!/usr/bin/env node
// tools/coast_isles.mjs: has every island of the 2D map (islands2d.json) its own ground in the game? Of its texels of 25 m, as the game makes them (ext/game/shore.js load), none is of the class sea or "abroad" and
// each is land, save its ponds and rivers. The five islands of Cambodia north of Phú Quốc and those of Balabac are left as they are; a reef with no tile of any level is told. Goal 0.
//   node tools/coast_isles.mjs [--list]     (needs the country's archive in web/dev/country; 15 s)
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
const { mapToLonLat } = await import("../web/js/core/util.js");
const WEB = fileURLToPath(new URL("../web/", import.meta.url)), base = "http://127.0.0.1/", files = new Map();
globalThis.document = { baseURI: base }; globalThis.location = { search: "", hostname: "127.0.0.1" };
globalThis.fetch = async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(new Headers(o.headers).get("range") || "");
  try { if (!m) return new Response(readFileSync(p)); if (!files.has(p)) files.set(p, openSync(p)); const b = Buffer.alloc(+m[2] - +m[1] + 1); readSync(files.get(p), b, 0, b.length, +m[1]); return new Response(b, { status: 206 }); } catch { return new Response("no", { status: 404 }); }
};
const K = await import("../web/js/ext/game/country.js"), S = await import("../web/js/ext/game/shore.js"), W = S.W, N = S.N;
const isles = await (await import("../web/js/ext/game/detail/tiles.js")).isles(), s9 = K.side(9), out = { islands: 0, wrong: 0, ha: 0, noTile: 0 }, list = [];
const inRing = (r, x, y) => { let c = false; for (let i = 0, k = r.length - 2; i < r.length; k = i, i += 2) if (r[i + 1] > y !== r[k + 1] > y && x < r[i] + ((y - r[i + 1]) / (r[k + 1] - r[i + 1])) * (r[k] - r[i])) c = !c; return c; };
for (const { r, b } of isles) {
  const [lon, lat] = mapToLonLat((b[0] + b[2]) / 2, (b[1] + b[3]) / 2); if (lon > 116.5 || (lon < 104.4 && lat > 10.35 && !(lon > 103.9 && lon < 104.12))) continue; let all = 0, bad = 0, none = 0;
  for (let y = Math.floor(b[1] / s9); y * s9 < b[3]; y++) for (let x = Math.floor(b[0] / s9); x * s9 < b[2]; x++) {
    const t = await K.getTile(9, x, y).catch(() => null), at = (v, o) => Math.min(N, Math.max(0, Math.round(((v - o * s9) / s9) * N))); if (t?.cls) await S.load(t);
    for (let j = at(b[1], y); j < at(b[3], y); j++) for (let i = at(b[0], x); i < at(b[2], x); i++) if (inRing(r, (x + (i + 0.5) / N) * s9, (y + (j + 0.5) / N) * s9)) {
      all++; if (!t) { none++; continue; } const c = t.cls[Math.floor(((j + 0.5) / N) * t.G) * t.G + Math.floor(((i + 0.5) / N) * t.G)], k = (j + 1) * W + i + 1; if (c === 0 || c === 14 || (t.shore && t.shore.d[k] < 128 && !t.shore.river[k])) bad++;
    }
  }
  if (all) out.islands++; if (none) out.noTile++; if (bad > 0.1 * all && bad > 8) { out.wrong++; out.ha += bad / 16; list.push([+lon.toFixed(4), +lat.toFixed(4), all / 16, bad / 16]); }
}
for (const f of files.values()) closeSync(f);
out.ha = Math.round(out.ha); console.log(JSON.stringify(out)); if (process.argv.includes("--list")) for (const l of list.sort((p, q) => q[3] - p[3])) console.log(JSON.stringify(l));
process.exitCode = out.wrong ? 1 : 0;
