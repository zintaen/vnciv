// The far city of the city view (flight.js): every building of a 20 km square as one light box (a ridge on the small ones),
// the streets as strips, the trees as crowns, some vehicles, and the ground under them as one picture
// (pipeline/build/game_far.py writes them), in the game's own scene and light, with a sun shadow of its own (the scene's
// ends 170 m from the camera). Where the real world is in (the scene's square, a street tile), all of it dissolves and
// shows it: gone(square, tile, all). Roofs, walls, crowns and traffic are drawn by each thing's own numbers: illustrative.
import { refetch } from "../../app/refetch.js";
import {
  Box3, BufferAttribute, BufferGeometry, Color, DataTexture, DataUtils, DepthTexture, Group, HalfFloatType, IcosahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, LessEqualCompare, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, MeshLambertMaterial, NearestFilter, OrthographicCamera, PlaneGeometry, RedFormat, Scene, Sphere, Texture, UnsignedIntType, Vector3, Vector4, WebGLRenderTarget,
} from "../../vendor/three/three.module.js";
import { NIGHT } from "./world/materials.js";
import { kitInfo } from "./assets.js";
import { footprint } from "./landmarks.js";
import { SIX, areaIn, openBlock } from "./fararea.js";
import { classesIn } from "./country.js";
import { startArea } from "./detail/spawn.js"; // (none: laid out here, between the frames)

const LIFT = 1; // m over the country layer, which itself lies 0.4 m under the scene (its water and lawns are covered until this dissolves)
const NEAR = 2600, FEW = 0.22; // m: every box of a tile up to NEAR from the camera, then fewer with the distance, FEW at least
const LEAF = 1500, LEAF_FEW = 0.12; // … and its trees
const SHADOW = 4096; // px a side of the sun's shadow, laid over what the camera sees
const CARS = 9000; // vehicles in the area, on its wider streets
const HASH = "float fcH(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }";
// how far a point (root metres: x east, z south) has dissolved: its tile's, or the scene square's when it lies in it
const GONE = `uniform mat4 uInv; uniform sampler2D uTiles; uniform vec4 uArea; uniform float uHalf; uniform float uBuilt; uniform float uSquare; uniform float uAll; uniform sampler2D uLand; varying float vGone;
float fcLa(ivec2 i) { return texelFetch(uLand, clamp(i, ivec2(0), textureSize(uLand, 0) - 1), 0).r; }
float fcLand(vec2 xz) { vec2 q = (xz - uArea.xy) / uArea.z * float(textureSize(uLand, 0).x) - 0.5, f = fract(q); ivec2 i = ivec2(floor(q)); float b = fcLa(i + ivec2(1, 0)), c = fcLa(i + ivec2(0, 1));
  if (f.x + f.y < 1.0) { float a = fcLa(i); return a + f.x * (b - a) + f.y * (c - a); } float d = fcLa(i + 1); return d + (1.0 - f.x) * (c - d) + (1.0 - f.y) * (b - d); }
float fcGone(vec3 w) { vec3 r = (uInv * vec4(w, 1.0)).xyz; float g = texture2D(uTiles, (r.xz - uArea.xy) / uArea.z).r;
  if (max(abs(w.x), abs(w.z)) < uHalf && length(w.xz) < uBuilt) g = uSquare; return max(g, uAll); }`; // (fcLand: root metres → how high the ground lies there AS DRAWN, on the triangles of the "far ground" below, whose corners are the heights' own cells. On a net of its own it lay over 1 km of Hạ Long's bridges and an eighth of all streets on slopes)
const DROP = "if (vGone > fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))))) discard;";
// the sun's shadow (4 smoothed taps), the sky seen in glass and water, a colour as the eye gives it (sRGB)
const LOOK = `varying vec3 vW; uniform highp sampler2DShadow uShade; uniform mat4 uShadeM; uniform vec3 uTop; uniform vec3 uHor; uniform vec3 uSunD; uniform vec3 uSunC; uniform float uTime;
float fcShade(vec3 w) { vec3 s = (uShadeM * vec4(w, 1.0)).xyz; if (any(lessThan(s, vec3(0.0))) || any(greaterThan(s, vec3(1.0)))) return 1.0;
  float o = 0.7 / ${SHADOW}.0; float l = 0.25 * (texture(uShade, s + vec3(o, o * 0.4, 0.0)) + texture(uShade, s + vec3(-o, -o * 0.4, 0.0)) + texture(uShade, s + vec3(-o * 0.4, o, 0.0)) + texture(uShade, s + vec3(o * 0.4, -o, 0.0)));
  vec2 e = abs(s.xy - 0.5); return mix(l, 1.0, smoothstep(0.44, 0.5, max(e.x, e.y))); }
vec3 fcSky(vec3 d) { return mix(uHor, uTop, smoothstep(0.0, 0.55, d.y)) + uSunC * (pow(max(dot(d, uSunD), 0.0), 90.0) * 1.6 + pow(max(dot(d, uSunD), 0.0), 8.0) * 0.12); }
vec3 fcC(float r, float g, float b) { vec3 c = vec3(r, g, b); return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878); }`;

// a building: its long side along x; r (vRnd) its own numbers; a ridge on small and long low ones, a block of joined houses
// (one footprint, machine-detected) shows its plots
const BOX_V = `attribute vec2 aP; attribute vec4 aB; varying vec3 vBox; varying vec4 vRnd; varying vec3 vSize; varying float vRow; varying float vFace; uniform vec4 uSites[12]; ${HASH}`;
const BOX_N = `float fcT = step(aB.x, aB.y) * 0.5; vec3 fcS = vec3(max(aB.x, aB.y), aB.w * aB.w * 500.0, min(aB.x, aB.y)); fcS.xz = fcS.xz * fcS.xz * 300.0 + 0.5; fcS.y += 0.4 + 0.09 * sqrt(fcS.y); /* (over the real roof until it dissolves: the height is stored in steps of that) */
vec2 fcA = vec2(cos((aB.z + fcT) * PI), sin((aB.z + fcT) * PI)); vRnd = vec4(fcH(aP * 1.7), fcH(aP.yx * 2.3 + 7.0), fcH(aP * 3.1 + 19.0), fcH(aP + 41.0));
float fcArea = fcS.x * fcS.z; vRow = step(230.0, fcArea) * step(fcArea, 4200.0) * step(fcS.y, 19.0) * step(vRnd.w, 0.72);
float fcR = (1.0 - vRow) * step(fcS.y, 15.0) * step(fcS.z, 45.0) * step(vRnd.x, fcArea > 500.0 ? 0.85 : 0.62) * min(fcS.z * 0.17, 4.5);
vec3 fcM = abs(normal.z) > 0.5 && normal.y > 0.5 ? normalize(vec3(0.0, fcS.z * 0.5, sign(normal.z) * fcR)) : normal;
vec3 objectNormal = vec3(fcM.x * fcA.x + fcM.z * fcA.y, fcM.y, fcM.z * fcA.x - fcM.x * fcA.y);`;
const BOX_P = `vec3 fcP = vec3(position.x * fcS.x, min(position.y, 1.0) * fcS.y + max(position.y - 1.0, 0.0) * fcR, position.z * fcS.z);
for (int i = 0; i < 12; i++) if (distance((modelMatrix * vec4(aP.x, 0.0, -aP.y, 1.0)).xz, uSites[i].xy) < uSites[i].z) fcP *= 0.0; // (the scene's own model stands there)
vec3 transformed = vec3(aP.x + fcP.x * fcA.x + fcP.z * fcA.y, fcP.y, -aP.y + fcP.z * fcA.x - fcP.x * fcA.y);
transformed.y += fcLand((uInv * modelMatrix * vec4(aP.x, 0.0, -aP.y, 1.0)).xz);
vBox = fcP; vSize = fcS; vFace = normal.y > 0.5 ? (fcR > 0.0 ? 3.0 : 2.0) : abs(normal.x) > 0.5 ? 1.0 : 0.0; vGone = clamp(fcGone((modelMatrix * vec4(aP.x, 0.0, -aP.y, 1.0)).xyz) * 3.5 - 2.5 * vRnd.w, 0.0, 1.0); /* (one after the other, each in a short moment: never the whole city as grain) */
transformed.y += 1.5 * smoothstep(0.0, 0.3, vGone);  /* (clear of the real roof at its height while both show) */`;
const BOX_FP = `uniform float uBlue; varying vec3 vBox; varying vec4 vRnd; varying vec3 vSize; varying float vRow; varying float vFace;
vec3 fcSheet(float r, float s) { vec3 c = r < 0.14 ? fcC(0.56, 0.56, 0.55) : r < 0.38 ? fcC(0.47, 0.31, 0.23) : r < 0.50 ? fcC(0.41, 0.43, 0.45) : r < 0.70 ? fcC(0.62, 0.28, 0.18) : r < 0.82 ? fcC(0.24, 0.40, 0.56) : r < 0.91 ? fcC(0.24, 0.43, 0.34) : r < 0.95 ? fcC(0.72, 0.72, 0.70) : fcC(0.68, 0.38, 0.22); return c * (0.72 + 0.5 * s); }
vec3 fcWall(float r) { return r < 0.24 ? fcC(0.86, 0.80, 0.66) : r < 0.44 ? fcC(0.88, 0.87, 0.84) : r < 0.56 ? fcC(0.80, 0.70, 0.52) : r < 0.68 ? fcC(0.66, 0.66, 0.64) : r < 0.77 ? fcC(0.67, 0.76, 0.76) : r < 0.86 ? fcC(0.82, 0.66, 0.55) : r < 0.93 ? fcC(0.64, 0.72, 0.60) : fcC(0.56, 0.47, 0.42); }
vec3 fcGlass(vec3 c) { return mix(c, vec3(dot(c, vec3(0.3, 0.5, 0.2))), 0.55) * vec3(0.94, 1.0, 1.02); }
float fcIn(vec2 q, vec2 a, vec2 b, float w) { vec2 l = smoothstep(a - w, a + w, q) * (1.0 - smoothstep(b - w, b + w, q)); return l.x * l.y; }`;
const BOX_F = `vec3 fcX; float r0 = vRnd.x, tall = smoothstep(34.0, 60.0, vSize.y), px = max(length(fwidth(vBox)), 0.001); vec3 fcE = vec3(0.0);
vec2 plot = floor(vec2(vBox.x / 4.6, vBox.z / max(9.0, vSize.z / max(1.0, floor(vSize.z / 13.0))) + 0.5)); vec4 pr = mix(vRnd, vec4(fcH(plot + vRnd.xy * 57.0), fcH(plot * 1.7 + vRnd.zw * 31.0), fcH(plot + 3.0 + vRnd.yz * 77.0), fcH(plot * 2.3 + vRnd.x * 19.0)), vRow);
if (vFace > 1.5) { // the roof
  vec2 size = mix(vSize.xz, vec2(4.6, 13.0), vRow), q = mix(vBox.xz + vSize.xz * 0.5, vec2(fract(vBox.x / 4.6) * 4.6, fract(vBox.z / 13.0 + 0.5) * 13.0), vRow);
  float flatR = vFace > 2.5 ? 0.0 : step(mix(0.45, 0.6, vRow), pr.w) + step(24.0, vSize.y), w = px * 0.7; flatR = min(flatR, 1.0); // (a flat roof is as often under sheets as bare)
  fcX = fcSheet(pr.y, pr.z);
  fcX *= 1.0 - 0.22 * smoothstep(0.6, 0.2, px) * step(0.5, fract(vBox.x * 0.9)); // (the sheets' ribs, rows of tiles)
  vec3 deck = mix(fcC(0.42, 0.42, 0.41), fcC(0.62, 0.62, 0.60), pr.y) * (0.75 + 0.35 * pr.z);
  float edge = min(min(q.x, size.x - q.x), min(q.y, size.y - q.y));
  deck *= mix(1.0, 0.72, smoothstep(1.5, 0.35, edge) * smoothstep(1.6, 0.5, px)); deck = mix(deck, fcC(0.80, 0.79, 0.76), smoothstep(0.32 + w, 0.32 - w, edge));
  vec2 st = vec2(min(2.8, size.x * 0.55), 4.2), so = vec2(pr.x > 0.5 ? 0.3 : size.x - st.x - 0.3, pr.y * (size.y - st.y) * 0.8);
  deck *= 1.0 - 0.5 * fcIn(q, so + vec2(0.9, 0.8), so + st + vec2(1.4, 1.2), w); deck = mix(deck, fcSheet(pr.z, 0.7), fcIn(q, so, so + st, w)); // the stair head, its shadow
  vec2 ta = vec2(fract(pr.x * 7.1) * max(size.x - 2.0, 0.1) + 1.0, fract(pr.y * 5.3) * max(size.y - 2.0, 0.1) + 1.0);
  deck *= 1.0 - 0.5 * smoothstep(0.9 + w, 0.9 - w, distance(q, ta + 0.5)); deck = mix(deck, fcC(0.88, 0.90, 0.92), smoothstep(0.75 + w, 0.75 - w, distance(q, ta)) * step(0.3, pr.w)); // the water tank
  if (pr.z > 0.82) deck = mix(deck, fcC(0.30, 0.42, 0.20), fcIn(q, size * vec2(0.1, 0.55), size * vec2(0.9, 0.95), w) * 0.8); // plants on the terrace
  float plant = max(tall, step(900.0, vSize.x * vSize.z)); if (plant > 0.0) { vec2 g = fract(q / vec2(5.0, 4.0)); deck = mix(deck, deck * mix(0.55, 1.3, step(0.45, fcH(floor(q / vec2(5.0, 4.0)) + pr.xy * 9.0))), fcIn(g, vec2(0.15), vec2(0.8), 0.05) * step(2.5, edge) * plant); } // plant rooms
  fcX = mix(fcX, deck, flatR);
  fcX *= 0.86 + 0.28 * fcH(floor(vBox.xz * 0.6) + pr.xy * 40.0) * smoothstep(3.0, 0.8, px); // stains
  fcX *= mix(1.0, 0.45 + 0.55 * smoothstep(0.1, 0.35, abs(q.x - size.x * 0.5) < size.x * 0.5 - 0.15 ? 1.0 : 0.0), vRow * smoothstep(1.4, 0.5, px));
} else { // a wall
  float u = vFace > 0.5 ? vBox.z : vBox.x, wide = vFace > 0.5 ? vSize.z : vSize.x; if (vFace > 0.5) pr = vRnd;
  vec2 bay = mix(vec2(vRow > 0.5 && vFace < 0.5 ? 2.3 : 2.6, 3.4), vec2(1.5, 3.8), tall), cell = vec2(u / bay.x, vBox.y / bay.y), f; float fine = max(fwidth(cell.x), fwidth(cell.y)), lv = exp2(clamp(ceil(log2(fine / 0.4)), 0.0, 2.0 + tall)); cell /= lv; f = fract(cell); float sharp = 1.0 - smoothstep(0.4, 1.0, fine / lv); // (far off, 2, 4 … floors to a row: a tower keeps its grid)
  float glass = step(vRnd.y, 0.62) * tall, wn = fcH(floor(cell) + vRnd.xy * 91.0);
  vec3 wall = fcWall(pr.x) * (0.78 + 0.3 * pr.z); wall *= 1.0 - 0.25 * smoothstep(0.35, 0.0, vBox.y / vSize.y) - 0.12 * fcH(floor(vec2(u * 0.7, vBox.y * 0.35)) + vRnd.zw * 17.0); // (rain streaks)
  float win = fcIn(f, vec2(0.2, 0.24), vec2(0.8, 0.82), 0.04) * (0.55 + 0.45 * step(0.25, wn));
  vec3 day = reflect(normalize(vW - cameraPosition), normalize(vNormalW)); vec3 pane = fcC(0.13, 0.17, 0.20) + fcSky(normalize(vec3(day.x, abs(day.y) + 0.05, day.z))) * 0.22;
  vec3 solid = mix(wall, pane, mix(0.34, win, sharp));
  float slab = smoothstep(0.0, 0.05, f.y) * smoothstep(0.16, 0.11, f.y); solid = mix(solid, wall * 1.12, slab * sharp * 0.6);
  float shop = smoothstep(4.0, 3.7, vBox.y) * (1.0 - tall) * step(0.35, pr.y); solid = mix(solid, mix(fcC(0.16, 0.15, 0.15), fcSheet(fract(pr.y * 13.0), 0.9) * 1.2, smoothstep(2.9, 3.1, vBox.y)), shop * 0.85); // shop fronts and their signs
  vec3 curtain = mix(fcC(0.20, 0.27, 0.31), fcC(0.36, 0.38, 0.37), vRnd.z) * 0.7 + fcGlass(fcSky(normalize(vec3(day.x, abs(day.y) + 0.02, day.z)))) * (0.30 + 0.4 * pow(1.0 - abs(dot(normalize(vW - cameraPosition), normalize(vNormalW))), 3.0)) * (0.8 + 0.35 * wn * sharp + 0.17 * (1.0 - sharp));
  curtain *= 1.0 - 0.45 * sharp * max(smoothstep(0.1, 0.03, f.x), smoothstep(0.2, 0.12, f.y));
  fcX = mix(solid, curtain, glass);
  fcX *= mix(0.55, 1.0, smoothstep(0.0, 9.0, vBox.y)); // the street's own dark between the houses
  fcLit = uLamps * mix(0.32 * uWindows * 0.5, win * step(1.0 - uWindows * 0.5, wn), sharp) * (0.35 + vRnd.w); float fcT = fcH(floor(cell) + vRnd.zw * 57.0); if (fcT > 0.55) fcTone = mix(fcTone, fcT < 0.85 ? vec3(1.0, 0.86, 0.66) : vec3(0.74, 0.87, 1.0), sharp);
}
fcX = mix(fcX, fcC(0.72, 0.69, 0.64) * (0.8 + 0.4 * dot(fcX, vec3(0.3, 0.59, 0.11))), 0.85 * uBlue); // (on the way down from the map: the plain blocks it has just shown, till the real ones stand there)
diffuseColor.rgb = fcX;`;
const GROUND_F = `vec3 k = texture2D(uMask, vUvG).rgb; vec2 q = vPosG * 0.045; float n = fcN(q) * 0.55 + fcN(q * 3.7) * 0.3 + fcN(q * 11.0) * 0.15, big = fcN(q * 0.07);
vec3 fcX = mix(fcC(0.47, 0.43, 0.37), fcC(0.36, 0.37, 0.29), n); fcX *= 0.85 + 0.3 * big;
vec3 leaf = mix(mix(fcC(0.24, 0.31, 0.15), fcC(0.39, 0.42, 0.22), n), mix(fcC(0.33, 0.38, 0.18), fcC(0.43, 0.47, 0.25), n), smoothstep(0.35, 0.75, big));
leaf *= uLeafT; // (on the way down from the map: the shade of its woods at first, the true one as the ground comes near: flight.js asMap)
fcX = mix(fcX, mix(fcC(0.69, 0.69, 0.58), fcC(0.74, 0.73, 0.69), n), uBlue); // (from the map: the yards and open ground of the street squares, detail/groundpaint.js, till they stand there)
fcX = mix(fcX, leaf, smoothstep(0.1, 0.6, k.g));
fcX = mix(fcX, fcC(0.33, 0.33, 0.33), smoothstep(0.08, 0.7, k.r) * 0.75); float wet = smoothstep(0.35, 0.65, k.b), sand = wet * smoothstep(0.35, 0.65, k.g); wet -= sand; fcX = mix(fcX, fcC(0.86, 0.80, 0.65) * (0.92 + 0.16 * n), sand); // (sand: game_far.py)
fcLit = uLamps * smoothstep(0.1, 0.7, k.r) * 0.16 * (1.0 - wet);
fcWet = wet; diffuseColor.rgb = mix(fcX, mix(fcC(0.30, 0.32, 0.25), mix(fcC(0.26, 0.48, 0.51), fcC(0.27, 0.56, 0.78), uSea) * uWaterT, uBlue), wet);`; // (uBlue: the map's river, in a flight from the map: its very blue at first)
// water: the river's own brown green, the sky by the angle it is seen at, the sun on its ripples; it stays over
// the game's turquoise water (world/materials.js WATER) until the whole layer goes
const WATER_F = `if (fcWet > 0.01) { vec3 v = normalize(vW - cameraPosition); vec2 p = vPosG * 0.05 + uTime * vec2(0.05, 0.03); float far = clamp(distance(vW, cameraPosition) / 5000.0, 0.0, 1.0);
  vec2 g = vec2(fcN(p * 1.9) - fcN(p * 1.9 + 5.3), fcN(p * 1.7 + 9.1) - fcN(p * 1.7 + 17.0)) * mix(0.22, 0.07, far) + (vec2(fcN(p * 0.13), fcN(p * 0.13 + 31.0)) - 0.5) * 0.06; vec3 nn = normalize(vec3(g.x, 1.0, g.y)), d = reflect(v, nn); d.y = abs(d.y);
  float fr = 0.04 + 0.5 * pow(1.0 - max(dot(-v, nn), 0.0), 3.2); vec3 sky = mix(uHor, uTop, smoothstep(0.0, 0.5, d.y));
  float sh = mix(0.6, 1.0, fcSun); outgoingLight = mix(outgoingLight * 0.9, sky, fr * (1.0 - uBlue)) * mix(sh, 1.0, uBlue) + (1.0 - uBlue) * uSunC * (pow(max(dot(d, uSunD), 0.0), mix(300.0, 140.0, far)) * 1.5 + pow(max(dot(d, uSunD), 0.0), 14.0) * 0.06) * fcSun * fcWet; }`;
// a street: x along it (0 … 1), z across (−½ … ½); its footpaths are the same strip, wider and lower
const WAY_V = `attribute vec4 aW; attribute vec4 aZ; uniform float uPave; varying vec4 vWay;`;
const WAY_P = `vec2 fcD = aW.zw - aW.xy; float fcL = max(length(fcD), 0.01), fcB = aZ.x * 63.75, fcH0 = max(aZ.z, aZ.w); fcD /= fcL; bool fcOn = uPave < 0.5 || (fcB > 7.5 && fcH0 == 0.0);
float fcW = fcOn ? fcB + uPave * 4.2 : 0.0, fcU = position.x * fcL + (position.x - 0.5) * (fcH0 > 0.0 ? 0.6 : fcB * 0.5); vec2 fcQ = aW.xy + fcD * fcU + vec2(-fcD.y, fcD.x) * position.z * fcW;
vec3 transformed = vec3(fcQ.x, mix(aZ.z, aZ.w, position.x) * 63.75 + (uPave > 0.5 ? 0.12 : 0.3) + fcB * 0.004, -fcQ.y); transformed.y += fcLand((uInv * modelMatrix * vec4(transformed, 1.0)).xz);
vWay = vec4(fcU, position.z * fcW, fcB, floor(aZ.y * 255.0 + 0.5)); vGone = fcGone((modelMatrix * vec4(transformed, 1.0)).xyz);`;
const WAY_F = `float lanes = mod(vWay.w, 16.0), one = step(16.0, vWay.w), a = abs(vWay.y), w = max(fwidth(vWay.y), 0.001), near = smoothstep(1.1, 0.35, w); vec3 fcX = fcC(0.36, 0.36, 0.37) * (0.86 + 0.2 * fcH(floor(vWay.xy * 0.4)));
if (uPave > 0.5) fcX = fcC(0.62, 0.59, 0.55) * (0.85 + 0.2 * fcH(floor(vWay.xy)));
else if (lanes > 0.0 && vWay.z > 7.5) { float lw = 3.4, c = one > 0.5 ? abs(fract(vWay.y / lw + 0.5 + 0.5 * mod(floor(vWay.z / lw), 2.0)) - 0.5) * lw : a, dash = one > 0.5 ? step(fract(vWay.x / 9.0), 0.45) : 1.0;
  fcX = mix(fcX, one > 0.5 ? fcC(0.85, 0.85, 0.83) : fcC(0.85, 0.72, 0.35), smoothstep(0.12 + w, 0.12, c) * dash * near * step(a, vWay.z * 0.5 - 1.0));
  if (one < 0.5 && vWay.z > 13.0) fcX = mix(fcX, fcC(0.85, 0.85, 0.83), smoothstep(0.1 + w, 0.1, abs(a - vWay.z * 0.25)) * step(fract(vWay.x / 9.0), 0.45) * near);
  fcX = mix(fcX, fcC(0.80, 0.80, 0.78), smoothstep(0.1 + w, 0.1, abs(a - vWay.z * 0.5 + 0.5)) * near * 0.8); }
fcLit = uLamps * step(7.5, vWay.z) * (0.10 + 0.5 * exp(-pow((fract(vWay.x / 32.0) - 0.5) * 7.0, 2.0))); diffuseColor.rgb = fcX;`;
const LEAF_V = `attribute vec2 aP; attribute vec2 aB; uniform float uGrow; varying vec3 vLeaf; ${HASH}`;
const LEAF_P = `float fcR = aB.x * 10.2 * uGrow, fcY = aB.y * 25.5, fcK = fcH(aP * 1.3); vec3 transformed = vec3(aP.x, max(fcY - fcR * 0.9, fcR * 0.75), -aP.y) + position * fcR * vec3(1.0, 0.85, 1.0) * (0.85 + 0.3 * fcH(position.xz * 7.0 + aP));
transformed.y += fcLand((uInv * modelMatrix * vec4(aP.x, 0.0, -aP.y, 1.0)).xz); vLeaf = vec3(fcK, position.y, fcH(aP + 5.0)); vGone = fcGone((modelMatrix * vec4(aP.x, 0.0, -aP.y, 1.0)).xyz);`;
const LEAF_F = `diffuseColor.rgb = mix(mix(fcC(0.22, 0.31, 0.13), fcC(0.37, 0.43, 0.19), vLeaf.x), fcC(0.46, 0.45, 0.22), step(0.9, vLeaf.z) * 0.6) * mix(0.5, 1.15, smoothstep(-0.7, 0.8, vLeaf.y));`;
// a vehicle runs along its piece of street, on the right of it, and shrinks away at the ends
const CAR_V = `attribute vec4 aW; attribute vec4 aZ; attribute vec4 aC; uniform float uTime; uniform float uBig; varying vec3 vCar;`;
const CAR_P = `vec2 fcD = aW.zw - aW.xy; float fcL = max(length(fcD), 1.0); fcD /= fcL; float fcG = fract(aC.x + uTime * abs(aC.y) / fcL), fcU = fcG; bool fcBack = aC.y < 0.0; if (fcBack) fcU = 1.0 - fcU;
float fcK = uBig * smoothstep(0.0, 9.0, min(fcG, 1.0 - fcG) * fcL); vec3 fcS = (aC.w < 0.55 ? vec3(4.4, 1.5, 1.8) : aC.w < 0.9 ? vec3(2.0, 1.5, 0.8) : vec3(9.5, 3.0, 2.5)) * fcK; vec3 fcP = (position + vec3(0.0, 0.5, 0.0)) * fcS;
vec2 fcQ = aW.xy + fcD * (fcU * fcL + fcP.x) + vec2(-fcD.y, fcD.x) * (aC.z + fcP.z); vec3 transformed = vec3(fcQ.x, mix(aZ.z, aZ.w, fcU) * 63.75 + 0.5 + fcP.y, -fcQ.y); transformed.y += fcLand((uInv * modelMatrix * vec4(transformed, 1.0)).xz);
vCar = vec3(fract(aC.w * 97.0), fcBack ? -position.x : position.x, position.y); vGone = fcGone((modelMatrix * vec4(transformed, 1.0)).xyz);`;
const CAR_N = `vec2 fcE = normalize(aW.zw - aW.xy + 0.001); vec3 objectNormal = vec3(normal.x * fcE.x - normal.z * fcE.y, normal.y, -(normal.x * fcE.y + normal.z * fcE.x));`;
const CAR_F = `float c = vCar.x; vec3 fcX = c < 0.36 ? fcC(0.88, 0.88, 0.87) : c < 0.55 ? fcC(0.14, 0.14, 0.15) : c < 0.68 ? fcC(0.60, 0.61, 0.63) : c < 0.78 ? fcC(0.72, 0.14, 0.12) : c < 0.88 ? fcC(0.15, 0.48, 0.36) : c < 0.95 ? fcC(0.92, 0.72, 0.16) : fcC(0.18, 0.32, 0.60);
diffuseColor.rgb = fcX; fcLit = uLamps * smoothstep(0.3, 0.5, abs(vCar.y)) * 1.6;`;

/** One building: walls, eaves at y = 1, a ridge along x at y = 2 (the shader gives it its height, or none). */
function house() {
  const P = [], N = [], quad = (n, ...c) => { for (const i of [0, 1, 2, 0, 2, 3]) { P.push(...c[i % c.length]); N.push(...n); } }, tri = (n, ...c) => { for (const q of c) { P.push(...q); N.push(...n); } }, h = 0.5;
  quad([0, 0, 1], [-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]); quad([0, 0, -1], [h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]);
  quad([1, 0, 0], [h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, h]); quad([-1, 0, 0], [-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, -h]);
  tri([1, 0, 0], [h, 1, h], [h, 1, -h], [h, 2, 0]); tri([-1, 0, 0], [-h, 1, -h], [-h, 1, h], [-h, 2, 0]);
  quad([0, 1, 1], [-h, 1, h], [h, 1, h], [h, 2, 0], [-h, 2, 0]); quad([0, 1, -1], [h, 1, -h], [-h, 1, -h], [-h, 2, 0], [h, 2, 0]);
  return { position: new BufferAttribute(new Float32Array(P), 3), normal: new BufferAttribute(new Float32Array(N), 3) };
}
/** n vehicles on the pieces of street that carry traffic, by their length and lanes → the instance attributes. */
export function traffic(W, Z, n, rnd = Math.random) {
  const at = [];
  let sum = 0;
  for (let i = 0; i < Z.length / 4; i++) {
    const lanes = Z[4 * i + 1] % 16, L = Math.hypot(W[4 * i + 2] - W[4 * i], W[4 * i + 3] - W[4 * i + 1]) / 2;
    if (lanes && L > 45) at.push([(sum += L * lanes), i]);
  }
  n = at.length ? n : 0;
  const w = new Float32Array(4 * n), z = new Uint8Array(4 * n), c = new Float32Array(4 * n);
  for (let k = 0; k < n; k++) {
    const v = rnd() * sum;
    let a = 0, b = at.length - 1;
    while (a < b) { const m = (a + b) >> 1; if (at[m][0] < v) a = m + 1; else b = m; }
    const i = at[a][1], wide = Z[4 * i] / 4, one = Z[4 * i + 1] >= 16, off = one ? (rnd() - 0.5) * (wide - 3) : (rnd() < 0.5 ? -1 : 1) * (1.6 + rnd() * Math.max(0, wide / 2 - 3.2)), T = rnd();
    for (let j = 0; j < 4; j++) { w[4 * k + j] = W[4 * i + j] / 2; z[4 * k + j] = Z[4 * i + j]; }
    c.set([rnd(), (T < 0.9 ? 8 : 6) * (0.7 + rnd() * 0.6) * (one || off < 0 ? 1 : -1), off, T], 4 * k); // (phase, m/s, metres left of the piece, kind: it keeps to the right of its way)
  }
  return { w, z, c, n };
}

/** The blocks (3.2 km, pipeline/build/game_fartiles.py) of the area round map point (x, y) as they lie in the archive, asked for once: as
 *  soon as the map rests there (ext/twofive/seam.js). → Promise {man, bx, by, blocks: [ArrayBuffer | null by rows]} */
let raw = null, arc = null;
const areaOf = (x, y) => [Math.round(x / 16) - SIX / 2, Math.round(y / 16) - SIX / 2];
export function farBytes(x, y) {
  const [bx, by] = areaOf(x, y), key = `${bx},${by}`;
  if (raw?.key === key) return raw.p;
  arc ??= Promise.all([refetch(new URL("data/game/far.json", document.baseURI)).then((r) => { if (!r.ok) throw new Error(`far.json ${r.status}`); return r.json(); }), import("./detail/archive.js"), import("../h3/pmtiles.js")]).then(([man, A, { openArchive }]) => {
    const u = A.archiveUrl(man);
    return { man, file: openArchive(async (o, n) => { const r = await refetch(u, { headers: { Range: `bytes=${o}-${o + n - 1}` }, cache: "no-store" }); if (r.status !== 206) { r.body?.cancel?.(); throw new Error(`far city: HTTP ${r.status}`); } return r.arrayBuffer(); }) };
  });
  arc.catch(() => { arc = null; });
  const p = arc.then(async ({ man, file }) => ({ man, bx, by, blocks: await Promise.all(Array.from({ length: SIX * SIX }, (_, i) => file.tile(man.z, bx + (i % SIX), by + Math.floor(i / SIX)))) }));
  p.catch(() => { if (raw?.p === p) raw = null; });
  raw = { key, p }; return p;
}
/** The blocks laid side by side as one area → [doc, boxes, ways, trees, picture], ready for createFarCity. */
let asked = null;
const inWorker = (q) => new Promise((ok, no) => {
  const w = startArea(), end = (f, v) => { w.terminate(); f(v); };
  w.onmessage = ({ data: d }) => (d.error ? end(no, new Error(d.error)) : end(ok, d.area)); w.onerror = (e) => end(no, new Error(`far city's worker: ${e.message}`));
  w.postMessage(q); // (the blocks are kept here: farNames reads them)
});
export function farFiles(x, y) {
  const key = areaOf(x, y).join();
  if (asked?.key === key) return asked.p;
  const p = farBytes(x, y).then(async (q) => ({ ...q, cls: await classesIn(q.bx * 16, q.by * 16, SIX * 16).catch(() => null), isles: await import("./detail/tiles.js").then((m) => m.coastIn(q.bx * 4 + SIX * 2 - 0.5, q.by * 4 + SIX * 2 - 0.5, SIX * 1600)).catch(() => []) })).then((q) => (startArea ? inWorker(q) : areaIn(q, () => new Promise((ok) => setTimeout(ok)))));
  p.catch(() => { if (asked?.p === p) asked = null; }); // (another try the next time)
  asked = { key, p }; return p;
}
/** The area's names (places.js), from map metres round `C`'s own map point. */
export async function farNames(x, y, C) {
  const { man, bx, by, blocks } = await farBytes(x, y), doc = { wards: [], places: [], numbers: {} };
  for (const [i, b] of blocks.entries()) {
    if (!b) continue;
    const d = JSON.parse(new TextDecoder().decode((await openBlock(b)).parts[3])), w = d.wards.map((n) => { let k = doc.wards.indexOf(n); if (k < 0) k = doc.wards.push(n) - 1; return k; });
    const dx = ((bx + (i % SIX) + 0.5) * 16 - C.map.x) * man.m, dy = (C.map.y - (by + Math.floor(i / SIX) + 0.5) * 16) * man.m;
    d.places.forEach((r, k) => { r[2] += dx; r[3] += dy; r[4] = w[r[4]] ?? -1; doc.places.push([k / d.places.length, r]); });
    for (const s in d.numbers) (doc.numbers[s] ||= []).push(...d.numbers[s].map(([n, u, v]) => [n, u + dx, v + dy]));
  }
  doc.places = doc.places.sort((a, b) => a[0] - b[0]).map((q) => q[1]); // ponytail: by their rank in their own block; the blocks' weights would order them truly
  return doc;
}
/** The far city round map point (x, y) in `world` (three world of the scene C, its country stream's `root` matrix), ready to draw. */
export async function createFarCity([x, y], { world, stream, C }) {
  const p = farFiles(x, y); asked = null; // (its picture is closed once it is on the GPU: the next city asks anew)
  const [doc, bin, wayBin, , pic, plan] = await p;
  const M = doc.m, S = doc.side * M, [mx, my, span] = doc.map, n = span / doc.side, x0 = (mx - C.map.x) * M, z0 = (my - C.map.y) * M; // (z south, as the map's y)
  const cells = new Uint8Array(n * n), tiles = new DataTexture(cells, n, n, RedFormat);
  tiles.minFilter = tiles.magFilter = NearestFilter; tiles.unpackAlignment = 1; tiles.needsUpdate = true;
  const LN = n * 4, land = new Uint16Array(LN * LN), landT = new DataTexture(land, LN, LN, RedFormat, HalfFloatType), high = doc.high.map((h) => Math.max(0, h) - world.base + 1); // (200 m cells: root metres; as built, till the country's own ground is in)
  for (let i = 0; i < high.length; i++) land[i] = DataUtils.toHalfFloat(high[i]);
  landT.needsUpdate = true;
  const mask = new Texture(pic);
  mask.flipY = false; mask.anisotropy = 8; mask.minFilter = LinearMipmapLinearFilter; mask.needsUpdate = true;
  mask.onUpdate = () => { pic.close(); mask.onUpdate = null; };
  const shade = new WebGLRenderTarget(SHADOW, SHADOW, { depthTexture: new DepthTexture(SHADOW, SHADOW, UnsignedIntType) });
  shade.depthTexture.compareFunction = LessEqualCompare; shade.depthTexture.minFilter = shade.depthTexture.magFilter = LinearFilter;
  // (where the scene stands a model of its own: the boxes there give way)
  const sites = (C.lmRows || []).filter((q) => q.asset && kitInfo(q.asset)).slice(0, 12).map((q) => new Vector4(q.x, -q.y, Math.min(70, Math.max(...footprint(q, kitInfo(q.asset)).map(([x, y]) => Math.hypot(x - q.x, y - q.y))) * 0.8), 0));
  while (sites.length < 12) sites.push(new Vector4(0, 0, -1, 0));
  const v = (value) => ({ value }), root = new Group();
  const U = { uInv: v(new Matrix4().copy(stream.root.matrix).invert()), uTiles: v(tiles), uLand: v(landT), uArea: v(new Vector4(x0, z0, n * S, 0)), uHalf: v(C.half_m), uBuilt: v(stream.built ?? 1e6), uSquare: v(0), uAll: v(0), uMask: v(mask), uLamps: NIGHT.uLamps, uWindows: NIGHT.uWindows, uSites: v(sites),
    uShade: v(shade.depthTexture), uShadeM: v(new Matrix4()), uTexel: v(1), uTop: v(new Color()), uHor: v(new Color()), uSunD: v(new Vector3(0, 1, 0)), uSunC: v(new Color()), uTime: v(0), uGrow: v(1), uFilm: v(0), uBlue: v(0), uSea: v(1), uWaterT: v(new Color(1, 1, 1)), uLeafT: v(new Color(1, 1, 1)), uBig: v(1) };
  root.name = "far city"; root.matrixAutoUpdate = false; root.matrix.copy(stream.root.matrix); root.matrixWorldNeedsUpdate = true;
  const mats = [];
  const material = (key, vp, normal, pos, fp, frag, { cast = false, perPixel = false, end = "", own = {} } = {}) => {
    const m = new MeshLambertMaterial();
    m.customProgramCacheKey = () => `farcity ${key} ${cast}`;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U, own);
      s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${GONE}\nvarying vec3 vW; varying vec3 vNormalW;\n${vp}`).replace("#include <beginnormal_vertex>", normal)
        .replace("#include <begin_vertex>", `${pos}\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz; vNormalW = mat3(modelMatrix) * objectNormal;${cast ? " if (vGone > 0.99) transformed.y = -1e4;" : ""}`);
      if (cast) { s.fragmentShader = "void main() { gl_FragColor = vec4(1.0); }"; return; }
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${perPixel ? GONE.replace("varying float vGone;", "") : "varying float vGone;"} uniform float uLamps; uniform float uWindows; uniform float uTexel; uniform float uFilm; varying vec3 vNormalW; ${HASH}\n${LOOK}\n${fp}`)
        .replace("#include <map_fragment>", `${perPixel ? "vec2 fcR = (uInv * vec4(vW, 1.0)).xz, fcQ = (fcR - uArea.xy) / uArea.z * float(textureSize(uLand, 0).x) - 0.5; ivec2 fcI = ivec2(floor(fcQ)); float fcUp = fcLand(fcR) - min(min(fcLa(fcI), fcLa(fcI + ivec2(1, 0))), min(fcLa(fcI + ivec2(0, 1)), fcLa(fcI + 1))); float vGone = mix(fcGone(vW), uAll, smoothstep(0.35, 0.65, texture2D(uMask, vUvG).b) * smoothstep(0.65, 0.35, texture2D(uMask, vUvG).g) * smoothstep(4.0, 3.0, fcUp));" /* (water stays to the last; where a 200 m cell beside a hill lifts it over 3 m off the cell's lowest corner it covered the real bridges, 12 m high: there it goes with the land. A small island's shore lifts it 2 m at most: by its slope alone the sea round Song Tử Tây went, and the tiles' green water lay there in squares) */ : ""}${DROP}\nfloat fcLit = 0.0, fcWet = 0.0; vec3 fcTone = vec3(1.0, 0.72, 0.38);\n${frag}`)
        .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += fcTone * fcLit;")
        .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\nfloat fcSun = fcShade(vW + normalize(vNormalW) * uTexel * 1.6 + uSunD * uTexel); reflectedLight.directDiffuse *= fcSun * mix(vec3(1.0), vec3(2.45, 2.15, 1.75), uFilm); reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(0.95, 0.92, 0.90), uFilm);")
        .replace("#include <opaque_fragment>", `${end}\n#include <opaque_fragment>`);
    };
    mats.push(m);
    return m;
  };
  const NOISE = "float fcN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(fcH(i), fcH(i + vec2(1.0, 0.0)), f.x), mix(fcH(i + vec2(0.0, 1.0)), fcH(i + 1.0), f.x), f.y); }";
  const UP = "vec3 objectNormal = vec3(0.0, 1.0, 0.0);";
  const walls = material("box", BOX_V, BOX_N, BOX_P, BOX_FP, BOX_F), wallsCast = material("box", BOX_V, BOX_N, BOX_P, "", "", { cast: true });
  const leaves = material("leaf", LEAF_V, "vec3 objectNormal = normal;", LEAF_P, "varying vec3 vLeaf;", LEAF_F), leavesCast = material("leaf", LEAF_V, "vec3 objectNormal = normal;", LEAF_P, "", "", { cast: true });
  // (the dissolve of the ground is cut per pixel, not per corner)
  const ground = material("ground", "varying vec2 vUvG; varying vec2 vPosG;", UP, "vec3 transformed = position; transformed.y += fcLand((uInv * modelMatrix * vec4(position, 1.0)).xz); vUvG = uv; vPosG = position.xz; vGone = 0.0;",
    `uniform sampler2D uMask; uniform float uBlue; uniform float uSea; uniform vec3 uWaterT; uniform vec3 uLeafT; varying vec2 vUvG; varying vec2 vPosG; ${NOISE}`, GROUND_F, { perPixel: true, end: WATER_F });
  const strip = (uPave) => material("way", WAY_V, UP, WAY_P, "varying vec4 vWay; uniform float uPave;", WAY_F, { own: { uPave: v(uPave) } });
  const cars = material("car", CAR_V, CAR_N, CAR_P, "varying vec3 vCar;", CAR_F);
  const add = (geo, mat, x, z, name, order = 0) => { const m = new Mesh(geo, mat); m.position.set(x, LIFT, z); m.name = name; m.renderOrder = order; root.add(m); return m; };
  const inst = (attrs, index, count, per) => { const g = new InstancedBufferGeometry(); for (const k in attrs) g.setAttribute(k, attrs[k]); if (index) g.setIndex(index); g.instanceCount = count; for (const k in per) { g.setAttribute(k, per[k]); per[k].onUpload(function () { this.array = null; }); } return g; }; // (drawn, never read again)
  const mid = [x0 + (n * S) / 2, z0 + (n * S) / 2];
  const plane = add(new PlaneGeometry(n * S * (1 - 1 / LN), n * S * (1 - 1 / LN), LN - 1, LN - 1).rotateX(-Math.PI / 2), ground, ...mid, "far ground");
  { const uv = plane.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * (1 - 1 / LN), 0.5 - (uv.getY(i) - 0.5) * (1 - 1 / LN)); } // (row 0 of the picture is the north edge)
  // the streets and the vehicles on them: one mesh each over the whole area
  const NW = doc.ways, W16 = new Int16Array(NW * 4), Z8 = new Uint8Array(NW * 4), dv = new DataView(wayBin);
  for (let i = 0; i < NW; i++) for (let k = 0; k < 4; k++) { W16[4 * i + k] = dv.getInt16(12 * i + 2 * k, true); Z8[4 * i + k] = dv.getUint8(12 * i + 8 + k); }
  const flat = { position: new BufferAttribute(new Float32Array([0, 0, -0.5, 1, 0, -0.5, 1, 0, 0.5, 0, 0, 0.5]), 3), normal: new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3) };
  const wayG = inst(flat, [0, 1, 2, 0, 2, 3], NW, { aW: new InstancedBufferAttribute(Float32Array.from(W16, (q) => q / 2), 4), aZ: new InstancedBufferAttribute(Z8.slice(), 4, true) });
  const ways = [1, 0].map((pave) => { const m = add(wayG, strip(pave), ...mid, pave ? "far footpaths" : "far streets", 1); m.frustumCulled = false; return m; });
  const run = traffic(W16, Z8, CARS), cube = new IcosahedronGeometry(1, 0); // (the crown; its corners' normals point out)
  cube.setAttribute("normal", cube.attributes.position.clone());
  const block = house(), brick = {}; // a vehicle: the walls and the flat top of a unit box
  { const keep = [...Array(24).keys()], P = [], N = []; for (const i of keep) { for (let k = 0; k < 3; k++) { P.push(block.position.array[3 * i + k] - (k === 1 ? 0.5 : 0)); N.push(block.normal.array[3 * i + k]); } }
    for (const [x, z] of [[-1, 1], [1, 1], [1, -1], [-1, 1], [1, -1], [-1, -1]]) { P.push(x / 2, 0.5, z / 2); N.push(0, 1, 0); }
    brick.position = new BufferAttribute(new Float32Array(P), 3); brick.normal = new BufferAttribute(new Float32Array(N), 3); }
  const carG = inst(brick, null, run.n, { aW: new InstancedBufferAttribute(run.w, 4), aZ: new InstancedBufferAttribute(run.z, 4, true), aC: new InstancedBufferAttribute(run.c, 4) });
  const carM = add(carG, cars, ...mid, "far traffic"); carM.frustumCulled = false;
  // by street tile: the buildings and the trees, each with its double that only casts the sun's shadow
  const casts = new Scene(), lots = [], halves = new Vector3(S / 2, 0, S / 2);
  casts.matrixWorldAutoUpdate = true;
  const castRoot = new Group(); castRoot.matrixAutoUpdate = false; castRoot.matrix.copy(root.matrix); casts.add(castRoot);
  let slice = performance.now();
  for (const [k, [tx, ty, count, top]] of doc.tiles.entries()) {
    if (performance.now() - slice > 6) { await new Promise((ok) => setTimeout(ok)); slice = performance.now(); }
    const { xy, b, txy, tb, trees } = plan[k];
    const g = inst(block, null, count, { aP: new InstancedBufferAttribute(xy, 2), aB: new InstancedBufferAttribute(b, 4, true) }), l = inst(cube.attributes, null, trees, { aP: new InstancedBufferAttribute(txy, 2), aB: new InstancedBufferAttribute(tb, 2, true) });
    for (const q of [g, l]) { q.boundingBox = new Box3(halves.clone().negate(), new Vector3(S / 2, Math.max(top, 26), S / 2)); q.boundingSphere = q.boundingBox.getBoundingSphere(new Sphere()); }
    const lx = (tx + 0.5) * S - C.map.x * M, pz = (ty + 0.5) * S - C.map.y * M, lot = { g, l, count, trees, tx, ty, x: lx, z: pz, i: (ty - my / doc.side) * n + (tx - mx / doc.side), m: [add(g, walls, lx, pz, `far ${tx}/${ty}`), add(l, leaves, lx, pz, `far trees ${tx}/${ty}`)] };
    for (const [q, mat] of [[g, wallsCast], [l, leavesCast]]) { const m = new Mesh(q, mat); m.position.set(lx, LIFT, pz); castRoot.add(m); lot.m.push(m); }
    lots.push(lot);
  }
  world.scene.add(root); casts.updateMatrixWorld(true);
  const eye = new Vector3(), lamp = new OrthographicCamera(), right = new Vector3(), up = new Vector3(), foot = new Vector3(), key0 = world.scene.getObjectByProperty("isDirectionalLight", true), dome = world.scene.getObjectByName("sky")?.material.uniforms;
  let turn = 0, last = "", near = null;
  /** The sun's shadow over the ground round (x, z), `size` m each way: drawn again only when that or the sun has moved. */
  function sunlight(x, z, size, dir, fresh) {
    const R = 1.25 ** Math.ceil(Math.log(size) / Math.log(1.25)), texel = (2 * R) / SHADOW, deep = R + 700;
    lamp.position.copy(dir); lamp.up.set(0, 1, 0); lamp.lookAt(0, 0, 0); lamp.updateMatrixWorld();
    right.setFromMatrixColumn(lamp.matrixWorld, 0); up.setFromMatrixColumn(lamp.matrixWorld, 1); foot.set(x, 0, z);
    const step = texel * 64, a = Math.round(foot.dot(right) / step) * step, b = Math.round(foot.dot(up) / step) * step, c = Math.round(foot.dot(dir) / step) * step; // (whole pixels: the edges do not crawl)
    const key = `${R.toFixed(0)},${a.toFixed(0)},${b.toFixed(0)},${c.toFixed(0)},${dir.x.toFixed(3)},${dir.y.toFixed(3)}`;
    if (key === last && !fresh) return;
    last = key;
    lamp.position.set(0, 0, 0).addScaledVector(right, a).addScaledVector(up, b).addScaledVector(dir, c + deep);
    Object.assign(lamp, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 2 * deep }); lamp.updateProjectionMatrix(); lamp.updateMatrixWorld();
    U.uTexel.value = texel;
    U.uShadeM.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(lamp.projectionMatrix).multiply(lamp.matrixWorldInverse);
    const { renderer } = world, was = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(shade); renderer.clear(); renderer.render(casts, lamp); renderer.setRenderTarget(was); renderer.shadowMap.autoUpdate = auto;
  }
  return {
    root, doc, U,
    /** Is the scene point (x east, y north) in the area? */
    inside: (x, y) => { const r = eye.set(x, 0, -y).applyMatrix4(U.uInv.value); return r.x > x0 && r.z > z0 && r.x < x0 + n * S && r.z < z0 + n * S; },
    /** The buildings in a lane from the scene point (x, y) toward `yaw`, 700 m long, wider the farther (a wall a few metres off the lens fills the picture): [[metres off, height], …]. */
    lane(x, y, yaw) {
      const e = eye.set(x, 0, -y).applyMatrix4(U.uInv.value), fx = Math.sin(yaw), fz = -Math.cos(yaw), out = [];
      if (!near || Math.hypot(near.x - e.x, near.z - e.z) > 60) { // (the area's boxes round it, read once: [x, z, half w, half d, cos, sin, height])
        near = { x: e.x, z: e.z, b: [] };
        let o = 0;
        for (const [tx, ty, count] of doc.tiles) {
          const cx = (tx + 0.5) * S - C.map.x * M, cz = (ty + 0.5) * S - C.map.y * M, d = new DataView(bin, o, count * 8), sq = (k) => (d.getUint8(k) / 255) ** 2;
          if (Math.max(Math.abs(cx - e.x), Math.abs(cz - e.z)) < 860 + S / 2) for (let k = 0; k < count * 8; k += 8) {
            const X = cx + d.getInt16(k, true) / 40, Z = cz - d.getInt16(k + 2, true) / 40, a = (d.getUint8(k + 6) / 255) * Math.PI;
            if (Math.hypot(X - e.x, Z - e.z) < 860) near.b.push([X, Z, sq(k + 4) * 150, sq(k + 5) * 150, Math.cos(a), Math.sin(a), sq(k + 7) * 500]);
          }
          o += count * 8;
        }
      }
      for (const [X, Z, w, l, ca, sa, h] of near.b) {
        const dx = X - e.x, dz = Z - e.z, r = dx * fx + dz * fz, q = Math.abs(dx * fz - dz * fx);
        if (r < -90 || r > 760 || q > w + l + 3) continue;
        const c = Math.abs(ca * fx - sa * fz), s = Math.sqrt(Math.max(0, 1 - c * c)), from = r - w * c - l * s;
        if (r + w * c + l * s > 0 && q - w * s - l * c < (from < 14 ? 0.6 : 2.5 + Math.min(12, 0.1 * Math.max(0, from - 30)))) out.push([Math.max(1, from), h]);
      }
      return out;
    },
    /** Each frame, for the view of `look` ({x, y, d}: the scene point looked at and how far the eye is): how much of each
     *  tile, the light, and the dissolves: square (the scene's own, 0 … 1), tile(tx, ty) → the street tile is drawn there, all
     *  (the whole layer). A dissolve takes `secs`. height(x, y) (root metres, y north) → the country's ground there or null:
     *  the layer rises with it, a hair over it, round (at.x, at.y). */
    update(camera, dt, look, { square = false, tile = null, all = false, height = null, at = null } = {}, secs = 1.4) {
      const go = (w, on) => Math.max(0, Math.min(1, w + (on ? dt : -dt) / secs)), was = U.uSquare.value + U.uAll.value;
      U.uSquare.value = go(U.uSquare.value, square); U.uAll.value = go(U.uAll.value, all); U.uTime.value += dt;
      U.uGrow.value = 1 + 0.5 * Math.min(1, look.d / 4500); U.uBig.value = 1 + 0.9 * Math.min(1, look.d / 2500);
      eye.copy(camera.position).applyMatrix4(U.uInv.value);
      const sun = world.scene.userData.sun;
      if (sun) U.uSunD.value.copy(sun.dir); if (key0) U.uSunC.value.copy(key0.color).multiplyScalar(sun ? sun.up * Math.min(1, key0.intensity * 0.4) : 0);
      if (dome) { U.uTop.value.copy(dome.top.value); U.uHor.value.copy(dome.hor.value); }
      let moved = was !== U.uSquare.value + U.uAll.value;
      for (const l of lots) {
        const d = Math.hypot(l.x - eye.x, eye.y, l.z - eye.z) - S / 2, c = Math.round(255 * go(cells[l.i] / 255, !!tile?.(l.tx, l.ty)));
        if (c !== cells[l.i]) { cells[l.i] = c; moved = tiles.needsUpdate = true; }
        l.g.instanceCount = Math.ceil(l.count * Math.max(FEW, Math.min(1, NEAR / Math.max(1, d))));
        l.l.instanceCount = Math.ceil(l.trees * Math.max(LEAF_FEW, Math.min(1, LEAF / Math.max(1, d))));
        for (const m of l.m) m.visible = c < 255;
      }
      carM.visible = look.d < 3500;
      root.visible = U.uAll.value < 1;
      if (root.visible) sunlight(look.x, -look.y, Math.max(300, look.d * 1.5), U.uSunD.value, moved);
      if (height) {
        const c = (n * S) / LN, i0 = Math.round((at.x - x0) / c), j0 = Math.round((-at.y - z0) / c);
        for (let k = 0; k < 160; k++, turn = (turn + 1) % 1681) { // (41 × 41 cells: 4 km each way)
          const i = i0 + (turn % 41) - 20, j = j0 + Math.floor(turn / 41) - 20;
          if (i < 0 || j < 0 || i >= LN || j >= LN) continue;
          const h = height(x0 + (i + 0.5) * c, -(z0 + (j + 0.5) * c)), q = j * LN + i, by = h == null ? 0 : h + 1 - high[q];
          if (by) { high[q] += Math.sign(by) * Math.min(Math.max(1, Math.abs(by) / 6), Math.abs(by)); land[q] = DataUtils.toHalfFloat(high[q]); } // (a metre at a time, a hill in a few turns)
        }
        landT.needsUpdate = true;
      }
    },
    dispose() { root.removeFromParent(); for (const l of lots) { l.g.dispose(); l.l.dispose(); } for (const x of [plane.geometry, wayG, carG, cube, tiles, landT, mask, shade.depthTexture, shade, ...mats]) x.dispose(); },
  };
}
