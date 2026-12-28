// How much sky a place in a measured street sees, and how much light its signs, shops and lamps give it at night: one small
// 3D texture over the street, reckoned once from what stands there (walls, canopies, awnings, crowns), read by every
// material of the street. Under a canopy or in an open shop there is hardly any sky: that is what makes a street deep.
import { Data3DTexture, LinearFilter, Matrix4, Vector3 } from "../../../vendor/three/three.module.js";

const DX = 0.75, DY = 0.6, DZ = 0.5, SIDE = 18, ENDS = 12, NZ = 36; // m of a cell along, across, up; the box: to each side, past each end, cells up
const LEAF = 0.2; // (what half a metre of crown takes from the sky's light)
const RAYS = [[30, 0.23], [52, 0.34], [78, 0.43]].flatMap(([e, w], k) => Array.from({ length: k === 2 ? 4 : 8 }, (_, i) => { const a = ((i + k * 0.5) * 2 * Math.PI) / (k === 2 ? 4 : 8), t = Math.tan((e * Math.PI) / 180), c = Math.cos((e * Math.PI) / 180); return { dx: Math.cos(a) / t, dy: Math.sin(a) / t, up: (w * Math.sin((e * Math.PI) / 180)) / (k === 2 ? 4 : 8), l: (w * c * Math.max(0, Math.sin(a))) / (k === 2 ? 4 : 8), r: (w * c * Math.max(0, -Math.sin(a))) / (k === 2 ? 4 : 8) }; }));

/** The grid over a street from point A to B (scene x, y), its foot at height z. */
export class Veil {
  constructor([ax, ay], [bx, by], z) {
    const L = Math.hypot(bx - ax, by - ay), e = [(bx - ax) / L, (by - ay) / L]; this.e = e; this.z = z; this.o = [ax - e[0] * ENDS + e[1] * SIDE, ay - e[1] * ENDS - e[0] * SIDE]; // (its corner: right of A)
    this.nx = Math.ceil((L + 2 * ENDS) / DX); this.ny = Math.ceil((2 * SIDE) / DY); this.nz = NZ; this.solid = new Float32Array(this.nx * this.ny * NZ); this.data = new Uint8Array(this.nx * this.ny * NZ * 8);
  }
  /** (scene x, y, h) → cells along, across (to the left), up */
  cell(x, y, h) { const X = x - this.o[0], Y = y - this.o[1], [a, b] = this.e; return [(X * a + Y * b) / DX, (Y * a - X * b) / DY, (h - this.z) / DZ]; }
  put(x, y, h, k = 1) { const [i, j, l] = this.cell(x, y, h).map(Math.floor); if (i < 0 || j < 0 || l < 0 || i >= this.nx || j >= this.ny || l >= NZ) return; const n = (l * this.ny + j) * this.nx + i; this.solid[n] = 1 - (1 - this.solid[n]) * (1 - k); }
  /** Everything a Mesh3 has, by points every 30 cm on its faces. */
  mesh({ p, i: I }) {
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [I[t] * 3, I[t + 1] * 3, I[t + 2] * 3], len = (u, v) => Math.max(Math.abs(p[u] - p[v]), Math.abs(p[u + 1] - p[v + 1]), Math.abs(p[u + 2] - p[v + 2])), L = Math.max(len(a, b), len(b, c), len(a, c)); if (L < 0.3) continue; // (small things shade nothing)
      const n = Math.min(60, Math.ceil(L / 0.3));
      for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) { const q = u / n, r = v / n, s = 1 - q - r; this.put(p[a] * s + p[b] * q + p[c] * r, -(p[a + 2] * s + p[b + 2] * q + p[c + 2] * r), p[a + 1] * s + p[b + 1] * q + p[c + 1] * r); }
    }
  }
  /** The inside of a house behind its face (fronts.js Face), W wide, from its first floor to its roof: rays do not slip through walls. */
  house(f, W, y0, y1) { for (let u = 0.2; u < W; u += 0.4) for (let d = -0.4; d > -9; d -= 0.4) for (let y = y0 + 0.3; y < Math.min(y1, NZ * DZ); y += 0.4) this.put(...f.p(u, y, d)); }
  crown({ x, y, z, h }, R) { for (let a = -R; a <= R; a += DX) for (let b = -R; b <= R; b += DY) for (let c = -0.26 * h; c <= 0.26 * h; c += DZ) if ((a * a + b * b) / (R * R) + (c * c) / (0.0676 * h * h) < 1) this.put(x + a, y + b, z + 0.72 * h + c, LEAF); }
  /** The sky seen from each cell, as shares: by what looks up, by what looks left or right across the street, by any side. */
  *sky() {
    const { nx, ny, solid, data } = this, S = nx * ny, sum = new Float32Array(S * NZ * 3), V = new Float32Array(S), W = new Float32Array(S), tot = RAYS.reduce((t, r) => [t[0] + r.up, t[1] + r.l], [0, 0]);
    for (const r of RAYS) {
      const sx = (r.dx * DZ) / DX, sy = (r.dy * DZ) / DY, ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy, c = [(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy]; V.fill(1);
      for (let l = NZ - 1; l >= 0; l--) { // (from the top down: a layer sees the sky through the one over it)
        const at = l * S;
        for (let j = 0; j < ny; j++) { const j0 = Math.max(0, Math.min(ny - 1, j + iy)) * nx, j1 = Math.max(0, Math.min(ny - 1, j + iy + 1)) * nx;
          for (let i = 0; i < nx; i++) { const i0 = Math.max(0, Math.min(nx - 1, i + ix)), i1 = Math.max(0, Math.min(nx - 1, i + ix + 1)), n = at + j * nx + i, v = V[j0 + i0] * c[0] + V[j0 + i1] * c[1] + V[j1 + i0] * c[2] + V[j1 + i1] * c[3]; sum[n * 3] += r.up * v; sum[n * 3 + 1] += r.l * v; sum[n * 3 + 2] += r.r * v; W[j * nx + i] = v * (1 - solid[n]); } }
        V.set(W);
      }
      yield;
    }
    for (let n = 0; n < S * NZ; n++) { const u = sum[n * 3] / tot[0], l = sum[n * 3 + 1] / tot[1], r = sum[n * 3 + 2] / tot[1]; data.set([u, l, r, (u + l + r) / 3].map((v) => Math.round(255 * Math.min(1, v))), n * 4); }
  }
  /** The light of the lamps [[x, y, height over the ground, width, [r, g, b]]] in each cell (every other one is reckoned). */
  *glow(rows) {
    const { nx, ny, data } = this, half = nx * ny * NZ * 4, mx = (nx >> 1) + 1, my = (ny >> 1) + 1, mz = (NZ >> 1) + 1, C = new Float32Array(mx * my * mz * 3); let k = 0;
    for (const [x, y, H, w, col] of rows) {
      const [a, b, c] = this.cell(x, y, this.z + H), high = H > 5.5, R = high ? 15 : 8, P = high ? 5 : Math.min(3, w) * 0.55; // (a street lamp reaches farther)
      for (let l = 0; l < mz; l++) for (let j = Math.max(0, Math.floor(b / 2 - R / DY / 2)); j < Math.min(my, b / 2 + R / DY / 2); j++) for (let i = Math.max(0, Math.floor(a / 2 - R / DX / 2)); i < Math.min(mx, a / 2 + R / DX / 2); i++) {
        const d2 = ((i * 2 - a) * DX) ** 2 + ((j * 2 - b) * DY) ** 2 + ((l * 2 - c) * DZ) ** 2, v = d2 < R * R ? (P / (1.2 + d2)) * (1 - d2 / (R * R)) : 0; if (v) for (let q = 0; q < 3; q++) C[((l * my + j) * mx + i) * 3 + q] += v * (0.6 * col[q] + 0.4 * (col[0] * 0.21 + col[1] * 0.72 + col[2] * 0.07)); }
      if (!(++k % 24)) yield;
    }
    const g = (i, j, l, q) => C[((l * my + j) * mx + i) * 3 + q];
    for (let l = 0; l < NZ; l++) { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const I = i >> 1, J = j >> 1, L = l >> 1, a = i & 1, b = j & 1, c = l & 1, n = half + ((l * ny + j) * nx + i) * 4; for (let q = 0; q < 3; q++) data[n + q] = 255 * Math.sqrt(Math.min(1, (g(I, J, L, q) + g(I + a, J + b, L + c, q)) / 2)); } if (l % 9 === 8) yield; } // (its root: the eye sees steps in the dark)
  }
  texture() { const t = new Data3DTexture(this.data, this.nx, this.ny, NZ * 2); t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true; return t; }
  /** Scene coordinates (x, up, -y) → the texture's, its lower half. */
  matrix(M = new Matrix4()) { const [a, b] = this.e, [x, y] = this.o, X = DX * this.nx, Y = DY * this.ny, Z = DZ * NZ * 2; return M.set(a / X, 0, -b / X, -(x * a + y * b) / X, -b / Y, 0, -a / Y, (x * b - y * a) / Y, 0, 1 / Z, 0, -this.z / Z, 0, 0, 0, 1); }
}

const none = new Data3DTexture(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 0]), 1, 1, 2); none.needsUpdate = true;
/** ponytail: one street's texture for all; give each street its own when a second one is measured near the first */
export const VEIL = { uVeil: { value: none }, uVeilM: { value: new Matrix4() }, uVeilL: { value: new Vector3() }, uVeilN: { value: 0 } };
/** What the sun throws back off the street (systems/sky.js): the light that reaches a place from paving and walls, not from the sky. */
export const BOUNCE = { value: new Vector3() };
/** The mean surface of a street, share of light sent back: paving 0.3, road 0.12, painted walls 0.4, a little warm; times the share of it that lies in the sun (and what the crowns let through). */
export const STREET = [0.27, 0.235, 0.19].map((v) => v * 0.6);
/** 1 by day, 0 at night (setDay). */
export const DAY = { value: 1 };
export function setVeil(v) { VEIL.uVeil.value.dispose(); VEIL.uVeil.value = v.texture(); v.matrix(VEIL.uVeilM.value); VEIL.uVeilL.value.set(-v.e[1], 0, -v.e[0]); }
/** Puts it into the shader s of a lit material: sky light and mirrored sky by what the place sees, the street's own light at night. */
export function veiled(s) {
  Object.assign(s.uniforms, VEIL, { uDay: DAY, uBounce: BOUNCE });
  s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 vVeil;\nvoid main() {").replace("#include <project_vertex>", "#include <project_vertex>\n{ vec4 q = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nq = instanceMatrix * q;\n#endif\nvVeil = (modelMatrix * q).xyz; }");
  s.fragmentShader = s.fragmentShader.replace("void main() {", `varying vec3 vVeil; uniform highp sampler3D uVeil; uniform mat4 uVeilM; uniform vec3 uVeilL; uniform float uVeilN; uniform vec3 uBounce;${s.fragmentShader.includes("uniform float uDay;") ? "" : " uniform float uDay;"}
void main() {`).replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
{ vec3 vN = inverseTransformDirection(geometryNormal, viewMatrix), vP = (uVeilM * vec4(vVeil + vN * 0.45, 1.0)).xyz; vP.z = clamp(vP.z, 0.004, 0.482);
  if (vP.x > 0.0 && vP.x < 1.0 && vP.y > 0.0 && vP.y < 1.0) {
    vec4 vS = texture(uVeil, vP); vec3 vL = texture(uVeil, vP + vec3(0.0, 0.0, 0.5)).rgb; float vC = dot(vN, uVeilL), vU = max(vN.y, 0.0), vA = vU * vU * vS.r + vC * vC * (vC > 0.0 ? vS.g : vS.b) + max(0.0, 1.0 - vU * vU - vC * vC) * vS.a;
    float vO = max(vS.a, max(vS.g, vS.b)); vA = clamp(vA * 1.45, 0.0, 1.15); float vB = (1.0 - min(1.0, vA)) * mix(0.3, 1.0, smoothstep(0.02, 0.5, vO)); /* (what is not sky is street: under a tree or an awning the light comes off the sunny paving and walls) */ // (vO: how open the place is to the street: by day the sunlit road, footpath and houses opposite throw light back into the shade, most of it from below)
    vA = mix((0.9 + 0.3 * vA) / 1.245, (mix(1.55, 1.15, vU) * (0.17 + vA * (0.55 + 0.45 * vA)) + smoothstep(0.02, 0.5, vO) * (0.42 * (1.0 - abs(vN.y)) + 8.0 * max(0.0, -vN.y))) / (1.3976 * mix(1.55, 1.15, vU) + 0.42 * (1.0 - abs(vN.y))), uDay); /* (a share of the open sky's light: 1 where nothing stands round it) */ reflectedLight.indirectDiffuse *= vA; reflectedLight.indirectSpecular *= min(1.0, vA * 1.2); reflectedLight.indirectDiffuse += uBounce * vB * RECIPROCAL_PI * diffuseColor.rgb;
    vL *= vL; reflectedLight.indirectDiffuse += vL / (1.0 + 0.7 * vL) * (1.0 - 0.45 * max(0.0, -vN.y)) * 1.12 * diffuseColor.rgb * uVeilN; } }`);
}
