// How far a place is built ("mức độ dựng"): the one table of the five levels and the level at a place, for the asset manager
// (web/dev/assets_streets.js) and the game (ext/game/features/build_level.js). The data: web/data/game/level.json, written
// by `python -m pipeline street level` from what the repository holds; the level's names, colours and patterns stand here alone.
import { lonLatToMap } from "./util.js";
import { lang } from "../i18n.js";

/** pattern: lines (angle in degrees; gap and width in m on the ground or wall), dots, or none: told apart without colour. */
export const LEVELS = Object.freeze(/** @type {any[]} */ ([
  { id: 0, key: "none", vi: "Chưa có dữ liệu nhà", en: "No house data", short_vi: "Chưa có nhà", short_en: "No houses", color: "#8b8f94", pattern: { kind: "none" } },
  { id: 1, key: "blocks", vi: "Nhà khối tạm: đúng vị trí, chiều cao ước tính", en: "Plain blocks: true place, estimated height", short_vi: "Khối tạm", short_en: "Plain blocks", color: "#c9a227", pattern: { kind: "lines", angle: 45, gap_m: 0.25, width_m: 0.1 } },
  { id: 2, key: "work", vi: "Đang đo hoặc đang dựng", en: "Being measured or built", short_vi: "Đang dựng", short_en: "In progress", color: "#ea5b0c", pattern: { kind: "lines", angle: 0, gap_m: 0.25, width_m: 0.1 } },
  { id: 3, key: "built", vi: "Đã dựng, đang kiểm tra lại", en: "Built, still being checked", short_vi: "Đang kiểm tra", short_en: "Being checked", color: "#2b6fd6", pattern: { kind: "dots", gap_m: 0.25, width_m: 0.1 } },
  { id: 4, key: "approved", vi: "Đã dựng và kiểm tra xong", en: "Built and checked", short_vi: "Hoàn thành", short_en: "Finished", color: "#2a9d57", pattern: { kind: "none" } },
].map(Object.freeze)));
/** Level 0 too, for whoever plays: house outlines are at hand, but their square is not in the game yet. Its state is 5. */
export const WAIT = Object.freeze({ id: 0, key: "data", vi: "Đã có dữ liệu nhà, chưa dựng", en: "House data at hand, not built yet", short_vi: "Chưa dựng", short_en: "Not built yet", color: "#dccfa4", pattern: { kind: "none" } });
/** By state (what is shown): the level, or 5 = WAIT. SHOWN: their order in a legend. */
export const STATES = Object.freeze([...LEVELS, WAIT]), SHOWN = Object.freeze([0, 5, 1, 2, 3, 4]);
/** m above the ground: the mark at the foot of the walls (the plain blocks' hatch, and the levels' line over the same place). */
export const FOOT = 0.5;
export const nameOf = (l) => STATES[l][lang];
export const shortOf = (l) => STATES[l][`short_${lang}`];

const M = 200; // m per map unit
let D = null, P = null;
const EMPTY = Object.freeze([]);

async function unpack(b64) {
  const s = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
/** level.json's content → what levelAt reads. */
export async function setLevels(doc) {
  const [z, w, h] = doc.grid, bits = await unpack(doc.cells), data = await unpack(doc.data);
  if (bits.length !== (w * h) / 8 || data.length !== bits.length) throw new Error("level.json: the squares do not fit their grid");
  const S = doc.streets.map((s) => {
    const q = s.line.map(([lon, lat]) => lonLatToMap(lon, lat)), r = Math.max(...s.r) / M, X = q.map((p) => p[0]), Y = q.map((p) => p[1]);
    return { s, q, box: [Math.min(...X) - r, Math.min(...Y) - r, Math.max(...X) + r, Math.max(...Y) + r] };
  });
  return (D = { doc, side: 16384 / 2 ** z, w, h, bits, data, S });
}
/** Reads the file once; from a page that is not beside data/, give its address. */
export const loadLevels = (url = "data/game/level.json") => (P ??= fetch(new URL(url, globalThis.document?.baseURI)).then((r) => {
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
}).then(setLevels).catch((e) => { P = null; throw e; }));
export const levels = () => D;

/** m from map place (x, y) to the axis, and on which side, where it lies beside the street between its two ends; else null. */
export function beside({ s, q }, x, y) {
  let best = Infinity, left = true;
  for (let i = 0; i + 1 < q.length; i++) {
    const [ax, ay] = q[i], dx = q[i + 1][0] - ax, dy = q[i + 1][1] - ay, t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1);
    if ((t < 0 && !i) || (t > 1 && i === q.length - 2)) continue;
    const k = Math.max(0, Math.min(1, t)), d = Math.hypot(x - ax - dx * k, y - ay - dy * k) * M;
    if (d < best) { best = d; left = dx * (y - ay) - dy * (x - ax) < 0; } // (map y runs south)
  }
  return best <= s.r[left ? 0 : 1] ? best : null;
}
/** The level at a place in map units → {level, state (STATES), street (its row of level.json) or null, date, missing}; null before loadLevels.
 *  A street counts for the houses beside it, to its own reach; where two meet, the one that is further. */
export function levelAtMap(x, y) {
  if (!D) return null;
  let hit = null;
  // ponytail: a plain scan with boxes; squares of streets once there are thousands of them
  for (const o of D.S) if (x >= o.box[0] && y >= o.box[1] && x <= o.box[2] && y <= o.box[3] && (!hit || o.s.l > hit.l) && beside(o, x, y) != null) hit = o.s;
  if (hit) return { level: hit.l, state: hit.l, street: hit, date: hit.day || hit.seen || null, missing: hit.miss };
  const state = squareState(Math.floor(x / D.side), Math.floor(y / D.side));
  return { level: +(state === 1), state, street: null, date: null, missing: EMPTY };
}
export const levelAt = (lon, lat) => levelAtMap(...lonLatToMap(lon, lat));
/** A square's state: 1 its houses are in the game, 5 there are outlines only, 0 neither. */
export const squareState = (cx, cy) => (houses(cx, cy) ? 1 : cx >= 0 && cy >= 0 && cx < D.w && cy < D.h && D.data[(cy * D.w + cx) >> 3] & (128 >> (cx & 7)) ? 5 : 0);
/** Does the square (cx, cy) of 800 m stand in the game with houses? */
export const houses = (cx, cy) => cx >= 0 && cy >= 0 && cx < D.w && cy < D.h && !!(D.bits[(cy * D.w + cx) >> 3] & (128 >> (cx & 7)));

/** Would the way down to (x, y) end among houses that are not in the game yet: in such a square, or in one with none beside it? (false before loadLevels) */
export function unbuilt(x, y) {
  if (!D) return false;
  const cx = Math.floor(x / D.side), cy = Math.floor(y / D.side), s = squareState(cx, cy);
  return s !== 1 && [-1, 0, 1].some((j) => [-1, 0, 1].some((i) => squareState(cx + i, cy + j) === 5));
}
/** The middle of the nearest square that stands in the game (map units), or null within `far` squares. */
export function nearestBuilt(x, y, far = 400) {
  const cx = Math.floor(x / D.side), cy = Math.floor(y / D.side); let best = null, min = Infinity;
  for (let r = 0; r <= far && r - 1 < min; r++) for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i += Math.abs(j) === r ? 1 : 2 * r || 1) {
    const d = Math.hypot(i, j); if (d < min && houses(cx + i, cy + j)) { min = d; best = [(cx + i + 0.5) * D.side, (cy + j + 0.5) * D.side]; }
  }
  return best;
}

const tiles = new Map();
/** A level's colour with its pattern, a tile of n px for CanvasRenderingContext2D.createPattern. */
export function swatch(l, n = 12) {
  const k = `${l}/${n}`; if (tiles.has(k)) return tiles.get(k);
  const c = Object.assign(document.createElement("canvas"), { width: n, height: n }), g = c.getContext("2d"), { color, pattern } = STATES[l];
  g.fillStyle = color; g.fillRect(0, 0, n, n);
  g.fillStyle = g.strokeStyle = "rgba(255,255,255,.55)"; g.lineWidth = n * 0.22;
  if (pattern.kind === "dots") { g.beginPath(); g.arc(n / 2, n / 2, n * 0.24, 0, 7); g.fill(); }
  else if (pattern.kind === "lines") {
    g.beginPath();
    if (pattern.angle) for (const d of [-n, 0, n]) { g.moveTo(d - 1, n + 1); g.lineTo(d + n + 1, -1); } else { g.moveTo(0, n / 2); g.lineTo(n, n / 2); }
    g.stroke();
  }
  tiles.set(k, c);
  return c;
}
/** Paints the levels into g, whose transform maps map units to px (k px a unit) over the box [x0, y0, x1, y1]: the squares,
 *  then the streets with their reach, the further built over the others. show(l): which levels; n: px of a pattern's tile;
 *  flat(l): a plain fill in its place. */
export function paintLevels(g, box, k, { show = /** @type {Function} */ (() => true), squares = true, thin = 0, n = 12, flat = null } = {}) {
  const T = g.getTransform(), fill = (l) => { if (flat) return flat(l); const p = g.createPattern(swatch(l, n), "repeat"); p.setTransform(new DOMMatrix().scaleSelf(1 / k)); return p; }, s = D.side;
  if (squares) for (const l of [0, 5, 1]) if (show(l)) {
    g.fillStyle = fill(l); g.beginPath();
    for (let cy = Math.max(0, Math.floor(box[1] / s)); cy * s < Math.min(box[3], D.h * s); cy++) for (let cx = Math.max(0, Math.floor(box[0] / s)), from = -1; ; cx++) {
      const on = cx < D.w && cx * s < box[2] && squareState(cx, cy) === l;
      if (on && from < 0) from = cx;
      if (!on && from >= 0) { g.rect(from * s, cy * s, (cx - from) * s, s); from = -1; }
      if (cx >= D.w || cx * s >= box[2]) break;
    }
    g.fill();
  }
  for (const o of [...D.S].sort((a, b) => a.s.l - b.s.l)) {
    if (!show(o.s.l) || o.box[0] > box[2] || o.box[1] > box[3] || o.box[2] < box[0] || o.box[3] < box[1]) continue;
    if (thin) { g.strokeStyle = LEVELS[o.s.l].color; g.lineWidth = thin / k; g.lineCap = "round"; g.beginPath(); o.q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); continue; }
    g.fillStyle = fill(o.s.l);
    const [L, R] = o.s.r.map((v) => v / M);
    for (let i = 0; i + 1 < o.q.length; i++) {
      const [ax, ay] = o.q[i], [bx, by] = o.q[i + 1], d = Math.hypot(bx - ax, by - ay) || 1, nx = (by - ay) / d, ny = -(bx - ax) / d;
      g.beginPath(); g.moveTo(ax + nx * L, ay + ny * L); g.lineTo(bx + nx * L, by + ny * L); g.lineTo(bx - nx * R, by - ny * R); g.lineTo(ax - nx * R, ay - ny * R); g.closePath(); g.fill();
      if (i) { g.beginPath(); g.arc(ax, ay, Math.min(L, R), 0, 7); g.fill(); } // (the wedge outside a bend)
    }
  }
  g.setTransform(T);
}
