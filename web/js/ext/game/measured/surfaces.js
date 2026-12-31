// The measured streets' surfaces: CC0 photo scans (tools/street_textures.py) as grey detail maps over the colours of the
// street's file. A mesh whose material has userData.metres gets its coordinates from its place (mesh.js build).
import { RepeatWrapping, SRGBColorSpace, TextureLoader } from "../../../vendor/three/three.module.js";
import { assetURL } from "../assets.js";
import { ktxOK, loadKTX2 } from "../world/ktx2.js";
import { wear } from "../look/shade.js";
import { lmMaterial } from "../lmdraw.js";
import { matter } from "./matter.js";
import { DAY, veiled } from "./veil.js";

export { DAY };
// paint and glass (surf 1): a clear coat that mirrors the sky, darker towards the horizon where houses and trees stand
const COAT = ["#include <lights_physical_fragment>", `#include <lights_physical_fragment>
material.specularColor = mix(material.specularColor, vec3(0.055), vCoat); material.specularColorBlended = mix(material.specularColorBlended, vec3(0.055), vCoat); material.roughness = mix(material.roughness, 0.14, vCoat);`,
  "#include <lights_fragment_maps>", `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( STANDARD )
{ vec3 R = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); float b = R.y + 0.13 * sin(R.x * 9.0 + R.z * 4.0) + 0.06 * sin(R.z * 23.0 - R.x * 7.0); radiance *= mix(1.0, mix(0.2, 1.8,smoothstep(0.1, 0.34, b)), vCoat); }
#endif`];
// ponytail: the foot of a wall is taken at the scene's zero height, as in lmdraw.js; a hilly street needs the ground's height per vertex
/** A material of a measured street: walls: surfaces by class, dark at the foot; coat: a vehicle's (its paint and panes: surf 1). It is lit by the
 *  game's own sun and sky like everything else: no factor of its own here (docs/STREET_COLOURS.md, regress 282). */
export function street(m, walls = false, coat = false) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m);
  const patch = (s, r) => {
    was.call(m, s, r); s.uniforms.uDay = DAY;
    s.fragmentShader = s.fragmentShader.replace("void main() {", "uniform float uDay;\nvoid main() {"); if (walls) s.fragmentShader = s.fragmentShader.replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= mix(0.5, 1.0, smoothstep(0.15, 0.9, vLmP.y - uFoot));");
    if (s.fragmentShader.includes("sfPud = smoothstep(")) { // (the carriageway's surf: 1 at the lower kerb, less at the higher one, 0 from 0.8 m on; and where the measured height sags: ground.js)
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float surf; varying float vGut;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGut = surf;");
      s.fragmentShader = s.fragmentShader.replace("uniform float uDay;", "varying float vGut; uniform float uDay;").replace("(1.0 - sfOrm.r) * 0.20,", "(1.0 - sfOrm.r) * 0.20 + 0.22 * vGut,").replace("(1.0 - sfOrm.r) * 0.20)", "(1.0 - sfOrm.r) * 0.20 + 0.22 * vGut)");
    }
    if (coat) {
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float surf; varying float vCoat;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvCoat = surf;");
      s.fragmentShader = s.fragmentShader.replace("uniform float uDay;", "varying float vCoat; uniform float uDay;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance *= diffuseColor.rgb;").replace(COAT[0], COAT[1]).replace(COAT[2], COAT[3]);
    }
    if (walls) matter(s);
    veiled(s);
  };
  for (const x of new Set([m, wear(m)])) { x.onBeforeCompile = patch; x.customProgramCacheKey = () => `${key}|street2${walls ? 2 : 0}${coat ? 1 : 0}`; }
  return m;
}
/** The walls of the measured houses, their posts and yards (one place: regress 282 lays its card in it). No floodlight of its own: every wall there glowed at
 *  night, lamp or none, 2.8 times as bright as a plain house's of the same colour. What the lamps give them the veil knows, lamp by lamp. */
export const walls = () => street(lmMaterial({ windows: false }, 30, {}, true), true);
/** What shines in a strong colour keeps it: the tone curve mixes the primaries and turns a bright red into salmon, so a share
 *  of the other two is taken away first (a tube's light is purer than the screen's red). */
export function pure(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m), patch = (s, r) => { was.call(m, s, r); s.fragmentShader = s.fragmentShader.replace("#include <opaque_fragment>", "#include <opaque_fragment>\n{ float M = max(gl_FragColor.r, max(gl_FragColor.g, gl_FragColor.b)), k = M - min(gl_FragColor.r, min(gl_FragColor.g, gl_FragColor.b)); vec3 q = 1.0 - gl_FragColor.rgb / max(M, 1e-4); gl_FragColor.rgb -= 0.32 * k * q * q * q; }"); };
  for (const x of new Set([m, wear(m)])) { x.onBeforeCompile = patch; x.customProgramCacheKey = () => `${key}|pure`; }
  return m;
}
/** The sides of letters cut out of a sheet: their form from the atlas, their colour from the vertices. */
export function shaped(m) {
  const was = m.onBeforeCompile, key = m.customProgramCacheKey.call(m), patch = (s, r) => { was.call(m, s, r); s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", "diffuseColor.a *= texture2D(map, vMapUv).a;"); };
  for (const x of new Set([m, wear(m)])) { x.onBeforeCompile = patch; x.customProgramCacheKey = () => `${key}|shaped`; }
  return m;
}
/** Panes: each hangs a little out of true, and mirrors what stands across a street: houses of uneven height, trees, the sky over them. */
export function glassy(m) {
  const was = m.onBeforeCompile, patch = (s, r) => { was.call(m, s, r);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 look; varying vec4 vLook;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvLook = look;");
    s.fragmentShader = s.fragmentShader.replace("void main() {", "varying vec4 vLook;\nfloat glH(float x) { return fract(sin(x * 127.1) * 43758.5453); }\nvoid main() {").replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(normal + vec3(vLook.zw - 0.5, 0.0) * 0.05);").replace("#include <lights_fragment_maps>", `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( STANDARD )
{ vec3 R = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix); float az = atan(R.z, R.x) * 7.0, c = floor(az), top = 0.3 + 0.3 * glH(c) + 0.05 * sin(az * 9.0) * sin(az * 4.3 + 1.0), up = smoothstep(-0.03, 0.03, R.y - top);
  float win = step(0.35, fract(R.y * 9.0 + glH(c))) * step(0.3, fract(az * 4.0)); radiance *= mix(vec3(0.42, 0.38, 0.33) * (0.5 + 0.8 * glH(c + 7.0)) * (1.0 - 0.45 * win), vec3(1.15), up); }
#endif`).replace("#include <opaque_fragment>", `#ifdef STANDARD
{ float a = clamp(0.2 + 0.7 * pow(max(0.0, 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)))), 3.0), 0.0, 0.92); if (diffuseColor.a < 0.99) { outgoingLight = mix(outgoingLight, reflectedSpecular * 3.0 / a, 0.75); diffuseColor.a = a; } }
#endif
#include <opaque_fragment>`).replace("#include <aomap_fragment>", "#include <aomap_fragment>\n#ifdef STANDARD\nreflectedSpecular = reflectedLight.indirectSpecular + reflectedLight.directSpecular;\n#endif").replace("void main() {", "vec3 reflectedSpecular = vec3(0.0);\nvoid main() {"); }, key = m.customProgramCacheKey.call(m);
  for (const x of new Set([m, wear(m)])) { x.onBeforeCompile = patch; x.customProgramCacheKey = () => `${key}|streetglass`; }
  return m;
}
const MEAN = 0.5; // (of the maps: tools/street_textures.py)
/** Lays a scan on a material once it is here (until then the plain colour shows); as: "map" or "alphaMap" (how dark the wear is). */
export function scanned(m, name, metres, { keep, aniso }, as = "map") {
  m.userData.metres = metres;
  if (!globalThis.document) return m;
  const webp = () => new TextureLoader().loadAsync(assetURL(`tex/${name}.webp`));
  (ktxOK() ? loadKTX2(assetURL(`tex/${name}.ktx2`)).catch(webp) : webp()).then((t) => {
    if (as === "map") t.colorSpace = SRGBColorSpace;
    t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = aniso; t.needsUpdate = true; keep(t);
    for (const x of new Set([m, wear(m)])) { x[as] = t; if (as === "map") x.color.setScalar(1 / MEAN); else x.opacity = 0.42; x.needsUpdate = true; }
  }).catch((e) => console.warn("street surface:", e));
  return m;
}
