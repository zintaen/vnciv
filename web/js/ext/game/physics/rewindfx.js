// What time running back looks like (returns.js, for every kind of thing alike): a pale gold trail after each piece, dust and
// drops that gather into it, a line of light closing round each dent, and for large things the face of a bronze drum, faint, on the
// ground when the last piece has fitted. Never the whole screen, no flash. In normal play only a very faint trail; all of it in the
// superhero mode. The nearest few at a time (physics.json rewindfx). Two meshes, filled each frame, nothing drawn when nothing goes back.
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "../../../vendor/three/three.module.js";
import { hullOf } from "../drive/crash.js";

const SEG = 14, DUST = 10, EDGE = 18, GOLD = [1, 0.86, 0.56], EARTH = [0.8, 0.73, 0.62], DROP = [0.78, 0.9, 0.97];
const hash = (n) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };

/** The drum's face, own drawing: a star of fourteen rays, bands of ladders, linked circles and flying birds. Grey on nothing, 512 px. */
export function drumFace() {
  const c = document.createElement("canvas"), N = 512, g = c.getContext("2d"), T = Math.PI * 2; c.width = c.height = N; g.translate(N / 2, N / 2); g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = 2.5; const ring = (r) => { g.beginPath(); g.arc(0, 0, r, 0, T); g.stroke(); };
  g.beginPath(); for (let i = 0; i < 28; i++) { const a = (i * T) / 28, r = i % 2 ? 20 : 66; g[i ? "lineTo" : "moveTo"](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill();
  for (const r of [74, 80, 104, 110, 166, 172, 196, 202, 226, 250]) ring(r);
  for (const [r0, r1, n] of [[82, 102, 72], [204, 224, 120]]) for (let i = 0; i < n; i++) { const a = (i * T) / n; g.beginPath(); g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); g.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); g.stroke(); }
  for (let i = 0; i < 44; i++) { const a = (i * T) / 44; g.beginPath(); g.arc(Math.cos(a) * 184, Math.sin(a) * 184, 8, 0, T); g.stroke(); g.beginPath(); g.arc(Math.cos(a) * 184, Math.sin(a) * 184, 2.5, 0, T); g.fill(); }
  for (let i = 0; i < 10; i++) { g.save(); g.rotate((i * T) / 10); g.translate(0, -138); g.beginPath(); g.moveTo(-34, 2); g.lineTo(-12, -3); g.quadraticCurveTo(0, -24, 14, -20); g.lineTo(6, -3); g.lineTo(18, 0); g.lineTo(34, 9); g.lineTo(14, 7); g.quadraticCurveTo(2, 22, -8, 18); g.lineTo(-6, 5); g.closePath(); g.fill(); g.restore(); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4; return t;
}

/** @param at(b, p): the middle of thing b whose pose is at p (scene metres); K: physics.json rewindfx; full(): all of it, or only the faint trail. */
export function createRewindFx(S, W, returns, at, K, full) {
  const quads = K.things * (SEG + DUST) + K.things * EDGE, pos = new BufferAttribute(new Float32Array(quads * 12), 3), col = new BufferAttribute(new Float32Array(quads * 16), 4), geo = new BufferGeometry(), ix = new Uint32Array(quads * 6);
  for (let i = 0; i < quads; i++) ix.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6); geo.setAttribute("position", pos); geo.setAttribute("color", col); geo.setIndex(new BufferAttribute(ix, 1));
  const mesh = new Mesh(geo, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide })); mesh.frustumCulled = false; mesh.visible = false; mesh.name = "rewind"; mesh.renderOrder = 4; W.scene.add(mesh);
  const drums = [], had = new Map(), p = [0, 0, 0], q = [0, 0, 0, 1], X = [0, 0, 0], a = [0, 0, 0], b = [0, 0, 0]; let n = 0, face = null, geoD = null;
  const quad = (v, c, al0, al1 = al0) => { if (n >= quads) return; pos.array.set(v, n * 12); for (let k = 0; k < 4; k++) { const o = n * 16 + k * 4; col.array[o] = c[0]; col.array[o + 1] = c[1]; col.array[o + 2] = c[2]; col.array[o + 3] = k < 2 ? al0 : al1; } n++; };
  /** A strip from u to v, w wide, its flat side to the eye E. */
  const strip = (u, v, w0, w1, E, c, al0, al1) => { const d = [v[0] - u[0], v[1] - u[1], v[2] - u[2]], e = [E.x - u[0], E.y - u[1], E.z - u[2]], s = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]], L = Math.hypot(...s); if (L < 1e-6) return; s.forEach((x, i) => { s[i] = x / L; }); quad([u[0] + s[0] * w0, u[1] + s[1] * w0, u[2] + s[2] * w0, u[0] - s[0] * w0, u[1] - s[1] * w0, u[2] - s[2] * w0, v[0] + s[0] * w1, v[1] + s[1] * w1, v[2] + s[2] * w1, v[0] - s[0] * w1, v[1] - s[1] * w1, v[2] - s[2] * w1], c, al0, al1); };
  const drum = (x, y) => { if (drums.length >= K.drums) return; face ||= drumFace(); geoD ||= new PlaneGeometry(1, 1).rotateX(-Math.PI / 2); const m = new Mesh(geoD, new MeshBasicMaterial({ map: face, color: "#ffd98a", transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 })); m.position.set(x, W.surface(x, y) + 0.04, -y); m.renderOrder = 3; W.scene.add(m); drums.push({ m, t: 0 }); };

  return {
    mesh, drums, get quads() { return n; },
    step(dt) {
      n = 0; const all = full(), E = W.camera.position;
      for (const H of returns.heaps) { H.stood = H.at === H.seenAt ? (H.stood || 0) + dt : 0; H.seenAt = H.at; } // (s its clock has stood: held by somebody in the way, the trail goes out; it hung in the air as a thread)
      if (returns.heaps.size) {
        const L = []; for (const H of returns.heaps) for (const t of H.list) { t.way.at(H.at, p, q); const m = at(t, p, X); L.push([Math.hypot(m[0] - E.x, m[1] - E.y, m[2] - E.z), H, t, [...m]]); }
        L.sort((u, v) => u[0] - v[0]);
        for (const [d, H, t, m] of L.slice(0, K.things)) {
          if (d > K.far) break; const k = Math.min(1, H.play.played / H.play.length), big = t.size !== "small" && t.size, al = (all ? K.trail : K.faint) * Math.max(0, 1 - H.stood / 0.4) * Math.min(1, (K.far - d) / 8), wd = big ? K.wide * 2 : K.wide;
          b[0] = m[0]; b[1] = m[1]; b[2] = m[2]; // the trail: where it was during the last moments of the way back
          for (let i = 1; i <= SEG; i++) { t.way.at(H.play.ahead(-i * K.tail / SEG), p, q); const c = at(t, p, a); if (Math.hypot(c[0] - b[0], c[1] - b[1], c[2] - b[2]) > 0.004) { const f0 = 1 - (i - 1) / SEG, f1 = 1 - i / SEG; strip(b, c, wd * f0, wd * f1, E, GOLD, al * f0 * f0, al * f1 * f1); } b[0] = c[0]; b[1] = c[1]; b[2] = c[2]; }
          if (!all) continue;
          const wet = W.water?.(m[0], -m[2]) != null, R = big ? 1.6 : 0.7, g = W.surface(m[0], -m[2]); // dust (drops, over water): from all round into the piece
          for (let i = 0; i < DUST; i++) { const s = hash(i + 1 + (t.fx ||= Math.random() * 1e4)), u = (k * 1.6 + s) % 1, r = R * (1 - u) ** 1.4 * (0.5 + s), an = s * 44 + u * 2.5, x = m[0] + Math.cos(an) * r, z = m[2] + Math.sin(an) * r, y = Math.max(g + 0.03, m[1] + (wet ? 0.4 : 0.15) * R * (1 - u) * (hash(i * 7) - 0.4)), w = (wet ? 0.012 : 0.03) * (big ? 1.5 : 1) * (1.2 - u); a[0] = x; a[1] = y - w; a[2] = z; b[0] = x; b[1] = y + w; b[2] = z; strip(a, b, w, w, E, wet ? DROP : EARTH, K.dust * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, k * 1.05)), K.dust * Math.sin(Math.PI * u) * Math.sin(Math.PI * Math.min(1, k * 1.05))); }
          const v = t.v && t.o, B = v && hullOf(v); for (const h of (B && v.health?.dents?.hits || []).slice(0, 2)) { // the light's edge that closes round a dent and goes out
            const ph = Math.min(1, k * 1.15), rr = 0.45 * (1 - ph) + 0.04, c = Math.cos(v.h), s = Math.sin(v.h), end = h.side === "F" || h.side === "B", U = h.u * B[0] / 2, V = h.w * B[1] / 2, cx = v.x + c * U - s * V, cy = v.y + s * U + c * V, y0 = W.surface(v.x, v.y) + 0.62, tx = end ? -s : c, ty = end ? c : s, o = 0.03 * Math.sign(end ? h.u : h.w), nx = (end ? c : -s) * o, ny = (end ? s : c) * o, P = (j) => { const e = (j * 2 * Math.PI) / EDGE; return [cx + nx + tx * Math.cos(e) * rr, y0 + Math.sin(e) * rr, -(cy + ny + ty * Math.cos(e) * rr)]; }, run = ph * EDGE * 3;
            for (let j = 0; j < EDGE; j++) { const f = K.edge * (0.35 + 0.65 * (1 - ((run - j) % EDGE + EDGE) % EDGE / EDGE)) * (1 - ph ** 6); strip(P(j), P(j + 1), 0.012, 0.012, E, GOLD, f, f); } }
        }
      }
      // whose heap is done: the drum's face under the largest things
      for (const [H, L] of had) if (!returns.heaps.has(H)) { had.delete(H); if (all && H.done && L) drum(L[0], L[1]); }
      for (const H of returns.heaps) if (H.size !== "small") { const t = H.list.reduce((u, v) => (SIZE(v) > SIZE(u) ? v : u)); t.way.at(t.way.from, p, q); const c = at(t, p, X); had.set(H, [c[0], -c[2]]); }
      for (let i = drums.length; i--;) { const D = drums[i], u = (D.t += dt) / K.ring; if (u >= 1) { D.m.removeFromParent(); D.m.material.dispose(); drums.splice(i, 1); continue; } D.m.material.opacity = K.drum * Math.min(1, u * 5) * (1 - u) ** 1.5; D.m.scale.setScalar(K.wideRing * (0.85 + 0.25 * Math.sqrt(u))); }
      mesh.visible = n > 0; if (n) { geo.setDrawRange(0, n * 6); pos.needsUpdate = col.needsUpdate = true; }
    },
    dispose() { mesh.removeFromParent(); geo.dispose(); mesh.material.dispose(); for (const D of drums) { D.m.removeFromParent(); D.m.material.dispose(); } drums.length = 0; geoD?.dispose(); face?.dispose(); },
  };
}
const SIZE = (t) => (t.size === "building" ? 2 : t.size === "vehicle" ? 1 : 0);
