// A crashed vehicle as drawn: the record of drive/dents.js applied to one vehicle() (chars.js). Its meshes get their own
// geometry (the shared one stays whole): pushed in where it was hit, scuffed there, soot when burnt; glass cracked or
// gone; mirrors, bumpers and plates taken off and handed to the caller as loose pieces. The catalog models are one
// textured body, doors, a glass mesh, wheels and joints, so everything here works by place, not by part names.
import {
  Box3, BufferAttribute, BufferGeometry, DataTexture, DoubleSide, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh,
  MeshStandardMaterial, RepeatWrapping, RGBAFormat, SRGBColorSpace, UnsignedByteType, Vector3,
} from "../../../vendor/three/three.module.js";
import { crushOf } from "../drive/dents.js";
import { preserveGm } from "../detail/mask.js";
import { track, wear } from "../look/shade.js";

/** Vehicles drawn damaged at once (each has its own ~2 MB of geometry); past it the longest undrawn one looks whole again. */
export const MAX_DAMAGED = 12;
const live = new Set(); // (oldest first)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const V = new Vector3(), P = new Vector3(), Q = new Vector3(), M = new Matrix4();

// --- materials ------------------------------------------------------------------------------------------------------------
const scuffed = new WeakMap(); // a model's material → the same with scratches (all its data is in the vertices, so one serves every damaged vehicle)
function scuffMat(src) {
  let m = scuffed.get(src);
  if (m) return m;
  m = src.clone();
  m.vertexColors = true;
  const before = src.onBeforeCompile, key = src.customProgramCacheKey?.() || "";
  m.onBeforeCompile = function (s, r) {
    before?.call(this, s, r);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 dent;\nvarying vec4 vDent;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvDent = dent;");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
      varying vec4 vDent;
      float dh(vec2 p) { return fract(sin(dot(floor(p), vec2(41.3, 289.1))) * 43758.5); }
      float dn(vec2 p) { vec2 f = fract(p); f *= f * (3.0 - 2.0 * f); return mix(mix(dh(p), dh(p + vec2(1, 0)), f.x), mix(dh(p + vec2(0, 1)), dh(p + 1.0), f.x), f.y); }
      float scratched() { float along = vDent.x + vDent.z; // fine streaks lying down, broken along their way, over patches rubbed through
        float s = dn(vec2(vDent.y * 260.0 + along * 9.0, along * 5.0)) * 0.55 + dn(vec2(vDent.y * 70.0 - along * 6.0, along * 3.0 + 7.0)) * 0.3 + dn(vec2(vDent.y * 14.0, along * 11.0)) * 0.35;
        return smoothstep(0.0, 0.16, s - 1.02 + vDent.w * 0.62) * step(0.01, vDent.w); }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
      float scr = scratched(), bare = step(0.55, dn(vec2(vDent.y * 60.0, (vDent.x - vDent.z) * 23.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.16), vec3(0.42, 0.43, 0.45), bare), scr * 0.85);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.72, scr);");
  };
  m.customProgramCacheKey = () => `${key}|dent`;
  src.addEventListener("dispose", () => m.dispose());
  scuffed.set(src, track(preserveGm(m)));
  return m;
}

/** Broken glass: rays from the blow and rings between them (a web), 0 clear .. 255 white, drawn once from a fixed seed. */
let crackMat = null;
function crackMaterial() {
  if (crackMat) return crackMat;
  const N = 256, a = new Uint8Array(N * N * 4), rays = Array.from({ length: 17 }, (_, i) => ((i + 0.35 * Math.sin(i * 12.9)) / 17) * 2 * Math.PI);
  const near = (t) => { let b = 9, k = 0; rays.forEach((r, i) => { const d = Math.abs(Math.atan2(Math.sin(t - r), Math.cos(t - r))); if (d < b) { b = d; k = i; } }); return [b, k]; };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const X = (x + 0.5) / N * 2 - 1, Y = (y + 0.5) / N * 2 - 1, r = Math.hypot(X, Y), t = Math.atan2(Y, X), [d, k] = near(t + Math.sin(r * 21) * 0.02);
    const ray = d * r < 0.0065 && r < 0.62 + 0.36 * Math.abs(Math.sin(k * 7.7)) ? 1 : 0;
    const rr = r * (1 + 0.05 * Math.cos((t * 17) + k)), step = 0.05 + r * 0.12, ring = Math.abs(rr / step - Math.round(rr / step)) * step < 0.006 && r < 0.75 && Math.sin(k * 3.1 + Math.round(rr / step) * 5.3) > -0.35 ? 1 : 0;
    const o = (y * N + x) * 4; a[o] = a[o + 1] = a[o + 2] = 235; a[o + 3] = clamp(Math.max(ray, ring) * 215 + 150 * Math.exp(-r * r * 160) + 46 * Math.max(0, 1 - r * 1.1), 0, 235);
  }
  const tex = new DataTexture(a, N, N, RGBAFormat, UnsignedByteType);
  tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.colorSpace = SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
  crackMat = new MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 0.6, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  return (crackMat = track(preserveGm(crackMat)));
}

// --- the shape ------------------------------------------------------------------------------------------------------------
const noise = (x, y, z) => Math.sin(13 * x + 2) * Math.sin(11 * y + 4 * z) * 0.6 + Math.sin(29 * z + 5) * Math.sin(23 * x - 17 * y) * 0.4;
/** The hits in the model's own frame (x left, y up, z ahead) and size. */
function placed(dents, kind, box) {
  const hx = box.skin, H = box.max.y - box.min.y;
  return dents.hits.map((h) => {
    const D = crushOf(kind, h.v), end = h.side === "F" || h.side === "B", z = h.u >= 0 ? h.u * box.max.z : -h.u * box.min.z;
    return {
      x: h.w * hx, z, y: box.min.y + Math.min(H * 0.36, 0.75), nx: h.nw, nz: h.nl, // (n: into the body)
      D: Math.min(D, end ? 9 : hx * 0.4), R: h.narrow ? 0.38 + D * 0.5 : Math.min(end ? hx * 1.15 : 1.1, 0.45 + D * 1.6),
      ry: h.narrow ? 2.5 : Math.max(0.55, H * 0.42), L: Math.max(end ? (box.max.z - box.min.z) * 0.32 : hx * 0.9, D * 2.2), scuff: clamp(0.3 + h.v / 9, 0, 1),
    };
  });
}
/** Moves p (model frame) as the hits bend it; → how scuffed it is there (0..1). */
function bend(hits, p) {
  let scuff = 0;
  for (const h of hits) {
    const dx = p.x - h.x, dz = p.z - h.z, s = dx * h.nx + dz * h.nz, t = -dx * h.nz + dz * h.nx, dy = (p.y - h.y) / h.ry, r2 = (t / h.R) ** 2 + dy * dy;
    if (r2 >= 1.4) continue;
    const near = Math.max(0, 1 - Math.max(0, s) / 0.3);
    if (near > 0) scuff = Math.max(scuff, h.scuff * Math.min(1, (1.4 - r2) * 1.3) * near);
    if (r2 >= 1) continue;
    const w = (1 - r2) ** 2, f = clamp(1 - Math.max(0, s) / h.L, 0, 1), d = h.D * w * f, n = noise(p.x, p.y, p.z);
    const k = d * (1 + 0.3 * n);
    p.x += h.nx * k - h.nz * d * 0.12 * n; p.z += h.nz * k + h.nx * d * 0.12 * n;
    p.y += d * (1 - f) * 1.3 * (0.6 + 0.4 * n); // (panels buckle up behind the blow)
  }
  return scuff;
}
const E = 0.012;
const bent = new Vector3(), bu = new Vector3(), bv = new Vector3(), tu = new Vector3(), tv = new Vector3();
/** The normal n at p after bending: that of two bent steps along the surface. */
function bendNormal(hits, p, n, to) {
  tu.set(-n.z, 0, n.x); if (tu.lengthSq() < 0.01) tu.set(1, 0, 0); tu.normalize(); tv.crossVectors(n, tu);
  bent.copy(p); bend(hits, bent);
  bu.copy(p).addScaledVector(tu, E); bend(hits, bu); bv.copy(p).addScaledVector(tv, E); bend(hits, bv);
  to.crossVectors(bu.sub(bent), bv.sub(bent)).normalize();
}

const paneOf = (name, c, box) => { // which pane a glass triangle (centre c, model frame) belongs to
  const door = /_door_(\w)([lr])_/.exec(name);
  if (door) return `${door[2] === "l" ? "L" : "R"}${door[1] === "f" ? "f" : "r"}`;
  if (/_trunk/.test(name)) return "B";
  if (c.y < box.min.y + (box.max.y - box.min.y) * 0.52 && c.z > box.max.z * 0.72) return c.x > 0 ? "lampL" : "lampR"; // (the headlight's cover)
  const L = box.max.z - box.min.z, zc = (box.max.z + box.min.z) / 2;
  return c.z > zc + L * 0.09 && Math.abs(c.x) < box.max.x * 0.8 ? "F" : c.z < zc - L * 0.27 ? "B" : `${c.x > 0 ? "L" : "R"}${c.z > zc - L * 0.04 ? "f" : "r"}`;
};

/** @param v a vehicle() of chars.js. → {set(health), dispose()}. set() draws the health's dents (or none) and returns the
 *  pieces that have just come off: [{object: Mesh placed in the model frame, own: its geometry is its own, part}] */
export function createVehicleDamage(v, kind) {
  let rev = 0, state = null; // state: what to put back
  const root = v.object, seats = new Set(Object.values(v.seats || {})); // (who sits there is no part of it)
  const walk = (o, f) => { if (seats.has(o)) return; f(o); for (const c of [...o.children]) walk(c, f); };
  function restore() {
    if (!state) return;
    for (const [m, g, mat] of state.meshes) { m.geometry.dispose(); m.geometry = g; m.material = wear(mat); }
    for (const [o, p, vis] of state.nodes) { o.position.copy(p); o.visible = vis; }
    for (const m of state.extra) { m.removeFromParent(); m.geometry.dispose(); }
    v.setLights?.broken?.(null);
    state = null; live.delete(api);
  }
  function box() {
    const b = new Box3(), inv = M.copy(root.matrixWorld).invert().clone(), t = new Box3();
    walk(root, (n) => {
      if (!n.isMesh || n.isSprite || /_var_|_veh_/.test(`${n.name}${n.parent?.name}`) || n.name === "_crack") return;
      if (!n.geometry.boundingBox) n.geometry.computeBoundingBox();
      t.copy(n.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(inv, n.matrixWorld)); b.union(t);
    });
    // (the body's own side, mirrors and handlebars off: as far out as it goes at the height of the sills)
    b.skin = 0; const lo = b.min.y + (b.max.y - b.min.y) * 0.2, hi = b.min.y + (b.max.y - b.min.y) * 0.5, zs = (b.max.z - b.min.z) * 0.36;
    walk(root, (n) => {
      if (!n.isMesh || !/_(body|pbr)_?/.test(n.name) || /_glass/.test(n.name)) return;
      const q = n.geometry.attributes.position; M.multiplyMatrices(inv, n.matrixWorld);
      for (let i = 0; i < q.count; i += 3) { V.fromBufferAttribute(q, i).applyMatrix4(M); if (V.y > lo && V.y < hi && Math.abs(V.z) < zs) b.skin = Math.max(b.skin, Math.abs(V.x)); }
    });
    b.skin ||= b.max.x;
    return b;
  }
  function set(health) {
    const d = health?.dents, dead = !!health?.exploded, want = (d?.rev || 0) + (dead ? 0.5 : 0);
    if (want === rev && (!!state || !want)) return [];
    const had = d ? (d.off ||= {}) : {}; // (what already lies somewhere: a model drawn anew does not drop it again)
    restore(); rev = want;
    if (!want) return [];
    while (live.size >= MAX_DAMAGED) [...live][0].dispose();
    live.add(api);
    const rest = [...(v.doors?.values?.() || [])].map((e) => [e.node, e.node.position.clone(), e.node.quaternion.clone(), e]);
    for (const [n, , , e] of rest) { n.position.copy(e.restPos); n.quaternion.copy(e.restQuat); } // (measured shut)
    const wheelQ = (v.wheels || []).map((w) => [w.node, w.node.rotation.clone()]);
    root.updateMatrixWorld(true);
    const B = box(), hits = d ? placed(d, kind, B) : [], inv = new Matrix4().copy(root.matrixWorld).invert();
    state = { meshes: [], nodes: [], extra: [], lost: { ...(d?.lost || {}) } };
    const pieces = [], wheelNodes = new Set((v.wheels || []).map((w) => w.node)), lampAt = v.setLights?.lampAt || {};
    const dark = d ? Object.entries(d.lamps).filter(([k, on]) => on && lampAt[k]).map(([k]) => lampAt[k]) : [];
    const underWheel = (n) => { for (; n && n !== root; n = n.parent) if (wheelNodes.has(n)) return true; return false; };
    const shift = (o) => { // (a thing that keeps its shape: it goes where its place goes)
      o.getWorldPosition(P).applyMatrix4(inv); Q.copy(P); bend(hits, Q);
      if (Q.distanceToSquared(P) < 1e-6) return;
      state.nodes.push([o, o.position.clone(), o.visible]);
      Q.applyMatrix4(root.matrixWorld); o.parent.worldToLocal(Q); o.position.copy(Q);
    };
    const jobs = [];
    walk(root, (n) => {
      if (wheelNodes.has(n)) return void jobs.push(() => shift(n));
      const own = n.parent?.parent === root && /^_veh_|^_var_/.test(n.parent.name);
      if (own) {
        const plate = /^_veh_plate_([FR])_wrap$/.exec(n.name);
        if (plate && state.lost[plate[1] === "F" ? "plateF" : "plateB"]) {
          jobs.push(() => { state.nodes.push([n, n.position.clone(), n.visible]); n.visible = false; });
          if (!had[plate[1] === "F" ? "plateF" : "plateB"]) jobs.push(() => { const q = platePiece(n, inv); if (q) pieces.push(q); });
        } else jobs.push(() => shift(n));
        return;
      }
      if (!n.isMesh || underWheel(n) || inOwn(n, root)) return;
      jobs.push(() => mesh(n, inv, B, hits, d, dark, dead, had, pieces));
    });
    for (const j of jobs) j();
    for (const [n, p, q] of rest) { n.position.copy(p); n.quaternion.copy(q); }
    for (const [n, r] of wheelQ) n.rotation.copy(r);
    v.setLights?.broken?.(dead ? { fL: true, fR: true, rL: true, rR: true } : d?.lamps || null);
    root.updateMatrixWorld(true);
    if (d) d.off = { ...d.lost };
    return pieces;
  }
  const inOwn = (n) => { for (n = n.parent; n && n !== root; n = n.parent) if (/^_veh_|^_var_/.test(n.name)) return true; return false; };

  function mesh(n, inv, B, hits, d, dark, dead, had, pieces) {
    const g = n.geometry, pos = g.attributes.position, nor = g.attributes.normal, N = pos.count, toModel = new Matrix4().multiplyMatrices(inv, n.matrixWorld), back = toModel.clone().invert();
    const glass = /_glass$/i.test(n.name) || n.userData.part === "glass", textured = !!n.material.map || !!n.userData._embeddedPbr;
    // (nothing of this part is near a blow, a dead lamp or a thing that came off: it stays the shared one)
    if (!g.boundingBox) g.computeBoundingBox(); const bb = new Box3().copy(g.boundingBox).applyMatrix4(toModel), near = (x, z, r) => bb.distanceToPoint(V.set(x, clamp(0.6, bb.min.y, bb.max.y), z)) < r;
    if (!dead && !glass && !hits.some((h) => near(h.x, h.z, h.R * 1.2 + 0.3)) && !dark.some((l) => near(l[0], l[2], 0.25)) && !(textured && Object.keys(d.lost).length)) return;
    // (a door's lining, a few big faces: it cannot follow a dent, so it goes in as a whole, or it would show through the skin)
    const stiff = N < 80 && !glass ? hits.filter((h) => { n.getWorldPosition(P).applyMatrix4(inv); return Math.abs(h.nx) > 0.5 && P.x * h.x > 0 && Math.abs(P.z - h.z) < h.R + 1.2; }) : null;
    const at = new Float32Array(N * 3), np = new Float32Array(N * 3), nn = nor ? new Float32Array(N * 3) : null, dent = textured && !glass ? new Float32Array(N * 4) : null;
    const col = !glass ? new Uint8Array(N * 3) : null, c0 = g.attributes.color, old = !!c0 && !textured, nm = new Vector3(), n2 = new Vector3();
    let any = dead;
    const soot = dead ? 0.09 : 1;
    for (let i = 0; i < N; i++) {
      V.fromBufferAttribute(pos, i); P.copy(V).applyMatrix4(toModel); P.toArray(at, i * 3);
      Q.copy(P); const s = stiff ? 0 : bend(hits, Q); if (stiff) for (const h of stiff) Q.x += h.nx * h.D * 1.25;
      const moved = Q.distanceToSquared(P) > 1e-7;
      if (nn) { nm.fromBufferAttribute(nor, i); }
      if (moved) {
        any = true;
        if (nn) { n2.copy(nm).transformDirection(toModel); bendNormal(hits, P, n2, bu); nm.copy(bu).transformDirection(back); }
        V.copy(Q).applyMatrix4(back);
      }
      V.toArray(np, i * 3); if (nn) nm.toArray(nn, i * 3);
      if (dent) { dent[i * 4] = P.x; dent[i * 4 + 1] = P.y; dent[i * 4 + 2] = P.z; dent[i * 4 + 3] = s; if (s > 0) any = true; }
      if (col) {
        let k = dead ? soot * (1 + 0.8 * noise(P.x, P.y, P.z)) + (P.y < 0.4 ? 0.05 : 0) : 1 - 0.25 * s;
        for (const l of dark) if ((P.x - l[0]) ** 2 + (P.y - l[1]) ** 2 + (P.z - l[2]) ** 2 < 0.045) { k *= 0.25; any = true; }
        for (let j = 0; j < 3; j++) col[i * 3 + j] = clamp((old ? c0.getComponent(i, j) : 1) * k * 255, 0, 255);
      }
    }
    // what is taken off: triangles by place
    const ix = g.index, T = (ix ? ix.count : N) / 3, tri = (t, k) => (ix ? ix.getX(t * 3 + k) : t * 3 + k), keep = [], part = {}, crack = {};
    const lost = d?.lost || {}, hx = B.skin, H = B.max.y - B.min.y, bike = hx < 0.55, sx = (i) => at[i * 3], sy = (i) => at[i * 3 + 1] - B.min.y, sz = (i) => at[i * 3 + 2];
    const cls = (i) => {
      if (glass) return null;
      const x = sx(i), y = sy(i), z = sz(i), side = x > 0 ? "mirrorL" : "mirrorR";
      if (lost[side] && (bike ? /_steer/.test(n.name) && y > H * 0.8 && Math.abs(x) > 0.13 : y > H * 0.5 && y < H * 0.85 && z > B.max.z * 0.1 && Math.abs(x) > hx + 0.015)) return side;
      return null;
    };
    for (let t = 0; t < T; t++) {
      const a = tri(t, 0), b = tri(t, 1), c = tri(t, 2);
      if (glass) {
        V.set((sx(a) + sx(b) + sx(c)) / 3, B.min.y + (sy(a) + sy(b) + sy(c)) / 3, (sz(a) + sz(b) + sz(c)) / 3);
        const p = paneOf(n.name, V, B), lv = dead ? 2 : p === "lampL" ? (d?.lamps.fL ? 2 : 0) : p === "lampR" ? (d?.lamps.fR ? 2 : 0) : d?.glass[p] || 0;
        if (lv === 2) { any = true; continue; }
        if (lv === 1) (crack[p] ||= []).push(a, b, c);
        keep.push(a, b, c); continue;
      }
      const q = cls(a) || cls(b) || cls(c);
      if (q) { (part[q] ||= []).push(a, b, c); any = true; continue; }
      if (textured && !bike) for (const [k, z] of [["bumperF", 1], ["bumperB", -1]]) {
        if (!lost[k]) continue;
        const zc = (sz(a) + sz(b) + sz(c)) / 3, y = (sy(a) + sy(b) + sy(c)) / 3;
        if (y > 0.16 && y < 0.34 * H && (z > 0 ? zc > B.max.z - 0.34 : zc < B.min.z + 0.34)) { (part[k] ||= []).push(a, b, c); for (const i of [a, b, c]) { for (let j = 0; j < 3; j++) col[i * 3 + j] = 14; dent[i * 4 + 3] = 0; } any = true; }
      }
      keep.push(a, b, c);
    }
    if (!any && !Object.keys(crack).length) return;
    const out = new BufferGeometry();
    for (const k in g.attributes) out.setAttribute(k, g.attributes[k]);
    out.setAttribute("position", new BufferAttribute(np, 3)); if (nn) out.setAttribute("normal", new BufferAttribute(nn, 3));
    if (col) out.setAttribute("color", new BufferAttribute(col, 3, true));
    if (dent) out.setAttribute("dent", new BufferAttribute(dent, 4));
    if (dead && g.attributes.lamp) out.setAttribute("lamp", new BufferAttribute(new Uint8Array(N), 1));
    out.setIndex(new BufferAttribute(N > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1));
    out.boundingBox = g.boundingBox; out.boundingSphere = g.boundingSphere; out.userData = { ...g.userData };
    state.meshes.push([n, g, n.material]);
    n.geometry = out; if (dent) n.material = wear(scuffMat(n.material));
    for (const [k, idx] of Object.entries(crack)) webOn(n, np, nn, at, idx, k, hits);
    for (const [k, idx] of Object.entries(part)) if (!had[k] && idx.length > 30) pieces.push(piece(out, idx, toModel, n.material, k.slice(0, -1), k));
  }
  /** The web of cracks over one pane, centred where the blow came closest. */
  function webOn(n, np, nn, at, idx, pane, hits) {
    const g = new BufferGeometry(), p = [], q = [], uv = [], flat = pane === "F" || pane === "B";
    let cx = 0, cy = 0, best = 1e9; const h = hits.reduce((a, b) => (b.scuff > (a?.scuff ?? 0) ? b : a), null) || { x: 0, z: 0 };
    for (const i of idx) { const e = (at[i * 3] - h.x) ** 2 + (at[i * 3 + 2] - h.z) ** 2 - at[i * 3 + 1] * 0.4; if (e < best) { best = e; cx = flat ? at[i * 3] * 0.75 : at[i * 3 + 2]; cy = at[i * 3 + 1]; } }
    for (const i of idx) { p.push(np[i * 3], np[i * 3 + 1], np[i * 3 + 2]); if (nn) q.push(nn[i * 3], nn[i * 3 + 1], nn[i * 3 + 2]); uv.push(((flat ? at[i * 3] : at[i * 3 + 2]) - cx) / 1.5 + 0.5, (at[i * 3 + 1] - cy) / 1.1 + 0.5); }
    g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3)); if (nn) g.setAttribute("normal", new BufferAttribute(new Float32Array(q), 3)); g.setAttribute("uv", new BufferAttribute(new Float32Array(uv), 2));
    const m = new Mesh(g, wear(crackMaterial())); m.name = "_crack"; m.renderOrder = (n.renderOrder || 0) + 1; n.add(m); state.extra.push(m);
  }
  const api = { set, get drawn() { return !!state; }, dispose() { restore(); rev = 0; } };
  return api;
}
/** The triangles idx of g as a piece of its own, about its middle (m: g's frame → the model's). */
function piece(g, idx, m, material, part, key) {
  const map = new Map(), out = new BufferGeometry(), ids = [], I = [];
  for (const i of idx) { let k = map.get(i); if (k === undefined) { map.set(i, (k = ids.length)); ids.push(i); } I.push(k); }
  for (const k in g.attributes) { const a = g.attributes[k], b = new BufferAttribute(new a.array.constructor(ids.length * a.itemSize), a.itemSize, a.normalized); ids.forEach((i, j) => { for (let c = 0; c < a.itemSize; c++) b.setComponent(j, c, a.getComponent(i, c)); }); out.setAttribute(k, b); }
  if (part === "bumper" && out.attributes.color) out.attributes.color.array.fill(235); // (what stays on the vehicle is the dark beam behind it)
  out.setIndex(I); out.applyMatrix4(m);
  return centred(out, material, part, key);
}
function centred(g, material, part, key = part) {
  g.computeBoundingBox(); g.boundingBox.getCenter(P); const at = P.toArray();
  g.translate(-P.x, -P.y, -P.z); g.computeBoundingSphere();
  const object = new Mesh(g, material); object.position.set(...at);
  return { object, own: true, part, key };
}
/** A plate's backing with its face on it. */
function platePiece(wrap, inv) {
  const [face, back] = wrap.children; if (!back) return null;
  const o = back.clone(), f = face.clone(); back.updateMatrix(); face.updateMatrix();
  f.matrix.copy(back.matrix).invert().multiply(face.matrix).decompose(f.position, f.quaternion, f.scale); o.add(f);
  M.multiplyMatrices(inv, back.matrixWorld).decompose(o.position, o.quaternion, o.scale);
  return { object: o, own: false, part: "plate" };
}
