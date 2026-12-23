// Role-play street clutter that the kit's modules do not carry: lettered 3D lightboxes (one canvas atlas of generic
// shop types and house numbers, never a real business or brand: horizontal boards over the shops, vertical boards out
// from the walls with steel mounting brackets, lit like light boxes at night), detailed 3D AC condenser units (recessed
// fan shroud, grille slats, refrigerant pipe elbow & L-brackets), balcony laundry, striped tarps (bạt sọc dứa), wall-
// climbing bougainvillea trellises (giàn hoa giấy), accordion steel security gates (cửa xếp sắt), floor spirit shrines
// (bàn thờ ông Địa) and street vendor parasols (ô dù).
//
//   const S = streetClutter();  S.meshes → add to the scene;  S.reset();
//   S.sign(...); S.ac(...); S.laundry(...); S.tarp(...); S.bougainvillea(...); S.gate(...); S.altar(...); S.umbrella(...);
//   S.flush();  S.night(f);  S.dispose()
import { hangCloth } from "./cloth.js";
import {
  BufferGeometry, CanvasTexture, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute,
  InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, MeshStandardMaterial, Object3D, SRGBColorSpace,
} from "../../../vendor/three/three.module.js";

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
const WHITE = new Color(1, 1, 1);

/** The sign atlas (a canvas: 4 × 8 horizontal cells over the top half, 16 × 2 vertical ones below). */
function atlas(size) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d"), k = size / 1024, font = (px) => `bold ${Math.round(px * k)}px "Be Vietnam Pro", Arial, "Helvetica Neue", sans-serif`;
  const fit = (t, px, w) => { g.font = font(px); const m = g.measureText(t).width; if (m > w) g.font = font((px * w) / m); };
  for (let i = 0; i < H; i++) {
    const x = (i % 4) * 256 * k, y = Math.floor(i / 4) * 64 * k, [bg, fg, led] = STYLES[(i * 5) % STYLES.length];
    g.fillStyle = bg; g.fillRect(x, y, 256 * k, 64 * k);
    g.strokeStyle = led; g.lineWidth = 3 * k; g.strokeRect(x + 3 * k, y + 3 * k, 250 * k, 58 * k);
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

function makeBuf(P, N, C, U, extra) {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(P, 3));
  if (N) g.setAttribute("normal", new Float32BufferAttribute(N, 3));
  g.setAttribute("color", new Float32BufferAttribute(C, 3));
  if (U) g.setAttribute("uv", new Float32BufferAttribute(U, 2));
  if (extra) for (const [k, v] of Object.entries(extra)) g.setAttribute(k, v);
  if (!N) g.computeVertexNormals();
  return g;
}

function pushQuad(P, N, C, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, r, g, b, U, F, fVal, u0 = 0, v0 = 0, u1 = 0, v1 = 0) {
  P.push(ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz);
  for (let i = 0; i < 6; i++) { N.push(nx, ny, nz); C.push(r, g, b); }
  if (U) U.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
  if (F) for (let i = 0; i < 6; i++) F.push(fVal);
}

function pushAutoQuad(P, N, C, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, r, g, b) {
  const ux = bx - ax, uy = by - ay, uz = bz - az, vx = dx - ax, vy = dy - ay, vz = dz - az;
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const ln = Math.hypot(nx, ny, nz) || 1; nx /= ln; ny /= ln; nz /= ln;
  pushQuad(P, N, C, ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, nx, ny, nz, r, g, b);
}

function pushBox(P, N, C, x0, y0, z0, x1, y1, z1, r, g, b, U, F) {
  pushQuad(P, N, C, x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, r, g, b, U, F, 0);
  pushQuad(P, N, C, x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, r * 0.85, g * 0.85, b * 0.85, U, F, 0);
  pushQuad(P, N, C, x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, r * 0.92, g * 0.92, b * 0.92, U, F, 0);
  pushQuad(P, N, C, x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, r * 0.92, g * 0.92, b * 0.92, U, F, 0);
  pushQuad(P, N, C, x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, r * 1.05, g * 1.05, b * 1.05, U, F, 0);
  pushQuad(P, N, C, x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, r * 0.72, g * 0.72, b * 0.72, U, F, 0);
}

function pushCyl(P, N, C, cx, cy, cz, rad, x0, x1, axis, segs, r, g, b) {
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    if (axis === "z") {
      pushAutoQuad(P, N, C, cx + c0 * rad, cy + s0 * rad, x0, cx + c1 * rad, cy + s1 * rad, x0, cx + c1 * rad, cy + s1 * rad, x1, cx + c0 * rad, cy + s0 * rad, x1, r, g, b);
    } else if (axis === "y") {
      pushAutoQuad(P, N, C, cx + c0 * rad, x0, cz + s0 * rad, cx + c1 * rad, x0, cz + s1 * rad, cx + c1 * rad, x1, cz + s1 * rad, cx + c0 * rad, x1, cz + s0 * rad, r, g, b);
    } else {
      pushAutoQuad(P, N, C, x0, cy + c0 * rad, cz + s0 * rad, x0, cy + c1 * rad, cz + s1 * rad, x1, cy + c1 * rad, cz + s1 * rad, x1, cy + c0 * rad, cz + s0 * rad, r, g, b);
    }
  }
}

/** Extruded 3D lightbox: brushed aluminum frame casing (`aFace=0`, vertex-colored) + recessed glowing acrylic face (`aFace=1`, atlas UV). */
function lightboxGeo() {
  const P = [], N = [], C = [], U = [], F = [];
  const bw = 0.032, bh = 0.042;
  // rear housing box behind bezel
  pushBox(P, N, C, -0.5, -0.5, -0.01, 0.5, 0.5, 0.055, 0.20, 0.22, 0.25, U, F);
  // front stepped aluminum bezel (4 perimeter rails)
  pushBox(P, N, C, -0.5, 0.5 - bh, 0.055, 0.5, 0.5, 0.082, 0.36, 0.38, 0.42, U, F);
  pushBox(P, N, C, -0.5, -0.5, 0.055, 0.5, -0.5 + bh, 0.082, 0.34, 0.36, 0.40, U, F);
  pushBox(P, N, C, -0.5, -0.5 + bh, 0.055, -0.5 + bw, 0.5 - bh, 0.082, 0.35, 0.37, 0.41, U, F);
  pushBox(P, N, C, 0.5 - bw, -0.5 + bh, 0.055, 0.5, 0.5 - bh, 0.082, 0.35, 0.37, 0.41, U, F);
  // recessed front acrylic panel carrying the sgR atlas cell
  pushQuad(P, N, C, -0.5 + bw, -0.5 + bh, 0.068, 0.5 - bw, -0.5 + bh, 0.068, 0.5 - bw, 0.5 - bh, 0.068, -0.5 + bw, 0.5 - bh, 0.068, 0, 0, 1, 1, 1, 1, U, F, 1.0, 0, 0, 1, 1);
  return makeBuf(P, N, C, U, { aFace: new Float32BufferAttribute(F, 1) });
}

/** Galvanized steel mounting bracket arms for projecting vertical lightboxes (biển vẫy). */
function bracketGeo() {
  const P = [], N = [], C = [];
  for (const sy of [-0.36, 0.36]) {
    pushBox(P, N, C, 0.26, sy - 0.02, -0.025, 0.63, sy + 0.02, 0.025, 0.28, 0.30, 0.33); // horizontal arm to wall
    pushBox(P, N, C, 0.59, sy - 0.06, -0.04, 0.63, sy + 0.06, 0.04, 0.24, 0.26, 0.29);   // wall anchor plate
  }
  pushAutoQuad(P, N, C, 0.32, 0.35, -0.014, 0.59, 0.14, -0.014, 0.59, 0.18, -0.014, 0.32, 0.38, -0.014, 0.26, 0.28, 0.31);
  pushAutoQuad(P, N, C, 0.59, 0.14, 0.014, 0.32, 0.35, 0.014, 0.32, 0.38, 0.014, 0.59, 0.18, 0.014, 0.26, 0.28, 0.31);
  return makeBuf(P, N, C);
}

/** Detailed 3D outdoor AC condenser unit: cabinet, circular fan recess/blades/grille, louvres, pipe elbow & L-brackets. */
function acGeo() {
  const P = [], N = [], C = [];
  // sheet metal casing + top protective cap
  pushBox(P, N, C, -0.39, -0.27, 0.04, 0.39, 0.27, 0.28, 0.88, 0.86, 0.82);
  pushBox(P, N, C, -0.40, 0.26, 0.03, 0.40, 0.29, 0.29, 0.80, 0.78, 0.75);
  // recessed circular fan cavity (left side x = -0.11)
  const fx = -0.11, fy = 0.0;
  for (let i = 0; i < 12; i++) {
    const a0 = (i / 12) * Math.PI * 2, a1 = ((i + 1) / 12) * Math.PI * 2;
    pushQuad(P, N, C, fx, fy, 0.283, fx + Math.cos(a0) * 0.20, fy + Math.sin(a0) * 0.20, 0.283, fx + Math.cos(a1) * 0.20, fy + Math.sin(a1) * 0.20, 0.283, fx, fy, 0.283, 0, 0, 1, 0.12, 0.13, 0.15);
  }
  pushCyl(P, N, C, fx, fy, 0, 0.048, 0.282, 0.292, "z", 8, 0.26, 0.28, 0.30); // motor hub
  for (let b = 0; b < 3; b++) { // 3 curved blades inside grille
    const a = b * 2.094, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(a + 0.45), sb = Math.sin(a + 0.45);
    pushQuad(P, N, C, fx + ca * 0.05, fy + sa * 0.05, 0.286, fx + ca * 0.18, fy + sa * 0.18, 0.286, fx + cb * 0.18, fy + sb * 0.18, 0.289, fx + cb * 0.05, fy + sb * 0.05, 0.289, 0, 0, 1, 0.22, 0.24, 0.27);
  }
  for (let g = -3; g <= 3; g++) { // horizontal & outer fan grille slats
    const gy = g * 0.056, hw = Math.sqrt(Math.max(0.01, 0.21 * 0.21 - gy * gy));
    pushBox(P, N, C, fx - hw, gy - 0.006, 0.292, fx + hw, gy + 0.006, 0.302, 0.56, 0.56, 0.54);
  }
  pushBox(P, N, C, fx - 0.075, -0.20, 0.292, fx - 0.065, 0.20, 0.302, 0.56, 0.56, 0.54);
  pushBox(P, N, C, fx + 0.065, -0.20, 0.292, fx + 0.075, 0.20, 0.302, 0.56, 0.56, 0.54);
  // right service panel + exhaust louvres + valve cover
  for (let l = 0; l < 4; l++) pushBox(P, N, C, 0.16, 0.04 + l * 0.046, 0.28, 0.34, 0.055 + l * 0.046, 0.292, 0.64, 0.63, 0.60);
  pushBox(P, N, C, 0.385, -0.22, 0.10, 0.425, -0.04, 0.22, 0.35, 0.36, 0.38);
  // insulated copper refrigerant pipe elbow entering the building wall
  pushCyl(P, N, C, 0.405, -0.16, 0, 0.02, 0.0, 0.14, "z", 6, 0.86, 0.84, 0.78);
  pushCyl(P, N, C, 0.405, -0.10, 0, 0.014, 0.0, 0.14, "z", 6, 0.74, 0.46, 0.30);
  // galvanized L-brackets anchored against wall
  for (const bx of [-0.27, 0.27]) {
    pushBox(P, N, C, bx - 0.022, -0.44, 0.0, bx + 0.022, -0.24, 0.026, 0.44, 0.46, 0.50);
    pushBox(P, N, C, bx - 0.022, -0.295, 0.026, bx + 0.022, -0.268, 0.30, 0.48, 0.50, 0.54);
  }
  return makeBuf(P, N, C);
}

/** Striped Vietnamese shopfront tarp canopy (bạt sọc dứa) scaled by (w, 1, d). */
function tarpGeo() {
  const P = [], N = [], C = [], stripes = 14;
  // classic alternating bạt sọc dứa palette: royal blue, bright white, crimson red
  const pal = [[0.14, 0.42, 0.84], [0.95, 0.95, 0.93], [0.85, 0.20, 0.20], [0.95, 0.95, 0.93]];
  for (let i = 0; i < stripes; i++) {
    const x0 = -0.5 + i / stripes, x1 = -0.5 + (i + 1) / stripes, [r, g, b] = pal[i % pal.length];
    // sloped canopy with gentle center sag (double-sided visual thickness via top + underside)
    pushAutoQuad(P, N, C, x0, 0.34, 0.0, x0, 0.0, 1.0, x1, 0.0, 1.0, x1, 0.34, 0.0, r, g, b);
    pushAutoQuad(P, N, C, x1, 0.336, 0.0, x1, -0.004, 1.0, x0, -0.004, 1.0, x0, 0.336, 0.0, r * 0.78, g * 0.78, b * 0.78);
    // hanging scalloped front valance flap
    const drop = i % 2 ? -0.24 : -0.19;
    pushAutoQuad(P, N, C, x0, drop, 1.0, x1, drop, 1.0, x1, 0.0, 1.0, x0, 0.0, 1.0, r, g, b);
    pushAutoQuad(P, N, C, x1, drop, 0.996, x0, drop, 0.996, x0, 0.0, 0.996, x1, 0.0, 0.996, r * 0.78, g * 0.78, b * 0.78);
  }
  // front roller tube + steel tension arms back to wall
  pushBox(P, N, C, -0.5, -0.02, 0.98, 0.5, 0.01, 1.01, 0.65, 0.67, 0.70);
  for (const sx of [-0.48, 0.48]) pushAutoQuad(P, N, C, sx - 0.01, -0.52, 0.02, sx + 0.01, -0.52, 0.02, sx + 0.01, -0.02, 0.98, sx - 0.01, -0.02, 0.98, 0.46, 0.48, 0.52);
  return makeBuf(P, N, C);
}

/** Wall-climbing bougainvillea vine trellis (giàn hoa giấy leo tường), normalized 1 × 1 XY, z ∈ [0, 0.45]. */
function bougainvilleaGeo() {
  const P = [], N = [], C = [];
  // timber/steel lattice trellis on wall
  for (let i = 0; i <= 4; i++) {
    const x = -0.48 + i * 0.24;
    pushBox(P, N, C, x - 0.015, -0.5, 0.02, x + 0.015, 0.5, 0.055, 0.36, 0.25, 0.16);
  }
  for (let j = 0; j <= 3; j++) {
    const y = -0.45 + j * 0.30;
    pushBox(P, N, C, -0.5, y - 0.018, 0.04, 0.5, y + 0.018, 0.075, 0.34, 0.24, 0.15);
  }
  // lush cascading green foliage + magenta/pink bougainvillea bract clusters
  const clusters = [
    [-0.36, 0.28, 0.16, 0.20, 0.18, 0], [-0.14, 0.36, 0.20, 0.24, 0.20, 1], [0.16, 0.32, 0.22, 0.22, 0.18, 0], [0.38, 0.24, 0.18, 0.18, 0.16, 1],
    [-0.42, 0.02, 0.20, 0.18, 0.22, 1], [-0.20, 0.08, 0.24, 0.22, 0.18, 0], [0.06, 0.10, 0.26, 0.22, 0.20, 1], [0.34, 0.04, 0.22, 0.20, 0.20, 0],
    [-0.34, -0.26, 0.18, 0.16, 0.20, 0], [-0.08, -0.22, 0.20, 0.18, 0.20, 1], [0.22, -0.24, 0.18, 0.16, 0.18, 0], [0.42, -0.30, 0.14, 0.14, 0.16, 1],
  ];
  for (const [cx, cy, cz, w, h, fl] of clusters) {
    pushBox(P, N, C, cx - w * 0.5, cy - h * 0.5, 0.06, cx + w * 0.5, cy + h * 0.5, cz + 0.10, 0.18 + fl * 0.05, 0.44 + fl * 0.06, 0.15);
    // dense blossom tufts protruding outward
    pushBox(P, N, C, cx - w * 0.38, cy - h * 0.32, cz + 0.04, cx + w * 0.18, cy + h * 0.36, cz + 0.20, 0.92, 0.24, 0.56);
    pushBox(P, N, C, cx - w * 0.10, cy - h * 0.42, cz + 0.08, cx + w * 0.42, cy + h * 0.18, cz + 0.22, 0.98, 0.46, 0.70);
    if (fl) pushBox(P, N, C, cx - w * 0.16, cy - h * 0.10, cz + 0.14, cx + w * 0.22, cy + h * 0.24, cz + 0.26, 0.96, 0.88, 0.92);
  }
  return makeBuf(P, N, C);
}

/** Vietnamese folding accordion steel security gate (cửa xếp sắt), normalized 1 × 1 XY sitting on ground y ∈ [0, 1]. */
function gateGeo() {
  const P = [], N = [], C = [];
  // top & bottom galvanized U-tracks across bay width
  pushBox(P, N, C, -0.5, 0.975, 0.0, 0.5, 1.0, 0.055, 0.30, 0.34, 0.36);
  pushBox(P, N, C, -0.5, 0.0, 0.0, 0.5, 0.025, 0.055, 0.34, 0.36, 0.38);
  // retracted accordion stacks framing left and right shop jambs (center stays open for unobstructed entrances)
  for (const side of [-1, 1]) {
    for (let k = 0; k < 5; k++) {
      const px = side * (0.48 - k * 0.036);
      pushBox(P, N, C, px - 0.008, 0.02, 0.006, px + 0.008, 0.98, 0.048, 0.24, 0.38, 0.36);
      if (k < 4) {
        const nx = side * (0.48 - (k + 1) * 0.036);
        for (let r = 0; r < 4; r++) {
          const y0 = 0.08 + r * 0.22, y1 = y0 + 0.16;
          pushAutoQuad(P, N, C, px, y0, 0.05, nx, y1, 0.05, nx, y1 + 0.015, 0.05, px, y0 + 0.015, 0.05, 0.64, 0.67, 0.70);
          pushAutoQuad(P, N, C, px, y1, 0.05, nx, y0, 0.05, nx, y0 + 0.015, 0.05, px, y1 + 0.015, 0.05, 0.64, 0.67, 0.70);
        }
      }
    }
  }
  return makeBuf(P, N, C);
}

/** Traditional red-gold lacquered floor spirit shrine (bàn thờ ông Địa), base at y = 0, facing +Z. */
function altarGeo() {
  const P = [], N = [], C = [];
  // stepped crimson base plinth
  pushBox(P, N, C, -0.22, 0.0, 0.0, 0.22, 0.07, 0.36, 0.54, 0.09, 0.07);
  // back + side red lacquered shrine cabinet walls
  pushBox(P, N, C, -0.20, 0.07, 0.01, 0.20, 0.50, 0.06, 0.60, 0.10, 0.08);
  pushBox(P, N, C, -0.20, 0.07, 0.06, -0.16, 0.50, 0.30, 0.58, 0.10, 0.08);
  pushBox(P, N, C, 0.16, 0.07, 0.06, 0.20, 0.50, 0.30, 0.58, 0.10, 0.08);
  // gold-leaf dragon pillars + carved roof cornice & top finial
  pushBox(P, N, C, -0.19, 0.07, 0.28, -0.15, 0.50, 0.32, 0.92, 0.70, 0.16);
  pushBox(P, N, C, 0.15, 0.07, 0.28, 0.19, 0.50, 0.32, 0.92, 0.70, 0.16);
  pushBox(P, N, C, -0.23, 0.49, 0.0, 0.23, 0.56, 0.36, 0.64, 0.12, 0.08);
  pushBox(P, N, C, -0.17, 0.56, 0.05, 0.17, 0.60, 0.31, 0.92, 0.72, 0.18);
  // miniature white porcelain incense cup + offering dish on altar floor
  pushCyl(P, N, C, 0.0, 0.07, 0.22, 0.042, 0.07, 0.14, "y", 8, 0.94, 0.92, 0.88);
  pushBox(P, N, C, -0.09, 0.07, 0.11, 0.09, 0.28, 0.14, 0.90, 0.66, 0.15); // tablet backdrop
  return makeBuf(P, N, C);
}

/** Tiny glowing ember/altar-lamp dot inside bàn thờ ông Địa (glows warmly at dusk/night). */
function altarGlowGeo() {
  const P = [], N = [], C = [];
  pushBox(P, N, C, -0.035, 0.15, 0.20, 0.035, 0.22, 0.25, 1.0, 0.55, 0.18);
  pushBox(P, N, C, -0.12, 0.42, 0.24, -0.08, 0.46, 0.28, 1.0, 0.28, 0.12);
  pushBox(P, N, C, 0.08, 0.42, 0.24, 0.12, 0.46, 0.28, 1.0, 0.28, 0.12);
  return makeBuf(P, N, C);
}

/** Colorful street vendor parasol (ô dù) with weighted stand, octagonal ribbed canopy & hanging skirt. */
function umbrellaGeo() {
  const P = [], N = [], C = [], segs = 8, rOut = 1.15, yEdge = 1.98, yPeak = 2.36;
  // heavy base disc + galvanized steel mast
  pushCyl(P, N, C, 0, 0, 0, 0.22, 0.0, 0.07, "y", 8, 0.28, 0.29, 0.31);
  pushCyl(P, N, C, 0, 0, 0, 0.025, 0.07, yPeak, "y", 6, 0.66, 0.68, 0.72);
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
    const x0 = Math.cos(a0) * rOut, z0 = Math.sin(a0) * rOut, x1 = Math.cos(a1) * rOut, z1 = Math.sin(a1) * rOut;
    // alternate white & tintable stripe panels so instanceColor produces vibrant striped parasols
    const w = i % 2 === 0;
    const r = w ? 0.96 : 0.85, g = w ? 0.96 : 0.85, b = w ? 0.94 : 0.85;
    pushAutoQuad(P, N, C, 0, yPeak, 0, x0, yEdge, z0, x1, yEdge, z1, 0, yPeak, 0, r, g, b);
    pushAutoQuad(P, N, C, 0, yPeak - 0.01, 0, x1, yEdge - 0.01, z1, x0, yEdge - 0.01, z0, 0, yPeak - 0.01, 0, r * 0.76, g * 0.76, b * 0.76);
    // hanging skirt valance
    pushAutoQuad(P, N, C, x0, yEdge - 0.15, z0, x1, yEdge - 0.15, z1, x1, yEdge, z1, x0, yEdge, z0, r, g, b);
    pushAutoQuad(P, N, C, x1, yEdge - 0.15, z1, x0, yEdge - 0.15, z0, x0, yEdge, z0, x1, yEdge, z1, r * 0.78, g * 0.78, b * 0.78);
  }
  return makeBuf(P, N, C);
}

/** An instanced 3D lightbox material: acrylic front panel uses sgR atlas + night glow; aluminum bezel stays metallic. */
function signMat(tex) {
  const m = new MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: new Color("#ffffff"), emissiveIntensity: 0, vertexColors: true });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 sgR;\nattribute float aFace;\nvarying float vSignFace;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvSignFace = aFace;\n#ifdef USE_MAP\nvMapUv = uv * sgR.zw + sgR.xy;\n#endif\n#ifdef USE_EMISSIVEMAP\nvEmissiveMapUv = uv * sgR.zw + sgR.xy;\n#endif");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vSignFace;")
      .replace("#include <map_fragment>", "#ifdef USE_MAP\nvec4 sampledDiffuseColor = texture2D( map, vMapUv );\ndiffuseColor *= mix( vec4( 1.0 ), sampledDiffuseColor, step( 0.5, vSignFace ) );\n#endif")
      .replace("#include <emissivemap_fragment>", "#ifdef USE_EMISSIVEMAP\nvec4 emissiveColor = texture2D( emissiveMap, vEmissiveMapUv );\ntotalEmissiveRadiance *= emissiveColor.rgb * step( 0.5, vSignFace );\n#endif");
  };
  m.customProgramCacheKey = () => "sign3d";
  m.userData.gm = { sign: true };
  return m;
}

/** The clutter set for a scene. cap: instances per kind (the kit's houses and blocks within its radius). */
export function streetClutter({ cap = 2600 } = {}) {
  const tex = atlas(1024), o = new Object3D();
  const lbG = lightboxGeo();
  const signM = signMat(tex), signs = new InstancedMesh(lbG, signM, cap);
  const rect = new InstancedBufferAttribute(new Float32Array(cap * 4), 4); rect.setUsage(DynamicDrawUsage); lbG.setAttribute("sgR", rect);
  const signBrk = new InstancedMesh(bracketGeo(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.72 }), cap);
  const ac = new InstancedMesh(acGeo(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.58, metalness: 0.25 }), cap);
  ac.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);

  // laundry: four garments on a line (vertex colours tinted per instance)
  const lg = new BufferGeometry(), P = [], C = [], cols = [[0.85, 0.85, 0.82], [0.55, 0.62, 0.78], [0.78, 0.4, 0.38], [0.92, 0.8, 0.45], [0.35, 0.38, 0.42]];
  for (let i = 0; i < 4; i++) {
    const x0 = -0.65 + i * 0.42, w = 0.26 + (i % 2) * 0.08, h = 0.42 + (i % 3) * 0.12, c = cols[i];
    P.push(x0, 0, 0.1, x0 + w, 0, 0.1, x0 + w, -h, 0.1, x0, 0, 0.1, x0 + w, -h, 0.1, x0, -h, 0.1);
    for (let k = 0; k < 6; k++) C.push(c[0], c[1], c[2]);
  }
  lg.setAttribute("position", new Float32BufferAttribute(P, 3)); lg.setAttribute("color", new Float32BufferAttribute(C, 3)); lg.computeVertexNormals();
  const laundryM = new InstancedMesh(lg, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), cap);
  laundryM.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);

  // Vietnamese shopfront & sidewalk architectural clutter
  const tarpM = new InstancedMesh(tarpGeo(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.76, metalness: 0.04 }), cap);
  tarpM.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  const bougM = new InstancedMesh(bougainvilleaGeo(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.02 }), cap);
  bougM.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  const gateM = new InstancedMesh(gateGeo(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.68 }), cap);
  gateM.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
  const altarM = new InstancedMesh(altarGeo(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.28 }), cap);
  const altarGlowMat = new MeshLambertMaterial({ vertexColors: true, emissive: new Color("#ff5518"), emissiveIntensity: 0.35 });
  const altarGlowM = new InstancedMesh(altarGlowGeo(), altarGlowMat, cap);
  const umbM = new InstancedMesh(umbrellaGeo(), new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.06 }), cap);
  umbM.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);

  hangCloth(laundryM, (x, y) => -y / 0.66, 0.22); hangCloth(tarpM, (x, y, z) => (z > 0.99 && y < -0.05 ? 1 : 0), 0.13);

  const meshes = [signs, signBrk, ac, laundryM, tarpM, bougM, gateM, altarM, altarGlowM, umbM];
  for (const m of meshes) { m.count = 0; m.instanceMatrix.setUsage(DynamicDrawUsage); m.frustumCulled = true; }
  ac.castShadow = true; tarpM.castShadow = true; umbM.castShadow = true;
  const n = new Int32Array(meshes.length), tint = new Color();
  const TARP_TINTS = [[1.0, 1.0, 1.0], [0.88, 0.98, 1.0], [1.0, 0.92, 0.90], [0.84, 1.0, 0.90]];
  const BOUG_TINTS = [[1.0, 1.0, 1.0], [1.0, 0.88, 0.95], [0.92, 0.84, 1.0], [1.0, 0.86, 0.82]];
  const GATE_TINTS = [[0.86, 0.96, 0.94], [0.80, 0.88, 0.96], [0.92, 0.92, 0.90], [0.76, 0.82, 0.84]];
  const UMB_TINTS = [[0.92, 0.24, 0.22], [0.18, 0.48, 0.92], [0.18, 0.68, 0.34], [0.96, 0.72, 0.16], [0.92, 0.44, 0.16]];

  const place = (m, i, x, y, z, yaw, sx, sy, sz = 1) => {
    o.position.set(x, y, z); o.rotation.set(0, yaw, 0); o.scale.set(sx, sy, sz); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
  };
  let prevVx = 1e9, prevVz = 1e9;
  return {
    meshes,
    reset() { n.fill(0); prevVx = 1e9; prevVz = 1e9; },
    /** A 3D lightbox centred at (x, y, z) three space facing yaw, w × h m; vertical = projecting biển vẫy; seed picks cell. */
    sign(x, y, z, yaw, w, h, vertical, seed) {
      if (n[0] >= cap) return;
      const i = n[0]++, c = seed % (vertical ? V : H);
      if (vertical) {
        rect.setXYZW(i, (c % 16) / 16, 1 - 0.5 - (Math.floor(c / 16) + 1) * 0.25, 1 / 16, 0.25);
        // place mounting bracket once per back-to-back vertical pair (sd = +1 arrives first, local +X points to wall)
        if (Math.hypot(x - prevVx, z - prevVz) > 0.15 && n[1] < cap) place(signBrk, n[1]++, x, y, z, yaw, 1, h, 1);
        prevVx = x; prevVz = z;
      } else {
        rect.setXYZW(i, (c % 4) / 4, 1 - (Math.floor(c / 4) + 1) / 16, 0.25, 1 / 16);
      }
      place(signs, i, x, y, z, yaw, w, h, 1);
    },
    ac(x, y, z, yaw, seed) {
      if (n[2] >= cap) return;
      const i = n[2]++;
      place(ac, i, x, y, z, yaw, 1, 1, 1);
      ac.setColorAt(i, tint.setScalar(0.86 + (seed % 5) * 0.035));
    },
    laundry(x, y, z, yaw, seed) {
      if (n[3] >= cap) return;
      const i = n[3]++;
      place(laundryM, i, x, y, z, yaw + (seed % 2) * Math.PI, 1, 1, 1);
      laundryM.setColorAt(i, tint.setRGB(...cols[seed % cols.length]).lerp(WHITE, 0.5));
    },
    /** Striped shopfront tarp canopy (bạt sọc dứa) extending d metres out from wall at y. */
    tarp(x, y, z, yaw, w, d, seed) {
      if (n[4] >= cap) return;
      const i = n[4]++;
      place(tarpM, i, x, y, z, yaw, w, 1, d);
      tarpM.setColorAt(i, tint.setRGB(...TARP_TINTS[seed % TARP_TINTS.length]));
    },
    /** Wall-climbing bougainvillea vine trellis (giàn hoa giấy leo tường), w × h m. */
    bougainvillea(x, y, z, yaw, w, h, seed) {
      if (n[5] >= cap) return;
      const i = n[5]++;
      place(bougM, i, x, y, z, yaw, w, h, 1);
      bougM.setColorAt(i, tint.setRGB(...BOUG_TINTS[seed % BOUG_TINTS.length]));
    },
    /** Vietnamese folding accordion steel security gate (cửa xếp sắt) framing shop entrance, w × h m. */
    gate(x, y, z, yaw, w, h, seed) {
      if (n[6] >= cap) return;
      const i = n[6]++;
      place(gateM, i, x, y, z, yaw, w, h, 1);
      gateM.setColorAt(i, tint.setRGB(...GATE_TINTS[seed % GATE_TINTS.length]));
    },
    /** Traditional red-gold lacquered floor spirit shrine (bàn thờ ông Địa) at shop threshold. */
    altar(x, y, z, yaw) {
      if (n[7] >= cap || n[8] >= cap) return;
      place(altarM, n[7]++, x, y, z, yaw, 1, 1, 1);
      place(altarGlowM, n[8]++, x, y, z, yaw, 1, 1, 1);
    },
    /** Street vendor parasol (ô dù) standing on sidewalk. */
    umbrella(x, y, z, yaw, seed) {
      if (n[9] >= cap) return;
      const i = n[9]++;
      place(umbM, i, x, y, z, yaw, 1, 1, 1);
      umbM.setColorAt(i, tint.setRGB(...UMB_TINTS[seed % UMB_TINTS.length]));
    },
    flush() {
      meshes.forEach((m, k) => {
        m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        if (n[k]) m.computeBoundingSphere();
      });
      rect.needsUpdate = true;
    },
    /** 0 day … 1 night: shop lightboxes & spirit shrines glow warmly (updates source materials too for WebGPU live()). */
    night(f) {
      signM.emissiveIntensity = signs.material.emissiveIntensity = f * 0.92;
      altarGlowMat.emissiveIntensity = altarGlowM.material.emissiveIntensity = 0.25 + f * 1.45;
    },
    dispose() {
      tex.dispose();
      signM.dispose();
      altarGlowMat.dispose();
      for (const m of meshes) { m.geometry.dispose(); m.material.dispose(); m.dispose(); }
    },
  };
}
