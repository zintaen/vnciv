// The world core in the 2D atlas (web/js/core/): app.places (the place registry both views resolve ids with) and the
// streets with their shared traffic.
// Streets at the closest zooms: the world core's OpenStreetMap road graph (web/data/core/roads/<scene>.json, the same
// graph the role-play drives on) inside the 65 role-play scene squares, drawn into the cached map from hex radius
// MIN_RPX: every street, alley and footway at its class width, one-way streets with a centre arrow, mapped traffic
// lights. Outside the squares the national hex roads (layers/) stay the map's roads. Files load when a square first
// comes into view at that zoom (index.json first, ~5 kB).
import { t } from "../../i18n.js";
import { decodeRoads } from "../../core/roads.js";
import { createSharedSim, setSimWorker } from "../../core/simclient.js";
import { hash01 } from "../../core/util.js";
import { createPlaces } from "../../core/places.js";
import { lonLatToMap, EARTH_KM } from "../../core/util.js";

// the shared traffic sim runs in a module worker (an entry module starts it: tools/build.py gives entries worker URLs)
setSimWorker(() => new Worker(new URL("../../core/simworker.js", import.meta.url), { type: "module" }));

const MIN_RPX = 110; // hex radius css px (≈ 45 m per css px)
const M_PER_UNIT = 200; // world.json: 1 map unit = 0.2 km
// by class 0 motorway/trunk … 4 residential, 5 pedestrian, 6 service/alley, 7 footway/path/steps: width (m), colours
const STYLE = [
  { w: 16, fill: "#f2c66d", edge: "#a77b2c" }, { w: 13, fill: "#f6dc94", edge: "#a98a4a" },
  { w: 11, fill: "#fbf0c8", edge: "#a99a74" }, { w: 9, fill: "#ffffff", edge: "#9d9486" },
  { w: 6.5, fill: "#ffffff", edge: "#a7a092" }, { w: 5, fill: "#ece6f2", edge: "#a99fb4" },
  { w: 3.5, fill: "#f7f5f0", edge: "#b3ac9f" }, { w: 1.4, fill: "#c46a5a", edge: null },
];
const ORDER = [7, 6, 5, 4, 3, 2, 1, 0];
const SIM_RPX = 160, FULL_RPX = 400;
// Inside the scene squares the illustrative city tile art (render/art, z 60) fades under a land-coloured veil from
// VEIL_RPX0 to VEIL_RPX1 (owner decision 2026-11-30), so the real streets and the shared traffic read cleanly; the
// veil's edge is feathered over the last FEATHER m (no hard border, no pop: its alpha follows the settled zoom in 0.05 steps).
const VEIL_RPX0 = 110, VEIL_RPX1 = 170, VEIL = "#ddd5c3", VEIL_MAX = 0.94, FEATHER = 160; // m
export const veilAlpha = (Rpx) => { const u = Math.max(0, Math.min(1, (Rpx - VEIL_RPX0) / (VEIL_RPX1 - VEIL_RPX0))); return Math.round(u * u * (3 - 2 * u) * 20) / 20; }; // the shared traffic shows from here, every vehicle from FULL_RPX (a sample before)
const SIZE = { bike: [1.9, 0.8], car: [4.5, 1.8], big: [11, 2.5] }; // m
const PAINT = { bike: ["#2f3a4f", "#7d3c98", "#c0392b", "#3b4f74"], car: ["#f4f1e8", "#c0392b", "#2e86c1", "#6b6357", "#e6b422"], big: ["#2f7f8f", "#f4f1e8"] };

/** Local metres (x east, y north of lon0/lat0) → map units, through lon/lat and the map's projection. */
export function toMap(lon0, lat0) {
  const ky = (EARTH_KM * 1000 * Math.PI) / 180, kx = ky * Math.cos((lat0 * Math.PI) / 180);
  return (x, y) => lonLatToMap(lon0 + x / kx, lat0 + y / ky);
}

const SERVICE_RPX = 220, FOOT_RPX = 450; // hex radius css px
const TILE = 2.5; // map units (500 m): the streets are stroked per tile, so a close view strokes only what it shows
/** A decoded scene → {tiles [{x, y, paths [Path2D per class]}], arrows [[x, y, angle]], lights [[x, y]]} in map units
 *  (an edge goes to the tile of its first point; a view takes the tiles around it with a one-tile margin). */
// A traffic light as the map draws it: a dark disc with a red dot, d device px across (cached by size).
const lightSprites = new Map();
function lightSprite(d) {
  d = Math.max(2, Math.min(64, d));
  let c = lightSprites.get(d);
  if (!c) {
    c = document.createElement("canvas"); c.width = c.height = d;
    const x = c.getContext("2d");
    x.fillStyle = "#2a2a2a"; x.beginPath(); x.arc(d / 2, d / 2, d / 2, 0, 7); x.fill();
    x.fillStyle = "#e3483c"; x.beginPath(); x.arc(d / 2, d / 2, (d / 2) * (0.5 / 0.9), 0, 7); x.fill();
    lightSprites.set(d, c);
  }
  return c;
}
// The drawn lines are simplified to SIMPLIFY_M (Douglas–Peucker; at the closest zoom 1 m ≈ 0.2 css px, so 2.5 m stays
// under a pixel): fewer segments to rasterise, the same picture. (The data and the drive graph keep their 1 m.)
const SIMPLIFY_M = 2.5;
function simplify(pts, eps) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [i, j] = st.pop(), [ax, ay] = pts[i], [bx, by] = pts[j], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
    let m = -1, dm = eps;
    for (let k = i + 1; k < j; k++) { const d = L ? Math.abs(dx * (ay - pts[k][1]) - dy * (ax - pts[k][0])) / L : Math.hypot(pts[k][0] - ax, pts[k][1] - ay); if (d > dm) { dm = d; m = k; } }
    if (m > 0) { keep[m] = 1; st.push([i, m], [m, j]); }
  }
  return pts.filter((_, k) => keep[k]);
}
function prepare(sc, g) {
  const P = toMap(sc.lon, sc.lat), groups = new Map(), arrows = [], lights = [];
  for (const e of g.edges) {
    const q = e.pts, a = P(q[0], q[1]), tx = Math.floor(a[0] / TILE), ty = Math.floor(a[1] / TILE), key = (tx * 100000 + ty) * 8 + e.cls;
    (groups.get(key) || groups.set(key, { tx, ty, cls: e.cls, edges: [] }).get(key)).edges.push(e);
    if (e.oneway && e.len > 40 && e.cls <= 6) {
      const m = Math.floor(q.length / 4) * 2, u = P(q[m - 2] ?? q[0], q[m - 1] ?? q[1]), v = P(q[m], q[m + 1]);
      const ang = Math.atan2(v[1] - u[1], v[0] - u[0]) + (e.oneway < 0 ? Math.PI : 0);
      arrows.push([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, ang]);
    }
  }
  // per tile and class, edges that meet end to end are chained into one sub-path: far fewer line caps to rasterise
  // (the round caps were most of the cost at the closest zoom), the same picture
  const tiles = new Map();
  for (const gr of groups.values()) {
    const tk = gr.tx * 100000 + gr.ty;
    let tl = tiles.get(tk);
    if (!tl) tiles.set(tk, (tl = { x: gr.tx * TILE, y: gr.ty * TILE, paths: STYLE.map(() => new Path2D()) }));
    const at = new Map(), used = new Set();
    for (const e of gr.edges) for (const n of [e.a, e.b]) (at.get(n) || at.set(n, []).get(n)).push(e);
    const next = (n) => at.get(n)?.find((x) => !used.has(x));
    const ptsOf = (e, fwd) => { const out = []; for (let i = 0; i < e.pts.length; i += 2) out.push([e.pts[i], e.pts[i + 1]]); return fwd ? out : out.reverse(); };
    for (const e0 of gr.edges) {
      if (used.has(e0)) continue;
      used.add(e0);
      let line = ptsOf(e0, true);
      for (let end = e0.b, e; (e = next(end));) { used.add(e); const fwd = e.a === end; line = line.concat(ptsOf(e, fwd).slice(1)); end = fwd ? e.b : e.a; }
      for (let end = e0.a, e; (e = next(end));) { used.add(e); const fwd = e.b === end; line = ptsOf(e, fwd).slice(0, -1).concat(line); end = fwd ? e.a : e.b; }
      line = simplify(line, SIMPLIFY_M);
      const p = tl.paths[gr.cls], a = P(...line[0]);
      p.moveTo(a[0], a[1]);
      for (let i = 1; i < line.length; i++) { const b = P(...line[i]); p.lineTo(b[0], b[1]); }
    }
  }
  for (const n of g.nodes) if (n.ctrl === "traffic_signals") lights.push(P(n.x, n.y));
  // an affine fit of toMap over the square (map = A·[x, y] + b; < 1 cm off within 3 km): for the moving vehicles
  const o = P(0, 0), ex = P(1000, 0), ny = P(0, 1000);
  const aff = [(ex[0] - o[0]) / 1000, (ny[0] - o[0]) / 1000, (ex[1] - o[1]) / 1000, (ny[1] - o[1]) / 1000, o[0], o[1]];
  return { tiles: [...tiles.values()], arrows, lights, aff };
}

export async function install(app) {
  // one registry of places for both views (ids as the role-play's passport and journal store them)
  app.places = createPlaces((file) => (/^[a-z0-9_-]+$/.test(file) ? app.loadData(file) : fetch(new URL(`data/${file}.json`, document.baseURI)).then((r) => (r.ok ? r.json() : null))));
  let on = true, index = null, ver = 0;
  const base = new URL("data/core/roads/", document.baseURI);
  const scenes = new Map(); // id → {id, lon, lat, box, state: 0 idle | 1 loading | 2 ready | 3 missing, art}
  const ready = fetch(new URL("index.json", base)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
    index = d;
    for (const [id, s] of Object.entries(d?.scenes || {})) {
      const P = toMap(s.lon, s.lat), h = s.half_m + 150, a = P(-h, h), b = P(h, -h);
      const ring = (m) => [P(-m, m), P(m, m), P(m, -m), P(-m, -m)]; // the square (inset by FEATHER steps for the veil)
      scenes.set(id, { id, lon: s.lon, lat: s.lat, rings: [0, 1, 2, 3].map((k) => ring(h - (k * FEATHER) / 3)), box: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], state: 0, art: null });
    }
    app.requestDraw?.();
  });
  function load(sc) {
    sc.state = 1;
    fetch(new URL(`${encodeURIComponent(sc.id)}.json`, base)).then((r) => (r.ok ? r.json() : null)).then((doc) => {
      if (!doc) { sc.state = 3; return; }
      sc.art = prepare(sc, decodeRoads(doc));
      sc.doc = doc;
      sc.state = 2; ver++;
      app.requestDraw?.();
    }).catch(() => { sc.state = 0; }); // offline: ask again next time it is in view
  }

  app.registerStaticLayer({
    id: "streets", z: 61, minRpx: MIN_RPX, // (above the city tiles, z 60: the veil covers them inside the squares)
    visible: () => on && !!index,
    sig: () => `${ver}`, // (the cache re-renders whenever the zoom settles: the veil follows o.Rpx there)
    draw(ctx, vp, w, o) {
      const s = vp.s, k = s / M_PER_UNIT; // css px per metre
      const va = veilAlpha(o.Rpx) * VEIL_MAX;
      // streets here are at most a few px wide: butt caps and bevel joins look the same as round ones at that size
      // (a chain ends on the centre of the street it meets, which covers it) and rasterise far faster
      ctx.lineCap = "butt"; ctx.lineJoin = "bevel";
      for (const sc of scenes.values()) {
        const b = sc.box;
        if (b[2] < vp.x0 || b[0] > vp.x1 || b[3] < vp.y0 || b[1] > vp.y1) continue;
        if (sc.state === 0) load(sc);
        if (sc.state !== 2) continue;
        if (va > 0) { // four nested squares at a quarter of the alpha each: full inside, feathered at the edge
          ctx.fillStyle = VEIL;
          ctx.globalAlpha = 1 - (1 - va) ** 0.25; // so the four overlap to exactly va inside
          for (const r of sc.rings) { ctx.beginPath(); r.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); }
          ctx.globalAlpha = 1;
        }
        const A = sc.art;
        ctx.globalAlpha = 0.35 + 0.65 * veilAlpha(o.Rpx); // the streets come in with the veil
        const T = A.tiles.filter((tl) => tl.x + 2 * TILE > vp.x0 && tl.x - TILE < vp.x1 && tl.y + 2 * TILE > vp.y0 && tl.y - TILE < vp.y1);
        const strokeAll = (c) => { for (const tl of T) ctx.stroke(tl.paths[c]); }; // (per tile: faster than one big path even with all in view)
        // detail by zoom (the 3 ms budget): alleys and service roads from SERVICE_RPX, footways from FOOT_RPX (solid, thin),
        // casings only where the street is at least 2 px wide
        const show = (c) => (c === 7 ? o.Rpx >= FOOT_RPX : c === 6 ? o.Rpx >= SERVICE_RPX : true);
        for (const c of ORDER) if (STYLE[c].edge && show(c) && STYLE[c].w * k >= 2) { ctx.strokeStyle = STYLE[c].edge; ctx.lineWidth = (STYLE[c].w * k + 1.4) / s; strokeAll(c); }
        // a street under 1.5 px is drawn at 1 px at most: canvas draws lines up to 1 px wide as hairlines, ~15× faster than
        // a 1.3 px one (the closest zoom's residential streets: 3.7 → 0.2 ms over Đà Nẵng), and 0.3 px narrower is not seen
        const px = (c) => { const v = STYLE[c].w * k; return Math.max(c === 7 ? 0.6 : 0.8, v < 1.5 ? Math.min(v, 1) : v); };
        for (const c of ORDER) if (show(c)) { ctx.strokeStyle = STYLE[c].fill; ctx.lineWidth = px(c) / s; strokeAll(c); }
        ctx.globalAlpha = 1;
        if (o.Rpx >= 250) { // one-way arrows and mapped lights once the streets are wide enough to carry them
          ctx.fillStyle = "#6b6357";
          const r = Math.max(2.2, 3 * k) / s;
          ctx.beginPath(); // all arrows in one path (one fill, not one per arrow)
          for (const [x, y, a] of A.arrows) {
            if (x < vp.x0 || x > vp.x1 || y < vp.y0 || y > vp.y1) continue;
            const c = Math.cos(a), d = Math.sin(a);
            ctx.moveTo(x + c * r, y + d * r); ctx.lineTo(x - c * r * 0.6 - d * r * 0.6, y - d * r * 0.6 + c * r * 0.6); ctx.lineTo(x - c * r * 0.6 + d * r * 0.6, y - d * r * 0.6 - c * r * 0.6); ctx.closePath();
          }
          ctx.fill();
          // the lights: one small drawn sprite stamped per light (arcs per light cost ~1 ms over TP.HCM's 356)
          const spr = lightSprite(Math.ceil(r * 0.9 * s * (o.dpr || 1) * 2)), rr = r * 0.9;
          for (const [x, y] of A.lights) if (x >= vp.x0 && x <= vp.x1 && y >= vp.y0 && y <= vp.y1) ctx.drawImage(spr, x - rr, y - rr, 2 * rr, 2 * rr);
        }
      }
    },
  });

  // the scene's shared traffic (core/sim.js: the very vehicles the role-play shows at this time), at street zoom
  const M = app.motion, cap = M?.frameCap?.(1000 / 30);
  let simSc = null, shown = 0;
  const Rpx = (cam) => (app.w?.grid?.R ?? 25) * cam.scale;
  function simFor(sc) {
    if (simSc !== sc) {
      simSc = sc;
      // the role-play's drive graph: classes 0–4, no country lines (game/live.js)
      sc.sim ??= createSharedSim({ scene: sc.id, tourist: sc.id === "hn", doc: sc.doc, half: sc.doc.half_m }); // (a Web Worker when it can)
    }
    return sc.sim;
  }
  const inView = (v) => { for (const sc of scenes.values()) { const b = sc.box; if (sc.state === 2 && !(b[2] < v.x0 || b[0] > v.x1 || b[3] < v.y0 || b[1] > v.y1)) return sc; } return null; };
  M?.register({
    id: "streets-traffic", z: 86, belowLabels: true,
    active: () => on && shown > 0 && !M.idle && (cap ? cap.due() : true),
    draw(ctx, cam, _a, f) {
      shown = 0;
      if (!on || f.still || Rpx(cam) < SIM_RPX) return;
      const v = cam.view(), sc = inView(v);
      if (!sc) return;
      cap?.drew();
      const sim = simFor(sc);
      if (!sim.advance(Date.now() / 1000, 4)) { shown = 1; return; } // catching up in 4 ms slices
      const A = sc.art.aff, s = cam.scale, k = Math.hypot(A[0], A[2]); // map units per metre
      const keep = Math.min(1, 0.25 + 0.75 * (Rpx(cam) - SIM_RPX) / (FULL_RPX - SIM_RPX)); // the sample shown
      for (const a of sim.agents) {
        if (a.alpha <= 0.02 || hash01(a.id % 1e5, 3) > keep) continue;
        const x = A[0] * a.x + A[1] * a.y + A[4], y = A[2] * a.x + A[3] * a.y + A[5];
        if (x < v.x0 || x > v.x1 || y < v.y0 || y > v.y1) continue;
        const [L, W] = SIZE[a.group] || SIZE.car, c = Math.cos(a.h), sn = Math.sin(a.h);
        let dx = A[0] * c + A[1] * sn, dy = A[2] * c + A[3] * sn; // heading on the map (y down)
        const d = Math.hypot(dx, dy); dx /= d; dy /= d;
        const hl = Math.max(L * k, 2.2 / s) / 2, hw = Math.max(W * k, 1.1 / s) / 2, nx = -dy, ny = dx;
        ctx.globalAlpha = a.alpha;
        ctx.fillStyle = PAINT[a.group]?.[a.id % PAINT[a.group].length] || "#555";
        ctx.beginPath();
        ctx.moveTo(x + dx * hl + nx * hw, y + dy * hl + ny * hw); ctx.lineTo(x + dx * hl - nx * hw, y + dy * hl - ny * hw);
        ctx.lineTo(x - dx * hl - nx * hw, y - dy * hl - ny * hw); ctx.lineTo(x - dx * hl + nx * hw, y - dy * hl + ny * hw);
        ctx.fill();
        shown++;
      }
      ctx.globalAlpha = 1;
    },
  });

  app.ui?.addMapToggle?.({
    id: "streets", group: "transport", icon: "🛣", default: true,
    label: t("Streets (OpenStreetMap)"),
    title: t("Every street, alley and footway of the 65 role-play squares (province centres and former provincial seats) when zoomed in close, from OpenStreetMap: one-way arrows and mapped traffic lights. The same road network the role-play drives on."),
    get: () => on,
    set: (v) => { on = !!v; app.requestDraw?.(); },
  });
  app.streets = { ready, scenes, get index() { return index; }, get shown() { return shown; }, sim: () => simSc?.sim ?? null };
}
