// body.mjs ROOT OUT: the sample woman's body in its own pose, for the tools that dress it
import { readFileSync, writeFileSync } from "node:fs";
const [root, out, extra] = process.argv.slice(2), q = (n) => import(`${root}/web/js/ext/game/people/${n}.js`);
const { BODY, loadBody, shape, geometries } = await q("body"), { playerSpec } = await q("faces");
const D = await loadBody(BODY.map((n) => new Response(readFileSync(`${root}/web/assets/game/people/${n}`))));
const spec = { ...playerSpec("f", 1, "tee", "long"), wear: [], ...(extra ? JSON.parse(extra) : {}) }, B = shape(D, spec);
console.log(Object.keys(D).join(" "), D.nb, D.ne, D.src.length, D.index.length / 3, B.H, spec);
const a = { V: B.V, idx: D.index, src: D.src, uv: D.uv, ji: D.ji.subarray(0, D.nb * 4), jw: D.jw.subarray(0, D.nb * 4), headw: D.headw, uvh: D.uvh, scalp: D.scalp, fix: D.fix, fixj: D.fixj, fixb: D.fixb };
const m = { bones: D.bones, J: Object.fromEntries(Object.entries(B.J).map(([k, v]) => [k, v.toArray()])), pos: B.rig.pos.map((v) => v.toArray()), rot: B.rig.rot.map((v) => v.toArray()), H: B.H, a: {} }; let o = 0; const parts = [];
for (const [k, x] of Object.entries(a)) { m.a[k] = [x.constructor.name, o, x.length]; const b = Buffer.from(x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength)); parts.push(b); o += b.length; const p = -o & 7; parts.push(Buffer.alloc(p)); o += p; }
writeFileSync(out + ".json", JSON.stringify(m)); writeFileSync(out + ".bin", Buffer.concat(parts));
