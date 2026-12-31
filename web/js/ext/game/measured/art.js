// The measured streets' drawn textures (canvases, drawn here: no photo and no file): the footpath's stone slabs, the
// atlas of what lies on the ground (paint, gratings, covers, patches, stains) and the shop signs.
import { CanvasTexture, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace } from "../../../vendor/three/three.module.js";
import { rng } from "../logic.js";
import { faceOf, noted, paintSign } from "../../../core/signs.js";

const canvas = (w, h = w) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d", { willReadFrequently: true })]; };
const texture = (c, srgb, repeat, aniso) => { const t = new CanvasTexture(c); if (srgb) t.colorSpace = SRGBColorSpace; if (repeat) t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = LinearMipmapLinearFilter; t.anisotropy = aniso; return t; };
const grey = (v, a = 1) => `rgba(${v | 0},${v | 0},${v | 0},${a})`;
/** Fine noise over a box: n specks of up to s px, k strong. */
function specks(x, r, X, Y, W, H, n, s, k) { for (let i = 0; i < n; i++) { const d = 0.5 + r() * s; x.fillStyle = r() < 0.5 ? grey(0, k * r()) : grey(255, k * r()); x.fillRect(X + r() * W, Y + r() * H, d, d); } }
/** A normal map from a height drawing (grey, 128 = level), wrapping round. */
function normalOf(src, k) {
  const N = src.width, H = src.height, d = src.getContext("2d").getImageData(0, 0, N, H).data, [c, x] = canvas(N, H), o = x.createImageData(N, H);
  const at = (i, j) => d[(((j + H) % H) * N + ((i + N) % N)) * 4];
  for (let j = 0; j < H; j++) for (let i = 0; i < N; i++) {
    const nx = (at(i - 1, j) - at(i + 1, j)) * k, ny = (at(i, j + 1) - at(i, j - 1)) * k, L = Math.hypot(nx, ny, 255), p = (j * N + i) * 4;
    o.data[p] = 128 + (127 * nx) / L; o.data[p + 1] = 128 + (127 * ny) / L; o.data[p + 2] = 128 + (127 * 255) / L; o.data[p + 3] = 255;
  }
  x.putImageData(o, 0, 0);
  return c;
}

/** Footpath slabs [l, b] m, laid in line along the street: {map, normal, tile: m a texture covers}; in slices (world.js sliced). */
export function* slabs([l, b], aniso) {
  const nx = Math.max(2, Math.round(4.8 / l)), ny = Math.max(2, Math.round(4.8 / b)), W = 1024, H = 1024, r = rng(41), [c, x] = canvas(W, H), [hc, h] = canvas(W, H);
  h.fillStyle = grey(128); h.fillRect(0, 0, W, H);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const X = (i * W) / nx, Y = (j * H) / ny, w = W / nx, k = H / ny, v = 190 + r() * 34;
    x.fillStyle = `rgb(${v | 0},${(v * 0.99) | 0},${(v * 0.96) | 0})`; x.fillRect(X, Y, w, k);
    h.fillStyle = grey(122 + r() * 12); h.fillRect(X, Y, w, k);
    if (r() < 0.12) { x.fillStyle = grey(60, 0.16); x.fillRect(X, Y, w, k); } // (a darker replacement)
  }
  yield; for (let k = 0; k < 3; k++) { specks(x, r, 0, 0, W, H, 30000, 1.8, 0.24); yield; } specks(h, r, 0, 0, W, H, 40000, 1.7, 0.2); yield;
  for (let i = 0; i < 100; i++) { const X = r() * W, Y = r() * H, R = 1.5 + r() * 3; x.fillStyle = grey(40, 0.35); x.beginPath(); x.arc(X, Y, R, 0, 7); x.fill(); } // (old gum)
  x.strokeStyle = "rgba(58,54,48,0.75)"; h.strokeStyle = grey(84);
  x.lineWidth = 1.6; h.lineWidth = 2.6;
  for (const q of [x, h]) { q.beginPath(); for (let i = 0; i <= nx; i++) { q.moveTo((i * W) / nx, 0); q.lineTo((i * W) / nx, H); } for (let j = 0; j <= ny; j++) { q.moveTo(0, (j * H) / ny); q.lineTo(W, (j * H) / ny); } q.stroke(); }
  return { map: texture(c, true, true, aniso), normal: texture(normalOf(hc, 2.2), false, true, aniso), tile: [nx * l, ny * b] };
}

const N = 1024, CELL = 256, PAD = 10;
export const DECAL = { paint: 0, grate: 1, cover: 2, round: 3, patch: 4, stain: 5, crack: 6, leaves: 7, dirt: 8, bar: 9, worn: 10, drip: 11, damp: 12, tag: 13, seam: 14, stencil: 15 };
/** The uv box [u0, v0, u1, v1] of a decal (v up). */
export const cell = (k) => { const i = DECAL[k] % 4, j = DECAL[k] >> 2; return [(i * CELL + PAD) / N, 1 - ((j + 1) * CELL - PAD) / N, ((i + 1) * CELL - PAD) / N, 1 - (j * CELL + PAD) / N]; };
/** A cast grating, two rows of slots in a frame, into one cell of canvas x. */
function grate(x, r, S = CELL - 2 * PAD) { // (a cast grating: two rows of slots in a frame)
  x.fillStyle = grey(96); x.fillRect(0, 0, CELL, CELL);
  for (let j = 0; j < 2; j++) for (let i = 0; i < 13; i++) { const X = PAD + 9 + (i * (S - 18)) / 13, Y = PAD + 16 + j * (S / 2 - 6); x.fillStyle = grey(12); x.fillRect(X + 2, Y, (S - 18) / 13 - 7, S / 2 - 26); x.fillStyle = grey(140, 0.7); x.fillRect(X, Y, 2, S / 2 - 26); }
  x.strokeStyle = grey(38); x.lineWidth = 3; x.strokeRect(PAD + 2, PAD + 2, S - 4, S - 4); specks(x, r, 0, 0, CELL, CELL, 2500, 2, 0.2);
}
/** A cast-iron cover: round, or square in its concrete collar. */
function cover(x, r, round, S = CELL - 2 * PAD) {
  if (round) x.clearRect(0, 0, CELL, CELL); else { x.fillStyle = grey(150); x.fillRect(PAD, PAD, S, S); specks(x, r, PAD, PAD, S, S, 3000, 2, 0.2); } // (the concrete collar)
  const R = S * (round ? 0.48 : 0.38), m = CELL / 2, shape = (d) => { x.beginPath(); if (round) x.arc(m, m, R - d, 0, 7); else x.rect(m - R + d, m - R + d, 2 * (R - d), 2 * (R - d)); };
  x.fillStyle = grey(48); shape(0); x.fill(); x.fillStyle = grey(104); shape(5); x.fill(); x.save(); shape(8); x.clip();
  for (let j = -9; j <= 9; j++) for (let i = -9; i <= 9; i++) { x.fillStyle = grey((i + j) & 1 ? 74 : 128); x.fillRect(m + i * 12 - 4, m + j * 12 - 4, 8, 8); }
  x.restore(); x.fillStyle = grey(20); for (const s of [-1, 1]) x.fillRect(m + s * R * 0.62 - 5, m - 3, 10, 6);
  specks(x, r, PAD, PAD, S, S, 1800, 2.5, 0.22);
}
/** A concrete slab with two lifting holes, in a steel frame. */
function slab(x, r, S = CELL - 2 * PAD) {
  x.fillStyle = grey(70); x.fillRect(PAD, PAD, S, S); x.fillStyle = grey(142); x.fillRect(PAD + 8, PAD + 8, S - 16, S - 16); x.fillStyle = grey(24);
  for (const q of [0.24, 0.76]) { x.beginPath(); x.ellipse(CELL * q, CELL / 2, 9, 6, 0, 0, 7); x.fill(); }
  specks(x, r, PAD + 8, PAD + 8, S - 16, S - 16, 5000, 2.4, 0.26);
}
/** The same drawings for the ordinary streets (systems/iron.js), a small sheet of their own: {map, uv: {kind: [u0, v0, u1, v1]}}. */
export function ironSheet(aniso) {
  const [c, x] = canvas(2 * CELL), r = rng(97), uv = {};
  [["inlet", () => grate(x, r)], ["cover", () => cover(x, r, false)], ["round", () => cover(x, r, true)], ["slab", () => slab(x, r)]].forEach(([k, f], n) => {
    const i = n & 1, j = n >> 1, C2 = 2 * CELL; x.save(); x.translate(i * CELL, j * CELL); x.beginPath(); x.rect(0, 0, CELL, CELL); x.clip(); f(); x.restore();
    uv[k] = [(i * CELL + PAD) / C2, 1 - ((j + 1) * CELL - PAD) / C2, ((i + 1) * CELL - PAD) / C2, 1 - (j * CELL + PAD) / C2];
  });
  return { map: texture(c, true, false, aniso), uv };
}
/** The atlas of what lies on the ground, with alpha. */
export function decals(aniso) {
  const [c, x] = canvas(N), r = rng(97);
  const box = (k, f) => { const i = DECAL[k] % 4, j = DECAL[k] >> 2; x.save(); x.translate(i * CELL, j * CELL); x.beginPath(); x.rect(0, 0, CELL, CELL); x.clip(); f(); x.restore(); };
  const erase = (n, s, a) => { x.globalCompositeOperation = "destination-out"; for (let i = 0; i < n; i++) { x.fillStyle = `rgba(0,0,0,${a * (0.4 + 0.6 * r())})`; const R = s * (0.3 + r()), X = r() * CELL, Y = r() * CELL; x.beginPath(); x.ellipse(X, Y, R, R * (0.3 + r() * 0.7), r() * 3, 0, 7); x.fill(); } x.globalCompositeOperation = "source-over"; };
  box("paint", () => { x.fillStyle = "rgba(255,255,255,0.93)"; x.fillRect(0, 0, CELL, CELL); specks(x, r, 0, 0, CELL, CELL, 4000, 2, 0.12); erase(1500, 1.7, 0.75); erase(60, 6, 0.3); });
  box("grate", () => grate(x, r)); const S = CELL - 2 * PAD;
  box("cover", () => cover(x, r, false)); box("round", () => cover(x, r, true));
  box("patch", () => { x.fillStyle = "rgba(38,38,40,0.62)"; x.beginPath(); for (let i = 0; i <= 40; i++) { const t = (i / 40) * 4, k = Math.floor(t) % 4, u = t % 1, e = 14 + r() * 5, P = [[e + u * (CELL - 2 * e), e], [CELL - e, e + u * (CELL - 2 * e)], [CELL - e - u * (CELL - 2 * e), CELL - e], [e, CELL - e - u * (CELL - 2 * e)]][k]; if (i) x.lineTo(...P); else x.moveTo(...P); } x.closePath(); x.fill(); x.strokeStyle = "rgba(18,18,20,0.7)"; x.lineWidth = 3; x.stroke(); specks(x, r, 20, 20, CELL - 40, CELL - 40, 5000, 2, 0.16); });
  const blob = (n, col, a, R) => { for (let i = 0; i < n; i++) { const X = CELL * (0.5 + (r() - 0.5) * 0.45), Y = CELL * (0.5 + (r() - 0.5) * 0.45), q = R * (0.35 + r() * 0.65), g = x.createRadialGradient(X, Y, 0, X, Y, q); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.fillRect(0, 0, CELL, CELL); } };
  box("stain", () => blob(9, "14,13,12", 0.3, 62));
  box("dirt", () => { blob(14, "58,46,32", 0.22, 62); specks(x, r, 40, 40, 176, 176, 700, 2.5, 0.3); });
  box("crack", () => { x.strokeStyle = "rgba(20,20,22,0.42)"; for (let k = 0; k < 4; k++) { let X = 20 + r() * 60, Y = 20 + r() * 216, h = (r() - 0.5) * 1.2; x.beginPath(); x.moveTo(X, Y); while (X < 236 && Y > 14 && Y < 242) { h += (r() - 0.5) * 0.9; h *= 0.9; X += 6 * Math.cos(h); Y += 6 * Math.sin(h); x.lineTo(X, Y); } x.lineWidth = 0.6 + r() * 0.9; x.stroke(); } });
  box("leaves", () => { for (let i = 0; i < 150; i++) { x.fillStyle = ["#8a6a34", "#a88a4a", "#6d5a34", "#7c7a3c", "#5a4a30"][(r() * 5) | 0]; const q = r() * r(), a = r() * 7; x.save(); x.translate(CELL / 2 + Math.cos(a) * q * 118, CELL / 2 + Math.sin(a) * q * 118); x.rotate(r() * 7); x.fillRect(-3, -1, 3 + r() * 4, 1.5 + r()); x.restore(); } });
  // a bar of old paint: rubbed off in flakes, most at its edges and where tyres run
  for (const [k, n] of [["bar", 1], ["worn", 2.4]]) box(k, () => { x.fillStyle = "rgba(255,255,255,0.9)"; x.fillRect(PAD - 4, PAD + 5, S + 8, S - 10); erase(2600 * n, 2, 0.7); erase(70 * n, 9, 0.5); x.globalCompositeOperation = "destination-out"; for (let i = 0; i < 260 * n; i++) { const X = r() * CELL, d = r() * r() * 26, w = 4 + r() * 18; x.fillStyle = `rgba(0,0,0,${0.35 + 0.5 * r()})`; x.fillRect(X, r() < 0.5 ? PAD + d - 6 : CELL - PAD - d, w, 2 + r() * 5); } x.globalCompositeOperation = "source-over"; });
  const streak = (X, Y, w, l, col, a) => { const g = x.createLinearGradient(0, Y, 0, Y + l); g.addColorStop(0, `rgba(${col},${a})`); g.addColorStop(0.3, `rgba(${col},${a * 0.6})`); g.addColorStop(1, `rgba(${col},0)`); x.fillStyle = g; x.fillRect(X, Math.min(Y, Y + l), w, Math.abs(l)); };
  box("drip", () => { for (let i = 0; i < 95; i++) { const X = PAD + 4 + r() * (S - 14), e = Math.min(1, Math.min(X - PAD, CELL - PAD - X) / 40); streak(X, 0, 1.5 + r() * r() * 13, 40 + r() * r() * 206, r() < 0.8 ? "44,38,30" : "92,62,38", (0.1 + r() * 0.24) * e); } });
  box("damp", () => { for (let i = 0; i < 150; i++) { const X = r() * CELL; streak(X, CELL, 5 + r() * 26, -(36 + r() * r() * 190), r() < 0.7 ? "38,36,28" : "58,64,38", 0.05 + r() * 0.13); } specks(x, r, 0, 150, CELL, 106, 500, 3, 0.16); });
  box("tag", () => { x.lineCap = x.lineJoin = "round"; for (let k = 0; k < 4; k++) { const q = rng(60 + k * 7), n = 7 + ((q() * 9) | 0), pt = []; let X = 0; const x0 = (k >> 1) * 128 + 14, y0 = (k % 2) * 128 + 64; for (let i = 0; i < n; i++) { X += (q() - 0.2) * 22; pt.push([x0 + Math.min(98, Math.max(2, X)), y0 + (i & 1 ? 1 : -1) * (6 + q() * [44, 18, 30, 38][k])]); } x.strokeStyle = ["rgba(18,20,26,0.8)", "rgba(196,196,190,0.8)", "rgba(120,24,28,0.75)", "rgba(18,20,26,0.8)"][k]; x.lineWidth = 2.5 + q() * 5; x.beginPath(); x.moveTo(...pt[0]); for (let i = 1; i + 1 < n; i++) x.quadraticCurveTo(...pt[i], (pt[i][0] + pt[i + 1][0]) / 2, (pt[i][1] + pt[i + 1][1]) / 2); x.stroke(); } });
  box("stencil", () => { x.textAlign = "center"; [["KHOAN CẮT", "BÊ TÔNG"], ["THÔNG CỐNG", "NGHẸT"], ["SỬA KHÓA", "TẬN NƠI"], ["CHỐNG THẤM", "SƠN NHÀ"]].forEach((T, k) => { x.save(); x.translate((k >> 1) * 128 + 64, (k % 2) * 128 + 64); x.rotate((r() - 0.5) * 0.12); x.fillStyle = ["rgba(28,34,64,0.62)", "rgba(130,28,30,0.6)", "rgba(24,26,28,0.6)", "rgba(28,60,96,0.55)"][k]; [...T, "09xx xxx xxx"].forEach((t, i) => { x.font = `700 ${i > 1 ? 14 : 18}px Tahoma, sans-serif`; x.fillText(t, 0, -18 + i * 22); }); x.restore(); }); erase(500, 1.2, 0.5); }); // (what builders' men spray on blank walls)
  box("seam", () => { x.strokeStyle = "rgba(20,20,22,0.62)"; for (let k = 0; k < 3; k++) { x.lineWidth = 5 - k; x.beginPath(); for (let X = -4; X < CELL + 8; X += 8) x.lineTo(X, 128 + (r() - 0.5) * 10); x.stroke(); } });
  return texture(c, true, false, aniso);
}

/** A board as it is in the street (the file's `art`): shapes in order, x and w in shares of its width, y (from the top), h
 *  and r of its height. {text, x, y: its middle, h: the letters' size, w: at most so wide, col, hand: HAND's index, or
 *  font: "style|family", stroke} | {rect: [x, y, w, h], col} | {disc: [x, y, r], col, line} | {poly: [[x, y], …], col, line} | {path: an SVG path in 0–100 of its box [x, y, w, h], col, line}.
 *  line: only its outline, so thick. Texts stay as written. */
function redrawn(g, art, w, h, raised) {
  for (const q of art) {
    g.fillStyle = g.strokeStyle = q.col || "#ffffff"; g.lineWidth = (q.line || 0) * h; g.beginPath();
    if (q.text) { const s = q.h * (q.rot ? w : h), [style, family] = q.font ? q.font.split("|") : HAND[q.hand ?? 0]; g.font = `${style} ${s}px ${family}, system-ui, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.letterSpacing = "0px"; g.save(); g.translate(q.x * w, q.y * h); if (q.rot) g.rotate((q.rot * Math.PI) / 180); const n = ((q.w || (q.rot ? 0.96 : Math.min(0.96, 1.94 * Math.min(q.x, 1 - q.x)))) * (q.rot ? h : w)) / g.measureText(q.text).width; g.scale(q.w && !q.rot ? Math.max(0.6, Math.min(1.6, n)) : Math.min(1, n), 1); if (raised) { g.fillStyle = "rgba(18,16,14,0.85)"; g.fillText(q.text, s * 0.04, s * 0.05); g.fillStyle = q.col || "#ffffff"; } if (q.stroke) { g.strokeStyle = q.stroke; g.lineWidth = s * 0.09; g.lineJoin = "round"; g.strokeText(q.text, 0, 0); } g.fillText(q.text, 0, 0); g.restore(); continue; }
    if (q.path) { const [x, y, a, b] = q.box || [0, 0, 1, 1], p = new Path2D(); p.addPath(new Path2D(q.path), new DOMMatrix([(a * w) / 100, 0, 0, (b * h) / 100, x * w, y * h])); g.lineJoin = g.lineCap = "round"; q.line ? g.stroke(p) : g.fill(p, "evenodd"); continue; }
    if (q.rect) { const [x, y, a, b] = q.rect; g.rect(x * w, y * h, a * w, b * h); } else if (q.disc) { const [x, y, r] = q.disc; g.arc(x * w, y * h, r * h, 0, 7); } else for (const [x, y] of q.poly || []) g.lineTo(x * w, y * h);
    if (q.poly) g.closePath();
    q.line ? g.stroke() : g.fill();
  }
}
/** Board texts by trade where the file has none: invented names, [name, line under it]. */
const NAMES = {
  bar: [["BAR ÁNH TRĂNG", "cocktail · nhạc sống"], ["ĐÈN KHUYA", "bar & grill"], ["BAR SAO BIỂN", "bia lạnh · bi-a"], ["GÓC TỐI", "cocktail bar"], ["MƯA ĐÊM", "bar · lounge"]],
  pub: [["QUÁN BIA BẾN CŨ", "bia hơi · đồ nhắm"]], cafe: [["CÀ PHÊ HIÊN NHÀ", "cà phê · bánh ngọt"], ["CÀ PHÊ MÂY TRẮNG", "rang xay tại chỗ"]],
  restaurant: [["NHÀ HÀNG LÁ SEN", "món Việt"], ["BẾP QUÊ", "cơm nhà · lẩu"], ["VƯỜN CHANH", "nhà hàng"]], noodle: [["MÌ TRE XANH", "mì · hủ tiếu"], ["TIỆM MÌ HAI TÔ", "mì tươi mỗi ngày"]],
  "banh mi": [["BÁNH MÌ LÒ THAN", "nóng giòn"]], inn: [["NHÀ NGHỈ AN BÌNH", "phòng cho thuê"]], massage: [["THƯ GIÃN SEN HỒNG", "massage chân"]], convenience: [["TIỆM 24 GIỜ", "nước uống · đồ ăn nhanh"]],
  supermarket: [["SIÊU THỊ MÙA VÀNG", "thực phẩm mỗi ngày"]], pharmacy: [["NHÀ THUỐC TÂM AN", "thuốc tây"]], camera: [["MÁY ẢNH PHIM XƯA", "mua bán · sửa chữa"]], tailor: [["MAY ĐO KIM CHỈ", "áo dài · âu phục"]],
  souvenirs: [["QUÀ LƯU NIỆM GỐM NHỎ", "gốm · tranh · lụa"], ["LỤA & SƠN MÀI", "quà lưu niệm"]], gift: [["QUÀ TẶNG LÁ", "thủ công"]], nail: [["TIỆM MÓNG HOA MAI", "nail · gội đầu"]], salon: [["TÓC MÂY", "cắt · gội · uốn"]], handicraft: [["TAY NGHỀ XƯA", "thủ công mỹ nghệ"]], "to let": [["CHO THUÊ NHÀ", "liên hệ trong nhà"]], clothes: [["THỜI TRANG NẮNG", "áo quần nữ"]],
  bank: [["NGÂN HÀNG SÔNG XANH", "phòng giao dịch"]], passage: [["CHUNG CƯ", "lối lên các tầng"]], shop: [["TIỆM TẠP HÓA BÀ BA", ""], ["CỬA HÀNG HƯNG THỊNH", ""], ["TIỆM ĐIỆN MINH", ""], ["GIÀY DÉP PHÚC", ""], ["VĂN PHÒNG PHẨM MỰC TÍM", ""], ["ĐỒNG HỒ THỜI GIAN", "sửa · bán"], ["TRANH THÊU TAY", ""], ["KÍNH MẮT SÁNG", "đo mắt · cắt kính"]],
};
/** When a trade's own names are used up: its word and one of these. */
const WORD = { bar: "BAR", pub: "QUÁN BIA", cafe: "CÀ PHÊ", restaurant: "NHÀ HÀNG", noodle: "TIỆM MÌ", "banh mi": "BÁNH MÌ", inn: "NHÀ NGHỈ", massage: "MASSAGE", convenience: "TIỆM", supermarket: "SIÊU THỊ", pharmacy: "NHÀ THUỐC", camera: "MÁY ẢNH", tailor: "MAY ĐO", souvenirs: "QUÀ", gift: "QUÀ TẶNG", nail: "TIỆM MÓNG", salon: "TÓC", handicraft: "THỦ CÔNG", "to let": "CHO THUÊ", clothes: "THỜI TRANG", bank: "NGÂN HÀNG", passage: "CHUNG CƯ" };
const GIVEN = ["MÂY TÍM", "CÁT VÀNG", "GIÓ LÀNH", "ĐỒI THÔNG", "SAO KHUYA", "LÁ NON", "BẾN MƠ", "TRĂNG NON", "HẠT MƯA", "NẮNG SỚM", "SÓNG BẠC", "HOA CAU", "ĐÁ CUỘI", "CỎ MAY", "THUYỀN GIẤY", "ĐÈN LỒNG", "MÁI NGÓI", "CHIM SẺ", "TÁN BÀNG", "BỜ TRE"];
/** Ways to letter a board: [weight and slant, family, width, spacing (shares of the size), all capitals]. */
const HAND = [["800", '"Be Vietnam Pro"', 1, 0, 1], ["700", '"Be Vietnam Pro"', 0.76, 0, 1], ["500", '"Be Vietnam Pro"', 1, 0.14, 1], ["italic 700", 'Georgia, "Times New Roman"', 1, 0, 0], ["600", 'Georgia, "Times New Roman"', 0.92, 0.05, 1], ["700", "Tahoma, Verdana", 0.9, 0, 0], ["italic 800", '"Be Vietnam Pro"', 0.88, 0, 0]];
const title = (t) => t.toLocaleLowerCase("vi").replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toLocaleUpperCase("vi"));
/** Draw the boards (fronts.js: {w, h: m, trade, text, bg, ink, seed, bare: letters only, id: the same board again} or {picture, seed}) into one atlas and set the uv of
 *  their quads (mesh Mesh3, at its first vertex). → the texture, or null without boards. */
export function signAtlas(list, aniso) {
  if (!list.length) return null;
  const same = new Map(); // (pictures repeat: one drawing for each)
  for (const b of list) { const k = b.picture ? `${b.picture}|${b.picture === "brick" ? "" : b.seed}|${b.bg || ""}|${(b.w / b.h).toFixed(1)}` : b.id || b; (same.get(k) || same.set(k, []).get(k)).push(b); }
  const jobs = [...same.values()].sort((p, q) => q[0].h * (q[0].fine || 1) - p[0].h * (p[0].fine || 1)), SIZE = 4096, TALL = 2048;
  let k = 128, spot = null;
  for (; !spot; k *= 0.92) { // (px per metre: the most that fits)
    let x = 4, y = 4, row = 0; spot = [];
    for (const [b] of jobs) { const q = k * (b.fine || Math.min(3, Math.max(1, 1.2 / Math.min(b.w, b.h)))), w = Math.min(SIZE - 8, Math.ceil(b.w * q)), h = Math.ceil(b.h * q); if (x + w + 4 > SIZE) { x = 4; y += row + 6; row = 0; } spot.push([x, y, w, h]); row = Math.max(row, h); x += w + 6; if (y + h + 4 > TALL) { spot = null; break; } }
  }
  const [c, g] = canvas(SIZE, TALL), used = new Set(); // (a name stands once while its trade has others)
  jobs.forEach((J, i) => {
    const b = J[0], [x, y, w, h] = spot[i], r = rng(300 + (b.seed || 0) * 13);
    const say = !b.art && !b.picture && !b.code && !b.bare && h > w * 1.3 && String(b.text || "").split(/\s+/).filter(Boolean); // (an upright board: its words one under the other)
    if (say?.length > 1) { const n = say.length, z = Math.min(0.86 / n, (0.42 * w) / h); b.art = say.map((q, k) => ({ text: q, x: 0.5, y: 0.5 + (k - (n - 1) / 2) * z * 1.12, h: z * 0.8, w: 0, col: b.ink || "#ffffff" })); b.bg ||= "#7d1f24"; }
    g.save(); g.beginPath(); if (b.round) g.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, 7); else g.rect(x - 2, y - 2, w + 4, h + 4); g.clip(); g.translate(x, y);
    if (b.art) { if (b.arch) { g.fillStyle = b.bg; g.beginPath(); g.moveTo(0, h); g.lineTo(0, h * 0.42); g.lineTo(w * 0.08, h * 0.42); g.quadraticCurveTo(w * 0.22, h * 0.03, w * 0.5, h * 0.03); g.quadraticCurveTo(w * 0.78, h * 0.03, w * 0.92, h * 0.42); g.lineTo(w, h * 0.42); g.lineTo(w, h); g.fill(); g.lineWidth = h * 0.015; g.strokeStyle = "rgba(255,225,190,0.35)"; g.stroke(); } else if (!b.bare) { g.fillStyle = b.bg || "#ffffff"; g.fillRect(-2, -2, w + 4, h + 4); } redrawn(g, b.art, w, h, b.bare && !b.clean); if (b.led) { g.globalCompositeOperation = "source-atop"; g.fillStyle = "rgba(24,6,8,0.62)"; const q = (h / b.h) * 0.04; for (let Y = 0; Y < h; Y += q) g.fillRect(0, Y, w, q * 0.45); g.globalCompositeOperation = "source-over"; } } // (led: drawn in lines of lamps)
    else if (b.picture) picture(g, r, b, w, h);
    else if (b.code) plate(g, b, w, h);
    else {
      const key = Object.keys(NAMES).find((n) => String(b.trade || "").includes(n)) || "shop", free = NAMES[key].filter((n) => !used.has(n[0])), given = GIVEN.map((n) => `${WORD[key] || "TIỆM"} ${n}`).filter((n) => !used.has(n));
      let [name, sub] = b.text ? [b.text, b.sub || ""] : free.length ? free[(r() * free.length) | 0] : [given[(r() * given.length) | 0] || WORD[key] || "TIỆM", ""]; used.add(name);
      const bg = b.bg || ["#7d1f24", "#1f3b57", "#23392e", "#2c2a29", "#c9b48a", "#ddd9cf", "#a8522a", "#3a2a44"][(r() * 8) | 0], v = parseInt(bg.slice(1, 3), 16) * 0.3 + parseInt(bg.slice(3, 5), 16) * 0.59 + parseInt(bg.slice(5, 7), 16) * 0.11, ink = b.ink || (v > 130 ? ["#3a2420", "#8a1f24", "#1f3b57"][(r() * 3) | 0] : ["#f4ead2", "#f2c14e", "#ffffff"][(r() * 3) | 0]);
      const tall = !b.round && h > w * 1.3, W = tall ? h : w, H = tall ? w : h, hand = HAND[b.hand ?? (r() * HAND.length) | 0], mark = !b.bare && W > H * 2.6 && r() < 0.5, low = r() < 0.35, thin = b.bare ? 0.62 : 0.4 + r() * 0.14;
      if (!b.bare) { const l = g.createLinearGradient(0, 0, 0, h); g.fillStyle = bg; g.fillRect(-2, -2, w + 4, h + 4); l.addColorStop(0, "rgba(255,255,255,0.07)"); l.addColorStop(1, "rgba(0,0,0,0.12)"); g.fillStyle = l; g.fillRect(-2, -2, w + 4, h + 4); }
      if (tall) { g.translate(w, 0); g.rotate(Math.PI / 2); } // (read from the top down)
      if (!b.bare && r() < 0.4) { const e = Math.max(2, H * 0.06); g.strokeStyle = ink; g.globalAlpha = 0.7; g.lineWidth = Math.max(1, H * 0.022); g.strokeRect(e, e, W - 2 * e, H - 2 * e); g.globalAlpha = 1; }
      g.textBaseline = "middle"; g.fillStyle = ink; let x0 = W * 0.05, x1 = W * 0.95;
      if (mark) { const R = H * 0.3, X = x0 + R; g.beginPath(); g.arc(X, H / 2, R, 0, 7); g.fill(); g.fillStyle = bg; const n = 3 + ((r() * 5) | 0); g.beginPath(); for (let k = 0; k < 2 * n; k++) { const a = (k * Math.PI) / n - 1.57, d = R * (k & 1 ? 0.34 : 0.76); g.lineTo(X + d * Math.cos(a), H / 2 + d * Math.sin(a)); } g.fill(); g.fillStyle = ink; x0 += 2.4 * R; }
      const write = (t, size, y0, [style, family, wide, gap, caps], c) => { if (!caps) t = title(t); g.letterSpacing = `${size * gap}px`; g.font = `${style} ${size}px ${family}, system-ui, sans-serif`; const n = g.measureText(t).width * wide, q = Math.min(1, (x1 - x0) / n), X = mark ? x0 : (x0 + x1 - n * q) / 2; g.save(); g.translate(X, y0); g.scale(q * wide, Math.sqrt(q)); g.textAlign = "left"; if (b.bare) { g.fillStyle = "rgba(20,18,16,0.9)"; g.fillText(t, size * 0.035, size * 0.045); } g.fillStyle = c; g.fillText(t, 0, 0); g.restore(); };
      if (sub && H > 40 && !b.bare) { write(name, H * thin, H * (low ? 0.6 : 0.42), hand, ink); write(sub, H * 0.17, H * (low ? 0.2 : 0.8), HAND[2], ink); } else write(name, H * (b.bare ? 0.7 : thin + 0.08), H * 0.53, hand, ink);
    }
    g.restore();
    for (const b of J) { const { mesh, at } = b, U = (b.uv = [x / SIZE, 1 - (y + h) / TALL, (x + w) / SIZE, 1 - y / TALL]); [[U[0], U[1]], [U[2], U[1]], [U[2], U[3]], [U[0], U[3]]].forEach(([u, v], n) => { mesh.t[(at + n) * 2] = u; mesh.t[(at + n) * 2 + 1] = v; }); }
  });
  return texture(c, true, false, aniso);
}
/** A traffic sign's or a board's face: {code, text, bg, ink}. */
function plate(g, b, w, h) {
  const arrow = (x0, y0, x1, y1, t) => { const a = Math.atan2(y1 - y0, x1 - x0), c = Math.cos(a), s = Math.sin(a), P = (u, v) => g.lineTo(x1 + u * c - v * s, y1 + u * s + v * c); g.beginPath(); g.moveTo(x0 - (t / 2) * -s, y0 - (t / 2) * c); P(-t * 1.6, -t / 2); P(-t * 1.6, -t * 1.3); P(0, 0); P(-t * 1.6, t * 1.3); P(-t * 1.6, t / 2); g.lineTo(x0 + (t / 2) * -s, y0 + (t / 2) * c); g.fill(); };
  const blue = "#1f5fa8", sign = b.code !== "R.411" && noted(b); // (a sign of QCVN 41: the table's face; the lanes' arrows are this street's own)
  if (sign) { if (faceOf(sign[0])) paintSign(g, sign[0], w, h, { values: sign[1] }); return; }
  const lanes = b.code === "R.411", dark = b.code === "text" || b.code === "I.441" || b.code === "name" || lanes, bg = b.bg || (dark ? blue : "#eceae4"), ink = b.ink || (dark ? "#ffffff" : "#1c1d20"), e = Math.max(1, h * 0.035);
  g.fillStyle = bg; g.fillRect(-2, -2, w + 4, h + 4); g.strokeStyle = g.fillStyle = ink; g.lineWidth = e; g.strokeRect(1.4 * e, 1.4 * e, w - 2.8 * e, h - 2.8 * e);
  if (lanes) { const L = b.text.split("|"); L.forEach((t, i) => { const x = (w * (i + 0.5)) / L.length, k = h * 0.09; if (i) for (let j = 0; j < 4; j++) g.fillRect((w * i) / L.length - 1, h * (0.12 + j * 0.21), 2, h * 0.12); if (/straight/.test(t)) arrow(x, h * 0.86, x, h * 0.14, k); for (const [n, d] of [["left", -1], ["right", 1]]) if (t.includes(n)) arrow(x, h * 0.56, x + d * h * 0.24, h * 0.56, k); }); return; }
  const words = (b.code === "name" ? String(b.text).toLocaleUpperCase("vi") : String(b.text)).split(" "); let lines = [], size = 0; // (as many lines as give the largest letters)
  for (let n = 1; n <= Math.min(words.length, 7); n++) { const L = [""]; const per = Math.ceil(words.join(" ").length / n); for (const v of words) { if (L[L.length - 1] && (L[L.length - 1] + v).length > per && L.length < n) L.push(""); L[L.length - 1] += (L[L.length - 1] ? " " : "") + v; } g.font = "700 20px Tahoma, sans-serif"; const q = Math.min((h * 0.8) / (L.length * 1.15), (20 * w * 0.86) / Math.max(...L.map((l) => g.measureText(l).width))); if (q > size) { size = q; lines = L; } }
  g.font = `700 ${size}px Tahoma, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * size * 1.15));
}
/** The prints of a hoarding: a brick foot, a menu, or a plain picture of river, hills, houses and lotus. */
function picture(g, r, b, w, h) {
  if (!(w > 0 && h > 0)) return; // (a street sent in may hold a counter of 0.2 m, its board without a height: the strokes below go on by a share of it, for ever)
  if (b.picture === "brick") { g.fillStyle = b.bg || "#9c5a44"; g.fillRect(-2, -2, w + 4, h + 4); const k = h / 9; for (let j = 0; j < 9; j++) for (let i = -1; i < w / (k * 3) + 1; i++) { g.fillStyle = `rgba(${r() < 0.5 ? "60,20,12" : "255,210,180"},${0.05 + r() * 0.16})`; g.fillRect((i + (j % 2) / 2) * k * 3, j * k, k * 3 - 1.5, k - 1.5); } return; }
  if (b.picture === "poster") { // a food shop's menu: rows of names and prices, pictures of the dishes, or one dish large (by its seed)
    const P = ["#8f2f24", "#23262a", "#1f4a3a", "#e9e2d0", "#5a3420", "#c79a3a", "#f2efe6", "#1d2f45"], bg = b.bg || P[(r() * 8) | 0], v = [1, 3, 5].reduce((q, i, n) => q + parseInt(bg.slice(i, i + 2), 16) * [0.3, 0.59, 0.11][n], 0), pale = v > 125, ink = pale ? "rgba(40,30,24,0.85)" : "rgba(240,232,214,0.88)", hot = pale ? "#a8321f" : "#e5b94a", F = ["#b5652f", "#7d8f3e", "#c9a35a", "#a83a2a", "#5d3a22", "#d8c7a0"], k = Math.min(w, h);
    const bar = (X, Y, l, t, c = ink) => { g.fillStyle = c; for (let p = X; p < X + l; ) { const q = Math.min(X + l - p, t * (1.2 + r() * 3)); g.fillRect(p, Y, q, t); p += q + t * 0.7; } }, dish = (cx, cy, q) => { g.fillStyle = r() < 0.7 ? "#e8e4da" : "#3a3634"; g.beginPath(); g.arc(cx, cy, q, 0, 7); g.fill(); for (let i = 0; i < 14; i++) { g.fillStyle = F[(r() * 6) | 0]; g.beginPath(); g.arc(cx + (r() - 0.5) * q * 1.1, cy + (r() - 0.5) * q * 1.1, q * (0.12 + r() * 0.24), 0, 7); g.fill(); } };
    g.fillStyle = bg; g.fillRect(-2, -2, w + 4, h + 4); const kind = (r() * 3) | 0, top = h * 0.17; bar(w * (0.12 + r() * 0.2), h * 0.05, w * 0.5, h * 0.05, hot);
    const cols = Math.max(1, Math.round(w / h * 1.6)), cw = w / cols, list = (X, Y0, Y1) => { for (let Y = Y0; Y < Y1; Y += k * 0.055) { if (r() < 0.12) { bar(X, Y, cw * 0.4, k * 0.024, hot); continue; } bar(X, Y, cw * (0.3 + r() * 0.25), k * 0.014); bar(X + cw * 0.72, Y, cw * 0.14, k * 0.014, hot); } };
    if (kind === 0) for (let i = 0; i < cols; i++) list(cw * (i + 0.07), top, h * 0.93);
    else if (kind === 1) { const n = Math.max(2, Math.round(w / k * 2.4)), q = w / n; for (let j = 0; top + (j + 0.9) * q < h; j++) for (let i = 0; i < n; i++) { dish(q * (i + 0.5), top + q * (j + 0.42), q * 0.32); bar(q * (i + 0.2), top + q * (j + 0.8), q * 0.4, k * 0.012); } }
    else { dish(w * (0.35 + r() * 0.3), h * 0.44, k * 0.27); for (let i = 0; i < cols; i++) list(cw * (i + 0.07), h * 0.76, h * 0.94); }
    return; }
  if (b.picture === "ad") { // a film or poster on a pane: its ground, a slope of a second tone, a figure, a headline and small print
    const bg = b.bg || ["#2a4a7a", "#c9d6de", "#b8322c", "#e6e2d8", "#2f6f5a"][(r() * 5) | 0], n = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16)), pale = n[0] * 0.3 + n[1] * 0.59 + n[2] * 0.11 > 125, ink = pale ? "rgba(30,36,48,0.85)" : "rgba(244,244,240,0.9)", s = r() < 0.5 ? 1 : -1, X = w * (0.5 + s * (0.18 + r() * 0.1)), R = Math.min(w, h) * 0.13;
    g.fillStyle = bg; g.fillRect(-2, -2, w + 4, h + 4); g.fillStyle = pale ? "rgba(30,60,110,0.16)" : "rgba(255,255,255,0.14)"; g.beginPath(); g.moveTo(w * r() * 0.6, h); g.lineTo(w * (0.4 + r() * 0.5), 0); g.lineTo(w + 2, 0); g.lineTo(w + 2, h); g.fill();
    if (h > w * 0.45) { g.fillStyle = ["#d8a888", "#c99a7a", "#e2b898"][(r() * 3) | 0]; g.beginPath(); g.arc(X, h * 0.36, R * 0.62, 0, 7); g.fill(); g.fillStyle = "#2a2220"; g.beginPath(); g.arc(X, h * 0.32, R * 0.66, 3.1, 6.35); g.fill(); g.fillStyle = ["#f2f0ea", "#3a5a8a", "#c9553a"][(r() * 3) | 0]; g.beginPath(); g.moveTo(X - R * 1.5, h); g.quadraticCurveTo(X - R * 1.4, h * 0.5, X, h * 0.47); g.quadraticCurveTo(X + R * 1.4, h * 0.5, X + R * 1.5, h); g.fill(); }
    const T = s > 0 ? w * 0.07 : w * 0.5, t = h * 0.06; g.fillStyle = ink; for (let j = 0; j < 2; j++) for (let p = T; p < T + w * (0.4 - j * 0.12); ) { const q = t * (1 + r() * 2.4); g.fillRect(p, h * (0.16 + j * 0.11), Math.min(q, T + w * 0.42 - p), t); p += q + t * 0.6; } for (let j = 0; j < 4; j++) g.fillRect(T, h * (0.48 + j * 0.045), w * (0.24 + r() * 0.12), h * 0.012);
    return; }
  const sky = g.createLinearGradient(0, 0, 0, h), P = [["#bfe0ee", "#f6ead0"], ["#f2c79a", "#f7e8cf"], ["#a9cfe0", "#e4f0e6"]][b.picture % 3]; sky.addColorStop(0, b.bg || P[0]); sky.addColorStop(1, P[1]); g.fillStyle = sky; g.fillRect(-2, -2, w + 4, h + 4);
  for (let l = 0; l < 3; l++) { g.fillStyle = ["#9db9b2", "#6f9a86", "#4d7a5e"][l]; g.beginPath(); g.moveTo(-2, h); let y = h * (0.42 + l * 0.1); for (let x = -2; x <= w + 2; x += w / 14) { y += (r() - 0.5) * h * 0.09; g.lineTo(x, y); } g.lineTo(w + 2, h); g.fill(); }
  g.fillStyle = "#7fb0bd"; g.fillRect(-2, h * 0.76, w + 4, h * 0.3); g.fillStyle = "rgba(255,255,255,0.35)"; for (let i = 0; i < 40; i++) g.fillRect(r() * w, h * (0.77 + r() * 0.22), 8 + r() * 30, 1.2);
  for (let i = 0; i < 7; i++) { const X = r() * w, s = h * (0.07 + r() * 0.07), Y = h * 0.76; g.fillStyle = ["#e9d9b2", "#d9a066", "#efe7d6"][(r() * 3) | 0]; g.fillRect(X, Y - s, s * 1.5, s); g.fillStyle = "#9a4a34"; g.beginPath(); g.moveTo(X - s * 0.2, Y - s); g.lineTo(X + s * 0.75, Y - s * 1.7); g.lineTo(X + s * 1.7, Y - s); g.fill(); }
  for (let i = 0; i < 6; i++) { const X = r() * w, Y = h * (0.86 + r() * 0.1), s = h * 0.035; g.fillStyle = "#e58aa4"; for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(X + k * s * 0.6, Y, s * 0.4, s, k * 0.4, 0, 7); g.fill(); } }
}
