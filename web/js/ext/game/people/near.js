// A person seen from close by: skin from pictures, light that goes through ears, hair of cards with thin edges. Geometry: tools/people/near/.
import { BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, MeshDepthMaterial, MeshPhysicalMaterial, MeshStandardMaterial, RGBADepthPacking, RepeatWrapping, ShaderChunk, SRGBColorSpace, Texture, Vector2, Vector3 } from "../../../vendor/three/three.module.js";
import { eyeMaterial, poreTile, soften } from "./skin.js";

const tex = (img, srgb, wrap) => { const t = new Texture(img); if (srgb) t.colorSpace = SRGBColorSpace; if (wrap) t.wrapS = t.wrapT = RepeatWrapping; t.flipY = false; t.anisotropy = 8; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.needsUpdate = true; return t; };
/** load(file) → Response; names → { name: texture } (upright pictures: their row 0 is v = 1, see UV) */
export const pictures = async (load, list) => Object.fromEntries(await Promise.all(list.map(async ([k, f, srgb, wrap]) => [k, tex(await createImageBitmap(await (await load(f)).blob(), { premultiplyAlpha: "none", imageOrientation: "flipY", colorSpaceConversion: "none" }), srgb, wrap)])));

const lightPars = (s) => { s.fragmentShader = s.fragmentShader.replace("#include <lights_physical_pars_fragment>", soften); };
/** The hairline drawn on the skin: hairs under half a millimetre wide that begin, each thin and at a place of its own, from 6 mm before the line to 11 mm behind it, swept away from the parting. mm: how far inside the line. */
const HAIRLINE = `float hairline(float mm, vec3 p) { float az = abs(atan(p.x, p.z - 0.032)); mm += 7.0 - 1.5 * smoothstep(0.55, 1.0, az); /* (where the locks begin) */ float side = p.x > 0.013 ? 1.0 : -1.0, way = atan(p.x, p.y - 1.45) * 0.09, all = smoothstep(-3.0, 8.0, mm), d = smoothstep(-1.0, 9.0, mm + 1.2 * sin(way * 230.0 + 1.0)); d = 0.98 * d;
  for (int k = 0; k < 3; k++) { float K = float(k), c = (way - side * mm * 0.001 * (0.35 + 0.3 * K)) / (0.0007 + 0.00023 * K) + 17.3 * K, i = floor(c), w = fwidth(c), a = fract(sin(i * 12.9898 + K) * 43758.5453), b = fract(sin(i * 78.233 + K) * 43758.5453), s = -5.0 + 14.0 * a * a, h = 0.5 * smoothstep(s, s + 3.0 + 6.0 * b, mm);
    d = max(d, mix(clamp((h - abs(fract(c) - 0.5)) / max(w, 0.12) + 0.5, 0.0, 1.0) * step(s, mm) * 0.92, all, smoothstep(0.6, 1.6, w))); } return d; }`;
/** Skin with a picture of it. pic: { skin (colour), body (colour of the rest) }; near: sky seen, thinness, mm inside the hairline, own (1) or lying on the body (0). */
function skin(pic, look, head) {
  const m = new MeshPhysicalMaterial({ map: head ? pic.skin : pic.body, roughness: 0.5, specularIntensity: 1, ior: 1.4 });
  if (head) m.shadowSide = DoubleSide; /* (a nose is hollow: by its back faces alone the sun shone through its side) */
  if (!m.map) m.color = new Color(look.tone);
  const u = { tPore: { value: poreTile() }, uSoft: { value: new Vector3(0.26, 0.11, 0.075) }, uHair: { value: new Color(look.hair) } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); lightPars(s); const vary = "varying vec4 vNear, vOn; varying vec3 vAt; varying vec2 vSu;";
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${head ? "attribute vec4 near;" : ""} ${vary}`).replace("#include <begin_vertex>", `#include <begin_vertex>\nvAt = position; vSu = uv; vNear = ${head ? "near" : "vec4(1.0, 0.0, 0.0, 0.0)"}; vOn = vec4(0.0, 0.0, vNear.y, 0.0);`)
      .replace("#include <shadowmap_vertex>", "#include <shadowmap_vertex>\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\nvDirectionalShadowCoord[0].z -= vOn.z * 0.0008 * vDirectionalShadowCoord[0].w;\n#endif");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nuniform sampler2D tPore; uniform vec3 uSoft, uHair; ${vary} vec4 pA, pB; float rootK, lipK; ${head ? HAIRLINE : ""}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      { vec2 q = vSu * vec2(${head ? "21.0, 21.0" : "60.0, 60.0"}); pA = texture2D(tPore, q); pB = texture2D(tPore, q * 0.23 + 0.31); rootK = 0.0; lipK = 0.0; vec3 c = diffuseColor.rgb;
        ${head ? "rootK = hairline((vNear.z - 0.502) * 63.75, vAt); lipK = smoothstep(0.10, 0.22, (c.r - c.g) / max(c.r, 0.02) - 0.42) * (1.0 - rootK) * smoothstep(0.075, 0.09, vAt.z);" : ""}
        c *= mix(0.95, 1.02, pA.b); ${head ? "c = mix(c, uHair * 0.45, 0.98 * rootK * mix(0.35, 1.0, max(max(smoothstep(-0.030, -0.050, vAt.z), 1.0 - smoothstep(1.50, 1.53, vAt.y + vAt.z)), smoothstep(0.0007, 0.0030, abs(vAt.x - 0.013 * clamp(1.0 + vAt.z / 0.045, 0.0, 1.0)))))); /* (each hair of the hairline begins at a place of its own; the parting stays lighter, as far as the crown) */" : ""} diffuseColor.rgb = c; }`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = roughness + 0.12 * (0.5 - pA.a) + 0.08 * (1.0 - pA.b); ${head ? "{ vec2 z = vec2(abs(vAt.x), vAt.y - 1.487); float oil = max(exp(-pow(z.x / 0.028, 2.0) - pow((z.y - 0.043) / 0.018, 2.0)), max(exp(-pow(z.x / 0.010, 2.0) - pow((z.y + 0.022) / 0.020, 2.0)), 0.6 * exp(-pow(z.x / 0.013, 2.0) - pow((z.y + 0.085) / 0.010, 2.0)))) * step(0.08, vAt.z); roughnessFactor += 0.05 - 0.13 * oil; roughnessFactor = mix(roughnessFactor, 0.36, lipK); roughnessFactor = mix(roughnessFactor, 0.9, rootK); }" : ""}`)
      .replace("#include <normal_fragment_maps>", `{ vec2 q = vSu; vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); vec2 a = dFdx(q), b = dFdy(q); float det = a.x * b.y - a.y * b.x; vec3 t = (dx * b.y - dy * a.y) * sign(det), w = (dy * a.x - dx * b.x) * sign(det); float l = max(max(dot(t, t), dot(w, w)), 1e-24); vec2 g = (pA.rg - 0.5) * 0.30 * (1.0 - rootK) + (pB.rg - 0.5) * 0.10; normal = normalize(normal - (t * g.x + w * g.y) * inversesqrt(l)); }`)
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>
      { float k = mix(0.35, 1.0, vNear.x); reflectedLight.indirectDiffuse *= pow(vec3(k), vec3(0.75, 1.05, 1.2)); reflectedLight.indirectSpecular *= k * k * (1.0 - 0.9 * rootK); reflectedLight.directSpecular *= smoothstep(0.2, 0.8, vNear.x) * smoothstep(0.02, 0.35, dot(geometryNormal, geometryViewDir)) * (1.0 - 0.9 * rootK); reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.6));
        #if NUM_DIR_LIGHTS > 0 /* (light from behind comes through an ear red) */
        { float back = max(0.0, dot(-geometryNormal, directionalLights[0].direction)); reflectedLight.directDiffuse += vNear.y * vNear.y * back * directionalLights[0].color * vec3(0.30, 0.035, 0.012) * RECIPROCAL_PI * 2.2; }
        #endif
      }`);
  }; return m;
}

// Hair lit as a hair is: along it nothing shines, round it a white band, and under that a wider brown one that has gone through the hair.
const HAIR = `
void RE_Direct_Hair( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight ) {
  vec3 L = directLight.direction, V = geometryViewDir; float wrap = clamp((dot(geometryNormal, L) + 0.35) / 1.35, 0.0, 1.0); wrap *= wrap; vec3 Hn = normalize(L + V);
  float s1 = dot(normalize(hT + geometryNormal * (-0.09 + hK.g * 0.10 - 0.05)), Hn), s2 = dot(normalize(hT + geometryNormal * (0.16 + hK.g * 0.14 - 0.07)), Hn);
  float a = pow(sqrt(max(0.0, 1.0 - s1 * s1)), uShine.x), b = pow(sqrt(max(0.0, 1.0 - s2 * s2)), uShine.y); float lit = smoothstep(-0.25, 0.35, dot(geometryNormal, L));
  float grey = dot(material.diffuseColor, vec3(0.333)), dark = 1.0 - smoothstep(0.02, 0.08, grey); /* (black hair stays black in the sun: a lock that faced it went brown beside the rest) */
  reflectedLight.directDiffuse += directLight.color * wrap * mix(material.diffuseColor, vec3(grey) * 0.5, dark) * RECIPROCAL_PI;
  reflectedLight.directSpecular += directLight.color * lit * hK.b * (vec3(0.046) * a * (0.35 + 1.3 * hK.r) + uTint * b * (0.25 + 1.5 * hK.r));
}
#undef RE_Direct
#define RE_Direct RE_Direct_Hair
`;
function hair(pic, look) { // drawn once: MSAA's own samples make the thin edges (alphaToCoverage), so no lock needs sorting
  const m = new MeshPhysicalMaterial({ color: new Color(look.hair || "#17120f"), map: pic.strands, roughness: 0.5, side: DoubleSide, alphaToCoverage: true });
  m.onBeforeCompile = (s) => { s.uniforms.uShine = { value: new Vector2(230, 110) }; s.uniforms.uTint = { value: new Vector3(0.0030, 0.0026, 0.0024) };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 shade; attribute vec4 along; varying vec2 vShade; varying vec3 vAlong; varying float vRoot;").replace("#include <skinnormal_vertex>", "#include <skinnormal_vertex>\nvAlong = normalMatrix * mat3(skinMatrix) * (along.xyz * 2.0 - 1.0);").replace("#include <shadowmap_vertex>", "#include <shadowmap_vertex>\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\nvDirectionalShadowCoord[0].z -= 0.0007 * vDirectionalShadowCoord[0].w;\n#endif").replace("#include <begin_vertex>", "#include <begin_vertex>\nvShade = shade; vRoot = along.w * 4.0; /* (1: the last hair of the card has begun) */");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec2 uShine; uniform vec3 uTint; varying vec2 vShade; varying vec3 vAlong; varying float vRoot; vec3 hT, hK;").replace("#include <map_fragment>", `{ vec4 t = texture2D(map, vMapUv); hK = vec3(t.r, t.g, clamp(vShade.x * 1.275, 0.0, 1.0) * (0.35 + 0.65 * t.b) * mix(0.75, 1.0, smoothstep(0.0, 4.0, vRoot))); vec2 z = fwidth(vMapUv) * vec2(2048.0, 512.0); float lod = max(0.0, log2(max(z.x, z.y * 0.5) + 1e-3)); diffuseColor.a = min(1.0, t.a * (1.0 + 0.35 * lod)) * smoothstep(0.0, 0.30, vRoot - 0.70 * mix(fract(sin(floor(vMapUv.x * 1024.0) * 12.9898) * 43758.5453), t.g, min(1.0, 0.6 * lod))); if (diffuseColor.a < 0.06) discard; diffuseColor.rgb *= (0.35 + 1.1 * t.r) * (0.45 + 0.55 * hK.b); }`)
      .replace("#include <lights_physical_pars_fragment>", () => ShaderChunk.lights_physical_pars_fragment + HAIR)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(vNormal); hT = normalize(vAlong); /* (a lock has one outside, whichever way its card is wound) */")
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= 0.9 + 0.9 * hK.b; { vec3 r = normalize(reflect(-geometryViewDir, geometryNormal)); reflectedLight.indirectSpecular = irradiance * RECIPROCAL_PI * vec3(0.27) * (0.05 + 0.95 * pow(max(0.0, dot(geometryNormal, geometryViewDir)), 4.0)) * hK.b * (0.4 + 1.1 * hK.r) * sqrt(max(0.0, 1.0 - dot(hT, geometryViewDir) * dot(hT, geometryViewDir))); }"); };
  return [[m, "near-hair", new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: pic.strands, alphaTest: 0.45, side: DoubleSide })]];
}

const STUFF = { jeans: ["#ffffff", 0.82, 0], trainers: ["#ffffff", 0.55, 0], tee: ["#d9d5cc", 0.88, 0.35], shirt: ["#dfe6ee", 0.78, 0.2], slacks: ["#2d3038", 0.8, 0.15], jacket: ["#8fa6b8", 0.66, 0.2], tunic: ["#f1eee8", 0.42, 0.5], silk: ["#f3f1ec", 0.38, 0.5] }; STUFF.guoc = ["#ffffff", 0.45, 0]; STUFF.panels = STUFF.tunic; // colour unless another is asked for, roughness, down
const PLAIN = [255, 128].map((x) => { const t = new DataTexture(new Uint8Array([x, x, x, 255]), 1, 1); t.needsUpdate = true; return t; });
/** Sewn cloth: n's picture (colour or, for one-coloured things, grey), its height, and the weave's own thread. */
function cloth(pic, n, colour) {
  if (n === "panels") n = "tunic"; /* (the bodice and what hangs from it: one cloth, one picture, one light) */ const long = n === "tunic" || n === "jacket"; /* (draped in a simulation: its folds come as normals) */ const map = pic[n] || PLAIN[0], high = pic[n + "H"] || PLAIN[1], size = pic[n] ? new Vector2(pic[n].image.width, pic[n].image.height) : new Vector2(2750, 2750);
  const jean = n === "jeans", shoe = n === "trainers" || n === "guoc", [tone, rough, sheen] = STUFF[n] || STUFF.tee, m = new MeshPhysicalMaterial({ map, color: new Color(jean || shoe ? "#ffffff" : colour || tone), roughness: rough, specularIntensity: 0.55, sheen, sheenRoughness: 0.6, sheenColor: new Color("#ffffff"), side: DoubleSide });
  m.onBeforeCompile = (s) => { s.uniforms.tHigh = { value: high }; s.uniforms.uSize = { value: size };
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 near; varying vec2 vNear2;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvNear2 = near;").replace("#include <shadowmap_vertex>", "#include <shadowmap_vertex>\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\nvDirectionalShadowCoord[0].z -= 0.0007 * vDirectionalShadowCoord[0].w;\n#endif");
    if (n === "silk") s.vertexShader = s.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n{ vec4 q = projectionMatrix * vec4(0.0, 0.0, mvPosition.z - 0.04 * smoothstep(0.15, 0.27, position.y), 1.0); gl_Position.z = q.z / q.w * gl_Position.w; }"); /* (drawn 4 cm further off: no fold shows through the panel that lies on it, as in figure.js) */
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D tHigh; uniform vec2 uSize; varying vec2 vNear2; float thread;")
      .replace("#include <map_fragment>", `#include <map_fragment>
      { vec2 q = vMapUv * uSize * ${jean ? "vec2(0.690, 0.690)" : "vec2(0.80, 0.80)"}; /* mm on the cloth */ float far = max(length(dFdx(q)), length(dFdy(q)));
        ${jean ? "float w = 0.5 + 0.5 * sin((q.x + q.y * 0.55) * 6.2832 / 1.15); w *= 0.75 + 0.25 * sin(q.x * 6.2832 / 0.6);" : shoe ? "float w = 0.5;" : "float w = (0.5 + 0.5 * sin(q.x * 6.2832 / 0.9 + 1.2 * sin(q.y * 6.2832 / 0.75))) * (0.75 + 0.25 * sin(q.y * 6.2832 / 0.75));"}
        thread = mix(w, 0.5, smoothstep(0.25, 0.7, far)); diffuseColor.rgb *= ${jean ? "0.72 + 0.56 * thread" : "0.965 + 0.07 * thread"}; if (vNear2.y > 0.5) diffuseColor.rgb *= ${jean ? "vec3(1.25, 1.2, 1.12)" : "vec3(0.92)"}; }`)
      .replace("#include <normal_fragment_maps>", `{ vec2 q = vMapUv, a = dFdx(q), b = dFdy(q), e = 1.0 / uSize; vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); ${long && pic[n + "H"] ? "vec3 c = texture2D(tHigh, q).xyz * 2.0 - 1.0;" : ""} float h0 = ${long ? "0.0" : "texture2D(tHigh, q).r"}, hx = dFdx(h0), hy = dFdy(h0); vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); vec3 g = sign(det) * ((hx * 0.0045 + dFdx(thread) * ${jean ? 0.00016 : 0.00003}) * r1 + (hy * 0.0045 + dFdy(thread) * ${jean ? 0.00016 : 0.00003}) * r2);
#if NUM_DIR_LIGHTS > 0
g *= mix(0.15, 1.0, smoothstep(0.0, 0.3, dot(normal, directionalLights[0].direction))); /* (on a side the sun does not reach, one wall of a seam would catch it: a dotted white line) */
#endif
 ${long && pic[n + 'H'] ? 'vec3 T = r1 * a.x + r2 * b.x, B = r1 * a.y + r2 * b.y; float k = max(dot(T, T), dot(B, B)); k = k == 0.0 ? 0.0 : inversesqrt(k); normal = normalize(T * (c.x * k) + B * (c.y * k) + normal * c.z);' : 'normal = normalize(abs(det) * normal - g);'} }`)
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\n{ float k = mix(0.50, 1.0, vNear2.x); reflectedLight.indirectDiffuse *= k; reflectedLight.indirectSpecular *= k * k; }"); };
  return m;
}

/** The garments' bits: near-*.gz's `under` says for every point which garments hide it. */
export const BIT = { tee: 1, shirt: 2, tunic: 4, jacket: 8, jeans: 16, slacks: 32, silk: 64, trainers: 128, guoc: 128 };
/** parts ([kind, name, geometry]) of what she wears now: what lies hidden under something worn is left out; any mix, any number of times. */
export function worn(parts) {
  const on = parts.reduce((m, [, n]) => m | (BIT[n] || 0), 0);
  for (const [, , g] of parts) { const u = g.attributes.under?.array; if (!u) continue; const all = (g.userData.whole ??= [g.index.array, g.userData.far?.index.array]), cut = (I) => { const o = new I.constructor(I.length); let n = 0; for (let t = 0; t < I.length; t += 3) if (!(u[I[t]] & on && u[I[t + 1]] & on && u[I[t + 2]] & on)) { o[n++] = I[t]; o[n++] = I[t + 1]; o[n++] = I[t + 2]; } return o.slice(0, n); };
    g.setIndex(new BufferAttribute(cut(all[0]), 1)); if (all[1]) { const f = new BufferGeometry(); Object.assign(f.attributes, g.attributes); f.setIndex(new BufferAttribute(cut(all[1]), 1)); g.userData.far = f; } }
  return parts;
}
/** What figure.js's dress() draws a near person with: o.near. */
export function near(pic, nb, colours = {}) {
  return { cloth: (n) => [[cloth(pic, n, colours[n]), "near-cloth-" + n]], skin: (n, look) => [[skin(pic, look, false), "near-skin"]], head: (n, look) => [[skin(pic, look, true), "near-head"]], eye: () => [[eyeMaterial(nb), "near-eye"]], hair: (n, look) => hair(pic, look),
    lash: () => [[new MeshStandardMaterial({ color: "#15100d", roughness: 0.6, side: DoubleSide }), "near-lash", null]] };
}
