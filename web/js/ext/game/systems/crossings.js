// The level crossings (world/crossings.js plans them, from web/data/game/crossings.json): barriers in red and white, the two
// red lamps that flash in turn, the bell (silent for now) and the cross of W.242. They follow the trains' timetable
// (systems/vessels.js w.onRoad sets each one's eta): lamps 75 s before the train, the arms from the right first, closed 62 s
// before it, open again once it has passed. An arm never comes down on somebody under it.
import { BoxGeometry, CylinderGeometry, InstancedMesh, MeshBasicMaterial, Color } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { tmpM, tmpQ, tmpS, tmpP, tmpE, M, merge, tinted, instanced, paint } from "../world/materials.js";
import { ARM_S, LAMP_S, leaves, planCrossings, railMarks } from "../world/crossings.js";
import { markPaint } from "../geom.js";
import { VEH } from "../../street/mix.js";
import { loadSigns, plateOf, signOf } from "../../../core/signs.js";

const UP = (80 * Math.PI) / 180, OPEN_S = 5, PIVOT = 1.1, STRIPE = 0.3, POST_R = 0.18; // rad; s an arm takes; m (closed: 1 to 1.2 m over the road)
const RED = "#c8202a", WHITE = "#f2f2ee", ON = new Color("#ff2a1c"), OFF = new Color("#3a0f0d");
let file = null;
const load = () => (file ??= fetch(new URL("data/game/crossings.json", document.baseURI)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).catch((e) => { file = null; throw e; }));

register("scene", { id: "crossings", order: 860, build(w) {
  const { C, occ, sp, scene, surface } = w, rails = (C.rail || []).filter((r) => r[0] === 0);
  if (occ || !rails.length || !C.origin || !sp?.road) return {};
  let L = [], arms = [], stripes = null, lens = null, last = null, blink = -1;
  const lambs = [];
  load().then((d) => {
    if (w.disposed) return;
    L = planCrossings(d.rows, C.origin, C.half_m ?? 1500, sp.road, rails).filter((c) => Math.abs(w.railG(c.x, c.y) - surface(c.x, c.y)) < 1.5); // (the track above or below: a bridge, no crossing)
    if (!L.length) return;
    for (const c of L) for (const s of c.sides) s.posts.forEach(([x, y, len, h, left]) => { const a = { c, s, x, y, len, h, left, a: UP, z: surface(x, y) }; arms.push(a); (s.low ||= []).push(a); });
    w.crossings = L; build(); { const P = railMarks(L, sp.road, w.plan, (r) => C.edges?.get(r.src)?.oneway || 0, rails); if (P.length) w.roadPaint?.(markPaint(P, w.streetGround || w.baseGround)); }
    sp?.occ?.set("crossings", [...arms.map((a) => [a.x, a.y, POST_R]), ...L.filter((c) => c.lamps).flatMap((c) => c.sides.filter((s) => s.mast).map((s) => [...s.mast, 0.1]))]);
    w.bodies.push((put) => { for (const a of arms) if (a.a < 0.5) put({ cls: "barrier", id: `arm${arms.indexOf(a)}`, x: a.x + (Math.cos(a.h) * a.len) / 2, y: a.y + (Math.sin(a.h) * a.len) / 2, h: a.h, L: a.len, W: 0.12, z0: PIVOT - 0.12, z1: PIVOT + 0.12 }); });
    signs();
  }).catch((e) => console.warn("game: level crossings", e));
  const box = new BoxGeometry(1, 1, 1);
  function build() {
    const n = arms.reduce((k, a) => k + 6 + Math.ceil(a.len / STRIPE), 0);
    stripes = instanced(merge([[box, "#ffffff", M(), 1]]), tinted(), n); stripes.frustumCulled = false; scene.add(stripes);
    const masts = L.filter((c) => c.lamps).flatMap((c) => c.sides.filter((s) => s.mast).map((s) => ({ c, s })));
    const pole = new CylinderGeometry(0.05, 0.06, 2.9, 8), eye = new CylinderGeometry(0.13, 0.13, 0.12, 14).rotateX(Math.PI / 2), hood = new CylinderGeometry(0.16, 0.16, 0.06, 14).rotateX(Math.PI / 2);
    const mast = instanced(merge([[pole, "#d9dbd6", M(0, 1.45, 0)], [box, "#1c1c1e", M(0, 2.55, 0.05, 0, 0, 0, 0.86, 0.36, 0.05)], [hood, "#111113", M(-0.24, 2.55, 0.09)], [hood, "#111113", M(0.24, 2.55, 0.09)], [new CylinderGeometry(0.13, 0.16, 0.1, 12), "#8d8f92", M(0, 2.98, 0)]]), tinted(), Math.max(1, masts.length));
    mast.count = masts.length; mast.frustumCulled = false; scene.add(mast);
    lens = new InstancedMesh(eye, new MeshBasicMaterial({ toneMapped: false }), Math.max(1, masts.length * 2)); lens.count = masts.length * 2; lens.frustumCulled = false; scene.add(lens);
    masts.forEach(({ c, s }, i) => { // (its face toward who comes: against the way in)
      const [x, y] = s.mast, z = surface(x, y); tmpQ.setFromEuler(tmpE.set(0, s.h - Math.PI / 2, 0));
      mast.setMatrixAt(i, tmpM.compose(tmpP.set(x, z, -y), tmpQ, tmpS.set(1, 1, 1)));
      const fx = -Math.cos(s.h), fy = -Math.sin(s.h);
      for (const k of [0, 1]) { const o = k ? 0.24 : -0.24, j = 2 * i + k; lens.setMatrixAt(j, tmpM.compose(tmpP.set(x + fx * 0.1 + Math.sin(s.h) * o, z + 2.55, -(y + fy * 0.1 - Math.cos(s.h) * o)), tmpQ, tmpS.set(1, 1, 1))); lens.setColorAt(j, OFF); lambs[j] = c; }
    });
    let j = 0;
    for (const a of arms) { a.j = j; for (let k = 0; k < 6; k++) paint(stripes, j++, k % 2 ? RED : WHITE); const m = (a.n = Math.ceil(a.len / STRIPE)); for (let k = 0; k < m; k++) paint(stripes, j++, (m - 1 - k) % 2 ? WHITE : RED); place(a); } // (its end is red)
    for (const g of ["paintA", "paintB"]) if (stripes.geometry.attributes[g]) stripes.geometry.attributes[g].needsUpdate = true;
    stripes.instanceMatrix.needsUpdate = mast.instanceMatrix.needsUpdate = lens.instanceMatrix.needsUpdate = true;
  }
  /** Post and arm of a at its angle now. */
  function place(a) {
    const c = Math.cos(a.h), s = Math.sin(a.h), ca = Math.cos(a.a), sa = Math.sin(a.a), d = a.len / a.n;
    tmpQ.setFromEuler(tmpE.set(0, a.h, 0));
    for (let k = 0; k < 6; k++) stripes.setMatrixAt(a.j + k, tmpM.compose(tmpP.set(a.x, a.z + 0.1 + k * 0.2, -a.y), tmpQ, tmpS.set(0.2, 0.2, 0.2)));
    tmpQ.setFromEuler(tmpE.set(0, a.h, a.a, "YZX")); tmpE.order = "XYZ";
    for (let k = 0; k < a.n; k++) { const r = (k + 0.5) * d; stripes.setMatrixAt(a.j + 6 + k, tmpM.compose(tmpP.set(a.x + c * ca * r, a.z + PIVOT + sa * r, -(a.y + s * ca * r)), tmpQ, tmpS.set(d, 0.1, 0.05))); }
  }
  const under = (a, R) => { for (let r = 1; r < a.len; r += 1) { const x = a.x + Math.cos(a.h) * r, y = a.y + Math.sin(a.h) * r; if (w.carAt?.(x, y, R, x, y) || w.walkerAt?.(x, y, Math.min(R, 0.3), x, y) || w.moverAt?.(x, y, Math.min(R, 0.3), x, y, 0, (b) => b.cls !== "barrier") || Math.hypot(w.pl[0] - x, w.pl[1] - y) < 0.8) return true; } return false; };
  /** Somebody of the traffic under arm a, or on the way off the track toward it: they are let out first (an arm over the whole road shuts their side too). */
  const leaving = (a) => leaves(a, (w.ext?.agents || []).filter((q) => q.alpha > 0.5 && Math.abs(q.x - a.x) < 25 && Math.abs(q.y - a.y) < 25), VEH);
  /** The cross at the right before the track, and before it the triangle: with barriers (W.210) or none (W.211). */
  function signs() {
    loadSigns().then(() => {
      let tries = 0; const put = () => {
        if (w.disposed) return; if (!w.signs) { if (tries++ < 60) setTimeout(put, 500); return; }
        const add = (code, x, y, h) => { const q = plateOf(code, 3); if (!signOf(code)?.w || !q || sp.hit(x, y, 0.3) || sp.clear(x, y) < 0.2 || w.signs.spots.some((s) => Math.hypot(s.x - x, s.y - y) < 1.2)) return; w.signs.spots.push({ kind: "sign", codes: [[code, null]], code, road: 3, x, y, yaw: Math.atan2(-Math.cos(h), Math.sin(h)), hasPost: true, src: 0 }); };
        for (const c of L) for (const s of c.sides) {
          const rx = Math.sin(s.h), ry = -Math.cos(s.h), at = (back, off) => [s.x + rx * (s.hw + off) - Math.cos(s.h) * back, s.y + ry * (s.hw + off) - Math.sin(s.h) * back];
          add(c.sin > 0.97 ? "W.242a" : "W.243a", ...at(1.8, 1.4), s.h);
          const [x, y] = at(30, 0), n = sp.road.nearest(x, y, 6); if (n && n.row && Math.abs(n.d - n.hw) < 1.5) add(c.arms ? "W.210" : "W.211", ...at(30, 1.1), s.h);
        }
        w.resign?.();
      };
      put();
    }).catch(() => {});
  }
  return {
    update(t) {
      if (!stripes) return;
      const dt = last === null ? 0 : Math.max(0, Math.min(0.2, t - last)); last = t; let moved = false;
      w.onRoad?.(); // (keeps the etas fresh where nobody drives)
      for (const a of arms) {
        let want = a.c.eta <= ARM_S - (a.left ? 1.5 : 0) ? 0 : UP; if (!want && a.c.eta < 1e6 && leaving(a)) want = UP; if (a.a === want) continue;
        if (want < a.a && under(a, a.a > 0.9 ? 0.4 : 0.15)) continue; // (nor the last of the way down)
        a.a = want < a.a ? Math.max(want, a.a - (UP / OPEN_S) * dt) : Math.min(want, a.a + (UP / OPEN_S) * dt); place(a); moved = true;
      }
      if (moved) stripes.instanceMatrix.needsUpdate = true;
      const b = Math.floor(t * 2) % 2; let any = false;
      if (b !== blink) { blink = b; lambs.forEach((c, j) => { const on = (c.eta <= LAMP_S || (c.arms && arms.some((a) => a.c === c && a.a < UP))) && j % 2 === b; if (c[`l${j}`] !== on) { c[`l${j}`] = on; lens.setColorAt(j, on ? ON : OFF); any = true; } }); }
      if (any) lens.instanceColor.needsUpdate = true;
    },
    dispose() { sp?.occ?.set("crossings", []); },
  };
} });
