// The map's figures (people, vehicles with riders, boats, animals) are drawn by the 2.5D layer (ext/twofive) from the
// role-play's own 3D kit models, or from sprites baked from those models while they load and on weak devices. This
// module keeps the layers' sticker API (drawSprite, spriteQueue, headingOf, frameOf): a sticker call goes to the 2.5D
// layer's seam (twofive/hook.js viaModel); the old hand-made sheet (data/sprites.json + webp) is gone.
import { viaModel, CARRIER } from "../twofive/hook.js";
const TAU = Math.PI * 2;

/** Always true: the figures come from the 2.5D layer (kept for the layers' sprite-or-vector switch). */
export const atlasReady = () => true;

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

/** Draws kind id (variant v) heading along (dx, dy), its ground point at (x, y); unit = one sticker unit in the
 *  context's coordinates (1 m for people and animals, a motorbike's length for road vehicles, the boat's length for
 *  boats: twofive/models.js). t is the layers' animation time (the models animate in the 2.5D layer). False = not drawn. */
export function drawSprite(ctx, id, v, dx, dy, t, x, y, unit) {
  if (id.startsWith("kith:")) return viaModel("kith", ctx, id.slice(5), v, dx, dy, x, y, unit, t); // (a structure at its true size: unit = its height)
  if (id.startsWith("kit:")) return viaModel("kit", ctx, id.slice(4), v, dx, dy, x, y, unit, t); // (an entity-catalog model by its kit name, 1 m units)
  if (id.startsWith("char:")) return viaModel("char", ctx, id.slice(5), v, dx, dy, x, y, unit, t); // (a rigged chars.json figure by its char id, 1 m units)
  return viaModel("main", ctx, id, v, dx, dy, x, y, unit, t);
}

/** Draws catalog archetype a (data/catalog/<domain>.json) as its map sticker when it has one, else its kit model sized
 *  like the vehicle sheets (unit: a motorbike's length): every road vehicle of the catalog, no kind list here. */
export function drawArchetype(ctx, a, v, dx, dy, t, x, y, unit) {
  const st = a.visual?.stickers?.[0];
  if (st) return viaModel(st[0], ctx, st[1], st[2] || v, dx, dy, x, y, unit, t);
  const m = a.visual?.lod_far ?? a.visual?.model; // (a rigged figure's far LOD)
  if (!m && a.visual?.chars) return viaModel("char", ctx, a.visual.chars, v, dx, dy, x, y, unit, t);
  return viaModel("kitv", ctx, Array.isArray(m) ? m[v % m.length] : m, v, dx, dy, x, y, unit, t);
}

/** A y-sorted batch of sprite draws (preallocated; push during the frame, flush once); kind: a sticker id or a catalog archetype. */
export function spriteQueue(cap) {
  const id = new Array(cap), v = new Uint8Array(cap), al = new Float32Array(cap);
  const dx = new Float32Array(cap), dy = new Float32Array(cap), tt = new Float32Array(cap), x = new Float64Array(cap), y = new Float64Array(cap), u = new Float32Array(cap);
  const key = new Float64Array(cap), cw = new Float32Array(cap);
  let n = 0;
  return {
    get n() { return n; },
    clear() { n = 0; },
    push(kind, vv, ddx, ddy, t, xx, yy, unit, a = 1, c = 0) {
      if (n >= cap) return false;
      id[n] = kind; v[n] = vv; dx[n] = ddx; dy[n] = ddy; tt[n] = t; x[n] = xx; y[n] = yy; u[n] = unit; al[n] = a; cw[n] = c;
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
        CARRIER.px = cw[i];
        if (typeof id[i] === "string") drawSprite(ctx, id[i], v[i], dx[i], dy[i], tt[i], x[i], y[i], u[i]);
        else drawArchetype(ctx, id[i], v[i], dx[i], dy[i], tt[i], x[i], y[i], u[i]);
      }
      ctx.globalAlpha = 1;
      CARRIER.px = 0;
      n = 0;
    },
  };
}
