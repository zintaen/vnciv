// Vehicles v2 (phase V): the second sprite atlas, data/sprites-v.json + sprites-v@2x.webp / @3x.webp (built by
// tools/blender/atlas/build_v.py and pack_v.py; same index format as sprites.json, see atlas.js). Regional and cultural
// vehicles (công nông, ba gác, xe bò), loaded motorbikes (chicken cages, styrofoam boxes, Tết kumquat / peach), xe ôm and
// ride-hail riders in plain jackets, couriers, raincoat riders, BRT and school buses, ghe bầu, river ferry, fast island
// ferry, cable-car cabins, a pack horse, and night-light overlays (lamps only: lights_bike, lights_car, lights_big).
//
// NOT wired into any layer yet: phase S (2D sim) and G5d decide where these appear (docs/DATA_CONTRACTS.md "Vehicles v2").
// Usage from a layer's draw:  if (atlasVReady(app)) { drawSpriteV(ctx, "xebo", 0, dx, dy, t, x, y, unit);
//                                                    drawLightsV(ctx, "bike", dx, dy, x, y, unit, lightFrame(t, 0, false), a); }
import { viaModel } from "../twofive/hook.js";
import { headingOf, frameOf } from "./atlas.js";

const A = { state: 0, idx: null, img: null }; // state 0 idle, 1 loading, 2 ready, -1 failed (retried when back online)

/** True when the v2 atlas is ready; the first call starts loading it in an idle moment (like atlas.js atlasReady). */
export function atlasVReady(app) {
  if (A.state === 2) return true;
  if (A.state !== 0) return false;
  A.state = 1;
  const fail = () => { A.state = -1; if (typeof addEventListener === "function") addEventListener("online", () => { A.state = 0; }, { once: true }); };
  const go = () => {
    const s = (globalThis.devicePixelRatio || 1) > 1.8 ? 3 : 2;
    app.loadData("sprites-v").then((idx) => {
      if (!idx?.kinds || typeof Image !== "function") return fail();
      const img = new Image();
      img.decoding = "async";
      img.onload = () => { // copied once into a canvas (see atlas.js: drawing from the <img> re-converts it every frame)
        const c = document.createElement("canvas");
        c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext("2d");
        if (g) g.drawImage(img, 0, 0);
        useIndex(idx, g ? c : img, s);
        app.requestDraw?.();
      };
      img.onerror = fail;
      img.src = `data/sprites-v@${s}x.webp`;
    }, fail);
  };
  (globalThis.requestIdleCallback || ((f) => setTimeout(f, 300)))(go, { timeout: 2500 });
  return false;
}
/** Install an index and its image directly (tests, or a host that loaded them itself). */
export function useIndex(idx, img, s = 2) {
  for (const K of Object.values(idx.kinds)) { K.cs = K.c[s]; K.pp = K.ppu[s]; }
  Object.assign(A, { idx, img, state: 2 });
}
export const kindsV = () => A.idx?.kinds || null;

/** Cell offset (into K.cs, 6 ints per cell) of kind K, variant v, heading along (dx, dy), frame at time t. */
export function cellV(K, v, dx, dy, t) {
  return ((((v % K.v) + K.v) % K.v * K.n + headingOf(K.n, dx, dy)) * K.f + frameOf(K.f, K.fps, t)) * 6;
}

/** Draws kind id (variant v) heading along (dx, dy) at time t, ground point (x, y), unit = one model unit in context
 *  coordinates (road vehicles: the street unit, a motorbike's 1.9 m; boats: their length; people, animals, cabins: 1 m;
 *  a cabin's anchor is its grip on the cable). Returns false when unknown or not ready. */
export function drawSpriteV(ctx, id, v, dx, dy, t, x, y, unit) {
  if (viaModel("v", ctx, id, v, dx, dy, x, y, unit, t)) return true; // (the 2.5D layer draws it as its 3D model)
  const K = A.state === 2 ? A.idx.kinds[id] : null;
  if (!K) return false;
  const c = K.cs, o = cellV(K, v, dx, dy, t), sc = unit / K.pp;
  ctx.drawImage(A.img, c[o], c[o + 1], c[o + 2], c[o + 3], x - c[o + 4] * sc, y - c[o + 5] * sc, c[o + 2] * sc, c[o + 3] * sc);
  return true;
}

/** Overlay frame: 0 lamps, 1 left indicator, 2 right indicator (each blinking at 1.5 Hz: off phases show frame 0),
 *  3 brake lamps. signal -1 left, 1 right, 0 none; braking wins over a blink's off phase. */
export function lightFrame(t, signal, braking) {
  if (signal && Math.floor(t * 3) % 2 === 0) return signal < 0 ? 1 : 2;
  return braking ? 3 : 0;
}

/** Light overlay class for a vehicle: street/mix.js VEH cls ("bike" | "car" | "big") or a v2 kind id. */
const V2_CLASS = { congnong: "car", bagac: "bike", brt: "big", schoolbus: "big" };
export const lightClass = (clsOrId) => V2_CLASS[clsOrId] || (clsOrId === "car" || clsOrId === "big" ? clsOrId : "bike");
// the overlays are modelled for a 1.9 m motorbike, a 2.4-unit sedan and a 3.4-unit bus (build_v.py lights())
const LIGHT_LEN = { bike: 1, car: 2.4, big: 3.4 };

/** Draws the night lamps of a vehicle of class cls ("bike" | "car" | "big") and length len (street units; default the
 *  overlay's own) over its sprite, additively, with opacity a (e.g. the day–night darkness). */
export function drawLightsV(ctx, cls, dx, dy, x, y, unit, frame = 0, a = 1, len = 0) {
  const K = A.state === 2 ? A.idx.kinds[`lights_${cls}`] : null;
  if (!K || a <= 0) return false;
  const u = len ? (unit * len) / LIGHT_LEN[cls] : unit;
  const op = ctx.globalCompositeOperation, ga = ctx.globalAlpha;
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = ga * Math.min(1, a);
  const c = K.cs, o = ((headingOf(K.n, dx, dy)) * K.f + Math.max(0, Math.min(K.f - 1, frame))) * 6, sc = u / K.pp;
  ctx.drawImage(A.img, c[o], c[o + 1], c[o + 2], c[o + 3], x - c[o + 4] * sc, y - c[o + 5] * sc, c[o + 2] * sc, c[o + 3] * sc);
  ctx.globalCompositeOperation = op; ctx.globalAlpha = ga;
  return true;
}

/**
 * Pick a v2 sprite for one vehicle from vehmix.json (pipeline/build/ext_transit.py): region one of its region ids, setting
 * "urban" | "rural", r a stable 0..1 draw, opts {month (1–12), rain (mm/h)}. Returns {id, v} or null (= keep the base
 * street mix). The shares are illustrative unless the doc says otherwise (doc.rules).
 */
export function pickV(doc, region, setting, r, { month = 0, rain = 0 } = {}) {
  const row = doc?.regions?.[region]?.[setting];
  if (!row) return null;
  const wet = rain >= (doc.rain_mm ?? 0.5) ? doc.raincoat_share ?? 0 : 0;
  if (r < wet) return { id: "rain_bike", v: Math.floor(r * 997) % 3 };
  let c = wet; // the raincoat share comes off the front of the draw, the kinds follow it
  for (const [id, share] of Object.entries(row)) {
    if (id === "moto_tet" && !(doc.tet_months || []).includes(month)) continue;
    c += share;
    if (r < c) return { id, v: Math.floor(r * 7919) % 4 };
  }
  return null;
}
