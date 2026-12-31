// The country layer's houses of a tile (z9 near; stream.js build; registry "tile"): cheap shapes (tile-trees.js pick /
// put), the kit's regional houses (tile-life.js) stepped aside for.
import { BoxGeometry, ConeGeometry, Matrix4 } from "../../../vendor/three/three.module.js";
import { merge } from "../world.js";
import { register } from "../registry.js";
import { DECK } from "../country.js";
import { pick, put, tM, tQ, tS, tP, UP } from "./tile-trees.js";

register("tile", {
  id: "houses", order: 50,
  init(st) {
    st.houseG = merge([[new BoxGeometry(1, 2, 1), "#efe3cc", new Matrix4()] /* (as deep in the ground as it stands over it: on a slope its lower side hung in the air) */, [new ConeGeometry(0.78, 0.45, 4), "#b4502e", new Matrix4().makeTranslation(0, 1.2, 0, 0)]]);
    st.deckG = merge([[new BoxGeometry(1, 1, 1), "#8d7a5f", new Matrix4().makeTranslation(0, -0.5, 0)]]); // (a raft or a stilt house, not told which: a plain deck)
    st.keep.add(st.houseG); st.keep.add(st.deckG);
  },
  build(tile, st) {
    const { t, b } = tile;
    const at = pick(tile, st, b.houses, true);
    put(tile, st, st.deckG, b.houses, at.filter((j) => b.houses[j + 2] === DECK), (a, j) => tM.compose(tP.set(a[j], a[j + 2], -a[j + 1]), tQ.setFromAxisAngle(UP, -a[j + 4]), tS.set(Math.min(a[j + 3], 14) + 3, 1.6, Math.min(a[j + 3], 14) * 0.8 + 3))); // (down past the water's sheet)
    put(tile, st, st.houseG, b.houses, at, (a, j) => tM.compose(tP.set(a[j], a[j + 2], -a[j + 1]), tQ.setFromAxisAngle(UP, -a[j + 4]), tS.set(Math.min(a[j + 3], 14), 4 + (j % 3) * 2, Math.min(a[j + 3], 14) * 0.8)), !!t.meta?.occupier_built); // (Hoàng Sa: built under the occupation, plain grey)
  },
  dispose(st) { st.houseG.dispose(); st.deckG.dispose(); },
});
