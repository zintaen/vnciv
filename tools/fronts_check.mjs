// The typical fronts of the whole country (web/js/ext/game/world/typical.test.mjs audit() on every square of the street archive that
// web/data/game/streets.json names): node tools/fronts_check.mjs SQUARES.json PART/OF OUT.json      SQUARES: [[x, y], ...]
import { fork } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
const [file, part, out, me] = process.argv.slice(2), [k, n] = part.split("/").map(Number), J = Math.max(1, cpus().length);
if (me === undefined) {
  const sum = { squares: 0, empty: 0, failed: [], byRegion: {}, bad: [] }, all = await Promise.all([...Array(J).keys()].map((i) => new Promise((done) => { let r = null; const p = fork(import.meta.filename, [file, part, out, String(i)]); p.on("message", (m) => { r = m; }); p.on("exit", (c) => done(r || { failed: [`worker ${i} ended with ${c}`] })); })));
  for (const r of all) { sum.squares += r.squares || 0; sum.empty += r.empty || 0; sum.failed.push(...r.failed); sum.bad.push(...(r.bad || [])); for (const [g, c] of Object.entries(r.byRegion || {})) for (const [q, v] of Object.entries(c)) (sum.byRegion[g] ??= {})[q] = (sum.byRegion[g][q] || 0) + v; }
  writeFileSync(out, JSON.stringify(sum)); console.log(sum.squares, "squares", sum.empty, "empty", sum.failed.length, "failed", JSON.stringify(sum.byRegion)); process.exit(sum.failed.length ? 1 : 0);
}
const web = new URL("../web/", import.meta.url), { configure, getTile } = await import(new URL("js/ext/game/detail/archive.js", web)), { audit } = await import(new URL("js/ext/game/world/typical.test.mjs", web));
configure({ base: web.href, search: "", host: "check", fetch: async (u, o) => { if (String(u).startsWith("file:")) return new Response(readFileSync(new URL(u))); const here = new URL(`dev/streets/${String(u).split("/").at(-1)}`, web), [, from, to] = o?.headers?.Range?.match(/(\d+)-(\d+)/) || []; if (to && existsSync(here)) { const n = to - from + 1, b = Buffer.alloc(n), f = openSync(here); readSync(f, b, 0, n, +from); closeSync(f); return new Response(b, { status: 206 }); } /* (an archive not uploaded yet) */ for (let i = 0; ; i++) { try { const r = await fetch(u, o); if (r.status < 500 || i > 4) return r; } catch (e) { if (i > 4) throw e; } await new Promise((s) => setTimeout(s, 1000 * 2 ** i)); } } });
const list = JSON.parse(readFileSync(file, "utf8")).filter((_, i) => i % n === k).filter((_, i) => i % J === +me), R = { squares: 0, empty: 0, failed: [], byRegion: {}, bad: [] };
for (const [x, y] of list) {
  try {
    const t = await getTile(x, y), rows = t ? [...t.buildings, ...t.buildings_ms] : []; R.squares++; if (!rows.length) { R.empty++; continue; }
    const a = t.buildings.length, [p, q] = t.ctx || [a, t.buildings_ms.length], own = (i) => (i < a ? i < p : i - a < q), c = audit(rows, t.roads, { look: t.look, region: t.region, own, bad: (what, i) => { if (R.bad.length < 40) R.bad.push([what, x, y, i, rows[i][2], rows[i][3]]); } }), s = (R.byRegion[t.region || "?"] ??= {});
    for (const [w, v] of Object.entries(c)) s[w] = (s[w] || 0) + v;
  } catch (e) { R.failed.push(`${x},${y}: ${String(e?.stack || e).slice(0, 300)}`); }
}
process.send(R, () => process.exit(0));
