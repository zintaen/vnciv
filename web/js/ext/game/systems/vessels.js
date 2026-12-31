// Boats on rivers and canals (illustrative), ferries, and the trains and metro by their timetables (world/place.js
// boatPlan, scheduled); the kit's river vessels (or divlife's of the region, setLifeKinds) once their pack lands.
import { AdditiveBlending, CircleGeometry, ConeGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, Object3D, PlaneGeometry } from "../../../vendor/three/three.module.js";
import { archetypesOf, slotOf, visualOf } from "../../../core/entities.js";
import { register } from "../registry.js";
import { along, vehicleAt } from "../logic.js";
import { getAsset, later, needLevel, steadyWindows } from "../assets.js";
import { track } from "../look/shade.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, out3, M, merge, tinted, instanced, paint } from "../world/materials.js";
import { box } from "../world/meshes.js";
import { byMember } from "../world/cascades.js";
import { dark, shine } from "../world/beams.js";
import { carOf, numbered, paneMat, parted } from "../world/coaches.js";
import { haloMat } from "../world/crossing_parts.js";
import { softDot } from "../world/redlamps.js";
import { armLow, crossingStops, LAMP_S } from "../world/crossings.js";
import { boatFits, boatPlan, runsWithin, scheduledAt, vnMin } from "../world/place.js";

const TURN = new Matrix4().makeRotationY(Math.PI);
/** Boats tied up along the banks of the boats' ways, for the player to take: afloat whole, by the bank or by a house that stands over the water, in neither (one lay in a house in Rạch Giá). */
export function planMoored(boats, wet, hit = () => false, max = 16) {
  const out = [], q = [0, 0, 0];
  for (const b of boats) {
    if (!b.p || out.length >= max) continue;
    for (let f = 0.2; f <= 0.85 && out.length < max; f += 0.32) {
      along(b.p, b.p.len * f, q);
      const nx = Math.sin(q[2]), ny = -Math.cos(q[2]);
      for (const sgn of [1, -1]) {
        let d = 2;
        while (d < 90 && wet(q[0] + nx * sgn * d, q[1] + ny * sgn * d) && !hit(q[0] + nx * sgn * d, q[1] + ny * sgn * d, 0.3)) d += 2;
        if (d > 4 && d < 90) {
          const at = (k) => [q[0] + nx * sgn * (d - k), q[1] + ny * sgn * (d - k)], room = ([x, y]) => [-3, -1.5, 0, 1.5, 3].every((f) => wet(x + Math.cos(q[2]) * f, y + Math.sin(q[2]) * f) && !hit(x + Math.cos(q[2]) * f, y + Math.sin(q[2]) * f, 1.2));
          const k = [2.2, 3.2, 4.2].find((k) => k < d && room(at(k))), [x, y] = at(k || 0);
          if (k && out.every((o) => Math.hypot(o.x - x, o.y - y) > 40)) {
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
  const free = sp && { ...sp, wet: (x, y) => sp.wet(x, y), hit: (x, y, r) => sp.hit(x, y, r) || !!w.block?.hit(x, y, r) }; // (the houses as they are drawn too, moved and with their wings: past the map's outlines alone a boat went into one in Rạch Giá)
  const boats = occ ? [] : [...boatPlan(C, free), ...sched.filter((o) => o.kind === "ferry").map((o) => ({ sched: o }))]; // (world/place.js: river boats where the water is wide enough, ferries by their timetable)
  const dockedBoats = occ ? [] : planMoored(boats, (x, y) => sp.wet(x, y), (x, y, r) => free.hit(x, y, r));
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
  const trains = (occ ? [] : sched).filter((o) => o.kind !== "ferry").map((o) => Object.assign(o, { live: [0, 0, 0], active: false })), CARS = Math.max(1, ...sched.map((o) => o.cars || 0)), MODELS = ["train_loco", "train_se", "metro_car"], modelOf = (o, c) => MODELS[o.kind === "metro" ? 2 : c ? 1 : 0];
  const carM = instanced(merge([[box(3, 3.2, 18), "#ffffff", M(0, 1.9, 0), 1], [box(3.04, 1.0, 16), "#22303c", M(0, 2.4, 0)], [box(3.05, 0.25, 18), "#ffffff", M(0, 1.2, 0), 2], [box(2.6, 0.5, 17), "#3a3530", M(0, 0.25, 0)]]), tinted(), Math.max(1, trains.length * CARS));
  carM.count = trains.length * CARS; carM.frustumCulled = false; scene.add(carM);
  trains.forEach((o, i) => { for (let c = 0; c < CARS; c++) paint(carM, i * CARS + c, o.kind === "metro" ? "#f4f6f7" : "#f0ece2", o.kind === "metro" ? "#2e86c1" : "#1e5e3a"); });
  // a train at night: the locomotive's lamps burn white ahead, two red ones at the end of the last coach
  const glow = (P) => { const m = instanced(merge(P.map(([r, c, x, y, z]) => [new CircleGeometry(r, 20), c, M(x, y, z)])), new MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false }), Math.max(1, trains.length)); m.count = 0; m.frustumCulled = false; m.visible = false; scene.add(m); return m; };
  const headM = glow([[0.15, "#fff6d8", 0, 3.69, 7.76], ...[1, -1].flatMap((s) => [[0.085, "#fff6d8", s * 0.86, 3.58, 7.77], [0.08, "#fff6d8", s * 1.08, 2.155, 8.165]])]), tailM = glow([1, -1].map((s) => [0.09, "#ff2a20", s * 1.1, 1.45, 10.08]));
  const many = (g, m, n) => { const q = new InstancedMesh(g, m, Math.max(1, n)); q.count = 0; q.frustumCulled = q.visible = false; q.renderOrder = 3; scene.add(q); return q; }, lampAt = new Matrix4(), HALO = [[0, 3.69, 7.8, 1.6], [0.86, 3.58, 7.8, 0.8], [-0.86, 3.58, 7.8, 0.8], [1.08, 2.155, 8.2, 0.7], [-1.08, 2.155, 8.2, 0.7]], HALO_END = [[1.1, 1.45, 10.1, 0.7], [-1.1, 1.45, 10.1, 0.7]];
  const haloW = many(new PlaneGeometry(1.1, 1.1), trains.length ? haloMat() : new MeshBasicMaterial(), trains.length * 5), haloR = many(haloW.geometry, trains.length ? haloMat() : new MeshBasicMaterial(), trains.length * 2); haloW.material.color.set("#fff0cc"); haloW.material.opacity = haloR.material.opacity = 0.6; haloR.material.color.set("#ff1a0a");
  const beamM = many(new PlaneGeometry(9, 46).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: trains.length ? softDot(true) : null, color: "#fff0cc", opacity: 0.3, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 }), w.gpu ? trains.length : 0); // (what the lamps throw on the track ahead, where the materials know no beams: a flat sheet, it lit the ground beside the track and not the deck above it)
  const beams = trains.map(() => { const object = new Object3D(); scene.add(object); return { object, at: [0, 3, 8.2], half: 1.08, k: 3 }; }); // (five lamps, stronger than a car's: the light is in the materials, world/beams.js)
  const halos = (m, L) => { for (const [x, y, z, k] of L) m.setMatrixAt(m.count++, lampAt.makeScale(k, k, k).setPosition(x, y, z).premultiply(tmpM)); m.instanceMatrix.needsUpdate = true; };
  // the kit's vehicles in place of the boxes, once they are here: one mesh a model, holding those that run just now
  let coach = null;
  if (trains.length) Promise.all([later("culture-rail"), later("railway")]).then(() => {
    const used = MODELS.filter((n) => trains.some((o) => [0, 1].some((c) => modelOf(o, c) === n))); if (w.disposed || !used.every((n) => getAsset(n))) return;
    coach = new Map(used.map((n) => { const a = getAsset(n), k = trains.length * CARS, room = n !== "train_loco" && !w.gpu && parted(a.geometry, -9.7, n === "train_se" ? 9.6 : 7.7), m = instanced(n === "train_loco" ? a.geometry : room ? room[0] : steadyWindows(a.geometry, (z) => n === "train_se" || z < 7.7), a.material, k); if (room) { const q = (m.userData.panes = new InstancedMesh(numbered(room[1], k), paneMat(n === "train_se" ? "coach" : "metro"), k)); q.instanceMatrix = m.instanceMatrix; q.count = 0; q.frustumCulled = false; q.receiveShadow = true; scene.add(q); } // (its inside behind the panes: world/coaches.js)
      for (let i = 0; i < k; i++) paint(m, i, n === "metro_car" ? "#f4f6f7" : "#1f4f8f", "#2e86c1"); m.name = n; m.count = 0; m.frustumCulled = false; m.castShadow = m.receiveShadow = true; scene.add(m); return [n, m]; }));
    carM.count = 0;
  }).catch((e) => console.warn("game: coaches", e));
  // where they are, for whoever must not pass through them (world.js bodies): each car of a train, each hull
  const cars = [], hulls = []; let boatBox = null, kindOf = null; // (kindOf: [which of the kinds, its place among them] of each boat; null: none has room there)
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
        const H = (hulls[i] ||= { cls: "vessel", id: `boat${i}`, L: 0, W: 0, z0: 0, z1: 2.2 }), J = boatKitM && kindOf[i], K = J && boatBox[J[0]]; if (boatKitM && !J) { H.on = false; return; } H.on = on; H.x = out3[0]; H.y = out3[1]; H.h = out3[2]; H.L = (K ? K[1] : 11) * fk; H.W = (K ? K[0] : 2.6) * fk;
        if (on) { H.alt = ground0(H.x, H.y) + 0.1; const z = H.alt - w.surface(H.x, H.y); H.z0 = Math.abs(z) < 1 ? 0 : z; H.z1 = H.z0 + 2.2; } // (under a bridge: far below who is on it)
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
        tmpM.compose(tmpP.set(on ? out3[0] : 0, on ? ground0(out3[0], out3[1]) + 0.1 + Math.sin(t * 1.3 + i) * 0.08 : -1e4, on ? -out3[1] : 0), tmpQ, tmpS.set(k * fk, k * fk, k * fk));
        if (J) boatKitM[J[0]].setMatrixAt(J[1], tmpM); else boatM.setMatrixAt(i, tmpM);
        lampM.setMatrixAt(i, tmpM.compose(tmpP, tmpQ, tmpS.set((k * H.W) / 2.6, k, (k * H.L) / 11)));
      });
      lampM.instanceMatrix.needsUpdate = lampM.visible;
      for (const m of boatKitM || [boatM]) m.instanceMatrix.needsUpdate = true;
      const vm = vnMin(t);
      if (coach) for (const m of coach.values()) { m.count = 0; if (m.userData.panes) m.userData.panes.count = 0; }
      headM.count = tailM.count = haloW.count = haloR.count = beamM.count = 0;
      trains.forEach((o, i) => {
        for (let c = 0; c < CARS; c++) {
          const at = c < o.cars && scheduledAt(o, vm, c, out3);
          if (c === 0) { o.active = !!at; if (at) { o.live[0] = out3[0]; o.live[1] = out3[1]; o.live[2] = out3[2]; } else dark(beams[i]); }
          const B = (cars[i * CARS + c] ||= { cls: "rail", id: `train${i}.${c}`, L: o.kind === "metro" ? 20.4 : c ? 19.8 : 16.8, W: 3, z0: 0, z1: 3.5 }); B.on = !!at; if (at) { B.x = out3[0]; B.y = out3[1]; B.h = out3[2]; B.v = o.v || 0; B.z0 = railG(B.x, B.y) + 0.35 - w.surface(B.x, B.y); B.z1 = B.z0 + 3.5; B.alt = railG(B.x, B.y) + 0.35; }
          tmpQ.setFromAxisAngle(UP, (at ? out3[2] : 0) + Math.PI / 2);
          tmpM.compose(tmpP.set(at ? out3[0] : 0, at ? (o.kind === "metro" || !w.railHead ? railG(out3[0], out3[1]) + 0.3 : w.railHead(out3[0], out3[1])) : -1e4, at ? -out3[1] : 0), tmpQ, tmpS.set(at ? 1 : 0, at ? 1 : 0, at ? 1 : 0));
          if (!coach) carM.setMatrixAt(i * CARS + c, tmpM); else if (at) { const m = coach.get(modelOf(o, c)); if (o.kind === "metro" && c >= o.cars / 2) tmpM.multiply(TURN); const q = m.userData.panes; if (q) { carOf(q, m.count, i * CARS + c); q.count = m.count + 1; } m.setMatrixAt(m.count++, tmpM); m.instanceMatrix.needsUpdate = true; } // (a driver's cab at either end)
          if (coach && at && o.kind !== "metro" && (c === 0 || c === o.cars - 1)) { const m = c ? tailM : headM; m.setMatrixAt(m.count++, c ? tmpM.multiply(TURN) : tmpM); m.instanceMatrix.needsUpdate = true; if (c) halos(haloR, HALO_END); else { halos(haloW, HALO); if (w.gpu) halos(beamM, [[0, 0.05, 29, 1]]); else { const b = beams[i]; b.object.position.copy(tmpP); b.object.quaternion.copy(tmpQ); shine(b); } } }
        }
      });
      if (coach) for (const m of coach.values()) m.visible = m.count > 0;
      carM.instanceMatrix.needsUpdate = true;
    },
    setDay(d) { lampM.visible = boats.length > 0 && d.el < 0; headM.visible = tailM.visible = haloW.visible = haloR.visible = beamM.visible = trains.length > 0 && d.el < 0; },
    kitLife() {
      if (!BOATK.length && w.lifeKinds?.vessels) BOATK = w.lifeKinds.vessels() || BOATK;
      if (!BOATK.length) BOATK = catalogVessels();
      if (!boatKitM && boats.length && BOATK.length && BOATK.every((n) => needLevel(n, 0) && getAsset(n))) {
        const K = BOATK.length; boatBox = BOATK.map((n) => { const g = getAsset(n).geometry; if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; return [b.max.x - b.min.x, b.max.z - b.min.z]; });
        const n = BOATK.map(() => 0); kindOf = boats.map((b, i) => { const fk = b.sched ? 1.6 : 1, j = b.sched ? i % K : BOATK.map((_, k) => (i + k) % K).find((k) => boatFits(b, free, boatBox[k][1] * fk, boatBox[k][0] * fk)); return j == null ? null : [j, n[j]++]; }); // (each its kind in turn, but one that has room on its way: a 26 m barge on a way planned for 14 m went into a house in Rạch Giá)
        boatKitM = BOATK.map((n, j) => { const a = getAsset(n), m = instanced(steadyWindows(a.geometry, () => true), a.material, kindOf.filter((q) => q?.[0] === j).length); /* (none of a kind: none drawn; one kept for the buffer's sake lay at the square's middle) */ byMember(m); scene.add(m); if (!w.gpu) track(m); if (w.lodTier === "clean") { m.userData.cast0 = m.castShadow; m.castShadow = false; } return m; });
        boats.forEach((_, i) => { const q = kindOf[i]; if (q) paint(boatKitM[q[0]], q[1], boatC(i), boatC(i)); else lampM.setMatrixAt(i, tmpM.makeScale(0, 0, 0)); });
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
