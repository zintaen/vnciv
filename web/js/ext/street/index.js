// Street life at close zoom (illustrative): road vehicles of the entity catalog (core/entities query; class shares:
// calibrate.js) on the drawn expressways and national roads (geom.js roadDrawn, improvements.js roadGround), in
// platoons, by the hour (flows/model.js roadLevel); boats on the bigger rivers. Drawn by the 2.5D layer (atlas.js).
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { loadRoads, roadLines, polyline, P, hash2, moverAt, mouthPx, riverFrac, ramp, roadDrawn } from "./geom.js";
import { vnHour, roadLevel } from "../flows/model.js";
import { eraOf } from "../people/plan.js";
import { setMix } from "./mix.js";
import { MOTO_M as MOTO_LEN } from "../twofive/kinds.js";
import { spriteQueue } from "./atlas.js";
import { freshDoc, weatherAt as wxAt, freshWeather, rainLevel, vnParts } from "../../core/clock.js";
import { mapToLonLat } from "../../core/util.js";
import { roadWidths, roadGround, roadLanes } from "../../render/art/improvements.js";
import { symbolPxPerM } from "../../core/scale.js";

const MAX = 600; // sprites drawn at most per frame
const BIKE_RPX = 20, BOAT_RPX = 24; // hex radius (css px) from which they show; density rises up to FULL_RPX
const FULL_RPX = 60;
const ROAD_GAP = 1.5, BOAT_GAP = 2.5; // hex radii of road loop between platoons (mean) / of river per boat at full density
const BIKE_SPEED = 0.45, BOAT_SPEED = 0.1; // hex radii per second (illustrative); expressways ×EXP_SPEED
const EXP_SPEED = 1.6;
const BOAT_RANK = 6; // rivers of rank ≤ this (1 = biggest) carry boats
const NOTE = "Illustrative, not traffic data: which kinds are on a road follows the entity catalog (region, setting, hour, weather) scaled to the year by registrations and sales where data exists (diversity.json); the rest is illustrative";
const BOAT_LEN = [1, 1.3, 0.8]; // river boats (units of the boat sprite's length)
const BOAT_LABEL = ["Sampan", "Ghe (wooden river boat)", "Small motorboat"];
const BOAT_SPRITE = ["sampan", "ghe", "motorboat"]; // their sprites (atlas.js)

export function install(app) {
  const M = app.motion;
  if (!M?.register) return;
  const w = app.w, grid = w.grid, R = grid.R;
  let on = true, model = null, loading = false, seen = false, E = null, life = null, ground = null, calibrate = null;

  // per drawn sprite: position, heading, archetype (or a boat index), variant, alpha, length and width (motorbike units)
  const sx = new Float32Array(MAX), sy = new Float32Array(MAX), hx = new Float32Array(MAX), hy = new Float32Array(MAX);
  const arch = new Array(MAX).fill(null), boat = new Int8Array(MAX), col = new Uint8Array(MAX), al = new Float32Array(MAX);
  const ln = new Float32Array(MAX), wd = new Float32Array(MAX), cw = new Float32Array(MAX);
  let n = 0, hitR = 0, lightBl = 0, lightOl = 0;
  const HB = 64, hist = new Float32Array(HB);

  // Road movers in platoons: along each chain's loop (up and back, 2 × its length) platoons of 1–5 at a few vehicle
  // lengths apart, gaps between platoons drawn from an exponential law; a platoon shares its speed and its rank (so a
  // quiet hour drops whole platoons and leaves gaps).
  function roadMovers(lines) {
    const ph = [], sp = [], rk = [], kr = [], cl = [], first = new Int32Array(lines.length + 1);
    lines.forEach((pl, i) => {
      first[i] = ph.length;
      const loop = 2 * pl.len;
      let s = hash2(i, 401) * ROAD_GAP * R, p = 0;
      while (s < loop) {
        const size = 1 + Math.floor(hash2(i * 7 + p, 402) ** 2 * 5), speed = 0.75 + 0.5 * hash2(p, i + 403), rank = hash2(i + 404, p * 3);
        for (let j = 0; j < size && s < loop; j++) {
          ph.push(s / pl.len); sp.push(speed); rk.push(rank); kr.push(hash2(i * 13 + j, p + 405)); cl.push(Math.floor(hash2(p + j, i + 406) * 251));
          s += (0.09 + 0.06 * hash2(p * 5 + j, i)) * R; // a few vehicle lengths behind the one ahead
        }
        s += -Math.log(1 - 0.98 * hash2(i + p, 407)) * ROAD_GAP * R; p++;
      }
    });
    first[lines.length] = ph.length;
    const F = (a) => Float32Array.from(a);
    return { lines, first, phase: F(ph), speed: F(sp), rank: F(rk), kr: F(kr), col: Uint8Array.from(cl) };
  }
  function boatMovers(lines) {
    let total = 0;
    const per = lines.map((pl) => { const k = Math.max(1, Math.round(pl.len / (BOAT_GAP * R))); total += k; return k; });
    const m = { lines, first: new Int32Array(lines.length + 1), phase: new Float32Array(total), speed: new Float32Array(total),
      rank: new Float32Array(total), kr: new Float32Array(total), col: new Uint8Array(total) };
    let k = 0;
    lines.forEach((pl, i) => {
      m.first[i] = k;
      for (let j = 0; j < per[i]; j++, k++) {
        m.phase[k] = (2 * (j + hash2(i * 31 + 2, j))) / per[i];
        m.speed[k] = 0.7 + 0.6 * hash2(i, j * 7 + 2);
        m.rank[k] = hash2(j + 2, i * 5);
        m.kr[k] = hash2(i * 17 + 2, j * 11 + 3);
        m.col[k] = Math.floor(hash2(i * 13, j + 2) * 251);
      }
    });
    m.first[lines.length] = k;
    return m;
  }

  // each road chain's catalog context: region (vehmix.json, as core/life names them), setting by the nearest provincial
  // seat (city within 1.5 hex radii, town within 3, else countryside), a seaport within 2 hex radii, the lane
  const chainCtx = (pl, cls, VM, seats, ports) => { const q = pl.n >> 1; return ctxAt(pl.xy[2 * q], pl.xy[2 * q + 1], cls, VM, seats, ports); };
  function ctxAt(x, y, cls, VM, seats, ports) {
    let d = Infinity;
    for (const c of seats) d = Math.min(d, (c.x - x) ** 2 + (c.y - y) ** 2);
    const port = ports.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < (2 * R) ** 2);
    const region = life.regionOf({ vr: life.vehRegionAt(VM, x, y), lat: mapToLonLat(x, y)[1] });
    const landcover = d < (1.5 * R) ** 2 ? "city" : d < (3 * R) ** 2 ? "town" : "village";
    return { region, landcover, place: port ? "harbour" : "road", lane: cls ? "road" : "highway" };
  }
  function build(infra, vm) {
    ground = roadGround(w, infra?.bridges);
    const seats = (app.data.cities || []).filter((c) => c.x != null), ports = infra?.ports || [];
    const roads = [0, 1].map((cls) => roadLines(infra, cls));
    const elev = w.raw.elev, water = w.water;
    const height = (x, y) => { const c = grid.cellAt(x, y); return c < 0 || !elev ? null : water?.[c] ? -1e4 : elev[c]; };
    const rivers = (w.raw.rivers || []).filter((r) => r.rank <= BOAT_RANK && r.pts?.length >= 4).map((r) => {
      const pl = polyline(r.pts);
      pl.rank = r.rank; pl.fr = riverFrac(pl, height); // the drawn width along it (boats keep inside it)
      return pl;
    }).filter((pl) => pl.len > 0);
    model = { vm, seats, ports, roads: roads.map((L, cls) => Object.assign(roadMovers(L), { cls, ctx: L.map((pl) => chainCtx(pl, cls, vm, seats, ports)) })), boats: boatMovers(rivers) };
    app.requestDraw();
  }
  function ensure() {
    if (model || loading) return;
    loading = true;
    const opt = (nm) => app.loadData(nm).catch(() => null);
    Promise.all([loadRoads(app), opt("diversity"), opt("vehmix"), import("../../core/entities.js"), import("../../core/life.js"), import("./calibrate.js")]).then(async ([infra, div, vm, ent, lf, cal]) => {
      setMix(div?.mix); E = ent; life = lf; calibrate = cal.calibrate;
      await ent.loadDomain("vehicle", { base: new URL("data/catalog/", document.baseURI).href });
      build(infra, vm);
    }, (e) => console.warn("street: infrastructure failed to load", e));
  }

  // --- the catalog's mix: cumulative weights per chain context, recomputed when the hour, day, weather or year changes ----
  let mixKey = "", cums = new Map();
  const WX = { month: 0, h: 12, rain: 0, day: null };
  function cumFor(c) {
    const k = `${c.region}|${c.landcover}|${c.place}|${c.lane}`;
    let q = cums.get(k);
    if (q) return q;
    const rain = rainLevel(WX.rain) > 0 ? 1 : 0;
    const ks = calibrate(E.query("vehicle", { ...c, month: WX.month, h: WX.h, day: WX.day, mood: { rain, raincoat: rain ? 0.6 : 0 } })
      .map((r) => ({ a: E.archetype(r.id), w: r.w })).filter((r) => r.a), null);
    let s = 0;
    for (const r of ks) s += r.w;
    let acc = 0;
    q = ks.map((r) => ({ a: r.a, c: (acc += r.w / s) }));
    cums.set(k, q);
    return q;
  }
  const pickFrom = (q, r) => { for (const e of q) if (r < e.c) return e.a; return q.length ? q[q.length - 1].a : null; };
  // the archetype's length and width in motorbike lengths (its true size, as the 2.5D layer draws it)
  const dims = (a) => { const m = a.visual?.scale?.true_m; return m ? [Math.max(m[0], m[2]) / MOTO_LEN, Math.min(m[0], m[2]) / MOTO_LEN] : [1, 0.4]; };

  // One set of movers into the sprite arrays; returns false when MAX is reached. side: keep right by this much (world);
  // boats: a third of the river's drawn half-width there, s the scale. zf: the zoom fade.
  function place(m, v, pad, density, speed, side, tm, isBoat, s, Rpx, zf, lane = 0) {
    const L = m.lines;
    for (let i = 0; i < L.length; i++) {
      const pl = L[i];
      if (pl.x1 < v.x0 - pad || pl.x0 > v.x1 + pad || pl.y1 < v.y0 - pad || pl.y0 > v.y1 + pad) continue;
      const wm = isBoat ? mouthPx(pl.rank, s, Rpx) / s : 0, q = isBoat ? null : cumFor(m.ctx[i]);
      for (let k = m.first[i], e = m.first[i + 1]; k < e; k++) {
        if (m.rank[k] >= density) continue;
        const a = isBoat ? null : pickFrom(q, m.kr[k]);
        if (!isBoat && !a) continue;
        moverAt(pl, m.phase[k], m.speed[k] * speed, tm, isBoat ? 0 : side, R); // (keeps right: map y points down)
        let car = lane;
        if (isBoat) { // a third of the half-width drawn there
          const fr = pl.fr[P.i] + ((pl.fr[P.i + 1] ?? pl.fr[P.i]) - pl.fr[P.i]) * P.f, sd = 0.33 * Math.max(0.35 / s, (wm * fr) / 2); // (the river's width between its vertices: no sideways hop at each one)
          P.x -= P.dy * sd; P.y += P.dx * sd;
          car = wm * fr * s;
        }
        const x = P.x, y = P.y;
        if (x < v.x0 - pad || x > v.x1 + pad || y < v.y0 - pad || y > v.y1 + pad) continue;
        if (!isBoat && (!ground(x, y) || !ground(x + P.dy * side, y - P.dx * side))) continue; // (its lane and the road's middle on the road's ground: improvements.js roadGround)
        // (not on a hex road a scene square's veil hides: there the square's own streets and shared sim carry the traffic;
        // a hex-road motorbike drove on through the veiled middle of Quy Nhơn, off every drawn street, loop 2D)
        if (!isBoat && Rpx >= 110 && (app.streets?.veiledAt?.(x, y, Rpx) ?? 0) > 0.5) continue;
        sx[n] = x; sy[n] = y; hx[n] = P.dx; hy[n] = P.dy; col[n] = m.col[k]; cw[n] = car;
        if (isBoat) { boat[n] = Math.floor(m.kr[k] * BOAT_SPRITE.length); arch[n] = null; ln[n] = BOAT_LEN[boat[n]]; wd[n] = 0.3; }
        else { boat[n] = -1; arch[n] = a; const d = dims(a); ln[n] = d[0]; wd[n] = d[1]; }
        al[n] = zf * Math.min(1, (density - m.rank[k]) / 0.06);
        if (++n >= MAX) return false;
      }
    }
    return true;
  }

  // The density that keeps the view under MAX, from the view alone: the movers' ranks on the lines in view, each line by
  // the share of its box in view (not where its movers happen to be, nor last frame's count: a feedback that re-picked
  // 2-5% of the traffic every frame through a zoom, loop 2D "sliding"). A smaller view only raises it: zooming in adds.
  function capDensity(d0, v, pad, Rpx, roadsOn) {
    hist.fill(0);
    let tot = 0;
    const X0 = v.x0 - pad, X1 = v.x1 + pad, Y0 = v.y0 - pad, Y1 = v.y1 + pad;
    const count = (m) => {
      for (let i = 0; i < m.lines.length; i++) {
        const pl = m.lines[i];
        if (pl.x1 < X0 || pl.x0 > X1 || pl.y1 < Y0 || pl.y0 > Y1) continue;
        const wx = pl.x1 - pl.x0, wy = pl.y1 - pl.y0, ox = Math.min(pl.x1, X1) - Math.max(pl.x0, X0), oy = Math.min(pl.y1, Y1) - Math.max(pl.y0, Y0);
        const f = (wx > 1e-6 ? ox / wx : 1) * (wy > 1e-6 ? oy / wy : 1);
        for (let k = m.first[i], e = m.first[i + 1]; k < e; k++) if (m.rank[k] < d0) { hist[Math.floor(m.rank[k] * HB)] += f; tot += f; }
      }
    };
    for (const m of model.roads) if (roadDrawn(roadsOn, m.cls, Rpx)) count(m);
    if (Rpx >= BOAT_RPX) count(model.boats);
    const cap = MAX * 0.7;
    if (tot <= cap) return d0;
    let acc = 0;
    for (let b = 0; b < HB; b++) { if (acc + hist[b] > cap) return Math.min(d0, (b + (cap - acc) / hist[b]) / HB); acc += hist[b]; }
    return d0;
  }

  const Q = spriteQueue(MAX);
  let era = "motorbike";
  function draw(ctx, cam, f, tm) {
    n = 0;
    era = eraOf(null);
    const Rpx = R * cam.scale;
    seen = false;
    if (!on || f.still || Rpx < BIKE_RPX) return;
    ensure();
    if (!model) return;
    const s = cam.scale, v = cam.view(), pad = 20 / s;
    sky(cam);
    // the hour's traffic (roadLevel: rush hours, quiet nights, Tết), scaled down for all when the view is full
    const { inter, major } = roadWidths(Rpx), roadsOn = app.mapArt?.on?.roads;
    const density = capDensity(Math.min(1, 0.3 + 0.7 * (Rpx - BIKE_RPX) / (FULL_RPX - BIKE_RPX)) * Math.min(1, 0.25 + 0.75 * level), v, pad, Rpx, roadsOn);
    let full = false;
    for (const m of model.roads) { // (only where the road layer draws that class: roadDrawn)
      if (full || !roadDrawn(roadsOn, m.cls, Rpx)) continue;
      const hw = (m.cls ? major : inter) / 2 / s;
      full = !place(m, v, pad, density, BIKE_SPEED * R * (m.cls ? 1 : EXP_SPEED), hw * 0.5, tm, false, s, Rpx, ramp(Rpx, BIKE_RPX, BIKE_RPX + 12), (2 * hw * s) / roadLanes(m.cls));
    }
    if (Rpx >= BOAT_RPX && n < MAX) full = !place(model.boats, v, pad, density, BOAT_SPEED * R, 0, tm, true, s, Rpx, ramp(Rpx, BOAT_RPX, BOAT_RPX + 12)) || full;
    if (!n) return;
    seen = true;
    // sizes in css px → world: a motorbike's length, a boat's length
    const bl = (symbolPxPerM(Rpx) * MOTO_LEN) / s, ol = Math.min(13, Math.max(5.5, Rpx * 0.16)) / s;
    hitR = Math.max(bl, ol); lightBl = bl; lightOl = ol;
    const PR = f.PRIORITY?.moving ?? 0;
    for (let k = 0; k < n; k++) {
      const isB = boat[k] >= 0, u = isB ? ol : bl;
      // (the map's shared declutter: a vehicle or boat passing under an icon or a label is left out while it does; the
      // crowds' figures, drawn over the traffic, do not hide it: their boxes move every frame, and the traffic under
      // them came and went, 3-5% of it a frame and twice that through a pinch, loop 2D "sliding"); nor do the labels:
      // the layer draws under them (belowLabels: the label clip, from Rpx 5) and slides under a name instead of
      // blinking out at its box's edge (a third of the traffic, every frame, at rest)
      if (f.free) { const h = u * 0.5, b = [sx[k] - h, sy[k] - h, sx[k] + h, sy[k] + h]; if (!f.free(b[0], b[1], b[2], b[3], f.PRIORITY.crowd + 1, f.PRIORITY.site)) continue; f.declutter.seed([b], PR, "street"); }
      Q.push(isB ? BOAT_SPRITE[boat[k]] : arch[k], col[k], hx[k], hy[k], tm + col[k] * 0.13, sx[k], sy[k], isB ? ol * ln[k] : bl, Math.round(al[k] * 16) / 16, cw[k]);
    }
    Q.flush(ctx);
  }

  // --- once a second: how dark it is at the view centre, the hour's traffic, and the catalog's context -------------------
  let skyAt = -1e9, night = 0, level = 1;
  function sky(cam) {
    const now = performance.now();
    if (now - skyAt < 1000) return;
    skyAt = now;
    const ms = app.daynight?.now?.() ?? Date.now(), [lon, lat] = mapToLonLat(cam.x, cam.y);
    const p = vnParts(ms), day = life.dayOf(ms);
    WX.month = p.m; WX.h = vnHour(ms); WX.day = day; WX.rain = freshWeather(wxAt(freshDoc(app.atmos?.doc, ms), lon, lat, ms))?.mm ?? 0;
    level = roadLevel(WX.h, day);
    night = app.daynight?.on ? 1 - app.daynight.daylight(cam.x, cam.y) : 0;
    const key = `${Math.floor(WX.h)}|${p.m}|${day.tet}|${day.tetRun}|${rainLevel(WX.rain) > 0}`;
    if (key !== mixKey) { mixKey = key; cums = new Map(); }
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
        if (boat[k] >= 0) {
          if (pass === 2) { const r = ol * 0.18; ctx.rect(x - r, y - r, 2 * r, 2 * r); }
          continue;
        }
        if (pass === 2) continue;
        const h = ln[k] * bl * 0.5, wv = wd[k] * bl * 0.5;
        if (pass === 0) { // the beam: from the front, 1.3 lengths of a motorbike ahead
          const fx = x + dx * h, fy = y + dy * h, L = bl * 1.3, sp = wv + bl * 0.3;
          ctx.moveTo(fx - dy * wv * 0.6, fy + dx * wv * 0.6); ctx.lineTo(fx + dx * L - dy * sp, fy + dy * L + dx * sp);
          ctx.lineTo(fx + dx * L + dy * sp, fy + dy * L - dx * sp); ctx.lineTo(fx + dy * wv * 0.6, fy - dx * wv * 0.6); ctx.closePath();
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

  const labelOf = (o) => (o.boat >= 0 ? t(BOAT_LABEL[o.boat]) : (lang === "vi" ? o.a.name?.vi : o.a.name?.en) || o.a.kind);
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
      return best < 0 ? null : { boat: boat[best], a: arch[best] };
    },
    tooltip: (o) => `<b>${esc(labelOf(o))}</b><br><span class="muted">${esc(t(NOTE))}</span>`,
  });

  app.street = {
    drawn: () => n,
    at: (k) => (k < n ? { x: sx[k], y: sy[k], kind: boat[k] >= 0 ? "boat" : arch[k].class, type: boat[k] >= 0 ? BOAT_SPRITE[boat[k]] : arch[k].id } : null),
    /** Count of each kind drawn last frame ({"vehicle.motorbike.scooter": 12, sampan: 1, …}). */
    census() { const o = {}; for (let k = 0; k < n; k++) { const id = this.at(k).type; o[id] = (o[id] || 0) + 1; } return o; },
    get era() { return era; },
    get night() { return night; },
    get model() { return model; },
    /** A road vehicle (catalog archetype) for a stable draw r at (x, y) on a national road, by the same mix as the street
     *  traffic there (ext/people's commuters ride with it); null until the catalog is in. key: changes when the mix does. */
    vehicleAt(x, y, r) { if (!model) { ensure(); return null; } return pickFrom(cumFor(ctxAt(x, y, 1, model.vm, model.seats, model.ports)), r); },
    get key() { return mixKey; },
  };

  app.ui?.addMapToggle?.({
    id: "street", group: "transport", icon: "🛵", default: true, nature: "illustrative", natureNote: "Vehicle mix from survey shares (VHLSS); the vehicles themselves are drawn, not tracked",
    label: t("Street life"),
    title: t("Vehicles on the expressways and national roads and boats on the rivers when zoomed in close: every kind of the entity catalog that suits the road's region, town or countryside, the hour and the weather (motorbikes, three-wheelers, farm vehicles, cars, taxis, buses, coaches, trucks; container trucks near the seaports; only cars, buses and trucks on the expressways), in platoons, busier at the rush hours and quieter at night and over Tết. Generic shapes, no brands. Illustrative, not traffic data; the roads are OpenStreetMap's. Off with Effects off or reduced motion.") +
      ` ${t("By night: headlights and tail-lights on the road, a lamp on each boat; fewer vehicles after midnight (illustrative).")}`,
    get: () => on,
    set: (v) => { on = !!v; app.requestDraw(); },
  });
}
