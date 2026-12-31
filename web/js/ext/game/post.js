// Role-play mode (G1.5): the post-processing chain of the WebGL renderer, drawn after the scene into half-float targets.
// Desktop: 4x MSAA with depth resolve, Horizon/GTAO (half resolution) + 2-pass bilateral depth-aware blur, screen-space
// contact shadows, tilt-shift depth of field (the miniature look: sharp around the player, softer in front and far away),
// bloom for the lights at night, colour grading (saturation, a warm/cool balance by the hour, a vignette), then the
// renderer's AgX tone mapping and sRGB. Phones: no AO and no multisampling (the light chain). Labels (layer 1) are drawn
// after it, sharp. All shaders are written here (no addons).
import {
  BufferAttribute, BufferGeometry, Color, DepthTexture, HalfFloatType, LinearFilter, Matrix4, Mesh, NearestFilter, NoBlending, AdditiveBlending,
  OrthographicCamera, ShaderMaterial, UnsignedByteType, UnsignedIntType, Vector2, Vector3, WebGLRenderTarget,
} from "../../vendor/three/three.module.js";
import { SSR } from "./look/sky.js";

const VERT = "varying vec2 vUv; void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }";
// a 4-tap box at the corners of the centre texel ("dual filter" down): a blur that halves the size
const DOWN = `uniform sampler2D src; uniform vec2 px; uniform float thr; varying vec2 vUv;
  vec3 safe3(vec3 v) {
    return vec3(
      v.r >= 0.0 && v.r < 65000.0 ? min(v.r, 8.0) : 0.0,
      v.g >= 0.0 && v.g < 65000.0 ? min(v.g, 8.0) : 0.0,
      v.b >= 0.0 && v.b < 65000.0 ? min(v.b, 8.0) : 0.0
    );
  }
  void main() {
    vec3 c = safe3(texture2D(src, vUv).rgb) * 4.0 + safe3(texture2D(src, vUv - px).rgb) + safe3(texture2D(src, vUv + px).rgb) + safe3(texture2D(src, vUv + vec2(px.x, -px.y)).rgb) + safe3(texture2D(src, vUv - vec2(px.x, -px.y)).rgb);
    c /= 8.0;
    if (thr > 0.0) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(thr, thr * 1.6, l); }
    gl_FragColor = vec4(min(c, vec3(8.0)), 1.0);
  }`;
// a tent up (added onto the next level up)
const UP = `uniform sampler2D src; uniform vec2 px; varying vec2 vUv;
  void main() {
    vec3 c = texture2D(src, vUv + vec2(-px.x, 0.0)).rgb + texture2D(src, vUv + vec2(px.x, 0.0)).rgb + texture2D(src, vUv + vec2(0.0, -px.y)).rgb + texture2D(src, vUv + vec2(0.0, px.y)).rgb;
    gl_FragColor = vec4(c * 0.25, 1.0);
  }`;
// Horizon-based GTAO over resolved view-space depth with interleaved gradient noise
const AO = `uniform sampler2D tDepth; uniform mat4 proj; uniform mat4 projInv; uniform vec3 uSunView; uniform float uSunUp; uniform vec2 res; uniform float radius; uniform float py; varying vec2 vUv;
  vec3 at(vec2 uv) { vec2 z = vec2(textureSize(tDepth, 0)); uv = (floor(clamp(uv, 0.0005, 0.9995) * z - 0.25) + 0.5) / z; float d = texture2D(tDepth, uv).x; /* (the point the depth was drawn for: this pass is smaller than the frame, its pixels lie on the seam of four, and rounding fell now up, now down: stripes across open ground and sea; a quarter of a pixel off the seam it always falls the same way) */ vec4 p = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  // 1 = the point stands over the surface's own plane, 0 = it lies in it: seen at a flat angle one row of pixels is metres
  // wide, a rounded sample leaves the direction it was looked for in, and open ground shaded itself: stripes on fields and sea
  // (z: a pixel's depth may be any of its four samples', so a height counts only past one pixel's size at that distance)
  float above(vec3 s, vec3 N, float z) { return smoothstep(0.03, 0.1, (dot(s, N) - z / (py * res.y)) / max(length(s), 1e-4)); }
  // screen-space contact shadows (about 1 m along the sun), beside the AO so that its blur takes their dither out too
  // (drawn at full size in the last pass, unfiltered, the dither stayed: a dot screen on kerbs, black specks in the grass)
  float contact(vec3 P, vec3 N, float ign) {
    float z = -P.z, slope = smoothstep(-0.05, 0.18, dot(N, uSunView)), cs = 0.0;
    if (uSunUp <= 0.01 || z >= 75.0 || slope <= 0.01) return 1.0;
    for (int i = 0; i < 8; i++) {
      vec3 rp = P + uSunView * (0.95 * (float(i) + 0.35 + 0.65 * ign) / 8.0);
      vec4 cl = proj * vec4(rp, 1.0);
      if (cl.w <= 0.001) break;
      vec2 suv = (cl.xy / cl.w) * 0.5 + 0.5;
      if (suv.x <= 0.0 || suv.x >= 1.0 || suv.y <= 0.0 || suv.y >= 1.0) break;
      vec3 q = at(suv); float sz = -q.z, delta = -rp.z - sz;
      if (delta > 0.025 + 0.003 * sz && delta < 0.16 + 0.018 * sz && above(q - P, N, z) > 0.5) cs = max(cs, 1.0 - float(i) / 8.0);
    }
    return 1.0 - 0.36 * cs * slope * (1.0 - smoothstep(45.0, 75.0, z)) * uSunUp;
  }
  void main() {
    float d0 = texture2D(tDepth, vUv).x;
    if (d0 >= 1.0) { gl_FragColor = vec4(1.0); return; }
    vec3 P = at(vUv);
    vec2 e = 1.0 / res;
    vec3 Px1 = at(vUv + vec2(e.x, 0.0)), Px0 = at(vUv - vec2(e.x, 0.0));
    vec3 Py1 = at(vUv + vec2(0.0, e.y)), Py0 = at(vUv - vec2(0.0, e.y));
    vec3 dPdx = abs(Px1.z - P.z) < abs(P.z - Px0.z) ? (Px1 - P) : (P - Px0);
    vec3 dPdy = abs(Py1.z - P.z) < abs(P.z - Py0.z) ? (Py1 - P) : (P - Py0);
    vec3 N = normalize(cross(dPdx, dPdy));
    vec3 V = normalize(-P);
    if (dot(N, V) < 0.0) N = -N;
    float rpx = clamp(radius * py * 0.5 * res.y / max(-P.z, 0.1), 3.0, 44.0);
    float n1 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float n2 = fract(52.9829189 * fract(dot(gl_FragCoord.xy + vec2(17.0, 31.0), vec2(0.06711056, 0.00583715))));
    float vis = 0.0;
    for (int s = 0; s < 3; s++) {
      float phi = (float(s) + n1) * 1.04719755;
      vec2 dir = vec2(cos(phi), sin(phi));
      float hCos1 = -1.0, hCos2 = -1.0;
      for (int k = 1; k <= 3; k++) {
        float sf = (float(k) - 0.5 + 0.5 * n2) / 3.0;
        vec2 off = dir * (max(sf * sf * rpx, 1.5) * e);
        vec3 s1 = at(vUv + off) - P;
        float d1 = length(s1);
        float f1 = smoothstep(radius * 2.4, radius * 0.35, d1) * above(s1, N, -P.z);
        hCos1 = max(hCos1, mix(-1.0, clamp(dot(s1, V) / max(d1, 1e-4), -1.0, 1.0), f1));
        vec3 s2 = at(vUv - off) - P;
        float d2 = length(s2);
        float f2 = smoothstep(radius * 2.4, radius * 0.35, d2) * above(s2, N, -P.z);
        hCos2 = max(hCos2, mix(-1.0, clamp(dot(s2, V) / max(d2, 1e-4), -1.0, 1.0), f2));
      }
      vec3 sliceDir = vec3(dir, 0.0);
      vec3 orthoDir = sliceDir - dot(sliceDir, V) * V;
      float orthoLen = length(orthoDir);
      vec3 orthoN = orthoLen > 1e-4 ? orthoDir / orthoLen : sliceDir;
      vec3 axis = normalize(cross(sliceDir, V) + vec3(0.0, 0.0, 1e-5));
      vec3 projN = N - axis * dot(N, axis);
      float projLen = length(projN);
      float cosN = projLen > 1e-4 ? clamp(dot(projN, V) / projLen, -1.0, 1.0) : 1.0;
      float signN = dot(orthoN, projN) >= 0.0 ? 1.0 : -1.0;
      float nAngle = signN * acos(cosN);
      float h1 = min(acos(clamp(hCos1, -1.0, 1.0)), nAngle + 1.5707963);
      float h2 = max(-acos(clamp(hCos2, -1.0, 1.0)), nAngle - 1.5707963);
      float sv = 0.25 * (
        (-cos(2.0 * h1 - nAngle) + cos(nAngle) + 2.0 * h1 * sin(nAngle)) +
        (-cos(2.0 * h2 - nAngle) + cos(nAngle) + 2.0 * h2 * sin(nAngle))
      );
      float nv = max(cos(nAngle) + nAngle * sin(nAngle), 1e-4);
      vis += clamp(sv / nv, 0.0, 1.0);
    }
    vis = pow(clamp(vis / 3.0, 0.0, 1.0), 1.15);
    vis = mix(vis, 1.0, smoothstep(180.0, 420.0, -P.z));
    gl_FragColor = vec4(vis, contact(P, N, n1), 1.0, 1.0);
  }`;
// separable bilateral depth-aware blur (prevents dark halos across depth discontinuities)
const AO_BLUR = `uniform sampler2D tAO; uniform sampler2D tDepth; uniform vec2 dir; uniform float near; uniform float far; varying vec2 vUv;
  float viewZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
  void main() {
    float d0 = texture2D(tDepth, vUv).x;
    if (d0 >= 1.0) { gl_FragColor = vec4(1.0); return; }
    float z0 = viewZ(d0), wSum = 0.0; vec2 sum = vec2(0.0);
    float normZ = max(0.18, 0.035 * z0);
    for (int i = -3; i <= 3; i++) {
      vec2 suv = clamp(vUv + dir * float(i), 0.0005, 0.9995);
      float sd = texture2D(tDepth, suv).x;
      float dz = (sd >= 1.0 ? 1e4 : abs(viewZ(sd) - z0)) / normZ;
      float w = exp(-0.18 * float(i * i) - dz * dz * 1.5);
      sum += texture2D(tAO, suv).rg * w;
      wSum += w;
    }
    gl_FragColor = vec4(sum / max(wSum, 1e-4), 1.0, 1.0);
  }`;
const FLAT_AO = 0.94; // (without the AO pass: what it takes from a street's picture on the average, so that the light level is no brighter)
const COMP = `uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tAO; uniform sampler2D tH2; uniform sampler2D tH4; uniform sampler2D tBloom;
  uniform mat4 proj; uniform vec2 res; uniform vec3 uSunView; uniform float uSunUp; uniform float uDusk;
  uniform float useAO; uniform float flatAO; uniform float near; uniform float far; uniform float focus; uniform float dof; uniform float bloom;
  uniform float sat; uniform float punch; uniform vec3 balance; uniform float vignette; uniform float tilt; varying vec2 vUv; uniform mat4 projInv; uniform vec3 skUp;
  float viewZ(float d) { float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
  vec3 safeFin(vec3 v) { return vec3(v.r >= 0.0 && v.r < 65000.0 ? v.r : 0.0, v.g >= 0.0 && v.g < 65000.0 ? v.g : 0.0, v.b >= 0.0 && v.b < 65000.0 ? v.b : 0.0); }
  // the half-size AO at a full-size pixel: its four texels weighed by how near their depth is to the pixel's (plain
  // stretching drew every kerb and silhouette against its own shade as a two-pixel saw)
  vec2 aoAt(float z) {
    vec2 s = vec2(textureSize(tAO, 0)), p = vUv * s - 0.5, f = fract(p), b = floor(p) + 0.5;
    vec2 sum = vec2(0.0); float wSum = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(float(i & 1), float(i >> 1)), uv = (b + o) / s;
      float dz = (viewZ(texture2D(tDepth, uv).x) - z) / (0.012 * z);
      float w = mix(1.0 - f.x, f.x, o.x) * mix(1.0 - f.y, f.y, o.y) * exp(-min(dz * dz, 12.0)) + 1e-6;
      sum += texture2D(tAO, uv).rg * w; wSum += w;
    }
    return sum / wSum;
  }
  float fxLuma(vec3 rgb) { vec3 r = max(rgb, 0.0); return dot(r / (1.0 + r), vec3(0.299, 0.587, 0.114)); }
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    vec2 e = 1.0 / res;
    // high-contrast silhouette FXAA 3.11 edge-span search: tames silhouette aliasing cleanly without blurring street/facade grain
    {
      float lC = fxLuma(c);
      float lN = fxLuma(texture2D(tScene, vUv + vec2(0.0, e.y)).rgb);
      float lS = fxLuma(texture2D(tScene, vUv - vec2(0.0, e.y)).rgb);
      float lE = fxLuma(texture2D(tScene, vUv + vec2(e.x, 0.0)).rgb);
      float lW = fxLuma(texture2D(tScene, vUv - vec2(e.x, 0.0)).rgb);
      float lMin = min(lC, min(min(lN, lS), min(lE, lW)));
      float lMax = max(lC, max(max(lN, lS), max(lE, lW)));
      float lRange = lMax - lMin;
      if (lRange > max(0.06, lMax * 0.14)) {
        float lNW = fxLuma(texture2D(tScene, vUv + vec2(-e.x, e.y)).rgb);
        float lNE = fxLuma(texture2D(tScene, vUv + vec2(e.x, e.y)).rgb);
        float lSW = fxLuma(texture2D(tScene, vUv + vec2(-e.x, -e.y)).rgb);
        float lSE = fxLuma(texture2D(tScene, vUv + vec2(e.x, -e.y)).rgb);
        float lNS = lN + lS, lEW = lE + lW;
        float edgeH = abs(lNW + lNE - 2.0 * lN) + 2.0 * abs(lEW - 2.0 * lC) + abs(lSW + lSE - 2.0 * lS);
        float edgeV = abs(lNW + lSW - 2.0 * lW) + 2.0 * abs(lNS - 2.0 * lC) + abs(lNE + lSE - 2.0 * lE);
        bool isHoriz = edgeH >= edgeV;
        float lP1 = isHoriz ? lN : lE, lP2 = isHoriz ? lS : lW;
        float g1 = abs(lP1 - lC), g2 = abs(lP2 - lC);
        float stepSign = g1 >= g2 ? 1.0 : -1.0;
        vec2 edgeN = isHoriz ? vec2(0.0, stepSign * e.y) : vec2(stepSign * e.x, 0.0);
        vec2 edgeT = isHoriz ? vec2(e.x, 0.0) : vec2(0.0, e.y);
        float lPerp = g1 >= g2 ? lP1 : lP2;
        float lAvgEdge = 0.5 * (lC + lPerp), gradScaled = max(g1, g2) * 0.25;
        vec2 uvMid = vUv + edgeN * 0.5;
        float dNeg = 4.0, dPos = 4.0, endN = 0.0, endP = 0.0;
        bool doneN = false, doneP = false;
        for (int s = 0; s < 4; s++) {
          float sp = s == 0 ? 1.0 : s == 1 ? 1.5 : s == 2 ? 2.0 : 4.0;
          if (!doneN) {
            endN = fxLuma(texture2D(tScene, uvMid - edgeT * sp).rgb) - lAvgEdge;
            doneN = abs(endN) >= gradScaled;
            if (doneN) dNeg = sp;
          }
          if (!doneP) {
            endP = fxLuma(texture2D(tScene, uvMid + edgeT * sp).rgb) - lAvgEdge;
            doneP = abs(endP) >= gradScaled;
            if (doneP) dPos = sp;
          }
        }
        bool isCenterNeg = (lC - lAvgEdge) < 0.0;
        float dMin = min(dNeg, dPos), dSpan = max(dNeg + dPos, 1e-4);
        bool goodSpan = (dNeg <= dPos ? (endN < 0.0) : (endP < 0.0)) != isCenterNeg;
        float spanOffset = goodSpan ? (0.5 - dMin / dSpan) : 0.0;
        float lAvg = (2.0 * (lNS + lEW) + lNW + lNE + lSW + lSE) / 12.0;
        float subpix = smoothstep(0.16, 1.0, clamp(abs(lAvg - lC) / max(lRange, 1e-4), 0.0, 1.0)) * 0.62;
        float finalOff = max(spanOffset, subpix);
        if (finalOff > 0.01) c = mix(c, texture2D(tScene, vUv + edgeN * finalOff).rgb, 0.78);
      }
    }
    float d0 = texture2D(tDepth, vUv).x;
    float z = viewZ(d0);
    if (useAO > 0.5) { vec2 a = aoAt(z); c *= mix(1.0, a.r, useAO) * a.g; } else if (z < far * 0.9) c *= flatAO;
    float flagW = c.r > 1e-4 ? clamp(-2.0 * c.b / c.r, 0.0, 1.0) : 0.0, flagY = smoothstep(0.2, 0.75, c.g / max(c.r, 1e-4)), flagL = c.r / mix(0.7011, 1.0, flagY); // (hero/cape.js marks the flag by a blue below zero)${SSR}
    // tilt-shift: blur by distance from the focus (the player) in depth, and toward the top and bottom of the view
    float coc = max(smoothstep(max(focus * 2.5, 90.0), max(focus * 9.0, 420.0), z), smoothstep(focus * 0.3, focus * 0.1, z) * 0.3);
    coc = max(coc, (smoothstep(0.66, 1.0, vUv.y) * 0.8 + smoothstep(0.08, 0.0, vUv.y) * 0.35) * tilt) * dof;
    c = mix(safeFin(c), safeFin(texture2D(tH2, vUv).rgb), smoothstep(0.08, 0.65, coc));
    c = mix(c, safeFin(texture2D(tH4, vUv).rgb), smoothstep(0.45, 1.0, coc));
    c += safeFin(texture2D(tBloom, vUv).rgb) * bloom;
    // dawn/dusk crepuscular god-rays (radial screen-space scattering, 18 taps with sky depth mask; no noise in where they start: nothing smooths this pass, and every trunk and leaf before a low sun stood in a dot screen)
    if (uSunUp > 0.02 && uDusk > 0.05 && uSunView.z < 0.0) {
      vec4 sunClip = proj * vec4(uSunView * 100.0, 1.0);
      if (sunClip.w > 0.001) {
        vec2 sunUv = (sunClip.xy / sunClip.w) * 0.5 + 0.5;
        float sunDist = length(vUv - sunUv);
        float sunInView = (1.0 - smoothstep(0.05, 0.7, sunDist)) * smoothstep(0.0, 0.25, -uSunView.z);
        if (sunInView > 0.005) {
          vec2 stepUv = (sunUv - vUv) * (0.72 / 18.0);
          vec2 suv = vUv;
          float occ = 0.0;
          float wSum = 0.0;
          float decay = 1.0;
          for (int i = 0; i < 18; i++) { // (18: under 0.2 ms at 1080p on a Mac, within the noise; not measured on a weak card: there this count is the one thing to lower, with 0.72 / 18.0 and the decay, never back to a random start; the light level draws no rays)
            suv += stepUv;
            occ += (texture2D(tDepth, clamp(suv, 0.001, 0.999)).x >= 0.999 ? 1.0 : 0.0) * decay; // (past the frame: its edge's, else the rays end in a seam beside a sun out of the view)
            wSum += decay;
            decay *= 0.917;
          }
          float rayVal = occ / wSum;
          float rayStr = uDusk * smoothstep(0.02, 0.25, uSunUp) * sunInView * 0.42 * min(1.0, 1.3 / toneMappingExposure); // (as strong in the picture however wide the eye is open)
          c += vec3(1.0, 0.68, 0.34) * rayVal * rayStr;
        }
      }
    }
    c = safeFin(c);
    // grading in linear light: saturation, a colour balance by the hour, a soft vignette (tone mapping comes after)
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(l), c, sat), 0.0) * balance;
    // the tone curve turns a bright orange into salmon: what is nearly pure orange or red gives up some of its blue first
    { float w = c.r >= c.g ? smoothstep(0.55, 0.9, (c.r - c.b) / max(c.r, 1e-4)) * smoothstep(0.0, 0.2, (c.g - c.b) / max(c.r, 1e-4)) * punch : 0.0; /* (not at one stroke where green passes blue: a deep red cloth had hard orange patches) */ c *= vec3(1.0, 1.0 - 0.1 * w, 1.0 - 0.6 * w); }
    vec2 q = vUv - 0.5;
    c *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(q, q) * 2.2);
    gl_FragColor = vec4(c, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // AgX hands over a flat, greyed picture to be graded: a mild S-curve (0.4 of the first one, the owner's choice
    // 2026-12-24: the street at noon shimmered in full, 253_look3d_shots) over a slight darkening (black and white stay put,
    // nothing clips, a bright haze stays as bright), then a saturation that spares what is already saturated; in full by
    // day, a third of it at dusk and at night (warm and dark enough already)
    float con = 0.4 * punch * (1.0 - 0.7 * smoothstep(100.0, 400.0, z)); // (a third of it for the far city and the sky: the air's calm; in full, the city shimmered from 200 m up)
    vec3 g = pow(gl_FragColor.rgb, vec3(1.0 + 0.05 * con));
    g = mix(g, g * g * (3.0 - 2.0 * g), 0.85 * con);
    float top = max(g.r, max(g.g, g.b)), chroma = 1.0 - min(g.r, min(g.g, g.b)) / max(top, 0.02); // (by its own brightness: a leaf in the shade is as green as one in the sun, and lost all its blue)
    gl_FragColor.rgb = clamp(mix(vec3(dot(g, vec3(0.2126, 0.7152, 0.0722))), g, 1.0 + 0.25 * punch * (1.0 - chroma)), 0.0, 1.0);
    if (flagW > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, sRGBTransferOETF(vec4(mix(vec3(0.7011, 0.0185, 0.0123), vec3(1.0, 1.0, 0.0), flagY) * min(1.0, 1.08 * (1.0 - exp(-0.68 * flagL * toneMappingExposure - 0.03))), 1.0)).rgb, flagW); // (its own red #DA251D and yellow #FFFF00 in full sun, darker in the shade, never another hue)
  }`;

/** The scene is never drawn at fewer device pixels per CSS pixel than this (or than the look's own ratio when that is
 * lower): 0.72 on a DPR 1 monitor is half its pixels, stretched. */
export const PR_FLOOR = 0.85;
export const sceneRatio = (pr, drs) => Math.max(pr * drs, Math.min(pr, PR_FLOOR));

const microYield = () => new Promise((r) => setTimeout(r, 0));
const compiledCache = new WeakMap(); // renderer -> Set<string> of compiled (material, variant, target) keys

function variantKey(o, m, rtKey) {
  const g = o.geometry?.attributes;
  return `${m?.id ?? "m"}|${rtKey}|${o.isInstancedMesh ? 1 : 0}|${o.isBatchedMesh ? 1 : 0}|${o.isSkinnedMesh ? 1 : 0}|${g?.color ? 1 : 0}|${g?.uv ? 1 : 0}|${g?.normal ? 1 : 0}`;
}

/** Compile visible scene renderables whose (material, geometry-variant, target) hasn't been compiled yet, in time-sliced turns. */
export async function compileSliced(renderer, scene, camera, yieldFn = microYield, cancelled = null, sliceMs = 6) {
  if (!renderer || !scene || !camera) return;
  const hasParallel = !!renderer.extensions?.has?.("KHR_parallel_shader_compile");
  if (typeof renderer.compile === "function" && scene.traverseVisible) {
    let seen = compiledCache.get(renderer);
    if (!seen) compiledCache.set(renderer, (seen = new Set()));
    const rt = renderer.getRenderTarget?.() ?? null;
    const rtKey = rt ? (rt.uuid || "rt") : "screen";
    const objs = [];
    const queued = new Set();
    scene.traverseVisible((o) => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.material) return;
      if (camera.layers && o.layers && !o.layers.test(camera.layers)) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const keys = [];
      for (const m of mats) {
        if (!m) continue;
        const k = variantKey(o, m, rtKey);
        if (!seen.has(k) && !queued.has(k)) keys.push(k);
      }
      if (!keys.length) return;
      for (const k of keys) queued.add(k);
      objs.push([o, keys]);
    });
    if (hasParallel && typeof renderer.compileAsync === "function") {
      const batch = [];
      let sliceCount = 0, t0 = performance.now();
      for (let i = 0; i < objs.length; i++) {
        if (cancelled?.()) return;
        if (sliceCount > 0 && (sliceCount >= 6 || performance.now() - t0 >= sliceMs)) {
          await yieldFn();
          if (cancelled?.()) return;
          renderer.setRenderTarget?.(rt);
          sliceCount = 0;
          t0 = performance.now();
        }
        const [o, keys] = objs[i];
        sliceCount++;
        batch.push(renderer.compileAsync(o, camera, scene).then(() => { for (const k of keys) seen.add(k); }));
      }
      if (batch.length) await Promise.all(batch);
      return;
    }
    let t0 = performance.now();
    for (let i = 0; i < objs.length; i++) {
      if (cancelled?.()) return;
      if (i > 0 && performance.now() - t0 >= sliceMs) {
        await yieldFn();
        if (cancelled?.()) return;
        renderer.setRenderTarget?.(rt);
        t0 = performance.now();
      }
      const [o, keys] = objs[i];
      renderer.compile(o, camera, scene);
      for (const k of keys) seen.add(k);
    }
  } else if (typeof renderer.compileAsync === "function") {
    await renderer.compileAsync(scene, camera);
  }
}

/**
 * The chain for `renderer`. Returns {render(scene, camera, focus, labels), compileAsync(renderer, scene, camera, yieldFn),
 * setSize(w, h), setNight(f), setSun(dir, up), setFx(o), dispose()}; focus = the camera's distance to the player (m),
 * labels = draw layer 1 after the chain.
 */
export function postChain(renderer) {
  const tri = new BufferGeometry();
  tri.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new Mesh(tri), cam = new OrthographicCamera();
  quad.frustumCulled = false;
  const mat = (frag, u, o = {}) => new ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms: u, depthTest: false, depthWrite: false, blending: NoBlending, ...o });
  const rt = (o = {}) => new WebGLRenderTarget(1, 1, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, ...o });
  // 4x MSAA with resolved single-sample depthTexture (gl.blitFramebuffer(..., DEPTH_BUFFER_BIT, NEAREST) via resolveDepthBuffer)
  const maxSamples = renderer.capabilities?.maxSamples ?? 4;
  const sceneRT = rt({ depthBuffer: true, resolveDepthBuffer: true, samples: Math.min(4, maxSamples) });
  sceneRT.depthTexture = new DepthTexture(1, 1, UnsignedIntType);
  sceneRT.depthTexture.minFilter = sceneRT.depthTexture.magFilter = NearestFilter;
  // the frame's alpha is the mirror's weight of water and wet ground (look/sky.js SSR): light added on top (lamp pools, headlights) leaves it alone
  const gl = renderer.getContext?.(), blend = gl?.blendFuncSeparate;
  if (blend) gl.blendFuncSeparate = (a, b, c, d) => blend.call(gl, a, b, c === gl.ONE && d === gl.ONE ? gl.ZERO : c, d);
  const aoRT = rt({ type: UnsignedByteType }), aoRT2 = rt({ type: UnsignedByteType });
  const h2 = rt(), h4 = rt(), b8 = rt(), b16 = rt(), b32 = rt();
  const down = mat(DOWN, { src: { value: null }, px: { value: new Vector2() }, thr: { value: 0 } });
  const up = mat(UP, { src: { value: null }, px: { value: new Vector2() } }, { blending: AdditiveBlending });
  const ao = mat(AO, { tDepth: { value: sceneRT.depthTexture }, projInv: { value: new Matrix4() }, res: { value: new Vector2(1, 1) }, radius: { value: 1.4 }, py: { value: 1 } });
  const aoBlur = mat(AO_BLUR, { tAO: { value: null }, tDepth: { value: sceneRT.depthTexture }, dir: { value: new Vector2() }, near: { value: 0.5 }, far: { value: 1000 } });
  const sunWorld = new Vector3(0.4, 0.8, 0.3);
  let sunSet = false;
  const comp = mat(COMP, {
    tScene: { value: sceneRT.texture }, tDepth: { value: sceneRT.depthTexture }, tAO: { value: aoRT.texture }, tH2: { value: h2.texture }, tH4: { value: h4.texture }, tBloom: { value: b8.texture },
    proj: { value: new Matrix4() }, res: { value: new Vector2(1, 1) }, uSunView: { value: new Vector3(0.4, 0.8, 0.3) }, uSunUp: { value: 1 }, uDusk: { value: 0 },
    useAO: { value: 0.85 }, flatAO: { value: FLAT_AO }, near: { value: 0.5 }, far: { value: 1000 }, focus: { value: 16 }, dof: { value: 1 }, bloom: { value: 0.6 },
    sat: { value: 0.94 }, punch: { value: 1 }, balance: { value: new Color(1.02, 1, 0.97) }, vignette: { value: 0.28 }, tilt: { value: 1 },
    projInv: { value: new Matrix4() }, skUp: { value: new Vector3(0, 1, 0) },
  });
  for (const k of ["proj", "uSunView", "uSunUp"]) ao.uniforms[k] = comp.uniforms[k]; // (one value, both passes)
  const pass = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(quad, cam); };
  const downTo = (src, target, thr = 0) => { down.uniforms.src.value = src.texture; down.uniforms.px.value.set(0.5 / src.width, 0.5 / src.height); down.uniforms.thr.value = thr; pass(down, target); };
  const upTo = (src, target) => { up.uniforms.src.value = src.texture; up.uniforms.px.value.set(1 / src.width, 1 / src.height); const a = renderer.autoClear; renderer.autoClear = false; pass(up, target); renderer.autoClear = a; };
  let thr = 2.05, aoOn = true, bloomK = 1, nf = 0, df = 0, aoW = 1, aoH = 1;
  const tops = new WeakMap(); // scene → itself with its labels alone
  let drsScale = 1, lastSizeW = 0, lastSizeH = 0;
  return {
    target: sceneRT,
    /** The look (look/shade.js): ao on/off, dof strength, tilt = the miniature's top/bottom blur, bloom
     * scale, vignette, samples = the edges' (MSAA). Values left out are kept. */
    setFx({ ao, dof, tilt, bloom, vignette, samples } = {}) {
      if (samples && (samples = Math.min(samples, maxSamples)) !== sceneRT.samples) { sceneRT.samples = samples; sceneRT.dispose(); } // (made anew at the next draw)
      if (ao != null) { aoOn = ao; comp.uniforms.useAO.value = aoOn ? 0.85 : 0; }
      if (dof != null) comp.uniforms.dof.value = dof;
      if (tilt != null) comp.uniforms.tilt.value = tilt;
      if (bloom != null) { bloomK = bloom; this.setNight(nf, df); }
      if (vignette != null) comp.uniforms.vignette.value = vignette;
    },
    setSun(dir, upVal = 1, duskVal = null) {
      if (dir) sunWorld.copy(dir).normalize();
      comp.uniforms.uSunUp.value = upVal;
      if (duskVal != null) comp.uniforms.uDusk.value = duskVal;
      sunSet = true;
    },
    setSize(w, h) {
      if (w > 0 && h > 0) { lastSizeW = w; lastSizeH = h; }
      const pr = sceneRatio(renderer.getPixelRatio(), drsScale), W = Math.max(1, Math.round((lastSizeW || w) * pr)), H = Math.max(1, Math.round((lastSizeH || h) * pr));
      sceneRT.setSize(W, H);
      const s = (k) => [Math.max(1, Math.round(W / k)), Math.max(1, Math.round(H / k))];
      [aoW, aoH] = s(2);
      aoRT.setSize(aoW, aoH); aoRT2.setSize(aoW, aoH); h2.setSize(...s(2)); h4.setSize(...s(4)); b8.setSize(...s(8)); b16.setSize(...s(16)); b32.setSize(...s(32));
      ao.uniforms.res.value.set(aoW, aoH);
      comp.uniforms.res.value.set(W, H);
    },
    /** f = 0 day … 1 night: bloom for the lights, a nearly neutral night balance (black stays black); dusk 0 … 1 (the low sun): warmer and
     * richer. (The night's bloom keeps a high threshold: at 0.75 and × 1.1 every lit window bloomed into a white blob.) */
    setNight(f, dusk = 0) {
      nf = f; df = dusk;
      thr = 2.05 - f * 0.10;
      comp.uniforms.uDusk.value = dusk;
      comp.uniforms.bloom.value = (0.14 + f * 0.36) * bloomK;
      comp.uniforms.balance.value.setRGB(1.03 - f * 0.03 + dusk * 0.03, 1 - f * 0.02, 0.96 + f * 0.03 - dusk * 0.02);
      comp.uniforms.sat.value = 1 - f * 0.02 + dusk * 0.05; // (the surfaces hold their true colours: nothing to make up for)
      comp.uniforms.punch.value = 1 - 0.67 * f; // (a low sun is raking light: its contrast stays)
    },
    /** labels: false none, true all of layer 1, or the list of them. */
    render(scene, camera, focus, labels = true) {
      const bg = scene.background;
      camera.layers.set(0);
      // Force standard WebGL2 multisample FBO + blitFramebuffer(DEPTH_BUFFER_BIT, NEAREST) resolve across GPUs & SwiftShader
      const rp = renderer.properties?.get(sceneRT);
      if (rp) rp.__useRenderToTexture = false;
      renderer.setRenderTarget(sceneRT); renderer.render(scene, camera);
      if (scene.userData?.sun) {
        sunWorld.copy(scene.userData.sun.disc ?? scene.userData.sun.dir);
        comp.uniforms.uSunUp.value = scene.userData.sun.up;
      } else if (!sunSet) {
        const sun = scene.children?.find((c) => c.isSunLight);
        if (sun) sunWorld.copy(sun.position).normalize();
        comp.uniforms.uSunUp.value = 1 - nf;
      }
      comp.uniforms.proj.value.copy(camera.projectionMatrix);
      comp.uniforms.uSunView.value.copy(sunWorld).transformDirection(camera.matrixWorldInverse).normalize();
      if (aoRT && aoOn) {
        ao.uniforms.projInv.value.copy(camera.projectionMatrixInverse); ao.uniforms.py.value = camera.projectionMatrix.elements[5];
        pass(ao, aoRT);
        aoBlur.uniforms.near.value = camera.near; aoBlur.uniforms.far.value = camera.far;
        aoBlur.uniforms.tAO.value = aoRT.texture; aoBlur.uniforms.dir.value.set(1 / aoW, 0);
        pass(aoBlur, aoRT2);
        aoBlur.uniforms.tAO.value = aoRT2.texture; aoBlur.uniforms.dir.value.set(0, 1 / aoH);
        pass(aoBlur, aoRT);
      }
      downTo(sceneRT, h2); downTo(h2, h4); downTo(h4, b8, thr); downTo(b8, b16); downTo(b16, b32);
      upTo(b32, b16); upTo(b16, b8);
      comp.uniforms.near.value = camera.near; comp.uniforms.far.value = camera.far; comp.uniforms.focus.value = Math.max(3, focus);
      comp.uniforms.projInv.value.copy(camera.projectionMatrixInverse); comp.uniforms.skUp.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
      pass(comp, null);
      if (labels) { // the labels, sharp, over the chain (no clear, no sky, no second shadow pass)
        const ac = renderer.autoClear, sm = renderer.shadowMap.autoUpdate;
        renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; scene.background = null;
        camera.layers.set(1); let top = scene; // (over the scene's own fog, lights and all: only those listed, world/settle.js)
        if (labels.length !== undefined) { top = tops.get(scene); if (!top) tops.set(scene, top = Object.create(scene)); top.children = labels; }
        renderer.render(top, camera);
        renderer.autoClear = ac; renderer.shadowMap.autoUpdate = sm; scene.background = bg;
      }
      camera.layers.enableAll();
    },
    async compilePending(r = renderer, scene, camera, yieldFn = microYield, cancelled = null, sliceMs = 6) {
      if (!r || !scene || !camera) return;
      const prevRT = r.getRenderTarget?.() ?? null;
      const prevMask = camera.layers.mask;
      try {
        camera.layers.set(0);
        const rp = r.properties?.get(sceneRT);
        if (rp) rp.__useRenderToTexture = false;
        r.setRenderTarget?.(sceneRT);
        await compileSliced(r, scene, camera, yieldFn, cancelled, sliceMs);
      } finally {
        camera.layers.mask = prevMask;
        r.setRenderTarget?.(prevRT);
      }
    },
    async compileAsync(r = renderer, scene, camera, yieldFn = microYield, cancelled = null) {
      if (!r || !scene || !camera) return;
      const prevRT = r.getRenderTarget?.() ?? null;
      const prevMask = camera.layers.mask;
      const hasParallel = !!r.extensions?.has?.("KHR_parallel_shader_compile");
      try {
        camera.layers.set(0);
        const rp = r.properties?.get(sceneRT);
        if (rp) rp.__useRenderToTexture = false;
        r.setRenderTarget?.(sceneRT);
        await compileSliced(r, scene, camera, yieldFn, cancelled, 6);
        if (cancelled?.()) return;
        down.uniforms.src.value ||= sceneRT.texture;
        up.uniforms.src.value ||= b32.texture;
        aoBlur.uniforms.tAO.value ||= aoRT.texture;
        const passes = [[down, h2], [up, b16], [ao, aoRT], [aoBlur, aoRT2], [comp, null]];
        for (const [m, target] of passes) {
          if (cancelled?.()) return;
          await yieldFn();
          if (cancelled?.()) return;
          quad.material = m;
          r.setRenderTarget?.(target);
          if (hasParallel && typeof r.compileAsync === "function") await r.compileAsync(quad, cam);
          else r.compile?.(quad, cam);
        }
        if (!cancelled?.()) {
          camera.layers.set(1);
          r.setRenderTarget?.(null);
          await compileSliced(r, scene, camera, yieldFn, cancelled, 4);
        }
      } finally {
        camera.layers.mask = prevMask;
        r.setRenderTarget?.(prevRT);
      }
    },
    setDrs(s) {
      const next = Math.max(0.5, Math.min(1, +s || 1));
      if (Math.abs(next - drsScale) < 0.004) return false;
      drsScale = next;
      if (lastSizeW > 0 && lastSizeH > 0) this.setSize(lastSizeW, lastSizeH);
      return true;
    },
    getDrs() { return drsScale; },
    dispose() { if (blend) delete gl.blendFuncSeparate; for (const x of [sceneRT, aoRT, aoRT2, h2, h4, b8, b16, b32, down, up, ao, aoBlur, comp, tri]) x?.dispose(); sceneRT.depthTexture.dispose(); },
  };
}
