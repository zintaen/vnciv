// The road signs of QCVN 41:2024/BGTVT, defined once (data/signs/qcvn41.json and faces-<group>.json.gz, written by
// tools/signs41/table.py): what each code means, its plate (shape, size by road type) and its face as vector shapes in units
// of 0.01 z. The map, the role-play and the asset manager draw from here; nobody else holds a drawing of a sign.
import { gunzip } from "../app/worldbin.js";

const DIR = "data/signs/", FONT = { gt1: "QCVN41 gt1", gt2: "QCVN41 gt2" };
let env = null, doc = null, now = null;
const faces = new Map(), faceNow = new Map(); // group → promise of {code: face}; code → face, once read
const at = (p) => new URL(p, env?.base || document.baseURI).href, get = (p) => (env?.fetch || fetch)(at(p));
/** {base, fetch}: a page that does not stand at the site's root, or a test. */
export function configure(o) { env = o; doc = now = null; faces.clear(); faceNow.clear(); }

/** The table: {source, groups, who, until, zmm, colours, signs: {code: {g, name, page, shape, w, h, z, fields, colour, rule, note}}}. */
export function loadSigns() {
  return (doc ??= get(`${DIR}qcvn41.json`).then((r) => { if (!r.ok) throw new Error(`qcvn41.json: HTTP ${r.status}`); return r.json(); }).then(async (d) => {
    if (globalThis.FontFace && globalThis.document?.fonts) await Promise.all(Object.entries(FONT).map(([k, name]) => new FontFace(name, `url(${at(`fonts/qcvn41-${k}.woff2`)})`).load().then((f) => document.fonts.add(f))));
    return (now = d);
  }).catch((e) => { doc = null; throw e; }));
}
/** The faces of the groups these codes belong to (once read, faceOf() answers at once). */
export async function loadFaces(codes) {
  const d = await loadSigns();
  await Promise.all([...new Set([...codes].map((c) => signOf(c)?.g).filter((g) => d.faces.includes(g)))].map((g) => {
    if (!faces.has(g)) faces.set(g, get(`${DIR}faces-${g}.json.gz`).then((r) => r.arrayBuffer()).then(gunzip).then((b) => { for (const [c, f] of Object.entries(JSON.parse(new TextDecoder().decode(b)))) faceNow.set(c, f); }).catch((e) => { faces.delete(g); throw e; }));
    return faces.get(g);
  }));
}
export const signDoc = () => now;
/** A sign's row, or null: a code the table does not hold is never drawn as another. A group code (R.415, I.428) gives its first drawing. */
export const signOf = (code) => { const s = now?.signs[code] || null; return s?.of ? now.signs[s.of[0]] || null : s; };
export const faceOf = (code) => faceNow.get(code) || faceNow.get(now?.signs[code]?.of?.[0]) || null;

/** A sign as a survey notes it ({code, text, arrow}) → [the table's code, the words on it], or null: a base code goes to the
 *  drawing its words or its arrow tell; what they do not tell stays unknown. */
export function noted({ code, text = null, arrow = null }) {
  const c = code === "S.508" ? (/[,;|\n]/.test(text || "") ? "S.508b" : "S.508a") : code === "P.106a" && /\d/.test(text || "") ? "P.106b" : code === "R.403" && arrow === "right" ? "R.301b" : code === "R.403" && arrow === "left" ? "R.301c" : code;
  return signOf(c)?.w ? [c, text] : null;
}

/** Road types in the order of the table's zmm: 0 expressway or dual road out of town, 1 ordinary, 2 narrow, 3 street in a town. */
export const ROAD = { fast: 0, open: 1, narrow: 2, town: 3 };
/** The plate in metres: {w, h, z}. */
export function plateOf(code, road = ROAD.town) {
  const s = signOf(code); if (!s?.w) return null;
  const q = now.zmm[s.z], z = (q[road] ?? q[1]) / 1000;
  return { w: s.w * z, h: s.h * z, z };
}

/** The plate's outline, x right and y down, in a box 1 by 1: a closed ring of points, clockwise on the screen. */
export function outline(s, tip = 0) {
  if (s.ring) return s.ring;
  const out = [], arc = (x, y, rx, ry, a0, a1, n) => { for (let i = 0; i <= n; i++) { const a = a0 + ((a1 - a0) * i) / n; out.push([x + rx * Math.cos(a), y + ry * Math.sin(a)]); } }, P = Math.PI;
  if (s.shape === "disc") { arc(0.5, 0.5, 0.5, 0.5, 0, 2 * P, 48); out.pop(); return out; }
  if (s.shape === "tri" || s.shape === "tri2") { // equal sides, corners of radius 0.5 q on sides of 10 q (Article 12)
    const q = s.w / 9.268, r = 0.5 * q, H = 5 * Math.sqrt(3) * q, top = 0.5 * q, k = 1 / (H - top), up = s.shape === "tri";
    for (const [cx, cy, a] of [[s.w / 2, 2 * r, -5 * P / 6], [s.w - r, H - r, -P / 6], [r, H - r, P / 2]]) arc(cx / s.w, (cy - top) * k, r / s.w, r * k, a, a + (2 * P) / 3, 6);
    return up ? out : out.map(([x, y]) => [1 - x, 1 - y]);
  }
  if (s.shape === "oct") { const c = 1 / (2 + Math.SQRT2); return [[c, 0], [1 - c, 0], [1, c], [1, 1 - c], [1 - c, 1], [c, 1], [0, 1 - c], [0, c]]; }
  if (s.shape === "diamond") return [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]];
  const t = tip / (s.w * 100);
  if (s.shape === "left") return [[t, 0], [1, 0], [1, 1], [t, 1], [0, 0.5]];
  if (s.shape === "right") return [[0, 0], [1 - t, 0], [1, 0.5], [1 - t, 1], [0, 1]];
  return [[0, 0], [1, 0], [1, 1], [0, 1]];
}
/** Plates that are not one simple plate (a cross of boards, a triangle over a board): their figure is their outline. */
export const seeThrough = (s) => s.shape === "cross" || s.shape === "free";

const paths = new Map(), path = (d) => { let p = paths.get(d); if (!p) paths.set(d, (p = new Path2D(d))); return p; };
/** One value as a place notes it ("3.2m", "10T", "50") → the sign's own fields, in the sign's own writing: a decimal comma,
 *  the small unit where the standard letters one, the metres' tenths in their smaller letters. */
export function spread(v, T) {
  const [t0, , , , , , , key] = T[0] || [], n = /^\s*(\d+)(?:[.,](\d+))?\s*(t|m|tấn|tons?)?\s*$/i.exec(v);
  if (!n || !key) return { [key]: v };
  const u = / ?[mt]$/.exec(T[1]?.[7] === "dec" ? T[1][0] : t0)?.[0] || "", tail = n[2] ? `,${n[2]}` : "";
  if (T[1]?.[7] === "dec") return { int: n[1] + (n[2] ? "," : ""), dec: (n[2] || "") + u };
  return { [key]: /^\d+$/.test(t0) ? n[1] + tail : u ? n[1] + tail + u : v };
}
/** Draw a face on the canvas context g in the box 0 0 W H. values: the variable parts ({speed: "60"}, or one text for the
 *  first field); cut: true draws the plate's own outline (a picture in a list), false fills the box (a texture on the plate). */
export function paintSign(g, code, W, H, { values = null, cut = true } = {}) {
  const s = signOf(code), f = faceOf(code); if (!s || !f) return false;
  const C = now.colours, w = s.w * 100, h = s.h * 100, free = seeThrough(s);
  if (typeof values === "string" || typeof values === "number") values = spread(String(values), (f.text || []).filter((t) => t[7]));
  g.save(); g.scale(W / w, H / h);
  if (cut && !free) { g.beginPath(); outline(s, f.tip).forEach(([x, y], i) => (i ? g.lineTo(x * w, y * h) : g.moveTo(x * w, y * h))); g.closePath(); g.clip(); }
  const lay = (L) => { for (const [c, d] of L || []) { g.fillStyle = C[c]; if (d !== "*") g.fill(path(d), "evenodd"); else if (!free) g.fillRect(-1, -1, w + 2, h + 2); } };
  if (free) freeGround(g, C, code, w, h);
  lay(f.layers);
  g.textBaseline = "alphabetic"; g.textAlign = "left";
  for (const [t0, font, size, sx, x, y, c, key, rot] of f.text || []) {
    const t = (key ? values?.[key] : null) ?? t0; g.save(); g.fillStyle = C[c]; g.font = `${size}px "${FONT[font]}"`; g.translate(x, y); if (rot) g.rotate((-rot * Math.PI) / 180);
    if (t === t0) { g.scale(sx, 1); g.fillText(t, 0, 0); } else { // other words in the same place: about the same middle, smaller where they are longer
      const a = g.measureText(t0).width * sx, b = g.measureText(t).width * sx, room = s.shape === "disc" ? Math.max(a, 560) : a * 1.12, k = Math.min(1, room / b);
      g.translate(a / 2, -size * 0.5); g.scale(k, k); g.translate(-b / 2, size * 0.5); g.scale(sx, 1); g.fillText(t, 0, 0);
    }
    g.restore();
  }
  lay(f.over); g.restore();
  return true;
}
/** The white of the boards behind a cross of W.242 or behind W.245b's two plates. */
function freeGround(g, C, code, w, h) {
  g.fillStyle = C.white;
  if (code === "W.245b") { g.fillRect(155, 910, 620, 420); g.fillRect(410, 1330, 110, h - 1330); g.fillStyle = C.red; g.beginPath(); outline({ shape: "tri", w: 9.3, h: 8.2 }).forEach(([x, y], i) => (i ? g.lineTo(x * 930, y * 820) : g.moveTo(x * 930, y * 820))); g.fill(); return; }
  const cross = (y0, y1) => { for (const [a, b] of [[y0, y1], [y1, y0]]) { const L = Math.hypot(w, b - a), nx = (-(b - a) / L) * 90, ny = (w / L) * 90; g.beginPath(); g.moveTo(60 + nx, a + ny); g.lineTo(60 - nx, a - ny); g.lineTo(w - 60 - nx, b - ny); g.lineTo(w - 60 + nx, b + ny); g.fill(); } };
  cross(110, 880); if (code === "W.242b") cross(505, 1275);
}

/** A canvas with the face, `px` pixels along its longer side (or null while the faces are not read, or for an unknown code). */
export function signCanvas(code, px = 256, o = {}) {
  const s = signOf(code); if (!s?.w || !faceOf(code)) return null;
  const k = px / Math.max(s.w, s.h), c = Object.assign(document.createElement("canvas"), { width: Math.max(1, Math.round(s.w * k)), height: Math.max(1, Math.round(s.h * k)) });
  paintSign(c.getContext("2d"), code, c.width, c.height, o); return c;
}
/** The two colours of the plate seen from afar: [field, rim]. */
export function farColours(code) {
  const f = faceOf(code), C = now?.colours; if (!f) return null;
  const a = f.layers[0][0], b = f.layers[1]?.[0] || a, ringed = /^(D?P\.|W\.)/.test(code) && code !== "P.102" && !seeThrough(signOf(code));
  return ringed ? [C[b], C[a]] : [C[a], C[a]];
}
