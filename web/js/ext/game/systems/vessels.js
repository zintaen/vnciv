// Boats on rivers and canals (illustrative), ferries, and the trains and metro by their timetables (world/place.js
// boatPlan, scheduled); the kit's river vessels (or divlife's of the region, setLifeKinds) once their pack lands.
import { ConeGeometry, MeshBasicMaterial } from "../../../vendor/three/three.module.js";
import { archetypesOf, slotOf, visualOf } from "../../../core/entities.js";
import { register } from "../registry.js";
import { along, vehicleAt } from "../logic.js";
import { getAsset, needLevel } from "../assets.js";
import { track } from "../look/shade.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, out3, M, merge, tinted, instanced, paint } from "../world/materials.js";
import { box } from "../world/meshes.js";
import { byMember } from "../world/cascades.js";
import { armLow, crossingStops, LAMP_S } from "../world/crossings.js";
import { boatPlan, runsWithin, scheduledAt, vnMin } from "../world/place.js";

function planMoored(boats, wet, max = 16) {
  const out = [], q = [0, 0, 0];
  for (const b of boats) {
    if (!b.p || out.length >= max) continue;
    for (let f = 0.2; f <= 0.85 && out.length < max; f += 0.32) {
      along(b.p, b.p.len * f, q);
      const nx = Math.sin(q[2]), ny = -Math.cos(q[2]);
      for (const sgn of [1, -1]) {
        let d = 2;
        while (d < 90 && wet(q[0] + nx * sgn * d, q[1] + ny * sgn * d)) d += 2;
        if (d > 4 && d < 90) {
          const x = q[0] + nx * sgn * (d - 2.2), y = q[1] + ny * sgn * (d - 2.2);
          if (wet(x, y) && out.every((o) => Math.hypot(o.x - x, o.y - y) > 40)) {
            out.push({ id: `boat${out.length}`, kind: out.length % 4 === 3 ? "boat_motor" : "xuong", x, y, h: q[2] });
            break;
          }
        }
      }
    }
  }
  return out;
}

register("scene", { id: "vessels", order: 850, at: { kitLife: 956 }, build(w) {
  const { C, occ, sp, sched, scene, ground0, railG } = w;
  // boats: a hull with a small cabin, on rivers and canals (illustrative)
  const boats = occ ? [] : [...boatPlan(C, sp), ...sched.filter((o) => o.kind === "ferry").map((o) => ({ sched: o }))]; // (world/place.js: river boats where the water is wide enough, ferries by their timetable)
  const dockedBoats = occ ? [] : planMoored(boats, (x, y) => sp.wet(x, y));
  if (sp) sp.dockedBoats = dockedBoats;
  const catalogVessels = () => {
    const sl = slotOf("vessel", "river"), arch = archetypesOf("vessel");
    if (!arch.length) return [];
    const pref = sl?.prefixes;
    return [...new Set(arch.filter((a) => (!pref || pref.some((p) => a.id === p || a.id.startsWith(`${p}.`))) && visualOf(a.id)?.model).map((a) => visualOf(a.id).model))];
  };
  let BOATK = w.lifeKinds?.vessels?.() || catalogVessels(); // (catalog-backed river vessels via setLifeKinds / slotOf("vessel", "river"))
  let boatKitM = null; // (kitLife())
  const boatM = instanced(merge([[box(2.6, 0.9, 8), "#ffffff", M(0, 0.45, 0), 1], [new ConeGeometry(1.3, 2.2, 4, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 4), "#ffffff", M(0, 0.45, 5.0, 0, 0, 0, 1.4, 0.7, 1), 1], [box(2.0, 1.3, 3), "#f4efe2", M(0, 1.5, -1.2)], [box(2.2, 0.15, 3.4), "#2f6a58", M(0, 2.2, -1.2)]]), tinted(), Math.max(1, boats.length));
  boatM.count = boats.length; boatM.frustumCulled = false; scene.add(boatM);
  const boatC = (i) => ["#7a4e2d", "#2e5e8e", "#3d7a52", "#8e2f2a"][(i * 3) % 4];
  boats.forEach((_, i) => paint(boatM, i, boatC(i)));
  // under way at night: green to starboard, red to port, white above (Law 23/2004 Article 50), from sunset to sunrise
  const lampM = instanced(merge([[box(0.14, 0.14, 0.2), "#19ff5a", M(-1.2, 1.2, 1.5)], [box(0.14, 0.14, 0.2), "#ff2a20", M(1.2, 1.2, 1.5)], [box(0.16, 0.16, 0.16), "#fff6d8", M(0, 3.1, -1)]]), new MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false }), Math.max(1, boats.length));
  lampM.count = boats.length; lampM.frustumCulled = false; lampM.visible = false; scene.add(lampM);
  // metro / trains: a 3-car train on every rail line, back and forth
  const trains = (occ ? [] : sched).filter((o) => o.kind !== "ferry").map((o) => Object.assign(o, { live: [0, 0, 0], active: false })), CARS = 4; // (up to 4 cars each; a train shows 3)
  const carM = instanced(merge([[box(3, 3.2, 18), "#ffffff", M(0, 1.9, 0), 1], [box(3.04, 1.0, 16), "#22303c", M(0, 2.4, 0)], [box(3.05, 0.25, 18), "#ffffff", M(0, 1.2, 0), 2], [box(2.6, 0.5, 17), "#3a3530", M(0, 0.25, 0)]]), tinted(), Math.max(1, trains.length * CARS));
  carM.count = trains.length * CARS; carM.frustumCulled = false; scene.add(carM);
  trains.forEach((o, i) => { for (let c = 0; c < CARS; c++) paint(carM, i * CARS + c, o.kind === "metro" ? "#f4f6f7" : "#f0ece2", o.kind === "metro" ? "#2e86c1" : "#1e5e3a"); });
  // where they are, for whoever must not pass through them (world.js bodies): each car of a train, each hull
  const cars = [], hulls = []; let boatBox = null;
  w.bodies.push((put) => { for (const b of cars) if (b.on) put(b); for (const b of hulls) if (b.on) put(b); });
  /** Where a train is or will be on a carriageway within GATE_S (a level crossing: the way is closed 60 s before the train, 34/2025/TT-BXD Article 27.4), and the big animals on one: the traffic waits
   *  (live.js obstacles). Looked up four times a second. */
  const GATE_S = 62, comes = (o, m, s = GATE_S) => runsWithin(o, m, s); // (62: closed before the 60 s begin)
  let roadT = -1e9, onRoad = [];
  w.onRoad = () => {
    if (Math.abs(w.nowT - roadT) < 0.25) return onRoad; roadT = w.nowT; onRoad = []; const m = vnMin(w.nowT), q = [0, 0, 0], seen = new Set();
    const LX = w.crossings || []; for (const c of LX) c.eta = Infinity; // (s until a train is at it, 0 while one is)
    for (const o of trains) if (comes(o, m, LAMP_S)) for (let c = 0; c < o.cars; c++) for (let k = c ? 8 : LAMP_S * 4; k >= 0; k--) {
      if (!scheduledAt(o, m + k / 240, c, q)) continue; let kept = false; for (const x of LX) if (Math.abs(q[0] - x.x) < 15 && Math.abs(q[1] - x.y) < 15) { kept = true; x.eta = Math.min(x.eta, k / 4); }
      if (k > (kept ? 10 : GATE_S) * 4 || Math.hypot(q[0] - w.pl[0], q[1] - w.pl[1]) > 260) continue; /* (at a mapped crossing the barrier's line holds them back, and who is past it clears the track) */ const id = `${Math.round(q[0] / 2)},${Math.round(q[1] / 2)}`; if (!seen.has(id) && w.roadD(q[0], q[1]) < 1.5 && Math.abs(railG(q[0], q[1]) - w.surface(q[0], q[1])) < 1.5) { seen.add(id); onRoad.push({ x: q[0], y: q[1], v: 0, r: 3.8, gate: 1 }); } }
    for (const c of LX) if (c.eta <= LAMP_S || armLow(c) /* (shut however far off the player is: who lands there finds nobody under the arm) */ || Math.hypot(c.x - w.pl[0], c.y - w.pl[1]) < 260) crossingStops(c, c.eta <= LAMP_S, onRoad);
    for (const f of w.bodies) f((b) => { if (b.cls !== "animal" || b.z0 >= 0.3) return; const out = Math.max(Math.abs(b.x), Math.abs(b.y)) > w.half; if (out ? b.L > 1.2 : b.L > 1.2 ? sp.clear(b.x, b.y) < b.L / 2 /* (any of it over the edge) */ : sp.clear(b.x, b.y) < 0) onRoad.push({ x: b.x, y: b.y, v: 0, r: b.L > 1.2 ? (out ? 0.9 : 1.2) : Math.max(0.25, b.L / 2) }); /* (a dog, hens, ducks too, once they are on the carriageway; at the kerb they are only seen; off the square the roads are the tiles': the sim looks which lane a big one stands in) */ });
    return onRoad;
  };
  /** Is (x, y) in the way of a train that is there or comes within GATE_S: nobody steps onto the track before it (walkers, animals). */
  let soonT = -1e9; const soon = new Set(), sk = (x, y) => Math.floor(x) * 65599 + Math.floor(y);
  w.railSoon = (x, y) => {
    if (Math.abs(w.nowT - soonT) >= 0.25) { soonT = w.nowT; soon.clear(); const m = Math.floor(vnMin(w.nowT) * 120) / 120, q = [0, 0, 0]; /* (whole half seconds: the same places every time, no edge that comes and goes) */ for (const o of trains) if (comes(o, m)) for (let c = 0; c < o.cars; c++) for (let k = c ? 0 : GATE_S * 2; k >= 0; k--) { if (!scheduledAt(o, m + k / 120, c, q) || Math.hypot(q[0] - w.pl[0], q[1] - w.pl[1]) > 160) continue; const co = Math.cos(q[2]), si = Math.sin(q[2]), e = k ? 0.9 : 0.6; /* (where a car is now no 1 m cell is left out) */ for (let a = -10.2; a <= 10.2; a += e) for (let l = -2.7; l <= 2.7; l += e) soon.add(sk(q[0] + co * a - si * l, q[1] + si * a + co * l)); } }
    return soon.size > 0 && soon.has(sk(x, y));
  };
  w.sched = null; // (the timetables are the boats' and trains' now)
  Object.assign(w, { boats, dockedBoats, trains, boatLamps: lampM });
  return {
    update(t) {
      boats.forEach((b, i) => {
        const on = b.sched ? !!scheduledAt(b.sched, vnMin(t), 0, out3) : !!vehicleAt(b, t, out3), k = on ? 1 : 0, fk = b.sched ? 1.6 : 1; // (a ferry: a bigger hull)
        const H = (hulls[i] ||= { cls: "vessel", id: `boat${i}`, L: 0, W: 0, z0: 0, z1: 2.2 }), K = boatKitM && boatBox?.[i % boatKitM.length]; H.on = on; H.x = out3[0]; H.y = out3[1]; H.h = out3[2]; H.L = (K ? K[1] : 11) * fk; H.W = (K ? K[0] : 2.6) * fk;
        if (on) { H.alt = ground0(H.x, H.y) + 0.1; const z = H.alt - w.surface(H.x, H.y); H.z0 = Math.abs(z) < 1 ? 0 : z; H.z1 = H.z0 + 2.2; } // (under a bridge: far below who is on it)
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
        tmpM.compose(tmpP.set(on ? out3[0] : 0, on ? ground0(out3[0], out3[1]) + 0.1 + Math.sin(t * 1.3 + i) * 0.08 : -1e4, on ? -out3[1] : 0), tmpQ, tmpS.set(k * fk, k * fk, k * fk));
        if (boatKitM) boatKitM[i % boatKitM.length].setMatrixAt(Math.floor(i / boatKitM.length), tmpM); else boatM.setMatrixAt(i, tmpM);
        lampM.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS.set((k * H.W) / 2.6, k, (k * H.L) / 11)));
      });
      lampM.instanceMatrix.needsUpdate = lampM.visible;
      for (const m of boatKitM || [boatM]) m.instanceMatrix.needsUpdate = true;
      const vm = vnMin(t);
      trains.forEach((o, i) => {
        for (let c = 0; c < CARS; c++) {
          const at = c < o.cars && scheduledAt(o, vm, c, out3);
          if (c === 0) { o.active = !!at; if (at) { o.live[0] = out3[0]; o.live[1] = out3[1]; o.live[2] = out3[2]; } }
          const B = (cars[i * CARS + c] ||= { cls: "rail", id: `train${i}.${c}`, L: 18, W: 3, z0: 0, z1: 3.5 }); B.on = !!at; if (at) { B.x = out3[0]; B.y = out3[1]; B.h = out3[2]; B.v = o.v || 0; B.z0 = railG(B.x, B.y) + 0.35 - w.surface(B.x, B.y); B.z1 = B.z0 + 3.5; B.alt = railG(B.x, B.y) + 0.35; }
          tmpQ.setFromAxisAngle(UP, (at ? out3[2] : 0) + Math.PI / 2);
          tmpM.compose(tmpP.set(at ? out3[0] : 0, at ? railG(out3[0], out3[1]) + 0.29 : -1e4, at ? -out3[1] : 0), tmpQ, tmpS.set(at ? 1 : 0, at ? 1 : 0, at ? 1 : 0));
          carM.setMatrixAt(i * CARS + c, tmpM);
        }
      });
      carM.instanceMatrix.needsUpdate = true;
    },
    setDay(d) { lampM.visible = boats.length > 0 && d.el < 0; },
    kitLife() {
      if (!BOATK.length && w.lifeKinds?.vessels) BOATK = w.lifeKinds.vessels() || BOATK;
      if (!BOATK.length) BOATK = catalogVessels();
      if (!boatKitM && boats.length && BOATK.length && BOATK.every((n) => needLevel(n, 0) && getAsset(n))) {
        const K = BOATK.length; boatBox = BOATK.map((n) => { const g = getAsset(n).geometry; if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; return [b.max.x - b.min.x, b.max.z - b.min.z]; });
        boatKitM = BOATK.map((n, j) => { const a = getAsset(n), m = instanced(a.geometry, a.material, boats.filter((_, i) => i % K === j).length); /* (none of a kind: none drawn; one kept for the buffer's sake lay at the square's middle) */ byMember(m); scene.add(m); if (!w.gpu) track(m); if (w.lodTier === "clean") { m.userData.cast0 = m.castShadow; m.castShadow = false; } return m; });
        boats.forEach((_, i) => paint(boatKitM[i % K], Math.floor(i / K), boatC(i), boatC(i)));
        boatM.count = 0;
      }
    },
    lifeKinds(k) {
      if (!boatKitM && k?.vessels) {
        const next = k.vessels();
        if (next?.length) BOATK = next;
      }
    },
    levels: () => !boatKitM && boats.length > 0 && BOATK.length > 0,
  };
} });
