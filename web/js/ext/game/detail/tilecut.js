// The hill left out over the roads of the street tiles (core/space.js cutOf, as a scene's square has it: world/materials.js cutAway): one picture holds the
// rasters of the tiles round the player, SIDE x SIDE places, a tile's by its own number, so that the country's ground, which lies under many of them, asks one.
import { DataTexture, FloatType, LinearFilter, RedFormat, Vector2, Vector4 } from "../../../vendor/three/three.module.js";
import { DET } from "./mask.js";
import { wear } from "../look/shade.js";

const SIDE = 6, FREE = 1e9;
/** uTileCut: the rasters; uTileCutQ: [half a tile, points a side, the tiles' numbers' origin x, y (the country's frame, x east, y north)]; uTileCutAt: the middle of the tile in each place. */
export const TILECUT = { uTileCut: { value: null }, uTileCutQ: { value: new Vector4(400, 401, 0, 0) }, uTileCutAt: { value: Array.from({ length: SIDE * SIDE }, () => new Vector2(FREE, FREE)) } };
const mod = (a) => ((a % SIDE) + SIDE) % SIDE, held = new Map(); let laid = 0; // place → {e, at}

const LAND = 1e5, STEEP = 3; // (what a point of the shore's land is marked with; how steep the raster runs through the ground there)
/** A point of a raster where the ground stays though its neighbour is cut (the open sea at a stream's mouth): marked as land, so that not the whole cell beside it is left out. */
export const STAYS = LAND + 1e4;
const RIM = 0.1; // m over the hill a raster lies at the first point past a cut
/** The points of a raster just past a cut (not a water's: that ends on its bank), where it comes up through the hill: between a cut point and the next the hill is left out all the way.
 *  They held 10,000 m, and a straight line up there from the cut met the hill at the cut point itself: the last two metres of every cutting were buried in the picture, verges, posts, trees and the edge of roads with them. */
function rimOf({ n, step, half, z, edge, rim }, hill) {
  const out = new Set(), cut = (k) => z[k] < 9e3 && !(edge?.[k] > 0) && z[k] < hill((k % n) * step - half, Math.floor(k / n) * step - half), was = new Map(), isCut = (k) => { let c = was.get(k); if (c === undefined) was.set(k, (c = cut(k))); return c; };
  for (let k = 0; k < z.length; k++) if (z[k] < 9e3 && isCut(k)) { const i = k % n, j = (k - i) / n; for (let b = Math.max(0, j - 1); b <= Math.min(n - 1, j + 1); b++) for (let a = Math.max(0, i - 1); a <= Math.min(n - 1, i + 1); a++) { const q = b * n + a; if (!isCut(q) && !(edge?.[q] > 0) && !rim?.[q] /* (a stream's bank: its height is set) */) out.add(q); } }
  return out;
}
/** The same in the raster that is asked (cut.at), in place: whoever stands there stands on what is drawn. */
export function rimCut(cut, hill) { for (const k of rimOf(cut, hill)) cut.z[k] = hill((k % cut.n) * cut.step - cut.half, Math.floor(k / cut.n) * cut.step - cut.half) + RIM; return cut; }
/** k's raster for the picture: along a water (k.edge: m to its bank, below 0 on the land) it goes through the ground's own height just on the bank, and its land points are marked. A whole square of it was left out for one wet corner,
 *  and the bank stood in steps of two metres, in the colour of the earth under it. Pure. */
export function shoreRaster({ n, step, half, z, edge, rim }, hill) {
  if (!hill) return z; const o = z.slice(); for (const k of rimOf({ n, step, half, z, edge, rim }, hill)) o[k] = LAND + hill((k % n) * step - half, Math.floor(k / n) * step - half) + RIM; if (!edge) return o; const wet = (k) => edge[k] > 0 && z[k] < 9e3;
  for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {
    const k = j * n + i, e = edge[k]; if (Number.isNaN(e)) continue; const land = e < 0; if (land ? z[k] < 9e3 : !wet(k)) continue;
    let met = false; for (let q = -1; q <= 1 && !met; q++) for (let p = -1; p <= 1; p++) { const m = k + q * n + p; if (land ? wet(m) : edge[m] < 0 && z[m] > 9e3) { met = true; break; } } if (!met) continue;
    o[k] = hill(i * step - half, j * step - half) - STEEP * e + (land ? LAND : 0);
  }
  return o;
}
/** A tile's raster into its place. e: the tile (x, y its number, ox, oy its middle, H); k: cutOf's. */
export function putCut(renderer, e, k, hill = null) {
  if (!renderer?.copyTextureToTexture) return;
  const n = k.n, i = mod(e.x) + SIDE * mod(e.y); let t = TILECUT.uTileCut.value;
  if (!t || t.image.width !== n * SIDE) { t?.dispose(); t = new DataTexture(new Float32Array(n * SIDE * n * SIDE).fill(1e4), n * SIDE, n * SIDE, RedFormat, FloatType); t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; renderer.initTexture(t); TILECUT.uTileCut.value = t; for (const v of TILECUT.uTileCutAt.value) v.set(FREE, FREE); held.clear(); }
  const s = new DataTexture(shoreRaster(k, hill), n, n, RedFormat, FloatType); s.magFilter = s.minFilter = LinearFilter; s.needsUpdate = true;
  renderer.copyTextureToTexture(s, t, null, new Vector2(mod(e.x) * n, mod(e.y) * n)); s.dispose();
  TILECUT.uTileCutQ.value.set(e.H, n, e.ox - (2 * mod(e.x) + 1) * e.H, e.oy + (2 * mod(e.y) + 1) * e.H); // (the numbers grow east and south; from a multiple of SIDE near by: a float of 1e6 m is 6 cm off)
  TILECUT.uTileCutAt.value[i].set(e.ox, e.oy); held.set(i, { e, at: k.at, no: ++laid });
}
/** The tile is gone: its place is empty again (unless a later one has it). */
export function dropCut(e) { const i = mod(e.x) + SIDE * mod(e.y); if (held.get(i)?.e !== e) return; held.delete(i); TILECUT.uTileCutAt.value[i].set(FREE, FREE); if (!held.size) { TILECUT.uTileCut.value?.dispose(); TILECUT.uTileCut.value = null; } }
/** The highest the ground may be at (X, Y) of the country's frame: Infinity where no road of a tile cuts it. */
export function cutAt(X, Y) { for (const { e, at } of held.values()) if (Math.abs(X - e.ox) <= e.H && Math.abs(Y - e.oy) <= e.H) return at(X - e.ox, Y - e.oy); return Infinity; }

/** The number of the raster that lies at (X, Y), 0: none. Who stood on the hill before it came asks again (cover.js: grass hung in the air over a cutting). */
export function cutBy(X, Y) { for (const { e, no } of held.values()) if (Math.abs(X - e.ox) <= e.H && Math.abs(Y - e.oy) <= e.H) return no; return 0; }

/** A ground's material that leaves out what lies above the tiles' rasters (raised: 1 on what is laid over the cut, world/apron.js; low, m: how much deeper it is drawn than the ground it stands for: where a cut only touched the hill it was left, a brown line and patches in the yards). */
export function cutTiles(m, low = 0) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m), patch = (s, r) => {
    was?.call(m, s, r); Object.assign(s.uniforms, TILECUT, { uDetM0: DET.uDetM0, uDetM1: DET.uDetM1 });
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${s.vertexShader.includes("attribute float raised;") ? "" : "attribute float raised; "}varying vec3 vTcW;`).replace("#include <project_vertex>", `#include <project_vertex>\nvTcW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTcW.y += ${low.toFixed(3)} - raised * 1e4;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vTcW; uniform highp sampler2D uTileCut; uniform vec4 uTileCutQ; uniform vec2 uTileCutAt[${SIDE * SIDE}];${s.fragmentShader.includes("uniform vec3 uDetM0;") ? "" : " uniform vec3 uDetM0; uniform vec3 uDetM1;"}
bool tileCut() {
  vec2 p = vec2(dot(vec3(vTcW.xz, 1.0), uDetM0), -dot(vec3(vTcW.xz, 1.0), uDetM1)), c = floor(vec2(p.x - uTileCutQ.z, uTileCutQ.w - p.y) / (2.0 * uTileCutQ.x)), q = mod(c, ${SIDE}.0);
  vec2 d = p - uTileCutAt[int(q.x + 0.5) + ${SIDE} * int(q.y + 0.5)]; if (max(abs(d.x), abs(d.y)) > uTileCutQ.x + 0.01) return false;
  vec2 t = (d / uTileCutQ.x * 0.5 + 0.5) * (uTileCutQ.y - 1.0);
  ivec2 k = ivec2(q * uTileCutQ.y + clamp(floor(t), 0.0, uTileCutQ.y - 2.0)); vec4 z = vec4(texelFetch(uTileCut, k, 0).r, texelFetch(uTileCut, k + ivec2(1, 0), 0).r, texelFetch(uTileCut, k + ivec2(0, 1), 0).r, texelFetch(uTileCut, k + 1, 0).r), m = step(${(LAND / 2).toFixed(1)}, z);
  if (dot(m, vec4(1.0)) > 0.5) { z -= m * ${LAND.toFixed(1)}; vec2 f = clamp(t - clamp(floor(t), 0.0, uTileCutQ.y - 2.0), 0.0, 1.0); return vTcW.y > mix(mix(z.x, z.y, f.x), mix(z.z, z.w, f.x), f.y) + 0.02; } /* (a shore: shoreRaster) */
  ${low ? "return vTcW.y > min(min(z.x, z.y), min(z.z, z.w)) + 0.02;" /* (all of a cell of which a corner is cut, as cutFloor lays it: seen aslant its edge stood out from under the paint) */ : "return vTcW.y > textureLod(uTileCut, (q * uTileCutQ.y + t + 0.5) / (uTileCutQ.y * " + SIDE + ".0), 0.0).r + 0.02;"}
}`).replace("#include <color_fragment>", "if (tileCut()) discard;\n#include <color_fragment>");
  };
  for (const x of new Set([m, wear(m)])) { x.onBeforeCompile = patch; x.customProgramCacheKey = () => `${key}|tilecut${low}`; x.needsUpdate = true; } // (its twin for the other look too: it may have been made already)
  return m;
}
