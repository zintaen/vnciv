// Seed parity, the browser half (dev only; the deploy drops web/dev/; the pure half: web/js/core/parity.test.mjs).
// One run of core's shared traffic sim per scene and page: a second viewer who opens the scene here is the reference, and each view may draw only a subset of it, by its own zoom / range rule:
//   const P = await import("./dev/parity.js");
//   await P.map2d({scene, t})   the atlas at street zoom over the scene square, Date.now held at t (Unix s): the map's
//                               sim handle (worker) against the reference (same ids, kinds, places), and what the 2.5D
//                               layer drew this frame (stats.trace kinds; in models mode also each model's place)
//                               against the reference's agents its rule shows (ext/world showAt, edgeFade, in view)
//   await P.game3d({t})         the role-play (#game=<scene>): live.js's sim handle against the reference; the agents
//                               the world draws are its agents within DRAW_R of the player
// → {n, miss (reference agents the view lacks), extra (view agents core never made), kind (same id, another kind),
//    far (same id, farther than tol m), …}.
const imp = (p) => import(new URL(`js/${p}`, document.baseURI));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const raf = () => new Promise((r) => requestAnimationFrame(r));

const refs = new Map(); // scene → a second viewer of its run
export async function ref(scene, t) {
  const [SC, L, U] = await Promise.all(["core/simclient.js", "core/life.js", "core/util.js"].map(imp)), [doc, vehmix] = await Promise.all([`core/roads/${scene}`, "vehmix"].map((n) => fetch(new URL(`data/${n}.json`, document.baseURI)).then((r) => r.json())));
  const sim = refs.get(scene) || refs.set(scene, SC.createSharedSim({ scene, doc, half: doc.half_m, tourist: scene === "hn", region: L.vehRegionAt(vehmix, ...U.lonLatToMap(doc.origin.lon, doc.origin.lat)) })).get(scene);
  while (!(sim.advance(t) && [null, t].includes(sim.at()))) await sleep(50);
  return sim.agents.map((a) => ({ id: a.id, kind: a.kind, x: a.x, y: a.y, alpha: a.alpha, svc: a.svc }));
}

/** View agents against reference agents (scene metres), matched by id. */
export function compare(view, R, tol = 0.05, near = null) {
  const by = new Map(R.map((a) => [a.id, a])), out = { n: view.length, ref: R.length, miss: 0, extra: 0, kind: 0, far: 0, farNear: 0, at: [] };
  const seen = new Set();
  for (const a of view) {
    const r = by.get(a.id);
    seen.add(a.id);
    if (!r) { out.extra++; out.at.push(["extra", a.id, a.kind]); continue; }
    if (r.kind !== a.kind) { out.kind++; out.at.push(["kind", a.id, r.kind, a.kind]); }
    const d = Math.hypot(r.x - a.x, r.y - a.y);
    if (d > tol) { if (near && near(r)) out.farNear++; else { out.far++; out.at.push(["far", a.id, +d.toFixed(2)]); } }
  }
  for (const r of R) if (!seen.has(r.id)) out.miss++;
  out.at = out.at.slice(0, 6);
  return out;
}

const tally = (list) => { const o = {}; for (const k of list) o[k] = (o[k] || 0) + 1; return o; };

export async function map2d({ scene, t, rpx = 420 }) {
  const A = globalThis.__app, S = A.streets, cam = A.cam;
  await S.ready;
  Date.now = () => t * 1000;
  const sc = S.scenes.get(scene), b = sc.box;
  cam.stop?.(); cam.scale = rpx / A.w.grid.R; cam.x = (b[0] + b[2]) / 2; cam.y = (b[1] + b[3]) / 2; cam.clamp?.(); A.requestDraw();
  const t0 = performance.now();
  // (the reply for t itself: until then the handle holds the last one, for the time before)
  while (performance.now() - t0 < 120000 && !(sc.state === 2 && sc.art && sc.sim?.advance(t, 50) && [null, t].includes(sc.sim.at?.() ?? null))) { A.requestDraw(); await sleep(100); }
  await sleep(300); // (every reply since asks for t)
  if (!sc.sim) return { error: `no sim for ${scene}`, state: sc.state };
  const R = await ref(scene, t), V = sc.sim.agents.map((a) => ({ id: a.id, kind: a.kind, x: a.x, y: a.y }));
  // models mode: the 2.5D layer takes the square's vehicles over once their models are in (twofive/run.js owns)
  for (let k = 0; k < 120 && A.twofive?.stats?.mode === "models" && !A.twofive.owns(sc); k++) { A.requestDraw(); await sleep(250); }
  const out = { sim: compare(V, R), mode: A.twofive?.stats?.mode, owns: !!A.twofive?.owns?.(sc) };
  // the agents the map's rule shows (alpha × showAt, in view): ext/world's flat vehicles draw all of them, the 2.5D
  // layer those also not faded out at the square's edge (run.js)
  const Af = sc.art.aff, v = cam.view(), r = A.w.grid.R * cam.scale, want = [];
  let flat = 0;
  for (const a of R) {
    const sa = a.alpha * S.showAt(r, a.id);
    if (sa <= 0.02) continue;
    const x = Af[0] * a.x + Af[1] * a.y + Af[4], y = Af[2] * a.x + Af[3] * a.y + Af[5];
    if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
    flat++;
    if (sa * S.edgeFade(sc, x, y) > 0.02) want.push({ ...a, mx: x, my: y });
  }
  if (!out.owns) { // ext/world's flat vehicles: one frame's count against the rule's
    await raf(); A.requestDraw(); await raf(); await raf();
    Object.assign(out, { flat: S.shown, shown: flat });
  }
  // one frame's draws of the 2.5D layer: the sim kinds it traced, and (models) the place of each vehicle model put
  const st = A.twofive?.stats, L = A.twofive?.layer, VEH = (await imp("ext/street/mix.js")).VEH, { modelFor } = await imp("ext/street/fleet.js"), named = (a) => `st_${modelFor(VEH[a.kind].id, a.id, a.svc)}`, puts = [];
  if (st && out.owns) {
    const put = L?.put;
    // one frame (traffic animates every frame: two rafs could hold two draws), and only the square sim's models (a put
    // right after its "sim" trace entry: run.js's other figures, the hex roads' vehicles, use st_ models too)
    if (put) L.put = function (asset, lvl, x, y, ...rest) { const e = st.trace?.at(-1); if (lvl === 3 && /^st_/.test(asset) && e?.[0] === "sim" && !e.put) { e.put = 1; puts.push({ asset, x, y }); } return put.call(this, asset, lvl, x, y, ...rest); };
    let tr = null, dec = 0;
    for (let k = 0; k < 20 && !(tr && tr.some((e) => e[0] === "sim")); k++) { await raf(); st.trace = []; st.declined = 0; puts.length = 0; A.requestDraw(); await raf(); tr = st.trace; dec = st.declined; }
    st.trace = null;
    if (put) L.put = put;
    const drawn = tally((tr || []).filter((e) => e[0] === "sim").map((e) => e[1])), exp = tally(want.map((a) => VEH[a.kind].id));
    out.drawn = Object.values(drawn).reduce((p, q) => p + q, 0); out.shown = want.length; out.declined = dec;
    out.overKind = Object.entries(drawn).filter(([k, n]) => n > (exp[k] || 0)).map(([k, n]) => [k, n, exp[k] || 0]);
    if (puts.length) { // each model at a shown agent that has this very model in the street list (map units: within 0.5 m)
      const tol = 0.5 * Math.hypot(Af[0], Af[2]);
      out.models = puts.length;
      const off = puts.filter((p) => !want.some((a) => named(a) === p.asset && Math.hypot(a.mx - p.x, a.my - p.y) < tol));
      out.modelsOff = off.length;
      const m = Math.hypot(Af[0], Af[2]); // (map units per metre)
      out.offAt = off.slice(0, 4).map((p) => { let d1 = Infinity, d2 = Infinity, k2 = null; for (const a of R) { const x = Af[0] * a.x + Af[1] * a.y + Af[4], y = Af[2] * a.x + Af[3] * a.y + Af[5], d = Math.hypot(x - p.x, y - p.y) / m; if (named(a) === p.asset) d1 = Math.min(d1, d); if (d < d2) { d2 = d; k2 = VEH[a.kind].id; } } return [p.asset, +d1.toFixed(2), k2, +d2.toFixed(2)]; });
    }
  }
  return out;
}

export async function game3d({ t, settle = 400 }) {
  const G = globalThis.__game, live = G.live;
  window.dispatchEvent(new Event("blur")); // (no 3D SwiftShader draws competing with the worker sim step)
  try { return await game3dAt(G, live, t, settle); } finally { window.dispatchEvent(new Event("focus")); }
}
async function game3dAt(G, live, t, settle) {
  Date.now = () => t * 1000;
  const t0 = performance.now();
  while (performance.now() - t0 < 120000 && !(live.sim && live.sim.advance(t, 50) && [null, t].includes(live.sim.at?.() ?? null))) await sleep(100); // (the reply for t itself: map2d)
  await sleep(settle);
  live.sim?.advance(t, 50);
  if (!live.sim) return { error: "no sim" };
  const R = await ref(G.cityId, t), px = G.px, py = G.py, DRAW_R = G.phone ? 260 : 450;
  const V = live.sim.agents.map((a) => ({ id: a.id, kind: a.kind, x: a.x, y: a.y }));
  // (a different place within 60 m of the player is counted apart)
  const near = (a) => Math.hypot(a.x - px, a.y - py) < 60;
  const drawn = V.filter((a) => Math.abs(a.x - px) < DRAW_R && Math.abs(a.y - py) < DRAW_R);
  return { all: compare(V, R, 0.05, near), drawn: compare(drawn, R, 0.05, near), player: [Math.round(px), Math.round(py)] };
}
