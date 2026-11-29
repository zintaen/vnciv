// Historical boundaries (stream borders; phase J: the engine behind the journey "Bản đồ qua các thời kỳ"). The province
// map at each change from 1976 to 2026, and the North's provinces of 1965 and 1968 (the south of the 17th parallel one
// undivided, greyed region, the line dashed), from data/borders_history.json (lazy; pipeline/build/ext_borders.py,
// docs/DATA_CONTRACTS.md "borders_history.json"). There is no dock or mode of its own any more: the journey player
// (ext/story/journeys.js) calls app.borders.apply(k) per shot and app.borders.clear() at the end. While a frame is
// applied its outlines, band colours and names replace the map's own (world.js adminBorders on the frame's hex array),
// stroked on top too (an app.motion item, redrawn only when the map draws); the previous borders come back on clear().
// A step animates on app.motion: the hexes whose province changed glow and fade to a faint tint, the old border lines
// fade out (Effects off / reduced motion: the tint only). Old links borders=<frame | year> open the journey there
// (ext/story/journeys.js registers the key).
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import { adminBorders } from "../../world.js";

const STEP_MS = 1400;
const TINT = 0.14; // the changed hexes' tint once the transition is over (and with Effects off)
const VI = lang === "vi";
const yearOf = (f) => +String(f.date).slice(0, 4);
const KIND = { city: "Centrally governed city", zone: "Special zone", south: "Not divided into provinces on this map" };
const SOUTH = "south"; // 1954–1975 frames: everything south of the 17th parallel, one region (see the data's rules)
const unitName = (p) => (p.kind === SOUTH ? t("South of the 17th parallel") : p.name);
// "Province" is already in the dictionary as "Tỉnh/thành" (a province or a city); here it means a tỉnh only
const kindName = (k) => (k === "province" ? (VI ? "Tỉnh" : "Province") : t(KIND[k] || k));
const abbrOf = (name) => name.replace(/^TP\.\s*/, "").split(/[\s–-]+/).filter(Boolean).map((s) => s[0].toUpperCase()).join("");

export async function install(app) {
  const w = app.w, grid = w.grid, raw = w.raw, M = app.motion;
  if (!grid || !Array.isArray(raw?.owner)) return;
  // adminBorders caches the map's own (34) borders on its first call, from whatever w holds then: seed it now, before
  // this mode ever swaps its frames in (else a later "34" from the timeline would hand back one of ours)
  adminBorders(w, "34");
  const land = [];
  for (let i = 0; i < grid.size; i++) if (raw.owner[i] >= 0) land.push(i);

  let D = null, loading = null;
  const model = new Map(); // frame index → {cells: Array, borders, sig: [], label: []}
  let cur = -1, saved = null;
  let fx = null; // {fill: Path2D, old: Path2D, p, tween}

  function load() {
    loading ??= app.loadData("borders_history").then((d) => {
      if (!d && !navigator.onLine) { // offline: fetched again once back online (and shown if the borders view is still open)
        addEventListener("online", () => { loading = null; }, { once: true }); // (asked again by the next journey)
        return null;
      }
      if (!d?.frames?.length || d.n_land !== land.length) { console.warn("borders_history.json missing or out of step with world.json"); return null; }
      D = d;
      return d;
    });
    return loading;
  }
  function frameModel(k) {
    if (model.has(k)) return model.get(k);
    const f = D.frames[k];
    const cells = Array.from(raw.owner, (o) => (o < 0 ? o : -1));
    let j = 0;
    for (let r = 0; r < f.cells.length; r += 2) for (let n = 0; n < f.cells[r + 1]; n++) cells[land[j++]] = f.cells[r];
    const units = f.provinces.map((p) => ({ name: unitName(p), abbr: abbrOf(unitName(p)) }));
    // world.js computes outlines, band colours and labels for any hex → region array (the "63" path, on a stand-in w)
    const borders = adminBorders({ grid, raw: { county: cells, counties: units } }, "63");
    // a province's identity across frames: its hex set (count + index sum) and its name and kind
    const cnt = new Array(units.length).fill(0), sum = new Array(units.length).fill(0);
    for (const i of land) { cnt[cells[i]]++; sum[cells[i]] += i; }
    const sig = units.map((_, p) => `${cnt[p]}:${sum[p]}`);
    const label = f.provinces.map((p) => `${p.name}|${p.kind}`);
    const lines = new Path2D(), L = borders.stateLines;
    for (let k = 0; k < L.length; k += 4) { lines.moveTo(L[k], L[k + 1]); lines.lineTo(L[k + 2], L[k + 3]); }
    // the 17th parallel (1954–1975 frames): the edges between the south region and the North, and the region itself
    let line17 = null, south = null, tag = null;
    const s = f.provinces.findIndex((p) => p.kind === SOUTH);
    if (s >= 0) {
      line17 = new Path2D(); south = new Path2D();
      const C = grid.corners;
      for (const i of land) {
        if (cells[i] !== s) continue;
        const cx = grid.cx(i), cy = grid.cy(i);
        south.moveTo(cx + C[0][0], cy + C[0][1]);
        for (let d = 1; d < 6; d++) south.lineTo(cx + C[d][0], cy + C[d][1]);
        south.closePath();
        for (let d = 0; d < 6; d++) {
          const j = grid.neighbour(i, d);
          if (j < 0 || cells[j] < 0 || cells[j] === s) continue;
          const x0 = cx + C[d][0], y0 = cy + C[d][1], x1 = cx + C[(d + 1) % 6][0], y1 = cy + C[(d + 1) % 6][1];
          line17.moveTo(x0, y0); line17.lineTo(x1, y1);
          if (!tag || x1 > tag.x) tag = { x: Math.max(x0, x1), y: (y0 + y1) / 2 }; // the coast end, for the label
        }
      }
    }
    const m = { cells, borders, sig, label, lines, line17, south, tag };
    model.set(k, m);
    return m;
  }

  // --- map: borders, tooltip, transition ---------------------------------------------------------------------------
  const keep = () => ({ bands: w.bands, stateLines: w.stateLines, bandColor: w.bandColor, stateLabels: w.stateLabels });
  function applyBorders(b) {
    w.bands = b.bands; w.stateLines = b.stateLines; w.bandColor = b.bandColor; w.stateLabels = b.stateLabels;
    app.refreshLens(); // also re-renders the cached map (borders, names)
  }
  app.on?.("year", () => { // the timeline swapped the 34/63 borders under us: keep its choice for later, show ours
    if (cur < 0) return;
    saved = keep();
    applyBorders(frameModel(cur).borders);
  });

  function transition(from, to) {
    fx?.tween?.();
    fx = null;
    if (from < 0 || from === to) return;
    const a = frameModel(from), b = frameModel(to);
    const fill = new Path2D();
    let n = 0;
    for (const i of land) {
      const pa = a.cells[i], pb = b.cells[i];
      if (a.sig[pa] === b.sig[pb] && a.label[pa] === b.label[pb]) continue;
      const cx = grid.cx(i), cy = grid.cy(i);
      fill.moveTo(cx + grid.corners[0][0], cy + grid.corners[0][1]);
      for (let d = 1; d < 6; d++) fill.lineTo(cx + grid.corners[d][0], cy + grid.corners[d][1]);
      fill.closePath();
      n++;
    }
    fx = { fill, old: a.lines, n, p: 0, tween: null };
    const me = fx;
    let done = !M?.tween;
    // (with Effects off the tween ends synchronously, before it returns its cancel function)
    const cancel = M?.tween?.({ from: 0, to: 1, ms: STEP_MS, ease: "out", onUpdate: (v) => { me.p = v; },
      onDone: () => { done = true; me.tween = null; me.p = 1; app.requestDraw(); } });
    me.tween = done ? null : cancel;
    if (done) me.p = 1;
  }
  M?.register?.({
    id: "borders-step", z: 95, ambient: false,
    active: () => !!fx?.tween,
    draw(ctx, cam, a, f) {
      if (cur < 0) return;
      ctx.save();
      // the frame's province outlines, legible at every zoom (the base map's own borders are thin from afar)
      // (a dark halo under the gold line: on the daylight terrain the gold alone was all but invisible)
      ctx.lineJoin = "round";
      const fm = frameModel(cur);
      ctx.lineWidth = 3.4 / cam.scale;
      ctx.strokeStyle = "rgba(24,16,6,0.55)";
      ctx.stroke(fm.lines);
      ctx.lineWidth = 1.6 / cam.scale;
      ctx.strokeStyle = "rgba(255,226,160,0.9)";
      ctx.stroke(fm.lines);
      if (fm.line17) {
        // the undivided south: a grey wash; the line: dashed, with its name at the coast end
        ctx.fillStyle = "rgba(60,60,66,0.45)";
        ctx.fill(fm.south);
        ctx.lineWidth = 2.6 / cam.scale;
        ctx.strokeStyle = "#f2efe6";
        ctx.setLineDash([7 / cam.scale, 5 / cam.scale]);
        ctx.stroke(fm.line17);
        ctx.setLineDash([]);
        if (fm.tag) {
          const fs = 13 / cam.scale;
          ctx.font = `600 ${fs}px "Be Vietnam Pro", system-ui, sans-serif`;
          // above the line, ending at the coast: out at sea it ran into the Quần đảo Hoàng Sa label at the same latitude
          ctx.textBaseline = "bottom";
          ctx.textAlign = "right";
          ctx.lineWidth = 3 / cam.scale;
          ctx.strokeStyle = "rgba(20,20,24,0.85)";
          ctx.fillStyle = "#f2efe6";
          const txt = t("17th parallel (1954–1975)"), x = fm.tag.x, y = fm.tag.y - 5 / cam.scale;
          ctx.strokeText(txt, x, y);
          ctx.fillText(txt, x, y);
          ctx.textAlign = "left";
        }
      }
      if (!fx?.n) { ctx.restore(); return; }
      const p = f.still ? 1 : fx.p;
      ctx.fillStyle = `rgba(255,214,120,${(0.5 * (1 - p) + TINT * p).toFixed(3)})`;
      ctx.fill(fx.fill);
      if (p < 1) {
        ctx.lineWidth = 2.5 / cam.scale;
        ctx.strokeStyle = `rgba(255,236,190,${(0.9 * (1 - p)).toFixed(3)})`;
        ctx.setLineDash([6 / cam.scale, 4 / cam.scale]);
        ctx.stroke(fx.old);
      }
      ctx.restore();
    },
  });

  app.registerStaticLayer?.({
    id: "borders-history", z: 89, snapshot: false,
    visible: () => cur >= 0,
    sig: () => String(cur),
    draw() {},
    hit(x, y) {
      const i = grid.cellAt(x, y);
      if (i < 0 || cur < 0) return null;
      const p = frameModel(cur).cells[i];
      return p >= 0 ? { p } : null;
    },
    tooltip({ p }) {
      const f = D.frames[cur], pr = f.provinces[p];
      return `<b>${esc(unitName(pr))}</b><br><span class="muted">${esc(kindName(pr.kind))} · ${esc(String(yearOf(f)))}</span>`;
    },
  });

    // the box of the hexes whose province changed between two frames (km), or null (a change of status only)
  function diffBox(from, to) {
    if (from < 0 || to < 0 || from === to) return null;
    const a = frameModel(from), b = frameModel(to);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const i of land) {
      const pa = a.cells[i], pb = b.cells[i];
      if (a.sig[pa] === b.sig[pb] && a.label[pa] === b.label[pb]) continue;
      const x = grid.cx(i), y = grid.cy(i);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return x0 <= x1 ? { x0, y0, x1, y1 } : null;
  }
  function show(k, { animate = true } = {}) {
    if (!D || k < 0 || k >= D.frames.length) return;
    const from = cur;
    if (cur < 0) { saved = keep(); app.timeline?.replay?.close?.(); }
    cur = k;
    applyBorders(frameModel(k).borders);
    if (animate) transition(from, k); else { fx?.tween?.(); fx = null; }
    app.requestDraw();
  }
  function clear() {
    fx?.tween?.(); fx = null;
    if (cur < 0) return;
    cur = -1;
    if (saved) { applyBorders(saved); saved = null; }
    app.requestDraw();
  }
  const byYear = (y) => { let k = 0; D.frames.forEach((f, i) => { if (yearOf(f) <= y) k = i; }); return k; };
  /** A frame id ("1991-08") or a year (the last change dated in or before it) → frame index (the last one if neither). */
  const resolve = (v) => {
    const s = String(v ?? "");
    const byId = D.frames.findIndex((f) => f.id === s);
    if (byId >= 0) return byId;
    const y = parseInt(s, 10);
    return Number.isFinite(y) ? byYear(Math.max(yearOf(D.frames[0]), y)) : D.frames.length - 1;
  };

  app.borders = {
    load,
    /** Apply frame k (animated from the frame shown before, if any). */
    apply: (k, o) => show(k, o),
    /** Back to the map's own borders. */
    clear,
    diffBox,
    resolve: (v) => (D ? resolve(v) : -1),
    get data() { return D; },
    /** Old entry point: the journey "Bản đồ qua các thời kỳ" at a frame id or a year (null: its first frame). */
    show: (v) => app.journeys?.open("borders", { frame: v }),
    close: () => { if (app.journeys?.current?.id === "borders") app.journeys.close(); },
    get frame() { return D && cur >= 0 ? D.frames[cur].id : null; },
    get changed() { return fx?.n || 0; }, // hexes lit by the last step (debugging)
    frames: async () => ((await load())?.frames || []).map((f) => ({ id: f.id, date: f.date, count: f.count })),
  };
}
