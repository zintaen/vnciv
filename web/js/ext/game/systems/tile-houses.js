// The country layer's houses of a tile (z9 near; stream.js build; registry "tile"): cheap shapes (tile-trees.js pick /
// put), the kit's regional houses (tile-life.js) stepped aside for.
import { BoxGeometry, ConeGeometry, Matrix4 } from "../../../vendor/three/three.module.js";
import { merge } from "../world.js";
import { register } from "../registry.js";
import { pick, put, tM, tQ, tS, tP, UP } from "./tile-trees.js";

register("tile", {
  id: "houses", order: 50,
  init(st) {
    st.houseG = merge([[new BoxGeometry(1, 1, 1), "#efe3cc", new Matrix4().makeTranslation(0, 0.5, 0)], [new ConeGeometry(0.78, 0.45, 4), "#b4502e", new Matrix4().makeTranslation(0, 1.2, 0, 0)]]);
    st.keep.add(st.houseG);
  },
  build(tile, st) {
    const { t, b } = tile;
    put(tile, st, st.houseG, b.houses, pick(tile, st, b.houses, true), (a, j) => tM.compose(tP.set(a[j], a[j + 2], -a[j + 1]), tQ.setFromAxisAngle(UP, -a[j + 4]), tS.set(Math.min(a[j + 3], 14), 4 + (j % 3) * 2, Math.min(a[j + 3], 14) * 0.8)), !!t.meta?.occupier_built); // (Hoàng Sa: built under the occupation, plain grey)
  },
  dispose(st) { st.houseG.dispose(); },
});
