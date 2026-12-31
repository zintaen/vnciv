// The country layer's terrain of a tile (stream.js build; registry "tile"): its ground mesh, inside the scene square
// pushed under the diorama's own ground, painted by its land use and the region's soil (ground.js).
import { BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial } from "../../../vendor/three/three.module.js";
import * as K from "../country.js";
import { groundAttrs, groundMaterial, loadGroundTextures, weightsOf } from "../ground.js";
import { MATTE_DRY } from "../look/shade.js";
import { register } from "../registry.js";
import { cutTiles } from "../detail/tilecut.js";

register("tile", {
  id: "ground", order: 10,
  build(tile, st) {
    const { t, b, g, x0, y0, side: s, ox, oy, base, edge, sq, mats } = tile, gdoc = st.gdoc;
    // terrain (inside the scene square pushed under the diorama's own ground)
    // (in place: the tile's own arrays become three's, no copies)
    const pos = b.mesh.positions, n = pos.length / 3, nor = b.mesh.normals;
    let H = null; // (the land's own heights, where the square pushed some of its corners under: stream.js heightM)
    for (let i = 0; i < n; i++) {
      const X = pos[3 * i], Y = pos[3 * i + 1], Z = pos[3 * i + 2], inSq = edge && sq(X + ox, Y + oy);
      if (inSq && !H) { H = new Float32Array(n); for (let k = 0; k < i; k++) H[k] = pos[3 * k + 1]; } if (H) H[i] = Z;
      pos[3 * i + 1] = inSq ? Math.min(Z - 9, base - 4) : Z; pos[3 * i + 2] = -Y;
      const ny = nor[3 * i + 1]; nor[3 * i + 1] = nor[3 * i + 2]; nor[3 * i + 2] = -ny;
    }
    tile.own = H;
    const geo = new BufferGeometry();
    geo.setAttribute("position", new BufferAttribute(pos, 3)); geo.setAttribute("normal", new BufferAttribute(nor, 3)); geo.setAttribute("color", new BufferAttribute(b.mesh.colors, 3));
    geo.setIndex(new BufferAttribute(b.mesh.indices, 1));
    let rows = null, corners = null;
    if (t.cls && gdoc) { // (divworld + real3: the ground painted by its land use and the region's soil, ground.js)
      const VG = K.hgrid(t)[1], vc = K.roundCls(t), Ws = tile.regs.map((r) => weightsOf(gdoc, r || undefined)), at = (q) => groundAttrs(vc, VG, n - (VG + 1) ** 2, Ws[q], gdoc.doc.water_classes, 1), mixed = tile.woods && [0, 1, 2, 3].map(at), a = mixed ? Object.fromEntries(["lu", "w0", "w1", "pd"].map((k) => [k, k === "pd" ? mixed[0].pd : K.cornered((q) => mixed[q][k], VG + 1, 4)])) : at(0);
      rows = Ws.find((W) => W.rows)?.rows || null; if (mixed) corners = { s: s / K.side(9), woods: tile.woods, rows: Ws.map((W) => !!W.rows) };
      geo.setAttribute("lu", new BufferAttribute(a.lu, 4, true)); geo.setAttribute("gw0", new BufferAttribute(a.w0, 4, true)); geo.setAttribute("pd", new BufferAttribute(a.pd, 2, true)); if (t.z === 9 && vc.includes(9)) tile.pd = a.pd.slice(); /* (a copy: once on the graphics card the mesh's own is let go) */ geo.setAttribute("gw1", new BufferAttribute(a.w1, 4, true));
      if (t.z === 9 && !st.gtex) st.gtex = loadGroundTextures(gdoc).then(st.kick); // (the PBR layers: once a near tile is in)
    }
    const mat = groundMaterial(new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0 }), rows, false, tile.wild, t.shore, !t.hf, corners, t.bank); mat.defines = { ...mat.defines, ...MATTE_DRY };
    if (t.z === 9) cutTiles(mat, 0.315); // (the hill over a street tile's road; the country's ground is drawn that much under the tiles' own)
    const terr = new Mesh(geo, mat); terr.receiveShadow = true; terr.layers.enable(2); g.add(terr); st.uploadOnce(geo, pos);
    mats.push(mat);
  },
});
