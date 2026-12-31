// What the hero's flight and blows stir up (features/superhero.js): the dust of the very ground struck, grit, drops over water, sparks off
// metal, cracks that close again, thin streaks of air at speed. Lit by the scene's own sun and sky like everything else, so dust is brown at
// noon and dim at night; nothing glows but a spark, nothing flashes. A few pools of instances, nothing drawn when nothing flies.
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3 } from "../../../vendor/three/three.module.js";
import { track } from "../look/shade.js";
import { skirt } from "../../../core/rules/material.js";

/** What a blow raises by the ground it hits (world.js groundKind): dust and grit as linear colours; wet: drops with it. */
export const GROUND = {
  pave: { dust: [0.5, 0.46, 0.41], grit: [0.32, 0.3, 0.28], much: 1 }, soil: { dust: [0.45, 0.33, 0.22], grit: [0.27, 0.19, 0.12], much: 1.3 },
  park: { dust: [0.36, 0.32, 0.2], grit: [0.12, 0.16, 0.05], much: 0.9 }, water: { dust: [0.8, 0.86, 0.88], grit: null, much: 0.7, drops: 1 },
};
/** The ground's row, rain (0..1) laying the dust and throwing drops instead. Pure. */
export function raised(kind, rain = 0) { const G = GROUND[kind] || GROUND.pave; return rain > 0.1 && !G.drops ? { ...G, much: G.much * 0.35, drops: 0.5 } : G; }

const V = new Vector3(), D = new Vector3(), S1 = new Vector3(), X = new Vector3(), Z = new Vector3(), M = new Matrix4(), Q = new Quaternion(), Q2 = new Quaternion(), AX = new Vector3(0, 0, 1), rnd = Math.random;
/** A material whose instances have their own share of opacity (`al`), lit as level ground is, whichever way they face the eye. */
function lit(m, shade = false) {
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float al;\nvarying float vAl;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAl = al;").replace("#include <defaultnormal_vertex>", "vec3 transformedNormal = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);");
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vAl;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.a *= vAl;").replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);").replace("#include <lights_fragment_begin>", shade ? "$&" : "#define receiveShadow false\n#include <lights_fragment_begin>\n#undef receiveShadow") // (a tree's shadow would cut a sprite into slanting stripes);
  };
  m.customProgramCacheKey = () => `herofx${+shade}`; return m;
}
function puffMap() {
  const c = document.createElement("canvas"), N = 128, g = c.getContext("2d"); c.width = c.height = N;
  for (let i = 0; i < 60; i++) { const a = i * 2.4 + (i % 5) * 0.5, r = Math.sqrt(i / 60) * (30 + ((i * 11) % 17)), x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, R = 7 + ((i * 7) % 13), f = g.createRadialGradient(x, y, 0, x, y, R); f.addColorStop(0, "rgba(255,255,255,.26)"); f.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = f; g.fillRect(0, 0, N, N); }
  return new CanvasTexture(c);
}
function crackMap() {
  const c = document.createElement("canvas"), N = 512, g = c.getContext("2d"); c.width = c.height = N; g.translate(N / 2, N / 2); g.strokeStyle = "#17130f"; g.lineCap = "round"; let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const arm = (x, y, a, l, w) => { for (let i = 0; i < 7 && w > 0.3; i++) { const n = l * (0.6 + R() * 0.6), x1 = x + Math.cos(a) * n, y1 = y + Math.sin(a) * n; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x1, y1); g.stroke(); if (R() < 0.45) arm(x1, y1, a + (R() < 0.5 ? 0.7 : -0.7), l * 0.6, w * 0.55); x = x1; y = y1; a += (R() - 0.5) * 0.8; w *= 0.78; } };
  for (let i = 0; i < 13; i++) arm(0, 0, (i / 13) * 6.283 + R() * 0.3, 22 + R() * 14, 3.4);
  const f = g.createRadialGradient(0, 0, 0, 0, 0, 90); f.addColorStop(0, "rgba(30,24,18,.55)"); f.addColorStop(1, "rgba(30,24,18,0)"); g.fillStyle = f; g.fillRect(-256, -256, N, N);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; return t;
}

/** @param W the open world. → {burst, wall, sparks, gust, streak, trail, step, dispose}. Places in map metres, heights over the sea. */
export function createHeroFx(W) {
  const scene = W.scene, own = [], keep = (x) => (own.push(x), x), quad = keep(new PlaneGeometry(1, 1)), map = keep(puffMap());
  const P = { transparent: true, depthWrite: false, side: DoubleSide }, std = (o, shade) => keep(track(lit(new MeshStandardMaterial({ roughness: 1, metalness: 0, ...o }), shade)));
  /** n instances that fly as points {p, v, t, life, s0, s1, a, g: weight, drag, c}. how: "puff" (faces the eye), "streak" (lies along its way), "chip" (a stone that tumbles and lies). */
  function pool(n, how, geo, mat) {
    geo = keep(geo.clone()); const al = new InstancedBufferAttribute(new Float32Array(n), 1), mesh = new InstancedMesh(geo, mat, n), list = []; geo.setAttribute("al", al); mesh.setColorAt(0, { r: 1, g: 1, b: 1, toArray(a, i) { a[i] = a[i + 1] = a[i + 2] = 1; } });
    mesh.frustumCulled = false; mesh.visible = false; mesh.count = 0; mesh.renderOrder = 5; mesh.receiveShadow = how === "chip"; mesh.name = `hero-${how}`; scene.add(mesh); own.push({ dispose() { mesh.removeFromParent(); mesh.dispose(); } });
    return {
      mesh, list, add(o) { if (list.length >= n) list.shift(); list.push({ t: 0, g: 0, drag: 0, r: rnd() * 6.283, w: (rnd() - 0.5) * 1.6, floor: -1e9, ...o }); },
      step(dt, cam, off) {
        let k = 0; for (let i = list.length; i--;) if ((list[i].t += dt) >= list[i].life) list.splice(i, 1);
        for (const q of list) {
          const f = Math.exp(-q.drag * dt); q.v[0] *= f; q.v[1] *= f; q.v[2] = q.v[2] * f - q.g * dt; const [ax, ay] = skirt(q.p[0], q.p[1], q.v[0] * dt, q.v[1] * dt, (x, y) => !!W.shut?.(x, y, q.p[2])); q.p[0] += ax; q.p[1] += ay; q.p[2] += q.v[2] * dt;
          if (q.p[2] < q.floor) { q.p[2] = q.floor; if (how === "chip") { q.v[2] *= -0.25; q.v[0] *= 0.5; q.v[1] *= 0.5; } else if (how === "streak") q.t = q.life; else q.v[2] = 0; }
          const u = q.t / q.life, s = q.s0 + (q.s1 - q.s0) * (1 - (1 - u) ** 2.2); V.set(q.p[0], q.p[2], -q.p[1]); let a = q.a * (how === "chip" ? 1 : Math.min(1, u * 9) * (1 - u) ** 1.3);
          if (off) { D.copy(off).sub(cam.position); const t = Math.max(0, Math.min(1, Z.copy(V).sub(cam.position).dot(D) / (D.lengthSq() || 1))), near = Z.copy(cam.position).addScaledVector(D, t).distanceTo(V) - (how === "puff" ? s * 0.35 : 0); a *= Math.max(0, Math.min(1, (near - 0.75) * 2)); } // (nothing is drawn over the hero's cape, nor between it and the eye)
          if (how === "puff") { q.r += q.w * f * dt; Q.copy(cam.quaternion).multiply(Q2.setFromAxisAngle(AX, q.r)); S1.set(s, s, s); }
          else if (how === "chip") { const m = Math.hypot(...q.v); q.r += m * 2 * dt; Q.setFromAxisAngle(X.set(Math.sin(q.w * 9), 0.3, Math.cos(q.w * 9)).normalize(), q.r); S1.setScalar(s * Math.min(1, (1 - u) * 5)); }
          else { D.set(q.v[0], q.v[2], -q.v[1]); const m = D.length() || 1; D.divideScalar(m); Z.copy(cam.position).sub(V); X.crossVectors(D, Z).normalize(); Z.crossVectors(X, D); M.makeBasis(X, D, Z); Q.setFromRotationMatrix(M); S1.set(s, q.len ?? Math.min(0.5, m * 0.02), 1); }
          M.compose(V, Q, S1); mesh.setMatrixAt(k, M); mesh.instanceColor.array.set(q.c, k * 3); al.array[k++] = a;
        }
        mesh.count = k; mesh.visible = k > 0; if (k) { mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = al.needsUpdate = true; }
      },
    };
  }
  const puffs = pool(420, "puff", quad, std({ map, ...P })), chips = pool(160, "chip", new OctahedronGeometry(0.5), std({ transparent: false }, true)), drops = pool(300, "streak", quad, std(P)), sparks = pool(90, "streak", quad, keep(lit(new MeshBasicMaterial({ ...P, toneMapped: true }))));
  const rain = () => W.weather?.().rain || 0, at = (x, y) => Math.max(W.surface(x, y), W.water?.(x, y) ?? -1e9), kind = (x, y) => (W.water?.(x, y) != null ? "water" : W.groundKind?.(x, y) || "pave");
  const cracks = []; let crackGeo = null, crackTex = null;
  function crack(x, y, r) { // (it closes as everything comes back: rewind.js; the road's surface itself breaks later)
    crackGeo ||= keep(new PlaneGeometry(2, 2).rotateX(-Math.PI / 2)); crackTex ||= keep(crackMap()); if (cracks.length > 5) cracks.shift().m.removeFromParent();
    const m = new Mesh(crackGeo, new MeshStandardMaterial({ map: crackTex, transparent: true, opacity: 0, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })), g = at(x, y), e = 0.6, sx = (at(x + e, y) - at(x - e, y)) / (2 * e), sy = (at(x, y + e) - at(x, y - e)) / (2 * e);
    m.position.set(x, g + 0.03, -y); m.quaternion.setFromUnitVectors(V.set(0, 1, 0), D.set(-sx, 1, sy).normalize()); m.scale.setScalar(r); m.receiveShadow = true; m.renderOrder = 2; scene.add(m); cracks.push({ m, t: 0, r });
  }
  const ribbons = [0, 1].map(() => {
    const n = 26, pos = new BufferAttribute(new Float32Array(n * 6), 3), al = new BufferAttribute(new Float32Array(n * 2), 1), g = keep(new BufferGeometry()), ix = []; for (let i = 0; i + 1 < n; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    g.setAttribute("position", pos); g.setAttribute("al", al); g.setAttribute("normal", new BufferAttribute(new Float32Array(n * 6).map((_, i) => +(i % 3 === 1)), 3)); g.setIndex(ix); const m = new Mesh(g, std({ color: "#f2f6f8", ...P })); m.frustumCulled = false; m.visible = false; m.renderOrder = 5; m.name = "hero-trail"; scene.add(m); own.push({ dispose() { m.removeFromParent(); } });
    return { m, pos, al, n, L: [], on: 0 };
  });
  const tint = (c) => { const k = 0.85 + rnd() * 0.3; return c.map((v) => v * k); };
  const api = {
    kind, puffs, chips, drops, sparkPool: sparks, cracks, ribbons,
    /** The ground gives off its dust at (x, y): r m wide, k 0..1 strong; dir [east, north]: mostly that way, null: a ring. marks: it cracks. */
    burst(x, y, r, k, dir = null, marks = false) {
      const what = kind(x, y), G = raised(what, rain()), g = at(x, y), n = Math.round((20 + 80 * k) * G.much), a0 = dir ? Math.atan2(dir[1], dir[0]) : 0;
      for (let i = 0; i < n; i++) { const a = dir ? a0 + (rnd() - 0.5) * 1.5 : (i / n) * 6.283 + rnd() * 0.3, d = dir ? rnd() * r * 0.6 : 0.8 + rnd() * r * 0.25, v = (0.25 + rnd() * 1.15) * r * (dir ? 1.3 : 1.7), s = 0.6 + rnd() * 0.7; puffs.add({ p: [x + Math.cos(a) * d, y + Math.sin(a) * d, g + s * 0.45 + rnd() * 0.3], v: [Math.cos(a) * v, Math.sin(a) * v, 0.4 + rnd() * (0.6 + 1.8 * k)], life: 0.9 + rnd() * (0.8 + k), s0: s, s1: s * 2.4 + r * 0.2, a: 0.13 + 0.09 * k, drag: 2.6, g: -0.1, floor: g + s * 0.45, c: tint(G.dust) }); }
      if (G.grit) for (let i = 0, m = Math.round(6 + 44 * k); i < m; i++) { const a = dir ? a0 + (rnd() - 0.5) * 1.2 : rnd() * 6.283, v = (1 + rnd() * 3) * (1 + 1.6 * k); chips.add({ p: [x + Math.cos(a) * 0.7, y + Math.sin(a) * 0.7, g + 0.1], v: [Math.cos(a) * v, Math.sin(a) * v, 1.5 + rnd() * 4.5 * (0.4 + k)], life: 1.6 + rnd() * 1.6, s0: 0.02 + rnd() * rnd() * 0.09, s1: 0.03, a: 1, g: 9.81, floor: g + 0.015, c: tint(G.grit) }); }
      if (G.drops) { W.splash?.(x, y, 0.6 + k * 1.4); for (let i = 0, m = Math.round((30 + 130 * k) * G.drops); i < m; i++) { const a = rnd() * 6.283, v = (0.6 + rnd() * 1.6) * (1 + r * 0.3); drops.add({ p: [x + Math.cos(a) * r * 0.2 * rnd(), y + Math.sin(a) * r * 0.2 * rnd(), g + 0.05], v: [Math.cos(a) * v, Math.sin(a) * v, (2 + rnd() * 6) * (0.45 + k)], life: 1.6, s0: 0.008 + rnd() * 0.012, s1: 0.007, a: 0.6, g: 9.81, floor: g, c: [0.85, 0.92, 0.95] }); } }
      if (marks && what === "pave") crack(x, y, Math.min(3.2, r * 0.4));
    },
    /** A blow on a wall at p with its outward normal (nx, ny): plaster dust and grit fall down its foot; w × h: the hole it broke, the dust rolls out of all of it and hangs. */
    wall(p, nx, ny, k, w = 0, h = 0) {
      const a0 = Math.atan2(ny, nx), g = at(p[0] + nx * 0.3, p[1] + ny * 0.3);
      for (let i = 0, n = 10 + 30 * k; i < n; i++) { const a = a0 + (rnd() - 0.5) * 2.4, v = 0.6 + rnd() * 2.4; puffs.add({ p: [p[0] + nx * 0.2, p[1] + ny * 0.2, p[2] + (rnd() - 0.5) * 0.4], v: [Math.cos(a) * v, Math.sin(a) * v, (rnd() - 0.4) * 1.6], life: 0.8 + rnd() * 1.2, s0: 0.25, s1: 0.9 + k, a: 0.4, drag: 2.4, g: 0.25, floor: g + 0.1, c: [0.56, 0.53, 0.48] }); }
      for (let i = 0, n = Math.min(90, 9 * w * h); i < n; i++) { const u = (rnd() - 0.5) * w, v = 0.8 + rnd() * 3.2, a = a0 + (rnd() - 0.5) * 1.3, s = 0.5 + rnd() * 0.6; puffs.add({ p: [p[0] - ny * u + nx * 0.1, p[1] + nx * u + ny * 0.1, Math.max(g + s * 0.5, p[2] + (rnd() - 0.5) * h)], v: [Math.cos(a) * v, Math.sin(a) * v, (rnd() - 0.3) * 0.9], life: 1.4 + rnd() * 2, s0: s, s1: s * 2.2 + 0.6, a: 0.3, drag: 1.9, g: 0.12, floor: g + s * 0.45, c: tint([0.6, 0.57, 0.52]) }); }
      for (let i = 0, n = 8 + 26 * k; i < n; i++) { const a = a0 + (rnd() - 0.5) * 2, v = 0.6 + rnd() * 3; chips.add({ p: [p[0] + nx * 0.15, p[1] + ny * 0.15, p[2]], v: [Math.cos(a) * v, Math.sin(a) * v, rnd() * 2.5], life: 2 + rnd(), s0: 0.02 + rnd() * 0.05, s1: 0.03, a: 1, g: 9.81, floor: g + 0.015, c: [0.45, 0.42, 0.38] }); }
    },
    /** Metal on the move: a few sparks along (dx, dy). */
    sparks(p, dx, dy, k) { for (let i = 0, n = 8 + 22 * k; i < n; i++) { const a = Math.atan2(dy, dx) + (rnd() - 0.5) * 2.2, v = 2 + rnd() * 6; sparks.add({ p: [...p], v: [Math.cos(a) * v, Math.sin(a) * v, rnd() * 4], life: 0.25 + rnd() * 0.45, s0: 0.014, s1: 0.006, a: 0.9, g: 9.81, drag: 0.8, c: [1, 0.62 + rnd() * 0.2, 0.28] }); } },
    /** The air a charged blow pushes ahead of it from p along dir (unit, 3): thin streaks and a breath of haze. */
    gust(p, dir, r, k) {
      const side = Math.hypot(dir[0], dir[1]) || 1, a = [-dir[1] / side, dir[0] / side, 0], b = [-dir[2] * a[1], dir[2] * a[0], dir[0] * a[1] - dir[1] * a[0]];
      for (let i = 0, n = 8 + 34 * k; i < n; i++) { const t = rnd() * 6.283, q = 0.25 + rnd() * 0.5, c = Math.cos(t) * q, s = Math.sin(t) * q, v = r * (3 + rnd() * 3), w = dir.map((d, j) => d + (a[j] * c + b[j] * s) * 0.35); drops.add({ p: p.map((x, j) => x + dir[j] * 0.7 + a[j] * c + b[j] * s), v: w.map((x) => x * v), life: 0.3 + rnd() * 0.2, s0: 0.012, s1: 0.03, len: 0.5 + rnd() * 0.9 * k, a: 0.22, drag: 3, c: [0.92, 0.94, 0.95] }); }
      for (let i = 0, n = 10 * k; i < n; i++) { const t = (i / n) * 6.283, v = 5 + 6 * k; puffs.add({ p: p.map((x, j) => x + dir[j] * 1.1 + (a[j] * Math.cos(t) + b[j] * Math.sin(t)) * 0.4), v: dir.map((d, j) => d * v + (a[j] * Math.cos(t) + b[j] * Math.sin(t)) * 2.6), life: 0.5, s0: 0.3, s1: 1.5, a: 0.1, drag: 3, c: [0.85, 0.87, 0.88] }); }
    },
    /** Air rushing past who flies at velocity v (m/s) from p. */
    streak(p, v) { const m = Math.hypot(...v), a = rnd() * 6.283, r = 1.6 + rnd() * 4, d = 8 + rnd() * 14; drops.add({ p: [p[0] + (v[0] / m) * d + Math.cos(a) * r, p[1] + (v[1] / m) * d + Math.sin(a) * r, p[2] + (v[2] / m) * d + (rnd() - 0.4) * r], v: v.map((x) => -x * 0.35), life: 0.45, s0: 0.012, s1: 0.012, len: 0.8 + m * 0.035, a: 0.16, c: [0.92, 0.94, 0.95] }); },
    /** The two trails from the points A (scene) while `on` (0..1); they thin out behind. */
    trail(A, on, dt, cam) {
      ribbons.forEach((R, i) => {
        R.on += (on - R.on) * Math.min(1, dt * 6); if (R.on > 0.01) { R.L.unshift(A[i].clone()); if (R.L.length > R.n) R.L.pop(); } else R.L.length = 0; R.m.visible = R.L.length > 2; if (!R.m.visible) return;
        for (let k = 0; k < R.n; k++) { const j = Math.min(k, R.L.length - 1), p = R.L[j], q = R.L[Math.min(j + 1, R.L.length - 1)], u = k / (R.n - 1), w = 0.012 + 0.05 * u; D.copy(p).sub(q); if (D.lengthSq() < 1e-8) D.set(0, 1, 0); Z.copy(cam.position).sub(p); X.crossVectors(D, Z).normalize().multiplyScalar(w); R.pos.array.set([p.x + X.x, p.y + X.y, p.z + X.z, p.x - X.x, p.y - X.y, p.z - X.z], k * 6); R.al.array[k * 2] = R.al.array[k * 2 + 1] = 0.42 * R.on * (1 - u) ** 1.4 * Math.min(1, u * 5); }
        R.pos.needsUpdate = R.al.needsUpdate = true;
      });
    },
    busy: () => cracks.length > 0 || [puffs, chips, drops, sparks].some((q) => q.list.length) || ribbons.some((r) => r.m.visible),
    /** Every kind drawn once as nothing. */
    warm(on) { M.makeScale(0, 0, 0); for (const q of [puffs, chips, drops, sparks]) { q.mesh.setMatrixAt(0, M); q.mesh.instanceMatrix.needsUpdate = true; q.mesh.count = +on; q.mesh.visible = on; } for (const r of ribbons) r.m.visible = on; },
    /** off: the hero's middle (scene): nothing is drawn over it. */
    step(dt, cam, off = null) {
      for (const q of [puffs, chips, drops, sparks]) q.step(dt, cam, off);
      for (let i = cracks.length; i--;) { const c = cracks[i], u = (c.t += dt); if (u > 8) { c.m.removeFromParent(); c.m.material.dispose(); cracks.splice(i, 1); continue; } const back = Math.max(0, (u - 6.8) / 1.2); c.m.material.opacity = 0.8 * Math.min(1, u * 12) * (1 - back); c.m.scale.setScalar(c.r * Math.min(1, 0.4 + u * 6) * (1 - 0.7 * back * back)); }
    },
    dispose() { for (const c of cracks) { c.m.removeFromParent(); c.m.material.dispose(); } cracks.length = 0; for (const o of own) o.dispose(); },
  };
  return api;
}
