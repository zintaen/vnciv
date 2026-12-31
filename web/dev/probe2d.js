// The 2D probe (dev only; the deploy drops web/dev/): samples what the atlas draws and hands it to the world's
// invariants in web/js/core/rules.js (the same rules the 3D probe calls). Loaded into a running atlas page:
//   const P = await import("./dev/probe2d.js"); await P.check({x, y, s, ms})
// puts the camera there (map units, css px per unit), records every figure drawn through the 2.5D seam for `ms`
// (twofive/hook.js setProbe: people, vehicles, boats, animals of every layer) and the static terrain stamps of one
// re-render (dev/sweep.js), and returns
//   offRoad   land vehicles (catalog domain "vehicle") farther from every road drawn at this zoom than its half width
//             + 2 css px: the hex roads of the classes the road layer draws (render/art/improvements.js), outside the
//             veiled middle of a role-play square, and that square's OpenStreetMap streets from the street zoom
//   overSea   land-based figures (vehicles, people, land animals) and terrain stamps whose ground point is over the sea
//             (render/art/water.js landAt: the smoothed shore and the islets' real outlines)
//   mix       the road vehicles drawn, by catalog id
//   habitat   figures standing on ground their catalog habitat.landcover leaves out (rules habitatOk): on a hex drawn as a
//             city tile (render/art/city.js cityArtAt, at zooms where city tiles are drawn, Rpx ≥ 26) a buffalo or a field hand;
//             catalog figures only (sheet kit: the sticker sheets' people are looks, not archetypes), life at places exempt
//   crowd     the most catalog figures (sheet kit) in one 32 css px cell of one frame (a herd drawn as a blob)
//   overWater people and land animals standing on a drawn river ribbon (1.5 css px inside its edge), not on a bridge (vehicles: offRoad)
//   onBuilt   people and land animals standing on a city-art block (render/art/city.js cityGroundAt 2)
//   boatsOnLand vessels neither over the sea or a water cell nor on a drawn river (its line, half its widest measured
//             water + 3 css px)
//   swarm     the most people in one 128 css px cell of one frame; people, peopleDens: people a frame, and per 100k css px²
//   beyondBorder figures and terrain stamps beyond the land border's line where the map clips the land to it (w.borderAt)
//   blurred   baked figures (the 2.5D layer's sprites) drawn more than 1.9 css px per cell px (a blurred block)
const A = globalThis.__app;
const imp = (p) => import(new URL(`js/${p}`, document.baseURI));
const [H, Rl, G, IMP, WT, MD, WI, RD, U, CA] = await Promise.all(["ext/twofive/hook.js", "core/rules.js", "ext/street/geom.js",
  "render/art/improvements.js", "render/art/water.js", "ext/twofive/models.js", "ext/world/index.js", "core/roads.js", "core/util.js", "render/art/city.js"].map(imp));
const raf = () => new Promise((r) => requestAnimationFrame(r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const realNow = performance.now.bind(performance);

let cat = null, blurred = 0; // blurred: baked figures drawn blown up (figures()) // model asset → catalog archetype (vehicle, vessel, person, animal)
async function catalog() {
  if (cat) return cat;
  cat = new Map();
  for (const d of ["vehicle", "vessel", "person", "animal", "flora", "prop", "building", "structure"]) {
    const j = await fetch(new URL(`data/catalog/${d}.json`, document.baseURI)).then((r) => r.json()).catch(() => null);
    for (const a of j?.archetypes || []) { const m = a.visual?.model; for (const n of [...(Array.isArray(m) ? m : [m]), a.visual?.lod_far]) if (n && !cat.has(n)) cat.set(n, a); } // (a rigged figure is drawn as its far LOD: life at places)
  }
  return cat;
}

const archOf = (C, m) => (m && C.get(m.fleet ? `veh_${m.fleet.replace("_ev", "")}` : m.asset)) || null; // (a vehicle of the street's own list, ext/street/fleet.js, by its kind)

let hexRoads = null; // per class: [{xy}] the drawn hex-road curves (street/geom.js roadLines: the mapped lines the layer draws)
async function roadsAt(Rpx, s) {
  if (!hexRoads) {
    const infra = await G.loadRoads(A);
    hexRoads = [0, 1].map((c) => G.roadLines(infra, c).map((pl) => ({ xy: Array.from(pl.xy) })));
  }
  const on = A.mapArt?.on?.roads !== false, { inter, major } = IMP.roadWidths(Rpx), out = [];
  if (on && Rpx >= IMP.ROAD_MIN_RPX) for (const r of hexRoads[0]) out.push({ ...r, hw: inter / 2 / s });
  if (on && Rpx >= IMP.MAJOR_MIN_RPX) for (const r of hexRoads[1]) out.push({ ...r, hw: major / 2 / s });
  return out;
}
function streetsOf(sc) {
  if (sc.state !== 2) return [];
  if (sc.probeRoads) return sc.probeRoads;
  const P = WI.toMap(sc.lon, sc.lat), u = (sc.box[2] - sc.box[0]) / (2 * (sc.doc.half_m + 150));
  return (sc.probeRoads = RD.decodeRoads(sc.doc).edges.map((e) => {
    const xy = [];
    for (let k = 0; k < e.pts.length; k += 2) xy.push(...P(e.pts[k], e.pts[k + 1]));
    return { xy, hw: (([16, 13, 11, 9, 6.5, 5, 3.5, 1.4][e.cls] ?? 6) / 2) * u };
  }));
}

/** Figures drawn through the 2.5D seam over `ms`: [{sheet, id, v, x, y, a (archetype or null)}] (map units). */
async function figures(ms, trace) {
  const C = await catalog(), out = [];
  const st2 = A.twofive?.stats;
  if (st2 && st2.mode === "models") st2.trace = [];
  let frameN = 0, go = true; // (t: the frame a figure was drawn in)
  const tick = () => { frameN++; if (go) requestAnimationFrame(tick); };
  H.setProbe((sheet, ctx, id, v, dx, dy, x, y, unit) => {
    const T = ctx.getTransform(), cam = A.cam, dpr = ctx.canvas.width / cam.w; // (ctx space → map units)
    const px = (T.a * x + T.c * y + T.e) / dpr, py = (T.b * x + T.d * y + T.f) / dpr;
    const [wx, wy] = cam.toWorld(px, py), m = MD.modelFor(sheet, id, v);
    const src = trace ? (new Error().stack.split("\n").slice(2).map((l) => { const m = l.match(/at (?:Object\.)?([\w$.]+) .*ext\/([a-z0-9]+\/[a-z0-9-]+)\.js/); return m && `${m[2]}:${m[1]}`; })
      .filter((f) => f && !/twofive\/hook|street\/atlas|people\/index:(qp|flush)/.test(f)).slice(0, 2).join("<") || "?") : undefined;
    out.push({ sheet, id, x: wx, y: wy, a: archOf(C, m), src, t: frameN, u: (unit * Math.hypot(T.a, T.b)) / dpr, unitKind: m?.unit });
  });
  // (baked figures: css px per cell px of every 9-argument drawImage from a big composite sheet, the 2.5D layer's
  // baked atlas or a figures' finer sheet (sprites-<ppm>.webp, picked by drawn size); past ~1.9 a cell reads as a
  // blurred block)
  const Pr = CanvasRenderingContext2D.prototype, di = Pr.drawImage;
  blurred = 0;
  Pr.drawImage = function (img, ...a) {
    if (a.length === 8 && img?.dataset?.composite && img.width >= 512 && this.canvas?.id === "map") { const T = this.getTransform(); if ((a[6] * Math.hypot(T.a, T.b) * A.cam.w) / this.canvas.width / a[2] > 1.9) blurred++; }
    return di.call(this, img, ...a);
  };
  requestAnimationFrame(tick);
  await sleep(ms);
  for (let i = 0; frameN < 4 && i < 75; i++) { A.requestDraw(); await sleep(200); } // (at least 4 frames: software GL drew ~1 a second)
  Pr.drawImage = di;
  go = false;
  H.setProbe(null);
  if (st2) { out.mTrace = st2.trace; st2.trace = null; }
  return out;
}

export async function check({ x, y, s, ms = 1200, glyphs = true, trace = false }) {
  const cam = A.cam;
  cam.stop?.();
  cam.scale = cam.clampScale ? cam.clampScale(s) : s;
  cam.x = x; cam.y = y;
  cam.clamp?.();
  A.requestDraw();
  for (let k = 0; k < 2; k++) await raf();
  await settled();
  if (cam.scale > 40 && A.atlas25d?.stats && A.twofive?.stats?.mode === "models") {
    await sleep(300); A.requestDraw(); await raf();
    for (const wt0 = realNow(); realNow() - wt0 < 60000 && !(A.atlas25d.stats.q > 0 && A.atlas25d.stats.alpha >= 0.8 * A.atlas25d.alphaOf(cam.scale) && !A.atlas25d.stats.queued && A.atlas25d.stats.tiles > 0); ) {
      A.requestDraw();
      await sleep(150);
    }
    await raf();
  }
  const Rpx = A.w.grid.R * cam.scale, w = A.w, land = (px, py) => WT.landAt(w, px, py);
  // (the figures and the ground they are judged on from one state of the land: the city art's layout follows the water and
  // the sites, render/art/city.js waterV, and the coast, the lakes and the sites arrive lazily; one arriving between the
  // frames and the reading put a figure that stood on a street onto a block, a different city each run)
  // (and the mapped shores, ext/world w.shoreWater, a tile of 32 map units at a time: which of the view's are drawn yet)
  const hw = cam.w / 2 / cam.scale, hh = cam.h / 2 / cam.scale;
  const shoreV = () => { let v = ""; if (w.shoreWater) for (let i = Math.floor((x - hw) / 32); i <= (x + hw) / 32; i++) for (let j = Math.floor((y - hh) / 32); j <= (y + hh) / 32; j++) v += w.shoreWater(i * 32 + 16, j * 32 + 16) === undefined ? 0 : 1; return v; };
  await roadsAt(Rpx, cam.scale); await A.loadData("infrastructure"); // (here once: below they answer at once, so the judging sees the state just drawn)
  const landV = () => `${!!w.riverWidths}${!!w.coastCells}${!!w.isletCells}${!!w.lakeAt}${w.sitesV || 0}|${w.coastV || 0}${shoreV()}`;
  for (let i = 0; i < 600 && !A.mapCurrent(); i++) await sleep(50);
  let F, v0;
  const still = async () => { for (let k = 0; k < 5; k++) { v0 = landV(); F = await figures(ms, trace); if (landV() === v0) break; await settled(); } };
  await still();
  // a finer sprite page loads the first time a figure needs it, and until it decodes its figures are drawn from a coarser
  // sheet, blown up: measure again until none is (up to 10 s), instead of trusting one fixed window (CI's slower runners)
  for (const t0 = realNow(); blurred && realNow() - t0 < 10000; ) await still(); // (that second look too: the shore arriving in it put walkers on water, Vũng Tàu)
  // (the city art's ground judged now, from the state the figures were drawn in: the awaits below (the roads, the
  // bridges) let a lazy chunk (the sites, the lakes) move the blocks, and a walker drawn on a street read as on a block,
  // Hà Nội s 14 on CI's first view, a different figure each run)
  const blockAt = new Map(CA.cityGroundAt ? F.map((f) => [f, CA.cityGroundAt(w, f.x, f.y, Rpx)]) : []);
  // (and the water likewise: a tile's mapped shore arriving meanwhile put walkers drawn on the land before it on water, Vũng Tàu)
  const wetAt = new Set(F.filter((f) => land(f.x, f.y) && WT.waterDrawnAt(w, f.x, f.y, cam.scale, -1.5 / cam.scale)));
  // roads drawn at this zoom: the hex roads (not where a square's veil covers them) and the square's streets
  const hex = await roadsAt(Rpx, cam.scale), S = A.streets, va = WI.veilAlpha(Rpx);
  const scs = S ? [...S.scenes.values()].filter((sc) => Rpx >= 110 && sc.state === 2) : [];
  const veiled = (px, py) => scs.some((sc) => va * S.edgeFade(sc, px, py) > 0.5);
  const streets = scs.flatMap(streetsOf), tol = 2 / cam.scale;
  const veh = F.filter((f) => f.a?.domain === "vehicle");
  const open = veh.filter((f) => !veiled(f.x, f.y)), inSq = veh.filter((f) => veiled(f.x, f.y));
  const offRoad = [...Rl.offRoad(open, [...hex, ...streets], tol), ...(streets.length ? Rl.offRoad(inSq, streets, tol) : [])]; // (under a veil with the square's streets not decoded yet: nothing to hold them to, not off-road; a d-null reading in a frozen-clock run)
  // land-based (by catalog class and lanes, no kind list): every catalog kind but vessels, water and air animals and the ones whose lanes are water or air
  const landBased = F.filter((f) => f.a && f.a.domain !== "vessel" && !(f.a.domain === "animal" && f.a.class !== "land")
    && !(f.a.motion?.lanes || []).every((l) => l === "river" || l === "sea" || l === "air") && f.sheet !== "w");
  const infra = await A.loadData("infrastructure"), road = IMP.roadGround(w, infra?.bridges); // (a vehicle on a real bridge is not at sea)
  const nearF = (px, py) => { for (let k = 0; k <= 8; k++) { const r = k ? 3 / cam.scale : 0, a = k * 0.785; if (land(px + r * Math.cos(a), py + r * Math.sin(a))) return true; } return false; };
  const sea = Rl.overSea(landBased, (px, py) => nearF(px, py) || road(px, py)); // (3 css px: a figure's ground point is its own)
  // on a drawn river: a land-based figure standing on a river ribbon the map draws (render/art/water.js waterDrawnAt, the
  // one predicate the layers use), not on a road or a bridge over it (loop 2D, owner 2026-12-03: a group burning incense
  // on the Hậu at Cần Thơ, life at places laid out at the figures' 134x)
  const br = IMP.BRIDGE_REACH * w.grid.R, onBridge = (px, py) => (infra?.bridges || []).some((q) => { const dx = q[2] - q[0], dy = q[3] - q[1], u = Math.max(0, Math.min(1, ((px - q[0]) * dx + (py - q[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - q[0] - u * dx, py - q[1] - u * dy) <= br; });
  // on a built block: people and land animals standing inside a city-art block (render/art/city.js cityGroundAt 2), not
  // on its streets, parks or squares (owner 2026-12-03: figures packed among and on Vũng Tàu's houses)
  const built = CA.cityGroundAt ? landBased.filter((f) => (f.a.domain === "person" || f.a.domain === "animal") && blockAt.get(f) === 2) : [];
  const river = landBased.filter((f) => (f.a.domain === "person" || f.a.domain === "animal") && wetAt.has(f) && !onBridge(f.x, f.y));
  // vessels on land (a catalog vessel, or a sheet's boat: models.js unit "len"; the ships, fishing boats and ferries of
  // ext/flows and ext/sacred are sheet stickers, no archetype): not over the sea, a lake's or the delta's water cells,
  // nor within a drawn river's half width + 3 css px of its line (world rivers, their measured widths: water2d; a sampan on the Hậu is on water)
  const boats = F.filter((f) => (f.a?.domain === "vessel" || f.unitKind === "len") && !WT.waterDrawnAt(w, f.x, f.y, cam.scale, 3 / cam.scale)).map((f) => ({ ...f, d: Infinity })); // (render/art/water.js: the one predicate the layers use)
  let stamps = [];
  if (glyphs) { // the terrain stamps of one re-render (dev/sweep.js), at their ground point
    const SW = await import(new URL("dev/sweep.js", document.baseURI));
    const fr = await SW.frame({ x, y, s, keepRecs: true });
    stamps = (fr.sprites || []).filter((q) => /^step:40:/.test(q.l) && !/:(pond|marsh|ice|cracks|coffee|meadow|pasture)$/.test(q.l))
      .map((q) => { const [wx, wy] = cam.toWorld((q.b[0] + q.b[2]) / 2, q.b[1] + 0.84 * (q.b[3] - q.b[1])); return { l: q.l, x: wx, y: wy, e: Math.max(4, 0.2 * (q.b[2] - q.b[0])) / cam.scale }; }); // (blocks: drawn to fit their patch)
  }
  // (a stamp's ground point is estimated from its box, and art is not centred in it: within 4 css px or a fifth of its
  // width of land counts as land)
  const seaStamps = stamps.filter((p) => Rl.overSea([p], (px, py) => { for (let k = 0; k <= 8; k++) { const r = k ? p.e : 0, a = k * 0.785; if (land(px + r * Math.cos(a), py + r * Math.sin(a))) return true; } return false; }).length);
  // beyond the land border's line (ext/islands2d/border.js w.borderAt, up close): figures and terrain stamps whose ground
  // point and every point within 3 css px (a stamp: its estimated ground point's slack) lie on the neighbour's side
  const bAt = w.borderAt, beyondAt = (p, e) => { for (let k = 0; k <= 8; k++) { const r = k ? e : 0, a = k * 0.785; if (bAt(p.x + r * Math.cos(a), p.y + r * Math.sin(a))) return false; } return true; };
  const beyond = bAt ? [...F.filter((f) => beyondAt(f, 3 / cam.scale)), ...stamps.filter((p) => beyondAt(p, p.e))] : [];
  // (place-bound life is exempt: a market's piglets or a street's vendors are its activity's members, picked by place,
  // core/life; each stands just below its "life" hit point on the people layer, by up to a figure's height)
  const P0 = A.people, hitsX = new Map(), fig = (await imp("core/scale.js")).symbolPxPerM(Rpx) * 2.5; // (css px: a figure's height and some)
  for (let k = 0, n = P0?.state?.hits || 0; k < n; k++) { const o = P0.at(k); if (o?.kind === "life") { const bx = Math.round(o.x * cam.scale / 4); (hitsX.get(bx) || hitsX.set(bx, []).get(bx)).push(o.y * cam.scale); } }
  const placeBound = (f) => { const bx = Math.round(f.x * cam.scale / 4), fy = f.y * cam.scale, r = f.a?.domain === "prop" ? Math.ceil(fig / 4) : 1; for (let b = bx - r; b <= bx + r; b++) for (const hy of hitsX.get(b) || []) if (fy - hy >= (r > 1 ? -fig : -2) && fy - hy <= fig) return true; return false; }; // (a place's props, a table or a stall, stand a little aside of its people)
  const habitat = Rpx >= 26 ? F.filter((f) => f.a && f.sheet === "kit" && CA.cityArtAt(w, f.x, f.y) && Rl.habitatOk({ id: f.a.id, cover: CA.CITY_COVER }, f.a) && !placeBound(f)) : [];
  // crowd: the most catalog figures (sheet kit) one frame stands in one 32 css px cell (a herd drawn as a blob)
  const cells = new Map(), t0 = F.find((f) => f.sheet === "kit")?.t;
  for (const f of F) if (f.sheet === "kit" && f.t === t0) { const k = `${Math.floor(f.x * cam.scale / 32)},${Math.floor(f.y * cam.scale / 32)}`; cells.set(k, (cells.get(k) || 0) + 1); }
  const crowd = Math.max(0, ...cells.values());
  // swarm: the most people (catalog domain person, every sheet) one frame stands in one 128 css px cell, and people a
  // frame per 100k css px² of the view (loop 2D, owner 2026-12-03: hundreds of figures packed between Vũng Tàu's houses,
  // rings of thirty a block wide at TP.HCM; the 32 px crowd cell missed them: a ring spreads)
  const pc = new Map(), t1 = F.find((f) => f.a?.domain === "person")?.t;
  let people = 0;
  for (const f of F) if (f.a?.domain === "person" && f.t === t1) { people++; const k = `${Math.floor(f.x * cam.scale / 128)},${Math.floor(f.y * cam.scale / 128)}`; pc.set(k, (pc.get(k) || 0) + 1); }
  // lifeTall: the tallest person or animal drawn on a model in metres (unit m), css px (its true height × its drawn px per
  // metre; 1.7 m without one; models mode: a 1.7 m person at the px per metre the 2.5D layer draws it at), and tilt: the 2.5D world's height px per metre here (0 off the band): a figure against the
  // houses beside it (zoom brief: giants as tall as a house in TP.HCM's streets at s 160)
  let lifeTall = 0, lifeTallAt = null;
  for (const f of F) if ((f.a?.domain === "person" || f.a?.domain === "animal") && f.unitKind === "m" && f.u * (f.a.visual?.scale?.true_m?.[1] || 1.7) > lifeTall) { lifeTall = f.u * (f.a.visual?.scale?.true_m?.[1] || 1.7); lifeTallAt = `${f.sheet}:${f.id}`; }
  const st2 = A.twofive?.stats;
  if (st2 && st2.mode === "models") { // (models mode: the size the 2.5D layer draws each figure at, its trace: [sheet, id, px per m, carrier px, w, len, unit, h])
    let tr = F.mTrace;
    if (!tr?.length) {
      st2.trace = [];
      for (let i = 0; i < 2; i++) { A.requestDraw(); await raf(); }
      tr = st2.trace;
      st2.trace = null;
    }
    lifeTall = 0; lifeTallAt = null; // (what the hook was handed is the 2D law; the layer draws its own size)
    const C = await catalog();
    for (const e of tr || []) if (e[6] === "m" && !(e[3] > 0)) { const d = archOf(C, MD.modelFor(e[0], e[1], 0))?.domain; if ((d === "person" || d === "animal") && e[2] * 1.7 > lifeTall) { lifeTall = e[2] * 1.7; lifeTallAt = `${e[0]}:${e[1]}`; } } // (a 1.7 m person at the px per metre it is drawn at: an umbrella or a hat above the head is not the figure's size)
  }
  const tilt = (A.atlas25d?.stats?.q || 0) * cam.scale / 200;
  const swarm = Math.max(0, ...pc.values()), peopleDens = +((people * 1e5) / (cam.w * cam.h)).toFixed(1);
  // buildings and structures: never above their true size (bigTrue: drawn height ÷ true height, the worst; lawBuild: one
  // drawn on the figures' size law at all). A unit "h" figure's unit is its drawn height (twofive/models.js)
  let bigTrue = 0, lawBuild = 0, buildings = 0, bigTrueAt = null;
  for (const f of F) if (f.a && (f.a.domain === "building" || f.a.domain === "structure")) {
    if (f.unitKind !== "h") { lawBuild++; continue; }
    buildings++;
    const th = f.a.visual?.scale?.true_m?.[1], k = th > 0 ? f.u / ((th * cam.scale) / 200) : 0;
    if (k > bigTrue) { bigTrue = k; bigTrueAt = { id: f.a.id, sheet: f.sheet, x: +f.x.toFixed(1), y: +f.y.toFixed(1) }; }
  }
  const mix = {};
  for (const f of veh) mix[f.a.id] = (mix[f.a.id] || 0) + 1;
  // the mix against the catalog's national shares (kinds with no share are "unexpected"), and the headways along each
  // drawn hex road (one frame: each vehicle at its arc length on the nearest road; cv ≈ 0 is a conveyor)
  const shares = {};
  for (const a of (await catalog()).values()) if (a.domain === "vehicle" && a.share > 0) shares[a.id] = a.share;
  const fit = Rl.mixFit(mix, shares);
  const one = veh.filter((f) => f.t === veh[0]?.t), along = new Map();
  for (const f of one) {
    let best = Infinity, bi = -1, bs = 0;
    hex.forEach((r, i) => { let acc = 0; for (let k = 0; k + 3 < r.xy.length; k += 2) { const ax = r.xy[k], ay = r.xy[k + 1], dx = r.xy[k + 2] - ax, dy = r.xy[k + 3] - ay, L = Math.hypot(dx, dy) || 1e-9, u = Math.max(0, Math.min(1, ((f.x - ax) * dx + (f.y - ay) * dy) / (L * L))), d = Math.hypot(f.x - ax - u * dx, f.y - ay - u * dy); if (d < best) { best = d; bi = i; bs = acc + u * L; } acc += L; } });
    if (bi >= 0 && best < 3 / cam.scale + 1) (along.get(bi) || along.set(bi, []).get(bi)).push(bs);
  }
  const cvs = [];
  for (const l of along.values()) { if (l.length < 6) continue; l.sort((a, b) => a - b); const sp = Rl.spacing(l.slice(1).map((v, i) => v - l[i])); cvs.push(sp.cv); }
  const cv = cvs.length ? cvs.reduce((a, b) => a + b, 0) / cvs.length : null;
  const brief = (l) => l.slice(0, 8).map((f) => ({ id: f.a?.id ?? f.l ?? f.id, ...(f.src ? { src: f.src } : {}), x: +f.x.toFixed(1), y: +f.y.toFixed(1), ...(f.d != null ? { d: +(f.d * cam.scale).toFixed(1) } : {}) }));
  return {
    Rpx: +Rpx.toFixed(1),
    figures: F.length,
    vehicles: veh.length,
    cars: F.filter((f) => f.a?.domain === "vehicle" && f.t === t0).length, // (in one frame, whatever the frame rate)
    offRoad: offRoad.length,
    offRoadAt: brief(offRoad),
    blurred,
    bigTrue: +bigTrue.toFixed(2),
    bigTrueAt,
    lawBuild,
    buildings,
    crowd,
    swarm,
    people,
    peopleDens,
    lifeTall: +lifeTall.toFixed(1),
    lifeTallAt,
    tilt: +tilt.toFixed(3),
    habitat: habitat.length,
    habitatAt: brief(habitat),
    overSea: sea.length,
    overSeaAt: brief(sea),
    overWater: river.length,
    overWaterAt: brief(river),
    onBuilt: built.length,
    onBuiltAt: brief(built),
    boatsOnLand: boats.length,
    boatsOnLandAt: brief(boats),
    stamps: stamps.length,
    stampsOverSea: seaStamps.length,
    beyondBorder: beyond.length,
    beyondBorderAt: brief(beyond),
    stampsOverSeaAt: brief(seaStamps),
    mix,
    kinds: Object.keys(mix).length,
    kl: +fit.kl.toFixed(3),
    unexpected: fit.unexpected,
    headwayCv: cv && +cv.toFixed(2),
    ...(trace ? {
      perSrc: F.filter((f) => f.t === F[0]?.t).reduce((o, f) => ((o[f.src] = (o[f.src] || 0) + 1), o), {}),
      bySrc: [...offRoad, ...sea, ...habitat, ...river, ...built].reduce((o, f) => ((o[`${f.src} ${f.d != null ? 'off' : habitat.includes(f) ? 'habitat' : 'sea'}`] = (o[`${f.src} ${f.d != null ? 'off' : habitat.includes(f) ? 'habitat' : 'sea'}`] || 0) + 1), o), {}),
    } : {}),
  };
}

/**
 * Sizes through a zoom gesture (core/rules.js scaleContinuity): puts the camera at {x, y, s}, then zooms in with a
 * wheel (how "wheel": three notches), a trackpad pinch stream (how "trackpad": many small ctrlKey deltas, then momentum),
 * a pan (how "drag": a mouse drag; how "scroll": a trackpad's two-finger scroll; their views at rest along the path) or a
 * two-finger pinch (how "pinch": synthetic touch pointers on the map canvas) or a Mac trackpad pinch (how "macpinch":
 * ctrlKey wheel events at ~60 Hz). Also the figures drawn each gesture frame against the view at rest (rules countKept). The cached map's symbol-scale stamps
 * (icons, upright art past GROW_RPX: main.js drawSymbols) are followed too.
 * Every figure any layer hands the 2.5D seam (twofive/hook.js: the one place each layer's size reaches the models and
 * the baked sprites) is followed from frame to frame (same kind, nearest on the ground, unambiguous) with the size it
 * is drawn at (css px). → {frames, followed, bad: [violations]}
 */
/** Wait until the figures drawn a frame stop changing: the figure count of 4 frames within 2% of the last such sample,
 *  twice running (plans and models that load late on a slow machine: a fixed wait left the country's plan out of a
 *  gesture's first frames on CI and in it at rest, read as 14 people "lost"; software GL drew 0 figures in a fixed
 *  window right after a jump, so a size-law or a population check read nothing), and no fetch in flight (CI has no tile
 *  archives: the country's plan for a new view is read from the tiles CDN through the test server, and a count steady
 *  while that read was on its way let a pinch start before its 14 people came: lost through the gesture, there at rest),
 *  or until maxMs. */
const inflight = new Set(); // start times (realNow) of fetches still on their way
const busy = () => { const t = realNow(); for (const s of inflight) if (t - s < 8000) return true; return false; }; // (a fetch open over 8 s, a stream or a stalled read, no longer holds a view: it made every settle wait its whole maxMs and a CI shard ran past its time)
const fetch0 = window.fetch;
window.fetch = function (...a) { const k = realNow() + Math.random() * 1e-6; inflight.add(k); return fetch0.apply(this, a).finally(() => inflight.delete(k)); };
export async function settled(maxMs = 20000) {
  // (realNow: a check may hold performance.now while it waits)
  const cv = document.getElementById("map"), fr = () => new Promise((r) => requestAnimationFrame(() => r()));
  const t0 = realNow();
  for (; realNow() - t0 < maxMs && busy(); ) await sleep(50);
  let last = -1, calm = 0, zeroCalm = 0;
  for (; realNow() - t0 < maxMs; ) {
    let n = 0;
    H.setProbe((sh, ctx) => { if (ctx.canvas === cv) n++; });
    for (let j = 0; j < 2; j++) { A.requestDraw(); await fr(); }
    H.setProbe(null);
    calm = !busy() && !A.people?.state.life?.planning && n > 0 && last >= 0 && Math.abs(n - last) <= Math.max(2, 0.02 * Math.max(n, last)) ? calm + 1 : 0; // (a view with none drawn yet is not at rest: a slow machine's first frames after a jump draw nothing)
    if (calm >= 2) return true;
    zeroCalm = !busy() && n === 0 && A.mapCurrent() && realNow() - t0 >= 4000 ? zeroCalm + 1 : 0;
    if (zeroCalm >= 2) return true;
    last = n;
    await sleep(150);
  }
  return false;
}

export async function zoomCheck({ x, y, s, how = "wheel", ms = 2500, countKept = true }) {
  const cam = A.cam, cv = document.getElementById("map");
  const frame = () => new Promise((res) => requestAnimationFrame(() => res()));
  cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();
  for (let k = 0; k < 2; k++) await frame();
  await settled();
  for (let i = 0; i < 600 && !A.mapCurrent(); i++) await sleep(50); // (its symbols are the cached map's: on a slow machine that one was still without its last data, 18 of them for 70)
  await settled();
  const Cat = await catalog(), dom = new Map();
  const domOf = (k) => { let d = dom.get(k); if (d === undefined) { const [sh, id, v] = k.split(":"), m = MD.modelFor(sh, id, +v || 0); dom.set(k, (d = archOf(Cat, m)?.domain || "other")); } return d; };
  const tally = (list) => { const o = {}; for (const q of list) if (!q.k.startsWith("sym")) { const k = domOf(q.k); o[k] = (o[k] || 0) + 1; } return o; };
  // the same view at rest (cam at x, y, scale sc): each kind's figures a frame, over 4 frames
  const restAt = async (rx, ry, sc) => {
    cam.stop?.(); cam.scale = sc; cam.x = rx; cam.y = ry; A.requestDraw();
    await frame();
    await settled(8000);
    const got = [];
    let cur2 = null;
    H.setProbe((sh, ctx, id, v) => { if (ctx.canvas === cv) (cur2 ||= []).push({ k: `${sh}:${id}:${v}` }); });
    for (let j = 0; j < 4; j++) { A.requestDraw(); await frame(); if (cur2) got.push(tally(cur2)); cur2 = null; } // (asked: a held clock asks for none)
    H.setProbe(null);
    const c = {};
    for (const g of got) for (const [k, n] of Object.entries(g)) c[k] = (c[k] || 0) + n / got.length;
    return c;
  };
  // a pan (a mouse drag of DRAG css px to the left): its views at rest along the path are taken before it, once the
  // ground there has loaded (taken after it, ground the pan uncovered and still loading read as figures lost)
  const pan = how === "drag" || how === "scroll", DRAG = 300, pre = [];
  const clk = { pn: performance.now, dn: Date.now };
  // one held clock for the gesture and the views at rest it is held against (the movers' own clocks read performance.now,
  // the hour and the 2.5D square's sim Date.now): the figures in view then differ only by the zoom or the place, not by
  // where the platoons drove meanwhile (a pan: from before its views at rest)
  const hold = () => { const T = performance.now(), D = Date.now(); performance.now = () => T; Date.now = () => D; };
  if (pan) hold();
  if (pan) {
    for (let k = 0; k <= 2; k++) pre.push({ s: 1 + k / 2, c: await restAt(x + (DRAG / s) * (k / 2), y, s) }); // (3 views: CI's time, 5 took 75 s a pan in models)
    cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();
    await frame();
    await settled(8000);
  }
  const frames = [];
  let cur = null;
  H.setProbe((sheet, ctx, id, v, dx, dy, px, py, unit) => {
    if (ctx.canvas !== cv) return;
    const T = ctx.getTransform(), d = cv.width / cam.w, sx = (T.a * px + T.c * py + T.e) / d, sy = (T.b * px + T.d * py + T.f) / d;
    const [wx, wy] = cam.toWorld(sx, sy);
    (cur ||= { s: cam.scale, f: [] }).f.push({ k: `${sheet}:${id}:${v}`, x: wx, y: wy, u: (unit * Math.hypot(T.a, T.b)) / d * (ctx.globalAlpha > 0 ? 1 : 0) });
  });
  // the cached map's art: its symbol-scale stamps drawn live (main.js drawSymbols: followed like the figures), and the
  // bitmap itself (its blit scale this frame: what the world-scale art shows through the gesture)
  globalThis.__mapDebug ??= {}; A.invalidate?.(); // (the stamps name their layer)
  let symL = null, symCv = new Map(), nSym = 0;
  const Pr = CanvasRenderingContext2D.prototype, di = Pr.drawImage;
  Pr.drawImage = function (img, ...a) {
    if (this.canvas === cv && a.length === 4) {
      if (A.mapSymbols() !== symL) { symL = A.mapSymbols(); symCv = new Map(symL.map((q) => [q.spr.canvas, `sym:${q.tag}:${q.spr.x0},${q.spr.y0}`])); nSym = Math.max(nSym, symL.length); }
      if (symCv.has(img)) { // (one key a picture, by its layer and its box, whatever the size bucket: a clump that fades in where a single tree stood, at a new level of the art, is no jump)
        const [ex, ey, ew, eh] = a, d = cv.width / cam.w, [wx, wy] = cam.toWorld((ex + ew / 2) / d, (ey + eh) / d);
        (cur ||= { s: cam.scale, f: [] }).f.push({ k: symCv.get(img), x: wx, y: wy, u: eh / d });
      }
    }
    return di.call(this, img, ...a);
  };
  let go = true, phase = 0; // 0 before the gesture, 1 during it, 2 after it (settled)
  const tick = () => { if (cur) { cur.ph = phase; cur.at = [cam.x, cam.y]; frames.push(cur); } cur = null; if (go) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  for (let k = 0; k < 2; k++) await frame();
  // macpinch (countKept): one fixed clock for the gesture and the views at rest it is held against (the movers' own
  // clocks read performance.now, the hour and the 2.5D square's sim Date.now): the figures in view then differ only by
  // the zoom, not by where the platoons drove meanwhile; one wheel event per frame (a fixed frame count)
  if (how === "macpinch") hold();
  phase = 1;
  const r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  if (how === "wheel") {
    for (let k = 0; k < 3; k++) { cv.dispatchEvent(new WheelEvent("wheel", { deltaY: -60, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await sleep(40); }
  } else if (how === "macpinch") { // a Mac trackpad pinch: ctrlKey wheel events, small deltas, one per frame for 60 frames
    for (let k = 0; k < 60; k++) { cv.dispatchEvent(new WheelEvent("wheel", { deltaY: -3, ctrlKey: true, deltaMode: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await frame(); }
  } else if (how === "trackpad") { // a Mac trackpad pinch (ctrlKey: a plain scroll pans): many small deltas, then momentum dying out, then stop
    for (let k = 0; k < 24; k++) { cv.dispatchEvent(new WheelEvent("wheel", { deltaY: -4 - (k % 3), ctrlKey: true, deltaMode: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await sleep(16); }
    for (let d = 6; d > 0.3; d *= 0.86) { cv.dispatchEvent(new WheelEvent("wheel", { deltaY: -d, ctrlKey: true, deltaMode: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await sleep(16); }
  } else if (how === "scroll") { // a trackpad's two-finger scroll to the right: DRAG css px of small deltas, one a frame (it pans)
    for (let k = 0; k < 24; k++) { cv.dispatchEvent(new WheelEvent("wheel", { deltaX: DRAG / 24, deltaMode: 0, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await frame(); }
  } else if (how === "drag") { // a mouse drag: 300 css px to the left over 24 moves, then release
    const ev = (type, dx) => cv.dispatchEvent(new PointerEvent(type, { pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: cx + dx, clientY: cy, bubbles: true, cancelable: true }));
    ev("pointerdown", 0);
    for (let k = 1; k <= 24; k++) { ev("pointermove", (-DRAG / 24) * k); await frame(); }
    ev("pointerup", -DRAG);
  } else {
    const ev = (type, id, dx) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: id === 1, clientX: cx + dx, clientY: cy, bubbles: true, cancelable: true }));
    ev("pointerdown", 1, -40); ev("pointerdown", 2, 40);
    for (let k = 1; k <= 12; k++) { ev("pointermove", 1, -40 - 5 * k); ev("pointermove", 2, 40 + 5 * k); await sleep(35); }
    ev("pointerup", 1, -100); ev("pointerup", 2, 100);
  }
  await sleep(150);
  phase = 2.5; // (the settle: its frames count as neither)
  // (until the camera has come to rest, up to 15 s)
  for (let i = 0, sc = -1, calm = 0; calm < 3 && i < 150; i++) { await sleep(100); calm = cam.scale === sc && !cam.moving && !cam.zoomTarget ? calm + 1 : 0; sc = cam.scale; } // (rounds: the clock may be held)
  phase = 2;
  const sEnd = cam.scale; // (where the gesture took the camera, once at rest: the views at rest below move it again)
  const nf = frames.length, wantRest = pan || how === "macpinch" ? 10 : 15;
  let fTot = frames.reduce((a, f) => a + f.f.length, 0);
  for (let i = 0; (frames.length - nf < wantRest || (!(pan || how === "macpinch") && frames.length - nf < 40 && fTot < 3000)) && i < 600; i++) { const prev = frames.length; A.requestDraw(); await frame(); if (frames.length > prev) fTot += frames.at(-1).f.length; }
  go = false;
  H.setProbe(null);
  Pr.drawImage = di;
  // the figures of each kind (not the cached map's stamps) each gesture frame, against the same view at rest at five
  // of its scales (a buffalo hidden while the gesture runs: its kind drops to 0)
  // (by catalog domain: a kind's poses come and go with its animation, a buffalo grazing or walking)
  // (a pan: each frame keyed by how far along its path it is, 1 + t)
  const end = [cam.x, cam.y], len = Math.hypot(end[0] - x, end[1] - y) || 1;
  const along = (f) => 1 + Math.max(0, Math.min(1, ((f.at[0] - x) * (end[0] - x) + (f.at[1] - y) * (end[1] - y)) / len ** 2));
  const during = frames.filter((f) => f.ph === 1).map((f) => ({ s: pan ? along(f) : f.s, c: tally(f.f) }));
  const before = {}; // (the figures of each kind a frame just before the gesture: against the views at rest taken after it)
  { const B = frames.filter((f) => f.ph === 0); for (const f of B) for (const [k, n] of Object.entries(tally(f.f))) before[k] = Math.round((before[k] || 0) + n / B.length); }
  const still = pan ? pre : [];
  if (countKept && during.length && !pan) {
    const z0 = during[0].s, z1 = during.at(-1).s;
    for (let k = 0; k <= 4; k++) { const sc = z0 * (z1 / z0) ** (k / 4); still.push({ s: sc, c: await restAt(x, y, sc) }); }
  }
  performance.now = clk.pn; Date.now = clk.dn;
  const kinds = new Set([...during, ...still].flatMap((f) => Object.keys(f.c))), kept = [];
  for (const k of kinds) {
    for (const v of Rl.countKept(during.map((f) => ({ s: f.s, n: f.c[k] || 0 })), still.map((r) => ({ s: r.s, n: r.c[k] || 0 })), 0.2, 3)) kept.push({ kind: k, ...v });
  }
  // the share of the gesture's frames in which some kind fell outside its rest counts (a kind hidden while the gesture
  // runs: most of them; the animation's own coming and going: a few)
  const lostShare = during.length ? new Set(kept.map((q) => q.i)).size / during.length : 0;
  // follow each figure: the same kind nearest on the ground in the next frame, within a fifth of its size, unambiguous
  let followed = 0;
  const pairs = [];
  for (let i = 1; i < frames.length; i++) {
    const A0 = frames[i - 1], B0 = frames[i], by = new Map(), byB = new Map();
    for (const f of A0.f) (by.get(f.k) || by.set(f.k, []).get(f.k)).push(f);
    for (const f of B0.f) (byB.get(f.k) || byB.set(f.k, []).get(f.k)).push(f);
    const sz = {}, sa = {}, at = {};
    B0.f.forEach((b, j) => {
      let best = null, d1 = Infinity, d2 = Infinity;
      for (const a of by.get(b.k) || []) { const d = Math.hypot(a.x - b.x, a.y - b.y); if (d < d1) { d2 = d1; d1 = d; best = a; } else if (d < d2) d2 = d; }
      const tol = ((b.k.startsWith("sym") ? 0.05 : 0.2) * b.u) / B0.s; // (icons stand close in a city: a tight match)
      if (!best || d1 > tol || d2 < 3 * d1 + 1e-9 && d2 < 2 * tol) return;
      // both ways: b is also the nearest of its kind to best in this frame (a figure hidden by the declutter in one frame
      // left its neighbour of another scale passing for it: the country's far houses stand closer than a pixel)
      for (const c of byB.get(b.k)) if (c !== b && Math.hypot(c.x - best.x, c.y - best.y) < d1) return;
      sa[j] = best.u; sz[j] = b.u; at[j] = b; followed++;
    });
    pairs.push({ s: A0.s, sizes: sa }, { s: B0.s, sizes: sz, at });
  }
  const bad = [];
  for (let i = 0; i < pairs.length; i += 2) for (const v of Rl.scaleContinuity([pairs[i], pairs[i + 1]])) bad.push({ k: pairs[i + 1].at[v.id].k, x: +pairs[i + 1].at[v.id].x.toFixed(1), y: +pairs[i + 1].at[v.id].y.toFixed(1), frame: (i >> 1) + 1, s: +pairs[i + 1].s.toFixed(3), why: v.why, from: +v.from.toFixed(2), to: +v.to.toFixed(2) });
  return { frames: frames.length, s0: s, s1: +sEnd.toFixed(3), followed, symbols: nSym, nBad: bad.length, bad: bad.slice(0, 8),
    still: still.map((r) => [+r.s.toFixed(2), Math.round(Object.values(r.c).reduce((a, b) => a + b, 0))]),  nLost: kept.length, lostShare: +lostShare.toFixed(3), lost: kept.slice(0, 5), before,
    stillBy: still.map((r) => Object.fromEntries(Object.entries(r.c).map(([k, n]) => [k, Math.round(n)]))), duringBy: during.filter((_, i) => i % 6 === 0).map((f) => [+f.s.toFixed(2), f.c]) };
}

/**
 * The figures' size law (core/scale.js, the catalog's scale.symbol_px_by_zoom): at each zoom of `zooms` over (x, y),
 * every figure handed to the 2.5D seam, by the layer that drew it (people, life at places, hexlife, street, regions,
 * wildlife, livelihood, sacred, flora, the 2.5D square traffic), as css px per true metre (models.js unit "m": a metre;
 * "moto": a 1.9 m motorbike; "len" / "h" / "dim": the model's own length / height / largest side, catalog true_m).
 * Movers on a carrier (vehicles on their lanes, boats on their rivers, the square traffic) are checked against the law
 * fitted to it (core/scale.js carrierFit) and core/rules.js vehicleFitsLane. → [{s, Rpx, want, layers: {layer: [min, max]
 * free figures' drawn ÷ law}, n, bound, offFit, overLane}]; buildings and plants (unit "h") keep their own rule.
 */
export async function sizeLaw({ x, y, zooms }) {
  const cam = A.cam, cv = document.getElementById("map"), SC = await imp("core/scale.js"), out = [];
  const layerOf = () => new Error().stack.split("\n").slice(2).map((l) => (l.match(/ext\/([a-z0-9]+\/[a-z0-9-]+)\.js/) || [])[1]).find((f) => f && !/^(twofive|nature)\/|street\/atlas|regions\/sprites|wildlife\/sprites/.test(f))?.split("/")[0] || "?";
  for (const s of zooms) {
    cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();
    for (let k = 0; k < 2; k++) await raf();
    await settled();
    const by = {}, st = A.twofive?.stats;
    if (!st) { out.push({ s, error: "no 2.5D layer" }); continue; }
    // (the size each figure is drawn at, as the seam reports it, by the layer whose draw led there)
    let n0 = 0;
    st.trace = [];
    H.setProbe((sh, ctx, id, v) => { const md = MD.modelFor(sh, id, v); if (md && md.unit !== "h") { const l = ctx.canvas === cv ? layerOf() : "offscreen"; (by[l] ||= { at: [] }).at.push(n0++); } });
    await sleep(500);
    for (let i = 0; !n0 && i < 75; i++) { A.requestDraw(); await sleep(200); } // (until a frame has drawn figures: software GL drew ~1 a second)
    H.setProbe(null);
    const tr = st.trace;
    st.trace = null;
    const Rpx = A.w.grid.R * cam.scale, want = SC.symbolPxPerM(Rpx), law = want * MD.BOOST.m, layers = {};
    let n = 0;
    const idx = new Map();
    for (const [l, o] of Object.entries(by)) for (const i of o.at) idx.set(i, l);
    // (seam calls and trace entries pair one to one for figures; the square traffic traces on its own, "sim")
    const per = {}, bound = [];
    let off = 0, j = 0;
    for (const e of tr) {
      const l = e[0] === "sim" ? "sim" : idx.get(j++) ?? "?";
      if (e[6] === "true") { n++; continue; } // (a structure, a stall, a pole at its true size: off the law, twofive/run.js)
      const cap = SC.FIGURE_MAX_PX / Math.max(1, e[5] || 0), lawU = SC.uprightFit(law, [e[4], e[7] || 0, e[5]]); // (no figure longer than FIGURE_MAX_PX; an upright one at most UPRIGHT_MAX_M tall on the law)
      if (e[3] > 0) { // a mover on a carrier: the law fitted to it (carrierFit), and it fits
        bound.push({ w: e[2] * e[4], carrier: e[3] });
        if (Math.abs(e[2] / Math.min(cap, SC.carrierFit(lawU, e[4], e[3])) - 1) > 0.02) off++;
      } else (per[l] ||= []).push(e[2] / Math.min(lawU, cap) * law);
      n++;
    }
    for (const [l, a] of Object.entries(per)) { a.sort((p, q) => p - q); layers[l] = [+(a[0] / law).toFixed(3), +(a.at(-1) / law).toFixed(3)]; }
    const fit = Rl.vehicleFitsLane(bound);
    out.push({ s, Rpx, want: +want.toFixed(3), layers, n, bound: bound.length, offFit: off, overLane: fit.length });
  }
  return out;
}

/**
 * Through a gesture (how "wheel": `steps` notches 250 ms apart; "pinch": a two-finger pinch), per frame and per layer:
 *   anchorDrift  css px between where a figure stands (its ground anchor through the live camera) and where the map under
 *                it shows that ground point (the cached map's blit this frame: cam at the blit vs cam at the figure)
 *   setChurn     per layer, the share of its figures that appeared or went since the last frame (a figure: its kind, within
 *                4 css px of where it stood on the ground), at each notch and while it settles, leaving out what the
 *                view's edge took or brought: zooming in about a point should only add
 * → {frames, drift: {max, p99}, churn: {layer: {in, out, n, ev, peak}}} (in, out: shares of the figures a 60 Hz frame; n: figures a
 *   frame; ev: figures that came or went in all; peak: the most of one drawn frame, frames of 20 figures or more)
 */
export async function gestureChurn({ x, y, s, how = "wheel", steps = 4, ms = 2500 }) {
  const cam = A.cam, cv = document.getElementById("map");
  cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();
  for (let k = 0; k < 2; k++) await raf();
  await settled();
  const layerOf = () => new Error().stack.split("\n").slice(2).map((l) => (l.match(/ext\/([a-z0-9]+\/[a-z0-9-]+)\.js:(\d+)/) || []).slice(1, 3).join(":")).find((f) => f && !/^(twofive|street\/atlas|people\/index:39\d|regions\/sprites|wildlife\/sprites)/.test(f)) || "?";
  const frames = [];
  let cur = null, blitCam = null;
  const Pr = CanvasRenderingContext2D.prototype, di = Pr.drawImage;
  // (the cached map's blit this frame: drawn 1:1 (2 args) at rest and while panning, scaled (4 args) through a zoom; a frame
  // without one has no pairing: the last frame's camera made a pinch read 95 px of drift that was not on screen)
  Pr.drawImage = function (img, ...a) { if (this.canvas === cv && (a.length === 2 || a.length === 4) && img.width > cv.width / 2) blitCam = [cam.x, cam.y, cam.scale]; return di.call(this, img, ...a); };
  H.setProbe((sheet, ctx, id, v, dx, dy, px, py) => {
    if (ctx.canvas !== cv) return;
    const T = ctx.getTransform(), d = cv.width / cam.w, sx = (T.a * px + T.c * py + T.e) / d, sy = (T.b * px + T.d * py + T.f) / d, [wx, wy] = cam.toWorld(sx, sy);
    let drift = NaN;
    if (blitCam) { const [bx, by, bs] = blitCam, mx = cam.w / 2 + (wx - bx) * bs, my = cam.h / 2 + (wy - by) * bs; drift = Math.hypot(mx - sx, my - sy); }
    (cur ||= { s: cam.scale, v: cam.view(), t: performance.now(), f: [] }).f.push({ k: `${sheet}:${id}`, l: layerOf(), wx, wy, drift });
  });
  let go = true;
  const tick = () => { if (cur) frames.push(cur); cur = null; blitCam = null; if (go) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  await sleep(400);
  const r = cv.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  if (how === "rest") { /* (the same frames with no gesture: what the layers churn by their own motion) */ }
  else if (how === "wheel") for (let k = 0; k < steps; k++) { cv.dispatchEvent(new WheelEvent("wheel", { deltaY: -60, clientX: cx, clientY: cy, bubbles: true, cancelable: true })); await sleep(250); }
  else {
    const ev = (type, id, dx) => cv.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", isPrimary: id === 1, clientX: cx + dx, clientY: cy, bubbles: true, cancelable: true }));
    ev("pointerdown", 1, -40); ev("pointerdown", 2, 40);
    for (let k = 1; k <= 12; k++) { ev("pointermove", 1, -40 - 5 * k); ev("pointermove", 2, 40 + 5 * k); await sleep(35); }
    ev("pointerup", 1, -100); ev("pointerup", 2, 100);
  }
  await sleep(ms);
  for (let i = 0; frames.length < 6 && i < 75; i++) { A.requestDraw(); await sleep(200); } // (at least 6 drawn frames: software GL drew ~1 a second)
  go = false; H.setProbe(null); Pr.drawImage = di;
  const ds = frames.flatMap((f) => f.f.map((q) => q.drift)).filter((d) => d === d).sort((a, b) => a - b), churn = {};
  // (one figure is the same kind of one layer within TOL css px of where it stood the frame before, on the ground, plus
  // what the fastest mover covers in that time (VMAX hex radii a second: ext/street's expressway traffic): a walker that
  // moved is not churn, one that went is; a figure the zoom took off the screen, or brought onto it, is not)
  const TOL = 4, VMAX = 1, inView = (v, q, m) => q.wx > v.x0 + m && q.wx < v.x1 - m && q.wy > v.y0 + m && q.wy < v.y1 - m;
  for (let i = 1; i < frames.length; i++) {
    const F0 = frames[i - 1], F1 = frames[i], tol = TOL / Math.min(F0.s, F1.s) + VMAX * A.w.grid.R * (F1.t - F0.t) / 1000, grid = new Map(), cell = (x, y) => `${Math.floor(x / tol)},${Math.floor(y / tol)}`;
    for (const q of F0.f) { const c = cell(q.wx, q.wy); (grid.get(c) || grid.set(c, []).get(c)).push(q); }
    const used = new Set(), nb = {}, ev = {};
    const o = (l) => (churn[l] ||= { in: 0, out: 0, n: 0, peak: 0 });
    for (const q of F1.f) {
      nb[q.l] = (nb[q.l] || 0) + 1;
      let hit = null;
      for (let dx = -1; dx <= 1 && !hit; dx++) for (let dy = -1; dy <= 1 && !hit; dy++) for (const p of grid.get(`${Math.floor(q.wx / tol) + dx},${Math.floor(q.wy / tol) + dy}`) || []) if (!used.has(p) && p.k === q.k && p.l === q.l && Math.hypot(p.wx - q.wx, p.wy - q.wy) <= tol) { hit = p; break; }
      if (hit) used.add(hit);
      else if (inView(F0.v, q, 8 / F0.s)) { const c = o(q.l); c.in++; ev[q.l] = (ev[q.l] || 0) + 1; (c.kinds ||= {})[q.k] = (c.kinds[q.k] || 0) + 1; }
    }
    for (const p of F0.f) if (!used.has(p) && inView(F1.v, p, 8 / F1.s)) { const c = o(p.l); c.out++; ev[p.l] = (ev[p.l] || 0) + 1; (c.kinds ||= {})[p.k] = (c.kinds[p.k] || 0) + 1; }
    for (const [l, n] of Object.entries(nb)) { const c = o(l); c.n += n; if (n >= 20) c.peak = Math.max(c.peak, (ev[l] || 0) / n); }
  }
  // (shares per 60 Hz frame: what came or went in all ÷ the figures drawn ÷ the 1/60 s frames the run took, so a slow
  // machine's longer frames, each a bigger step of the zoom, read the same as a fast one's)
  const T60 = Math.max(1, ((frames.at(-1)?.t ?? 0) - (frames[0]?.t ?? 0)) / (1000 / 60)), NF = Math.max(1, frames.length - 1);
  for (const o of Object.values(churn)) { o.ev = o.in + o.out; const nm = Math.max(1, o.n / NF); o.in = +(o.in / nm / T60).toFixed(3); o.out = +(o.out / nm / T60).toFixed(3); o.peak = +o.peak.toFixed(3); o.n = Math.round(nm); o.kinds = Object.entries(o.kinds || {}).sort((p, q) => q[1] - p[1]).slice(0, 6); }
  return { frames: frames.length, drift: { max: +(ds.at(-1) || 0).toFixed(2), p99: +(ds[Math.floor(ds.length * 0.99)] || 0).toFixed(2) }, churn };
}

/**
 * The share of the view a static layer's strokes cover (default the canals and streams, ext/sacred "sacred-waterways"):
 * the map re-renders once at (x, y, s) while every stroke that layer draws is drawn again, opaque, on a blank canvas of
 * the cache's size. → {cover (0..1 of the cache's pixels), strokes}
 */
export async function strokeCover({ x, y, s, layer = "sacred-waterways" }) {
  const cam = A.cam, D = (globalThis.__mapDebug ??= { layer: null, rec: null });
  cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();
  for (let k = 0; k < 2; k++) await raf();
  for (let i = 0; i < 300 && (busy() || !A.mapCurrent()); i++) await sleep(50);
  let off = null, n = 0;
  const Pr = CanvasRenderingContext2D.prototype, st = Pr.stroke;
  Pr.stroke = function (...a) {
    if (D.layer === layer && this.canvas.width > 200) {
      if (!off || off.canvas.width !== this.canvas.width || off.canvas.height !== this.canvas.height) { const c = document.createElement("canvas"); c.width = this.canvas.width; c.height = this.canvas.height; off = c.getContext("2d"); }
      off.setTransform(this.getTransform()); off.lineWidth = this.lineWidth; off.lineCap = this.lineCap; off.lineJoin = this.lineJoin; off.strokeStyle = "#000";
      st.apply(off, a); n++;
    }
    return st.apply(this, a);
  };
  A.invalidate();
  await raf();
  for (let i = 0; i < 300 && !A.mapCurrent(); i++) await sleep(50);
  if (!n) for (let i = 0; i < 30 && !n; i++) { A.invalidate(); await raf(); await sleep(100); }
  Pr.stroke = st;
  if (!off) return { cover: 0, strokes: 0 };
  const d = off.getImageData(0, 0, off.canvas.width, off.canvas.height).data;
  let k = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 64) k++;
  return { cover: +(k / (d.length / 4)).toFixed(4), strokes: n };
}

/** The islets the map draws from their OpenStreetMap outline (ext/islands2d) in view at (x, y, s) that are not land by
 *  render/art/water.js landAt at a point inside them (loop 2D r3: 37 of Lan Hạ's 132 a sea-filled ring, coast.js took
 *  only the islands whose hexes were in the coast's band before Cát Bà's box grew it). → {n, unfilled, at} */
export async function islets({ x, y, s }) {
  const cam = A.cam;
  cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();
  for (let k = 0; k < 2; k++) await raf();
  for (let i = 0; i < 300 && (busy() || (A.w.coastV || 0) < 2 || !A.w.isletCells || !A.mapCurrent()); i++) await sleep(50);
  const w = A.w, d = await A.loadData("islands2d"), q = d.q || 20, hw = cam.w / 2 / s, hh = cam.h / 2 / s, at = [];
  let n = 0;
  for (const o of d.islands) {
    const xs = [], ys = [];
    for (let k = 0, px = 0, py = 0; k < o.p.length; k += 2) { px += o.p[k]; py += o.p[k + 1]; xs.push(px / q); ys.push(py / q); }
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    if (x1 < x - hw || x0 > x + hw || y1 < y - hh || y0 > y + hh || (x1 - x0) * s < 6) continue; // (6 css px wide and up)
    const my = (y0 + y1) / 2, X = []; // (inside: the middle of the first span of the ring's middle row)
    for (let k = 0, j = xs.length - 1; k < xs.length; j = k++) if ((ys[k] > my) !== (ys[j] > my)) X.push(((xs[j] - xs[k]) * (my - ys[k])) / (ys[j] - ys[k]) + xs[k]);
    if (X.length < 2) continue;
    X.sort((a, b) => a - b);
    n++;
    const mx = (X[0] + X[1]) / 2;
    if (!WT.landAt(w, mx, my)) at.push([+mx.toFixed(1), +my.toFixed(1)]);
  }
  return { n, unfilled: at.length, at: at.slice(0, 8) };
}

/** What the land border's layer (ext/islands2d/border.js) paints over the sea at (x, y, s): screen points every 24 css px
 *  over water (landAt) in its band of hexes, drawn with the layer and without it; notSea counts those it changes (loop 2D
 *  r3: it painted the neighbour's ground over Móng Cái's and Hà Tiên's bays in its hexes' shapes). → {n, notSea, at} */
export async function borderSea({ x, y, s }) {
  const cam = A.cam;
  cam.stop?.(); cam.scale = s; cam.x = x; cam.y = y; A.requestDraw();
  // (each grab once the cached map is the one for this view and layers, not after a fixed time: on CI's software GL a
  // slow first render was grabbed half drawn, the sea dark, and read as 17 of 453 points the band changed)
  const current = async () => { await sleep(100); for (let i = 0; i < 600 && !A.mapCurrent(); i++) await sleep(50); await settled(8000); };
  await current();
  // (the true land cover is part of what the band paints, and comes over the network: judged before it, the forest and rice the
  // band laid over Móng Cái's sea and lakes went unseen; cover: it was there)
  const TR = await import("../js/render/art/terrain.js"), covered = () => TR.landCovers(cam.view(), A.w.grid.R * s);
  if (A.w.grid.R * s >= 200) for (let i = 0; i < 1200 && !covered(); i++) await sleep(50);
  const cover = covered(); await current();
  // (one held clock for both grabs, the frames' too: what moves over the sea, the weather's rain streaks at Hà Tiên, the boats, stands
  // where it stood, so only the band can differ; CI's software GL read 3 of 125 streak points as the band's, #179)
  const pn = performance.now, T = pn.call(performance), dn = Date.now, D = Date.now(), raf = window.requestAnimationFrame; let run = 0;
  performance.now = () => T + run; Date.now = () => D + run; window.requestAnimationFrame = (cb) => raf((_) => cb(T + run)); // (the frame's own time too: app.motion steps by it)
  for (let i = 0; i < 3; i++) { A.requestDraw(); await new Promise((r) => raf(() => r())); } // (the last step to the held time lands before the first grab)
  const w = A.w, cv = document.getElementById("map"), k = cv.width / cam.w, pts = [];
  for (let sy = 60; sy < cam.h - 20; sy += 24) for (let sx = 12; sx < cam.w; sx += 24) {
    const [mx, my] = cam.toWorld(sx, sy), c = w.grid.cellAt(mx, my);
    if (c >= 0 && w.borderBand?.[c] && !WT.landAt(w, mx, my)) pts.push([sx, sy]);
  }
  const sc = Object.assign(document.createElement("canvas"), { width: cv.width, height: cv.height }).getContext("2d", { willReadFrequently: true }); // (read back from a copy: the map's own canvas warns on a second read)
  const grab = () => { sc.clearRect(0, 0, cv.width, cv.height); sc.drawImage(cv, 0, 0); const d = sc.getImageData(0, 0, cv.width, cv.height).data; return pts.map(([sx, sy]) => { const i = (Math.round(sy * k) * cv.width + Math.round(sx * k)) * 4; return [d[i], d[i + 1], d[i + 2]]; }); };
  const L = A.staticLayers().find((l) => l.id === "border2d"), { draw, sig } = L, differ = (p, q) => pts.map((_, j) => j).filter((j) => Math.abs(p[j][0] - q[j][0]) + Math.abs(p[j][1] - q[j][1]) + Math.abs(p[j][2] - q[j][2]) > 30);
  // (the clock runs while the map draws itself anew, or its cross-fade would never end and the grab be of the middle of one; then back to the held time)
  const drawn = async () => { A.requestDraw(); await new Promise((r) => raf(() => r())); for (let i = 0; i < 600 && !A.mapCurrent(); i++) { run += 50; A.requestDraw(); await sleep(50); } run = 0; for (let i = 0; i < 2; i++) { A.requestDraw(); await new Promise((r) => raf(() => r())); } return grab(); };
  // (with the band, without it, with it again: what differs between the two with it came in meanwhile, a shoreline's square or
  // a model on a slow machine, and says nothing of the band: once more till the map stands still, the few that never do left out)
  let on = grab(), off, turns = 0, late;
  do {
    if (turns) { await sleep(1500); on = await drawn(); }
    L.draw = () => {}; L.sig = () => `off${turns}`; off = await drawn(); // (a name a turn: the map keeps its last pictures by it)
    L.draw = draw; L.sig = sig; const again = await drawn(); late = differ(on, again);
  } while (late.length > 0.02 * pts.length && ++turns < 4);
  performance.now = pn; Date.now = dn; window.requestAnimationFrame = raf; A.requestDraw();
  const at = differ(on, off).filter((j) => !late.includes(j)).map((j) => [...pts[j], ...on[j], ...off[j]]);
  return { n: pts.length - late.length, notSea: at.length, late: late.length, turns, cover, at: at.slice(0, 8) };
}
