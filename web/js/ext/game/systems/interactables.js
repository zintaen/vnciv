// Interactables: the landmarks' markers and labels, the markets (stalls and a crowd), the stations; on an
// occupier_built scene the note near each structure built during the occupation (mode.js checkNear).
import { ConeGeometry, CylinderGeometry, Mesh, MeshLambertMaterial, OctahedronGeometry } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { getAsset } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, M, merge, tinted, instanced, seeThrough, paint, label } from "../world/materials.js";
import { box } from "../world/meshes.js";
import { stalls as marketStalls, crowds } from "../world/place.js";

register("scene", { id: "interactables", order: 900, at: { update: 999 }, build(w) {
  const { C, occ, sp, ground, baseGround, scene, farSet } = w;
  const gnd = baseGround || ground;
  // interactables: landmarks, markets (stalls + a crowd), stations
  const items = [];
  const markerGeo = new OctahedronGeometry(1.6, 0), markerMat = new MeshLambertMaterial({ color: "#f0c040", emissive: "#7a5a10", flatShading: true });
  const markers = [];
  // names over the city: a place with a page of its own, or one with a Vietnamese name that is not just "an attraction" to OSM
  const known = (o) => o.wiki || (o.kind !== "attraction" && /[^\x00-\x7f]/.test(o.name));
  for (const l of C.landmarks || []) {
    const g = ground(l.x, l.y), mk = new Mesh(markerGeo, markerMat), fig = (C.statues || []).some((r) => Math.hypot(r.x - l.x, r.y - l.y) < 6), h = fig ? 11 : 22; // (fig: a statue, 9 m with its plinth: its name hangs over it, not over the roofs behind)
    mk.position.set(l.x, g + h, -l.y); scene.add(mk); markers.push(mk);
    const lab = known(l) ? label(l.name, null, { plain: true }) : null; if (lab) { lab.position.set(l.x, g + h + 4, -l.y); scene.add(lab); }
    items.push({ kind: "landmark", data: l, x: l.x, y: l.y, r: 45, lab, mk, up: h + 4, own: fig ? 6 : 45 }); // (up, own: mode.js clearTop, a wall in front of the name)
  }
  const crowd = occ ? [] : crowds(C, sp, w.popRec), stalls = occ ? [] : marketStalls(C, sp); // (world/place.js: off carriageways, buildings and water; occupier_built: none)
  (w.heed ||= []).push(...stalls); // (world/boned.js heeded)
  for (const m of C.markets || []) {
    const lab = known(m) ? label(m.name, null, { plain: true }) : null; if (lab) { lab.position.set(m.x, gnd(m.x, m.y) + 8, -m.y); scene.add(lab); }
    items.push({ kind: "market", data: m, x: m.x, y: m.y, r: 16, lab, up: 8, own: 25 });
  }
  const lv1 = (n) => getAsset(`${n}@1`) || getAsset(n); // (LOD1: a market is one mesh, and LOD0 would only pay off within ~10 m of these small things)
  const cart = lv1("stall_cart"), stools = lv1("stools_set");
  if (stalls.length && cart && stools) { // the kit: a street-food cart and, beside it, a low table with plastic stools
    const cm = instanced(cart.geometry, seeThrough(cart.material), stalls.length), tm = instanced(stools.geometry, stools.material, stalls.length);
    stalls.forEach(([x, y, a, i], k) => {
      const yaw = Math.PI / 2 - a; // facing out of the market's ring
      tmpQ.setFromAxisAngle(UP, yaw);
      tmpM.compose(tmpP.set(x, gnd(x, y), -y), tmpQ, tmpS.set(1, 1, 1)); cm.setMatrixAt(k, tmpM);
      const sx = x + Math.cos(a) * 2.2 - Math.sin(a) * 1.2, sy = y + Math.sin(a) * 2.2 + Math.cos(a) * 1.2;
      tmpM.compose(tmpP.set(sx, gnd(sx, sy), -sy), tmpQ, tmpS); tm.setMatrixAt(k, tmpM);
      paint(cm, k, ["#c0392b", "#e67e22", "#2e86c1", "#27ae60", "#f4f1e8"][i % 5]); paint(tm, k, "#d8483a", ["#2e86c1", "#c0392b", "#e9c547", "#3d9a5b"][k % 4]);
    });
    scene.add(cm, tm);
    farSet(cm, 0.3); farSet(tm, 0.3);
  } else if (stalls.length) { // a table under a striped umbrella
    const sm = instanced(merge([[box(1.8, 0.8, 1.2), "#c9a46a", M(0, 0.4, 0)], [new CylinderGeometry(0.04, 0.04, 2.4, 5), "#5f5a52", M(0, 1.2, 0)], [new ConeGeometry(1.5, 0.6, 8), "#ffffff", M(0, 2.5, 0), 1], [box(1.4, 0.25, 0.9), "#ffffff", M(0, 0.92, 0), 2]]), seeThrough(tinted()), stalls.length);
    stalls.forEach(([x, y, a, i], k) => { tmpM.compose(tmpP.set(x, gnd(x, y), -y), tmpQ.setFromAxisAngle(UP, a), tmpS.set(1, 1, 1)); sm.setMatrixAt(k, tmpM); paint(sm, k, ["#c0392b", "#e67e22", "#2e86c1", "#27ae60", "#f4f1e8"][i % 5], ["#e8c35a", "#7bbf6a", "#d8483a", "#f2efe6"][k % 4]); });
    scene.add(sm);
    farSet(sm, 0.3);
  }
  if (!w.lampM?.userData.base) farSet(w.lampM); /* (by levels: assets.js spread) */ farSet(w.lampShade, 0.26); // (the lamp heads and their light pools stay: the night's lights far off)
  for (const s of C.stations || []) {
    const g = gnd(s.x, s.y);
    const sign = new Mesh(merge([[new CylinderGeometry(0.1, 0.1, 3.3, 6), "#555a60", M(0, 1.65, 0)], [box(1.4, 1.4, 0.3), s.kind === "metro" ? "#c0392b" : "#2e5e8e", M(0, 4, 0)], [box(0.9, 0.2, 0.32), "#ffffff", M(0, 4, 0)]]), seeThrough(new MeshLambertMaterial({ vertexColors: true })));
    sign.position.set(s.x, g, -s.y); sign.castShadow = true; scene.add(sign);
    const lab = label(s.name, null, { plain: true }); lab.position.set(s.x, g + 7, -s.y); scene.add(lab);
    items.push({ kind: "station", data: s, x: s.x, y: s.y, r: 18, lab, up: 7, own: 25 });
  }
  // near a structure built during the occupation: the note (mode.js checkNear), one item per building
  if (occ) for (const row of w.allB) items.push({ kind: "occupied", data: { since: C.occupied_since }, x: row[2], y: row[3], r: 30, lab: null });
  Object.assign(w, { items, crowd });
  return { update(t) { for (const mk of markers) mk.rotation.y = t * 0.8; } };
} });
