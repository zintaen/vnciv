// Role-play street clutter that the kit's modules do not carry: lettered shop signs (one canvas atlas of generic shop
// types and house numbers, never a real business or brand: horizontal boards over the shops, vertical boards out from
// the walls, lit like light boxes at night), air-conditioner units on the walls and laundry on the balconies. Each is
// one instanced mesh refilled with the kit (world.js relay): a handful of draw calls, two to a few dozen triangles each.
//
//   const S = streetClutter({phone});  S.meshes → add to the scene;  S.reset(); S.sign(x, y, z, yaw, w, h, vertical, seed);
//   S.ac(x, y, z, yaw, seed); S.laundry(x, y, z, yaw, seed); S.flush();  S.night(f);  S.dispose()
import { BoxGeometry, CanvasTexture, DoubleSide, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, Object3D, PlaneGeometry, SRGBColorSpace, BufferGeometry, Float32BufferAttribute } from "../../../vendor/three/three.module.js";

// generic trades and phrases only (no names, brands, phone numbers or addresses beyond a house number)
const TRADES = ["PHỞ BÒ", "BÚN CHẢ", "CƠM BÌNH DÂN", "TẠP HOÁ", "CẮT TÓC", "ĐIỆN THOẠI", "VÀNG BẠC", "THỜI TRANG", "CÀ PHÊ", "NHÀ THUỐC",
  "BÁNH MÌ", "SỬA XE MÁY", "NHÀ NGHỈ", "GIÀY DÉP", "KÍNH MẮT", "ĐIỆN MÁY", "BÚN BÒ", "TRÀ CHANH", "QUẦN ÁO", "MAY ĐO", "PHOTOCOPY",
  "HẢI SẢN", "ĐỒ GỖ", "SƠN NƯỚC", "VẢI - LỤA", "QUÀ LƯU NIỆM", "GỘI ĐẦU", "BIA HƠI", "CHÁO", "XÔI", "HOA TƯƠI", "VĂN PHÒNG PHẨM"];
const LINE2 = ["GIA TRUYỀN", "NGON - RẺ", "BÁN BUÔN - BÁN LẺ", "MỞ CỬA 6H - 22H", "UY TÍN - CHẤT LƯỢNG", "", "", ""];
const VERT = ["PHỞ", "CÀ PHÊ", "THUỐC", "VÀNG BẠC", "CƠM", "TÓC", "BIA", "NHÀ NGHỈ", "SIM THẺ", "GỘI ĐẦU", "SỬA XE", "KHÁCH SẠN",
  "BÚN", "MAY ĐO", "ĐIỆN THOẠI", "TẠP HOÁ"];
// [board, letters, light strip]
const STYLES = [["#b8231e", "#f5d23c", "#ffe08a"], ["#1f4e9a", "#ffffff", "#7fc4ff"], ["#f2f0e8", "#c0281f", "#ff6a5a"], ["#f2c230", "#b8231e", "#fff0a0"],
  ["#1d6b3a", "#ffffff", "#8af0b0"], ["#222222", "#f5d23c", "#ff5a5a"], ["#d9661f", "#ffffff", "#ffd0a0"], ["#e3eef5", "#1f3a6a", "#7fc4ff"]];
const H = 32, V = 32; // atlas cells: H horizontal (256 × 64 at 1024²), V vertical (64 × 256)

/** The sign atlas (a canvas: 4 × 8 horizontal cells over the top half, 16 × 2 vertical ones below). */
function atlas(size) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"), k = size / 1024, font = (px) => `bold ${Math.round(px * k)}px "Be Vietnam Pro", Arial, "Helvetica Neue", sans-serif`;
  const fit = (t, px, w) => { g.font = font(px); const m = g.measureText(t).width; if (m > w) g.font = font((px * w) / m); };
  for (let i = 0; i < H; i++) {
    const x = (i % 4) * 256 * k, y = Math.floor(i / 4) * 64 * k, [bg, fg, led] = STYLES[(i * 5) % STYLES.length];
    g.fillStyle = bg; g.fillRect(x, y, 256 * k, 64 * k);
    g.strokeStyle = led; g.lineWidth = 3 * k; g.strokeRect(x + 3 * k, y + 3 * k, 250 * k, 58 * k); // (the LED strip round the board)
    const l2 = LINE2[i % LINE2.length] || `SỐ ${1 + ((i * 37) % 140)}`;
    g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
    fit(TRADES[i % TRADES.length], 34, 232 * k); g.fillText(TRADES[i % TRADES.length], x + 128 * k, y + 25 * k);
    fit(l2, 15, 200 * k); g.fillText(l2, x + 128 * k, y + 50 * k);
  }
  for (let i = 0; i < V; i++) {
    const x = (i % 16) * 64 * k, y = 512 * k + Math.floor(i / 16) * 256 * k, [bg, fg, led] = STYLES[(i * 3 + 1) % STYLES.length], words = VERT[i % VERT.length].split(" ");
    g.fillStyle = bg; g.fillRect(x, y, 64 * k, 256 * k);
    g.strokeStyle = led; g.lineWidth = 3 * k; g.strokeRect(x + 3 * k, y + 3 * k, 58 * k, 250 * k);
    g.fillStyle = fg; g.textAlign = "center"; g.textBaseline = "middle";
    const step = 236 / Math.max(2, words.length);
    words.forEach((w, j) => { fit(w, Math.min(30, step * 0.8), 54 * k); g.fillText(w, x + 32 * k, y + (10 + step * (j + 0.5)) * k); });
  }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** An instanced quad whose instances each show one atlas cell (attribute sgR = [u0, v0, su, sv]). */
function signMat(tex) {
  const m = new MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: new Color("#ffffff"), emissiveIntensity: 0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 sgR;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_MAP\nvMapUv = uv * sgR.zw + sgR.xy;\n#endif\n#ifdef USE_EMISSIVEMAP\nvEmissiveMapUv = uv * sgR.zw + sgR.xy;\n#endif");
  };
  m.customProgramCacheKey = () => "sign";
  return m;
}

/** The clutter set for a scene. cap: instances per kind (the kit's houses and blocks within its radius). */
export function streetClutter({ phone = false, cap = phone ? 900 : 2600 } = {}) {
  const tex = atlas(phone ? 512 : 1024), o = new Object3D();
  const quad = new PlaneGeometry(1, 1);
  const signs = new InstancedMesh(quad, signMat(tex), cap);
  const rect = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); rect.setUsage(DynamicDrawUsage); quad.setAttribute("sgR", rect);
  // an air conditioner's outdoor unit: a pale box with a dark fan grille on its face
  const acG = new BoxGeometry(0.82, 0.56, 0.3); acG.translate(0, 0, 0.15);
  const acM = new MeshLambertMaterial({ color: "#d9d6cf" });
  const ac = new InstancedMesh(acG, acM, cap); ac.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  // laundry: four garments on a line (vertex colours tinted per instance)
  const lg = new BufferGeometry(), P = [], C = [], cols = [[0.85, 0.85, 0.82], [0.55, 0.62, 0.78], [0.78, 0.4, 0.38], [0.92, 0.8, 0.45], [0.35, 0.38, 0.42]];
  for (let i = 0; i < 4; i++) {
    const x0 = -0.9 + i * 0.46, w = 0.38, h = 0.5 + (i % 2) * 0.25, c = cols[i % cols.length];
    for (const [x, y] of [[x0, 0], [x0 + w, 0], [x0 + w, -h], [x0, 0], [x0 + w, -h], [x0, -h]]) { P.push(x, y, 0); C.push(...c); }
  }
  lg.setAttribute("position", new Float32BufferAttribute(P, 3)); lg.setAttribute("color", new Float32BufferAttribute(C, 3)); lg.computeVertexNormals();
  const laundryM = new InstancedMesh(lg, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), cap);
  laundryM.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  const meshes = [signs, ac, laundryM];
  for (const m of meshes) { m.count = 0; m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = true; }
  ac.castShadow = true;
  const n = [0, 0, 0], tint = new Color();
  const place = (m, i, x, y, z, yaw, sx, sy) => { o.position.set(x, y, z); o.rotation.set(0, yaw, 0); o.scale.set(sx, sy, 1); o.updateMatrix(); m.setMatrixAt(i, o.matrix); };
  return {
    meshes,
    reset() { n[0] = n[1] = n[2] = 0; },
    /** A board centred at (x, y, z) three space facing yaw, w × h m; vertical = a tall board; seed picks the cell. */
    sign(x, y, z, yaw, w, h, vertical, seed) {
      if (n[0] >= cap) return;
      const i = n[0]++, c = seed % (vertical ? V : H);
      if (vertical) rect.setXYZW(i, (c % 16) / 16, 1 - 0.5 - (Math.floor(c / 16) + 1) * 0.25, 1 / 16, 0.25);
      else rect.setXYZW(i, (c % 4) / 4, 1 - (Math.floor(c / 4) + 1) / 16, 0.25, 1 / 16);
      place(signs, i, x, y, z, yaw, w, h);
    },
    ac(x, y, z, yaw, seed) { if (n[1] >= cap) return; const i = n[1]++; place(ac, i, x, y, z, yaw, 1, 1); ac.setColorAt(i, tint.setScalar(0.82 + (seed % 5) * 0.04)); },
    laundry(x, y, z, yaw, seed) { if (n[2] >= cap) return; const i = n[2]++; place(laundryM, i, x, y, z, yaw + (seed % 2) * Math.PI, 1, 1); laundryM.setColorAt(i, tint.setRGB(...cols[seed % cols.length]).lerp(new Color(1, 1, 1), 0.5)); },
    flush() {
      meshes.forEach((m, k) => { m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; if (n[k]) m.computeBoundingSphere(); });
      rect.needsUpdate = true;
    },
    /** 0 day … 1 night: the boards light up. */
    night(f) { signs.material.emissiveIntensity = f * 0.85; },
    dispose() { tex.dispose(); for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); m.dispose(); } },
  };
}
