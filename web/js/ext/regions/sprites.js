// The regional figures (stilt houses, nhà rông, nhà rường, old-town shophouses, Khmer pagodas, Cham towers, a highland
// horse, a coffee picker, street-food stalls) are drawn by the 2.5D layer from their kit models (twofive/models.js
// sheet "r"); the old sprite sheet (sprites-r) is gone. One y-sorted queue draws both sticker sets: the main kinds
// (boats, cyclos, vendors, stalls) through street/atlas.js drawSprite, ours here.
import { drawSprite as drawMain } from "../street/atlas.js";
import { viaModel } from "../twofive/hook.js";
import { R_MODELS } from "../twofive/kinds.js";

/** Always true (the models come from the 2.5D layer). */
export const regionsReady = () => true;
export const hasKind = (id) => !!R_MODELS[id];

const drawOwn = (ctx, id, v, dx, dy, t, x, y, unit) => viaModel("r", ctx, id, v, dx, dy, x, y, unit, t);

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
