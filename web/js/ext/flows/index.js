// Flows: the country at work, at every zoom, without hover.
//   roads    moving lights along every expressway and national road (infrastructure.json, OpenStreetMap), spaced by
//            the population density along the road (night_lights.json, from WorldPop) and an illustrative daily
//            rhythm (busier at the 7:00 and 17:30 rush hours); expressways follow the timeline year (living_roads.json)
//   water    an illustrative coastal shipping lane between the main seaports, barges on the lowland rivers, and
//            fishing fleets from the OpenStreetMap fishing harbours: out as the real sun sets at the harbour, squid
//            lamps through the night, home at dawn
//   ports    cranes working at the seaport areas (count by seaport class, illustrative) and metro trains on the urban
//            rail lines (illustrative frequency), from the region zoom in
// Everything is drawn through app.motion (one item, 30 fps cap, still while the window is unfocused), culled to the
// view, from preallocated arrays and sprites painted once; nothing with Effects off (the static layers already show
// the roads, ports, rivers and rail). Geometry: flows.json (pipeline/build/ext_flows.py, rules in the file).
// On the map as drawn (onroad.test.mjs checks it): the lights ride the road layer's own curves (street/geom.js
// chainRoads), barges the drawn river line itself, ships keep to the sea (the lane's side offsets shrink off a headland:
// model.js laneRoom), fishing boats from a harbour up a river fade out on leaving the quay and back in at the sea.
// Nothing pops: craft fade in and out at their route's ends and as the zoom crosses their threshold; by night every
// craft carries a lamp and the road lights turn into head- and tail-lights.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { chainRoads, polyline, atLen, P, hash2, ramp } from "../street/geom.js";
import { roadGround } from "../../render/art/improvements.js";
import { sunState, elevationAt, mapToLonLat } from "../daynight/sun.js";
import { vnHour, rhythm, tierOf, chaikin, laneRoom, coastalShips, shipAt, bargeAt, fishPath, fishAt } from "./model.js";
import { FAR, farAmount, glowSprite, phase, rings } from "./pulse.js";
import { atlasReady, drawSprite } from "../street/atlas.js";
import { freshDoc, weatherAt as wxAt, freshWeather, WINDY_KMH } from "../../core/clock.js";

const MAX = 400; // hoverable sprites remembered per frame
const ROAD_FADE_RPX = [18, 30]; // the road lights fade out (street life's vehicles take over) between these hex radii
const SPRITE_RPX = 8; // from here the craft are the rendered sprites (street/atlas.js) once loaded
// their atlas kinds, in the order of SHIP_KINDS, BARGE_KINDS, BOAT_KINDS
const SPR_SHIP = ["container_ship", "tanker", "bulk"], SPR_BARGE = ["barge", "sandbarge", "ghe"], SPR_BOAT = ["trawler", "ghe", "motorboat"];
const BARGE_RPX = 4, METRO_RPX = 9, CRANE_RPX = 8;
const CRANES = { special: 4, I: 3, II: 2, III: 1 };
const SHIP_SPEED = 16, BARGE_SPEED = 5, METRO_SPEED = 6; // map units (0.2 km) per second, illustrative
const NOTE = {
  ship: "Illustrative coastal lane between the seaports, not real shipping (AIS) data",
  barge: "Illustrative barge: river traffic is not in the data",
  fish: "Illustrative: boats leave as the sun sets at this harbour and come home at dawn; harbour from OpenStreetMap",
  metro: "Illustrative train frequency, not a timetable",
  crane: "Illustrative: the number of cranes follows the seaport's class",
  thung: "Illustrative basket boats (thuyền thúng) moored at a central-coast fishing harbour",
};
// Kinds of craft (generic shapes and plain paints, no company colours or names): which one a ship, barge or fishing
// boat is drawn as is an illustrative even mix (hash), not vessel data.
const SHIP_KINDS = ["Container ship", "Tanker", "Bulk carrier"];
const BARGE_KINDS = ["Cargo barge", "Sand barge", "Wooden cargo boat (ghe bầu)"];
const BOAT_KINDS = ["Fishing trawler", "Wooden fishing boat", "Fishing boat"];
const THUNG_LAT = [12, 17]; // central coast harbours (latitude) with basket boats moored (illustrative)
const FISH_STATE = ["In the harbour", "Heading out", "Fishing (squid lamps)", "Heading home"];

// --- sprites (painted once, pointing +x) ---------------------------------------------------------------------------
function sprite(wpx, hpx, paint) {
  const k = 4, c = document.createElement("canvas");
  c.width = wpx * k; c.height = hpx * k;
  const g = c.getContext("2d");
  g.scale(k, k);
  g.lineJoin = "round";
  paint(g, wpx, hpx);
  return c;
}
let SPR = null;
function makeSprites() {
  SPR = {
    ship: sprite(18, 8, (g) => {
      g.beginPath(); g.moveTo(17, 4); g.lineTo(13, 1); g.lineTo(1.5, 1); g.lineTo(1.5, 7); g.lineTo(13, 7); g.closePath();
      g.lineWidth = 1.2; g.strokeStyle = "#1d2a36"; g.stroke(); g.fillStyle = "#2f5f8a"; g.fill();
      g.fillStyle = "#f2f2ee"; g.fillRect(2.5, 2.3, 3, 3.4);
      g.fillStyle = "#d8813a"; g.fillRect(6.5, 2.3, 2.6, 3.4); g.fillStyle = "#c8503c"; g.fillRect(9.6, 2.3, 2.6, 3.4);
    }),
    barge: sprite(14, 6, (g) => {
      g.beginPath(); g.roundRect(1, 1, 12, 4, 1.5);
      g.lineWidth = 1; g.strokeStyle = "#2a2418"; g.stroke(); g.fillStyle = "#7a5a34"; g.fill();
      g.fillStyle = "#d9c49a"; g.fillRect(3, 2, 6.5, 2); g.fillStyle = "#f2efe6"; g.fillRect(10, 1.8, 1.8, 2.4);
    }),
    ships: null, barges: null, boats: null,
    boat: sprite(10, 6, (g) => {
      g.beginPath(); g.moveTo(9.5, 3); g.lineTo(7, 0.8); g.lineTo(0.8, 1.4); g.lineTo(0.8, 4.6); g.lineTo(7, 5.2); g.closePath();
      g.lineWidth = 0.9; g.strokeStyle = "#16202b"; g.stroke(); g.fillStyle = "#3b7fc4"; g.fill();
      g.fillStyle = "#e8433a"; g.fillRect(1.2, 2.2, 2, 1.6); g.fillStyle = "#f4f1e6"; g.fillRect(3.6, 1.9, 2.4, 2.2);
    }),
    tanker: sprite(18, 8, (g) => {
      g.beginPath(); g.moveTo(17, 4); g.lineTo(14, 1); g.lineTo(1.5, 1); g.lineTo(1.5, 7); g.lineTo(14, 7); g.closePath();
      g.lineWidth = 1.2; g.strokeStyle = "#1d2a36"; g.stroke(); g.fillStyle = "#9a3a30"; g.fill();
      g.fillStyle = "#f2f2ee"; g.fillRect(2.3, 2.3, 2.8, 3.4); // bridge aft
      g.strokeStyle = "#d9d4c8"; g.lineWidth = 0.7; g.beginPath(); g.moveTo(6, 4); g.lineTo(14.5, 4); g.stroke(); // the pipe run
      g.fillStyle = "#d9d4c8"; for (const x of [7.5, 10.5, 13]) { g.beginPath(); g.arc(x, 4, 0.9, 0, 6.3); g.fill(); }
    }),
    bulk: sprite(18, 8, (g) => {
      g.beginPath(); g.moveTo(17, 4); g.lineTo(14, 1); g.lineTo(1.5, 1); g.lineTo(1.5, 7); g.lineTo(14, 7); g.closePath();
      g.lineWidth = 1.2; g.strokeStyle = "#1d2a36"; g.stroke(); g.fillStyle = "#2b2f36"; g.fill();
      g.fillStyle = "#f2f2ee"; g.fillRect(2.3, 2.3, 2.8, 3.4);
      g.fillStyle = "#7a6a4a"; for (const x of [6, 8.8, 11.6]) g.fillRect(x, 2.4, 2.2, 3.2); // hatches
    }),
    sand: sprite(14, 6, (g) => {
      g.beginPath(); g.rect(1, 1.2, 12, 3.6);
      g.lineWidth = 1; g.strokeStyle = "#1e1a14"; g.stroke(); g.fillStyle = "#4a4a48"; g.fill();
      g.fillStyle = "#d8c08a"; g.beginPath(); g.ellipse(6, 3, 4.2, 1.4, 0, 0, 6.3); g.fill(); // a heap of sand
      g.fillStyle = "#f2efe6"; g.fillRect(11, 1.8, 1.4, 2.4);
    }),
    ghe: sprite(14, 6, (g) => {
      g.beginPath(); g.moveTo(13.5, 3); g.quadraticCurveTo(10, 0.6, 1, 1.3); g.lineTo(1, 4.7); g.quadraticCurveTo(10, 5.4, 13.5, 3);
      g.lineWidth = 1; g.strokeStyle = "#2a1e12"; g.stroke(); g.fillStyle = "#6a4426"; g.fill();
      g.fillStyle = "#d9c79a"; g.fillRect(3.5, 1.8, 5.5, 2.4); // the woven roof
    }),
    boatG: sprite(10, 6, (g) => {
      g.beginPath(); g.moveTo(9.5, 3); g.quadraticCurveTo(6, 0.6, 0.8, 1.2); g.lineTo(0.8, 4.8); g.quadraticCurveTo(6, 5.4, 9.5, 3);
      g.lineWidth = 0.9; g.strokeStyle = "#16202b"; g.stroke(); g.fillStyle = "#2f7f5a"; g.fill();
      g.fillStyle = "#c8392e"; g.fillRect(7, 2.3, 1.6, 1.4); g.fillStyle = "#e3cf8a"; g.fillRect(2.6, 2, 2.4, 2);
    }),
    boatW: sprite(10, 6, (g) => {
      g.beginPath(); g.moveTo(9.5, 3); g.lineTo(7, 0.9); g.lineTo(0.8, 1.4); g.lineTo(0.8, 4.6); g.lineTo(7, 5.1); g.closePath();
      g.lineWidth = 0.9; g.strokeStyle = "#16202b"; g.stroke(); g.fillStyle = "#e8e4da"; g.fill();
      g.fillStyle = "#2f6f8f"; g.fillRect(2.2, 1.9, 3, 2.2);
    }),
    thung: sprite(6, 6, (g) => {
      g.beginPath(); g.arc(3, 3, 2.4, 0, 6.3);
      g.lineWidth = 0.8; g.strokeStyle = "#2a1e12"; g.stroke(); g.fillStyle = "#8a6a3c"; g.fill();
      g.strokeStyle = "#c9a86a"; g.lineWidth = 0.4; g.beginPath(); g.arc(3, 3, 1.5, 0, 6.3); g.stroke(); // the woven rim
    }),
    glow: (() => {
      const c = document.createElement("canvas"); c.width = c.height = 32;
      const g = c.getContext("2d"), r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
      r.addColorStop(0, "rgba(235,255,240,1)"); r.addColorStop(0.25, "rgba(190,255,215,.55)"); r.addColorStop(1, "rgba(120,220,170,0)");
      g.fillStyle = r; g.fillRect(0, 0, 32, 32);
      return c;
    })(),
  };
}

function kinds() {
  SPR.ships = [SPR.ship, SPR.tanker, SPR.bulk]; SPR.barges = [SPR.barge, SPR.sand, SPR.ghe]; SPR.boats = [SPR.boat, SPR.boatG, SPR.boatW];
}
// the frame's place test (app/declutter.js via motion f.free): a boat or vehicle passing under an icon or a label is
// left out while it does (device px centre, css width); set by the motion item each frame
let clearAt = null;
function stamp(ctx, img, sx, sy, dx, dy, wpx, dpr, alpha) {
  if (clearAt && !clearAt(sx, sy, wpx)) return;
  const L = Math.hypot(dx, dy) || 1, c = dx / L, si = dy / L, h = (wpx * img.height) / img.width;
  ctx.globalAlpha = alpha;
  ctx.setTransform(dpr * c, dpr * si, -dpr * si, dpr * c, sx, sy);
  ctx.drawImage(img, -wpx / 2, -h / 2, wpx, h);
}

export function install(app) {
  const M = app.motion;
  if (!M?.register) return;
  const grid = app.w.grid, R = grid.R;
  const on = { roads: true, water: true, ports: true };
  let model = null, loading = false;

  // hover: the sprites drawn last frame
  const hx = new Float32Array(MAX), hy = new Float32Array(MAX), hr = new Float32Array(MAX), who = new Array(MAX).fill(null);
  let nHit = 0;
  const CR_MAX = 200, CR = new Float32Array(4 * CR_MAX); // per crane drawn: trolley x, y and boom tip x, y (css px)
  const remember = (x, y, r, o) => { if (nHit < MAX) { hx[nHit] = x; hy[nHit] = y; hr[nHit] = r; who[nHit] = o; nHit++; } };

  // --- roads ---------------------------------------------------------------------------------------------------------
  let infraRoads = null, nlVals = null, yearOf = null, roadYear = undefined, ground = null;
  // a chain into path p, lifted off where the road layer cuts its line (improvements.js roadGround: open water off a bridge)
  function trace(p, pl) {
    let pen = false;
    for (let i = 0; i < pl.n; i++) {
      const x = pl.xy[2 * i], y = pl.xy[2 * i + 1];
      if (!ground(x, y)) { pen = false; continue; }
      if (pen) p.lineTo(x, y); else { p.moveTo(x, y); pen = true; }
    }
  }
  function buildRoads(year) {
    roadYear = year;
    const links = year == null || !yearOf ? infraRoads
      : infraRoads.filter((l) => { if (l[2] !== 0) return true; const y = yearOf.get(l[0] * 1e6 + l[1]); return y == null || y <= year; });
    const chains = [];
    for (const cls of [0, 1]) {
      for (const pl of chainRoads(grid, links, cls)) {
        if (pl.n < 2) continue;
        let sum = 0, k = 0;
        for (let i = 0; i < pl.n; i++) {
          const c = grid.cellAt(pl.xy[2 * i], pl.xy[2 * i + 1]), v = c >= 0 ? nlVals?.[c] : null;
          if (v != null) { sum += v; k++; }
        }
        const p = new Path2D();
        trace(p, pl);
        chains.push({ cls, tier: tierOf(k ? sum / k : 0), path: p, x0: pl.x0, y0: pl.y0, x1: pl.x1, y1: pl.y1 });
      }
    }
    // the North–South corridor for the far views: every expressway and national road 1 (QL.1, OpenStreetMap ref)
    const corridor = new Path2D();
    for (const c of chains) if (c.cls === 0) corridor.addPath(c.path);
    for (const pl of chainRoads(grid, links.filter((l) => l[3] === "QL.1"), 1)) {
      if (pl.n < 2) continue;
      trace(corridor, pl);
    }
    // buckets (class × tier): one combined path each for the wide views, the chain list for culling up close
    const buckets = [];
    for (const cls of [0, 1]) for (let tier = 0; tier < 3; tier++) {
      const list = chains.filter((c) => c.cls === cls && c.tier === tier);
      if (!list.length) continue;
      const all = new Path2D();
      for (const c of list) all.addPath(c.path);
      buckets.push({ cls, tier, all, list });
    }
    return { buckets, corridor, count: chains.length };
  }

  function build(flows, infra, nl, lr) {
    infraRoads = infra?.roads || [];
    ground = roadGround(app.w, infra?.bridges);
    nlVals = nl?.values || null;
    if (lr?.links) {
      yearOf = new Map();
      for (const [a, b, y] of lr.links) if (y != null) { yearOf.set(a * 1e6 + b, y); yearOf.set(b * 1e6 + a, y); }
    }
    makeSprites();
    kinds();
    const m = { roads: buildRoads(app.timeline?.year ?? null) };
    const wt = app.w.water, sea = (x, y) => { const c = grid.cellAt(x, y); return c >= 0 && (wt[c] === 1 || wt[c] === 2); };
    // coastal ships: spread along the lane, half each way
    const lane = flows.coastal?.pts?.length > 1 ? polyline(chaikin(flows.coastal.pts.flat(), 2)) : null;
    m.ships = [];
    if (lane) {
      m.ships = coastalShips(lane, R).map((o, j) => Object.assign(o, { kind: "ship", v: j % 3, label: t(SHIP_KINDS[j % 3]) }));
      m.lane = lane;
      m.laneRoom = laneRoom(lane, sea, R);
      m.laneNote = (flows.coastal.stops || []).join(" · ");
    }
    // barges: ping-pong on each lowland stretch, on the river's own points (the line the river layer draws)
    m.barges = [];
    for (const b of flows.barges || []) {
      const pl = polyline(b.pts);
      const n = Math.max(1, Math.round(pl.len / 380));
      for (let j = 0; j < n; j++) m.barges.push({ kind: "barge", pl, T: pl.len / (BARGE_SPEED * (0.7 + 0.6 * hash2(pl.n, j))), phase: (j / n) * 2 + hash2(j, pl.n), v: Math.floor(hash2(pl.n + 5, j) * 3), label: b.name });
    }
    // fishing boats: one per path; the sun is looked up per harbour (once a second)
    m.harbours = (flows.fishing || []).map((h, i) => {
      const [lon, lat] = mapToLonLat(h.x, h.y);
      const label = h.name || t("Fishing harbour");
      const thung = lat >= THUNG_LAT[0] && lat <= THUNG_LAT[1] && h.paths.length
        ? [0, 1, 2, 3].map((q) => ({ kind: "thung", label, q, ph: hash2(i, q + 30) * 6.283 })) : [];
      return { ...h, lon, lat, elev: 0, rising: false, label, thung,
        boats: h.paths.map((p, j) => ({ kind: "fish", fp: fishPath(polyline(chaikin(p.flat(), 2)), sea, R), j: (hash2(i, j) - 0.5) * 6, ph: hash2(j, i + 1) * 6.283, k: j, v: Math.floor(hash2(i + 9, j) * 3) })) };
    });
    // metro trains, and their track (drawn under them: the Urban rail layer that draws the lines is off by default)
    m.trains = [];
    m.track = new Path2D();
    for (const line of flows.metro || []) {
      for (const p of line.paths) {
        const pl = polyline(p);
        if (pl.len < 10) continue;
        m.track.moveTo(p[0], p[1]);
        for (let k = 2; k < p.length; k += 2) m.track.lineTo(p[k], p[k + 1]);
        const n = Math.max(2, Math.round(pl.len / 18));
        for (let j = 0; j < n; j++) m.trains.push({ kind: "metro", pl, T: pl.len / METRO_SPEED, phase: (j / n) * 2, colour: line.colour || "#d8402e", label: line.name || line.ref });
      }
    }
    m.ports = (flows.ports || []).map((p) => ({ ...p, kind: "crane", label: `${p.seaport} · ${p.name}` }));
    model = m;
    app.requestDraw();
  }
  function ensure() {
    if (model || loading) return;
    loading = true;
    Promise.all(["flows", "infrastructure", "night_lights", "living_roads"].map((n) => app.loadData(n).catch(() => null)))
      .then(([f, i, nl, lr]) => {
        if (f && i) build(f, i, nl, lr);
        else { console.warn("flows: flows.json or infrastructure.json missing"); loading = false; }
      });
  }

  // --- sky (once a second): local hour, night at the view centre, the sun at each harbour ---------------------------
  let skyAt = -1e9, night = 0, rush = 1;
  function sky(cam) {
    const now = performance.now();
    if (now - skyAt < 1000) return;
    skyAt = now;
    const ms = app.daynight?.now?.() ?? Date.now();
    rush = rhythm(vnHour(ms));
    night = app.daynight?.on ? 1 - app.daynight.daylight(cam.x, cam.y) : 0;
    if (model) {
      const st = sunState(ms), st2 = sunState(ms + 6e5);
      const doc = freshDoc(app.atmos?.doc, ms);
      for (const h of model.harbours) {
        h.elev = elevationAt(h.lat, h.lon, st);
        h.rising = elevationAt(h.lat, h.lon, st2) > h.elev;
        // strong wind at the harbour (GFS, ≥ WINDY_KMH; stale = calm): the small boats stay in, easing home over ~30 s
        const windy = (freshWeather(wxAt(doc, h.lon, h.lat, ms))?.ws ?? 0) >= WINDY_KMH;
        h.stay = Math.max(0, Math.min(1, (h.stay || 0) + (windy ? 0.034 : -0.034)));
        if (h.stay > 0) { h.elev += (30 - h.elev) * h.stay; h.rising = h.rising && h.stay < 0.5; }
      }
    }
  }

  // --- drawing -------------------------------------------------------------------------------------------------------
  let offPx = 0; // the road lights' travelled distance (css px)
  const FP = { u: 0, lamp: 0, drift: 0 };
  const LX = new Float32Array(MAX), LY = new Float32Array(MAX), LA = new Float32Array(MAX); // lamps of ships and barges
  let nL = 0;
  let still = null, lastKey = ""; // the faint roads' screen-sized copy {cv, key} (drawRoads)
  function drawRoads(ctx, cam, f, Rpx) {
    const yr = app.timeline?.year ?? null;
    if (yr !== roadYear && infraRoads) model.roads = buildRoads(yr);
    const s = cam.scale, dpr = f.dpr, v = cam.view();
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cam.w / 2 - cam.x * s), dpr * (cam.h / 2 - cam.y * s));
    ctx.lineCap = "round";
    const z = Math.min(2.4, Math.max(1, Math.sqrt(Rpx / 2.5)));
    const cull = Rpx >= 8, pad = 20 / s;
    // the lights give way to street life's vehicles (ext/street: from hex radius 20 on both road classes) up close
    const lightFade = 1 - ramp(Rpx, ROAD_FADE_RPX[0], ROAD_FADE_RPX[1]);
    const slow = f.lowPower ? 2 : 1;
    const stroke = (b, c = ctx) => {
      if (!cull) return c.stroke(b.all);
      for (const ch of b.list) if (ch.x1 > v.x0 - pad && ch.x0 < v.x1 + pad && ch.y1 > v.y0 - pad && ch.y0 < v.y1 + pad) c.stroke(ch.path);
    };
    const nt = night > 0.5, far = farAmount(Rpx);
    // the road itself, faint, where the road layer does not draw it yet (expressways under 10 px hexes, national
    // roads under 18): so the lights read as traffic on roads, not as rain; at night a warm street-light glow
    const faint = (c) => {
      c.lineCap = "round";
      c.setLineDash([]);
      c.strokeStyle = nt ? "#ffcf7a" : "#f6ecd0";
      for (const b of model.roads.buckets) {
        if (Rpx >= (b.cls ? 18 : 10)) continue;
        c.globalAlpha = (b.cls ? 0.3 : 0.5) * (nt ? 0.5 + 0.2 * b.tier : 1);
        c.lineWidth = (b.cls ? 0.9 : 1.4) * z / s;
        stroke(b, c);
      }
    };
    // far out: the corridor (expressways + QL.1) as a soft band of light with quicker, denser lights running along it,
    // so the country's spine reads as busy traffic at the national view (fades out as the roads themselves get drawn)
    const band = (c) => {
      c.globalCompositeOperation = nt ? "lighter" : "source-over";
      c.strokeStyle = nt ? "#ffb85a" : "#fff4d6";
      c.globalAlpha = far * (nt ? 0.16 : 0.3);
      c.lineWidth = (nt ? 5 : 3.2) / s;
      c.stroke(model.roads.corridor);
      c.globalCompositeOperation = "source-over";
    };
    // The faint roads (and by day the band) stand still: stroking them every frame cost ~16 ms on a 4x-throttled phone
    // at dpr 3 (round 22). Once the camera has rested a frame they are drawn once into a screen-sized copy and blitted
    // 1:1 (~3 ms). By night the band adds light: a copy blitted with "lighter" cost more (~7 ms) than its stroke.
    const key = `${cam.x},${cam.y},${s},${nt},${far},${yr},${ctx.canvas.width},${ctx.canvas.height}`;
    const rest = key === lastKey && f.moving === false;
    lastKey = key;
    if (Rpx >= 18) still = null; // (nothing faint up close: free the copy)
    else if (!rest) { faint(ctx); if (far > 0) band(ctx); }
    else {
      const copy = (paint) => {
        const o = still ||= { cv: document.createElement("canvas"), key: "" }, cv = o.cv;
        if (o.key !== key) {
          // at half the device resolution (faint lines: a quarter of the pixels to blit each frame)
          const W2 = Math.ceil(ctx.canvas.width / 2), H2 = Math.ceil(ctx.canvas.height / 2);
          if (cv.width !== W2 || cv.height !== H2) { cv.width = W2; cv.height = H2; }
          const c = cv.getContext("2d");
          c.setTransform(1, 0, 0, 1, 0, 0);
          c.clearRect(0, 0, cv.width, cv.height);
          c.setTransform(dpr * s / 2, 0, 0, dpr * s / 2, dpr * (cam.w / 2 - cam.x * s) / 2, dpr * (cam.h / 2 - cam.y * s) / 2);
          paint(c);
          o.key = key;
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.drawImage(cv, 0, 0, cv.width * 2, cv.height * 2);
        ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cam.w / 2 - cam.x * s), dpr * (cam.h / 2 - cam.y * s));
      };
      copy((c) => { faint(c); if (far > 0 && !nt) band(c); });
      if (far > 0 && nt) band(ctx);
    }
    ctx.lineCap = "round";
    if (far > 0) {
      ctx.globalCompositeOperation = nt ? "lighter" : "source-over";
      const dash = 2.2, gap = (12 * slow) / rush, per = (dash + gap) / s;
      ctx.setLineDash([dash / s, gap / s]);
      ctx.lineWidth = 2 / s;
      ctx.strokeStyle = nt ? "#fff3c0" : "#ffffff";
      ctx.globalAlpha = far * 0.9;
      ctx.lineDashOffset = -((offPx * 1.6) / s) % per;
      ctx.stroke(model.roads.corridor);
      ctx.strokeStyle = nt ? "#ff6a3c" : "#ffb02e";
      ctx.lineDashOffset = ((offPx * 1.6) / s + per / 2) % per;
      ctx.stroke(model.roads.corridor);
      ctx.setLineDash([]);
      ctx.globalCompositeOperation = "source-over";
    }
    // light specks by day (not cars: the vehicles are street life's, of every kind, up close), head- and tail lights at night
    if (lightFade <= 0) { ctx.setLineDash([]); return; }
    const fc = nt ? "#fff3c0" : "#ffffff", bc = nt ? "#ff5a3c" : "#ffb83d";
    if (nt) ctx.globalCompositeOperation = "lighter";
    for (const b of model.roads.buckets) {
      const exp = b.cls === 0, a = lightFade;
      const dash = (exp ? 3.6 : 2.6) * Math.min(z, 1.6), gap = Math.min(90, ((b.tier === 2 ? 9 : b.tier === 1 ? 16 : 30) * (exp ? 1 : 1.5) * z * slow) / rush);
      const per = (dash + gap) / s;
      ctx.setLineDash([dash / s, gap / s]);
      ctx.lineWidth = (exp ? 1.8 : 1.3) * Math.min(z, 1.4) * (nt ? 1.2 : 1) / s;
      const off = (offPx * (exp ? 1 : 0.62)) / s;
      // one way and the other, interleaved
      ctx.globalAlpha = 0.95 * a; ctx.strokeStyle = fc; ctx.lineDashOffset = -off % per;
      stroke(b);
      ctx.globalAlpha = 0.85 * a; ctx.strokeStyle = bc; ctx.lineDashOffset = (off + per / 2) % per;
      stroke(b);
    }
    ctx.setLineDash([]);
    ctx.globalCompositeOperation = "source-over";
  }

  function drawWater(ctx, cam, f, tm, Rpx) {
    const s = cam.scale, dpr = f.dpr, v = cam.view(), pad = 30 / s;
    const spr = Rpx >= SPRITE_RPX && atlasReady(app);
    // a rendered sprite (len: the craft's length in css px) or, until the atlas is there, the painted one
    const put = (img, id, sx, sy, dx, dy, wpx, len, alpha, t) => {
      if (spr) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; if (drawSprite(ctx, id, 0, dx, dy, t, sx, sy, len * dpr)) return; }
      stamp(ctx, img, sx, sy, dx, dy, wpx, dpr, alpha);
    };
    const inView = (x, y) => x > v.x0 - pad && x < v.x1 + pad && y > v.y0 - pad && y < v.y1 + pad;
    const z = Math.min(2.2, Math.max(1, Math.sqrt(Rpx / 2.3)));
    const scr = (x, y) => { SX = dpr * (cam.w / 2 + (x - cam.x) * s); SY = dpr * (cam.h / 2 + (y - cam.y) * s); };
    let SX = 0, SY = 0;
    const dim = 1 - 0.55 * night; // sprites drawn above the night shade, dimmed by hand
    nL = 0;
    const lamp = (x, y, a) => { if (nL < MAX) { LX[nL] = x; LY[nL] = y; LA[nL] = a; nL++; } };
    // coastal ships
    const lane = model.lane;
    if (lane) {
      for (let i = 0; i < model.ships.length; i++) {
        if (f.lowPower && (i & 1)) continue;
        const o = model.ships[i];
        const a = shipAt(lane, model.laneRoom, o, tm, SHIP_SPEED), x = P.x, y = P.y;
        if (!inView(x, y)) continue;
        scr(x, y);
        const wpx = 9 * z;
        put(SPR.ships[o.v], SPR_SHIP[o.v], SX, SY, o.dir * P.dx, o.dir * P.dy, wpx, wpx * 0.95, a * dim, tm);
        remember(x, y, (wpx * 0.7) / s, o);
        lamp(x, y, a);
      }
    }
    // barges (fading in over the zoom where they start)
    const bz = ramp(Rpx, BARGE_RPX, BARGE_RPX + 1.5);
    if (bz > 0) {
      for (const o of model.barges) {
        const pl = o.pl;
        if (pl.x1 < v.x0 - pad || pl.x0 > v.x1 + pad || pl.y1 < v.y0 - pad || pl.y0 > v.y1 + pad) continue;
        const a = bargeAt(o, tm, R) * bz;
        if (!inView(P.x, P.y)) continue;
        scr(P.x, P.y);
        const wpx = Math.min(12, 3 + Rpx * 0.45);
        put(SPR.barges[o.v], SPR_BARGE[o.v], SX, SY, P.dx, P.dy, wpx, wpx * 0.95, a * dim, tm + o.phase * 9);
        remember(P.x, P.y, (wpx * 0.7) / s, o);
        lamp(P.x, P.y, a * 0.7);
      }
    }
    // fishing boats (positions first, then the lamps in one 'lighter' pass)
    const boatW = Math.min(9, 3.2 + Rpx * 0.3);
    let lamps = 0;
    for (const h of model.harbours) {
      if (!inView(h.x, h.y) && (h.x < v.x0 - 120 || h.x > v.x1 + 120 || h.y < v.y0 - 120 || h.y > v.y1 + 120)) continue;
      const tz = ramp(Rpx, 6, 7.5);
      if (h.thung.length && tz > 0) { // basket boats in a cluster off the quay, bobbing
        const fp = h.boats[0].fp, pl = fp.pl, tw = Math.min(5, 1.6 + Rpx * 0.12);
        for (const o of h.thung) {
          atLen(pl, Math.min(pl.len, fp.moor + (0.12 + 0.07 * o.q) * R));
          const x = P.x - P.dy * (o.q - 1.5) * 0.06 * R + Math.sin(tm * 0.8 + o.ph) * 0.01 * R, y = P.y + P.dx * (o.q - 1.5) * 0.06 * R;
          if (!inView(x, y)) continue;
          scr(x, y);
          put(SPR.thung, "thung", SX, SY, Math.cos(o.ph + tm * 0.1), Math.sin(o.ph + tm * 0.1), tw, tw * 1.3, dim * tz, tm * 0.5 + o.ph);
          remember(x, y, Math.max(tw, 5) / s, o);
        }
      }
      for (const b of h.boats) {
        // moored in a row off the quay, out along the path, drifting round the ground with the lamps on, home at dawn
        const a = fishAt(b.fp, b, h.elev, h.rising, tm, R, FP), x = P.x, y = P.y;
        b.x = x; b.y = y; b.lamp = FP.lamp * a;
        if (a <= 0 || !inView(x, y)) { b.vis = false; continue; }
        b.vis = true;
        if (b.lamp > 0) lamps++;
        scr(x, y);
        put(SPR.boats[b.v], SPR_BOAT[b.v], SX, SY, P.dx, P.dy, boatW, boatW * (b.v ? 1.1 : 1.25), dim * a, tm + b.ph);
        b.label = h.label;
        remember(x, y, Math.max(boatW, 6) / s, b);
      }
    }
    if ((lamps || nL) && night > 0.05) {
      ctx.globalCompositeOperation = "lighter";
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      // a deck lamp on every ship and barge
      const lw = Math.min(10, 3 + Rpx * 0.3) * dpr;
      for (let k = 0; k < nL; k++) {
        scr(LX[k], LY[k]);
        ctx.globalAlpha = Math.min(1, night * 1.3) * LA[k] * 0.8;
        ctx.drawImage(SPR.glow, SX - lw / 2, SY - lw / 2, lw, lw);
      }
      const gw = Math.min(26, 7 + Rpx * 0.9);
      // far out a boat is one lamp among many: two more lamps of its fleet around it (illustrative; boats fish in
      // groups), so the squid-lamp fields read offshore at the national view
      const far = farAmount(Rpx), sat = far > 0 ? 2 : 0, so = 0.5 * R;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      for (const h of model.harbours) for (const b of h.boats) {
        if (!b.vis || !(b.lamp > 0)) continue;
        const a = Math.min(1, night * 1.3) * b.lamp;
        for (let q = 0; q <= sat; q++) {
          if (q) scr(b.x + Math.cos(b.ph + q * 2.4) * so * (1 + q * 0.5), b.y + Math.sin(b.ph + q * 2.4) * so * (1 + q * 0.5));
          else scr(b.x, b.y);
          const g = q ? gw * 0.7 : gw;
          ctx.globalAlpha = a * (q ? far * 0.8 : 1) * (0.75 + 0.25 * Math.sin(tm * 3.1 + b.ph + q * 1.7));
          ctx.drawImage(SPR.glow, SX - g * dpr / 2, SY - g * dpr / 2, g * dpr, g * dpr);
        }
      }
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.globalAlpha = 1;
  }

  function drawPorts(ctx, cam, f, tm, Rpx) {
    const s = cam.scale, dpr = f.dpr, v = cam.view(), pad = 40 / s;
    const inView = (x, y) => x > v.x0 - pad && x < v.x1 + pad && y > v.y0 - pad && y < v.y1 + pad;
    // metro trains: three cars in the line colour
    const mz = ramp(Rpx, METRO_RPX, METRO_RPX + 2);
    if (mz > 0) {
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * (cam.w / 2 - cam.x * s), dpr * (cam.h / 2 - cam.y * s));
      ctx.lineCap = "butt";
      const carL = Math.min(9, 2.5 + Rpx * 0.12) / s, wid = Math.min(4, 1.5 + Rpx * 0.05) / s;
      ctx.globalAlpha = 0.45 * mz; ctx.strokeStyle = "#3a3630"; ctx.lineWidth = wid * 0.45; ctx.lineJoin = "round";
      ctx.stroke(model.track);
      for (const o of model.trains) {
        const pl = o.pl;
        if (pl.x1 < v.x0 - pad || pl.x0 > v.x1 + pad || pl.y1 < v.y0 - pad || pl.y0 > v.y1 + pad) continue;
        const c = (tm / o.T + o.phase) % 2, fwd = c < 1, u0 = fwd ? c : 2 - c;
        const u = u0 * u0 * (3 - 2 * u0); // slows into each end
        const head = u * pl.len, sg = fwd ? 1 : -1;
        atLen(pl, head);
        if (!inView(P.x, P.y)) continue;
        ctx.beginPath();
        for (let k = 0; k < 3; k++) {
          atLen(pl, head - sg * k * carL * 1.15); const ax = P.x, ay = P.y;
          atLen(pl, head - sg * (k * carL * 1.15 + carL)); ctx.moveTo(ax, ay); ctx.lineTo(P.x, P.y);
        }
        ctx.globalAlpha = mz;
        ctx.strokeStyle = "#1d2a36"; ctx.lineWidth = wid + 1.2 / s; ctx.stroke();
        ctx.strokeStyle = night > 0.5 ? "#fff3c0" : o.colour; ctx.lineWidth = wid; ctx.stroke();
        atLen(pl, head);
        remember(P.x, P.y, (carL * 2) / 1, o);
      }
    }
    if (Rpx < FAR[1]) portPulses(ctx, cam, f, tm, Rpx, inView);
    // cranes: legs + boom facing the sea, a trolley running along it and its hoist line
    if (Rpx >= CRANE_RPX && !f.moving) {
      const L = Math.min(22, 4 + Rpx * 0.3);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.beginPath();
      let nc = 0;
      for (const p of model.ports) {
        if (!inView(p.x, p.y)) continue;
        const n = CRANES[p.class] || 1, dx = p.dir[0], dy = p.dir[1], gap = Math.max(L * 0.55, 0.22 * R * s);
        const bx = cam.w / 2 + (p.x - cam.x) * s, by = cam.h / 2 + (p.y - cam.y) * s;
        for (let k = 0; k < n && nc < CR_MAX; k++, nc++) {
          const off = (k - (n - 1) / 2) * gap;
          const x = bx - dy * off, y = by + dx * off, top = L * 0.35; // along the quay, across the sea direction
          ctx.moveTo(x - dy * L * 0.18, y + dx * L * 0.18); ctx.lineTo(x + dx * L * 0.25, y + dy * L * 0.25 - top);
          ctx.moveTo(x + dy * L * 0.18, y - dx * L * 0.18); ctx.lineTo(x + dx * L * 0.25, y + dy * L * 0.25 - top);
          ctx.moveTo(x - dx * L * 0.35, y - dy * L * 0.35 - top); ctx.lineTo(x + dx * L, y + dy * L - top);
          const w = 0.5 + 0.5 * Math.sin(tm * (0.35 + 0.07 * k) + p.x * 0.01 + k * 1.7); // trolley position along the boom
          const cx = x + dx * L * (0.05 + 0.9 * w), cy = y + dy * L * (0.05 + 0.9 * w) - top;
          const drop = L * (0.12 + 0.2 * (0.5 + 0.5 * Math.sin(tm * 0.9 + k)));
          ctx.moveTo(cx, cy); ctx.lineTo(cx, cy + drop);
          CR[4 * nc] = cx; CR[4 * nc + 1] = cy + drop; CR[4 * nc + 2] = x + dx * L; CR[4 * nc + 3] = y + dy * L - top;
          if (k === 0) remember(p.x, p.y, (L * 1.2) / s, p);
        }
      }
      ctx.globalAlpha = 1; ctx.lineCap = "round";
      ctx.strokeStyle = "#1d2a36"; ctx.lineWidth = 2.6; ctx.stroke();
      ctx.strokeStyle = night > 0.5 ? "#ffd27a" : "#e8b23a"; ctx.lineWidth = 1.3; ctx.stroke();
      ctx.beginPath();
      for (let k = 0; k < nc; k++) ctx.rect(CR[4 * k] - L * 0.07, CR[4 * k + 1], L * 0.14, L * 0.09);
      ctx.fillStyle = "#c8503c"; ctx.fill();
      if (night > 0.3 && Math.sin(tm * 4) > 0) { // aviation lights on the boom tips
        ctx.fillStyle = "#ff3b2f";
        for (let k = 0; k < nc; k++) ctx.fillRect(CR[4 * k + 2] - 1.2, CR[4 * k + 3] - 1.2, 2.4, 2.4);
      }
    }
  }

  // Far out: each seaport area glows (port lights) and sends out a slow ring every few seconds, bigger for a bigger
  // seaport class (illustrative rhythm: the data has no ship calls); fades out as the cranes take over.
  const PING_R = { special: 26, I: 19, II: 13, III: 9 };
  let PX = null, PY = null, PP = null, PR = null;
  function portPulses(ctx, cam, f, tm, Rpx, inView) {
    const far = farAmount(Rpx), dpr = f.dpr, s = cam.scale, nt = night > 0.5;
    if (far <= 0) return;
    const ps = model.ports;
    if (!PX) { PX = new Float32Array(ps.length); PY = new Float32Array(ps.length); PP = new Float32Array(ps.length); PR = new Float32Array(ps.length); }
    const k0 = Math.min(1, Math.sqrt(cam.w / 1100)); // smaller on a phone's narrow map
    const img = glowSprite("#ffcf7a");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalCompositeOperation = "lighter";
    let n = 0;
    for (let k = 0; k < ps.length; k++) {
      const p = ps[k];
      if (!inView(p.x, p.y)) continue;
      const x = cam.w / 2 + (p.x - cam.x) * s, y = cam.h / 2 + (p.y - cam.y) * s, Rr = (PING_R[p.class] || 9) * k0;
      const g = Rr * 0.75;
      if (nt) { // port lights by night; by day the ring alone
        ctx.globalAlpha = far * 0.7 * (0.8 + 0.2 * Math.sin(tm * 1.3 + k));
        ctx.drawImage(img, x - g, y - g, 2 * g, 2 * g);
      }
      PX[n] = x; PY[n] = y; PR[n] = Rr; PP[n] = phase(tm, 4.2, (k * 0.618) % 1); n++;
    }
    ctx.globalCompositeOperation = "source-over";
    rings(ctx, n, PX, PY, PP, PR, nt ? "#ffe2a0" : "#ffffff", Math.sqrt(far) * 0.85, dpr);
  }

  const perf = app.perf ? (app.perf.flows = []) : [];
  const cap = M.frameCap(1000 / 30);
  let clock = 0, clockAt = 0;
  const any = () => on.roads || on.water || on.ports;
  const visible = () => { const v = app.cam.view(); return v.x1 > 0 && v.x0 < app.w.raw.width && v.y1 > 0 && v.y0 < app.w.raw.height; };
  const running = () => any() && (!model || visible()) && !M.idle;
  M.register({
    id: "flows", z: 92, belowLabels: true, // above the night shade (90) so the lights glow; sprites dim themselves by night
    active: () => running() && cap.due(),
    draw(ctx, cam, a, f) {
      nHit = 0;
      if (!any()) return;
      ensure();
      if (f.still || !model) return;
      const now = performance.now();
      if (running()) { const dt = clockAt ? Math.min(now - clockAt, 250) : 0; clock += dt; offPx = (offPx + (dt / 1000) * 22) % 1e6; clockAt = now; } else clockAt = 0;
      cap.drew();
      sky(cam);
      const Rpx = R * cam.scale, tm = clock / 1000;
      { const s = cam.scale, d = f.dpr || 1, P = f.PRIORITY?.moving ?? 0;
        clearAt = f.claim ? (sx, sy, wpx) => { const x = cam.x + (sx / d - cam.w / 2) / s, y = cam.y + (sy / d - cam.h / 2) / s, h = wpx / 2 / s; return f.claim(x - h, y - h, x + h, y + h, P); } : null; }
      if (on.roads) drawRoads(ctx, cam, f, Rpx);
      if (on.water) drawWater(ctx, cam, f, tm, Rpx);
      if (on.ports) drawPorts(ctx, cam, f, tm, Rpx);
      if (perf.push(performance.now() - now) > 240) perf.shift();
    },
  });

  app.registerStaticLayer({
    id: "flows", z: 94, snapshot: false,
    visible: () => any(),
    draw() {},
    hit(x, y) {
      if (!M.enabled) return null;
      let best = null, bd = Infinity;
      for (let k = 0; k < nHit; k++) {
        const d = (x - hx[k]) ** 2 + (y - hy[k]) ** 2;
        if (d <= hr[k] * hr[k] && d < bd) { bd = d; best = who[k]; }
      }
      return best;
    },
    tooltip(o) {
      const sub = o.kind === "fish" ? `<br>${esc(t(BOAT_KINDS[o.v] || BOAT_KINDS[0]))} · ${esc(t(FISH_STATE[o.state] || FISH_STATE[0]))}`
        : o.kind === "barge" ? `<br>${esc(t(BARGE_KINDS[o.v] || BARGE_KINDS[0]))}`
        : o.kind === "thung" ? `<br>${esc(t("Basket boats (thuyền thúng)"))}`
        : o.kind === "ship" && model?.laneNote ? `<br><span class="muted">${esc(model.laneNote)}</span>` : "";
      return `<b>${esc(o.label)}</b>${sub}<br><span class="muted">${esc(t(NOTE[o.kind]))}</span>`;
    },
  });

  // Debugging handle: what is loaded and what drew last frame.
  app.flows = {
    get model() { return model; },
    drawn: () => nHit,
    at: (k) => (k < nHit ? { x: hx[k], y: hy[k], kind: who[k].kind, label: who[k].label } : null),
    get night() { return night; }, get rush() { return rush; },
  };

  const FAR_NOTE = { // what the far-zoom pulses add (flows/pulse.js) and the night
    roads: `${t("Far out, the expressways and national road 1 glow as one busy corridor.")} ${t("Busy through the evening (18–21 h), thinner after midnight but never empty (illustrative rhythm); by night white headlights one way and red tail-lights the other.")}`,
    water: `${t("Far out, each fishing boat shows as a small field of squid lamps (illustrative).")} ${t("By night every ship and barge carries a deck lamp.")}`,
    ports: t("Far out, each seaport area glows and sends out a slow ring (illustrative rhythm).") };
  const tg = (id, icon, label, title) => app.ui?.addMapToggle?.({
    id: `flows-${id}`, group: "transport", icon, default: true, nature: "illustrative", label: t(label), title: `${t(title)} ${FAR_NOTE[id]}`,
    get: () => on[id], set: (v) => { on[id] = !!v; app.requestDraw(); },
  });
  tg("roads", "🚗", "Road traffic",
    "Moving lights on every expressway and national road (OpenStreetMap), closer together where more people live along the road (WorldPop population density) and at the 7:00 and 17:30 rush hours. Illustrative movement, not traffic counts. Expressways follow the timeline year. Off with Effects off or reduced motion.");
  tg("water", "⛴️", "Boats and fishing fleets",
    "Ships on an illustrative coastal lane between the main seaports, barges on the lowland rivers, and fishing boats from the fishing harbours mapped in OpenStreetMap: they leave as the real sun sets at the harbour, fish with squid lamps through the night and come home at dawn. Illustrative: not vessel tracking. Off with Effects off or reduced motion.");
  tg("ports", "🏗️", "Port cranes and metro",
    "Cranes working at the seaport areas (how many follows the seaport's class) and trains on the metro lines mapped in OpenStreetMap, from the region zoom in. Illustrative, not a timetable. Off with Effects off or reduced motion.");
}
