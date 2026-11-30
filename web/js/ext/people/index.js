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
//              lanterns on the night of rằm (lunar day 15, sky/moon.js); lanterns round the crowd where it is dark
//   night      night markets 17:30–23:00 (the OSM marketplaces named "chợ đêm" / "night market" / "phố đêm", and one
//              in three marketplaces in a city's core hexes), street food under lamps on the core hexes 16:30–23:30,
//              evening walkers along their streets and round the OSM parks 17:30–22:45 (plan.js hour windows). A city's
//              core: the hexes of its footprint nearest its seat, 3–10 by its urban population (cities.json)
// Living animation (sprite atlas pose frames, street/atlas.js; the vector fallback bobs): transplanters bend and reach,
// reapers swing sickles, carriers take the sheaves to the drying yard; buffalo graze head down, lift their heads to chew
// and walk a few steps along the dyke; egret flocks stand in the paddy, take off in turn, fly in a V and land again.
// Nothing pops: levels, caps and LOD thresholds fade (plan.js fadeRank / fadeCount / ramp / smooth; the 8 px person and
// 12 px sprite switches cross-fade, and the atlas fades in when it arrives).
// LOD: at national zoom each is a sparse field of dots (markets pulse, specks in the paddies, streams into the cities),
// people take shape from hex radius 8 px and get hats, stalls, flags and boats closer in. Tap a person (from 8 px): the
// province's guide opens and passes on what they would say, built from the map's data (ext/npc personLines).
// One app.motion item (z 92, above the night shade), 30 fps cap, still while the window is unfocused, nothing with
// Effects off (festival markers stay, still). Sprites are coloured rects batched per colour and alpha band (no
// allocation per frame). Hidden preview: the day–night ?daynight=t2026-02-21T07:00 sets the clock for this too.
import { freshDoc, weatherAt as wxAt, freshWeather } from "../../core/clock.js";
import { dayOf, moodOf, regionOf, vehRegionAt, planPlace, sceneAt, strollAt, memberSeed, ACT, ACTS } from "../../core/life.js";
import { loadCatalog } from "../../core/entities.js";
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { vnParts, riceStage } from "../living/calendar.js";
import { sunState, elevationAt, mapToLonLat } from "../daynight/sun.js";
import { lunarDay } from "../sky/moon.js";
import { marketLevel, floatingLevel, fieldLevel, rush, WORK, festivalsOn, eraOf, hash, nightMarketLevel, streetFoodLevel, eveningWalkLevel,
  smooth, fadeRank, fadeCount, ramp, grazeState, grazeWalk, pingPong, workFrame, flock } from "./plan.js";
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
const NONLA = LOOK_IDS.indexOf("nonla"), AODAI = LOOK_IDS.indexOf("aodai"), BABA = LOOK_IDS.indexOf("baba");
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
  life: "Illustrative: the place is from OpenStreetMap (or a sourced weekly market); who is there and when is a typical day by the hour, the weekday, the lunar calendar, the region and the live weather, not counts.",
  night: "Illustrative evening crowd: the places are OpenStreetMap night markets, city-centre hexes and parks; the hours are typical, not counts.",
};

export function install(app) {
  const M = app.motion, w = app.w, grid = w.grid, R = grid.R;
  if (!M?.register) return;
  const on = { markets: true, fields: true, commute: true, lamps: true, birds: true, festivals: true, exercise: true, night: true };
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
      south: new Uint8Array(n), high: new Uint8Array(n), night: new Uint8Array(n) };
    const hiProv = new Set(HIGHLAND.map((nm) => (app.data.states || []).findIndex((st) => st.name === nm)).filter((i) => i >= 0));
    rows.forEach((r, k) => {
      mk.x[k] = r[0]; mk.y[k] = r[1]; mk.rank[k] = hash(k, 71); mk.ph[k] = hash(k, 72) * 6.283;
      mk.float[k] = /chợ nổi|floating market/i.test(r[2] || "") ? 1 : 0;
      mk.name[k] = r[2] || "";
      const c = grid.cellAt(r[0], r[1]), o = c >= 0 ? w.raw.owner[c] : -1;
      mk.idx[k] = o;
      mk.south[k] = mapToLonLat(r[0], r[1])[1] < SOUTH_LAT ? 1 : 0;
      mk.high[k] = hiProv.has(o) && (w.raw.elev?.[c] ?? 0) >= HIGHLAND_M ? 1 : 0;
      // night markets: named so in OSM (1), or one in four marketplaces of a city's core hexes (2, illustrative)
      mk.night[k] = NIGHT_RE.test(r[2] || "") ? 1 : coreCells.has(c) && hash(k, 73) < 0.25 ? 2 : 0;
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
  const NIGHT_RE = /chợ đêm|night ?market|phố đêm/i;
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
  const cityEl = new Float32Array(cities.length), cityDark = new Float32Array(cities.length), cityLL = cities.map((c) => lonlatOf(c.x, c.y));
  const coreCells = new Set();
  let core = null; // a city's core hexes {n, x, y, city, rank, cell}: night street food and evening walkers
  function buildCities() {
    const cx = [], cy = [], ex = [], ey = [], ph = [], sp = [], ci = [], rk = [];
    const kx = [], ky = [], kc = [], kr = [], kcell = [];
    const lx = [], ly = [], lth = [], lph = [], lc = [], lrk = [];
    cities.forEach((c, i) => {
      const urb = c.population * (c.urban || 0.2);
      const fp = (c.footprint || []).filter((k) => k >= 0).sort((a, b) => Math.hypot(grid.cx(a) - c.x, grid.cy(a) - c.y) - Math.hypot(grid.cx(b) - c.x, grid.cy(b) - c.y));
      if (!fp.length) fp.push(c.cell);
      const ncore = Math.max(3, Math.min(10, Math.round(Math.sqrt(urb) / 150)));
      for (let j = 0; j < Math.min(ncore, fp.length); j++) {
        const h = fp[j];
        if (h < 0 || coreCells.has(h) || w.water[h]) continue;
        coreCells.add(h); kx.push(grid.cx(h)); ky.push(grid.cy(h)); kc.push(i); kr.push(hash(h, 301)); kcell.push(h);
      }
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
    core = { n: kx.length, x: F(kx), y: F(ky), city: Uint8Array.from(kc), rank: F(kr), cell: Int32Array.from(kcell),
      south: Uint8Array.from(kc, (i) => (cityLL[i].lat < SOUTH_LAT ? 1 : 0)) };
  }
  buildCities();


  // --- the clock: recomputed when the (simulated) minute changes ---------------------------------------------------------
  let key = NaN;
  const T = { h: 12, exercise: 0, m: 1, y: 2026, ms: 0, market: 0, floating: 0, field: 0, rush: 0, dir: 1, stages: [], fests: [], ram: false, hoiAnNight: 0, era: "car",
    night: 0, food: 0, walk: 0 };
  const festDark = new Float32Array(64);
  function update() {
    const ms = now(), k = Math.floor(ms / 6e4);
    T.era = eraOf(app.timeline?.year);
    if (k === key) return;
    key = k;
    const p = vnParts(ms);
    const hf = p.h; // (with its minutes)
    Object.assign(T, { ms, h: p.h, m: p.m, y: p.y, exercise: exerciseLevel(hf), market: marketLevel(hf), floating: floatingLevel(hf), field: fieldLevel(hf),
      night: nightMarketLevel(hf), food: streetFoodLevel(hf), walk: eveningWalkLevel(hf) });
    const r = rush(hf); T.rush = r.level; T.dir = r.dir;
    T.stages = rice ? rice.regions.map((g) => riceStage(g.seasons, p.m)) : [];
    T.fests = festivalsOn(S?.festivals, ms);
    T.ram = lunarDay(ms) === 15;
    T.day = dayOf(ms, S);
    const st = sunState(ms);
    cityLL.forEach((c, i) => { cityEl[i] = elevationAt(c.lat, c.lon, st); cityDark[i] = smooth(2, -5, cityEl[i]); });
    T.fests.forEach((fe, i) => { if (i < 64) { const [lo, la] = mapToLonLat(fe.x, fe.y); festDark[i] = smooth(2, -5, elevationAt(la, lo, st)); } });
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
  // soft lamp light (radial glow sprite, flows/pulse.js) under the stalls and people: preallocated, drawn before the rects
  const GCAP = 800, glx = new Float32Array(GCAP), gly = new Float32Array(GCAP), glr = new Float32Array(GCAP), gla = new Float32Array(GCAP);
  let ng = 0;
  const glow = (x, y, r, a) => { if (ng < GCAP && a > 0.03) { glx[ng] = x; gly[ng] = y; glr[ng] = r; gla[ng++] = a; } };
  function flushGlow(ctx) {
    if (!ng) return;
    const img = glowSprite("#ffc95c");
    for (let i = 0; i < ng; i++) { ctx.globalAlpha = Math.min(1, gla[i]); ctx.drawImage(img, glx[i] - glr[i], gly[i] - glr[i], 2 * glr[i], 2 * glr[i]); }
    ctx.globalAlpha = 1;
  }
  // hit targets of the last frame
  const hx = new Float32Array(HITS), hy = new Float32Array(HITS), hk = new Uint8Array(HITS), hr = new Int32Array(HITS);
  let nh = 0, hitR = 0;
  const KIND = ["farmer", "herder", "trader", "commuter", "festival", "lantern", "egret", "swift", "floating", "exercise", "nightmarket", "streetfood", "walker", "life"];
  const hit = (x, y, kind, ref) => { if (nh < HITS) { hx[nh] = x; hy[nh] = y; hk[nh] = kind; hr[nh++] = ref; } };

  // --- sprites --------------------------------------------------------------------------------------------------------------
  let s = 1, Rpx = 1, px = 1, ps = 1; // scale, hex radius in css px, one css px in map units, person size (map units)
  // one person per screen bin (about a person's size): a city's crowd spreads into a carpet, never a blob of confetti
  let bins = new Uint8Array(1), bw = 1, bh = 1, B = 8, ox = 0, oy = 0;
  // (the map's shared declutter, app/declutter.js: people step aside from icons and labels of higher priority)
  let F = null;
  const clear = (x, y) => !F?.claim || F.claim(x - ps * 0.5, y - ps * 0.2, x + ps * 0.5, y + ps * 1.2, F.PRIORITY.crowd); // (claimed: vehicles pass under people)
  function free(x, y) {
    if (!clear(x, y)) return false;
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
  // pose: an atlas pose kind ("plant", "reap": variant 0 nón lá, 1 áo bà ba) shown in frame pf when the look has it; the
  // vector figure bobs with the frame instead. The speck and the figure cross-fade over 8–10 px, vector and sprite over
  // 12–15 px.
  function person(x, y, lk, sd, a, kind, ref, placed = false, dx = 0, dy = 0, mv = true, pose = null, pf = 0) {
    if (lodU < 1) {
      rect(x - px * 0.6, y - px * 0.6, px * 1.2, px * 1.2, HAT, 0.8 * a * (1 - lodU));
      if (lodU <= 0) return;
      a *= lodU;
    }
    if (placed ? !clear(x, y) : !free(x, y)) return;
    hit(x, y, kind, ref);
    if (spr) {
      const pv = pose && (lk === NONLA || lk === BABA) ? (lk === BABA ? 1 : 0) : -1;
      const id = pv >= 0 ? pose : lk === NONLA && kind === 2 && sd < 0.35 ? "vendor" : lk === AODAI && sd > 0.6 ? "aodai_red" : LOOK_SPRITE[lk];
      const tt = pv >= 0 ? pf + 0.5 : mv && (dx || dy) ? TM * (ELDER.has(lk) ? 0.7 : 1) + sd * 5 : NaN;
      qp(id, pv >= 0 ? pv : 0, dx, dy, tt, x, y + ps * (pv >= 0 ? 0.9 + 0.1 * pf : 0.9), ps * M_U, a * sprU); // (a worker dips with the stroke: reads at 10 px)
      if (sprU >= 1) return;
      a *= 1 - sprU;
    }
    const L = LK[lk], q = ps * L.scale, sc = L.s[Math.floor(sd * L.s.length) % L.s.length], R0 = L.rects, nr = R0.length;
    const y0 = y + ps - q + (pose ? pf * q * 0.18 : 0); // feet on the same line whatever the height (a bending worker dips)
    const mid = Rpx < DETAIL_RPX ? 0 : Rpx < LOOK_RPX ? 1 : 9; // LOD: body and head, then one more part, then all of them
    for (let i = 0; i < nr; i++) {
      if (i && i < nr - 1 && i > mid) continue;
      const r = R0[i];
      rect(x + r[0] * q, y0 + r[1] * q, r[2] * q, r[3] * q, r[4] < 0 ? sc : r[4], a);
    }
  }

  // --- the frame ------------------------------------------------------------------------------------------------------------
  let shown = false, festShown = false;
  const Q = spriteQueue(4000);
  let spr = false, TM = 0; // sprites this frame; the clock
  let lodU = 1, sprU = 1, atlasT0 = -1; // cross-fades: speck → figure (8–10 px), vector → sprite (12–15 px, and as the atlas arrives)
  const qa = (a) => Math.min(1, Math.ceil(a * 16 - 0.01) / 8); // alpha in 8 bands, twice the level (a sprite half seen through reads as murky), so the queue rarely switches
  const qp = (id, v, dx, dy, t, x, y, u, a) => { if (a > 0.03 && clear(x, y - ps)) Q.push(id, v, dx, dy, t, x, y, u, qa(a)); };
  function frame(ctx, cam, f, tm) {
    F = f;
    n = 0; nh = 0; ng = 0; head.fill(-1); Q.clear(); TM = tm;
    shown = false; festShown = false;
    if (!anyOn) return;
    ensure();
    update();
    s = cam.scale; Rpx = R * s; px = 1 / s;
    ps = Math.min(9, Math.max(2.4, Rpx * 0.12)) * px;
    hitR = Math.max(ps, 7 * px);
    spr = Rpx >= SPRITE_RPX && atlasReady(app);
    if (spr && atlasT0 < 0) atlasT0 = tm;
    lodU = smooth(PERSON_RPX, PERSON_RPX + 2, Rpx);
    sprU = spr ? smooth(SPRITE_RPX, SPRITE_RPX + 3, Rpx) * Math.min(1, (tm - atlasT0) / 0.8) : 0;
    const v = cam.view(), pad = R;
    B = Math.max(12, ps * s * 3); ox = v.x0; oy = v.y0;
    bw = Math.ceil(f.cssW / B) + 1; bh = Math.ceil(f.cssH / B) + 1;
    if (bins.length < bw * bh) bins = new Uint8Array(bw * bh); else bins.fill(0, 0, bw * bh);
    const inV = (x, y) => x > v.x0 - pad && x < v.x1 + pad && y > v.y0 - pad && y < v.y1 + pad;
    const lp = f.lowPower ? 0.5 : 1;
    const still = f.still;
    const doc = freshDoc(app.atmos?.doc); // stale or missing: neutral, no rain gear (core/clock.js)
    if (doc !== wgDoc) { wgDoc = doc; wg = weatherGrid(doc, w.raw.width, w.raw.height, 100, mapToLonLat); }
    if (!still) {
      if (on.exercise && Rpx >= DETAIL_RPX) { ensureParks(); ensureLife(); if (LP && parks) life(inV, tm); }
      if (on.fields && rice && T.field > 0.02) fields(inV, tm, lp);
      if ((on.markets && (T.market > 0.02 || T.floating > 0.02)) || (on.night && T.night > 0.02)) { ensureMarkets(); if (mk) markets(inV, tm, lp); }
      if (on.night && (T.food > 0.02 || T.walk > 0.02)) { if (T.walk > 0.02 && Rpx >= DETAIL_RPX) ensureParks(); nightLife(inV, tm, lp); }
      if (on.commute && T.rush > 0.02) commute(inV, tm, lp);
      if (on.lamps) lampsDraw(inV, tm, lp);
      if (on.birds) birdsDraw(ctx, inV, tm);
      if (on.festivals && T.ram && T.hoiAnNight > 0 && hoiAn) lanterns(inV, tm);
      shown = n > 0;
    }
    if (on.festivals && T.fests.length) festivals(inV, still ? 0.35 : tm);
    flushGlow(ctx);
    flush(ctx);
    Q.flush(ctx);
    if (festShown) rings(ctx, inV, still ? 0.35 : tm, still);
    const far = still ? 0 : farAmount(Rpx);
    if (far > 0) {
      if (on.fields && rice) ripples(ctx, cam, f, tm, far, inV);
      if (on.markets || on.night) cityPulse(ctx, cam, f, tm, far);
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
    const lvl = on.markets ? 0.35 + 0.65 * T.market : 0, nl = on.night ? Math.max(T.food, T.night) : 0; // by day the markets, by night the night life
    const s = cam.scale, dpr = f.dpr, img = glowSprite("#ffc95c"), k0 = Math.min(1, Math.sqrt(cam.w / 1100)), v = cam.view();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (let i = 0; i < cities.length; i++) {
      const c = cities[i], day = Math.max(0, Math.min(1, (cityEl[i] + 2) / 8)), amt = Math.max(day * lvl, cityDark[i] * nl * 0.9);
      if (amt <= 0.01 || c.x < v.x0 || c.x > v.x1 || c.y < v.y0 || c.y > v.y1) continue;
      const g = (4 + Math.sqrt(c.population * (c.urban || 0.2)) / 160) * k0 * (0.92 + 0.12 * Math.sin(tm * 1.4 + i));
      const x = cam.w / 2 + (c.x - cam.x) * s, y = cam.h / 2 + (c.y - cam.y) * s;
      ctx.globalAlpha = Math.sqrt(far) * amt * 0.42 * (0.7 + 0.3 * Math.sin(tm * 1.4 + i * 1.7));
      ctx.drawImage(img, x - g, y - g, 2 * g, 2 * g);
      shown = true;
    }
    ctx.globalAlpha = 1;
  }

  // a buffalo (vector fallback): body, and the head down at the grass or up
  function buffaloVec(x, y, down, a) {
    rect(x - ps * 0.9, y - ps * 0.35, ps * 1.8, ps * 0.8, DARK, a);
    rect(x + ps * 0.8, y - ps * (down ? -0.15 : 0.55), ps * 0.5, ps * 0.45, DARK, a);
  }
  const PP = { p: 0, d: 1 }, FL = { leg: 0, p: 0, fly: false, alt: 0 }; // (written in place, no allocation per frame)
  function fields(inV, tm, lp) {
    const dens = ramp(Rpx, 6, 18, 0.3, 1) * lp, per = ramp(Rpx, 6, 20, 1, 4), dA = smooth(DETAIL_RPX - 3, DETAIL_RPX, Rpx);
    const a0 = T.field;
    for (let k = 0; k < rice.n; k++) {
      const fr = fadeRank(rice.rank[k], dens, 0.08);
      if (fr <= 0) continue;
      const x0 = rice.x[k], y0 = rice.y[k];
      if (!inV(x0, y0)) continue;
      const reg = rice.reg[k], work = WORK[T.stages[reg]] || "fallow", ph = rice.ph[k], af = a0 * fr;
      // between crops: duck herds on the southern stubble, buffalo on the northern dykes (and ploughing at planting)
      const herd = reg === 1 ? work === "fallow" || work === "harvest" : work === "fallow" || work === "planting";
      const ha = herd ? af * fadeRank(rice.rank[k], 0.3 * lp, 0.04) : 0;
      if (ha > 0) {
        const south = reg === 1;
        if (lodU < 1) rect(x0 - px, y0 - px, 2 * px, 2 * px, south ? WHITE : DARK, 0.85 * ha * (1 - lodU));
        if (lodU > 0 && south) { // a duck flock walking slowly round, and its herder
          const cxh = x0 + Math.cos(tm * 0.05 + ph) * 0.35 * R, cyh = y0 + Math.sin(tm * 0.05 + ph) * 0.25 * R;
          const hdx = -Math.sin(tm * 0.05 + ph), hdy = Math.cos(tm * 0.05 + ph) * 0.71, al = ha * lodU;
          if (spr) qp("ducks", 0, hdx, hdy, tm + ph, cxh, cyh, ps * M_U, al * sprU);
          const va = spr ? al * (1 - sprU) : al;
          if (va > 0.02) for (let j = 0; j < 9; j++) {
            const ang = hash(k, j) * 6.283, rr = 0.12 * R * Math.sqrt(hash(j, k));
            const bx = cxh + Math.cos(ang) * rr + Math.sin(tm * 2 + j) * 0.01 * R, by = cyh + Math.sin(ang) * rr + Math.abs(Math.sin(tm * 3 + j)) * 0.006 * R;
            rect(bx - ps * 0.22, by - ps * 0.18, ps * 0.44, ps * 0.36, WHITE, va);
          }
          person(cxh + 0.1 * R, cyh + 0.06 * R, lookFor("field", hash(k, 5), hash(k, 6), env(cxh, cyh, true)), hash(k, 7), ha, 1, k, false, hdx, hdy);
        } else if (lodU > 0) { // two buffalo grazing along a dyke: head down, up to chew, a few steps on (and back)
          const th = ph, ux = Math.cos(th), uy = Math.sin(th) * 0.6, Ld = 0.5 * R, al = ha * lodU;
          let fx = 0, fy = 0;
          for (let j = 0; j < 2; j++) {
            const tj = tm + ph * 16 + j * 5.3, st = grazeState(tj);
            pingPong(grazeWalk(tj) * 0.05 * R, Ld, PP);
            const bx = x0 + (PP.p - 0.5) * Ld * ux - uy * j * ps * 1.3, by = y0 + 0.15 * R + (PP.p - 0.5) * Ld * uy + ux * j * ps * 0.6;
            const hdx = ux * PP.d, hdy = uy * PP.d;
            if (spr) {
              if (st === 2) qp("buffalo", 0, hdx, hdy, tm * 0.6 + j * 0.4 + ph, bx, by, ps * M_U, al * sprU);
              else qp("buffalo_graze", 0, hdx, hdy, st + 0.5, bx, by, ps * M_U, al * sprU);
            }
            const va = spr ? al * (1 - sprU) : al;
            if (va > 0.02) buffaloVec(bx, by, st === 0, va);
            if (!j) { fx = bx; fy = by; }
          }
          // the herder (often a child in the stories; here any field look) standing by, facing the herd
          person(fx - uy * 0.12 * R, fy + ux * 0.08 * R, lookFor("field", hash(k, 5), hash(k, 6), env(fx, fy, false)), hash(k, 7), ha, 1, k, false, uy, -ux, false);
        }
      }
      if (work === "fallow") continue;
      const tending = work === "tending", m = tending ? (rice.rank[k] < 0.4 ? 1 : 0) : Math.ceil(per);
      const ry0 = y0 + (hash(k, 3) - 0.5) * 0.7 * R;
      // transplanters bend and reach (walking slowly backwards), reapers swing sickles; tending: weeding, bent, or walking the dyke
      const pose = work === "planting" ? "plant" : work === "harvest" ? "reap" : hash(k, 9) < 0.5 ? "plant" : null;
      for (let j = 0; j < m; j++) {
        const aj = af * (tending ? 1 : fadeCount(j, per));
        const bx = x0 + (j - (m - 1) / 2) * 0.17 * R + Math.sin(tm * 0.05 + ph + j * 0.4) * 0.1 * R;
        const by = ry0 + (pose ? 0 : Math.sin(tm * 1.6 + j * 1.3 + ph) * 0.012 * R);
        person(bx, by, lookFor("field", hash(k, j + 8), hash(j + 8, k), env(bx, by, reg === 1)), hash(k * 3, j), aj, 0, k, false,
          pose ? (work === "planting" ? -1 : 1) : Math.cos(tm * 0.05 + ph + j * 0.4), 0.4, false, pose, workFrame(tm, hash(k, j + 50), work === "harvest" ? 1.6 : 1.1));
      }
      if (work === "harvest" && dA > 0) {
        for (let j = 0; j < 3; j++) rect(x0 + (hash(k, j + 20) - 0.5) * 0.9 * R, y0 + (hash(j + 20, k) - 0.3) * 0.6 * R, Math.min(0.05 * R, 5 * px), Math.min(0.07 * R, 7 * px), GOLD, 0.95 * dA * fr); // sheaves (capped: at street zoom 0.07 R was a 70 px gold block)
        if (rice.rank[k] > 0.35) continue;
        const dx = x0 + (hash(k, 31) - 0.7) * 0.6 * R, dy = y0 + (hash(31, k) - 0.5) * 0.7 * R; // rice drying on a yard
        rect(dx, dy, Math.min(0.4 * R, 26 * px), Math.min(0.12 * R, 8 * px), GOLD, 0.9 * dA * fr);
        person(dx + 0.2 * R + Math.sin(tm * 0.9 + ph) * 0.15 * R, dy - 0.02 * R, lookFor("field", hash(k, 33), hash(33, k), env(dx, dy, reg === 1)), hash(k, 34), af * dA, 0, k, false, Math.cos(tm * 0.9 + ph), 0);
        // a carrier taking sheaves on a pole from the reapers to the yard, and walking back for more
        const cx0 = x0, cy0 = ry0, Lc = Math.hypot(dx - cx0, dy - cy0) || 1;
        pingPong(tm * 0.03 * R + ph * R, Lc, PP);
        const cx = cx0 + (dx - cx0) * PP.p, cy = cy0 + (dy - cy0) * PP.p, cdx = (dx - cx0) * PP.d, cdy = (dy - cy0) * PP.d, ca = af * dA;
        if (PP.d > 0) { // loaded on the way to the yard: the carrier sprite, or the vector figure with a sheaf each side
          if (spr) qp("carry", 0, cdx, cdy, tm + ph, cx, cy + ps * 0.9, ps * M_U, ca * sprU * lodU);
          const sv = spr, va = sv ? ca * (1 - sprU) : ca;
          spr = false;
          person(cx, cy, NONLA, 0.2, va, 0, k, false, cdx, cdy);
          spr = sv;
          if (va * lodU > 0.08) { rect(cx - ps * 0.9, cy + ps * 0.1, ps * 0.35, ps * 0.6, GOLD, va * lodU); rect(cx + ps * 0.55, cy + ps * 0.1, ps * 0.35, ps * 0.6, GOLD, va * lodU); }
        } else person(cx, cy, NONLA, 0.2, ca, 0, k, false, cdx, cdy);
      }
    }
  }

  function markets(inV, tm, lp) {
    const per = ramp(Rpx, 10, 30, 2, 6), dens = ramp(Rpx, 10, 16, 0.5, 1) * lp, dotA = 1 - smooth(5, 7, Rpx), stA = smooth(13, 16, Rpx);
    for (let k = 0; k < mk.n; k++) {
      const fl = mk.float[k], nm = mk.night[k];
      const day = !on.markets ? 0 : fl ? T.floating : nm === 1 ? 0 : T.market, nite = on.night && nm ? T.night : 0;
      const lvl = Math.max(day, nite);
      if (lvl < 0.02) continue;
      const fr = fl || nm === 1 ? 1 : fadeRank(mk.rank[k], dens, 0.08);
      if (fr <= 0) continue;
      const x0 = mk.x[k], y0 = mk.y[k];
      if (!inV(x0, y0)) continue;
      const ph = mk.ph[k], night = nite > day, la = lvl * fr;
      if (dotA > 0) { // far: a warm dot breathing with the crowd
        const z = fl || night ? 2.4 : 1.6;
        rect(x0 - z * px / 2, y0 - z * px / 2, z * px, z * px, fl || night ? ORANGE : WARM, la * dotA * (0.5 + 0.45 * Math.sin(tm * 1.7 + ph)));
        if (dotA >= 1) continue;
      }
      const pa = 1 - dotA;
      // two stalls at half the markets (every night market), and at about two per hex where many share one (a city
      // centre would be a carpet of awnings); at night under a lamp
      const share = night ? Math.max(mk.share[k], 0.5) : mk.share[k];
      const stalls = !fl && stA > 0 && (night || mk.rank[k] < Math.min(0.5, 2 * mk.share[k])) && free(x0, y0);
      if (stalls) {
        const sa = la * pa * stA;
        if (night) glow(x0, y0, Math.min(0.35 * R, 22 * px), 0.55 * nite * sa);
        for (let j = 0; j < 2; j++) {
          if (spr) qp("stall", k + j, 0, 0, NaN, x0 + (j - 0.5) * ps * 1.5, y0 + ps * 0.4, ps * M_U, sa * sprU);
          const va = spr ? sa * (1 - sprU) : sa;
          const aw = Math.min(0.14 * R, 9 * px), sx = x0 + (j - 0.5) * aw * 1.4, sy = y0; // two awnings, spaced like the people (never wider than 9 css px)
          if (va > 0.02) rect(sx - aw / 2, sy - aw * 0.22, aw, aw * 0.44, j ? RED : BLUE, 0.85 * va);
          if (night) rect(sx - aw * 0.12, sy - aw * 0.6, aw * 0.24, aw * 0.3, j ? LRED : LAMP, sa * (0.8 + 0.2 * Math.sin(tm * 2.2 + j + ph))); // a lantern
        }
      }
      const xn = per * lvl * share;
      for (let j = 0; j < Math.ceil(xn); j++) {
        const lk = fl ? 0 : lookFor("market", hash(k, j + 40), hash(j + 40, k), env(x0, y0, mk.south[k], mk.high[k]));
        const rr = (0.1 + 0.25 * hash(k, j)) * R, sp = (0.08 + 0.12 * hash(j, k)) * (j & 1 ? 1 : -1) * (ELDER.has(lk) ? 0.55 : 1), a = ph + j * 2.4 + tm * sp;
        const x = x0 + Math.cos(a) * rr, y = y0 + Math.sin(a) * rr * 0.7;
        const mdx = -Math.sin(a) * sp, mdy = Math.cos(a) * 0.7 * sp, aj = fr * pa * Math.min(1, lvl * 1.5) * fadeCount(j, xn);
        if (fl) { // a sampan with its produce
          if (spr) qp("sampan", j, mdx, mdy, tm + j, x, y, ps * 2.6, aj * sprU);
          const va = spr ? aj * (1 - sprU) : aj;
          if (va > 0.02) { rect(x - ps * 1.1, y - ps * 0.25, ps * 2.2, ps * 0.5, HULL, va); rect(x - ps * 0.3, y - ps * 0.6, ps * 0.6, ps * 0.4, j % 2 ? GRN : YEL, va); }
          if (Rpx >= PERSON_RPX) hit(x, y, 8, k);
        } else person(x, y, lk, hash(j, k + 42), aj, night ? 10 : 2, k, false, mdx, mdy);
      }
    }
  }

  // the evening in a city's core hexes: street food under lamps, people strolling along the street and round the parks
  function nightLife(inV, tm, lp) {
    const Cc = core, food = T.food, walk = T.walk, dotA = 1 - smooth(5, 7, Rpx), stA = smooth(13, 16, Rpx), nw = ramp(Rpx, 8, 24, 2, 5) * walk * lp;
    for (let k = 0; k < Cc.n; k++) {
      const x0 = Cc.x[k], y0 = Cc.y[k];
      if (!inV(x0, y0)) continue;
      const ci = Cc.city[k], dark = cityDark[ci], fa = food * fadeRank(Cc.rank[k], 0.85 * lp, 0.1), ph = Cc.rank[k] * 6.283;
      if (dotA > 0 && fa > 0) rect(x0 - 0.8 * px, y0 - 0.8 * px, 1.6 * px, 1.6 * px, ORANGE, fa * dotA * (0.35 + 0.5 * dark) * (0.6 + 0.4 * Math.sin(tm * 1.5 + ph)));
      if (dotA >= 1) continue;
      const pa = 1 - dotA;
      if (fa > 0.02) { // a street-food stall with its lamp, people round its low tables
        const sx = x0 + (hash(k, 302) - 0.5) * 0.5 * R, sy = y0 + (hash(302, k) - 0.5) * 0.4 * R, sa = fa * pa;
        const g = Math.min(0.22 * R, 14 * px);
        if (dark > 0.05) glow(sx, sy, g * 1.3, 0.5 * sa * dark);
        if (stA > 0 && free(sx, sy)) {
          if (spr) qp("stall", k, 0, 0, NaN, sx, sy + ps * 0.4, ps * M_U, sa * stA * sprU);
          const aw = Math.min(0.14 * R, 9 * px), va = spr ? sa * stA * (1 - sprU) : sa * stA;
          if (va > 0.02) rect(sx - aw / 2, sy - aw * 0.22, aw, aw * 0.44, k & 1 ? RED : BLUE, 0.85 * va);
          rect(sx - aw * 0.1, sy - aw * 0.62, aw * 0.2, aw * 0.26, LAMP, sa * stA * Math.max(0.4, dark) * (0.85 + 0.15 * Math.sin(tm * 3 + ph))); // the bulb
        }
        const nd = 4 * fa;
        for (let j = 0; j < Math.ceil(nd); j++) { // diners and the cook, still, turning now and then
          const an = hash(k, j + 310) * 6.283, rr = (0.07 + 0.06 * hash(j, k + 310)) * R;
          const x = sx + Math.cos(an) * rr, y = sy + 0.04 * R + Math.sin(an) * rr * 0.6, turn = Math.sin(tm * 0.3 + j * 2 + ph) > 0.6 ? 1 : 0;
          person(x, y, lookFor("market", hash(k, j + 320), hash(j + 320, k), env(x, y, Cc.south[k], false, true)), hash(j, k + 330), sa * fadeCount(j, nd), 11, ci, false,
            turn ? 1 : sx - x, turn ? 0.3 : sy - y, false);
        }
      }
      if (nw > 0.02) { // strollers along the hex's street, back and forth
        const th = hash(k, 340) * Math.PI, ux = Math.cos(th), uy = Math.sin(th) * 0.6, Ls = 0.7 * R, off = (hash(340, k) - 0.5) * 0.3 * R;
        for (let j = 0; j < Math.ceil(nw); j++) {
          const sp = (0.012 + 0.008 * hash(k, j + 350)) * R;
          pingPong(tm * sp + hash(j + 350, k) * 2 * Ls, Ls, PP);
          const side = (j & 1 ? 1 : -1) * 0.03 * R;
          const x = x0 + (PP.p - 0.5) * Ls * ux - uy * (off + side), y = y0 + (PP.p - 0.5) * Ls * uy + ux * (off + side);
          person(x, y, lookFor("festival", hash(k, j + 360), hash(j + 360, k), env(x, y, Cc.south[k], false, true)), hash(j, k + 370), pa * fadeCount(j, nw) * Math.min(1, walk * 1.4), 12, ci, false, ux * PP.d, uy * PP.d);
        }
      }
    }
    if (!parks || walk < 0.02 || Rpx < DETAIL_RPX) return;
    let np = 0;
    for (let k = 0; k < parks.n && np < 60; k++) { // and round the OSM parks
      const x0 = parks.x[k], y0 = parks.y[k];
      if (!inV(x0, y0)) continue;
      np++;
      const rr = Math.max(0.1 * R, ps * 2.2) * 2.1, nj = 4 * walk;
      for (let j = 0; j < Math.ceil(nj); j++) {
        const wd = j & 1 ? 1 : -1, a = tm * 0.035 * wd + j * 1.7 + hash(k, j + 380) * 6.283;
        const x = x0 + Math.cos(a) * rr, y = y0 + Math.sin(a) * rr * 0.6;
        person(x, y, lookFor("festival", hash(k, j + 390), hash(j + 390, k), env(x, y, false, false, true)), hash(k, j + 391), fadeCount(j, nj) * Math.min(1, walk * 1.4), 12, -1, false, -Math.sin(a) * wd, Math.cos(a) * 0.6 * wd);
      }
    }
  }

  function commute(inV, tm, lp) {
    const C = commuters, nat = Rpx < PERSON_RPX, lvl = T.rush, car = T.era === "car", bike = T.era === "bicycle";
    for (let k = 0; k < C.n; k++) {
      const fr = fadeRank(C.rank[k], lvl * lp, 0.08);
      if (fr <= 0) continue;
      let p = (C.ph[k] + tm * C.sp[k]) % 1;
      if (T.dir < 0) p = 1 - p;
      const x = C.sx[k] + (C.ex[k] - C.sx[k]) * p, y = C.sy[k] + (C.ey[k] - C.sy[k]) * p;
      if (!inV(x, y)) continue;
      const a = fr * Math.min(1, p * 6, (1 - p) * 3);
      if (nat) { rect(x - px * 0.7, y - px * 0.7, px * 1.4, px * 1.4, HAT, a); continue; } // (from 8 px person() cross-fades its own speck)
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
        qp(id, vv, cdx, cdy, tm + C.ph[k] * 7, x, y + ps * 0.5, ps * VEH_U, a * sprU);
        hit(x, y, 3, C.city[k]);
        if (sprU >= 1) continue;
      }
      const av = spr ? a * (1 - sprU) * lodU : a * lodU;
      if (car && C.rank[k] < 0.15) { // a car in one of a few plain paints, its windows dark; now and then a city bus
        const bus = C.rank[k] < 0.012, cl = bus ? 3.4 : 1.8;
        rect(x - ps * cl / 2, y - ps * 0.5, ps * cl, ps, bus ? YEL : CARP[k % CARP.length], av);
        rect(x - ps * cl * 0.36, y - ps * 0.42, ps * cl * (bus ? 0.72 : 0.5), ps * 0.3, DARK, av);
        hit(x, y, 3, C.city[k]); continue;
      }
      const lk = lookFor("commute", hash(k, 201), hash(k, 202), env(x, y, C.south[k], false, true));
      const kid = lk === SCHOOL, pillion = kid && !bike && Rpx >= DETAIL_RPX && hash(k, 203) < 0.55; // a child on the back of a parent's motorbike
      const cyc = bike || (kid && !pillion); // children ride bicycles to school
      rect(x - ps * (cyc ? 0.5 : 0.6), y + ps * 0.55, ps * (cyc ? 1 : 1.2), ps * (cyc ? 0.18 : 0.32), DARK, av); // the bike under the rider
      const sv = spr; spr = false; // (the vector rider only: its sprite is the vehicle's)
      const ar = sv ? a * (1 - sprU) : a;
      if (pillion) {
        person(x - ps * 0.45, y, lk, hash(k, 204), ar, 3, C.city[k], true);
        person(x + ps * 0.15, y, lookFor("commute", 0.5 + hash(k, 205) * 0.5, hash(k, 202), E), hash(k, 206), ar, 3, C.city[k], true);
      } else person(x, y, lk, hash(k, 204), ar, 3, C.city[k], true);
      spr = sv;
    }
  }

  // --- life at places (core/life.js: the same activities, hours and placement as the role-play's crowds) ------------------
  // Parks (diversity.json), pagodas, temples and churches (poi worship), beaches, campuses (poi), fishing harbours
  // (flows.json), the sourced weekly markets (livelihood.json) and the city-core sidewalks: dawn exercise, badminton, đá
  // cầu, line dancing, tea in the shade, chess, incense on rằm and mùng 1, Sunday services, unloading the catch, mending
  // nets, fish-sauce yards, swims, Monday flag ceremonies, sidewalk breakfast / coffee / lunch / naps, braziers in the
  // northern cold, hammock cafés in the south, Trung thu lanterns and lion dances, Tết flower stalls, weddings, harvest
  // drying, kites… each by its hours, the day (weekend, lunar calendar, festivals), the place's region and the live
  // weather. Groups are laid out in metres at the figures' own scale (one metre = ps × M_U), so they never overlap; the
  // shared declutter hides a figure under an icon or label. Evening strollers and street food stay nightLife's.
  let LP = null, lpLoading = null, VM = null;
  const SKIP2D = new Set(["stroll", "streetfood"]); // (drawn by nightLife: one owner each)
  const MARKET2D = new Set(["weekly", "flowers", "lanternstall", "liondance"]); // (a marketplace's daily crowd is markets()'s)
  const ensureLife = () => (lpLoading ||= Promise.all([...["poi", "flows", "livelihood", "vehmix"].map((n) => app.loadData(n).catch(() => null)), ensureParks(), loadCatalog()]).then(([P, Fl, Lv, vm, , cat]) => {
    if ((!P || !cat) && !navigator.onLine) { addEventListener("online", () => { lpLoading = null; }, { once: true }); return; }
    VM = vm;
    const L0 = [], add = (x, y, kind, name, o = {}) => { if (x != null) L0.push({ x, y, kind, name: name || "", ...o }); };
    const chr = (P?.religions || []).indexOf("christian");
    for (const r of P?.points?.worship || []) add(r[0], r[1], r[4] === chr ? "church" : "pagoda", r[2]);
    for (const r of P?.points?.beach || []) add(r[0], r[1], "beach", r[2], { coast: true });
    for (const r of P?.points?.university || []) add(r[0], r[1], "campus", r[2]);
    for (const h of Fl?.fishing || []) add(h.x, h.y, "harbour", h.name, { coast: true });
    for (const m of Lv?.markets || []) if (m.days?.length && m.at) add(m.at.x, m.at.y, "market", (document.documentElement.lang === "en" ? m.en : m.vi), { weekday: m.days[0] % 7 });
    for (let k = 0; k < (parks?.n || 0); k++) add(parks.x[k], parks.y[k], "park", parks.name[k]);
    for (let k = 0; k < (core?.n || 0); k++) add(core.x[k] + 0.3 * R, core.y[k] - 0.25 * R, "street", cities[core.city[k]]?.name);
    LP = L0.map((o, i) => {
      const [lon, lat] = mapToLonLat(o.x, o.y), c = grid.cellAt(o.x, o.y);
      return { ...o, i, lon, lat, rank: hash(i, 501), plan: null, key: -1, sc: null,
        place: { id: `${o.kind}:${Math.round(o.x * 10)}:${Math.round(o.y * 10)}`, kind: o.kind, weekday: o.weekday,
          region: regionOf({ vr: vehRegionAt(vm, o.x, o.y), lat, elev: c >= 0 ? w.raw.elev?.[c] ?? 0 : 0, coast: !!o.coast }) } };
    }).sort((a, b) => a.rank - b.rank); // (a stable order: a wide view keeps the same places under the cap)
    LP.forEach((o, i) => { o.i = i; });
    app.requestDraw();
  }));
  const LIFE_K = KIND.indexOf("life"); // hit kind of a life figure (ref = place × 64 + activity)
  const LIFE_CAP = 60;
  const SP = { x: 0, y: 0, face: 0 };
  function lookOf(who, r1, r2, x, y, o) {
    const e = env(x, y, o.lat < SOUTH_LAT, o.place.region === "highlands", o.kind === "street");
    if (who === "child") return lookFor("commute", r1 * 0.3, r2, e); // (a school look, or a raincoat)
    if (who === "elder") return lookFor("exercise", r1, r2, e);
    if (who === "office" || who === "student") return e.rain >= 0.5 && r2 < 0.85 ? LOOK_IDS.indexOf("rain") : LOOK_IDS.indexOf(r1 < 0.2 && T.day?.tet ? "aodai" : "office");
    if (who === "worker") return LOOK_IDS.indexOf("worker");
    if (T.day?.tet && r1 < 0.35 && !(e.rain >= 0.5)) return AODAI; // (áo dài on the first days of Tết, illustrative)
    return lookFor(who === "adult" && o.kind !== "market" ? "commute" : "market", who === "adult" ? 0.4 + r1 * 0.6 : r1, r2, e);
  }
  function life(inV, tm) {
    const ms = now(), mk = Math.floor(ms / 6e4), doc = freshDoc(app.atmos?.doc);
    const k1 = ps * M_U; // one metre at the figures' scale (map units)
    let shownP = 0;
    for (const o of LP) {
      if (shownP >= LIFE_CAP) break;
      if (!inV(o.x, o.y)) continue;
      shownP++;
      if (o.key !== mk) { // once a simulated minute: the scene (and this place's weather)
        o.key = mk;
        o.plan ||= planPlace(o.place);
        o.sc = sceneAt(o.plan, ms, { day: T.day, mood: moodOf(freshWeather(wxAt(doc, o.lon, o.lat, ms))) });
      }
      for (const g of o.sc) {
        if (SKIP2D.has(g.act) || (o.kind === "market" && !MARKET2D.has(g.act))) continue;
        const q = g.q, a = ACT[q.act], ai = ACTS.indexOf(a), ref = o.i * 64 + ai, al = g.alpha;
        const gx = o.x + q.x * k1, gy = o.y - q.y * k1;
        const ps0 = (j) => (q.loop ? (strollAt(q, j, g.n, ms, SP), SP) : (SP.x = q.x + q.slots[j].x, SP.y = q.y + q.slots[j].y, SP.face = q.slots[j].face, SP));
        // the group's things under the people: a table, a stall, a mat, a brazier, incense, a boat at the quay
        const f = a.form;
        if (f === "table") { rect(gx - 0.45 * k1, gy - 0.35 * k1, 0.9 * k1, 0.7 * k1, WARM, al); }
        if (f === "stall") { if (spr) qp("stall", 0, 0, 1, NaN, gx, gy + 0.3 * k1, k1, al * sprU); else rect(gx - 0.9 * k1, gy - 0.4 * k1, 1.8 * k1, 0.8 * k1, q.act === "flowers" ? LRED : q.act === "lanternstall" ? ORANGE : HULL, al); }
        if (q.act === "drying") rect(gx - 2.4 * k1, gy - 1.2 * k1, 4.8 * k1, 2.4 * k1, o.place.region === "highlands" ? HULL : GOLD, 0.85 * al);
        if (q.act === "brazier" || q.act === "votive") { glow(gx, gy, 2.2 * k1, 0.6 * al); rect(gx - 0.2 * k1, gy - 0.2 * k1, 0.4 * k1, 0.4 * k1, ORANGE, al); }
        if (q.act === "incense" || q.act === "offering") { const sx = gx + Math.cos(q.phi) * 1.2 * k1, sy = gy - Math.sin(q.phi) * 1.2 * k1; for (let s2 = 0; s2 < 3; s2++) { const u = (tm * 0.25 + s2 / 3) % 1; rect(sx + Math.sin(tm + s2) * 0.15 * k1, sy - u * 2 * k1, px * 1.2, px * 1.2, GREY, al * (1 - u) * 0.8); } glow(sx, sy, k1, 0.3 * al); }
        for (let j = 0; j < g.n; j++) {
          const m = ps0(j), x = o.x + m.x * k1, y = o.y - m.y * k1, fx = Math.cos(m.face), fy = -Math.sin(m.face);
          const sd = memberSeed(o.plan, q, j), lk = lookOf(a.who, sd, (sd * 7.31) % 1, x, y, o);
          const pose = a.pose === "farm" ? "plant" : null;
          person(x, y, lk, sd, al, LIFE_K, ref, true, fx, fy, !!q.loop, pose, pose ? workFrame(tm, sd) : 0);
          if (q.act === "lanterns" || (q.act === "liondance" && j === 0)) { glow(x, y - 0.9 * k1, 0.9 * k1, 0.5 * al); rect(x + 0.25 * k1, y - 0.95 * k1, 0.3 * k1, 0.35 * k1, j % 3 ? LRED : YEL, al); }
        }
        // the play: a shuttlecock over the net or round the ring, a kite on its string
        if ((q.act === "badminton" || q.act === "volley") && g.n >= 2) {
          const u = (tm * 0.6 + q.rank * 3) % 2, p = u < 1 ? u : 2 - u, A0 = q.slots[0], B0 = q.slots[1];
          const sx = A0.x + (B0.x - A0.x) * p, sy = A0.y + (B0.y - A0.y) * p;
          rect(o.x + (q.x + sx) * k1, o.y - (q.y + sy) * k1 - (1.6 + 2.2 * Math.sin(p * Math.PI)) * k1, px * 1.6, px * 1.6, WHITE, al);
        } else if (q.act === "dacau" && g.n) {
          const u = tm * 0.9 + q.rank * 9, j0 = Math.floor(u) % g.n, j1 = (j0 + 2) % g.n, p = u % 1, A0 = q.slots[j0], B0 = q.slots[j1];
          rect(o.x + (q.x + A0.x + (B0.x - A0.x) * p) * k1, o.y - (q.y + A0.y + (B0.y - A0.y) * p) * k1 - (0.6 + 1.6 * Math.sin(p * Math.PI)) * k1, px * 1.6, px * 1.6, WHITE, al);
        } else if (q.act === "kites") {
          const kx = gx + (3 + Math.sin(tm * 0.7 + q.rank * 5)) * k1, ky = gy - (7 + Math.cos(tm * 0.5) ) * k1;
          rect(kx - 0.4 * k1, ky - 0.4 * k1, 0.8 * k1, 0.8 * k1, [LRED, YEL, BLUE][Math.floor(q.rank * 3)], al);
        }
      }
    }
  }

  function lampsDraw(inV, tm, lp) {
    const Lm = lamps, z = (Rpx < 6 ? 1.3 : Rpx < 20 ? 1.8 : 2.4) * px, dens = (Rpx < 6 ? 0.6 : 1) * lp;
    for (let k = 0; k < Lm.n; k++) {
      const d = Lm.thr[k] - cityEl[Lm.city[k]]; // degrees the sun is below this lamp's switch-on point
      if (d < 0 || Lm.rank[k] >= dens) continue; // (dens moves only with the zoom: 0.6 far out, 1 from 6 px)
      const x = Lm.x[k], y = Lm.y[k];
      if (!inV(x, y)) continue;
      const flash = d < 0.35 && T.h >= 12; // just switched on (in the evening; at dawn they fade out)
      const zz = flash ? z * 1.8 : z;
      rect(x - zz / 2, y - zz / 2, zz, zz, LAMP, flash ? 1 : (0.55 + 0.4 * Math.sin(tm * 1.3 + Lm.ph[k])) * (T.h < 12 ? smooth(0, 0.8, d) : 1) * fadeRank(Lm.rank[k], dens, 0.06));
    }
  }

  function birdsDraw(ctx, inV, tm) {
    // egret flocks by day: standing in the paddy, taking off in turn, a V across the sky, landing at the other end (a
    // roost and a feeding paddy, back and forth, a leg every 30 s); they fade in at dawn and out at dusk at each flock
    const strokes = Rpx >= PERSON_RPX, wz = Math.max(2.5 * px, 0.05 * R), gap = Math.max(0.09 * R, 4 * px);
    if (strokes) ctx.beginPath();
    let any = false;
    for (let fi = 0; fi < (birds?.length || 0); fi++) {
      const b = birds[fi], vis = smooth(-4, -1, b.el);
      if (vis < 0.02) continue;
      const L = Math.hypot(b.bx - b.ax, b.by - b.ay) || 1;
      if (!inV((b.ax + b.bx) / 2, (b.ay + b.by) / 2) && !inV(b.ax, b.ay) && !inV(b.bx, b.by)) continue;
      const u = tm / 30 + b.ph * 2;
      for (let i = 0; i < 7; i++) {
        flock(u, i, FL);
        const fwd = FL.leg === 0, x0 = fwd ? b.ax : b.bx, y0 = fwd ? b.ay : b.by, x1 = fwd ? b.bx : b.ax, y1 = fwd ? b.by : b.ay;
        const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
        // the V in the air, scattered on the ground: blended over take-off and landing
        const vf = smooth(0, 0.12, FL.p) * (1 - smooth(0.88, 1, FL.p));
        const back = Math.abs(i - 3) * gap, side = (i - 3) * gap * 0.8;
        const ga = hash(fi, i) * 6.283, gr = (0.05 + 0.1 * hash(i, fi)) * R, gx = Math.cos(ga) * gr, gy = Math.sin(ga) * gr * 0.6;
        const ox = (-ux * back - uy * side) * vf + gx * (1 - vf), oy = (-uy * back + ux * side) * vf + gy * (1 - vf);
        const bx = x0 + (x1 - x0) * FL.p + ox, by = y0 + (y1 - y0) * FL.p + oy - FL.alt * 0.8 * R;
        if (!inV(bx, by)) continue;
        if (!strokes) { if (FL.fly) rect(bx - px * 0.6, by - px * 0.6, px * 1.2, px * 1.2, WHITE, 0.9 * vis * vf); continue; }
        const al = 0.95 * vis * lodU;
        if (FL.fly) {
          const glide = FL.alt > 0.6 && Math.sin(tm * 0.8 + i) > 0.3; // flapping, with glides high up; wings set for landing
          if (spr) qp("egret", 0, ux, uy, glide || FL.p > 0.9 ? NaN : tm + i * 0.23, bx, by, wz * 1.5, al * sprU);
          if (!spr || sprU < 1) {
            const flap = glide ? -wz * 0.15 : Math.sin(tm * 7 + i) * wz * 0.6;
            ctx.moveTo(bx - wz, by - flap); ctx.lineTo(bx, by); ctx.lineTo(bx + wz, by - flap);
          }
        } else { // standing, feeding now and then
          const peck = Math.sin(tm * (0.9 + 0.4 * hash(i, fi + 7)) + i * 1.9) > 0.4 ? 1 : 0, dir = hash(fi, i + 9) < 0.5 ? 1 : -1;
          if (spr) qp("egret_stand", 0, dir, 0.3, peck + 0.5, bx, by, wz * 1.5, al * sprU);
          const va = spr ? al * (1 - sprU) : al;
          if (va > 0.02) { rect(bx - px, by - wz * 0.6, 2 * px, wz * 0.6, WHITE, va); rect(bx + dir * px * (peck ? 1.5 : 0.5), by - wz * (peck ? 0.4 : 1), px, px * 1.2, WHITE, va); }
        }
        hit(bx, by, 6, FL.fly ? FL.leg : 2);
        any = true;
      }
    }
    if (strokes && any && (!spr || sprU < 1)) { ctx.strokeStyle = "#f6f2ea"; ctx.lineWidth = 1.2 * px; ctx.globalAlpha = 0.9 * lodU * (spr ? 1 - sprU : 1); ctx.stroke(); ctx.globalAlpha = 1; }
    if (any) shown = true;
    // swiftlets: a swirl over Khánh Hòa's coast while it is light
    for (const sw of swifts || []) {
      const sa = 0.85 * smooth(-6, -3, sw.el);
      if (sa < 0.02 || !inV(sw.x, sw.y)) continue;
      for (let i = 0; i < 12; i++) {
        const rr = (0.4 + 0.7 * hash(i, 3)) * R, a = tm * (0.8 + 0.6 * hash(i, 5)) + i * 0.52;
        const x = sw.x + Math.cos(a) * rr, y = sw.y + Math.sin(a * 1.3) * rr * 0.6;
        const z = (Rpx < PERSON_RPX ? 1.1 : 1.8) * px;
        rect(x - z / 2, y - z / 2, z, z, Rpx < PERSON_RPX ? GREY : DARK, sa);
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
      const dk = fi < 64 ? festDark[fi] : 0;
      if (dk > 0.05) for (let j = 0; j < 10; j++) { // after dark: lanterns strung round the festival ground, glowing
        const a = j * 0.628 + hash(fi, j + 70), z = Math.max(1.6 * px, 0.04 * R), lx = fe.x + Math.cos(a) * 0.45 * R, ly = fe.y + Math.sin(a) * 0.3 * R - 0.08 * R + Math.sin(tm * 0.9 + j) * 0.01 * R;
        glow(lx, ly, z * 2.2, 0.35 * dk);
        rect(lx - z / 2, ly - z / 2, z, z * 1.2, j % 3 ? LRED : YEL, dk * (0.8 + 0.2 * Math.sin(tm * 2 + j)));
      }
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
    id: "people", z: 92, belowLabels: true, // above the night shade (90) and the sky (91), under the guide badges (95) and the banners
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
    if (k === "life") { const p = LP?.[o.ref >> 6], a = ACTS[o.ref & 63]; return `${t(a?.en || "")}${p?.name ? ` · ${p.name}` : ""}`; }
    if (k === "egret") return o.ref === 2 ? t("Egrets feeding in the paddy") : o.ref === 0 ? t("Egrets flying out to the paddies") : t("Egrets flying home to roost");
    if (k === "nightmarket") return mk.name[o.ref] || t("Night market");
    if (k === "streetfood") return `${t("Street food in the evening")} · ${cities[o.ref]?.name || ""}`;
    if (k === "walker") return o.ref >= 0 ? `${t("Evening stroll")} · ${cities[o.ref]?.name || ""}` : t("Evening stroll");
    return t("Swiftlets over Khánh Hòa's coast");
  }
  const noteOf = (k) => NOTE[k === "nightmarket" || k === "streetfood" || k === "walker" ? "night" : k === "farmer" || k === "herder" ? "fields" : k === "trader" || k === "floating" ? "markets" : k === "egret" || k === "swift" ? "birds" : k === "commuter" ? "commute" : k === "festival" ? "festivals" : k === "life" ? "life" : "lantern"];
  const TALK = new Set(["farmer", "herder", "trader", "floating", "commuter", "festival", "lantern", "nightmarket", "streetfood", "walker"]);
  const NPC_KIND = { floating: "trader", nightmarket: "trader", streetfood: "trader", walker: "commuter" }; // (who they talk as: ext/npc kinds)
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
      const byMk = o.kind === "trader" || o.kind === "floating" || o.kind === "nightmarket";
      const idx = byMk ? mk.idx[o.ref] : ownerAt(o.x, o.y);
      if (idx < 0) return false;
      const who = { kind: NPC_KIND[o.kind] || o.kind };
      if (who.kind === "trader") { who.name = byMk ? mk.name[o.ref] || "" : ""; who.n = mk?.per.get(idx) || 0; }
      if (o.kind === "festival") who.fest = T.fests[o.ref];
      return app.npc.tell(idx, who);
    },
  });

  // --- switches (Map → Living map) -----------------------------------------------------------------------------------------
  const TOG = [
    ["markets", "🧺", "Market life", "People fill the OpenStreetMap marketplaces in the morning (and a small afternoon market); boats crowd the floating markets of the Mekong delta at dawn. Illustrative crowds and typical hours. Off with Effects off."],
    ["fields", "🌾", "Field work", "People in the rice fields by the month's crop stage (USDA FAS crop calendar): bent over transplanting, weeding, reaping with sickles, carrying the sheaves to the drying yard; buffalo grazing along the northern dykes and duck herds in the Mekong between crops. Illustrative people, motion and a typical working day. Off with Effects off."],
    ["commute", "🚲", "Rush hour", "Around 6:30 and 16:30 people stream into the 63 cities and home again, more from cities with more town dwellers (NSO urban population); bicycles before 2000, motorbikes after, cars joining from 2020, following the timeline's year. Illustrative, not traffic data. Off with Effects off."],
    ["exercise", "🧘", "Life at places", "Daily life at the places mapped in OpenStreetMap (seen from the city zoom): dawn exercise, badminton and đá cầu in the parks, tea and chess in the shade, incense at the pagodas on the 1st and 15th of the lunar month, Sunday services, the catch landed at the fishing harbours at dawn, net mending, swims at the beaches, sidewalk breakfast, coffee, lunch and naps in the city centres, Trung thu lanterns, Tết flower stalls; braziers in the northern cold, hammock cafés in the south; fewer outside in the rain, more in the shade in the heat, the boats in harbour in strong wind (GFS). Illustrative people and typical hours. Off with Effects off."],
    ["lamps", "💡", "City lights at dusk", "Street lights switch on in each city as its own sun goes down (computed sun position: east before west) and twinkle through the night. The lamps' places are illustrative. Off with Effects off."],
    ["birds", "🕊", "Birds", "Egret flocks by day: they feed in the paddies, take off in turn, fly in a V to their roost or another paddy and land again; swiftlets swirl over Khánh Hòa's coast. Illustrative birds and flights, not sightings. Off with Effects off."],
    ["night", "🌙", "Night life", "From dusk: night markets at the OpenStreetMap marketplaces named “chợ đêm” / “night market” / “phố đêm” and at one in four marketplaces in each city's core hexes (about 18:00–22:30); street food under lamps on the core hexes (17:00–23:00); evening walkers along their streets and round the OpenStreetMap parks (18:00–22:00, fewer after). A city's core: the 3–10 hexes nearest its seat, more for more town dwellers (NSO). Illustrative people and typical hours. Off with Effects off."],
    ["festivals", "🏮", "Festivals today", "The festivals of the Vietnamese Wikipedia list held today by the lunar calendar (dates by Hồ Ngọc Đức's calendar): a ring, a crowd and flags at the festival ground; Hội An's lanterns on the night of the full moon (rằm). The crowds are illustrative."],
  ];
  const FAR_NOTE = { // what the far-zoom pulses add (flows/pulse.js)
    markets: t("Far out, each of the 63 cities glows by day with the market hours, bigger for more town dwellers (illustrative)."),
    fields: t("Far out, glints roll over the paddies in the colour of the month's crop stage (illustrative wind)."),
    night: t("Far out, the cities glow warm at night and their night markets and street-food hexes pulse (illustrative).") };
  for (const [id, icon, lbl, title] of TOG) {
    app.ui?.addMapToggle?.({ id: `people-${id}`, group: "living", icon, default: true, nature: "illustrative", label: t(lbl), title: FAR_NOTE[id] ? `${t(title)} ${FAR_NOTE[id]}` : t(title),
      get: () => on[id], set: (v) => { on[id] = !!v; anyOn = Object.values(on).some(Boolean); app.requestDraw(); } });
  }

  app.people = { get state() { return { ...T, drawn: n, hits: nh }; }, on, at: (k) => (k < nh ? { x: hx[k], y: hy[k], kind: KIND[hk[k]] } : null), get markets() { return mk; } };
}
