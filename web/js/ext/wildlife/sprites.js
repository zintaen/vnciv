// The wildlife sprite sheet (phase W): cranes walking and flying, a shorebird flock, waders, a hornbill, sea turtles,
// a crocodile, a dugong, a shoal of cá linh, an otter, an elephant, a gaur and primates in the canopy (douc, langurs,
// gibbon, macaque), rendered in Blender 5.3.0 from original low-poly models (tools/blender/atlas/build_wildlife.py,
// packed by pack_wildlife.py into data/sprites-w.json + @2x/@3x.webp, the index format of ext/street/atlas.js plus
// `span`, the framing half-size in metres). Loaded on first ask in an idle moment; until it is ready (or if it fails)
// ext/wildlife draws vector glyphs.
import { headingOf, frameOf } from "../street/atlas.js";
import { viaModel } from "../twofive/hook.js";

const S = { state: 0, idx: null, img: null };

export function wildReady(app) {
  if (S.state === 2) return true;
  if (S.state !== 0) return false;
  S.state = 1;
  const fail = () => { S.state = -1; if (typeof addEventListener === "function") addEventListener("online", () => { S.state = 0; }, { once: true }); };
  const go = () => {
    const s = (globalThis.devicePixelRatio || 1) > 1.8 ? 3 : 2;
    app.loadData("sprites-w").then((idx) => {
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
      img.src = `data/sprites-w@${s}x.webp`;
    }, fail);
  };
  (globalThis.requestIdleCallback || ((f) => setTimeout(f, 300)))(go, { timeout: 3000 });
  return false;
}

/** Draws kind (variant v) heading along (dx, dy) at time t (NaN = a still pose), its anchor at (x, y), the whole
 *  framing about `size` context units tall/wide. Returns false when the sheet or kind is missing. */
export function drawWild(ctx, id, v, dx, dy, t, x, y, size, frame = -1) {
  if (viaModel("w", ctx, id, v, dx, dy, x, y, size / 2.3)) return true; // (the 2.5D layer draws its 3D model: size / 2.3 = the animal)
  const K = S.state === 2 ? S.idx.kinds[id] : null;
  if (!K) return false;
  const unit = size / (2 * (K.span || 1)), f = frame >= 0 ? frame % K.f : frameOf(K.f, K.fps, t);
  const c = K.cs, o = ((((v % K.v) + K.v) % K.v * K.n + headingOf(K.n, dx, dy)) * K.f + f) * 6, sc = unit / K.pp;
  ctx.drawImage(S.img, c[o], c[o + 1], c[o + 2], c[o + 3], x - c[o + 4] * sc, y - c[o + 5] * sc, c[o + 2] * sc, c[o + 3] * sc);
  return true;
}
export const wildKind = (id) => (S.state === 2 ? S.idx.kinds[id] || null : null);
