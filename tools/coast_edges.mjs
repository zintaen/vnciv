#!/usr/bin/env node
// tools/coast_edges.mjs: does the shore go on over the edges of the near tiles, over the whole country? Every tile's shore as the game makes it (ext/game/shore.js load) has a texel (25 m) of its neighbour's on
// every side, so two tiles say what each other's edge is made of. An edge is broken where, on the open shore (up to STRIP m from the sea's line), the sand or mud of the two are not the same, or the line itself. Goal 0.
//   node tools/coast_edges.mjs [--list]     (needs the country's archive in web/dev/country; about a minute)
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import { fileURLToPath } from "node:url";
const { mapToLonLat } = await import("../web/js/core/util.js");
const WEB = fileURLToPath(new URL("../web/", import.meta.url)), STRIP = 60, base = "http://127.0.0.1/", files = new Map();
globalThis.document = { baseURI: base }; globalThis.location = { search: "", hostname: "127.0.0.1" };
globalThis.fetch = async (u, o = {}) => {
  const p = WEB + new URL(u).pathname.slice(1), m = /bytes=(\d+)-(\d+)/.exec(new Headers(o.headers).get("range") || "");
  try { if (!m) return new Response(readFileSync(p)); if (!files.has(p)) files.set(p, openSync(p)); const b = Buffer.alloc(+m[2] - +m[1] + 1); readSync(files.get(p), b, 0, b.length, +m[1]); return new Response(b, { status: 206 }); } catch { return new Response("no", { status: 404 }); }
};
const K = await import("../web/js/ext/game/country.js"), S = await import("../web/js/ext/game/shore.js"), W = S.W, N = S.N;
const land = JSON.parse(readFileSync(WEB + "data/game/beaches.json", "utf8")), keys = new Set();
for (const k of [...Object.keys(land.tiles), ...Object.values(land.kinds).flat()]) { const [x, y] = k.split("/").map(Number); for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) keys.add(`${x + a}/${y + b}`); }
/** The two outer rows of each side: [own, rim] west, east, north, south. */
const rows = (s) => ["d", "sand", "mud", "river"].map((f) => [[(i) => i * W + 1, (i) => i * W], [(i) => i * W + N, (i) => i * W + N + 1], [(i) => W + i, (i) => i], [(i) => N * W + i, (i) => (N + 1) * W + i]].map((q) => q.map((at) => Uint8Array.from({ length: N }, (_, i) => s[f][at(i + 1)]))));
const all = new Map(); for (const k of keys) { const [x, y] = k.split("/").map(Number), t = await K.getTile(9, x, y).catch(() => null); if (!t?.cls || t.z !== 9) continue; await S.load(t); if (t.shore) all.set(k, rows(t.shore)); }
const out = { tiles: all.size, edges: 0, broken: 0, kind: 0, line: 0, km: 0 }, list = [];
for (const [k, A] of all) for (const [dx, dy, a, b] of [[1, 0, 1, 0], [0, 1, 3, 2]]) {
  const [x, y] = k.split("/").map(Number), B = all.get(`${x + dx}/${y + dy}`); if (!B) continue; let open = 0, kind = 0, line = 0, at = 0;
  for (const [p, q] of [[0, 1], [1, 0]]) for (let i = 0; i < N; i++) { // (my own row against the neighbour's rim, and mine against its own)
    const d = A[0][a][p][i] - 128, e = B[0][b][q][i] - 128; if (Math.min(d, e) > STRIP || Math.max(d, e) < -STRIP || A[3][a][p][i] || B[3][b][q][i]) continue; open++;
    if (Math.abs(A[1][a][p][i] - B[1][b][q][i]) > 60 || Math.abs(A[2][a][p][i] - B[2][b][q][i]) > 60) { kind++; at += i; } if (Math.abs(d - e) > 15) line++;
  }
  if (!open) continue; out.edges++; if (kind || line) { out.broken++; { const f = kind ? (at / kind + 0.5) / N : 0.5, [lo, la] = mapToLonLat((x + (dx || f)) * K.side(9), (y + (dy || f)) * K.side(9)); list.push([k, dx ? "east" : "south", kind, line, open, +lo.toFixed(5), +la.toFixed(5)]); } } if (kind) { out.kind++; out.km += kind * 0.0125; } if (line) out.line++;
}
for (const f of files.values()) closeSync(f);
out.km = +out.km.toFixed(1); console.log(JSON.stringify(out)); if (process.argv.includes("--list")) for (const l of list.sort((p, q) => q[2] + q[3] - p[2] - p[3])) console.log(JSON.stringify(l));
process.exitCode = out.broken ? 1 : 0;
