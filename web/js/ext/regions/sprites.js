// The regional sprite sheet (phase R): stilt houses, nhà rông, nhà rường, old-town shophouses, Khmer pagodas, Cham
// towers, a highland horse, a coffee picker and a street-food stall, rendered in Blender 5.3.0 from original low-poly
// models (tools/blender/atlas/build_regions.py, packed by pack_regions.py into data/sprites-r.json + @2x/@3x.webp,
// the same index format as the main atlas, ext/street/atlas.js). Loaded on first ask in an idle moment; until it is
// ready (or if it fails) ext/regions draws its vector glyphs. One y-sorted queue draws both sheets: the main atlas's
// kinds (boats, cyclos, vendors, stalls) through street/atlas.js drawSprite, ours here.
import { drawSprite as drawMain, headingOf, frameOf } from "../street/atlas.js";
import { viaModel } from "../twofive/hook.js";

const S = { state: 0, idx: null, img: null };

export function regionsReady(app) {
  if (S.state === 2) return true;
  if (S.state !== 0) return false;
  S.state = 1;
  const fail = () => { S.state = -1; if (typeof addEventListener === "function") addEventListener("online", () => { S.state = 0; }, { once: true }); };
  const go = () => {
    const s = (globalThis.devicePixelRatio || 1) > 1.8 ? 3 : 2;
    app.loadData("sprites-r").then((idx) => {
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
      img.src = `data/sprites-r@${s}x.webp`;
    }, fail);
  };
  (globalThis.requestIdleCallback || ((f) => setTimeout(f, 300)))(go, { timeout: 3000 });
  return false;
}
export const hasKind = (id) => !!(S.state === 2 && S.idx.kinds[id]);

function drawOwn(ctx, id, v, dx, dy, t, x, y, unit) {
  if (viaModel("r", ctx, id, v, dx, dy, x, y, unit, t)) return true; // (the 2.5D layer draws it as its 3D model)
  const K = S.state === 2 ? S.idx.kinds[id] : null;
  if (!K) return false;
  const c = K.cs, o = ((((v % K.v) + K.v) % K.v * K.n + headingOf(K.n, dx, dy)) * K.f + frameOf(K.f, K.fps, t)) * 6, sc = unit / K.pp;
  ctx.drawImage(S.img, c[o], c[o + 1], c[o + 2], c[o + 3], x - c[o + 4] * sc, y - c[o + 5] * sc, c[o + 2] * sc, c[o + 3] * sc);
  return true;
}

/** A y-sorted batch over both sheets (own = true: the regional sheet). Preallocated; push during a frame, flush once. */
export function queue(cap) {
  const id = new Array(cap), own = new Uint8Array(cap), v = new Uint8Array(cap), al = new Float32Array(cap);
  const dx = new Float32Array(cap), dy = new Float32Array(cap), tt = new Float32Array(cap), x = new Float32Array(cap), y = new Float32Array(cap), u = new Float32Array(cap);
  const key = new Float64Array(cap);
  let n = 0;
  return {
    get n() { return n; },
    push(isOwn, kind, vv, ddx, ddy, t, xx, yy, unit, a = 1) {
      if (n >= cap || a < 0.04) return false;
      id[n] = kind; own[n] = isOwn ? 1 : 0; v[n] = vv; dx[n] = ddx; dy[n] = ddy; tt[n] = t; x[n] = xx; y[n] = yy; u[n] = unit; al[n] = a;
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
        (own[i] ? drawOwn : drawMain)(ctx, id[i], v[i], dx[i], dy[i], tt[i], x[i], y[i], u[i]);
      }
      ctx.globalAlpha = 1;
      n = 0;
    },
  };
}
