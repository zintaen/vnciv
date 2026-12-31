// pose.mjs ROOT OUT: how she stands (the still pose of move.js): every bone's turn and place against the mesh's own pose, and the skin there
import { readFileSync, writeFileSync } from "node:fs";
const [root, out] = process.argv.slice(2), q = (n) => import(`${root}/web/js/ext/game/people/${n}.js`), A = `${root}/web/assets/game/people/`;
const [{ loadBody, BODY }, { kept }, { Mover, loadMoves }] = await Promise.all([q("body"), q("keep"), q("move")]);
const D = await loadBody(BODY.map((n) => new Response(readFileSync(A + n)))), W = await loadMoves(new Response(readFileSync(A + "moves.bin.gz"))), made = await kept(new Response(readFileSync(A + "near-w24.gz")));
const m = new Mover(D, W, made.body, { bones: null, phase: 0.3 }); for (let t = 0; t < 240; t++) m.update(1 / 60, 0);
const B = JSON.parse(readFileSync("g/body.json")), b = readFileSync("g/body.bin"), [, o, n] = B.a.V, V = new Float32Array(b.buffer.slice(b.byteOffset + o, b.byteOffset + o + n * 4));
const X = m.skin(V, D.ji.subarray(0, D.nb * 4), D.jw.subarray(0, D.nb * 4), null, new Float32Array(D.nb * 3), [D.fix, D.fixj, D.fixb]), R = made.body.rig;
writeFileSync(out, JSON.stringify({ X: [...X], pos: m.pos.toArray(), M: m.W.map((w, i) => ({ q: w.clone().multiply(R.rot[i].clone().invert()).toArray(), p: m.P[i].toArray(), o: R.pos[i].toArray() })), bend: [...m.bends()] })); console.log("ok", m.pos.toArray(), D.bones.length);
