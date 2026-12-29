// What skin, eyes and hair look like, close up. Nothing is loaded: pores, veins and strands are drawn here once, and where the lips,
// the red of a cheek or a beard lie comes with the head's points (head.js). Colours are the stuff's own; the light is the game's.
import { Color, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshDepthMaterial, MeshPhysicalMaterial, RGBADepthPacking, RepeatWrapping, RGBAFormat, ShaderChunk, Vector2, Vector3, Vector4, DoubleSide } from "../../../vendor/three/three.module.js";

import { rng, strands } from "./hair.js";

const tile = (w, h, f, aniso = 8) => { const t = new DataTexture(f(w, h), w, h, RGBAFormat); t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t; };
/** 24 mm of skin, seamless: its slope (rg), pores (b), a wide mottle (a). */
let pores = null; const poreTile = () => (pores ||= tile(512, 512, (w, h) => {
  const r = rng(7), H = new Float32Array(w * h), Z = new Float32Array(w * h), dot = (x, y, s, k) => { const m = Math.ceil(s * 3); for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) H[(((y | 0) + j + h) % h) * w + (((x | 0) + i + w) % w)] -= k * Math.exp(-(((x % 1) - i) ** 2 + ((y % 1) - j) ** 2) / (2 * s * s)); };
  for (let i = 0; i < 2600; i++) dot(r() * w, r() * h, 1.6 + r() * 1.8, 0.35 + 0.65 * r());
  const wave = Array.from({ length: 46 }, () => { const f = 9 + r() * 34, a = r() * 6.283; return [Math.round(f * Math.cos(a)), Math.round(f * Math.sin(a)), r() * 6.283, 0.5 / Math.sqrt(46)]; }), slow = Array.from({ length: 14 }, () => [Math.round(r() * 8 - 4), Math.round(r() * 8 - 4), r() * 6.283, 0.36]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0, m = 0; for (const [a, b, p, k] of wave) v += k * Math.abs(Math.sin(3.1416 * ((a * x) / w + (b * y) / h) + p)); for (const [a, b, p, k] of slow) m += k * Math.sin(6.2832 * ((a * x) / w + (b * y) / h) + p); H[y * w + x] += v * 1.5; Z[y * w + x] = m; }
  const o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x, g = (a, b) => H[((b + h) % h) * w + ((a + w) % w)], q = i * 4; o[q] = 127.5 + 90 * Math.max(-1.4, Math.min(1.4, g(x - 1, y) - g(x + 1, y))); o[q + 1] = 127.5 + 90 * Math.max(-1.4, Math.min(1.4, g(x, y - 1) - g(x, y + 1))); o[q + 2] = 255 * Math.max(0, Math.min(1, 0.75 + 0.32 * H[i])); o[q + 3] = 127.5 + 95 * Math.tanh(Z[i] * 0.8); } return o;
}));

const WRAP = `float sNL = dot( geometryNormal, directLight.direction ); vec3 sW = uSoft * (0.3 + vOn.z * 0.7); vec3 irradiance = saturate((vec3(sNL) + sW) / (1.0 + sW)) * directLight.color;`;
/** Skin. o: tone, lips (0-1: how red), flush, beard (0-1), spots, age (years), hair (a colour: the roots under it), roots (0-1), line (mm the hairline has gone back). `face`: with the head's own points. */
export function skinMaterial(o, face) {
  const m = new MeshPhysicalMaterial({ color: o.tone, roughness: 0.5, specularIntensity: 0.55, ior: 1.42 }), u = m.userData.u = { tPore: { value: poreTile() }, uSoft: { value: new Vector3(0.18, 0.09, 0.07) }, uA: { value: new Vector4(o.lips ?? 0.5, o.flush ?? 0.35, o.beard ?? 0, o.roots ?? 0.992) }, uB: { value: new Vector4(Math.max(0, (o.age - 25) / 55), o.seed ?? 0, o.line ?? 0, o.spots ?? 0.3) }, uPart: { value: new Vector4(9, 0, 0, 0) }, uBrow: { value: new Vector4(1, 0, 0, 1) }, uHair: { value: new Color(o.hair || "#17110e") } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u); const vary = `varying vec3 vUvh; varying float vRound; varying vec4 vOn; varying float vAo, vPx, vPy, vPz;`;
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${face ? "attribute vec3 uvh; attribute vec4 on; attribute float ao;" : ""} ${vary}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${face ? "vUvh = uvh; vRound = fract(uvh.x + 0.5); vOn = on; vAo = ao; vPx = position.x; vPy = position.y; vPz = position.z;" : "vUvh = vec3(uv * vec2(4.5, 5.0), -60.0); vRound = vUvh.x; vOn = vec4(0.0); vAo = 1.0;"}`)
      .replace("#include <shadowmap_vertex>", `#include <shadowmap_vertex>\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\nvDirectionalShadowCoord[0].z -= vOn.z * 0.0006 * vDirectionalShadowCoord[0].w;\n#endif`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nuniform sampler2D tPore; uniform vec3 uSoft, uHair; uniform vec4 uPart; uniform vec4 uA, uB, uBrow; ${vary} vec4 pA, pB; vec3 hUv; float lipK, rootK;
      float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      hUv = vUvh; if (fwidth(vRound) < fwidth(vUvh.x)) hUv.x = vRound + 0.5; // (round the head from 0 to 1: at the back it falls from 1 to 0 within one strip, the whole face squeezed into it, brows and all)
      { vec2 q = hUv.xy * vec2(0.334, 0.3) / 0.024; pA = texture2D(tPore, q * 0.72); pB = texture2D(tPore, q * 0.13 + uB.y); vec4 pC = texture2D(tPore, q * 0.034 + uB.y * 1.7);
        vec3 c = diffuseColor.rgb; float mot = pB.a - 0.5, wide = pC.a - 0.5;
        c *= 1.0 + vec3(0.13, 0.19, 0.22) * mot * (0.7 + uB.x) + vec3(0.07, 0.12, 0.14) * wide; c *= mix(0.93, 1.02, pA.b);
        c *= mix(vec3(1.0), vec3(1.09, 0.80, 0.74), clamp(vOn.y * uA.y * (1.0 + 0.7 * wide), 0.0, 1.0));
        ${face ? `lipK = smoothstep(0.12, 0.80, vOn.x + 0.14 * mot); c = mix(c, c * mix(vec3(0.88, 0.72, 0.74), vec3(0.70, 0.35, 0.50), uA.x) * (0.94 + 0.2 * mot), lipK);
        c *= mix(vec3(0.78, 0.68, 0.65), vec3(1.0), smoothstep(0.25, 1.0, vAo));
        { vec2 g = hUv.xy * vec2(0.334, 0.3) * 1400.0, id = floor(g); float r = h21(id + uB.y), d = length(fract(g) - 0.5 - 0.3 * vec2(r - 0.5, fract(r * 7.0) - 0.5)), px = max(fwidth(g.x), fwidth(g.y)); float dotk = mix(1.0 - smoothstep(0.10, 0.34, d), 0.24, smoothstep(0.5, 1.4, px)) * step(r, 0.8); float b = vOn.w * uA.z * (1.0 - lipK) * smoothstep(-0.2, 0.3, vOn.w - 0.3 + mot * 0.6); c = mix(c, uHair * 1.6 + vec3(0.012, 0.014, 0.018), min(0.92, b * (0.42 + 0.9 * dotk))); }
        { float sc = hUv.z - uB.z * smoothstep(0.62, 0.75, hUv.y) + 1.5 * mot + 11.0 * (texture2D(tPore, hUv.xy * vec2(9.0, 1.1)).b - 0.72) + 3.0 * (pA.b - 0.7); rootK = smoothstep(-5.0, 6.0, sc) * uA.w; { float thin = 1.0 - smoothstep(0.88, 0.98, uA.w), g = texture2D(tPore, vec2(vPx + vPz, vPy) * 171.0).a + texture2D(tPore, vec2(vPz - vPx, vPy) * 193.0).a - 1.0; rootK *= clamp(1.0 - thin * (0.18 + 0.55 * g), 0.0, 1.0); } float parting = (1.0 - smoothstep(0.0, 0.0036, abs(vPx - uPart.x + 0.0012 * mot + 0.0010 * (pA.a - 0.5)))) * smoothstep(-0.01, 0.02, vPz - uPart.y) * step(0.5, uPart.z) * rootK; c = mix(c, mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))) * 0.35, uHair * (0.7 + 0.5 * pA.b), smoothstep(0.4, 1.0, uA.w)), rootK); c = mix(c, diffuseColor.rgb * vec3(0.62, 0.74, 0.86), 0.17 * parting); }
        { vec2 b = vec2(abs(hUv.x - 0.5) * 334.4, (hUv.y - 0.55) * 300.0); float t = (b.x - 13.0) / (39.0 * uBrow.w), u = clamp(t, 0.0, 1.0), y = 15.5 + uBrow.y + uBrow.z * (u - 0.3) * 5.0 + 4.4 * sin(min(1.0, u * 1.25) * 1.9) - 3.6 * u * u, w = 3.3 * uBrow.x * (u < 0.15 ? 0.55 + 3.0 * u : 1.0) * (1.0 - 0.78 * smoothstep(0.45, 1.0, u)); // the skin under a brow (hair.js grows it along the same line)
          c = mix(c, uHair * 1.8 + vec3(0.03, 0.02, 0.014), 0.72 * uPart.w * smoothstep(-0.05, 0.16, t) * smoothstep(1.06, 0.8, t) * exp(-pow((b.y - y - 0.6) / (w + 0.8), 2.0) * 1.2)); }
        for (float i = 0.0; i < 5.0; i += 1.0) { vec2 p = vec2(0.5 + (h21(vec2(uB.y * 31.0, i)) - 0.5) * 0.62, 0.22 + 0.5 * h21(vec2(i, uB.y * 17.0))), d = (hUv.xy - p) * vec2(0.334, 0.3) * 1000.0; float z = 0.45 + 0.8 * h21(vec2(i * 3.1, uB.y)); c = mix(c, vec3(0.05, 0.022, 0.014), step(i + 0.5, uB.w * 6.0) * 0.8 * (1.0 - smoothstep(z * 0.6, z * 1.2, length(d)))); }
        c = mix(c, c * vec3(0.62, 0.48, 0.42), smoothstep(0.62, 0.8, pB.b * 0.5 + pC.a * 0.5 + 0.1 * uB.x) * smoothstep(0.35, 0.9, uB.x) * 0.55);` : ""} diffuseColor.rgb = c; }`)
      .replace("#include <roughnessmap_fragment>", `float roughnessFactor = roughness; roughnessFactor += 0.10 * (0.5 - pA.a) + 0.07 * (1.0 - pA.b); ${face ? "roughnessFactor = mix(roughnessFactor - 0.07 * smoothstep(0.35, 0.9, vOn.y) - 0.03, 0.46, lipK); roughnessFactor = mix(roughnessFactor, 0.95, rootK);" : ""}`)
      .replace("#include <normal_fragment_maps>", `{ vec2 q = hUv.xy * vec2(0.334, 0.3); vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); vec2 a = dFdx(q), b = dFdy(q); float det = a.x * b.y - a.y * b.x; vec3 t = (dx * b.y - dy * a.y) * sign(det), w = (dy * a.x - dx * b.x) * sign(det); float l = max(max(dot(t, t), dot(w, w)), 1e-24); vec2 g = (pA.rg - 0.5) * (0.36 + 0.2 * uB.x);
        ${face ? "g *= 1.0 - 0.8 * rootK; g.x += lipK * 0.07 * sin(hUv.x * 334.0 * 4.3 + 9.0 * pB.a) * smoothstep(0.3, 0.8, pB.a);" : ""} normal = normalize(normal - (t * g.x + w * g.y) * inversesqrt(l)); }`)
      .replace("#include <lights_physical_pars_fragment>", soften)
      .replace("#include <aomap_fragment>", `#include <aomap_fragment>\n{ float k = mix(0.45, 1.0, vAo); reflectedLight.indirectDiffuse *= vec3(k, k * mix(0.9, 1.0, k), k * mix(0.86, 1.0, k)); reflectedLight.indirectSpecular *= k * k * (1.0 - 0.6 * rootK); reflectedLight.directSpecular *= smoothstep(0.35, 0.9, vAo) * (1.0 - 0.7 * rootK); reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.5)); /* (single points on the edge of an ear or a nose would sparkle white) */ }`);
  }; return m;
}
const soften = () => { const c = ShaderChunk.lights_physical_pars_fragment, a = c.replace(/float dotNL = saturate\( dot\( geometryNormal, directLight\.direction \) \);\s*vec3 irradiance = dotNL \* directLight\.color;/, `float dotNL = saturate( dot( geometryNormal, directLight.direction ) ); ${WRAP}`); if (a === c) console.error("people/skin.js: three's direct light has changed"); return a; };

let eye = null;
/** The eye: white with fine veins, an iris that lies under the clear front and turns with the gaze, the lids' shadow on it, its wet edge. */
export function eyeMaterial(nb) {
  if (eye) return eye; eye = new MeshPhysicalMaterial({ color: "#ffffff", roughness: 0.3, specularIntensity: 0.5, clearcoat: 0.7, clearcoatRoughness: 0.05 }); eye.defines = { ...eye.defines, LIVE: nb + 2 };
  eye.onBeforeCompile = (s) => {
    s.uniforms.tPore = { value: poreTile() }; const vary = "varying vec3 vEo, vLid, vEx, vEy, vEz; varying vec4 vLive; varying float vHue;";
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nattribute vec3 eo, lid; ${vary}`).replace("#include <skinnormal_vertex>", `#include <skinnormal_vertex>\n{ mat3 h = normalMatrix * mat3(skinMatrix); vEx = h * vec3(1.0, 0.0, 0.0); vEy = h * vec3(0.0, 1.0, 0.0); vEz = h * vec3(0.0, 0.0, 1.0); mat4 l = getBoneMatrix(float(LIVE)); vLive = l[1]; vHue = l[3].x; } vEo = eo; vLid = lid;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nuniform sampler2D tPore; ${vary} float irisK; vec3 eyeN;`).replace("#include <color_fragment>", `#include <color_fragment>
      { vec3 d = normalize(vEo), V = normalize(vViewPosition), v = vec3(dot(V, normalize(vEx)), dot(V, normalize(vEy)), dot(V, normalize(vEz))); vec2 g = vLive.xy; d = normalize(vec3(d.x - g.x * d.z, d.y - g.y * d.z, d.z + g.x * d.x + g.y * d.y)); v = vec3(v.xy - g * v.z, v.z);
        float r0 = length(d.xy), R = 0.385; irisK = 0.0; eyeN = vec3(0.0); vec3 vein = texture2D(tPore, vEo.xy * 0.35 + 0.3).rgb; float side = smoothstep(0.45, 0.95, abs(vEo.x));
        vec3 c = mix(vec3(0.60, 0.56, 0.53), vec3(0.56, 0.39, 0.34), side * (0.55 + 0.45 * vein.b)); c *= 1.0 - 0.10 * smoothstep(0.62, 0.45, vein.b);
        if (d.z > 0.0 && r0 < R * 1.12 + 0.6 * fwidth(r0)) { vec2 p = d.xy - v.xy / max(v.z, 0.35) * 0.11 * (1.0 - smoothstep(0.0, R, r0)); float r = length(p), a = atan(p.y, p.x), e = 0.45 * fwidth(r0) + 0.008, f = texture2D(tPore, vec2(a * 0.95, r * 0.22)).b, f2 = texture2D(tPore, vec2(a * 2.2 + 0.4, r * 0.1)).a;
          vec3 i = mix(vec3(0.020, 0.010, 0.006), vec3(0.050, 0.024, 0.012), smoothstep(0.13, 0.22, r) * (1.0 - smoothstep(0.22, 0.37, r))) * (0.45 + 0.75 * f + 0.4 * f2); i *= mix(vec3(0.5, 0.45, 0.45), vec3(1.35, 1.4, 1.3), vHue * vHue); i *= 1.0 - 0.75 * smoothstep(R * 0.74, R * 0.99, r0); i *= 0.75 + 0.6 * clamp(-p.y * 1.6 + 0.2, 0.0, 1.0);
          float pu = mix(0.13, 0.2, vLive.z); i = mix(vec3(0.004), i, smoothstep(pu - 0.012, pu + 0.02, r)); irisK = 1.0 - smoothstep(R - 0.6 * e, R + 1.6 * e, r0); /* (narrow, and outward: at talking distance a wide edge greys half the iris) */ c = mix(c, i, irisK); eyeN = (normalize(vEx) * d.x + normalize(vEy) * d.y) * 0.45 * (1.0 - smoothstep(R * 0.7, R * 1.1, r0)); }
        float b = vLive.w, up = mix(vLid.x, vLid.y, b); c *= mix(0.30, 1.0, smoothstep(-0.02, 0.30, up - vEo.y)) * mix(0.62, 1.0, smoothstep(-0.06, 0.12, vEo.y - vLid.y));
        if (vLid.z > 0.5) { irisK = 0.0; c = mix(vec3(0.55, 0.30, 0.25), vec3(0.56, 0.24, 0.19), vLid.z - 1.0); } diffuseColor.rgb = c; }`)
      .replace("#include <clearcoat_normal_fragment_maps>", "#include <clearcoat_normal_fragment_maps>\nclearcoatNormal = normalize(clearcoatNormal + eyeN);")
      .replace("#include <aomap_fragment>", "#include <aomap_fragment>\n{ float k = 1.0 - 0.85 * irisK; reflectedLight.indirectSpecular *= k; clearcoatSpecularIndirect *= 0.6 * k; reflectedLight.directSpecular *= k; }"); // (brown eyes are dark: the whole sky mirrored in them makes them pale glass; the sun's small light stays)
  }; return eye;
}

let tress = null; const strandTile = () => { if (tress) return tress; const [o, w, h] = strands(); tress = new DataTexture(o, w, h, RGBAFormat); tress.magFilter = LinearFilter; tress.minFilter = LinearMipmapLinearFilter; tress.generateMipmaps = true; tress.anisotropy = 8; tress.needsUpdate = true; return tress; };
// (thin hairs fade in the smaller pictures of a texture: their cover is brought back)
const COVER = `{ vec2 z = fwidth(vMapUv) * vec2(1024.0, 512.0); float lod = max(0.0, log2(max(z.x, z.y) + 1e-3)); diffuseColor.a = min(1.0, diffuseColor.a * (1.0 + 0.45 * lod)); }`;
/** Hair: dark hairs whose shine runs across them in a band, each hair a little out of line. */
export function hairMaterial(c) {
  const m = new MeshPhysicalMaterial({ color: c, map: strandTile(), vertexColors: true, roughness: 0.42, anisotropy: 0.85, specularIntensity: 0.5, side: DoubleSide, alphaTest: 0.38 }), u = (m.userData.u = { uWet: { value: 0 } }); // (uWet 0-1: wet hairs lie together, no gaps between them. No alphaToCoverage: seen flat along, on the shoulders, it left pale dots in the hair)
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, u); s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float uWet;").replace("#include <map_fragment>", `vec4 hT = texture2D(map, vMapUv); if (uWet > 0.0) hT.a = mix(hT.a, min(1.0, 2.2 * texture2D(map, vMapUv, 4.0).a), uWet); diffuseColor.a *= hT.a; diffuseColor.rgb *= 0.3 + 1.3 * hT.r; ${COVER}`)
    .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n{ vec3 along = normalize(dFdx(-vViewPosition) * dFdy(vMapUv.x) - dFdy(-vViewPosition) * dFdx(vMapUv.x)); normal = normalize(normal + along * (hT.g - 0.5) * (1.1 - 0.9 * uWet)); }")
    .replace("#include <aomap_fragment>", "#include <aomap_fragment>\nfloat hs = vColor.r > 1.05 ? 0.25 : vColor.r * vColor.r; reflectedLight.directSpecular = vec3(1.0, 0.9, 0.8) * 0.015 * (1.0 - exp(-9.0 * hs * reflectedLight.directSpecular.g)) * (1.0 - 0.4 * uWet); /* (a soft sheen that never gets far above the hair's own dark: cut off at a flat 0.13 whole locks stood white in the sun, like grey hair. Wet hairs lie flat and glint less) */ reflectedLight.indirectSpecular *= hs * 0.8; /* (the sky in it: at 0.2 black hair in the shade was a hole) */ reflectedLight.indirectDiffuse *= 0.7 + 0.6 * min(vColor.r, 1.0);"); };
  return m;
}
export const hairDepth = () => { const m = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: strandTile(), alphaTest: 0.38, side: DoubleSide }); return m; };
