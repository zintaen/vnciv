// Map sweep probe (dev only; the deploy drops web/dev/). tools/sweep2d.py tiles the country with it and tools/regress.py
// asserts its numbers. Loaded into a running atlas page: `const S = await import("./dev/sweep.js")`, then
// `await S.frame({x, y, s})` puts the camera there (map units, css px per unit), waits for the data the zoom asks for,
// re-renders once while recording every fillText / strokeText / drawImage on the map canvas and on the cached static
// map (tagged by the static layer, the built-in step of render/map.js or the motion item that drew it), and returns:
//   texts, sprites      what was drawn where (css px), by layer
//   overlaps            label-on-label pairs, sprite-on-label (a sprite of a motion item over a cached label), and
//                       marker-on-marker pairs (icons of static layers / items covering each other)
//   entities            each motion sprite's centre in map units, on land or water (the smoothed shore the map draws),
//                       its hex's water code and land cover: tools/sweep2d.py applies the per-layer terrain rules
//   seams               long, perfectly straight horizontal or vertical step edges in the pixels (tile or cache seams,
//                       clip edges), outside the drawn text and sprites
//   holes               transparent pixels and flat single-colour blocks
//   staticMs            the cached map's render time
// Nothing here runs unless a tool loads it; render/map.js and app/motion.js only tag `globalThis.__mapDebug.layer`.
const D = (globalThis.__mapDebug ??= { layer: null, rec: null });
const { STAMP_KIND } = await import(new URL("js/render/art/terrain.js", document.baseURI)); // terrain sprite → stamp name
const P = CanvasRenderingContext2D.prototype;
let inflight = 0;
if (!P.__swept) {
  P.__swept = true;
  const ft = P.fillText, st = P.strokeText, di = P.drawImage;
  const box = (ctx, x0, y0, x1, y1) => {
    const m = ctx.getTransform();
    const xs = [m.a * x0 + m.c * y0 + m.e, m.a * x1 + m.c * y0 + m.e, m.a * x0 + m.c * y1 + m.e, m.a * x1 + m.c * y1 + m.e];
    const ys = [m.b * x0 + m.d * y0 + m.f, m.b * x1 + m.d * y0 + m.f, m.b * x0 + m.d * y1 + m.f, m.b * x1 + m.d * y1 + m.f];
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  };
  const tbox = (ctx, s, x, y) => {
    const w = ctx.measureText(s).width, px = parseFloat((/([\d.]+)px/.exec(ctx.font) || [0, 10])[1]);
    const a = ctx.textAlign, b = ctx.textBaseline;
    const x0 = a === "center" ? x - w / 2 : a === "right" || a === "end" ? x - w : x;
    const y0 = b === "top" || b === "hanging" ? y : b === "middle" ? y - px / 2 : b === "bottom" || b === "ideographic" ? y - px : y - 0.78 * px;
    return box(ctx, x0, y0, x0 + w, y0 + px);
  };
  const keep = (ctx) => D.rec && ctx.canvas && ctx.canvas.width > 200 && ctx.globalAlpha > 0.05;
  P.fillText = function (s, x, y, ...r) {
    if (keep(this)) D.rec.push({ c: this.canvas, op: "t", l: D.layer, t: String(s), b: tbox(this, String(s), x, y) });
    return ft.call(this, s, x, y, ...r);
  };
  P.strokeText = function (s, x, y, ...r) {
    if (keep(this)) D.rec.push({ c: this.canvas, op: "h", l: D.layer, t: String(s), b: tbox(this, String(s), x, y) });
    return st.call(this, s, x, y, ...r);
  };
  P.drawImage = function (img, ...a) {
    if (keep(this) && !img?.dataset?.composite) { // (a layer's own scratch canvas composited back: not a sprite)
      let dx, dy, dw, dh;
      if (a.length === 2) [dx, dy, dw, dh] = [a[0], a[1], img.width, img.height];
      else if (a.length === 4) [dx, dy, dw, dh] = a;
      else [dx, dy, dw, dh] = a.slice(4);
      const k = STAMP_KIND.get(img); // (a terrain stamp whichever layer draws it: the coast and border bands redraw them, ext/islands2d)
      D.rec.push({ c: this.canvas, op: "i", src: img, l: k ? `step:40:${k}` : D.layer, cl: !!D.clipped, b: box(this, dx, dy, dx + dw, dy + dh) });
    }
    return di.call(this, img, ...a);
  };
  const f0 = globalThis.fetch;
  globalThis.fetch = function (...a) {
    inflight++;
    return f0.apply(this, a).finally(() => { inflight--; });
  };
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const raf = () => new Promise((ok) => requestAnimationFrame(() => ok()));

function wrapLayers(app) {
  const wrap = (l, tag) => {
    if (l.__swept) return;
    l.__swept = true;
    const d = l.draw;
    l.draw = function (...a) {
      const was = D.layer;
      D.layer = tag + l.id;
      try { return d.apply(this, a); } finally { D.layer = was; }
    };
  };
  for (const l of app.staticLayers()) wrap(l, "layer:");
  for (const o of app.overlays?.() || []) if (o.id) wrap(o, "overlay:");
}

/** Wait until the camera rests and no fetch has been in flight for `quiet` ms (max `max` ms). */
export async function settle(app, quiet = 600, max = 12000) {
  const t0 = performance.now();
  let calm = 0;
  while (performance.now() - t0 < max) {
    await sleep(150);
    calm = inflight === 0 && !app.cam.moving && !app.cam.flight ? calm + 150 : 0;
    if (calm >= quiet) return true;
  }
  return false;
}

// A soft effect (a radial glow, a smoke puff, a mist blob: light, not an icon) is not checked for overlaps: a small
// canvas whose corners are clear and whose centre is translucent. Judged once per source.
const softs = new WeakMap();
let sc = null;
function isSoft(src) {
  if (!(src instanceof HTMLCanvasElement) || src.width > 160 || src.height > 160 || src.width < 4) return false;
  let v = softs.get(src);
  if (v !== undefined) return v;
  sc ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  sc.canvas.width = src.width; sc.canvas.height = src.height;
  sc.clearRect(0, 0, src.width, src.height);
  sc.drawImage(src, 0, 0);
  const a = (x, y) => sc.getImageData(Math.floor(x), Math.floor(y), 1, 1).data[3];
  const W = src.width, H = src.height;
  v = a(0, 0) === 0 && a(W - 1, H - 1) === 0 && a(W / 2, H / 2) < 245 && a(W / 2, H / 2) > a(W / 4, H / 2) && a(W / 4, H / 2) > 0;
  softs.set(src, v);
  return v;
}

const inter = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const area = (a) => (a[2] - a[0]) * (a[3] - a[1]);
// pairs of boxes (by a coarse grid) whose overlap is more than `frac` of the smaller one
function pairs(A, B, frac, same) {
  const G = 64, cell = new Map(), out = [];
  B.forEach((b, j) => {
    for (let gx = Math.floor(b.b[0] / G); gx <= Math.floor(b.b[2] / G); gx++) for (let gy = Math.floor(b.b[1] / G); gy <= Math.floor(b.b[3] / G); gy++) {
      const k = gx * 10007 + gy;
      (cell.get(k) || cell.set(k, []).get(k)).push(j);
    }
  });
  const seen = new Set();
  A.forEach((a, i) => {
    for (let gx = Math.floor(a.b[0] / G); gx <= Math.floor(a.b[2] / G); gx++) for (let gy = Math.floor(a.b[1] / G); gy <= Math.floor(a.b[3] / G); gy++) {
      for (const j of cell.get(gx * 10007 + gy) || []) {
        if (same && j <= i) continue;
        const key = i * 1e6 + j;
        if (seen.has(key)) continue;
        seen.add(key);
        const b = B[j], o = inter(a.b, b.b);
        if (o > frac * Math.min(area(a.b), area(b.b)) && o > 4) out.push([a, b, o]);
      }
    }
  });
  return out;
}

// Long straight step edges: a column (row) where many consecutive pixels jump by > thr against the pixel before,
// while the pixels on either side of the jump are smooth (a sharp cut, not a gradient), outside the masked boxes.
function seams(img, W, H, mask, minLen, thr = 22) {
  const d = img.data, out = [];
  const lum = new Float32Array(W * H);
  for (let i = 0, j = 0; i < lum.length; i++, j += 4) lum[i] = 0.3 * d[j] + 0.59 * d[j + 1] + 0.11 * d[j + 2];
  const scan = (vertical) => {
    const N = vertical ? W : H, M = vertical ? H : W;
    const at = vertical ? (p, q) => lum[q * W + p] : (p, q) => lum[p * W + q];
    const masked = vertical ? (p, q) => mask[q * W + p] : (p, q) => mask[p * W + q];
    for (let p = 2; p < N - 2; p++) {
      let run = 0, start = 0, sum = 0, sign = 0;
      for (let q = 0; q <= M; q++) {
        let ok = false, sg = 0, jump = 0;
        if (q < M && !masked(p, q) && !masked(p - 1, q)) {
          jump = at(p, q) - at(p - 1, q);
          sg = Math.sign(jump);
          ok = Math.abs(jump) > thr && Math.abs(at(p + 1, q) - at(p, q)) < Math.abs(jump) * 0.35 && Math.abs(at(p - 1, q) - at(p - 2, q)) < Math.abs(jump) * 0.35;
        }
        if (ok && (run === 0 || sg === sign)) { if (!run) { start = q; sign = sg; sum = 0; } run++; sum += Math.abs(jump); continue; }
        if (run >= minLen) out.push({ dir: vertical ? "v" : "h", at: p, from: start, to: start + run, len: run, contrast: Math.round(sum / run) });
        run = 0;
        if (ok) { run = 1; start = q; sign = sg; sum = Math.abs(jump); }
      }
    }
  };
  scan(true);
  scan(false);
  return out;
}

function holes(img, W, H, B) {
  const d = img.data;
  let transparent = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) transparent++;
  // B device px (24 css px) blocks of one exact colour (rendered land and sea always carry some texture or gradient)
  const flat = [], st = Math.max(2, Math.round(B / 12));
  for (let y = 0; y + B <= H; y += B) for (let x = 0; x + B <= W; x += B) {
    const j0 = (y * W + x) * 4;
    let same = true;
    for (let yy = 0; yy < B && same; yy += st) for (let xx = 0; xx < B; xx += st) {
      const j = ((y + yy) * W + x + xx) * 4;
      if (d[j] !== d[j0] || d[j + 1] !== d[j0 + 1] || d[j + 2] !== d[j0 + 2]) { same = false; break; }
    }
    if (same) flat.push([x, y, `${d[j0]},${d[j0 + 1]},${d[j0 + 2]}`]);
  }
  return { transparent, flat };
}

let probe = null, shore = null, rb = null, mapMod = null;
async function terrain(app) {
  if (!shore) {
    const { shoreRegions } = await import(new URL("js/render/art/water.js", document.baseURI));
    shore = shoreRegions(app.w);
    probe = document.createElement("canvas").getContext("2d");
  }
  const w = app.w;
  return (x, y) => {
    const c = w.grid.cellAt(x, y);
    // (the hex grid's border is coarse, ~5 km: a town on the line, Lào Cai, can sit in a cell given to the neighbour;
    // a sprite counts as abroad only with no Vietnamese cell next to it)
    let vnNear = false;
    if (c >= 0) for (let d = 0; d < 6 && !vnNear; d++) { const j = w.grid.neighbour(c, d); vnNear = j >= 0 && w.raw.owner[j] >= 0; }
    return { land: probe.isPointInPath(shore.land, x, y, "evenodd"), water: c >= 0 ? w.raw.water[c] : null, cover: c >= 0 ? w.raw.cover[c] : null, owner: c >= 0 ? w.raw.owner[c] : null, vnNear };
  };
}

/**
 * o: {x, y, s} camera centre (map units) and scale (css px per unit); img: return the frame as a PNG data URL;
 * seamMin: shortest straight edge reported (css px, default 160); keepRecs: return every text and sprite box.
 */
export async function frame(o) {
  // (right after load the startup batch re-renders in steps while the old cache stays on screen: then ask once more)
  for (let k = 0; ; k++) {
    const r = await frame1(o);
    if (!r.error || k >= 2) return r;
    await sleep(1500);
  }
}
async function frame1(o) {
  const app = globalThis.__app, cam = app.cam;
  cam.stop?.();
  if (o.s != null) cam.scale = cam.clampScale ? cam.clampScale(o.s) : o.s;
  if (o.x != null) { cam.x = o.x; cam.y = o.y; }
  cam.clamp?.();
  app.requestDraw();
  await settle(app, o.quiet ?? 600);
  wrapLayers(app);
  // a warm render first (sprite caches filled at this zoom), timed; then the recorded one
  const ps = app.perf.static;
  if (ps.__n == null) { const push = ps.push.bind(ps); ps.__n = 0; ps.push = (...a) => { ps.__n++; return push(...a); }; }
  const rendered = async () => { const n = ps.__n; app.invalidate(); const t0 = performance.now(); while (ps.__n === n && performance.now() - t0 < 5000) await raf(); await raf(); };
  await rendered();
  const warmMs = ps.at(-1); // (the view was rendered once while settling: this one re-uses the cached glyph tiles)
  mapMod ??= await import(new URL("js/render/map.js", document.baseURI));
  // the recorded render paints the terrain glyphs straight into the cache (no cached tile bitmaps), so their stamps are seen
  const tiles = mapMod.setGlyphTiles ? (mapMod.setGlyphTiles(() => false), true) : false;
  D.rec = [];
  await rendered();
  if (tiles) mapMod.setGlyphTiles((dpr) => dpr < 2);
  for (let k = 0; k < (o.frames ?? 2); k++) await raf();
  const rec = D.rec;
  D.rec = null;
  const coldMs = ps.at(-1);
  const main = document.getElementById("map"), dpr = main.width / cam.w;
  // the cached map: the canvas render/map.js's steps drew into; its blit onto the map canvas gives the offset
  const cacheCv = rec.find((r) => r.l && r.l.startsWith("step:") && r.c !== main)?.c;
  let blit = -1;
  for (let i = rec.length - 1; i >= 0; i--) if (rec[i].c === main && rec[i].op === "i" && rec[i].src === cacheCv) { blit = i; break; }
  if (!cacheCv || blit < 0) return { error: "no cache blit seen", cam: [cam.x, cam.y, cam.scale] };
  const off = rec[blit].b;
  const css = (b, o2) => [(b[0] + o2[0]) / dpr, (b[1] + o2[1]) / dpr, (b[2] + o2[0]) / dpr, (b[3] + o2[1]) / dpr];
  // the cache may be painted at a lower dpr than the screen (main.js STATIC_DPR) and scaled up when blitted
  const kc = (off[2] - off[0]) / cacheCv.width;
  const cssC = (b, o2) => [(b[0] * kc + o2[0]) / dpr, (b[1] * kc + o2[1]) / dpr, (b[2] * kc + o2[0]) / dpr, (b[3] * kc + o2[1]) / dpr];
  const onScreen = (b) => b[2] > 0 && b[3] > 0 && b[0] < cam.w && b[1] < cam.h;
  const texts = [], sprites = [], large = [], seenT = new Set();
  const take = (r, b, where) => {
    if (!onScreen(b) || !b.every(Number.isFinite)) return; // (a draw at an infinite size paints nothing; its box hung pairs())
    if (r.op === "i") {
      const a = (b[2] - b[0]) * (b[3] - b[1]);
      if (a < 1) return;
      const sp = { l: r.l || "?", b, where, w: b[2] - b[0], h: b[3] - b[1], cl: r.cl, soft: isSoft(r.src) };
      // bigger than a fifth of the screen: a blit (day–night shade, fades, the base field, a weather raster) unless the
      // terrain glyphs or the city tiles drew it (then a huge sprite: kept for the size check and the seam mask)
      if (a > 0.2 * cam.w * cam.h) { if (/^step:(40|60)/.test(r.l || "")) large.push(sp); return; }
      sprites.push(sp);
    } else {
      const k = `${r.t}|${Math.round(b[0])}|${Math.round(b[1])}`;
      if (seenT.has(k) || !r.t.trim()) return; // a halo and its fill
      seenT.add(k);
      texts.push({ l: r.l || "?", b, t: r.t, where });
    }
  };
  // the terrain glyphs are drawn into cached tiles (render/map.js drawGlyphTiles) and blitted: their stamps are placed
  // through the tile's blit; the tile blits themselves are not sprites
  const tileAt = new Map();
  for (const r of rec) if (r.c === cacheCv && r.op === "i" && r.l === "step:40" && r.src instanceof HTMLCanvasElement) tileAt.set(r.src, [r.b[0], r.b[1]]);
  for (const r of rec) if (r.c === cacheCv && !tileAt.has(r.src)) take(r, cssC(r.b, [off[0], off[1]]), "static");
  for (const r of rec) { const t = tileAt.get(r.c); if (t) take(r, cssC([r.b[0] + t[0], r.b[1] + t[1], r.b[2] + t[0], r.b[3] + t[1]], [off[0], off[1]]), "static"); }
  for (let i = blit + 1; i < rec.length; i++) { const r = rec[i]; if (r.c === main) take(r, css(r.b, [0, 0]), "frame"); }

  // overlaps
  // (the big faint state names, render/map.js step 90, are a watermark under everything: not checked; a name set letter
  // by letter along a curve: its neighbouring letters touch by design)
  const fore = texts.filter((t) => t.l !== "step:90");
  const tt = pairs(fore, fore, 0.3, true).filter(([a, b]) => a.t !== b.t && !(a.l === b.l && a.t.length <= 2 && b.t.length <= 2));
  const moving = sprites.filter((s) => s.where === "frame" && !s.l.startsWith("overlay:"));
  // (a motion item clipped to everything outside the labels this frame, main.js labelClip, never covers them)
  const st = pairs(moving.filter((s) => !s.cl && !s.soft), fore, 0.3, false).filter(([s]) => area(s.b) > 9);
  // markers: icons of static layers and of motion items (not the terrain glyphs, city tiles, street lights, nor the
  // far glow that stands in for the factory plumes while they are small, ext/land "land-far")
  const isMarker = (s) => !s.soft && !/^(step:|layer:streets$|land-far$)/.test(s.l) && s.w >= 6 && s.w <= 96;
  const markers = sprites.filter(isMarker);
  const mm = pairs(markers, markers, 0.45, true).filter(([a, b]) => a.l !== b.l || a.where === "static");
  const big = {};
  for (const s of [...sprites, ...large]) { if (s.soft) continue; const d = Math.max(s.w, s.h); if (!big[s.l] || d > big[s.l]) big[s.l] = Math.round(d); } // (glows are light, not sprites)

  // entities: centres in map units, with the terrain under them
  const T = await terrain(app);
  const entities = moving.map((s) => {
    const cx = (s.b[0] + s.b[2]) / 2, cy = (s.b[1] + s.b[3]) / 2;
    const [x, y] = cam.toWorld(cx, cy);
    return { l: s.l, x: +x.toFixed(2), y: +y.toFixed(2), sx: Math.round(cx), sy: Math.round(cy), px: Math.round(Math.max(s.w, s.h)), ...T(x, y) };
  });

  // pixels (device px)
  // (read through a copy made for readback: getImageData on the map canvas itself makes Chrome warn and slows it)
  rb ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  rb.canvas.width = main.width; rb.canvas.height = main.height;
  rb.drawImage(main, 0, 0);
  const img = rb.getImageData(0, 0, main.width, main.height);
  const W = main.width, H = main.height, mask = new Uint8Array(W * H);
  for (const s of [...texts, ...sprites, ...large]) {
    const x0 = Math.max(0, Math.floor(s.b[0] * dpr) - 3), y0 = Math.max(0, Math.floor(s.b[1] * dpr) - 3);
    const x1 = Math.min(W, Math.ceil(s.b[2] * dpr) + 3), y1 = Math.min(H, Math.ceil(s.b[3] * dpr) + 3);
    for (let y = y0; y < y1; y++) mask.fill(1, y * W + x0, y * W + x1);
  }
  const sm = seams(img, W, H, mask, Math.round((o.seamMin ?? 160) * dpr)).map((q) => ({ ...q, at: q.at / dpr, from: q.from / dpr, to: q.to / dpr, len: q.len / dpr }));
  const ho = holes(img, W, H, Math.round(24 * dpr));
  // beyond the world's rectangle the sea mist is one flat colour by design: only blocks on the map count
  const inWorld = (f) => { const [x, y] = cam.toWorld((f[0] + 12 * dpr) / dpr, (f[1] + 12 * dpr) / dpr); return x >= 0 && y >= 0 && x <= app.w.raw.width && y <= app.w.raw.height; };
  ho.flat = ho.flat.filter(inWorld);
  const out = {
    cam: [+cam.x.toFixed(2), +cam.y.toFixed(2), +cam.scale.toFixed(4)], Rpx: +(app.w.grid.R * cam.scale).toFixed(2), dpr, size: [cam.w, cam.h],
    view: cam.view(),
    counts: { texts: texts.length, sprites: sprites.length, markers: markers.length, entities: entities.length },
    overlaps: {
      labels: tt.map(([a, b]) => ({ a: a.t, b: b.t, la: a.l, lb: b.l, box: a.b.map(Math.round) })),
      spriteOnLabel: st.map(([s, t]) => ({ l: s.l, t: t.t, box: s.b.map(Math.round) })),
      markers: mm.map(([a, b]) => ({ la: a.l, lb: b.l, box: a.b.map(Math.round), w: Math.round(a.w) })),
    },
    biggest: big,
    entities,
    seams: sm,
    holes: { transparent: ho.transparent / dpr / dpr, flat: ho.flat.length, flatColours: [...new Set(ho.flat.map((f) => f[2]))].slice(0, 6), flatBoxes: ho.flat.slice(0, 40).map((f) => [f[0] / dpr, f[1] / dpr]) },
    staticMs: +warmMs.toFixed(2), staticColdMs: +coldMs.toFixed(2),
  };
  if (o.keepRecs) { out.texts = texts.map((t) => ({ l: t.l, t: t.t, b: t.b.map(Math.round) })); out.sprites = sprites.map((s) => ({ l: s.l, b: s.b.map(Math.round), where: s.where })); }
  if (o.img) out.png = main.toDataURL("image/png");
  return out;
}

/** The frame as a small grey picture (for comparing zoom steps): `n` css px wide. */
export function thumb(n = 360) {
  const main = document.getElementById("map"), c = document.createElement("canvas");
  c.width = n; c.height = Math.round((n * main.height) / main.width);
  const g = c.getContext("2d");
  g.drawImage(main, 0, 0, c.width, c.height);
  return c.toDataURL("image/png");
}

/** Places worth looking at, in map units: Vietnam's land bbox, and seeded samples of land, coast, province and national
 *  borders (incl. the neighbour countries), islands (Hoàng Sa, Trường Sa, the rest), cities and the role-play squares. */
export function plan(seed = 1) {
  const app = globalThis.__app, w = app.w, g = w.grid, water = w.raw.water, owner = w.raw.owner, n = water.length;
  let h = seed >>> 0;
  const rnd = () => ((h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9) >>> 0) / 4294967296);
  const pick = (a, k) => { const out = [], c = [...a]; for (let i = 0; i < k && c.length; i++) out.push(c.splice(Math.floor(rnd() * c.length), 1)[0]); return out; };
  const land = [], coast = [], border = [], frontier = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    if (owner[i] < 0) continue;
    const x = g.cx(i), y = g.cy(i);
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    land.push(i);
    let sea = false, prov = false, nation = false;
    for (let d = 0; d < 6; d++) {
      const j = g.neighbour(i, d);
      if (j < 0) continue;
      if (water[j] === 1 || water[j] === 2) sea = true;
      else if (owner[j] === -2) nation = true;
      else if (owner[j] >= 0 && owner[j] !== owner[i]) prov = true;
    }
    if (sea) coast.push(i);
    if (prov) border.push(i);
    if (nation) frontier.push(i);
  }
  const xy = (i) => [Math.round(g.cx(i)), Math.round(g.cy(i))];
  const remote = (w.raw.remote || []).map(xy);
  const cities = (app.data.cities || []).map((c) => [Math.round(c.x), Math.round(c.y), c.name]);
  const scenes = [...(app.streets?.scenes?.values() || [])].map((s) => ({ id: s.id, box: s.box.map((v) => +v.toFixed(1)) }));
  return {
    bbox: [x0, y0, x1, y1], world: [w.raw.width, w.raw.height], fit: app.cam.fitScale, R: g.R,
    landCells: land.length, isLand: null,
    land: pick(land, 400).map(xy), coast: pick(coast, 200).map(xy), border: pick(border, 200).map(xy), frontier: pick(frontier, 120).map(xy),
    remote, cities, scenes,
  };
}

/** Is there Vietnamese land or sea within the view box (x0, y0, x1, y1)? (for tiling: skip tiles of open sea far out) */
export function hasLand(x0, y0, x1, y1) {
  const w = globalThis.__app.w, g = w.grid, { r0, r1, c0, c1 } = g.range(x0, y0, x1, y1);
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { const i = r * g.cols + c; if (w.raw.owner[i] >= 0 || w.raw.water[i] === 2) return true; }
  return false;
}
