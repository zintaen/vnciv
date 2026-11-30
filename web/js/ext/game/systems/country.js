// G4 surroundings (desktop): the country layer's tiles around the scene (country.js), outside the scene's own ground;
// trees and houses on the nearest tiles. Loaded after the first frame; a failure leaves the plain haze.
// (G5d: opts.stream = the session streams the country layer itself, stream.js, on every device)
import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, InstancedMesh, Mesh, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, M, merge } from "../world/materials.js";
import { box } from "../world/meshes.js";

register("scene", { id: "country", order: 990, build(w) {
  const { opts, phone, C, half, base, scene } = w;
  w.countryReady = opts.stream || phone || !C.map ? Promise.resolve(null) : w.gate.then(() => import("../country.js")).then(async (K) => {
    const man = await K.loadManifest(), { tiles } = await K.around(C.map.x, C.map.y, C.map, { far: 40, split5: 25, split7: 9, treeRange: 10, houseRange: 10 });
    if (w.disposed) return null;
    const edge = half + 580, mat = new MeshLambertMaterial({ vertexColors: true }), tr = [], hs = [];
    for (const t of tiles) {
      const m = new Mesh(terrainGeo(t, base, edge), mat); m.receiveShadow = false; scene.add(m);
      const out = (X, Y) => Math.abs(X) > edge || Math.abs(Y) > edge;
      for (let i = 0; i + 4 < t.trees.length; i += 5) if (out(t.trees[i], t.trees[i + 1])) tr.push(t.trees[i], t.trees[i + 1], t.trees[i + 2] - base, t.trees[i + 3]);
      for (let i = 0; i + 4 < t.houses.length; i += 5) if (out(t.houses[i], t.houses[i + 1])) hs.push(t.houses[i], t.houses[i + 1], t.houses[i + 2] - base, t.houses[i + 3], t.houses[i + 4]);
    }
    const put = (geo, m0, list, k, f) => { const n = list.length / k; if (!n) return; const im = new InstancedMesh(geo, m0, n); for (let i = 0; i < n; i++) { f(list, i * k); im.setMatrixAt(i, tmpM); } im.computeBoundingSphere(); scene.add(im); };
    const far = merge([[new CylinderGeometry(0.2, 0.3, 2.4, 4, 1, true), "#6b4f35", M(0, 1.2, 0)], [new ConeGeometry(2.6, 5.5, 6), "#5a9442", M(0, 4.6, 0)]]); // (8 m, 16 triangles: far off, in the haze)
    put(far, new MeshLambertMaterial({ vertexColors: true }), tr.slice(0, 4 * 15000), 4, (a, o) => tmpM.compose(tmpP.set(a[o], a[o + 2], -a[o + 1]), tmpQ.setFromAxisAngle(UP, o), tmpS.set(a[o + 3], a[o + 3], a[o + 3])));
    put(merge([[box(1, 1, 1), "#efe3cc", M(0, 0.5, 0)], [new ConeGeometry(0.78, 0.45, 4), "#b4502e", M(0, 1.2, 0, 0, Math.PI / 4)]]), new MeshLambertMaterial({ vertexColors: true }), hs.slice(0, 5 * 30000), 5,
      (a, o) => tmpM.compose(tmpP.set(a[o], a[o + 2], -a[o + 1]), tmpQ.setFromAxisAngle(UP, -a[o + 4]), tmpS.set(Math.min(a[o + 3], 14), 4 + (o % 3) * 2, Math.min(a[o + 3], 14) * 0.8)));
    w.stats.country = { tiles: tiles.length, trees: Math.min(tr.length / 4, 15000), houses: Math.min(hs.length / 5, 30000) };
    return man.attribution;
  }).catch((e) => { console.warn("game: country layer", e); return null; });
} });

/** A country.js tile's mesh in three space (x east, y up, z south), heights less `base`; inside ±edge (the scene's own
 * ground) pushed under it. */
export function terrainGeo(t, base = 0, edge = 0) {
  const P = t.mesh.positions, n = P.length / 3, pos = new Float32Array(P.length), nor = new Float32Array(P.length), N = t.mesh.normals;
  for (let i = 0; i < n; i++) {
    const X = P[3 * i], Y = P[3 * i + 1], inSq = Math.abs(X) < edge && Math.abs(Y) < edge;
    pos[3 * i] = X; pos[3 * i + 1] = inSq ? Math.min(P[3 * i + 2] - base, -4) : P[3 * i + 2] - base; pos[3 * i + 2] = -Y;
    nor[3 * i] = N[3 * i]; nor[3 * i + 1] = N[3 * i + 2]; nor[3 * i + 2] = -N[3 * i + 1];
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3)); g.setAttribute("normal", new BufferAttribute(nor, 3)); g.setAttribute("color", new BufferAttribute(t.mesh.colors, 3));
  g.setIndex(new BufferAttribute(t.mesh.indices, 1));
  return g;
}
