// The level crossings (world/crossings.js plans them, from web/data/game/crossings.json): barriers in red and white, the two
// red lamps that flash in turn, the bell (silent for now) and the cross of W.242. They follow the trains' timetable
// (systems/vessels.js w.onRoad sets each one's eta): lamps 75 s before the train, the arms from the right first, closed 62 s
// before it, open again once it has passed. An arm never comes down on somebody under it.
import { Mesh, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { layRails, railGeometry, railHead } from "../detail/rails.js";
import { track as shade } from "../look/shade.js";
import { armsOf, drawCrossings, PIVOT, roundOf, UP } from "../world/crossing_parts.js";
import { ARM_S, LAMP_S, leaves, planCrossings, railMarks } from "../world/crossings.js";
import { markPaint } from "../geom.js";
import { geo } from "../world/materials.js";
import { VEH } from "../../street/mix.js";
import { loadSigns, plateOf, signOf } from "../../../core/signs.js";

const OPEN_S = 5; // s an arm takes
let file = null;
const load = () => (file ??= fetch(new URL("data/game/crossings.json", document.baseURI)).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).catch((e) => { file = null; throw e; }));

register("scene", { id: "crossings", order: 860, build(w) {
  const { C, occ, sp, scene, surface } = w, rails = (C.rail || []).filter((r) => r[0] === 0);
  if (!rails.length) return {};
  let L = [], arms = [], drawn = null, last = null, blink = -1;
  // the track itself (detail/rails.js, as in the street tiles): crushed stone, sleepers, rails; at a crossing they come down to its slabs
  const streetZ = w.streetGround || w.baseGround; let laid = false;
  function track(decks) {
    if (laid || w.disposed) return; laid = true; const up = (x, y) => w.railG(x, y) - w.baseGround(x, y) > 0.3, half = C.half_m ?? 1500;
    const rows = rails.map((r) => { const q = [0, r[1], r[2]], on = []; for (let i = 3; i + 1 < r.length; i += 2) { const n = Math.max(1, Math.ceil(Math.hypot(r[i] - r[i - 2], r[i + 1] - r[i - 1]) / 12)); for (let k = 1; k <= n; k++) { const x = r[i - 2] + ((r[i] - r[i - 2]) * k) / n, y = r[i - 1] + ((r[i + 1] - r[i - 1]) * k) / n; on.push(up(x, y) || up(q.at(-2), q.at(-1)) ? 1 : 0); q.push(x, y); } } q.on = on; return q; });
    const { runs } = layRails(rows, w.railG, (x, y) => Math.abs(x) <= half && Math.abs(y) <= half); for (const q of runs) if (q.on) q.truss = true; // (on a bridge's own model: the rails alone)
    const T = railGeometry(runs, (x, y, h) => { const d = sp?.clear?.(x, y, 6) ?? 9; return d < 6 && Math.abs(streetZ(x, y) - h) < 0.6 ? d : Infinity; }, streetZ, w.railG, sp?.clear || (() => 9), decks); w.railHead = railHead(w.railG, streetZ, decks);
    for (const [b, units] of [[T.bed, -5], [T.ties, -5], [T.rails, -7]]) if (b.index.length) { const m = new Mesh(geo(b), new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: units })); m.receiveShadow = true; m.name = "railway"; w.keep(m.geometry); w.keep(m.material); shade(m.material); scene.add(m); }
  }
  if (occ || !C.origin || !sp?.road) { track([]); return {}; }
  load().catch((e) => { track([]); throw e; }).then((d) => {
    if (w.disposed) return;
    L = planCrossings(d.rows, C.origin, C.half_m ?? 1500, { ...sp.road, edge: sp.posts || sp.clear }, rails).filter((c) => Math.abs(w.railG(c.x, c.y) - surface(c.x, c.y)) < 1.5); // (the track above or below: a bridge, no crossing)
    track(L.flatMap((c) => c.tracks));
    if (!L.length) return;
    arms = armsOf(L, surface); for (const a of arms) (a.s.low ||= []).push(a);
    w.crossings = L; { const P = railMarks(L, sp.road, w.plan, (r) => C.edges?.get(r.src)?.oneway || 0, rails); if (P.length) w.roadPaint?.(markPaint(P, w.streetGround || w.baseGround)); }
    sp?.occ?.set("crossings", roundOf(L, arms));
    w.bodies.push((put) => { for (const a of arms) { const gate = a.kind === "gate", len = gate ? a.len * (1 - a.a / UP) : a.len; if (gate ? len > 0.5 : a.a < 0.5) put({ cls: "barrier", id: `arm${arms.indexOf(a)}`, x: a.x + (Math.cos(a.h) * len) / 2, y: a.y + (Math.sin(a.h) * len) / 2, h: a.h, L: len, W: gate ? 0.9 : 0.12, z0: gate ? 0.1 : PIVOT - 0.12, z1: gate ? 1.2 : PIVOT + 0.12 }); } });
    signs();
    return drawCrossings(L, arms, surface).then((d) => { if (!d || w.disposed) return; drawn = d; scene.add(d.group); for (const a of arms) d.place(a); });
  }).catch((e) => console.warn("game: level crossings", e));
  const under = (a, R) => { for (let r = 1; r < a.len; r += 1) { const x = a.x + Math.cos(a.h) * r, y = a.y + Math.sin(a.h) * r; if (w.carAt?.(x, y, R, x, y) || w.walkerAt?.(x, y, Math.min(R, 0.3), x, y) || w.moverAt?.(x, y, Math.min(R, 0.3), x, y, 0, (b) => b.cls !== "barrier") || Math.hypot(w.pl[0] - x, w.pl[1] - y) < 0.8) return true; } return false; };
  /** Somebody of the traffic under arm a, or on the way off the track toward it: they are let out first (an arm over the whole road shuts their side too). */
  const leaving = (a) => leaves(a, (w.carsAt?.(a.x, a.y, 25) || []).filter((q) => q.alpha > 0.5 && Math.abs(q.x - a.x) < 25 && Math.abs(q.y - a.y) < 25), VEH);
  /** The cross at the right before the track, and before it the triangle: with barriers (W.210) or none (W.211). */
  function signs() {
    loadSigns().then(() => {
      let tries = 0; const put = () => {
        if (w.disposed) return; if (!w.signs) { if (tries++ < 60) setTimeout(put, 500); return; }
        const add = (code, x, y, h) => { const q = plateOf(code, 3); if (!signOf(code)?.w || !q || sp.hit(x, y, 0.3) || sp.clear(x, y) < 0.2 || w.signs.spots.some((s) => Math.hypot(s.x - x, s.y - y) < 1.2)) return; w.signs.spots.push({ kind: "sign", codes: [[code, null]], code, road: 3, x, y, yaw: Math.atan2(-Math.cos(h), Math.sin(h)), hasPost: true, src: 0 }); };
        for (const c of L) for (const s of c.sides) {
          const rx = Math.sin(s.h), ry = -Math.cos(s.h), at = (back, off) => [s.x + rx * (s.hw + off) - Math.cos(s.h) * back, s.y + ry * (s.hw + off) - Math.sin(s.h) * back];
          if (c.sin <= 0.97 || !(c.lamps && s.mast)) add(c.sin > 0.97 ? "W.242a" : "W.243a", ...at(1.8, 1.4), s.h); // (a lamp mast bears the cross itself)
          const [x, y] = at(30, 0), n = sp.road.nearest(x, y, 6); if (n && n.row && Math.abs(n.d - n.hw) < 1.5) add(c.arms ? "W.210" : "W.211", ...at(30, 1.1), s.h);
        }
        w.resign?.();
      };
      put();
    }).catch(() => {});
  }
  return {
    update(t) {
      if (!L.length) return;
      const dt = last === null ? 0 : Math.max(0, Math.min(0.2, t - last)); last = t;
      w.onRoad?.(); // (keeps the etas fresh where nobody drives)
      for (const a of arms) {
        let want = a.c.eta <= ARM_S - (a.left ? 1.5 : 0) ? 0 : UP; if (!want && a.c.eta < 1e6 && leaving(a)) want = UP; if (a.a === want) continue;
        if (want < a.a && under(a, a.a > 0.9 ? 0.4 : 0.15)) continue; // (nor the last of the way down)
        a.a = want < a.a ? Math.max(want, a.a - (UP / OPEN_S) * dt) : Math.min(want, a.a + (UP / OPEN_S) * dt); drawn?.place(a);
      }
      const b = Math.floor(t * 2) % 2, down = (c) => arms.some((a) => a.c === c && a.a < UP);
      if (drawn && b !== blink) { blink = b; drawn.light(b, (c) => c.eta <= LAMP_S || (c.arms && down(c)), down); }
    },
    dispose() { sp?.occ?.set("crossings", []); },
  };
} });
