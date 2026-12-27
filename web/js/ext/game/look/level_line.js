// "Xem mức độ dựng" in the role-play: a line along the foot of the walls in the colour and pattern of the level at their
// place (core/build_level.js, the areas the asset manager's map shows), nothing else (owner 2026-12-25). Drawn in the wall's
// own shader: no geometry, nothing to flicker against. Fetched when the switch is first turned on; until then no shader knows of it.
import { BufferAttribute, CanvasTexture, DataTexture, DataUtils, HalfFloatType, LinearFilter, NearestFilter, RedFormat, Vector3, Vector4 } from "../../../vendor/three/three.module.js";
import { FOOT, STATES, paintLevels } from "../../../core/build_level.js";
import { SURF } from "../lmdraw.js";
import { frameOf } from "../logic.js";

const PX = 2048, SIDE = 10.24, STEP = 2.5; // map units: 2 km round the player, 1 m a px; painted anew after 500 m
const HN = 160, HM = 1.5, HSTEP = 40; // the ground's height round the player: 160 x 160 places 1.5 m apart, anew after 40 m
// The light that comes out of the grading (post.js: saturation, AgX, the curve) as the colour of the legend, at exposure 1:
// solved numerically for LEVELS' colours by day; a full orange loses some of its depth there (#d7542a for #ea5b0c).
// ponytail: numbers by hand; solve them here if LEVELS' colours are ever changed
const LIGHT = { "#c9a227": [0.5256, 0.3234, 0.0307], "#ea5b0c": [0.5841, 0.062, 0.0004], "#2b6fd6": [0.0244, 0.0818, 0.6052], "#2a9d57": [0.016, 0.284, 0.1056] };
const kind = ({ pattern: p }) => (p.kind === "dots" ? 4 : p.kind === "none" ? 1 : p.angle ? 2 : 3); // 1 plain, 2 slanting, 3 along, 4 dots; 0: no line
const U = {
  uLvOn: { value: 0 }, uLvTex: { value: null }, uLvU: { value: new Vector3() }, uLvV: { value: new Vector3() }, uLvH: { value: null }, uLvHo: { value: new Vector3() },
  uLvC: { value: STATES.map((l) => (LIGHT[l.color] ? new Vector4(...LIGHT[l.color], kind(l)) : new Vector4())) }, uLvExp: { value: 1 },
};
const done = new WeakSet(), marked = new WeakSet();
let tex = null, at = null, of = null, ground = null, hAt = null, job = 0;

// every surface of a measured street's houses: walls, shutters (a mesh of their own, semi.js), glass, and the threshold of an open front (street-sills, shown only here)
const WALLS = /^street-(fronts|fine|near|shutters|glass|panes|sills)$/, sills = new Set();
const wanted = (o, m) => m.userData?.surf === SURF.plaster || (WALLS.test(o.name) && (m.isMeshLambertMaterial || m.isMeshStandardMaterial));
function patch(m, street) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    was?.call(m, s, r);
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace("void main() {", "attribute float aLvNo; varying vec4 vLv;\nvoid main() {").replace("#include <project_vertex>", `#include <project_vertex>
{ vec4 lvP = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  lvP = instanceMatrix * lvP;
#endif
  vLv = vec4((modelMatrix * lvP).xyz, aLvNo); }`);
    s.fragmentShader = s.fragmentShader.replace("void main() {", `uniform float uLvOn, uLvExp; uniform sampler2D uLvTex, uLvH; uniform vec3 uLvU, uLvV, uLvHo; uniform vec4 uLvC[${STATES.length}]; varying vec4 vLv;
void main() {`)
      .replace("#include <opaque_fragment>", `if (uLvOn > 0.5 && vLv.w < 0.5) {
  vec3 lvN = cross(dFdx(vLv.xyz), dFdy(vLv.xyz)); lvN /= max(length(lvN), 1e-9); if (dot(lvN, cameraPosition - vLv.xyz) < 0.0) lvN = -lvN;
  vec2 lvH = (vLv.xz + lvN.xz * 0.9 - uLvHo.xy) * uLvHo.z; // (the ground in front of the wall, not under the house; behind an arcade or a terrace of a measured street the plot's own bare land lies there: then the footpath before it, a kerb's step up)
  float lvG = texture2D(uLvH, lvH).r, lvD = ${street ? "texture2D(uLvH, lvH + lvN.xz * 2.6 * uLvHo.z).r - lvG" : "0.0"}, lvY = vLv.y - lvG - (lvD > 0.3 && lvD < 0.9 ? lvD : 0.0), lvF = max(fwidth(vLv.y), 1e-4);
  // along the wall by the nearer axis (measured by the wall's own direction it trembled)
  float lvT = abs(lvN.x) > 1.2 * abs(lvN.z) ? vLv.z : vLv.x, lvQ = fwidth(lvT) * 2.0;
  if (abs(lvN.y) < 0.85 && uLvHo.z > 0.0 && lvH.x > 0.0 && lvH.x < 1.0 && lvH.y > 0.0 && lvH.y < 1.0 && lvY < ${FOOT.toFixed(2)} + lvF) {
    vec3 lvW = vec3(vLv.xz, 1.0); vec4 lvC = uLvC[int(clamp(texture2D(uLvTex, vec2(dot(uLvU, lvW), dot(uLvV, lvW))).r * 5.1 + 0.5, 0.0, ${(STATES.length - 1).toFixed(1)}))];
    float lvS = 0.0;
    if (lvC.w > 3.5) lvS = mix(1.0 - smoothstep(0.1, 0.1 + lvF * 1.5, length(vec2((fract(lvT / 0.6) - 0.5) * 0.6, lvY - 0.25))), 0.1, smoothstep(0.3, 0.6, lvQ));
    else if (lvC.w > 2.5) lvS = 1.0 - smoothstep(0.06, 0.06 + lvF * 1.5, abs(lvY - 0.25));
    else if (lvC.w > 1.5) { float q = (lvT + lvY) / 0.7; lvS = mix(1.0 - smoothstep(0.13, 0.13 + lvQ, abs(fract(q) - 0.5)), 0.28, smoothstep(0.35, 0.7, lvQ)); }
    if (lvC.w > 0.5) outgoingLight = mix(outgoingLight, mix(lvC.rgb, vec3(1.1), 0.6 * lvS) / uLvExp, (1.0 - smoothstep(${FOOT.toFixed(2)}, ${FOOT.toFixed(2)} + lvF, lvY))), diffuseColor.a = max(diffuseColor.a, 1.0 - smoothstep(${FOOT.toFixed(2)}, ${FOOT.toFixed(2)} + lvF, lvY)); // (a pane carries it whole)
  } }
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `${key ? key.call(m) : ""}|lv${street ? "s" : ""}`;
  m.needsUpdate = true;
}
/** What shares a wall's material and is none (kerbs, bins, posts of a measured street, parasols): 1 a corner; a mesh without the attribute reads 0. */
function none(o) { const g = o.geometry; if (!g?.attributes?.position || marked.has(g)) return; marked.add(g);  g.setAttribute("aLvNo", new BufferAttribute(new Uint8Array(g.attributes.position.count).fill(1), 1)); }
function paint(C, x, y) {
  const f = frameOf(C), [X, Y] = f.toM(x, y), mx = C.map.x + X / f.m, my = C.map.y - Y / f.m;
  if (of === C && at && Math.abs(mx - at[0]) < STEP && Math.abs(my - at[1]) < STEP) return;
  at = [mx, my]; of = C;
  if (!tex) {
    tex = new CanvasTexture(Object.assign(document.createElement("canvas"), { width: PX, height: PX })); // (the levels' numbers, not colours: 50 a level in red)
    tex.flipY = false; tex.generateMipmaps = false; tex.minFilter = tex.magFilter = NearestFilter; U.uLvTex.value = tex;
  }
  const g = tex.image.getContext("2d", { willReadFrequently: true }), k = PX / SIDE, x0 = mx - SIDE / 2, y0 = my - SIDE / 2;
  g.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
  paintLevels(g, [x0, y0, x0 + SIDE, y0 + SIDE], k, { flat: (l) => `rgb(${l * 50},0,0)` });
  tex.needsUpdate = true;
  // scene x east, z south → the picture: affine, as frameOf
  U.uLvU.value.set(f.a / f.m, -f.b / f.m, C.map.x + f.tx / f.m - x0).divideScalar(SIDE);
  U.uLvV.value.set(-f.c / f.m, f.d / f.m, C.map.y - f.ty / f.m - y0).divideScalar(SIDE);
}
/** The height of the ground round the player, a few ms at a time; the line stays on the last one until the new one is whole. */
async function heights(S, W, x, y) {
  if (!W.surface || (hAt && Math.hypot(x - hAt[0], y - hAt[1]) < HSTEP)) return;
  hAt = [x, y]; const me = ++job, h = new Float32Array(HN * HN), x0 = x - (HN * HM) / 2, z0 = -y - (HN * HM) / 2;
  for (let j = 0, i = 0, t = performance.now(); j < HN; j++) {
    for (let q = 0; q < HN; q++) h[i++] = W.surface(x0 + (q + 0.5) * HM, -(z0 + (j + 0.5) * HM)) || 0;
    if (performance.now() - t > 3) { await new Promise((r) => setTimeout(r, 12)); if (me !== job || S.world !== W) return; t = performance.now(); }
  }
  // the mean of 3 x 3 places: a kerb that runs aslant past the samples made the band's edge wavy
  const d = Uint16Array.from(h, (_, i) => { let s = 0, n = 0; for (let b = -1; b < 2; b++) for (let a = -1; a < 2; a++) { const x = (i % HN) + a, z = Math.floor(i / HN) + b; if (x >= 0 && z >= 0 && x < HN && z < HN) { s += h[z * HN + x]; n++; } } return DataUtils.toHalfFloat(s / n); });
  if (!ground) { ground = new DataTexture(d, HN, HN, RedFormat, HalfFloatType); ground.minFilter = ground.magFilter = LinearFilter; U.uLvH.value = ground; } else ground.image.data.set(d);
  ground.needsUpdate = true;
  U.uLvHo.value.set(x0, z0, 1 / (HN * HM));
}
/** Every 0.6 s while the switch is on: the areas and the ground follow the player, walls loaded since take the line. */
export function line(S) {
  const W = S.world;
  if (!W?.scene || !S.C) return;
  paint(S.C, S.px, S.py); heights(S, W, S.px, S.py);
  U.uLvExp.value = W.renderer?.toneMappingExposure || 1;
  U.uLvOn.value = 1;
  const M = [];
  W.scene.traverse((o) => {
    if (!o.isMesh) return;
    M.push(o); if (o.name === "street-sills") { o.visible = true; sills.add(o); }
    for (const m of [o.material].flat()) if (m && !done.has(m) && wanted(o, m)) { done.add(m); patch(m, WALLS.test(o.name)); }
  });
  for (const o of M) if (/^street-/.test(o.name) && !WALLS.test(o.name) && [o.material].flat().some((m) => m && done.has(m))) none(o);
}
export const off = () => { U.uLvOn.value = 0; for (const o of sills) o.visible = false; sills.clear(); };
/** Leaving the role-play: the pictures go; the materials go with their world. */
export function drop() { off(); job++; tex?.dispose(); ground?.dispose(); tex = at = of = ground = hAt = null; U.uLvTex.value = U.uLvH.value = null; U.uLvHo.value.set(0, 0, 0); }
/** The level painted at scene place (x, y) (the check of the manager against the game). */
export function paintedAt(x, y) {
  const d = [U.uLvU.value, U.uLvV.value].map((v) => Math.floor((v.x * x - v.y * y + v.z) * PX));
  return Math.round(tex.image.getContext("2d").getImageData(d[0], d[1], 1, 1).data[0] / 50);
}
