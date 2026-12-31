// The country layer's trees of a tile (z9 near; stream.js build; registry "tile"): cheap shapes, instanced in 1.6 km
// cells; the kit's are for the diorama. pick / put serve tile-houses.js too.
import { InstancedMesh, Matrix4, MeshLambertMaterial, CylinderGeometry, IcosahedronGeometry, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { M_PER_UNIT } from "../country.js";
import { merge } from "../world.js";
import { masked } from "../detail/mask.js";
import { MATTE } from "../look/shade.js";
import { register } from "../registry.js";

export const tM = new Matrix4(), tQ = new Quaternion(), tS = new Vector3(), tP = new Vector3(), UP = new Vector3(0, 1, 0);
// trees and houses (z9 near): cheap shapes; the kit's are for the diorama
// (up to `cap` outside the square and the landmark sites, every n-th over the whole tile, picked in place: no copies, tiles stream while moving)
export function pick(tile, st, src, house = false) {
  const { open, life } = tile, cap = 9000;
  const at = [], s = 5 * Math.max(1, Math.ceil(src.length / 5 / cap)); for (let i = 0; i + 4 < src.length && at.length < cap; i += s) if (open(src[i], src[i + 1]) && (house || tile.dry(src[i], src[i + 1])) && life?.plain(house, src, i) !== false) at.push(i); return at;
}
export function put(tile, st, geo0, src, all, f, grey = false) {
  const to = new Map(); for (const j of all) { const q = tile.life?.plain(geo0 !== st.treeG, src, j) || tile; (to.get(q) || to.set(q, []).get(q)).push(j); }
  for (const [q, at] of to) stand(tile, q, st, geo0, src, at, f, grey); // (what stands for a model whose pack is on its way has a group of its own: stream.js grow)
}
function stand(tile, { g, mats }, st, geo0, src, at, f, grey) {
  const m = masked(new MeshLambertMaterial(grey ? { color: "#a3a19c", transparent: true, opacity: 0 } : { vertexColors: true, transparent: true, opacity: 0 }), "inst"); mats.push(m); if (mats !== tile.mats) tile.mats.push(m); if (geo0 === st.treeG) m.defines = { ...m.defines, ...MATTE }; // (C14: none under a street tile)
  // (in 1.6 km cells, each its own mesh: the camera's frustum and far plane cull them; one mesh per 6.4 km tile was
  // drawn whole, past the haze too: ~1 M triangles of a desktop frame)
  const cells = new Map();
  for (const j of at) { const c = `${Math.floor(src[j] / 1600)},${Math.floor(src[j + 1] / 1600)}`; (cells.get(c) || cells.set(c, []).get(c)).push(j); }
  for (const list of cells.values()) {
    const im = new InstancedMesh(geo0, m, list.length);
    for (let i = 0; i < list.length; i++) { f(src, list[i]); im.setMatrixAt(i, tM); }
    im.computeBoundingSphere(); im.instanceMatrix.onUpload(st.gone); im.userData.part = geo0 === st.houseG || geo0 === st.deckG ? "houses" : "trees"; im.layers.enable(2); g.add(im); // (part: ext/atlas25d shows it by the map's toggles) // (placed once: the matrices live on the GPU)
  }
}

register("tile", {
  id: "trees", order: 40,
  init(st) {
    // real3: past the life zone a tree is a clump of three crowns (~14 m across, 78 triangles): with TREES_PER_CELL's
    // forest density the slopes read as a continuous canopy of bumps over the ground's canopy paint, not lone cones.
    // Each has its trunk, into the ground: until the life near the player is in one stands among them, and crowns alone hung in the air as dark diamonds
    const crown = (x, y, z, r, h, c) => [[new IcosahedronGeometry(1, 0), c, new Matrix4().makeScale(r, h, r).setPosition(x, y, z)], [new CylinderGeometry(0.16, 0.3, y + 2, 3, 1, true), "#6b5540", new Matrix4().setPosition(x, y / 2 - 1, z)]];
    st.treeG = merge([...crown(0, 9.5, 0, 4.6, 3.2, "#3b6834"), ...crown(4.6, 7.8, 2.2, 4, 2.8, "#456f3a"), ...crown(-3.4, 8.4, -3.6, 4.2, 3, "#33602f")]);
    st.keep.add(st.treeG);
  },
  build(tile, st) {
    const b = tile.b, { t } = tile, m = tile.side * M_PER_UNIT, own = (j) => { const c = t.cls[Math.min(t.G - 1, Math.floor((-b.trees[j + 1] / m) * t.G)) * t.G + Math.min(t.G - 1, Math.floor((b.trees[j] / m) * t.G))]; return c === 4 || c === 5 || c === 12; };
    // (none where the slopes have their own canopy, tile-hills.js: until the kit's trees near the player were in, these stood in it as dark green lumps with flat faces, 60 m from the eye at Hạ Long)
    put(tile, st, st.treeG, b.trees, pick(tile, st, b.trees).filter((j) => t.z !== 9 || !tile.wild || !own(j)), (a, j) => tM.compose(tP.set(a[j], a[j + 2], -a[j + 1]), tQ.setFromAxisAngle(UP, j), tS.setScalar(a[j + 3])));
  },
  dispose(st) { st.treeG.dispose(); },
});
