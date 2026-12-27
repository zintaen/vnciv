// The road markings of QCVN 41:2024/BGTVT appendix G (data/signs/markings.json: colours, widths, dashes, sizes, meaning) and
// the one painter that turns a code into paint. Paint is flat shapes in metres: x to the right across the road, y along the
// travel. A canvas takes them with drawMark(), a road's surface with marks() + along().
let env = null, doc = null, now = null;
export function configure(o) { env = o; doc = now = null; }
/** The table: {source, colours, groups, overtake_sight_m, marks: {code: row}}. */
export function loadMarks() {
  return (doc ??= (env?.fetch || fetch)(new URL("data/signs/markings.json", env?.base || document.baseURI).href).then((r) => { if (!r.ok) throw new Error(`markings.json: HTTP ${r.status}`); return r.json(); }).then((d) => (now = d)).catch((e) => { doc = null; throw e; }));
}
export const useMarks = (d) => { now = d; doc = Promise.resolve(d); };
export const markDoc = () => now;

const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
/** Between the short dash (slow roads, sharp bends) and the long one: 0 up to 40 km/h, 1 from 80 km/h. */
const quick = (v) => Math.max(0, Math.min(1, ((v || 40) - 40) / 40));
const mix = ([a, b], v) => { const k = quick(v), f = (p, q) => Math.round((p + (q - p) * k) / 10) * 10; return [f(a[0], b[0]), f(a[1], b[1])]; };
/** One size class of the arrows, words and stop lines by speed: slow (to 50 km/h), high (to 90), fast (expressways, from 100). */
export const speedClass = (v = 40) => (v >= 100 ? "fast" : v > 50 ? "high" : "slow");
/** The strip of slope 1 between lines c and c + t, inside the box: a polygon. (dir 1 rises to the right, −1 to the left) */
function slant(x0, y0, x1, y1, c, t, dir = 1) {
  const f = (p) => (dir > 0 ? p[1] - p[0] : p[1] + p[0]);
  let P = box(x0, y0, x1, y1);
  for (const [lim, s] of [[c, 1], [c + t, -1]]) { const Q = []; P.forEach((a, i) => { const b = P[(i + 1) % P.length], u = s * (f(a) - lim), v = s * (f(b) - lim); if (u >= 0) Q.push(a); if (u * v < 0) { const k = u / (u - v); Q.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); } }); P = Q; }
  return P.length > 2 ? P : null;
}
const frame = (x0, y0, x1, y1, b) => [box(x0, y0, x1, y0 + b), box(x0, y1 - b, x1, y1), box(x0, y0 + b, x0 + b, y1 - b), box(x1 - b, y0 + b, x1, y1 - b)];
const arc = (x, y, r, a0, a1, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + ((a1 - a0) * i) / n; return [x + r * Math.cos(a), y + r * Math.sin(a)]; });

/** Figure G.73 (3.0 and 3.2 m), in cm, the shaft's left side at x = 0. Figure G.74 is the same twice or three times as large, with shorter shafts. */
const ARROW = {
  straight: [[0, 0], [15, 0], [15, 180], [30, 180], [7.5, 300], [-15, 180], [0, 180]],
  left: [[0, 0], [15, 0], [15, 195], [-40, 250], [-40, 300], [-60, 220], [-40, 150], [-40, 190], [0, 150]],
  straight_left: [[0, 0], [15, 0], [15, 200], [30, 200], [7.5, 320], [-15, 200], [0, 200], [0, 100], [-40, 140], [-40, 190], [-60, 110], [-40, 40], [-40, 80], [0, 40]],
  left_right: [[0, 0], [15, 0], [15, 170], [55, 210], [55, 170], [75, 240], [55, 320], [55, 270], [7.5, 222.5], [-40, 270], [-40, 320], [-60, 240], [-40, 170], [-40, 210], [0, 170]],
  uturn: [[70, 0], [90, 0], ...arc(45, 255, 45, 0, Math.PI), [0, 200], [-20, 200], [10, 80], [40, 200], [20, 200], ...arc(45, 230, 25, Math.PI, 0)],
};
/** An arrow of 9.3 in cm: kind, by the road's speed class. */
export function arrow(kind, size = "slow") {
  const flip = /right$/.test(kind) && kind !== "left_right", P = ARROW[flip ? kind.replace("right", "left") : kind], k = { slow: 1, high: 2, fast: 3 }[size], cut = k > 1 && /_/.test(kind) ? 20 * k : 0;
  return P.map(([x, y]) => [(flip ? 15 - x : x) * k - 7.5 * k, y ? y * k - cut : 0]);
}

/** Lines with their dashes over `len` cm. */
function lines(m, o, len) {
  const out = [], C = o.colour || m.colour, fast = speedClass(o.speed) === "fast";
  for (const l of m.lines) {
    const w = (fast && l.wfast) || l.w, [on, off] = l.dash ? mix(l.dash, o.speed) : [len, 0], x = Math.sign(l.x) * ((o.gap ?? m.gap?.[0] ?? 0) + w) / 2;
    for (let y = -(o.phase || 0) % (on + off || 1); y < len; y += on + off) { const a = Math.max(0, y), b = Math.min(len, y + on); if (b > a) out.push([C, box(x - w / 2, a, x + w / 2, b)]); if (!off) break; }
  }
  return out;
}
export const markColour = (name) => now.colours[name];
/** A line marking for geometry, in metres: [{x (to the right), w, on, off (0: solid), colour}]. */
export function lineSpec(code, v = 40) {
  const m = now.marks[code], fast = speedClass(v) === "fast";
  return m.lines.map((l) => { const w = (fast && l.wfast) || l.w, [on, off] = l.dash ? mix(l.dash, v) : [0, 0]; return { x: (Math.sign(l.x) * ((m.gap?.[0] ?? 0) + w)) / 200, w: w / 100, on: on / 100, off: off / 100, colour: now.colours[m.colour] }; });
}
const DRAW = {
  hatch(m, o, W, L) { const c = o.opposite ? m.opposite : m.colour, b = m.border, out = frame(-W / 2, 0, W / 2, L, b).map((p) => [c, p]), t = m.stripe * Math.SQRT2, s = (m.stripe + m.gap) * Math.SQRT2; for (let k = -W / 2; k < L + W; k += s) { const p = slant(b - W / 2, b, W / 2 - b, L - b, k, t, -1); if (p) out.push([c, p]); } return out; },
  chevron(m, o, W, L) { const c = m.colour, b = m.border, out = frame(-W / 2, 0, W / 2, L, b).map((p) => [c, p]), t = m.stripe * Math.SQRT2, s = (m.stripe + m.gap) * Math.SQRT2; for (let k = -W; k < L + W; k += s) for (const [x0, x1, d] of [[b - W / 2, 0, 1], [0, W / 2 - b, -1]]) { const p = slant(x0, b, x1, L - b, k, t, d); if (p) out.push([c, p]); } return out; },
  ring(m, o, W) { // model 1: a circle with slanting bars (Figure G.36)
    const R = W / 2, b = m.border[1], c = m.colour, n = 36, out = [], q = R - b, s = m.stripe[1] + m.gap[0];
    for (let i = 0; i < n; i++) { const a = (i / n) * 2 * Math.PI, e = ((i + 1) / n) * 2 * Math.PI, P = (r, t) => [r * Math.cos(t), R + r * Math.sin(t)]; out.push([c, [P(R, a), P(R, e), P(q, e), P(q, a)]]); }
    for (let k = -q; k < q; k += s) { const u = Math.min(k + m.stripe[1], q), a = Math.sqrt(q * q - k * k), d = Math.sqrt(q * q - u * u), T = (x, y) => [(x - y) * Math.SQRT1_2, R + (x + y) * Math.SQRT1_2]; out.push([c, [T(k, -a), T(u, -d), T(u, d), T(k, a)]]); }
    return out;
  },
  box(m, o, W, L) { const c = m.colour, b = m.border, out = frame(-W / 2, 0, W / 2, L, b).map((p) => [c, p]), t = m.stripe * Math.SQRT2, s = (o.gap || 150) * Math.SQRT2; for (let k = -W; k < L + W; k += s) for (const d of [1, -1]) { const p = slant(b - W / 2, b, W / 2 - b, L - b, k, t, d); if (p) out.push([c, p]); } return out; },
  waiting(m, o, W, L) { const [on, off] = mix(m.dash, o.speed), out = []; for (const x of [-W / 2, W / 2 - m.w]) for (let y = 0; y < L - 40; y += on + off) out.push([m.colour, box(x, y, x + m.w, Math.min(L - 40, y + on))]); out.push([m.colour, box(-W / 2, L - 30, W / 2, L)]); return out; },
  stop: (m, o, W) => [[m.colour, box(-W / 2, 0, W / 2, m.w[{ slow: 0, high: 1, fast: 2 }[speedClass(o.speed)]])]],
  yield(m, o, W) {
    const out = [], [w, h, top, side] = m.triangle, y = 80 + 150 + h, k = h / Math.hypot(h, w / 2), dy = side / (w / 2 / Math.hypot(h, w / 2)), at = (Y) => ((Y - (y - h)) / h) * (w / 2), low = y - h + dy, T = y - top;
    for (const Y of [230 + h, 230 + h + m.w + m.gap]) for (let x = -W / 2; x < W / 2 - 1; x += m.dash[0] + m.dash[1]) out.push([m.colour, box(x, Y + 100, Math.min(x + m.dash[0], W / 2), Y + 100 + m.w)]);
    const i = at(T) - side / k; out.push([m.colour, [[-w / 2, y], [-at(T), T], [at(T), T], [w / 2, y]]], [m.colour, [[-at(T), T], [0, y - h], [0, low], [-i, T]]], [m.colour, [[at(T), T], [i, T], [0, low], [0, y - h]]]);
    return out.map(([c, p]) => [c, p.map(([a, b]) => [a, b - (y - h)])]);
  },
  teeth(m, o, W) { const out = [], n = Math.floor((W + m.gap) / (m.base + m.gap)), x0 = -(n * (m.base + m.gap) - m.gap) / 2; for (let i = 0; i < n; i++) { const x = x0 + i * (m.base + m.gap); out.push([m.colour, [[x, m.height], [x + m.base / 2, 0], [x + m.base, m.height]]]); } return out; },
  zebra(m, o, W, L) { const s = m.stripe[speedClass(o.speed) === "slow" ? 0 : 1], n = Math.floor((W + m.gap) / (s + m.gap)), x0 = -(n * (s + m.gap) - m.gap) / 2, D = Math.max(m.min_width, L), out = [], sk = o.skew || 0; for (let i = 0; i < n; i++) { const x = x0 + i * (s + m.gap); out.push([m.colour, [[x, 0], [x + s, 0], [x + s + sk, D], [x + sk, D]]]); } return out; },
  ladder: (m, o, W, L) => { const D = Math.max(m.min_width, L); return [[m.colour, box(-W / 2, 0, W / 2, m.w)], [m.colour, box(-W / 2, D + m.w, W / 2, D + 2 * m.w)]]; },
  bikes(m, o, W) { const out = [], q = m.square; for (const y of [0, m.outer - q]) for (let x = -W / 2; x + q <= W / 2; x += q + m.gap) out.push([m.colour, box(x, y, x + q, y + q)]); return out; },
  diamond(m, o) { const [w, h] = m.size, k = 1 - (2 * m.w * Math.hypot(w, h)) / (w * h), out = [], P = (r, i) => [[0, -h / 2], [w / 2, 0], [0, h / 2], [-w / 2, 0]].map(([x, y]) => [x * r, y * r + h / 2])[i % 4]; for (const y of o.pair ? [0, h + m.between_m[0] * 100] : [0]) for (let i = 0; i < 4; i++) out.push([m.colour, [P(1, i), P(1, i + 1), P(k, i + 1), P(k, i)].map(([a, b]) => [a, b + y])]); return out; },
  rail(m, o, W) {
    const c = m.colour, L = m.length, d = (m.w / 2) * (Math.hypot(W, L) / L), y0 = m.off + m.line, out = [];
    for (const s of [1, -1]) out.push([c, [[s * (-W / 2), y0], [s * (-W / 2) + s * 2 * d, y0], [s * (W / 2), y0 + L], [s * (W / 2) - s * 2 * d, y0 + L]]]);
    for (const y of [0, y0 + L + m.off]) for (let x = -W / 2 + 10; x < W / 2 - 20; x += m.dash[0] + m.dash[1]) out.push([c, box(x, y, Math.min(x + m.dash[0], W / 2), y + m.line)]);
    for (const s of [-1, 1]) out.push([c, { word: "R", x: s * W * 0.36, y: y0 + (L - m.letter) / 2, h: m.letter, stroke: 18 }]);
    return out;
  },
  distance(m, o) { const out = [], h = (m.width / 2) / Math.tan((m.angle / 2) * (Math.PI / 180)), t = m.w / Math.sin((m.angle / 2) * (Math.PI / 180)); for (let i = 0; i < (o.count || 1); i++) for (const y of [0, m.pair]) for (const s of [-1, 1]) out.push([m.colour, [[0, h], [s * m.width / 2, 0], [s * (m.width / 2), -t], [0, h - t]].map(([a, b]) => [a, b + y + i * m.every + t])]); return out; },
  humps(m, o, W) { const out = []; for (let i = 0; i < m.count; i++) out.push([m.colour, box(-W / 2, i * (m.w + m.gap), W / 2, i * (m.w + m.gap) + m.w)]); return out; },
  post(m, o, W, L) { const [a, b] = o.town ? m.town : m.colour, s = L >= 200 ? m.a[2] : W > 30 ? m.a[1] : m.a[0], t = s * Math.SQRT2, out = [[a, box(-W / 2, 0, W / 2, L)]]; for (let k = -W; k < L + W; k += 2 * t) { const p = slant(-W / 2, 0, W / 2, L, k, t, 1); if (p) out.push([b, p]); } return out; },
  bars(m, o, W, L) { const out = [[m.colour[0], box(-W / 2, 0, W / 2, L)]]; for (let x = -W / 2; x < W / 2; x += 2 * m.a) out.push([m.colour[1], box(x, 0, x + m.a, L)]); return out; },
  bands(m, o, W, L) { const a = W > 30 ? 15 : m.a, out = [[m.colour[0], box(-W / 2, 0, W / 2, L)]]; for (let y = 0; y < L; y += 2 * a) out.push([m.colour[1], box(-W / 2, y, W / 2, Math.min(L, y + a))]); return out; },
  sash(m, o, W, L) { const k = Math.tan((m.angle * Math.PI) / 180), t = m.a / Math.cos((m.angle * Math.PI) / 180), y = L - m.top, x = W / 2; return [[m.colour[0], box(-x, 0, x, L)], [m.colour[1], [[-x, y - k * x - t], [x, y + k * x - t], [x, y + k * x], [-x, y - k * x]]]]; },
  barrier(m, o, W, L) { const out = [[m.colour[0], box(-W / 2, 0, W / 2, L)]]; for (let x = -W / 2; x < W / 2; x += m.on + m.off) out.push([m.colour[1], box(x, 0, Math.min(x + m.on, W / 2), L)]); return out; },
  rail_line: (m, o, W, L) => [[m.colour[0], box(-W / 2, 0, W / 2, L)], [m.colour[1], box(-W / 2, (L - m.a) / 2, W / 2, (L + m.a) / 2)]],
  kerb(m, o, W, L) { const [on, off] = o.tight ? [m.tight[1], m.tight[1]] : mix(m.dash, o.speed), out = [[m.colour[0], box(-W / 2, 0, W / 2, L)]]; for (let x = -W / 2; x < W / 2; x += on + off) out.push([m.colour[1], box(x, 0, Math.min(x + on, W / 2), L)]); return out; },
  no_uturn(m) { // Figure G.71: the cross 5 m long, 1 m on, the arrow back 5 m long
    const c = m.colour, X = (s) => [c, [[-40 * s - 10, 0], [-40 * s + 10, 0], [40 * s + 10, 500], [40 * s - 10, 500]]], y = 600;
    return [X(1), X(-1), [c, [[-10, 0], [10, 0], ...arc(-40, 450, 50, 0, Math.PI), [-90, 200], [-110, 200], [-80, 0], [-50, 200], [-70, 200], ...arc(-40, 450, 30, Math.PI, 0)].map(([a, b]) => [a + 40, b + y])]];
  },
  zigzag(m, o, W, L) { const out = [], w = m.w, h = m.height, dx = m.slant, n = Math.max(1, Math.round((L - w) / (2 * dx))), t = w * Math.hypot(dx, h) / dx; out.push([m.colour, box(-h / 2, 0, h / 2, w)], [m.colour, box(-h / 2, w + 2 * n * dx, h / 2, 2 * w + 2 * n * dx)]); for (let i = 0; i < 2 * n; i++) { const y = w + i * dx, [a, b] = i % 2 ? [h / 2, -h / 2] : [-h / 2, h / 2]; out.push([m.colour, [[a, y - t / 2], [a, y + t / 2], [b, y + dx + t / 2], [b, y + dx - t / 2]].map(([x, v]) => [x, Math.max(w / 2, Math.min(1.5 * w + 2 * n * dx, v))])]); } return out; },
  arrow: (m, o) => [[m.colour, arrow(o.kind || "straight", o.size || speedClass(o.speed))]],
  merge(m, o) { // Figure G.76: a shaft bending to the side, its head turned 25 degrees
    const k = m.scale[{ slow: 0, high: 1, fast: 2 }[o.size || speedClass(o.speed)]], s = o.kind === "left" ? 1 : -1, a = (25 * Math.PI) / 180, c = Math.cos(a), n = Math.sin(a), tip = [150, 600], B = (u, v) => [tip[0] - 233 * n + u * c + v * n, tip[1] - 233 * c - u * n + v * c];
    const P = [[0, 0], [30, 0], [30, 200], [33, 260], [42, 325], B(15, 0), B(45, 0), tip, B(-45, 0), B(-15, 0), [12, 330], [3, 265], [0, 200]];
    return [[m.colour, P.map(([x, y]) => [(x - 75) * -s * k, y * k])]];
  },
  word: (m, o) => { const h = m.height[o.size || speedClass(o.speed)]; return [[m.colour, { word: m.word, x: 0, y: 0, h, stroke: 15, max: o.width ? o.width * 100 - 40 : 300 }]]; },
  bike: (m, o) => { const [w, h] = m.size[{ slow: 0, high: 1, fast: 2 }[o.size || speedClass(o.speed)]]; return [[m.colour, { path: m.path, x: -w / 2, y: 0, w, h, box: m.box }]]; },
};
const SIZE = { hatch: [250, 900], chevron: [300, 900], ring: [400, 400], box: [800, 800], waiting: [300, 1200], stop: [350, 40], yield: [350, 0], teeth: [500, 70], zebra: [700, 400], ladder: [700, 400], bikes: [700, 180], rail: [350, 0], humps: [350, 0], zigzag: [200, 2400] };

/** The paint of a marking: [[colour name, ring of points in metres | {word | path …, in cm}], …]. o: {length, width (m), speed (km/h), kind, size, colour, phase}. */
export function marks(code, o = {}) {
  const m = now?.marks[code]; if (!m) return [];
  const W = o.width ? o.width * 100 : m.size?.length === 2 && !Array.isArray(m.size[0]) ? m.size[0] : SIZE[m.draw]?.[0] || 0, L = o.length ? o.length * 100 : m.size?.length === 2 && !Array.isArray(m.size[0]) ? m.size[1] : SIZE[m.draw]?.[1] || 1200;
  return (m.lines ? lines(m, o, L) : DRAW[m.draw](m, o, W, L)).map(([c, p]) => [c, Array.isArray(p) ? p.map(([x, y]) => [x / 100, y / 100]) : p]);
}
/** The box [x0, y0, x1, y1] in metres round some paint. */
export function bounds(P) {
  const b = [Infinity, Infinity, -Infinity, -Infinity], add = (x, y) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); };
  for (const [, p] of P) if (Array.isArray(p)) p.forEach((q) => add(...q)); else if (p.path) { add(p.x / 100, p.y / 100); add((p.x + p.w) / 100, (p.y + p.h) / 100); }
    else { const w = Math.min(p.max || Infinity, p.word.length * p.h * 0.3) / 2; add((p.x - w) / 100, (p.y - p.h * 0.22) / 100); add((p.x + w) / 100, (p.y + p.h * 1.3) / 100); } // (room for the marks above and below)
  return b;
}
/** The paint laid along a road's line (points in metres): y runs along it, x to its right. */
export function along(axis, P) {
  const cum = [0]; for (let i = 1; i < axis.length; i++) cum.push(cum[i - 1] + Math.hypot(axis[i][0] - axis[i - 1][0], axis[i][1] - axis[i - 1][1]));
  const at = (x, s) => { let i = 1; while (i < axis.length - 1 && cum[i] < s) i++; const [a, b] = [axis[i - 1], axis[i]], L = cum[i] - cum[i - 1] || 1, dx = (b[0] - a[0]) / L, dy = (b[1] - a[1]) / L, t = s - cum[i - 1]; return [a[0] + dx * t + dy * x, a[1] + dy * t - dx * x]; };
  const out = []; // (a long stripe is cut at the line's corners, so that it follows them)
  for (const [c, p] of P) {
    if (!Array.isArray(p)) { out.push([c, p, at(p.x / 100, p.y / 100)]); continue; }
    if (p.length !== 4 || p[0][0] !== p[3][0] || p[0][1] !== p[1][1]) { out.push([c, p.map(([x, y]) => at(x, y))]); continue; }
    const cuts = [p[0][1], ...cum.filter((s) => s > p[0][1] + 0.01 && s < p[3][1] - 0.01), p[3][1]];
    for (let i = 1; i < cuts.length; i++) out.push([c, [at(p[0][0], cuts[i - 1]), at(p[1][0], cuts[i - 1]), at(p[1][0], cuts[i]), at(p[0][0], cuts[i])]]);
  }
  return out;
}
/** Paint on a canvas whose unit is a metre, y up (the caller has set the transform). */
export function drawMark(g, P) {
  for (const [c, p] of P) {
    g.fillStyle = now.colours[c];
    if (Array.isArray(p)) { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); continue; }
    g.save(); g.translate(p.x / 100, p.y / 100); g.scale(0.01, -0.01);
    if (p.path) { g.translate(0, -p.h); g.scale(p.w / p.box[0], p.h / p.box[1]); g.fill(new Path2D(p.path), "evenodd"); } else { // letters drawn long for the driver's low eye: their upright strokes keep the standard's 12 to 18 cm
      g.font = `${p.h}px "QCVN41 gt1"`; g.textAlign = "center"; g.textBaseline = "alphabetic"; const k = p.stroke / (0.145 * p.h), w = g.measureText(p.word).width * k; g.scale(p.max && w > p.max ? Math.max((k * p.max) / w, 12 / (0.145 * p.h)) : k, 1); g.fillText(p.word, 0, 0);
    }
    g.restore();
  }
}
