// Boats on rivers and canals (illustrative), ferries, and the trains and metro by their timetables (world/place.js
// boatPlan, scheduled); the kit's river vessels (or divlife's of the region, setLifeKinds) once their pack lands.
import { ConeGeometry } from "../../../vendor/three/three.module.js";
import { archetypesOf, slotOf, visualOf } from "../../../core/entities.js";
import { register } from "../registry.js";
import { along, vehicleAt } from "../logic.js";
import { getAsset, needLevel } from "../assets.js";
import { track } from "../look/shade.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, out3, M, merge, tinted, instanced, paint } from "../world/materials.js";
import { box } from "../world/meshes.js";
import { boatPlan, scheduledAt, vnMin } from "../world/place.js";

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
  // metro / trains: a 3-car train on every rail line, back and forth
  const trains = (occ ? [] : sched).filter((o) => o.kind !== "ferry").map((o) => Object.assign(o, { live: [0, 0, 0], active: false })), CARS = 4; // (up to 4 cars each; a train shows 3)
  const carM = instanced(merge([[box(3, 3.2, 18), "#ffffff", M(0, 1.9, 0), 1], [box(3.04, 1.0, 16), "#22303c", M(0, 2.4, 0)], [box(3.05, 0.25, 18), "#ffffff", M(0, 1.2, 0), 2], [box(2.6, 0.5, 17), "#3a3530", M(0, 0.25, 0)]]), tinted(), Math.max(1, trains.length * CARS));
  carM.count = trains.length * CARS; carM.frustumCulled = false; scene.add(carM);
  trains.forEach((o, i) => { for (let c = 0; c < CARS; c++) paint(carM, i * CARS + c, o.kind === "metro" ? "#f4f6f7" : "#f0ece2", o.kind === "metro" ? "#2e86c1" : "#1e5e3a"); });
  w.sched = null; // (the timetables are the boats' and trains' now)
  Object.assign(w, { boats, dockedBoats, trains });
  return {
    update(t) {
      boats.forEach((b, i) => {
        const on = b.sched ? !!scheduledAt(b.sched, vnMin(t), 0, out3) : !!vehicleAt(b, t, out3), k = on ? 1 : 0, fk = b.sched ? 1.6 : 1; // (a ferry: a bigger hull)
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
        tmpM.compose(tmpP.set(on ? out3[0] : 0, on ? ground0(out3[0], out3[1]) + 0.1 + Math.sin(t * 1.3 + i) * 0.08 : -1e4, on ? -out3[1] : 0), tmpQ, tmpS.set(k * fk, k * fk, k * fk));
        if (boatKitM) boatKitM[i % boatKitM.length].setMatrixAt(Math.floor(i / boatKitM.length), tmpM); else boatM.setMatrixAt(i, tmpM);
      });
      for (const m of boatKitM || [boatM]) m.instanceMatrix.needsUpdate = true;
      const vm = vnMin(t);
      trains.forEach((o, i) => {
        for (let c = 0; c < CARS; c++) {
          const at = c < o.cars && scheduledAt(o, vm, c, out3);
          if (c === 0) { o.active = !!at; if (at) { o.live[0] = out3[0]; o.live[1] = out3[1]; o.live[2] = out3[2]; } }
          tmpQ.setFromAxisAngle(UP, (at ? out3[2] : 0) + Math.PI / 2);
          tmpM.compose(tmpP.set(at ? out3[0] : 0, at ? railG(out3[0], out3[1]) + 0.35 : -1e4, at ? -out3[1] : 0), tmpQ, tmpS.set(at ? 1 : 0, at ? 1 : 0, at ? 1 : 0));
          carM.setMatrixAt(i * CARS + c, tmpM);
        }
      });
      carM.instanceMatrix.needsUpdate = true;
    },
    kitLife() {
      if (!BOATK.length && w.lifeKinds?.vessels) BOATK = w.lifeKinds.vessels() || BOATK;
      if (!BOATK.length) BOATK = catalogVessels();
      if (!boatKitM && boats.length && BOATK.length && BOATK.every((n) => needLevel(n, 0) && getAsset(n))) {
        const K = BOATK.length;
        boatKitM = BOATK.map((n, j) => { const a = getAsset(n), m = instanced(a.geometry, a.material, Math.max(1, boats.filter((_, i) => i % K === j).length)); m.frustumCulled = false; scene.add(m); if (!w.gpu) track(m); if (w.lodTier === "clean") { m.userData.cast0 = m.castShadow; m.castShadow = false; } return m; });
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
