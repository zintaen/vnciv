// Memorials the map knows as a plain house block: OpenStreetMap or the satellite outlines give a "building" where a stele, a statue or an open tower stands. Each takes the block's place: simple true
// forms, with a height where one is written down (`from`), else a plain low stele of our own on a plinth, `inferred`: no figure and no writing is made up for it.
// Halls, temples and prisons that carry a memorial's name stay houses: Mỹ Tho (52, -560), Bà Rịa (756, -634), Buôn Ma Thuột (959, 1049); left for want of knowing: TP.HCM (-239, -421), Điện Biên Phủ's hill D1; Tuyên Quang (-569, -274): a platform of 30 x 60 m in the middle of a lake, most likely an island our shoreline has lost: first the shore.
import { BoxGeometry, CapsuleGeometry, CylinderGeometry, LatheGeometry, Matrix4, SphereGeometry, Vector2 } from "../../../vendor/three/three.core.js";

const LOW = { form: "stele", h: 3, w: 1.6, d: 0.45, plinth: [3.6, 0.6], inferred: "height (3 m), size and form are assumed; only the place is known" };
/** scene → [{x, y: metres from its middle, form, h: m over the ground, turn: rad}] */
export const MEMORIALS = {
  "truong-sa": [{ x: 0, y: 6, form: "stele", h: 5.5, w: 1.3, d: 1.3, turn: Math.PI / 4, from: "OSM: height and outline" }],
  "phan-thiet": [{ x: 238.5, y: 68.2, form: "none", from: "OSM: Tượng đài Chiến Thắng; its figure stands (systems/landmarks.js), the block was its paved ground" }],
  hn: [
    { x: -1359.1, y: 285.5, form: "figure", h: 7.9, plinth: [3, 2.7], turn: -0.75, from: "sggp.org.vn post96993: bronze, 5.2 m, on 2.7 m of granite; it faces Điện Biên Phủ street" },
    { x: -1431.3, y: 766.2, form: "tower", h: 12.6, w: 7, turn: 0.1, from: "OSM: height and outline; daidoanket.vn on its architect: granite, columns and a stylised roof, open, a bronze urn inside" },
  ],
  "dong-hoi": [{ x: -193, y: 361, ...LOW, turn: 0.15 }], "dien-bien-phu": [{ x: -1271, y: -438, ...LOW, turn: -0.15 }],
  "lao-cai": [{ x: -227, y: 664, ...LOW, turn: 0.17 }], "vinh-yen": [{ x: 911, y: -390, ...LOW, turn: 0 }], "kon-tum": [{ x: -441, y: 934, ...LOW, turn: 0 }], "ben-tre": [{ x: -168, y: 679, ...LOW, turn: 0 }],
};

const inside = (r, x, y) => { let c = false; for (let i = 2, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
const half = (m) => (m.plinth ? m.plinth[0] : m.w) / 2;
/** A scene's rows with each memorial's block taken out and its own foot, as solid as a house, put in: {buildings, buildings_ms, memorials, kept}. */
export function withMemorials(C, id) {
  const L = MEMORIALS[id]; if (!L) return {};
  const keep = (rows) => (rows || []).filter((b) => !L.some((m) => inside(b, m.x, m.y))), foot = L.filter((m) => m.form !== "none").map((m) => { const a = half(m), c = Math.cos(m.turn || 0) * a, s = Math.sin(m.turn || 0) * a; return [Math.round(m.h * 10), 1, m.x - c + s, m.y - s - c, m.x + c + s, m.y + s - c, m.x + c - s, m.y + s + c, m.x - c - s, m.y - s + c]; });
  return { buildings: [...keep(C.buildings), ...foot], buildings_ms: keep(C.buildings_ms), memorials: L, ...(C.kept && { kept: { ...C.kept, rings: [...(C.kept.rings || []), ...foot.map((b) => b.slice(2))] } }) }; // (kept: they never break)
}
const FOOT = 4;
/** One memorial's parts, [geometry, colour, place], from the ground up, its front to +z. */
export function memorialParts(m) {
  const R = new Matrix4().makeRotationY(m.turn || 0), at = (y, x = 0, z = 0) => R.clone().multiply(new Matrix4().makeTranslation(x, y, z)), G = "#9a958c", D = "#8d8a84", box = (w, h, d, c, y, x, z) => [new BoxGeometry(w, h, d), c, at(y, x, z)], out = [];
  if (m.form === "none") return out;
  const p = m.plinth, y0 = p ? p[1] : 0, f = 2 * half(m) - 0.04; out.push(box(f, FOOT, f, D, 0.01 - FOOT / 2)); // (its footing, under the ground; some stand in a pond)
  if (p) out.push(box(p[0], p[1] * 0.35, p[0], D, p[1] * 0.175), box(p[0] * 0.72, p[1] * 0.65, p[0] * 0.72, G, p[1] * 0.675));
  if (m.form === "stele") { const h = m.h - y0; out.push(box(m.w, 0.4, Math.max(m.d, 0.7), D, y0 + 0.2), box(m.w * 0.86, h - 0.55, m.d * 0.86, G, y0 + 0.4 + (h - 0.55) / 2), box(m.w, 0.15, m.d, D, m.h - 0.075)); }
  if (m.form === "figure") { // (a standing man in a long coat, a silhouette of our own, no likeness; e: his height)
    const e = m.h - y0, B = "#4f5a44", L = "#5d6950", put = (g, c, y, x = 0, z = 0, lean = 0, flat = 1) => out.push([g, c, at(y0 + y * e, x * e, z * e).multiply(new Matrix4().makeRotationZ(lean)).multiply(new Matrix4().makeScale(1, 1, flat))]);
    const coat = [[0, 0.24], [0.125, 0.24], [0.112, 0.4], [0.098, 0.56], [0.112, 0.7], [0.118, 0.77], [0.1, 0.815], [0.05, 0.845], [0.036, 0.86], [0.034, 0.895], [0, 0.895]].map(([r, y]) => new Vector2(r * e, y * e));
    out.push(box(0.36 * e, 0.02 * e, 0.28 * e, B, y0 + 0.01 * e)); put(new LatheGeometry(coat, 20), B, 0, 0, 0, 0, 0.68);
    for (const s of [1, -1]) { put(new CylinderGeometry(0.05 * e, 0.04 * e, 0.24 * e, 12), B, 0.14, s * 0.056); put(new CapsuleGeometry(0.036 * e, 0.3 * e, 4, 12), B, 0.62, s * 0.128, 0.01, s * 0.1); put(new BoxGeometry(0.07 * e, 0.035 * e, 0.14 * e), B, 0.035, s * 0.058, 0.03); }
    put(new SphereGeometry(0.052 * e, 16, 12), L, 0.948, 0, 0.006); put(new SphereGeometry(0.046 * e, 14, 10), L, 0.915, 0, 0.016);
  }
  if (m.form === "tower") { // (four piers, open between them, a stepped roof; the urn under it)
    const a = m.w / 2, e = 1.5, H = m.h; out.push(box(m.w, 0.5, m.w, D, 0.25)); for (const s of [1, -1]) for (const t of [1, -1]) out.push(box(e, H - 3.1, e, G, 0.5 + (H - 3.1) / 2, s * (a - e / 2), t * (a - e / 2)));
    out.push(box(m.w, 1, m.w, G, H - 2.1), box(m.w * 0.78, 0.8, m.w * 0.78, D, H - 1.2), box(m.w * 0.5, 0.8, m.w * 0.5, G, H - 0.4)); out.push([new CylinderGeometry(0.75, 0.45, 1.1, 14), "#6b5a34", at(1.05)]);
  }
  return out;
}
