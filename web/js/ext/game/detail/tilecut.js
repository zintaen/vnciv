// The hill left out over the roads of the street tiles (core/space.js cutOf, as a scene's square has it: world/materials.js cutAway): one picture holds the
// rasters of the tiles round the player, SIDE x SIDE places, a tile's by its own number, so that the country's ground, which lies under many of them, asks one.
import { DataTexture, FloatType, LinearFilter, RedFormat, Vector2, Vector4 } from "../../../vendor/three/three.module.js";
import { DET } from "./mask.js";
import { wear } from "../look/shade.js";

const SIDE = 6, FREE = 1e9;
/** uTileCut: the rasters; uTileCutQ: [half a tile, points a side, the tiles' numbers' origin x, y (the country's frame, x east, y north)]; uTileCutAt: the middle of the tile in each place. */
export const TILECUT = { uTileCut: { value: null }, uTileCutQ: { value: new Vector4(400, 401, 0, 0) }, uTileCutAt: { value: Array.from({ length: SIDE * SIDE }, () => new Vector2(FREE, FREE)) } };
const mod = (a) => ((a % SIDE) + SIDE) % SIDE, held = new Map(); // place → {e, at}

/** A tile's raster into its place. e: the tile (x, y its number, ox, oy its middle, H); k: cutOf's. */
export function putCut(renderer, e, k) {
  if (!renderer?.copyTextureToTexture) return;
  const n = k.n, i = mod(e.x) + SIDE * mod(e.y); let t = TILECUT.uTileCut.value;
  if (!t || t.image.width !== n * SIDE) { t?.dispose(); t = new DataTexture(new Float32Array(n * SIDE * n * SIDE).fill(1e4), n * SIDE, n * SIDE, RedFormat, FloatType); t.magFilter = t.minFilter = LinearFilter; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; renderer.initTexture(t); TILECUT.uTileCut.value = t; for (const v of TILECUT.uTileCutAt.value) v.set(FREE, FREE); held.clear(); }
  const s = new DataTexture(k.z, n, n, RedFormat, FloatType); s.magFilter = s.minFilter = LinearFilter; s.needsUpdate = true;
  renderer.copyTextureToTexture(s, t, null, new Vector2(mod(e.x) * n, mod(e.y) * n)); s.dispose();
  TILECUT.uTileCutQ.value.set(e.H, n, e.ox - (2 * mod(e.x) + 1) * e.H, e.oy + (2 * mod(e.y) + 1) * e.H); // (the numbers grow east and south; from a multiple of SIDE near by: a float of 1e6 m is 6 cm off)
  TILECUT.uTileCutAt.value[i].set(e.ox, e.oy); held.set(i, { e, at: k.at });
}
/** The tile is gone: its place is empty again (unless a later one has it). */
export function dropCut(e) { const i = mod(e.x) + SIDE * mod(e.y); if (held.get(i)?.e !== e) return; held.delete(i); TILECUT.uTileCutAt.value[i].set(FREE, FREE); if (!held.size) { TILECUT.uTileCut.value?.dispose(); TILECUT.uTileCut.value = null; } }
/** The highest the ground may be at (X, Y) of the country's frame: Infinity where no road of a tile cuts it. */
export function cutAt(X, Y) { for (const { e, at } of held.values()) if (Math.abs(X - e.ox) <= e.H && Math.abs(Y - e.oy) <= e.H) return at(X - e.ox, Y - e.oy); return Infinity; }

/** A ground's material that leaves out what lies above the tiles' rasters (raised: 1 on what is laid over the cut, world/apron.js). */
export function cutTiles(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m), patch = (s, r) => {
    was?.call(m, s, r); Object.assign(s.uniforms, TILECUT, { uDetM0: DET.uDetM0, uDetM1: DET.uDetM1 });
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${s.vertexShader.includes("attribute float raised;") ? "" : "attribute float raised; "}varying vec3 vTcW;`).replace("#include <project_vertex>", "#include <project_vertex>\nvTcW = (modelMatrix * vec4(transformed, 1.0)).xyz; vTcW.y -= raised * 1e4;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vTcW; uniform highp sampler2D uTileCut; uniform vec4 uTileCutQ; uniform vec2 uTileCutAt[${SIDE * SIDE}];${s.fragmentShader.includes("uniform vec3 uDetM0;") ? "" : " uniform vec3 uDetM0; uniform vec3 uDetM1;"}
bool tileCut() {
  vec2 p = vec2(dot(vec3(vTcW.xz, 1.0), uDetM0), -dot(vec3(vTcW.xz, 1.0), uDetM1)), c = floor(vec2(p.x - uTileCutQ.z, uTileCutQ.w - p.y) / (2.0 * uTileCutQ.x)), q = mod(c, ${SIDE}.0);
  vec2 d = p - uTileCutAt[int(q.x + 0.5) + ${SIDE} * int(q.y + 0.5)]; if (max(abs(d.x), abs(d.y)) > uTileCutQ.x + 0.01) return false;
  return vTcW.y > textureLod(uTileCut, (q * uTileCutQ.y + (d / uTileCutQ.x * 0.5 + 0.5) * (uTileCutQ.y - 1.0) + 0.5) / (uTileCutQ.y * ${SIDE}.0), 0.0).r + 0.02;
}`).replace("#include <color_fragment>", "if (tileCut()) discard;\n#include <color_fragment>");
  };
  for (const x of new Set([m, wear(m)])) { x.onBeforeCompile = patch; x.customProgramCacheKey = () => `${key}|tilecut`; x.needsUpdate = true; } // (its twin for the other look too: it may have been made already)
  return m;
}
