// Tiny people and the living things around them (phase I-2 "lively3", people stream): the country at work at every
// zoom, without hovering. Each kind is a switch in Map → Living map; all are ILLUSTRATIVE motion (who, how many, where
// inside a hex) laid over real dates, places and seasons:
//   markets    the 1,828 OpenStreetMap marketplaces (poi.json) fill with people in the morning (a small afternoon
//              market too); the floating markets (OSM names "chợ nổi" / "floating market": Cái Răng, Cái Bè, Ngã Năm…)
//              fill with boats at dawn
//   fields     the rice hexes (living.json) by the month's crop stage (riceStage, USDA FAS calendar): transplanting,
//              tending, harvest with rice drying, buffalo on the northern dykes and duck herds in the Mekong between crops
//   commute    rush hour around 6:30 and 16:30: people stream into the 63 cities and home again; how many from each
//              city's urban population (cities.json); bicycles / motorbikes / cars by the timeline's year (eraOf)
//   lamps      street lights switch on in each city as its own sun goes down (daynight/sun.js), east before west, and
//              twinkle through the night
//   birds      egret flocks fly between paddies and roosts at sunrise and sunset; swiftlets swirl over Khánh Hòa's coast
//   festivals  the festivals of seasons.json on their day (lunar date → solar date): a ring, a crowd and flags; Hội An's
//              lanterns on the night of rằm (lunar day 15, sky/moon.js)
// LOD: at national zoom each is a sparse field of dots (markets pulse, specks in the paddies, streams into the cities),
// people take shape from hex radius 8 px and get hats, stalls, flags and boats closer in. Tap a person (from 8 px): the
// province's guide opens and passes on what they would say, built from the map's data (ext/npc personLines).
// One app.motion item (z 92, above the night shade), 30 fps cap, still while the window is unfocused, nothing with
// Effects off (festival markers stay, still). Sprites are coloured rects batched per colour and alpha band (no
// allocation per frame). Hidden preview: the day–night ?daynight=t2026-02-21T07:00 sets the clock for this too.
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { vnParts, riceStage } from "../living/calendar.js";
import { sunState, elevationAt, mapToLonLat } from "../daynight/sun.js";
import { lunarDay } from "../sky/moon.js";
import { marketLevel, floatingLevel, fieldLevel, rush, WORK, festivalsOn, eraOf, hash } from "./plan.js";
import { farAmount, glowSprite } from "../flows/pulse.js";
import { LOOKS, LOOK_IDS, LOOK_S, LOOK_PAL, lookFor, weatherGrid, weatherAt, exerciseLevel } from "../street/mix.js";
import { atlasReady, spriteQueue } from "../street/atlas.js";

const PERSON_RPX = 8; // hex radius (css px) from which a person is drawn as a person (and can be tapped)
const DETAIL_RPX = 18; // stalls, flags, sheaves, drying mats
const SPRITE_RPX = 12; // from here people, riders, boats and animals are the rendered sprites (street/atlas.js) once loaded
const LOOK_RPX = 48; // every part of a look (scarves, backpacks, bands): only from here are they bigger than a pixel
const CAP = 9000; // rects per frame at most
const HITS = 2000;
// palette (index = colour id)
const COL = ["#f3e6bf", "#c9563f", "#4f74a8", "#d8b74a", "#5a8f5f", "#f2eee4", "#3a2a1e", "#e7b532", "#ffd27a", "#c8281e", "#8a5a2e", "#ff9b3a", "#ffb35c", "#d9d4c8", "#4a6fa8"];
const HAT = 0, RED = 1, BLUE = 2, YEL = 3, GRN = 4, WHITE = 5, DARK = 6, GOLD = 7, LAMP = 8, LRED = 9, HULL = 10, ORANGE = 11, WARM = 12, GREY = 13, CAR = 14;

const CARP = [WHITE, GREY, DARK, CAR, LRED, WHITE]; // car paints (plain, no liveries)
// Looks (street/mix.js): age (children, adults, older people) and clothes (nón lá, áo bà ba, áo dài, office wear, hi-vis,
// school uniform with a red scarf and a backpack, raincoats in the GFS rain, warm clothes under 18 °C, generic patterned
// clothing at northern highland markets). Plain rects in plain colours; no group is named on a person.
const LO = COL.length;
COL.push(...LOOK_PAL);
const LK = LOOK_IDS.map((id) => ({ scale: LOOKS[id].scale, rects: LOOKS[id].rects.map(([x, y, w, h, c]) => [x, y, w, h, c === "S" ? -1 : LO + c]),
  s: LOOK_S[id].map((c) => LO + c) }));
const ELDER = new Set(["elder", "exercise"].map((id) => LOOK_IDS.indexOf(id)));
const SCHOOL = LOOK_IDS.indexOf("school");
// each look's sprite in the atlas (children wear the school look, the morning exercisers the older people's)
const LOOK_SPRITE = LOOK_IDS.map((id) => ({ child: "school", exercise: "elder" })[id] || id);
const NONLA = LOOK_IDS.indexOf("nonla"), AODAI = LOOK_IDS.indexOf("aodai");
// sprite units (per person size ps): a vehicle's unit (a motorbike's length, 1.9 m: street/atlas.js) and one metre on
// the same scale, for people, animals and stalls (at 1.15 ps a metre a person stood twice a motorbike's length)
const VEH_U = 1.05, M_U = VEH_U / 1.9;
const HIGHLAND = ["Cao Bằng", "Điện Biên", "Lai Châu", "Lạng Sơn", "Lào Cai", "Sơn La", "Tuyên Quang"]; // northern highlands
const HIGHLAND_M = 300; // and a market hex at least this high (ETOPO mean, m)
const SOUTH_LAT = 12; // áo bà ba south of this latitude (illustrative)
const NOTE = {
  fields: "Illustrative people: the stage of the rice comes from the crop calendar (USDA FAS), who works where and when is a typical day, not survey data.",
  markets: "Illustrative crowd at an OpenStreetMap marketplace: typical market hours, not counts.",
  commute: "Illustrative rush hour: how many from the city's urban population (NSO), the hours and vehicles typical, not traffic data.",
  festivals: "Held today by the lunar calendar (Vietnamese Wikipedia's festival list; dates by Hồ Ngọc Đức's calendar). The crowd is illustrative.",
  birds: "Illustrative birds, not sightings.",
  lantern: "Illustrative lanterns on the night of the full moon (rằm, computed).",
  exercise: "Illustrative: older people exercising at first light in an OpenStreetMap park.",
};

export function install(app) {
  const M = app.motion, w = app.w, grid = w.grid, R = grid.R;
  if (!M?.register) return;
  const on = { markets: true, fields: true, commute: true, lamps: true, birds: true, festivals: true, exercise: true };
  let anyOn = true;
  const now = () => app.daynight?.now?.() ?? Date.now();

  // --- data -------------------------------------------------------------------------------------------------------------
  let L = null, S = null, loading = null, mkLoading = null;
  let mk = null; // markets {x, y, rank, phase, float, name, cell, n (per province)}
  const cities = (app.data.cities || []).filter((c) => c.x != null && c.population > 0);
  let rice = null, birds = null, swifts = null, hoiAn = null, commuters = null, lamps = null;
  const ensure = () => (loading ||= Promise.all(["living", "seasons", "places"].map((n) => app.loadData(n).catch(() => null))).then(([l, s, p]) => {
    if (!l && !navigator.onLine) { addEventListener("online", () => { loading = null; }, { once: true }); return; }
    L = l?.rice ? l : null; S = s;
    if (L) buildFields();
    const ha = (p?.towns || []).find((x) => x.name === "Hội An");
    hoiAn = ha ? lonlatOf(ha.x, ha.y, { x: ha.x, y: ha.y }) : null;
    buildSwifts(p);
    key = NaN;
    app.requestDraw();
  }));
  const ensureMarkets = () => (mkLoading ||= app.loadData("poi").then((P) => {
    const rows = P?.points?.market;
    if (!rows) { if (!navigator.onLine) addEventListener("online", () => { mkLoading = null; }, { once: true }); return; }
    const n = rows.length, perProv = new Map();
    mk = { n, x: new Float32Array(n), y: new Float32Array(n), rank: new Float32Array(n), ph: new Float32Array(n), float: new Uint8Array(n), name: [], idx: new Int16Array(n),
      south: new Uint8Array(n), high: new Uint8Array(n) };
    const hiProv = new Set(HIGHLAND.map((nm) => (app.data.states || []).findIndex((st) => st.name === nm)).filter((i) => i >= 0));
    rows.forEach((r, k) => {
      mk.x[k] = r[0]; mk.y[k] = r[1]; mk.rank[k] = hash(k, 71); mk.ph[k] = hash(k, 72) * 6.283;
      mk.float[k] = /chợ nổi|floating market/i.test(r[2] || "") ? 1 : 0;
      mk.name[k] = r[2] || "";
      const c = grid.cellAt(r[0], r[1]), o = c >= 0 ? w.raw.owner[c] : -1;
      mk.idx[k] = o;
      mk.south[k] = mapToLonLat(r[0], r[1])[1] < SOUTH_LAT ? 1 : 0;
      mk.high[k] = hiProv.has(o) && (w.raw.elev?.[c] ?? 0) >= HIGHLAND_M ? 1 : 0;
      perProv.set(o, (perProv.get(o) || 0) + 1);
    });
    mk.per = perProv;
    // crowding: markets sharing a hex split its crowd (a city centre has dozens of OSM marketplaces)
    const inCell = new Map(), cellOf = new Int32Array(n);
    for (let k = 0; k < n; k++) { cellOf[k] = grid.cellAt(mk.x[k], mk.y[k]); inCell.set(cellOf[k], (inCell.get(cellOf[k]) || 0) + 1); }
    mk.share = Float32Array.from(cellOf, (c) => 1 / inCell.get(c));
    app.requestDraw();
  }));
  // parks (diversity.json, OpenStreetMap leisure=park): older people's exercise at first light
  let parks = null, pkLoading = null;
  const ensureParks = () => (pkLoading ||= app.loadData("diversity").then((d) => {
    const rows = d?.parks;
    if (!rows) { if (!navigator.onLine) addEventListener("online", () => { pkLoading = null; }, { once: true }); return; }
    const dry = rows.filter((r) => { const c = grid.cellAt(r[0], r[1]); return c >= 0 && !w.water[c]; }); // (a park's centre on a river hex: left out)
    // one group per hex (a city centre maps dozens of small parks: the first one mapped there gets the group)
    const seenCell = new Set(), one = dry.filter((r) => { const c = grid.cellAt(r[0], r[1]); return !seenCell.has(c) && seenCell.add(c); });
    parks = { n: one.length, x: Float32Array.from(one, (r) => r[0]), y: Float32Array.from(one, (r) => r[1]), name: one.map((r) => r[2]) };
    app.requestDraw();
  }, () => null));
  // lon/lat of a map point (for its own sun), stored on o
  function lonlatOf(x, y, o = {}) { const [lo, la] = mapToLonLat(x, y); o.lon = lo; o.lat = la; return o; }

  function buildFields() {
    const cells = L.rice.cells, n = cells.length;
    rice = { n, x: new Float32Array(n), y: new Float32Array(n), reg: Uint8Array.from(L.rice.region), rank: new Float32Array(n), ph: new Float32Array(n) };
    cells.forEach((c, k) => { rice.x[k] = grid.cx(c); rice.y[k] = grid.cy(c); rice.rank[k] = hash(c, 81); rice.ph[k] = hash(c, 82) * 6.283; });
    rice.regions = Object.values(L.crop_calendar.regions);
    // egret flocks: a roost paddy and a feeding paddy 3–12 hexes away (illustrative)
    const fl = [];
    for (let k = 0; k < n && fl.length < 80; k++) {
      if (hash(cells[k], 83) >= 0.09) continue;
      for (let j = 1; j < 40; j++) {
        const b = (k + j * 7) % n, d = Math.hypot(rice.x[b] - rice.x[k], rice.y[b] - rice.y[k]);
        if (d > 3 * R && d < 12 * R) { fl.push(lonlatOf(rice.x[k], rice.y[k], { ax: rice.x[k], ay: rice.y[k], bx: rice.x[b], by: rice.y[b], ph: hash(k, 84), el: 0 })); break; }
      }
    }
    birds = fl;
  }
  function buildSwifts(p) {
    const kh = (app.data.states || []).findIndex((s) => s.name === "Khánh Hòa");
    if (kh < 0) return;
    const spots = (p?.islands || []).filter((i) => i.group === "coastal" && w.raw.owner[grid.cellAt(i.x, i.y)] === kh).map((i) => ({ x: i.x, y: i.y }));
    // and some of Khánh Hòa's mainland coast hexes (a land hex beside the sea)
    for (let c = 0; c < grid.size; c++) {
      if (w.raw.owner[c] !== kh || w.water[c] || hash(c, 91) > 0.12 || (w.raw.remote || []).includes(c)) continue;
      let sea = false;
      for (let d = 0; d < 6; d++) { const nb = grid.neighbour(c, d); if (nb >= 0 && (w.water[nb] === 1 || w.water[nb] === 2)) sea = true; }
      if (sea) spots.push({ x: grid.cx(c), y: grid.cy(c) });
    }
    swifts = spots.slice(0, 14).map((s) => lonlatOf(s.x, s.y, { ...s, el: 0 }));
  }
  // commuters and lamps from the 63 cities: start points on the city's footprint (its former province's hexes)
  const cityEl = new Float32Array(cities.length), cityLL = cities.map((c) => lonlatOf(c.x, c.y));
  function buildCities() {
    const cx = [], cy = [], ex = [], ey = [], ph = [], sp = [], ci = [], rk = [];
    const lx = [], ly = [], lth = [], lph = [], lc = [], lrk = [];
    cities.forEach((c, i) => {
      const urb = c.population * (c.urban || 0.2);
      const fp = (c.footprint || []).filter((k) => k >= 0).sort((a, b) => Math.hypot(grid.cx(a) - c.x, grid.cy(a) - c.y) - Math.hypot(grid.cx(b) - c.x, grid.cy(b) - c.y));
      if (!fp.length) fp.push(c.cell);
      const nc = Math.max(3, Math.min(36, Math.round(Math.sqrt(urb) / 60)));
      for (let j = 0; j < nc; j++) {
        const s = fp[Math.min(fp.length - 1, Math.floor(hash(i, j * 3) ** 1.6 * Math.min(fp.length, 60)))];
        cx.push(grid.cx(s) + (hash(i, j * 3 + 1) - 0.5) * R); cy.push(grid.cy(s) + (hash(j, i * 3 + 2) - 0.5) * R);
        const e = fp[Math.floor(hash(j, i + 17) * Math.min(fp.length, 7))]; // into the town: one of the hexes nearest the seat
        ex.push(grid.cx(e) + (hash(j, i + 11) - 0.5) * 0.9 * R); ey.push(grid.cy(e) + (hash(i + 13, j) - 0.5) * 0.9 * R);
        ph.push(hash(i * 7, j)); sp.push(0.025 + 0.02 * hash(j * 5, i)); ci.push(i); rk.push(hash(i, j + 99));
      }
      const nl = Math.max(4, Math.min(90, Math.round(Math.sqrt(urb) / 22)));
      for (let j = 0; j < nl; j++) {
        const s = fp[Math.min(fp.length - 1, Math.floor(hash(j, i * 5) ** 2.2 * Math.min(fp.length, 40)))];
        lx.push(grid.cx(s) + (hash(i, j * 5 + 1) - 0.5) * 1.5 * R); ly.push(grid.cy(s) + (hash(j * 5 + 2, i) - 0.5) * 1.5 * R);
        lth.push(1 - 5 * hash(i * 3, j + 7)); lph.push(hash(j, i + 77) * 6.283); lc.push(i); lrk.push(hash(i + 5, j * 9));
      }
    });
    const F = (a) => Float32Array.from(a);
    commuters = { n: cx.length, sx: F(cx), sy: F(cy), ex: F(ex), ey: F(ey), ph: F(ph), sp: F(sp), city: Uint8Array.from(ci), rank: F(rk),
      south: Uint8Array.from(ci, (i) => (cityLL[i].lat < SOUTH_LAT ? 1 : 0)) };
    lamps = { n: lx.length, x: F(lx), y: F(ly), thr: F(lth), ph: F(lph), city: Uint8Array.from(lc), rank: F(lrk) };
  }
  buildCities();


  // --- the clock: recomputed when the (simulated) minute changes ---------------------------------------------------------
  let key = NaN;
  const T = { h: 12, exercise: 0, m: 1, y: 2026, ms: 0, market: 0, floating: 0, field: 0, rush: 0, dir: 1, stages: [], fests: [], ram: false, hoiAnNight: 0, era: "car" };
  function update() {
    const ms = now(), k = Math.floor(ms / 6e4);
    T.era = eraOf(app.timeline?.year);
    if (k === key) return;
    key = k;
    const p = vnParts(ms);
    Object.assign(T, { ms, h: p.h, m: p.m, y: p.y, exercise: exerciseLevel(p.h), market: marketLevel(p.h), floating: floatingLevel(p.h), field: fieldLevel(p.h) });
    const r = rush(p.h); T.rush = r.level; T.dir = r.dir;
    T.stages = rice ? rice.regions.map((g) => riceStage(g.seasons, p.m)) : [];
    T.fests = festivalsOn(S?.festivals, ms);
    T.ram = lunarDay(ms) === 15;
    const st = sunState(ms);
    cityLL.forEach((c, i) => { cityEl[i] = elevationAt(c.lat, c.lon, st); });
    for (const b of birds || []) b.el = elevationAt(b.lat, b.lon, st);
    for (const s of swifts || []) s.el = elevationAt(s.lat, s.lon, st);
    T.hoiAnNight = hoiAn ? Math.max(0, Math.min(1, (-elevationAt(hoiAn.lat, hoiAn.lon, st) - 1) / 5)) : 0;
  }

  // --- batched rects: per colour × 4 alpha bands, linked lists (no sorting, no allocation) --------------------------------
  const NB = COL.length * 4;
  const rx = new Float32Array(CAP), ry = new Float32Array(CAP), rw = new Float32Array(CAP), rh = new Float32Array(CAP), nxt = new Int32Array(CAP);
  const head = new Int32Array(NB);
  let n = 0;
  function rect(x, y, ww, hh, c, a = 1) {
    if (n >= CAP || a < 0.08) return;
    const b = c * 4 + Math.min(3, Math.floor(a * 4 - 0.01));
    rx[n] = x; ry[n] = y; rw[n] = ww; rh[n] = hh; nxt[n] = head[b]; head[b] = n++;
  }
  function flush(ctx) {
    for (let b = 0; b < NB; b++) {
      let i = head[b];
      if (i < 0) continue;
      ctx.beginPath();
      for (; i >= 0; i = nxt[i]) ctx.rect(rx[i], ry[i], rw[i], rh[i]);
      ctx.globalAlpha = ((b & 3) + 1) / 4;
      ctx.fillStyle = COL[b >> 2];
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // hit targets of the last frame
  const hx = new Float32Array(HITS), hy = new Float32Array(HITS), hk = new Uint8Array(HITS), hr = new Int32Array(HITS);
  let nh = 0, hitR = 0;
  const KIND = ["farmer", "herder", "trader", "commuter", "festival", "lantern", "egret", "swift", "floating", "exercise"];
  const hit = (x, y, kind, ref) => { if (nh < HITS) { hx[nh] = x; hy[nh] = y; hk[nh] = kind; hr[nh++] = ref; } };

  // --- sprites --------------------------------------------------------------------------------------------------------------
  let s = 1, Rpx = 1, px = 1, ps = 1; // scale, hex radius in css px, one css px in map units, person size (map units)
  // one person per screen bin (about a person's size): a city's crowd spreads into a carpet, never a blob of confetti
  let bins = new Uint8Array(1), bw = 1, bh = 1, B = 8, ox = 0, oy = 0;
  function free(x, y) {
    const i = Math.floor((x - ox) * s / B), j = Math.floor((y - oy) * s / B);
    if (i < 0 || j < 0 || i >= bw || j >= bh) return true;
    const k = j * bw + i;
    if (bins[k]) return false;
    bins[k] = 1;
    return true;
  }
  // the weather where a person stands (GFS via ext/atmos), for raincoats and warm clothes
  let wg = null, wgDoc = undefined;
  const WX = { rain: NaN, temp: NaN };
  const E = { h: 12, south: false, highland: false, city: false, rain: NaN, temp: NaN };
  function env(x, y, south, highland = false, city = false) {
    weatherAt(wg, x, y, WX);
    E.h = T.h; E.south = !!south; E.highland = !!highland; E.city = city; E.rain = WX.rain; E.temp = WX.temp;
    return E;
  }
  // a person in look lk (LK index) with colour draw sd (0..1); far: a nón lá speck; between PERSON_RPX and DETAIL_RPX
  // only the body and the head
  // (dx, dy): the way they walk (0, 0 = standing, facing the viewer; mv false = standing facing that way)
  function person(x, y, lk, sd, a, kind, ref, placed = false, dx = 0, dy = 0, mv = true) {
    if (Rpx < PERSON_RPX) { rect(x - px * 0.6, y - px * 0.6, px * 1.2, px * 1.2, HAT, 0.8 * a); return; }
    if (!placed && !free(x, y)) return;
    if (spr) {
      const id = lk === NONLA && kind === 2 && sd < 0.35 ? "vendor" : lk === AODAI && sd > 0.6 ? "aodai_red" : LOOK_SPRITE[lk];
      Q.push(id, 0, dx, dy, mv && (dx || dy) ? TM * (ELDER.has(lk) ? 0.7 : 1) + sd * 5 : NaN, x, y + ps * 0.9, ps * M_U, qa(a));
      hit(x, y, kind, ref);
      return;
    }
    const L = LK[lk], q = ps * L.scale, sc = L.s[Math.floor(sd * L.s.length) % L.s.length], R0 = L.rects, nr = R0.length;
    const y0 = y + ps - q; // feet on the same line whatever the height
    const mid = Rpx < DETAIL_RPX ? 0 : Rpx < LOOK_RPX ? 1 : 9; // LOD: body and head, then one more part, then all of them
    for (let i = 0; i < nr; i++) {
      if (i && i < nr - 1 && i > mid) continue;
      const r = R0[i];
      rect(x + r[0] * q, y0 + r[1] * q, r[2] * q, r[3] * q, r[4] < 0 ? sc : r[4], a);
    }
    hit(x, y, kind, ref);
  }

  // --- the frame ------------------------------------------------------------------------------------------------------------
  let shown = false, festShown = false;
  const Q = spriteQueue(4000);
  let spr = false, TM = 0; // sprites this frame; the clock
  const qa = (a) => Math.min(1, Math.ceil(a * 8 - 0.01) / 4); // alpha in 4 bands, twice the level (a sprite half seen through reads as murky), so the queue rarely switches
  function frame(ctx, cam, f, tm) {
    n = 0; nh = 0; head.fill(-1); Q.clear(); TM = tm;
    shown = false; festShown = false;
    if (!anyOn) return;
    ensure();
    update();
    s = cam.scale; Rpx = R * s; px = 1 / s;
    ps = Math.min(9, Math.max(2.4, Rpx * 0.12)) * px;
    hitR = Math.max(ps, 7 * px);
    spr = Rpx >= SPRITE_RPX && atlasReady(app);
    const v = cam.view(), pad = R;
    B = Math.max(12, ps * s * 3); ox = v.x0; oy = v.y0;
    bw = Math.ceil(f.cssW / B) + 1; bh = Math.ceil(f.cssH / B) + 1;
    if (bins.length < bw * bh) bins = new Uint8Array(bw * bh); else bins.fill(0, 0, bw * bh);
    const inV = (x, y) => x > v.x0 - pad && x < v.x1 + pad && y > v.y0 - pad && y < v.y1 + pad;
    const lp = f.lowPower ? 0.5 : 1;
    const still = f.still;
    const doc = app.atmos?.doc || null;
    if (doc !== wgDoc) { wgDoc = doc; wg = weatherGrid(doc, w.raw.width, w.raw.height, 100, mapToLonLat); }
    if (!still) {
      if (on.exercise && T.exercise > 0.02 && Rpx >= DETAIL_RPX) { ensureParks(); if (parks) exercise(inV, tm); }
      if (on.fields && rice && T.field > 0.02) fields(inV, tm, lp);
      if (on.markets && (T.market > 0.02 || T.floating > 0.02)) { ensureMarkets(); if (mk) markets(inV, tm, lp); }
      if (on.commute && T.rush > 0.02) commute(inV, tm, lp);
      if (on.lamps) lampsDraw(inV, tm, lp);
      if (on.birds) birdsDraw(ctx, inV, tm);
      if (on.festivals && T.ram && T.hoiAnNight > 0 && hoiAn) lanterns(inV, tm);
      shown = n > 0;
    }
    if (on.festivals && T.fests.length) festivals(inV, still ? 0.35 : tm);
    flush(ctx);
    Q.flush(ctx);
    if (festShown) rings(ctx, inV, still ? 0.35 : tm, still);
    const far = still ? 0 : farAmount(Rpx);
    if (far > 0) {
      if (on.fields && rice) ripples(ctx, cam, f, tm, far, inV);
      if (on.markets) cityPulse(ctx, cam, f, tm, far);
    }
  }

  // --- far out (national and region views): the people are specks, so the country's rhythm shows as light --------------
  // Rice in season: glints rolling over the paddies of living.json in the colour of the month's stage (flooded at
  // planting, green, ripening, gold at harvest; nothing while fallow), by day (the field-work hours). Illustrative wind.
  const STAGE_COL = { plant: "#d4f1ff", grow: "#e4ff9a", ripe: "#ffe98a", harvest: "#ffd04a" };
  function ripples(ctx, cam, f, tm, far, inV) {
    const a0 = far * T.field;
    if (a0 < 0.05) return;
    const s = cam.scale, d = 2.2 / s, kk = 6.2832 / (18 * R), dens = (app.isMobile?.() ? 0.5 : 0.8) * (f.lowPower ? 0.5 : 1);
    for (const st in STAGE_COL) {
      ctx.fillStyle = STAGE_COL[st];
      for (let band = 0; band < 2; band++) {
        ctx.beginPath();
        let any = false;
        for (let k = 0; k < rice.n; k++) {
          if (rice.rank[k] >= dens || T.stages[rice.reg[k]] !== st) continue;
          const x = rice.x[k], y = rice.y[k];
          if (!inV(x, y)) continue;
          const wv = Math.sin(tm * 0.9 - (x * 0.8 + y * 0.6) * kk + rice.ph[k] * 0.3);
          if (wv < 0.5 || (wv < 0.8 ? 0 : 1) !== band) continue;
          const ox = (rice.ph[k] - 3.14) * 0.08 * R, oy = (rice.rank[k] - 0.4) * 0.5 * R;
          ctx.rect(x + ox - d / 2, y + oy - d / 2, d, d);
          any = true;
        }
        if (any) { ctx.globalAlpha = a0 * (band ? 0.9 : 0.5); ctx.fill(); shown = true; }
      }
    }
    ctx.globalAlpha = 1;
  }
  // Cities by day: a warm glow over each of the 63 cities breathing with the market hours, bigger for more town
  // dwellers (cities.json urban population); it hands over to the street lights as each city's own sun sets.
  function cityPulse(ctx, cam, f, tm, far) {
    const lvl = 0.35 + 0.65 * T.market;
    const s = cam.scale, dpr = f.dpr, img = glowSprite("#ffc95c"), k0 = Math.min(1, Math.sqrt(cam.w / 1100)), v = cam.view();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i], day = Math.max(0, Math.min(1, (cityEl[i] + 2) / 8));
      if (day <= 0 || c.x < v.x0 || c.x > v.x1 || c.y < v.y0 || c.y > v.y1) continue;
      const g = (4 + Math.sqrt(c.population * (c.urban || 0.2)) / 160) * k0 * (0.92 + 0.12 * Math.sin(tm * 1.4 + i));
      const x = cam.w / 2 + (c.x - cam.x) * s, y = cam.h / 2 + (c.y - cam.y) * s;
      ctx.globalAlpha = Math.sqrt(far) * day * lvl * 0.42 * (0.7 + 0.3 * Math.sin(tm * 1.4 + i * 1.7));
      ctx.drawImage(img, x - g, y - g, 2 * g, 2 * g);
      shown = true;
    }
    ctx.globalAlpha = 1;
  }

  function fields(inV, tm, lp) {
    const nat = Rpx < PERSON_RPX, dens = (nat ? 0.3 : Rpx < DETAIL_RPX ? 0.7 : 1) * lp, per = nat ? 1 : Rpx < DETAIL_RPX ? 2 : 4;
    const a0 = T.field;
    for (let k = 0; k < rice.n; k++) {
      if (rice.rank[k] >= dens) continue;
      const x0 = rice.x[k], y0 = rice.y[k];
      if (!inV(x0, y0)) continue;
      const reg = rice.reg[k], work = WORK[T.stages[reg]] || "fallow", ph = rice.ph[k];
      // between crops: duck herds on the southern stubble, buffalo on the northern dykes (and ploughing at planting)
      const herd = reg === 1 ? work === "fallow" || work === "harvest" : work === "fallow" || work === "planting";
      if (herd && rice.rank[k] < 0.3 * lp) {
        const south = reg === 1, cxh = x0 + Math.cos(tm * 0.05 + ph) * 0.35 * R, cyh = y0 + Math.sin(tm * 0.05 + ph) * 0.25 * R;
        if (nat) rect(cxh - px, cyh - px, 2 * px, 2 * px, south ? WHITE : DARK, 0.85 * a0);
        else if (spr) { // a duck flock or two buffalo, walking slowly round, and their herder
          const hdx = -Math.sin(tm * 0.05 + ph), hdy = Math.cos(tm * 0.05 + ph) * 0.71;
          if (south) Q.push("ducks", 0, hdx, hdy, tm + ph, cxh, cyh, ps * M_U, qa(a0));
          else for (let j = 0; j < 2; j++) Q.push("buffalo", 0, hdx, hdy, tm * 0.6 + j * 0.4 + ph, cxh + (j ? ps * 1.6 : 0), cyh + (j ? ps * 0.5 : 0), ps * M_U, qa(a0));
          const e = env(cxh, cyh, south);
          person(cxh + 0.1 * R, cyh + 0.06 * R, lookFor("field", hash(k, 5), hash(k, 6), e), hash(k, 7), a0, 1, k, false, hdx, hdy);
        } else {
          const m = south ? 9 : 2;
          for (let j = 0; j < m; j++) {
            const ang = hash(k, j) * 6.283, rr = (south ? 0.12 : 0.06) * R * Math.sqrt(hash(j, k));
            const bx = cxh + Math.cos(ang) * rr + Math.sin(tm * 2 + j) * 0.01 * R, by = cyh + Math.sin(ang) * rr;
            if (south) rect(bx - ps * 0.22, by - ps * 0.18, ps * 0.44, ps * 0.36, WHITE, a0);
            else rect(bx - ps * 0.9, by - ps * 0.35, ps * 1.8, ps * 0.8, DARK, a0);
          }
          const e = env(cxh, cyh, south);
          person(cxh + 0.1 * R, cyh + 0.06 * R, lookFor("field", hash(k, 5), hash(k, 6), e), hash(k, 7), a0, 1, k);
        }
      }
      if (work === "fallow") continue;
      const m = work === "tending" ? (rice.rank[k] < 0.4 ? 1 : 0) : per;
      const ry0 = y0 + (hash(k, 3) - 0.5) * 0.7 * R;
      for (let j = 0; j < m; j++) {
        // a row of workers moving slowly along the field (transplanters walk backwards, reapers forwards)
        const bx = x0 + (j - (m - 1) / 2) * 0.17 * R + Math.sin(tm * 0.12 + ph + j * 0.4) * 0.12 * R;
        const by = ry0 + Math.sin(tm * 1.6 + j * 1.3 + ph) * 0.012 * R;
        person(bx, by, lookFor("field", hash(k, j + 8), hash(j + 8, k), env(bx, by, reg === 1)), hash(k * 3, j), a0, 0, k, false, Math.cos(tm * 0.12 + ph + j * 0.4), 0.4, false);
      }
      if (work === "harvest" && Rpx >= DETAIL_RPX) {
        for (let j = 0; j < 3; j++) rect(x0 + (hash(k, j + 20) - 0.5) * 0.9 * R, y0 + (hash(j + 20, k) - 0.3) * 0.6 * R, 0.05 * R, 0.07 * R, GOLD, 0.95); // sheaves
        if (rice.rank[k] > 0.35) continue;
        const dx = x0 + (hash(k, 31) - 0.7) * 0.6 * R, dy = y0 + (hash(31, k) - 0.5) * 0.7 * R; // rice drying on a yard
        rect(dx, dy, Math.min(0.4 * R, 26 * px), Math.min(0.12 * R, 8 * px), GOLD, 0.9);
        person(dx + 0.2 * R + Math.sin(tm * 0.9 + ph) * 0.15 * R, dy - 0.02 * R, lookFor("field", hash(k, 33), hash(33, k), env(dx, dy, reg === 1)), hash(k, 34), a0, 0, k, false, Math.cos(tm * 0.9 + ph), 0);
      }
    }
  }

  function markets(inV, tm, lp) {
    const nat = Rpx < 6, per = Rpx < 14 ? 2 : Rpx < 30 ? 4 : 6, dens = (nat || Rpx < 14 ? 0.5 : 1) * lp;
    for (let k = 0; k < mk.n; k++) {
      const fl = mk.float[k], lvl = fl ? T.floating : T.market;
      if (lvl < 0.02 || (!fl && mk.rank[k] >= dens)) continue;
      const x0 = mk.x[k], y0 = mk.y[k];
      if (!inV(x0, y0)) continue;
      const ph = mk.ph[k];
      if (nat) { // a warm dot breathing with the crowd
        const z = fl ? 2.4 : 1.6;
        rect(x0 - z * px / 2, y0 - z * px / 2, z * px, z * px, fl ? ORANGE : WARM, lvl * (0.5 + 0.45 * Math.sin(tm * 1.7 + ph)));
        continue;
      }
      // two stalls at half the markets, and at about two per hex where many share one (a city centre would be a carpet of awnings)
      const stalls = !fl && Rpx >= 14 && mk.rank[k] < Math.min(0.5, 2 * mk.share[k]) && free(x0, y0);
      if (stalls && spr) for (let j = 0; j < 2; j++) { // (atlas)
        Q.push("stall", k + j, 0, 0, NaN, x0 + (j - 0.5) * ps * 1.5, y0 + ps * 0.4, ps * M_U, 1);
      } else if (stalls) for (let j = 0; j < 2; j++) { // two stall awnings (spaced like the people)
        const aw = Math.min(0.14 * R, 9 * px), sx = x0 + (j - 0.5) * aw * 1.4, sy = y0; // (never wider than 9 css px)
        rect(sx - aw / 2, sy - aw * 0.22, aw, aw * 0.44, j ? RED : BLUE, 0.85);
      }
      const m = Math.ceil(per * lvl * mk.share[k]);
      for (let j = 0; j < m; j++) {
        const lk = fl ? 0 : lookFor("market", hash(k, j + 40), hash(j + 40, k), env(x0, y0, mk.south[k], mk.high[k]));
        const rr = (0.1 + 0.25 * hash(k, j)) * R, sp = (0.08 + 0.12 * hash(j, k)) * (j & 1 ? 1 : -1) * (ELDER.has(lk) ? 0.55 : 1), a = ph + j * 2.4 + tm * sp;
        const x = x0 + Math.cos(a) * rr, y = y0 + Math.sin(a) * rr * 0.7;
        const mdx = -Math.sin(a) * sp, mdy = Math.cos(a) * 0.7 * sp;
        if (fl && spr) { Q.push("sampan", j, mdx, mdy, tm + j, x, y, ps * 2.6, qa(lvl)); if (Rpx >= PERSON_RPX) hit(x, y, 8, k); }
        else if (fl) { // a sampan with its produce
          rect(x - ps * 1.1, y - ps * 0.25, ps * 2.2, ps * 0.5, HULL, lvl);
          rect(x - ps * 0.3, y - ps * 0.6, ps * 0.6, ps * 0.4, j % 2 ? GRN : YEL, lvl);
          if (Rpx >= PERSON_RPX) hit(x, y, 8, k);
        } else person(x, y, lk, hash(j, k + 42), lvl, 2, k, false, mdx, mdy);
      }
    }
  }

  function commute(inV, tm, lp) {
    const C = commuters, nat = Rpx < PERSON_RPX, lvl = T.rush, car = T.era === "car", bike = T.era === "bicycle";
    for (let k = 0; k < C.n; k++) {
      if (C.rank[k] >= lvl * lp) continue;
      let p = (C.ph[k] + tm * C.sp[k]) % 1;
      if (T.dir < 0) p = 1 - p;
      const x = C.sx[k] + (C.ex[k] - C.sx[k]) * p, y = C.sy[k] + (C.ey[k] - C.sy[k]) * p;
      if (!inV(x, y)) continue;
      const a = Math.min(1, p * 6, (1 - p) * 3);
      if (nat) { rect(x - px * 0.7, y - px * 0.7, px * 1.4, px * 1.4, HAT, a); continue; }
      if (!free(x, y)) continue;
      if (spr) { // the vehicle and its rider(s) from the atlas
        const cdx = (C.ex[k] - C.sx[k]) * T.dir, cdy = (C.ey[k] - C.sy[k]) * T.dir, ck = C.rank[k] * 997 | 0;
        let id, vv = ck;
        if (car && C.rank[k] < 0.15) id = C.rank[k] < 0.012 ? "bus" : C.rank[k] < 0.05 ? "suv" : C.rank[k] < 0.07 ? "taxi" : "sedan";
        else {
          const kid = lookFor("commute", hash(k, 201), hash(k, 202), env(x, y, C.south[k], false, true)) === SCHOOL;
          if (bike) { id = "bicycle"; vv = kid ? 1 : 0; }
          else if (kid) { id = hash(k, 203) < 0.55 ? "scooter" : "bicycle"; vv = id === "scooter" ? 3 : 1; } // on a parent's motorbike, or cycling
          else { id = hash(k, 207) < 0.5 ? "scooter" : "underbone"; vv = ck % 3; }
        }
        Q.push(id, vv, cdx, cdy, tm + C.ph[k] * 7, x, y + ps * 0.5, ps * VEH_U, qa(a));
        hit(x, y, 3, C.city[k]); continue;
      }
      if (car && C.rank[k] < 0.15) { // a car in one of a few plain paints, its windows dark; now and then a city bus
        const bus = C.rank[k] < 0.012, cl = bus ? 3.4 : 1.8;
        rect(x - ps * cl / 2, y - ps * 0.5, ps * cl, ps, bus ? YEL : CARP[k % CARP.length], a);
        rect(x - ps * cl * 0.36, y - ps * 0.42, ps * cl * (bus ? 0.72 : 0.5), ps * 0.3, DARK, a);
        hit(x, y, 3, C.city[k]); continue;
      }
      const lk = lookFor("commute", hash(k, 201), hash(k, 202), env(x, y, C.south[k], false, true));
      const kid = lk === SCHOOL, pillion = kid && !bike && Rpx >= DETAIL_RPX && hash(k, 203) < 0.55; // a child on the back of a parent's motorbike
      const cyc = bike || (kid && !pillion); // children ride bicycles to school
      rect(x - ps * (cyc ? 0.5 : 0.6), y + ps * 0.55, ps * (cyc ? 1 : 1.2), ps * (cyc ? 0.18 : 0.32), DARK, a); // the bike under the rider
      if (pillion) {
        person(x - ps * 0.45, y, lk, hash(k, 204), a, 3, C.city[k], true);
        person(x + ps * 0.15, y, lookFor("commute", 0.5 + hash(k, 205) * 0.5, hash(k, 202), E), hash(k, 206), a, 3, C.city[k], true);
      } else person(x, y, lk, hash(k, 204), a, 3, C.city[k], true);
    }
  }

  // a ring of older people doing slow exercises (and a few walking round the park) at first light
  function exercise(inV, tm) {
    const lvl = T.exercise;
    let shownP = 0;
    for (let k = 0; k < parks.n && shownP < 60; k++) { // (at most 60 parks a frame: a city centre maps dozens)
      const x0 = parks.x[k], y0 = parks.y[k];
      if (!inV(x0, y0)) continue;
      shownP++;
      const m = Math.ceil(9 * lvl);
      const ring = Math.max(0.1 * R, ps * 2.2);
      for (let j = 0; j < m; j++) {
        const a = (j / m) * 6.283 + hash(k, 90), sway = Math.sin(tm * 0.7 + j * 0.3) * ps * 0.25; // all moving together, slowly
        const x = x0 + Math.cos(a) * ring + sway, y = y0 + Math.sin(a) * ring * 0.6;
        person(x, y, lookFor("exercise", hash(k, j + 91), hash(j + 91, k), env(x, y, false)), hash(k, j + 92), lvl, 9, k, true, x0 - x, y0 - y, false);
      }
      for (let j = 0; j < Math.min(3, m - 1); j++) { // walkers on the path round it
        const a = tm * 0.04 * (j & 1 ? 1 : -1) + j * 2.1 + hash(k, j + 95) * 6.283, rr = ring * 2.1;
        const x = x0 + Math.cos(a) * rr, y = y0 + Math.sin(a) * rr * 0.6;
        const wd = j & 1 ? 1 : -1;
        person(x, y, lookFor("exercise", hash(k, j + 96), hash(j + 96, k), env(x, y, false)), hash(k, j + 97), lvl, 9, k, false, -Math.sin(a) * wd, Math.cos(a) * 0.6 * wd);
      }
    }
  }

  function lampsDraw(inV, tm, lp) {
    const Lm = lamps, z = (Rpx < 6 ? 1.3 : Rpx < 20 ? 1.8 : 2.4) * px, dens = (Rpx < 6 ? 0.6 : 1) * lp;
    for (let k = 0; k < Lm.n; k++) {
      const d = Lm.thr[k] - cityEl[Lm.city[k]]; // degrees the sun is below this lamp's switch-on point
      if (d < 0 || Lm.rank[k] >= dens) continue;
      const x = Lm.x[k], y = Lm.y[k];
      if (!inV(x, y)) continue;
      const flash = d < 0.35; // just switched on
      const zz = flash ? z * 1.8 : z;
      rect(x - zz / 2, y - zz / 2, zz, zz, LAMP, flash ? 1 : 0.55 + 0.4 * Math.sin(tm * 1.3 + Lm.ph[k]));
    }
  }

  function birdsDraw(ctx, inV, tm) {
    // egrets: morning out to the paddies, evening back to the roost (while the sun is low at that flock)
    const strokes = Rpx >= PERSON_RPX;
    if (strokes) { ctx.beginPath(); }
    let any = false;
    for (const b of birds || []) {
      const morning = T.h < 12;
      if (morning ? b.el < -1 || b.el > 14 : b.el < -3 || b.el > 12) continue;
      const p = (b.ph + tm * 0.02) % 1, fa = Math.min(1, p * 8, (1 - p) * 8);
      const [x0, y0, x1, y1] = morning ? [b.ax, b.ay, b.bx, b.by] : [b.bx, b.by, b.ax, b.ay];
      const x = x0 + (x1 - x0) * p, y = y0 + (y1 - y0) * p - Math.sin(p * Math.PI) * 0.8 * R;
      if (!inV(x, y)) continue;
      const L = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / L, uy = (y1 - y0) / L, gap = Math.max(0.09 * R, 4 * px);
      for (let i = 0; i < 7; i++) {
        const back = Math.abs(i - 3) * gap, side = (i - 3) * gap * 0.8;
        const bx = x - ux * back - uy * side, by = y - uy * back + ux * side;
        if (!strokes) { rect(bx - px * 0.6, by - px * 0.6, px * 1.2, px * 1.2, WHITE, 0.9 * fa); continue; }
        if (spr) { Q.push("egret", 0, ux, uy, tm + i * 0.23, bx, by, Math.max(2.5 * px, 0.05 * R) * 1.5, qa(0.95 * fa)); hit(bx, by, 6, 0); any = true; continue; }
        const wz = Math.max(2.5 * px, 0.05 * R), flap = Math.sin(tm * 7 + i) * wz * 0.6;
        ctx.moveTo(bx - wz, by - flap); ctx.lineTo(bx, by); ctx.lineTo(bx + wz, by - flap);
        hit(bx, by, 6, 0);
        any = true;
      }
    }
    if (strokes && any) { ctx.strokeStyle = "#f6f2ea"; ctx.lineWidth = 1.2 * px; ctx.globalAlpha = 0.9; ctx.stroke(); ctx.globalAlpha = 1; }
    if (any) shown = true;
    // swiftlets: a swirl over Khánh Hòa's coast while it is light
    for (const sw of swifts || []) {
      if (sw.el < -4 || !inV(sw.x, sw.y)) continue;
      for (let i = 0; i < 12; i++) {
        const rr = (0.4 + 0.7 * hash(i, 3)) * R, a = tm * (0.8 + 0.6 * hash(i, 5)) + i * 0.52;
        const x = sw.x + Math.cos(a) * rr, y = sw.y + Math.sin(a * 1.3) * rr * 0.6;
        const z = (Rpx < PERSON_RPX ? 1.1 : 1.8) * px;
        rect(x - z / 2, y - z / 2, z, z, Rpx < PERSON_RPX ? GREY : DARK, 0.85);
        if (Rpx >= PERSON_RPX) hit(x, y, 7, 0);
      }
    }
  }

  function lanterns(inV, tm) {
    if (!inV(hoiAn.x, hoiAn.y)) return;
    const a = T.hoiAnNight, z = Math.max(2.6 * px, 0.06 * R);
    for (let i = 0; i < 40; i++) {
      const x = hoiAn.x + (hash(i, 41) - 0.5) * 1.1 * R, y = hoiAn.y + (hash(41, i) - 0.4) * 0.7 * R + Math.sin(tm * 0.8 + i) * 0.02 * R;
      rect(x - z, y - z, 2 * z, 2 * z, LAMP, 0.18 * a); // its glow
      rect(x - z / 2, y - z / 2, z, z * 1.2, [LRED, ORANGE, YEL][i % 3], a * (0.75 + 0.25 * Math.sin(tm * 2 + i)));
      if (Rpx >= PERSON_RPX && i % 5 === 0) hit(x, y, 5, 0);
    }
  }

  // rings spreading from each festival ground every 2 s (over the crowds), never smaller than a few px
  function rings(ctx, inV, tm, still) {
    for (const fe of T.fests) {
      if (!inV(fe.x, fe.y)) continue;
      for (const [off, col] of [[0, "#ffd27a"], [0.5, "#e8463a"]]) {
        const p = (tm * 0.5 + off) % 1, r = Math.max((6 + 18 * p) * px, (0.4 + 1.2 * p) * R);
        ctx.beginPath(); ctx.arc(fe.x, fe.y, r, 0, 6.2832);
        ctx.strokeStyle = col; ctx.lineWidth = 2.2 * px; ctx.globalAlpha = still ? 0.8 : 0.95 * (1 - p); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  }
  function festivals(inV, tm) {
    T.fests.forEach((fe, fi) => {
      if (!inV(fe.x, fe.y)) return;
      festShown = true;
      rect(fe.x - 2.5 * px, fe.y - 2.5 * px, 5 * px, 5 * px, LRED, 1);
      if (Rpx < 6) return;
      for (let j = 0; j < 18; j++) { // the crowd, milling
        const rr = (0.12 + 0.3 * hash(fi, j)) * R, a = hash(j, fi) * 6.283 + tm * 0.1 * (j & 1 ? 1 : -1);
        const fx = fe.x + Math.cos(a) * rr, fy = fe.y + Math.sin(a) * rr * 0.7;
        const fd = j & 1 ? 1 : -1;
        person(fx, fy, lookFor("festival", hash(fi, j + 60), hash(j + 60, fi), env(fx, fy, false)), hash(fi, j + 61), 1, 4, fi, false, -Math.sin(a) * fd, Math.cos(a) * 0.7 * fd);
      }
      if (Rpx < DETAIL_RPX) return;
      for (let j = 0; j < 5; j++) { // flags on poles, waving
        const a = j * 1.2566, fx = fe.x + Math.cos(a) * 0.5 * R, fy = fe.y + Math.sin(a) * 0.35 * R;
        rect(fx, fy - 0.16 * R, px, 0.16 * R, DARK, 1);
        const wv = 0.07 * R * (0.8 + 0.2 * Math.sin(tm * 3 + j));
        rect(fx + px, fy - 0.16 * R, wv, 0.05 * R, j % 2 ? YEL : RED, 1);
      }
    });
  }

  // --- the motion item --------------------------------------------------------------------------------------------------
  const cap = M.frameCap(1000 / 30);
  const perf = app.perf ? (app.perf.people = []) : [];
  let clock = 0, clockAt = 0;
  const running = () => (shown || festShown) && !M.idle && M.enabled;
  M.register({
    id: "people", z: 92, // above the night shade (90) and the sky (91), under the guide badges (95) and the banners
    active: () => running() && cap.due(),
    draw(ctx, cam, _a, f) {
      const t0 = performance.now();
      if (running()) { clock += clockAt ? Math.min(t0 - clockAt, 250) : 0; clockAt = t0; } else clockAt = 0;
      cap.drew();
      frame(ctx, cam, f, clock / 1000);
      if ((n || nh) && perf.push(performance.now() - t0) > 240) perf.shift();
    },
  });

  // --- hover and tap: a static layer that draws nothing and hits last frame's people ---------------------------------------
  const ownerAt = (x, y) => { const c = grid.cellAt(x, y); return c >= 0 ? w.raw.owner[c] : -1; };
  function label(o) {
    const k = o.kind;
    if (k === "farmer") {
      const st = T.stages[rice.reg[o.ref]], wk = WORK[st];
      return wk === "planting" ? t("Transplanting rice") : wk === "harvest" ? t("Harvesting and drying rice") : t("Tending the rice");
    }
    if (k === "herder") return rice.reg[o.ref] === 1 ? t("Duck herder on the stubble") : t("Buffalo on the dyke");
    if (k === "trader") return mk.name[o.ref] || t("Market");
    if (k === "floating") return mk.name[o.ref] || t("Floating market");
    if (k === "commuter") return `${T.dir > 0 ? t("On the way to school or work") : t("On the way home")} · ${cities[o.ref]?.name || ""}`;
    if (k === "festival") { const f = T.fests[o.ref]; return f ? `${f.n} · ${t("lunar day {d}/{m}", { d: f.day, m: f.month })}` : ""; }
    if (k === "lantern") return t("Hội An lanterns on the night of rằm");
    if (k === "exercise") return `${t("Morning exercise in the park")} · ${parks?.name[o.ref] || ""}`;
    if (k === "egret") return T.h < 12 ? t("Egrets flying out to the paddies") : t("Egrets flying home to roost");
    return t("Swiftlets over Khánh Hòa's coast");
  }
  const noteOf = (k) => NOTE[k === "farmer" || k === "herder" ? "fields" : k === "trader" || k === "floating" ? "markets" : k === "egret" || k === "swift" ? "birds" : k === "commuter" ? "commute" : k === "festival" ? "festivals" : k === "exercise" ? "exercise" : "lantern"];
  const TALK = new Set(["farmer", "herder", "trader", "floating", "commuter", "festival", "lantern"]);
  app.registerStaticLayer({
    id: "people", z: 95, snapshot: false, minRpx: PERSON_RPX,
    visible: () => anyOn,
    draw() {},
    hit(x, y) {
      if (!M.enabled && !T.fests.length) return null;
      let best = -1, bd = hitR * hitR;
      for (let k = 0; k < nh; k++) { const d = (x - hx[k]) ** 2 + (y - hy[k]) ** 2; if (d < bd) { bd = d; best = k; } }
      return best < 0 ? null : { kind: KIND[hk[best]], ref: hr[best], x: hx[best], y: hy[best] };
    },
    tooltip: (o) => `<b>${esc(label(o))}</b><br><span class="muted">${esc(t(noteOf(o.kind)))}</span>${TALK.has(o.kind) && app.npc?.tell ? `<br>${esc(t("Click: hear what they say"))}` : ""}`,
    click(o) {
      if (!TALK.has(o.kind) || !app.npc?.tell) return false;
      const idx = o.kind === "trader" || o.kind === "floating" ? mk.idx[o.ref] : ownerAt(o.x, o.y);
      if (idx < 0) return false;
      const who = { kind: o.kind === "floating" ? "trader" : o.kind };
      if (who.kind === "trader") { who.name = mk.name[o.ref] || ""; who.n = mk.per.get(idx) || 0; }
      if (o.kind === "festival") who.fest = T.fests[o.ref];
      return app.npc.tell(idx, who);
    },
  });

  // --- switches (Map → Living map) -----------------------------------------------------------------------------------------
  const TOG = [
    ["markets", "🧺", "Market life", "People fill the OpenStreetMap marketplaces in the morning (and a small afternoon market); boats crowd the floating markets of the Mekong delta at dawn. Illustrative crowds and typical hours. Off with Effects off."],
    ["fields", "🌾", "Field work", "People in the rice fields by the month's crop stage (USDA FAS crop calendar): transplanting, tending, harvest and rice drying; buffalo on the northern dykes and duck herds in the Mekong between crops. Illustrative people and a typical working day. Off with Effects off."],
    ["commute", "🚲", "Rush hour", "Around 6:30 and 16:30 people stream into the 63 cities and home again, more from cities with more town dwellers (NSO urban population); bicycles before 2000, motorbikes after, cars joining from 2020, following the timeline's year. Illustrative, not traffic data. Off with Effects off."],
    ["exercise", "🧘", "Morning exercise", "At first light older people exercise together in the parks mapped in OpenStreetMap (seen from the city zoom), and a few walk round them. Illustrative people and hours. Off with Effects off."],
    ["lamps", "💡", "City lights at dusk", "Street lights switch on in each city as its own sun goes down (computed sun position: east before west) and twinkle through the night. The lamps' places are illustrative. Off with Effects off."],
    ["birds", "🕊", "Birds", "Egret flocks fly between paddies and roosts at sunrise and sunset; swiftlets swirl over Khánh Hòa's coast by day. Illustrative birds, not sightings. Off with Effects off."],
    ["festivals", "🏮", "Festivals today", "The festivals of the Vietnamese Wikipedia list held today by the lunar calendar (dates by Hồ Ngọc Đức's calendar): a ring, a crowd and flags at the festival ground; Hội An's lanterns on the night of the full moon (rằm). The crowds are illustrative."],
  ];
  const FAR_NOTE = { // what the far-zoom pulses add (flows/pulse.js)
    markets: t("Far out, each of the 63 cities glows by day with the market hours, bigger for more town dwellers (illustrative)."),
    fields: t("Far out, glints roll over the paddies in the colour of the month's crop stage (illustrative wind).") };
  for (const [id, icon, lbl, title] of TOG) {
    app.ui?.addMapToggle?.({ id: `people-${id}`, group: "living", icon, default: true, label: t(lbl), title: FAR_NOTE[id] ? `${t(title)} ${FAR_NOTE[id]}` : t(title),
      get: () => on[id], set: (v) => { on[id] = !!v; anyOn = Object.values(on).some(Boolean); app.requestDraw(); } });
  }

  app.people = { get state() { return { ...T, drawn: n, hits: nh }; }, on, at: (k) => (k < nh ? { x: hx[k], y: hy[k], kind: KIND[hk[k]] } : null), get markets() { return mk; } };
}
