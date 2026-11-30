// The N1–N4 sprite sheet (data/sprites-n.json + @2x/@3x.webp, tools/blender/atlas/build_n.py): crops and blossoms,
// worship and landscape icons (day / lit-night variants), craft stations, fire, smoke, coral, seagrass. Shared by
// ext/flora, ext/sacred, ext/livelihood and ext/nature; the index format of ext/street/atlas.js plus `span` (the
// framing half-size), loaded on first ask in an idle moment. Until it is ready (or if it fails) callers draw vector
// shapes. Same loader as ext/wildlife/sprites.js (sprites-w).
import { headingOf, frameOf } from "../street/atlas.js";
import { viaModel } from "../twofive/hook.js";

const S = { state: 0, idx: null, img: null }; // state 0 idle, 1 loading, 2 ready, -1 failed (retried once online)

/** True once the sheet is in; the first call starts loading it. */
export function sheetReady(app) {
  if (S.state === 2) return true;
  if (S.state !== 0) return false;
  S.state = 1;
  const fail = () => { S.state = -1; if (typeof addEventListener === "function") addEventListener("online", () => { S.state = 0; }, { once: true }); };
  const go = () => {
    const s = (globalThis.devicePixelRatio || 1) > 1.8 ? 3 : 2;
    app.loadData("sprites-n").then((idx) => {
      if (!idx?.kinds || typeof Image !== "function") return fail();
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        for (const K of Object.values(idx.kinds)) { K.cs = K.c[s]; K.pp = K.ppu[s]; }
        let src = img; // copied into a canvas once: canvas-to-canvas blits stay cheap (see street/atlas.js)
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext("2d");
        if (g) { g.drawImage(img, 0, 0); src = c; }
        Object.assign(S, { idx, img: src, state: 2 });
        app.requestDraw?.();
      };
      img.onerror = fail;
      img.src = `data/sprites-n@${s}x.webp`;
    }, fail);
  };
  (globalThis.requestIdleCallback || ((f) => setTimeout(f, 300)))(go, { timeout: 3000 });
  return false;
}

/** Draws kind `id` (variant v) at time t (NaN = still), its anchor at (x, y), the whole framing about `size` context
 *  units across. Returns false when the sheet or kind is missing (draw a vector shape then). */
export function drawN(ctx, id, v, x, y, size, t = NaN, dx = 0, dy = 0) {
  if (viaModel("n", ctx, id, v, dx, dy, x, y, size, t)) return true; // (the 2.5D layer draws it as its 3D model: size = its height on the map)
  const K = S.state === 2 ? S.idx.kinds[id] : null;
  if (!K) return false;
  const unit = size / (2 * (K.span || 1)), f = frameOf(K.f, K.fps, t);
  const c = K.cs, o = ((((v % K.v) + K.v) % K.v * K.n + headingOf(K.n, dx, dy)) * K.f + f) * 6, sc = unit / K.pp;
  ctx.drawImage(S.img, c[o], c[o + 1], c[o + 2], c[o + 3], x - c[o + 4] * sc, y - c[o + 5] * sc, c[o + 2] * sc, c[o + 3] * sc);
  return true;
}
/** The kind's index entry once the sheet is ready (variants `vn`, frames `f`), else null. */
export const kindN = (id) => (S.state === 2 ? S.idx.kinds[id] || null : null);
