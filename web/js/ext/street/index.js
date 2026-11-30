// Street life at close zoom: illustrative motorbikes on the national roads and small boats on the rivers.
//
// Motorbikes ride the national roads (infrastructure.json road class 1, OpenStreetMap highway=trunk), never the
// expressways (class 0: motorbikes are not allowed on cao tốc), along the same curves the road layer draws
// (geom.js chainRoads), keeping to the right. Boats drift along the bigger rivers of the base map (world.json rivers,
// rank ≤ BOAT_RANK). How many, how fast and where they are is made up (a hash per road chain / river), not traffic
// data: the switch and the tooltips say so. Only from hex radius BIKE_RPX / BOAT_RPX (street zoom), only what is in
// view, at most MAX at once. Drawn through app.motion (30 fps cap, still while the window is unfocused) as a few
// batched strokes per frame from preallocated arrays; nothing with Effects off or reduced motion (the roads and
// rivers are on the map anyway). Variety (mix.js): scooters, underbones, manual bikes, electric scooters, delivery and
// goods-laden motorbikes, bicycles, cyclos in the old quarters, sedans, hatchbacks, SUVs, minivans, pickups, taxis, city
// buses, sleeper coaches, box and container trucks; sampans, ghe and small motorboats on the rivers. Generic shapes and
// plain paints only: no brand names, logos or liveries. The mix follows the timeline's year (mixFor: bicycles in the
// 1990s, few cars before 2010, no electric scooters before 2018) and its shares are cited or marked illustrative in
// diversity.json. Each vehicle is a few quads batched by paint (one fill per paint and layer per frame).
// No popping: a vehicle or boat turns back at the end of its chain or river (never jumps to the start), fades in as the
// zoom crosses BIKE_RPX / BOAT_RPX and as the density threshold passes its (hashed, stable) rank, and when the view
// holds more than MAX the threshold drops for all instead of the later chains being cut. Fewer after midnight (the
// flows rhythm, illustrative). By night, head- and tail-lights on the road and a small lamp on each boat.
import { t } from "../../i18n.js";
import { chainRoads, polyline, P, hash2, moverAt, mouthPx, riverFrac, ramp } from "./geom.js";
import { vnHour, rhythm } from "../flows/model.js";
import { eraOf } from "../people/plan.js";
import { VEH, PAL, KINDS, SHIRTS, compile, mixFor, pick, setMix } from "./mix.js";
import { atlasReady, spriteQueue } from "./atlas.js";
import { freshDoc, weatherAt as wxAt, freshWeather, vnParts } from "../../core/clock.js";
import { mapToLonLat } from "../../core/util.js";

const MAX = 600; // sprites drawn at most per frame
const BIKE_RPX = 20, BOAT_RPX = 24; // hex radius (css px) from which they show; density rises up to FULL_RPX
const FULL_RPX = 60;
const DETAIL_RPX = 55; // from here each vehicle gets all its parts (cabins, helmets, roof signs, cargo)
const BIKE_GAP = 0.5, BOAT_GAP = 2.5; // hex radii of road / river per bike / boat at full density
const BIKE_SPEED = 0.45, BOAT_SPEED = 0.1; // hex radii per second (illustrative)
const BOAT_RANK = 6; // rivers of rank ≤ this (1 = biggest) carry boats
const NOTE = "Illustrative, not traffic data: the mix of kinds follows registrations and sales where data exists (diversity.json), the rest is illustrative";
const BOATS = [ // river boats, units of the boat's length
  compile({ len: 1, wid: 0.32 }, [[-0.5, 0.5, 1, 18, 1], [-0.25, 0.08, 0.85, 19, 2]], [18], [0]),
  compile({ len: 1.3, wid: 0.26 }, [[-0.5, 0.5, 1, 7, 1], [0.38, 0.5, 0.7, 3, 2], [-0.3, 0.2, 0.7, 19, 2]], [7], [0]),
  compile({ len: 0.8, wid: 0.34 }, [[-0.5, 0.5, 1, 16, 1], [-0.1, 0.25, 0.7, 4, 2], [0.12, 0.24, 0.55, 15, 3]], [16], [0]),
];
const BOAT_LABEL = ["Sampan", "Ghe (wooden river boat)", "Small motorboat"];
const BOAT0 = 100; // sprite kind ≥ this: a boat
const BOAT_SPRITE = ["sampan", "ghe", "motorboat"]; // their sprites in the atlas (atlas.js)
const TOURIST = ["Hà Nội", "Huế", "TP. Hồ Chí Minh"]; // cyclos ride in these old quarters (and Hội An), illustrative
const TOURIST_R = 2.5; // hex radii around the seat

export function install(app) {
  const M = app.motion;
  if (!M?.register) return;
  const grid = app.w.grid, R = grid.R;
  let on = true, model = null, loading = false, seen = false, VM = null, AV = null; // AV: atlas-v.js once in (lazy)

  // per drawn sprite: position, heading, kind (VEH index, or BOAT0 + boat index), paint / shirt / cargo draws
  const sx = new Float32Array(MAX), sy = new Float32Array(MAX), hx = new Float32Array(MAX), hy = new Float32Array(MAX);
  const v2 = new Array(MAX).fill(null); // a regional / seasonal v2 kind (vehmix.json pickV) drawn instead, or null
  const kind = new Uint8Array(MAX), col = new Uint8Array(MAX), shirt = new Uint8Array(MAX), cargo = new Uint8Array(MAX);
  const al = new Float32Array(MAX); // alpha (zoom and density fades)
  let n = 0, nBike = 0, hitR = 0, capK = 1, lightBl = 0, lightOl = 0; // capK: the density scale that keeps the view under MAX

  // Movers: chain index, phase (0..2 of the chain: up and back), speed factor, rank (0..1: shown when below the zoom's
  // density), kind draw, paints. One flat set for vehicles, one for boats.
  function movers(lines, gap, salt) {
    let total = 0;
    const per = lines.map((pl) => { const k = Math.max(1, Math.round(pl.len / (gap * R))); total += k; return k; });
    const m = { lines, first: new Int32Array(lines.length + 1), phase: new Float32Array(total), speed: new Float32Array(total),
      rank: new Float32Array(total), kr: new Float32Array(total), col: new Uint8Array(total),
      sh: new Uint8Array(total), cg: new Uint8Array(total), tourist: new Uint8Array(lines.length) };
    let k = 0;
    lines.forEach((pl, i) => {
      m.first[i] = k;
      for (let j = 0; j < per[i]; j++, k++) {
        m.phase[k] = (2 * (j + hash2(i * 31 + salt, j))) / per[i];
        m.speed[k] = 0.7 + 0.6 * hash2(i, j * 7 + salt);
        m.rank[k] = hash2(j + salt, i * 5);
        m.kr[k] = hash2(i * 17 + salt, j * 11 + 3);
        m.col[k] = Math.floor(hash2(i * 13, j + salt) * 251);
        m.sh[k] = Math.floor(hash2(j * 19 + salt, i) * 251);
        m.cg[k] = Math.floor(hash2(i + 7, j * 23 + salt) * 251);
      }
    });
    m.first[lines.length] = k;
    return m;
  }
  let vehRegionAt = null;
  function build(infra, places) {
    const roads = chainRoads(grid, infra?.roads || [], 1);
    const elev = app.w.raw.elev, water = app.w.water;
    const height = (x, y) => { const c = grid.cellAt(x, y); return c < 0 || !elev ? null : water?.[c] ? -1e4 : elev[c]; };
    const rivers = (app.w.raw.rivers || []).filter((r) => r.rank <= BOAT_RANK && r.pts?.length >= 4).map((r) => {
      const pl = polyline(r.pts);
      pl.rank = r.rank; pl.fr = riverFrac(pl, height); // the drawn width along it (boats keep inside it)
      return pl;
    }).filter((pl) => pl.len > 0);
    model = { bikes: movers(roads, BIKE_GAP, 1), boats: movers(rivers, BOAT_GAP, 2) };
    // each road chain's vehmix region (its midpoint's nearest former provincial seat) and setting (urban within 1.5 hex
    // radii of a city seat), for the regional v2 vehicles
    const seats = (app.data.cities || []).filter((c) => c.x != null);
    if (VM) model.bikes.vr = roads.map((pl) => { const q = pl.n >> 1, x = pl.xy[2 * q], y = pl.xy[2 * q + 1];
      return { region: vehRegionAt(VM, x, y), setting: seats.some((c) => (c.x - x) ** 2 + (c.y - y) ** 2 < (1.5 * R) ** 2) ? "urban" : "rural" }; });
    // chains that pass through an old quarter carry cyclos too
    const centres = (app.data.cities || []).filter((c) => TOURIST.includes(c.name) && c.x != null).map((c) => [c.x, c.y]);
    const ha = (places?.towns || []).find((x) => x.name === "Hội An");
    if (ha) centres.push([ha.x, ha.y]);
    const r2 = (TOURIST_R * R) ** 2;
    roads.forEach((pl, i) => {
      for (let q = 0; q < pl.n && !model.bikes.tourist[i]; q++) for (const [cx, cy] of centres) {
        if ((pl.xy[2 * q] - cx) ** 2 + (pl.xy[2 * q + 1] - cy) ** 2 < r2) { model.bikes.tourist[i] = 1; break; }
      }
    });
    app.requestDraw();
  }
  function ensure() {
    if (model || loading) return;
    loading = true;
    const opt = (nm) => app.loadData(nm).catch(() => null);
    Promise.all([app.loadData("infrastructure"), opt("places"), opt("diversity"), opt("vehmix"), import("./atlas-v.js").catch(() => null), import("../../core/life.js").catch(() => null)]).then(([infra, places, div, vm, av, life]) => {
      setMix(div?.mix); VM = av && life ? vm : null; AV = av; vehRegionAt = life?.vehRegionAt;
      mixYear = NaN;
      build(infra, places);
    }, (e) => console.warn("street: infrastructure failed to load", e));
  }

  // the mix of the timeline's year (cumulative shares over VEH), recomputed when the year changes
  let mixYear = NaN, cum = null, cumT = null;
  function mixes(year) {
    const y = year ?? new Date().getFullYear();
    if (y === mixYear) return;
    mixYear = y; cum = mixFor(y); cumT = mixFor(y, { tourist: true });
  }

  // One set of movers into the sprite arrays; returns false when MAX is reached. side: keep right by this much (world);
  // boats (side < 0): a third of the river's drawn half-width there, s the scale. zf: the zoom fade.
  function place(m, v, pad, density, speed, side, tm, boats, s, Rpx, zf) {
    const L = m.lines;
    for (let i = 0; i < L.length; i++) {
      const pl = L[i];
      if (pl.x1 < v.x0 - pad || pl.x0 > v.x1 + pad || pl.y1 < v.y0 - pad || pl.y0 > v.y1 + pad) continue;
      const c = m.tourist[i] ? cumT : cum, wm = boats ? mouthPx(pl.rank, s, Rpx) / s : 0;
      for (let k = m.first[i], e = m.first[i + 1]; k < e; k++) {
        if (m.rank[k] >= density) continue;
        const kd = boats ? BOAT0 + Math.floor(m.kr[k] * BOATS.length) : pick(c, m.kr[k]);
        const vs = boats ? 1 : VEH[kd].speed;
        moverAt(pl, m.phase[k], m.speed[k] * vs * speed, tm, boats ? 0 : side, R); // (keeps right: map y points down)
        if (boats) { // a third of the half-width drawn there
          const fr = pl.fr[P.i] + ((pl.fr[P.i + 1] ?? pl.fr[P.i]) - pl.fr[P.i]) * P.f, sd = 0.33 * Math.max(0.35 / s, (wm * fr) / 2); // (the river's width between its vertices: no sideways hop at each one)
          P.x -= P.dy * sd; P.y += P.dx * sd;
        }
        const x = P.x, y = P.y;
        if (x < v.x0 - pad || x > v.x1 + pad || y < v.y0 - pad || y > v.y1 + pad) continue;
        const rv = !boats && VM && m.vr?.[i];
        v2[n] = rv ? AV.pickV(VM, rv.region, rv.setting, (m.col[k] * 251 + m.sh[k]) / 63001, WXV) : null;
        sx[n] = x; sy[n] = y; hx[n] = P.dx; hy[n] = P.dy; kind[n] = kd; col[n] = m.col[k]; shirt[n] = m.sh[k]; cargo[n] = m.cg[k];
        al[n] = zf * Math.min(1, (density - m.rank[k]) / 0.06);
        if (++n >= MAX) return false;
      }
    }
    return true;
  }

  // --- quads batched by layer × paint (linked lists, preallocated) -----------------------------------------------------
  const NQ = MAX * 6, NP = PAL.length;
  const qv = new Float32Array(NQ * 8), qnext = new Int32Array(NQ), qhead = new Int32Array(4 * NP);
  let nq = 0;
  function quad(x, y, dx, dy, a0, a1, hw, paint, layer) {
    if (nq >= NQ) return;
    const nx = -dy * hw, ny = dx * hw, o = nq * 8;
    const fx = x + dx * a1, fy = y + dy * a1, bx = x + dx * a0, by = y + dy * a0;
    qv[o] = fx + nx; qv[o + 1] = fy + ny; qv[o + 2] = fx - nx; qv[o + 3] = fy - ny;
    qv[o + 4] = bx - nx; qv[o + 5] = by - ny; qv[o + 6] = bx + nx; qv[o + 7] = by + ny;
    const b = layer * NP + paint;
    qnext[nq] = qhead[b]; qhead[b] = nq++;
  }
  // np: how many parts to draw (LOD: under DETAIL_RPX only the body and the next part, the rest is under a pixel)
  function sprite(K, x, y, dx, dy, u, ol, p, sh, cg, np) {
    const h = K.len / 2, P0 = K.parts, m = Math.min(np, P0.length);
    quad(x, y, dx, dy, (-h - ol) * u, (h + ol) * u, (K.wid / 2 + ol) * u, 0, 0); // outline / shadow
    for (let i = 0; i < m; i++) {
      const q = P0[i], c = q[3];
      const paint = c >= 0 ? c : c === -1 ? K.paints[p % K.paints.length] : c === -2 ? SHIRTS[sh % SHIRTS.length] : K.cargo[cg % K.cargo.length];
      quad(x, y, dx, dy, q[0] * u, q[1] * u, q[2] * u, paint, q[4]);
    }
  }
  function flush(ctx) {
    for (let layer = 0; layer < 4; layer++) {
      ctx.globalAlpha = layer ? 0.95 : 0.55;
      for (let c = 0; c < NP; c++) {
        let q = qhead[layer * NP + c];
        if (q < 0) continue;
        ctx.beginPath();
        for (; q >= 0; q = qnext[q]) {
          const o = q * 8;
          ctx.moveTo(qv[o], qv[o + 1]); ctx.lineTo(qv[o + 2], qv[o + 3]); ctx.lineTo(qv[o + 4], qv[o + 5]); ctx.lineTo(qv[o + 6], qv[o + 7]); ctx.closePath();
        }
        ctx.fillStyle = PAL[c];
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  const Q = spriteQueue(MAX), V2 = [];
  let era = "motorbike";
  function draw(ctx, cam, f, tm) {
    n = 0; nBike = 0;
    era = eraOf(app.timeline?.year); // (kept for app.street.era; the mix itself comes from mixFor)
    const Rpx = R * cam.scale;
    seen = false;
    if (!on || f.still || Rpx < BIKE_RPX) return;
    ensure();
    if (!model) return;
    mixes(app.timeline?.year);
    const s = cam.scale, v = cam.view(), pad = 20 / s;
    sky(cam);
    // fewer after midnight (the flows rhythm: 0.35 … 1, illustrative), scaled down for all when the view is full
    const density = Math.min(1, 0.3 + 0.7 * (Rpx - BIKE_RPX) / (FULL_RPX - BIKE_RPX)) * (0.55 + 0.45 * rush) * capK;
    const roadW = Math.min(5.5, Math.max(1.1, Rpx * 0.06)) / s; // the national road's width (improvements.js roadWidths)
    let full = false;
    if (app.mapArt?.on?.roads !== false) full = !place(model.bikes, v, pad, density, BIKE_SPEED * R, roadW * 0.28, tm, false, s, Rpx, ramp(Rpx, BIKE_RPX, BIKE_RPX + 12));
    nBike = n;
    if (Rpx >= BOAT_RPX && n < MAX) full = !place(model.boats, v, pad, density, BOAT_SPEED * R, 0, tm, true, s, Rpx, ramp(Rpx, BOAT_RPX, BOAT_RPX + 12)) || full;
    capK = full ? capK * 0.85 : n < MAX * 0.8 ? Math.min(1, capK * 1.03) : capK;
    if (!n) return;
    seen = true;
    // sizes in css px → world: a motorbike's length, a boat's length
    const bl = Math.min(9, Math.max(3.4, Rpx * 0.1)) / s, ol = Math.min(13, Math.max(5.5, Rpx * 0.16)) / s;
    hitR = Math.max(bl, ol); lightBl = bl; lightOl = ol;
    if (atlasReady(app)) { // the rendered sprites (atlas.js): one drawImage each, y-sorted; the vector shapes are the fallback
      const P = f.PRIORITY?.moving ?? 0, vOk = !!AV && AV.atlasVReady(app);
      for (let k = 0; k < n; k++) {
        const boat = kind[k] >= BOAT0;
        // (the map's shared declutter: a bike or boat passing under an icon or a label is left out while it does)
        if (f.claim) { const h = (boat ? ol : bl) * 0.5; if (!f.claim(sx[k] - h, sy[k] - h, sx[k] + h, sy[k] + h, P)) continue; }
        if (v2[k] && vOk) { V2.push(k); continue; }
        Q.push(boat ? BOAT_SPRITE[kind[k] - BOAT0] : VEH[kind[k]].id, col[k], hx[k], hy[k], tm + col[k] * 0.13, sx[k], sy[k],
          boat ? ol * BOATS[kind[k] - BOAT0].len : bl, Math.round(al[k] * 16) / 16);
      }
      Q.flush(ctx);
      for (const k of V2) { ctx.globalAlpha = Math.round(al[k] * 16) / 16; AV.drawSpriteV(ctx, v2[k].id, v2[k].v, hx[k], hy[k], tm + col[k] * 0.13, sx[k], sy[k], bl); }
      ctx.globalAlpha = 1; V2.length = 0;
      return;
    }
    nq = 0; qhead.fill(-1);
    const edge = 0.6 / s; // outline width (world)
    const np = Rpx < DETAIL_RPX ? 2 : 9;
    for (let k = 0; k < n; k++) {
      const boat = kind[k] >= BOAT0, K = boat ? BOATS[kind[k] - BOAT0] : KINDS[kind[k]], u = boat ? ol : bl;
      sprite(K, sx[k], sy[k], hx[k], hy[k], u, edge / u, col[k], shirt[k], cargo[k], np);
    }
    flush(ctx);
  }

  // --- night: once a second, how dark it is at the view centre and the hour's traffic -------------------------------
  let skyAt = -1e9, night = 0, rush = 1;
  const WXV = { month: 0, rain: 0 }; // the v2 pick's month and rain (mm/h, GFS at the view centre; stale = none)
  function sky(cam) {
    const now = performance.now();
    if (now - skyAt < 1000) return;
    skyAt = now;
    const ms = app.daynight?.now?.() ?? Date.now(), [lon, lat] = mapToLonLat(cam.x, cam.y);
    WXV.month = vnParts(ms).m; WXV.rain = freshWeather(wxAt(freshDoc(app.atmos?.doc, ms), lon, lat, ms))?.mm ?? 0;
    rush = rhythm(vnHour(ms));
    night = app.daynight?.on ? 1 - app.daynight.daylight(cam.x, cam.y) : 0;
  }
  // Head- and tail-lights (a warm cone ahead, a red dot behind) and boat lamps, three fills for all, added light.
  function lights(ctx, bl, ol) {
    const a = Math.min(1, (night - 0.25) * 2.5);
    if (a <= 0) return;
    ctx.globalCompositeOperation = "lighter";
    for (let pass = 0; pass < 3; pass++) {
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        if (al[k] < 0.3) continue;
        const x = sx[k], y = sy[k], dx = hx[k], dy = hy[k];
        if (kind[k] >= BOAT0) {
          if (pass === 2) { const r = ol * 0.18; ctx.rect(x - r, y - r, 2 * r, 2 * r); }
          continue;
        }
        if (pass === 2) continue;
        const h = VEH[kind[k]].len * bl * 0.5, w = VEH[kind[k]].wid * bl * 0.5;
        if (pass === 0) { // the beam: from the front, 1.3 lengths of a motorbike ahead
          const fx = x + dx * h, fy = y + dy * h, L = bl * 1.3, sp = w + bl * 0.3;
          ctx.moveTo(fx - dy * w * 0.6, fy + dx * w * 0.6); ctx.lineTo(fx + dx * L - dy * sp, fy + dy * L + dx * sp);
          ctx.lineTo(fx + dx * L + dy * sp, fy + dy * L - dx * sp); ctx.lineTo(fx + dy * w * 0.6, fy - dx * w * 0.6); ctx.closePath();
        } else { const r = bl * 0.09, bx = x - dx * h, by = y - dy * h; ctx.rect(bx - r, by - r, 2 * r, 2 * r); }
      }
      ctx.globalAlpha = a * (pass === 0 ? 0.22 : 0.9);
      ctx.fillStyle = pass === 0 ? "#ffe6a8" : pass === 1 ? "#ff3b2a" : "#ffd27a";
      ctx.fill();
    }
    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  const perf = app.perf ? (app.perf.street = []) : [];
  const cap = M.frameCap(1000 / 30);
  let clock = 0, clockAt = 0;
  const running = () => on && seen && !M.idle;
  M.register({
    id: "street", z: 87, belowLabels: true,
    active: () => running() && cap.due(),
    draw(ctx, cam, _a, f) {
      const t0 = performance.now();
      if (running()) { clock += clockAt ? Math.min(t0 - clockAt, 250) : 0; clockAt = t0; } else clockAt = 0;
      cap.drew();
      draw(ctx, cam, f, clock / 1000);
      if (n && perf.push(performance.now() - t0) > 240) perf.shift();
    },
  });
  // the lights above the night shade (90), so they glow; from the sprites placed this frame
  M.register({
    id: "street-lights", z: 91, belowLabels: true,
    active: () => false, // (frames come from the street item)
    draw(ctx, cam, _a, f) {
      if (!n || f.still || night <= 0.25) return;
      const t0 = performance.now();
      lights(ctx, lightBl, lightOl);
      if (perf.length) perf[perf.length - 1] += performance.now() - t0;
    },
  });

  const labelOf = (k) => (k >= BOAT0 ? BOAT_LABEL[k - BOAT0] : VEH[k].label);
  // Hover: a static layer that draws nothing and hit-tests the sprites drawn last frame.
  app.registerStaticLayer({
    id: "street", z: 94, snapshot: false,
    visible: () => on,
    draw() {},
    hit(x, y) {
      if (!M.enabled) return null;
      let best = -1, bd = hitR * hitR;
      for (let k = 0; k < n; k++) {
        const d = (x - sx[k]) ** 2 + (y - sy[k]) ** 2;
        if (d < bd) { bd = d; best = k; }
      }
      return best < 0 ? null : { kind: kind[best] };
    },
    tooltip: (o) => `<b>${t(labelOf(o.kind))}</b><br><span class="muted">${t(NOTE)}</span>`,
  });

  const kindName = (k) => (k >= BOAT0 ? "boat" : VEH[k].cls === "bike" ? (VEH[k].id === "bicycle" ? "bicycle" : "bike") : "car");
  app.street = {
    drawn: () => n,
    at: (k) => (k < n ? { x: sx[k], y: sy[k], kind: kindName(kind[k]), type: k < n && kind[k] >= BOAT0 ? ["sampan", "ghe", "motorboat"][kind[k] - BOAT0] : VEH[kind[k]].id } : null),
    /** Count of each kind drawn last frame ({scooter: 12, sedan: 3, sampan: 1, …}). */
    census() { const o = {}; for (let k = 0; k < n; k++) { const id = this.at(k).type; o[id] = (o[id] || 0) + 1; } return o; },
    get era() { return era; },
    get night() { return night; },
    get model() { return model; },
  };

  app.ui?.addMapToggle?.({
    id: "street", group: "transport", icon: "🛵", default: true, nature: "illustrative", natureNote: "Vehicle mix from survey shares (VHLSS); the vehicles themselves are drawn, not tracked",
    label: t("Street life"),
    title: t("Vehicles on the national roads and boats on the rivers when zoomed in close: scooters, underbones, manual and electric motorbikes, delivery and goods-laden bikes, bicycles, cyclos in the old quarters, cars of every body type, taxis, buses, sleeper coaches and trucks; sampans, wooden boats and motorboats. The mix follows the timeline's year: bicycles in the 1990s, few cars before 2010, no electric scooters before 2018. Generic shapes, no brands. Illustrative, not traffic data: the shares follow registration and sales statistics where they exist (see the sources), the roads are OpenStreetMap's national roads (no motorbikes on expressways). Off with Effects off or reduced motion.") +
      ` ${t("By night: headlights and tail-lights on the road, a lamp on each boat; fewer vehicles after midnight (illustrative).")}`,
    get: () => on,
    set: (v) => { on = !!v; app.requestDraw(); },
  });
}
