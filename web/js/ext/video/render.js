// Off-line video renderer for ext/video: every frame is drawn on purpose (not a screen capture) while a virtual
// clock drives the app's own animations, then encoded to H.264 with WebCodecs and muxed by mp4.js.
//
// Virtual clock: for the length of a render, performance.now() returns the clock and requestAnimationFrame callbacks
// are held (main.js's loop stays still), so every tween, camera flight, replay and ambient item steps exactly
// 1/30 s × the segment's time scale per frame, however slow a frame is to draw. Both come back (and the held
// callbacks run) when the render ends, is cancelled or fails.
//
// A frame: the map as app.cam frames app.visibleArea(), re-laid out at the video's size (contain, or cover for a
// fly-along), drawn like main.js draw() does (static map, selection, highlight, overlays, motion items, banners),
// then the segment's title, caption, source line and the CyberSkill badge; the last 1.5 s is the end card.
import { t } from "../../i18n.js";
import { drawStatic, drawOverlay, OCEAN_BG } from "../../render/map.js";
import { drawHighlight, drawOverlays } from "../../render/overlays.js";
import { drawBanners } from "../../render/banners.js";
import { makerBadge, siteLabel } from "../../app/share.js";
import { muxMp4, parseBoxes, findBox } from "./mp4.js";
import { planFrames, FPS } from "./plan.js";

export const FORMATS = {
  "9x16": { W: 1080, H: 1920, k: 2 }, // laid out at 540×960 css px: banners and labels read as on a phone
  "16x9": { W: 1920, H: 1080, k: 1.5 }, // 1280×720 css px
};
const BITRATE = 8e6;
const KEY_EVERY = 60; // frames
const MAX_STEP_MS = 40; // a frame's clock advance is cut into steps this long (app.motion caps a step at 50 ms)
const STATIC_EVERY = 15; // frames: the static map is re-rendered at least this often (a change no key sees)
const SERIF = 'AtlasVN Serif, "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
const SANS = 'Be Vietnam Pro, -apple-system, "Segoe UI", system-ui, sans-serif';
const MARK = "img/brand/cyberskill-logo-mark-gold.svg";

/** The first H.264 configuration this browser can encode at W×H, or null (no WebCodecs, no H.264). */
export async function pickConfig(W, H) {
  if (typeof VideoEncoder !== "function" || typeof VideoFrame !== "function") return null;
  const base = { width: W, height: H, bitrate: BITRATE, framerate: FPS, avc: { format: "avc" }, latencyMode: "quality", bitrateMode: "variable" };
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42e028"]) {
    for (const hw of ["no-preference", "prefer-software"]) {
      try {
        const s = await VideoEncoder.isConfigSupported({ ...base, codec, hardwareAcceleration: hw });
        if (s.supported) return s.config;
      } catch { /* try the next */ }
    }
  }
  return null;
}

const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const ids = new WeakMap();
let nextId = 1;
const idOf = (o) => (o && typeof o === "object" ? (ids.get(o) || (ids.set(o, nextId++), ids.get(o))) : String(o));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Word-wrap `text` into at most `max` lines of width `maxW` (the last one cut with "…"). */
function wrap(ctx, text, maxW, max) {
  const words = String(text || "").split(/\s+/).filter(Boolean), lines = [];
  let cur = "";
  for (const wd of words) {
    const next = cur ? cur + " " + wd : wd;
    if (ctx.measureText(next).width <= maxW || !cur) cur = next;
    else { lines.push(cur); cur = wd; }
  }
  if (cur) lines.push(cur);
  if (lines.length > max) {
    let last = lines.slice(max - 1).join(" ");
    while (last.length > 1 && ctx.measureText(last + "…").width > maxW) last = last.slice(0, -1);
    lines.length = max - 1;
    lines.push(last.trimEnd() + "…");
  }
  return lines;
}

/**
 * Render `plan` ({segments: [{title, kicker?, caption?, live?() → string, source?, scale = 1, start() (may be async),
 * fit?}], fit}) as a 15 s MP4. onProgress(done, total); signal.cancelled stops it (throws "cancelled").
 * Returns {blob, frames, ms, codec, bytes}.
 */
export async function renderVideo(app, plan, fmtId, { onProgress, signal } = {}) {
  const F = FORMATS[fmtId];
  const { W, H, k } = F, cssW = W / k, cssH = H / k;
  const config = await pickConfig(W, H);
  if (!config) throw new Error("no-encoder");
  const mark = new Image();
  mark.src = MARK;
  await mark.decode().catch(() => {});

  const frameCv = mk(W, H), fx = frameCv.getContext("2d");
  const staticCv = mk(W, H), sx = staticCv.getContext("2d");
  const segFrames = planFrames(plan.segments.map((s) => s.weight ?? 1));
  const total = segFrames.reduce((a, b) => a + b, 0) + Math.round(1.5 * FPS);
  const t0 = Date.now();

  // --- the virtual clock -------------------------------------------------------------------------------------------
  const realNow = performance.now.bind(performance), realRaf = window.requestAnimationFrame;
  const held = [];
  let vt = realNow(); // installed as performance.now / requestAnimationFrame inside the try below, so always put back
  const M = app.motion, cam = app.cam;
  const advance = (ms) => {
    while (ms > 0) {
      const d = Math.min(MAX_STEP_MS, ms);
      ms -= d;
      vt += d;
      M._step?.(vt);
      cam.step(d / 1000);
    }
  };

  // --- one map frame -----------------------------------------------------------------------------------------------
  let staticKey = "", staticAge = 0;
  const layerSig = () => app.staticLayers().map((l) => {
    let v = "";
    try { v = `${l.visible ? (l.visible() ? 1 : 0) : 1}:${l.sig ? l.sig() : ""}`; } catch { /* the layer logs it */ }
    return `${l.id}:${v}`;
  }).join("|");
  function drawMap(fit) {
    const a = app.visibleArea(), st = app.state, w = app.w;
    let [cx, cy] = cam.toWorld((a.x0 + a.x1) / 2, (a.y0 + a.y1) / 2);
    const vw = (a.x1 - a.x0) / cam.scale, vh = (a.y1 - a.y0) / cam.scale, WW = w.raw.width, WH = w.raw.height;
    // contain (or cover) the view, never zoomed out past the whole world. (Round 16: the floor was the world filling the
    // frame in BOTH directions, so a 9:16 frame of a national view or a wide storm track was cut to under half the
    // world's width, losing Hoàng Sa, Trường Sa and the track's ends; off-world sea above and below is the lesser evil.)
    const s = Math.max(fit === "cover" ? Math.max(cssW / vw, cssH / vh) : Math.min(cssW / vw, cssH / vh), Math.min(cssW / WW, cssH / WH));
    const inside = (c, f, L) => (f >= L ? L / 2 : Math.min(L - f / 2, Math.max(f / 2, c)));
    cx = inside(cx, cssW / s, WW);
    cy = inside(cy, cssH / s, WH);
    // app.cam itself is laid out at the video's size for this draw (some overlays read app.cam, not their argument)
    const keep = { w: cam.w, h: cam.h, x: cam.x, y: cam.y, scale: cam.scale };
    Object.assign(cam, { w: cssW, h: cssH, x: cx, y: cy, scale: s });
    try {
      const v = cam.view();
      const key = [cx, cy, s, idOf(app.shownLens?.()), idOf(w.colors), idOf(w.stateLines), idOf(w.stateLabels), idOf(w.bandColor),
        st.lens?.id, st.band, st.showResources, st.selectedCity?.id, st.selectedState, idOf(st.resourceFilter), app.timeline?.year, layerSig()].join(",");
      if (key !== staticKey || ++staticAge >= STATIC_EVERY) {
        staticKey = key;
        staticAge = 0;
        sx.setTransform(1, 0, 0, 1, 0, 0);
        sx.fillStyle = OCEAN_BG;
        sx.fillRect(0, 0, W, H);
        drawStatic(sx, { x0: v.x0, y0: v.y0, x1: v.x1, y1: v.y1, s, dpr: k, cssW, cssH }, w, {
          lens: st.lens, showResources: st.showResources, resourceFilter: st.resourceFilter, selectedCity: st.selectedCity,
          hits: {}, layers: app.staticLayers(), app,
        });
      }
      fx.setTransform(1, 0, 0, 1, 0, 0);
      fx.drawImage(staticCv, 0, 0);
      const shot = { ...st, hoverCell: -1, bannerBounds: null };
      const overlays = app.overlays?.() || [];
      fx.setTransform(k * s, 0, 0, k * s, k * (cssW / 2 - cx * s), k * (cssH / 2 - cy * s));
      drawOverlay(fx, cam, w, shot, M.enabled ? vt : 0);
      if (st.highlight) drawHighlight(fx, cam, w, shot, { resourceHits: [], items: app.data.resources?.items, cityById: app.cityById });
      drawOverlays(fx, cam, overlays, app, { dpr: k, zMax: 100 });
      M._draw?.(fx, cam, app, { dpr: k, zMax: 100 });
      fx.setTransform(k, 0, 0, k, 0, 0);
      // the timeline's population per banner (main.js drawYearBanners), swapped in for this draw only
      const swapped = [];
      if (typeof app.bannerPopulation === "function") {
        for (const c of app.data.cities) {
          const p = app.bannerPopulation(c);
          if (Number.isFinite(p) && p !== c.population) { swapped.push([c, c.population]); c.population = p; }
        }
      }
      try { drawBanners(fx, cam, w, shot, app.data.nation?.yields ?? [], app.data.nation); } finally { for (const [c, p] of swapped) c.population = p; }
      drawOverlays(fx, cam, overlays, app, { dpr: k, zMin: 100 });
      M._draw?.(fx, cam, app, { dpr: k, zMin: 100 });
    } finally {
      Object.assign(cam, keep);
    }
  }

  // --- captions ----------------------------------------------------------------------------------------------------
  const vert = H > W, u = Math.min(W, H) / 1080;
  // safe areas: the TikTok / Reels / Shorts buttons sit along the right and bottom of a vertical video
  const pad = vert ? 64 * u : 72 * u, top = vert ? 150 * u : 56 * u, textW = W - 2 * pad - (vert ? 60 * u : W * 0.35);
  function captions(seg, p) {
    const c = fx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    const alpha = Math.min(1, p / 0.06);
    // a dark wash behind the text at the top and the bottom edge
    const g = c.createLinearGradient(0, 0, 0, top + 420 * u);
    g.addColorStop(0, "rgba(9,18,30,.86)");
    g.addColorStop(0.65, "rgba(9,18,30,.45)");
    g.addColorStop(1, "rgba(9,18,30,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, W, top + 420 * u);
    const gb = c.createLinearGradient(0, H - 200 * u, 0, H);
    gb.addColorStop(0, "rgba(9,18,30,0)");
    gb.addColorStop(1, "rgba(9,18,30,.75)");
    c.fillStyle = gb;
    c.fillRect(0, H - 200 * u, W, 200 * u);
    c.globalAlpha = alpha;
    c.textBaseline = "alphabetic";
    c.textAlign = "left";
    let y = top;
    if (seg.kicker) {
      c.font = `600 ${26 * u}px ${SANS}`;
      if ("letterSpacing" in c) c.letterSpacing = `${3 * u}px`;
      c.fillStyle = "#c9a45c";
      c.fillText(wrap(c, seg.kicker.toLocaleUpperCase(), textW, 1)[0], pad, y + 26 * u);
      if ("letterSpacing" in c) c.letterSpacing = "0px";
      y += 44 * u;
    }
    c.shadowColor = "rgba(0,0,0,.6)";
    c.shadowBlur = 8 * u;
    const ts = (vert ? 64 : 56) * u;
    c.font = `bold ${ts}px ${SERIF}`;
    c.fillStyle = "#ecd08e";
    for (const line of wrap(c, seg.title, textW, 2)) { y += ts * 1.12; c.fillText(line, pad, y); }
    const cap = (seg.live && seg.live()) || seg.caption;
    if (cap) {
      const cs = (vert ? 36 : 32) * u;
      c.font = `${cs}px ${SANS}`;
      c.fillStyle = "#f3e6c4";
      y += cs * 0.5;
      for (const line of wrap(c, cap, textW, vert ? 4 : 3)) { y += cs * 1.3; c.fillText(line, pad, y); }
    }
    c.shadowBlur = 0;
    c.globalAlpha = 1;
    // the source line (bottom left) and the maker badge (bottom right)
    const by = H - (vert ? 250 : 36) * u;
    if (seg.source) {
      c.font = `${22 * u}px ${SANS}`;
      c.fillStyle = "rgba(236,226,200,.92)";
      const sw = vert ? W - 2 * pad : W - 2 * pad - 420 * u;
      const lines = wrap(c, t("Source: {s}", { s: seg.source }), sw, 2);
      lines.forEach((l, i) => c.fillText(l, pad, by - (vert ? 56 * u : 0) - (lines.length - 1 - i) * 28 * u));
    }
    const bk = 1.6 * u * (vert ? 1.25 : 1);
    c.setTransform(bk, 0, 0, bk, 0, 0);
    makerBadge(c, (W - pad) / bk, by / bk + 6);
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  function endCard(p, last) {
    const c = fx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (last) c.drawImage(last, 0, 0);
    c.fillStyle = `rgba(9,18,30,${Math.min(1, p / 0.25) * 0.92})`;
    c.fillRect(0, 0, W, H);
    const a = Math.min(1, Math.max(0, (p - 0.12) / 0.25));
    c.globalAlpha = a;
    const ms = 220 * u, cy = H / 2 - 60 * u;
    if (mark.complete && mark.naturalWidth) c.drawImage(mark, W / 2 - ms / 2, cy - ms, ms, ms);
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    c.fillStyle = "#ecd08e";
    c.font = `bold ${72 * u}px ${SERIF}`;
    if ("letterSpacing" in c) c.letterSpacing = `${2 * u}px`;
    c.fillText(siteLabel(), W / 2, cy + 110 * u);
    if ("letterSpacing" in c) c.letterSpacing = "0px";
    c.fillStyle = "#f3e6c4";
    c.font = `${38 * u}px ${SANS}`;
    c.fillText(t("by CyberSkill"), W / 2, cy + 175 * u);
    c.fillStyle = "#b9ab88";
    c.font = `italic ${30 * u}px ${SERIF}`;
    c.fillText(t("A strategy-map atlas of the real economy"), W / 2, cy + 230 * u);
    c.globalAlpha = 1;
    c.textAlign = "left";
  }

  // --- encode ------------------------------------------------------------------------------------------------------
  const samples = [];
  let description = null, colorSpace = null, encErr = null;
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      const dc = meta?.decoderConfig;
      if (dc?.description && !description) {
        const d = dc.description;
        description = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
        colorSpace = dc.colorSpace || null;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === "key" });
    },
    error(e) { encErr = e; },
  });
  encoder.configure(config);
  const frameUs = 1e6 / FPS;
  let n = 0;
  const emit = async () => {
    if (encErr) throw encErr;
    const vf = new VideoFrame(frameCv, { timestamp: Math.round(n * frameUs), duration: Math.round(frameUs) });
    encoder.encode(vf, { keyFrame: n % KEY_EVERY === 0 });
    vf.close();
    n++;
    onProgress?.(n, total);
    while (encoder.encodeQueueSize > 4) await sleep(2); // memory stays bounded: a few frames in flight
    await sleep(0); // the progress bar and Cancel stay live
    if (signal?.cancelled) throw new Error("cancelled");
  };

  const last = mk(W, H);
  try {
    performance.now = () => vt;
    window.requestAnimationFrame = (cb) => { held.push(cb); return held.length; };
    for (let i = 0; i < plan.segments.length; i++) {
      const seg = plan.segments[i], nf = segFrames[i];
      await seg.start?.();
      await sleep(30); // let a replay or a mode the step started settle (their own awaits) before the clock runs
      if (signal?.cancelled) throw new Error("cancelled");
      staticKey = "";
      for (let f = 0; f < nf; f++) {
        drawMap(seg.fit || plan.fit);
        if (i === plan.segments.length - 1 && f === nf - 1) last.getContext("2d").drawImage(frameCv, 0, 0); // the end card's backdrop
        captions(seg, f / nf);
        await emit();
        advance((1000 / FPS) * (seg.scale ?? 1));
      }
    }
    const nEnd = total - n;
    for (let f = 0; f < nEnd; f++) {
      endCard(f / nEnd, last);
      await emit();
    }
    await encoder.flush();
    if (encErr) throw encErr;
    if (samples.length !== n || !description) throw new Error(`encoder returned ${samples.length} chunks for ${n} frames`);
    const bytes = muxMp4({
      width: W, height: H, timescale: FPS * 1000, avcC: description, colorSpace,
      samples: samples.map((s) => ({ data: s.data, key: s.key, duration: 1000 })),
    });
    const top = parseBoxes(bytes);
    if (top.map((b) => b.type).join() !== "ftyp,moov,mdat" || findBox(top, "stsz")?.count !== n) throw new Error("MP4 read-back failed");
    return { blob: new Blob([bytes], { type: "video/mp4" }), frames: n, ms: Date.now() - t0, codec: config.codec, bytes: bytes.length };
  } finally {
    try { if (encoder.state !== "closed") encoder.close(); } catch { /* closed already */ }
    delete performance.now; // the prototype's own now() again
    window.requestAnimationFrame = realRaf;
    for (const cb of held.splice(0)) realRaf(cb);
    app.requestDraw();
  }
}
