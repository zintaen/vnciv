// Role-play diorama (split from world.js by concern): vehicle and tree geometries drawn in code (generic shapes from street/mix.js kinds, real sizes).
import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, Sprite, SpriteMaterial, TubeGeometry, UniformsLib, UniformsUtils, Vector3, WebGLRenderer, Euler, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, PMREMGenerator, Vector2,
} from "../../../vendor/three/three.module.js"; // named imports: the build keeps only what is used
import { buildings, polygons, ribbons, scatter, hex3, MAT, roadIndex, oldFabric, inside, heightGrid, zebras } from "../geom.js";
import { postChain } from "../post.js";
import { createRain } from "../rain.js";
import { getAsset, kitMaterial, kitPatch } from "../assets.js"; // the GLB kit (G1.5 assets stream); every use keeps a procedural fallback
import { rng, pathOf, planVehicles, roadEnds, vehicleAt, planCrowd, walkerAt, heightAt, decodeLook, LOOK, along, blocker } from "../logic.js";
import { VEH, PAL, SHIRTS, mixFor, pick } from "../../street/mix.js";
import { tmpP, M, merge } from "./materials.js";

// --- vehicles: generic shapes from street/mix.js kinds, real sizes (m), facing +z; paintA = body, paintB = rider ------
const VSIZE = { scooter: [1.85, 0.7], underbone: [1.9, 0.62], sport: [2, 0.75], escooter: [1.75, 0.7], delivery: [1.9, 0.75], cargo: [2.1, 1.1], bicycle: [1.7, 0.5], xichlo: [2.4, 1],
  sedan: [4.5, 1.75], hatch: [3.9, 1.7], suv: [4.6, 1.85], mpv: [4.6, 1.8], pickup: [5.2, 1.85], taxi: [4.4, 1.72], bus: [10.5, 2.5], coach: [12, 2.5], boxtruck: [7, 2.3], container: [12.5, 2.5] };
const box = (w, h, l) => new BoxGeometry(w, h, l);
const wheel = (r, w) => new CylinderGeometry(r, r, w, 8).rotateZ(Math.PI / 2);
function vehicleGeo(id) {
  const [L, W] = VSIZE[id], p = [];
  const cls = VEH.find((v) => v.id === id).cls;
  if (cls === "bike") {
    if (id === "bicycle") {
      p.push([wheel(0.33, 0.05), "#2a2622", M(0, 0.33, 0.55)], [wheel(0.33, 0.05), "#2a2622", M(0, 0.33, -0.55)], [box(0.05, 0.05, 1.1), "#ffffff", M(0, 0.6, 0, 0.2), 1], [box(0.05, 0.5, 0.05), "#ffffff", M(0, 0.55, -0.15), 1]);
    } else if (id === "xichlo") {
      p.push([wheel(0.3, 0.06), "#2a2622", M(0.42, 0.3, 0.55)], [wheel(0.3, 0.06), "#2a2622", M(-0.42, 0.3, 0.55)], [wheel(0.33, 0.05), "#2a2622", M(0, 0.33, -0.9)]);
      p.push([box(0.9, 0.35, 0.8), "#ffffff", M(0, 0.62, 0.5), 1], [box(0.9, 0.55, 0.15), "#ffffff", M(0, 0.95, 0.15), 1], [new CylinderGeometry(0.5, 0.5, 0.9, 10, 1, true, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), "#2f6a58", M(0, 1.15, 0.45)]);
      p.push([box(0.05, 0.05, 1.3), "#2a2622", M(0, 0.6, -0.3)]);
    } else {
      const big = id === "cargo" ? 1.15 : 1;
      p.push([wheel(0.27, 0.12), "#2a2622", M(0, 0.27, L * 0.36)], [wheel(0.27, 0.12), "#2a2622", M(0, 0.27, -L * 0.36)]);
      p.push([new CapsuleGeometry(0.22, L * 0.55, 2, 6).rotateX(Math.PI / 2), "#ffffff", M(0, 0.45, 0, 0, 0, 0, 1, 0.8, 1), 1]);
      p.push([box(0.3, 0.12, 0.6), "#2a2622", M(0, 0.7, -0.15)], [box(0.5, 0.06, 0.06), "#2a2622", M(0, 1.0, L * 0.38)], [box(0.12, 0.45, 0.1), "#ffffff", M(0, 0.78, L * 0.38, -0.3), 1]);
      p.push([box(0.14, 0.1, 0.05), "#fff3c4", M(0, 0.95, L * 0.42), 3], [box(0.12, 0.06, 0.04), "#b8322a", M(0, 0.62, -L * 0.45), 4]);
      if (id === "delivery") p.push([box(0.5, 0.45, 0.45), ["#3d9a5b", "#d8483a", "#e9c547", "#2f6db5"][2], M(0, 1.05, -0.7)]);
      if (id === "cargo") p.push([box(1.0 * big, 0.6, 0.8), "#8a5a2e", M(0, 1.0, -0.6)], [box(0.9, 0.2, 0.7), "#c7d9d2", M(0, 1.4, -0.6)]);
    }
  } else if (cls === "car") {
    const cab = { sedan: [-0.22, 0.52, 0.5], hatch: [-0.3, 0.6, 0.52], suv: [-0.2, 0.62, 0.62], mpv: [-0.05, 0.78, 0.62], pickup: [0.1, 0.32, 0.6], taxi: [-0.22, 0.52, 0.5] }[id];
    const h0 = id === "suv" || id === "pickup" ? 0.42 : 0.32, body = id === "suv" || id === "mpv" ? 0.72 : 0.62;
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) p.push([wheel(0.33, 0.24), "#22201e", M(sx * (W / 2 - 0.12), 0.33, sz * L * 0.32)]);
    p.push([box(W, body, L), "#ffffff", M(0, h0 + body / 2, 0), 1]);
    const cl = L * cab[1], cz = L * (cab[0] + 0.0), ch = cab[2];
    p.push([box(W * 0.86, ch, cl), "#ffffff", M(0, h0 + body + ch / 2, cz), 1]);
    p.push([box(W * 0.88, ch * 0.7, cl * 0.92), "#22303c", M(0, h0 + body + ch * 0.42, cz)], [box(W * 0.8, ch * 0.66, cl * 1.02), "#22303c", M(0, h0 + body + ch * 0.4, cz)]);
    p.push([box(0.3, 0.12, 0.05), "#fff3c4", M(W * 0.32, h0 + body * 0.7, L / 2), 3], [box(0.3, 0.12, 0.05), "#fff3c4", M(-W * 0.32, h0 + body * 0.7, L / 2), 3]);
    p.push([box(0.3, 0.1, 0.05), "#b8322a", M(W * 0.34, h0 + body * 0.75, -L / 2), 4], [box(0.3, 0.1, 0.05), "#b8322a", M(-W * 0.34, h0 + body * 0.75, -L / 2), 4]);
    if (id === "taxi") p.push([box(0.5, 0.18, 0.25), "#ffd85a", M(0, h0 + body + ch + 0.09, cz)]);
    if (id === "pickup") p.push([box(W * 0.9, 0.3, L * 0.38), "#3a3530", M(0, h0 + body + 0.02, -L * 0.28)]);
  } else {
    for (const [sx, sz] of [[1, 0.36], [-1, 0.36], [1, -0.3], [-1, -0.3]]) p.push([wheel(0.5, 0.35), "#22201e", M(sx * (W / 2 - 0.2), 0.5, sz * L)]);
    for (const sx of [1, -1]) p.push([box(0.35, 0.18, 0.05), "#fff3c4", M(sx * W * 0.36, 0.9, L / 2 + 0.02), 3], [box(0.3, 0.15, 0.05), "#b8322a", M(sx * W * 0.38, 1.0, -L / 2 - 0.02), 4]);
    if (id === "bus" || id === "coach") {
      const H = id === "coach" ? 3.3 : 2.9;
      p.push([box(W, H - 0.5, L), "#ffffff", M(0, 0.45 + (H - 0.5) / 2, 0), 1]);
      p.push([box(W + 0.02, 0.85, L * 0.86), "#22303c", M(0, H - 0.75, -L * 0.04)], [box(W * 0.9, 1.1, 0.05), "#22303c", M(0, H - 0.95, L / 2)]);
      p.push([box(W * 0.9, 0.12, L * 0.9), "#f4f1e8", M(0, H - 0.02, 0)]);
    } else {
      p.push([box(W, 1.9, 2.0), "#ffffff", M(0, 1.45, L / 2 - 1.0), 1], [box(W * 0.92, 0.75, 0.05), "#22303c", M(0, 1.85, L / 2 + 0.01)]);
      p.push([box(W, id === "container" ? 2.6 : 2.4, L - 2.3), id === "container" ? "#ffffff" : "#f4f1e8", M(0, 0.6 + (id === "container" ? 1.3 : 1.2), -1.15), id === "container" ? 2 : 0]);
    }
  }
  return merge(p);
}
const CAR_PAINT = [1, 1, 1, 2, 2, 5, 3, 4, 6, 7].map((i) => PAL[i]), BIKE_PAINT = [2, 14, 3, 16, 4, 5].map((i) => PAL[i]);
const SHIRT = SHIRTS.map((i) => PAL[i]), CONTAINER = [22, 23, 24].map((i) => PAL[i]);

// --- trees (G1.5: real street-tree sizes, crowns of several soft blobs in varied greens, shaded darker underneath and
// inside: a baked ambient occlusion in the vertex colours). bàng: wide tiers ~7 m; sao/dầu: a tall straight trunk and a
// narrow crown ~14 m; a round crown ~7 m. Blob normals point out from each blob's centre, so low-poly shapes light softly.
function blob(r) {
  const g = new IcosahedronGeometry(r, 0), p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) { tmpP.set(p.getX(i), p.getY(i), p.getZ(i)).normalize(); n.setXYZ(i, tmpP.x, tmpP.y, tmpP.z); }
  return g;
}
/** Darken a merged tree's leaves (green-ish vertices) toward the bottom of the crown and its middle (baked AO). */
function shadeCrown(g, y0, y1, rad) {
  const p = g.attributes.position, c = g.attributes.color;
  for (let i = 0; i < p.count; i++) {
    if (c.getY(i) <= c.getX(i)) continue; // the trunk
    const up = Math.min(1, Math.max(0, (p.getY(i) - y0) / (y1 - y0))), out = Math.min(1, Math.hypot(p.getX(i), p.getZ(i)) / rad);
    const k = 0.62 + 0.3 * up + 0.16 * out;
    c.setXYZ(i, c.getX(i) * k, c.getY(i) * k, c.getZ(i) * k);
  }
  return g;
}
function treeGeos() {
  const trunk = "#6b4f35", G = ["#5f9a45", "#6aa64c", "#4f8a3c", "#76b055", "#588f3e"];
  const bang = [[new CylinderGeometry(0.13, 0.22, 3.4, 6, 1, true), trunk, M(0, 1.7, 0, 0.04, 0, 0.05)]];
  [[3.3, 2.8, 6], [4.4, 2.2, 5], [5.4, 1.4, 3]].forEach(([y, R, n], t) => { // three tiers of leaf layers, full enough to close into one crown
    for (let k = 0; k < n; k++) { const a = (k / n) * 6.283 + t; bang.push([blob(1.3), G[(k + t) % 5], M(Math.cos(a) * R * 0.55, y + (k % 2) * 0.2, Math.sin(a) * R * 0.55, 0, a, 0, 1.2, 0.78, 1.2)]); }
  });
  const sao = [[new CylinderGeometry(0.16, 0.26, 10, 6, 1, true), "#7a6450", M(0, 5, 0)]];
  [[0, 10.4, 0, 1.6], [0.9, 11.6, 0.4, 1.3], [-0.8, 12, -0.5, 1.25], [0.2, 13.2, -0.2, 1.1], [-0.3, 9.6, 0.8, 1.15], [0.6, 9.9, -0.9, 1.1]]
    .forEach(([x, y, z, r], k) => sao.push([blob(r), G[k % 5], M(x, y, z, 0, k, 0, 1, 1.15, 1)]));
  const round = [[new CylinderGeometry(0.15, 0.24, 2.8, 6, 1, true), trunk, M(0, 1.4, 0)]];
  [[0, 4.4, 0, 1.9], [1.3, 4.0, 0.5, 1.4], [-1.2, 4.1, -0.5, 1.4], [0.4, 4.0, -1.3, 1.35], [-0.5, 4.2, 1.3, 1.35], [0.2, 5.6, 0.1, 1.3]]
    .forEach(([x, y, z, r], k) => round.push([blob(r), G[(k + 2) % 5], M(x, y, z, 0, k * 0.7, 0, 1, 0.85, 1)]));
  return [shadeCrown(merge(bang), 2.9, 5.8, 3), shadeCrown(merge(sao), 8.5, 14.3, 2.4), shadeCrown(merge(round), 2.8, 6.8, 2.8)];
}

/** The far trees (look: beyond TREE_D of the camera): trunk + crossed-card billboard crown with spherical outward normals & baked AO. */
function lowTrees() {
  const T = (h, r) => new CylinderGeometry(r * 0.6, r, h, 4, 1, true);
  const cards = (rx, ry) => {
    const pos = [], nrm = [], uv = [], N = 8;
    const emit = (pts) => {
      const n = (x, y, z) => { const L = Math.hypot(x / rx, y / ry + 0.35, z / rx) || 1; return [x / rx / L, (y / ry + 0.35) / L, z / rx / L]; };
      const push = (a, b, c) => {
        for (const [vx, vy, vz, u, v] of [a, b, c]) { pos.push(vx, vy, vz); uv.push(u, v); nrm.push(...n(vx, vy, vz)); }
      };
      for (let k = 0; k < N; k++) {
        const a = pts[k], b = pts[(k + 1) % N], c = [0, 0, 0, 0.5, 0.5];
        push(c, a, b); push(c, b, a);
      }
    };
    for (let k = 0; k < 3; k++) {
      const yaw = (k * Math.PI) / 3, tilt = (k - 1) * 0.12, cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
      const pts = [];
      for (let i = 0; i < N; i++) {
        const th = (i / N) * Math.PI * 2, lob = i % 2 ? 0.84 : 1.0, lx = Math.cos(th) * rx * lob, ly = Math.sin(th) * ry * lob;
        const wy = ly * ct, wz = ly * st;
        pts.push([lx * cy + wz * sy, wy, -lx * sy + wz * cy, 0.5 + 0.5 * Math.cos(th) * lob, 0.5 + 0.5 * Math.sin(th) * lob]);
      }
      emit(pts);
    }
    const ptsH = [];
    for (let i = 0; i < N; i++) {
      const th = (i / N) * Math.PI * 2, lob = i % 2 ? 0.82 : 0.96, lx = Math.cos(th) * rx * lob, lz = Math.sin(th) * rx * lob;
      ptsH.push([lx, ry * 0.18 + lz * 0.1, lz, 0.5 + 0.5 * Math.cos(th) * lob, 0.5 + 0.5 * Math.sin(th) * lob]);
    }
    emit(ptsH);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute("normal", new BufferAttribute(new Float32Array(nrm), 3));
    g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    return g;
  };
  return [
    shadeCrown(merge([[T(3.4, 0.2), "#6b4f35", M(0, 1.7, 0)], [cards(2.9, 1.8), "#5f9a45", M(0, 4.2, 0)]]), 2.4, 6.0, 2.9),
    shadeCrown(merge([[T(10, 0.24), "#7a6450", M(0, 5, 0)], [cards(2.1, 2.62), "#588f3e", M(0, 11.2, 0)]]), 8.5, 13.8, 2.1),
    shadeCrown(merge([[T(2.8, 0.22), "#6b4f35", M(0, 1.4, 0)], [cards(2.6, 2.34), "#6aa64c", M(0, 4.4, 0)]]), 2.0, 6.8, 2.6),
  ];
}

export { VSIZE, box, wheel, vehicleGeo, CAR_PAINT, BIKE_PAINT, SHIRT, CONTAINER, blob, shadeCrown, treeGeos, lowTrees };
