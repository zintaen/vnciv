// The sprite atlas: people, vehicles with riders, boats and animals rendered in Blender (tools/blender/atlas/: original
// low-poly models, a three-quarter orthographic camera, 8 or 16 headings, 1–4 animation frames) and packed into one
// WebP per device pixel ratio (data/sprites@2x.webp, @3x.webp) with an index (data/sprites.json). Loaded on first ask,
// in an idle moment after the first frame; until it is ready (or if it fails) the layers keep drawing their vector
// shapes. Drawing is one drawImage per sprite from the single atlas image, in world or screen space (whatever the
// context's transform is), y-sorted through a preallocated queue so nearer figures overlap farther ones.
import { viaModel } from "../twofive/hook.js";
const TAU = Math.PI * 2;
const A = { state: 0, idx: null, img: null, s: 2 }; // state 0 idle, 1 loading, 2 ready, -1 failed (no retry until online)

/** True when the atlas is ready; the first call starts loading it (after the first frame, when the browser is idle). */
export function atlasReady(app) {
  if (A.state === 2) return true;
  if (A.state !== 0) return false;
  A.state = 1;
  const fail = () => { A.state = -1; if (typeof addEventListener === "function") addEventListener("online", () => { A.state = 0; }, { once: true }); };
  const go = () => {
    const s = (globalThis.devicePixelRatio || 1) > 1.8 ? 3 : 2;
    app.loadData("sprites").then((idx) => {
      if (!idx?.kinds || typeof Image !== "function") return fail();
      const img = new Image();
      img.decoding = "async";
      const ready = (src) => {
        for (const K of Object.values(idx.kinds)) { K.cs = K.c[s]; K.pp = K.ppu[s]; }
        Object.assign(A, { idx, img: src, s, state: 2 });
        app.requestDraw?.();
      };
      // copied once into a canvas: drawing from the <img> (or an ImageBitmap) made the map canvas convert the whole atlas
      // again each frame (5–12 ms on a 4×-throttled phone); canvas to canvas it is a plain blit
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext("2d");
        if (!g) return ready(img);
        g.drawImage(img, 0, 0);
        ready(c);
      };
      img.onerror = fail;
      img.src = `data/sprites@${s}x.webp`;
    }, fail);
  };
  (globalThis.requestIdleCallback || ((f) => setTimeout(f, 300)))(go, { timeout: 2500 });
  return false;
}
export const atlasKinds = () => A.idx?.kinds || null;

/** Heading index of n for a motion (dx, dy) in map space (y down); 0 = moving right, clockwise. */
export function headingOf(n, dx, dy) {
  if (n <= 1 || (!dx && !dy)) return n > 1 ? Math.round(n / 4) % n : 0; // still: facing the viewer
  const h = Math.round((Math.atan2(dy, dx) * n) / TAU);
  return ((h % n) + n) % n;
}
/** Frame index of f at time t (s) and fps; t NaN = standing (frame 1, the passing pose of a walk). */
export function frameOf(f, fps, t) {
  if (f <= 1) return 0;
  if (t !== t) return 1 % f;
  return ((Math.floor(t * fps) % f) + f) % f;
}

/** Draws kind id (variant v) heading along (dx, dy) at time t, its ground point at (x, y); unit = the size of one model
 *  unit in the context's coordinates (see build_sprites.py: 1 m for people and animals, a motorbike's length for road
 *  vehicles, the boat's length for boats). Returns false when the kind is unknown or the atlas not ready. */
export function drawSprite(ctx, id, v, dx, dy, t, x, y, unit) {
  if (viaModel("main", ctx, id, v, dx, dy, x, y, unit, t)) return true; // (the 2.5D layer draws it as its 3D model)
  const K = A.state === 2 ? A.idx.kinds[id] : null;
  if (!K) return false;
  const c = K.cs, o = ((((v % K.v) + K.v) % K.v * K.n + headingOf(K.n, dx, dy)) * K.f + frameOf(K.f, K.fps, t)) * 6, sc = unit / K.pp;
  ctx.drawImage(A.img, c[o], c[o + 1], c[o + 2], c[o + 3], x - c[o + 4] * sc, y - c[o + 5] * sc, c[o + 2] * sc, c[o + 3] * sc);
  return true;
}

/** A y-sorted batch of sprite draws (preallocated; push during the frame, flush once). */
export function spriteQueue(cap) {
  const id = new Array(cap), v = new Uint8Array(cap), al = new Float32Array(cap);
  const dx = new Float32Array(cap), dy = new Float32Array(cap), tt = new Float32Array(cap), x = new Float32Array(cap), y = new Float32Array(cap), u = new Float32Array(cap);
  const key = new Float64Array(cap);
  let n = 0;
  return {
    get n() { return n; },
    clear() { n = 0; },
    push(kind, vv, ddx, ddy, t, xx, yy, unit, a = 1) {
      if (n >= cap) return false;
      id[n] = kind; v[n] = vv; dx[n] = ddx; dy[n] = ddy; tt[n] = t; x[n] = xx; y[n] = yy; u[n] = unit; al[n] = a;
      key[n] = Math.floor(yy * 64 + 4e6) * 65536 + n;
      n++;
      return true;
    },
    flush(ctx) {
      if (!n) return;
      const ks = key.subarray(0, n).sort();
      let ga = -1;
      for (let j = 0; j < n; j++) {
        const i = ks[j] % 65536;
        if (al[i] !== ga) { ga = al[i]; ctx.globalAlpha = ga; }
        drawSprite(ctx, id[i], v[i], dx[i], dy[i], tt[i], x[i], y[i], u[i]);
      }
      ctx.globalAlpha = 1;
      n = 0;
    },
  };
}
