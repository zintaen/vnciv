// A measured street's file (docs/STREET_RULES.md: what the photos show, in the words of who read it) as the drawing here
// reads it: floors from rails and windows, words in lines, posts of signs, things by what they are. What has no drawing of its own is
// listed in doc.unread {what: how many} (form.test.mjs prints it, `street game` runs that), so that nothing is lost without a word.

const near = (L, a, o, m) => L.some((p) => Math.hypot(p.a - a, p.o - o) < m);
/** Words in lines (" / " between them), each as large as its length lets it on w × h m: {t, y (from below), size, bold}. */
export function lines(text, w, h) {
  const L = String(text).split(/ [/|] /).map((t) => t.trim()).filter(Boolean), cap = L.map((t) => (w * 0.92) / (0.62 * Math.max(3, t.length))); let S = h;
  for (let i = 0; i < 40 && cap.reduce((s, c) => s + Math.min(c, S) * 1.22, 0) > h * 0.92; i++) S *= 0.93;
  const z = cap.map((c) => Math.min(c, S)), all = z.reduce((s, c) => s + c * 1.22, 0); let y = (h + all) / 2;
  return L.map((t, i) => { y -= z[i] * 1.22; return { t, y: +((y + z[i] * 0.61) / h).toFixed(3), size: +(z[i] / h).toFixed(3), w: 0.94, bold: true }; });
}
const GLOW = { letters: "front", front: "front", box: "box", neon: "neon", halo: "halo", on: "box", spot: "spot" };

/** The lists of a file that are drawn, and those that only say where the rest came from. A list of another name is reported, not passed over. */
const LISTS = new Set("axis kerbs kerb_line kerb_ends kerb_form openings fronts side_fronts side_streets trees tree_pits pits verges lamps signs lights furniture cables across yards ways life centre zebra marks covers manholes drains patches paving ramps tactile earth footpath_line section profile place unread photos sources complete stretches inferred frame rules colours changes looked gone".split(" "));

export function form(doc) {
  if (!doc.rules && !doc.asof && !doc.fronts?.some((q) => q.shops?.some((s) => s.sign && "lit" in s.sign))) return doc; // (written for the game by hand: the first street)
  const lost = (doc.unread = {}), miss = (k) => { lost[k] = (lost[k] || 0) + 1; }, mid = (a) => { const c = (doc.kerbs || []).find((k) => a >= k.a0 && a < k.a1) || doc.kerbs?.[0]; return c ? (c.left + c.right) / 2 : 0; };
  /** What a sign or a board says and how it shines. */
  const say = (s, w, h) => {
    const night = s.lit === "off" ? "none" : s.lit === "on" ? GLOW[s.light] || (s.make === "letters" ? "front" : "box") : GLOW[s.light] || "none", art = typeof s.art === "string" ? s.art : null, out = { ...s, light: night };
    if (art) { delete out.art; if (/red cross/.test(art)) { const k = (0.36 * h) / w; out.art = [{ rect: [0.075 - k * 0.5, 0.42, k, 0.16], col: "#d3242c" }, { rect: [0.075 - k * 0.17, 0.32, k * 0.34, 0.36], col: "#d3242c" }]; } else miss(`art: ${art}`); }
    if (s.text && !s.lines && s.read !== false) out.lines = lines(s.text, w * (out.art ? 0.72 : 1), h).map((l) => (out.art ? { ...l, w: 0.7 } : l)); return out;
  };
  for (const q of doc.fronts || []) { if (q.waiting) continue; front(q); // (waiting: a plain block, fronts.js)
    if (/not readable|unknown/i.test(q.no || "")) { delete q.no; miss("house number not readable"); }
    // (streaks on sound paint are stains; render worn to its body is what "peeling" says. A free side that no photo shows: its paint, no window, no pipe)
    if (q.age === "worn" && !(q.stains || []).some((s) => /flak|mould|bare|crack/.test(s))) q.age = "stained"; if (!["fence", "hoarding"].includes(q.kind)) q.flank ??= { mat: q.mat, age: q.age, plain: true }; }
  function front(q) {
    const T = q.top, floors = [], cross = (p, s) => Math.min(p.a1, s.a1) - Math.max(p.a0, s.a0) > 0.4 * Math.min(p.a1 - p.a0, s.a1 - s.a0) && Math.min(p.y1, s.y1) - Math.max(p.y0, s.y0) > 0.4 * Math.min(p.y1 - p.y0, s.y1 - s.y0);
    // an open steel or concrete frame: on the roof what stands there, under it a floor without a wall
    let P = (q.parts || []).map((p) => { if (p.t !== "frame" && p.t !== "balcony") return p; const w = p.what || ""; if (p.t === "frame" && p.y0 > T - 0.9) return /pointed top/.test(w) ? { ...p, t: "gablet", kind: "frame" } : { ...p, t: "terrace", kind: /tiled roof|pavilion/.test(w) ? "hip" : /net|mesh/.test(w) ? "mesh" : /slats/.test(w) ? "slats" : /corrugated|sheet/.test(w) ? "sheet" : "frame" };
      if (p.t === "balcony" && /rail|parapet/.test(w) && !/hidden/.test(w)) return { ...p, t: "rail", y1: Math.min(p.y1, p.y0 + 1.1), kind: /clear|glass/.test(w) ? "glass" : /solid|parapet/.test(w) ? "solid" : p.kind }; return p.y1 - p.y0 > 1 ? { ...p, t: "loggia" } : { ...p, t: "gone" }; });
    // (one opening read twice, one rail: the first stands; what only shows over a board goes down to its floor)
    P = P.filter((p, i) => p.t !== "gone" && !P.slice(0, i).some((s) => ({ window: /window|door/, door: /window|door/, rail: /rail/ })[p.t]?.test(s.t) && cross(p, s) && miss(`${p.t} read twice`) === undefined));
    const at = (t) => P.filter((p) => p.t === t), openings = P.filter((p) => ["window", "door", "glass"].includes(p.t)); if (q.shops) q.shops = q.shops.flatMap(apart); for (const s of q.shops || []) shop(s);
    const add = (y) => { if (y > 2.8 && y < T - 1.6 && !floors.some((f) => Math.abs(f - y) < 1.2)) floors.push(y); };
    if (q.h0) add(q.h0); for (const p of at("loggia")) add(p.y0); for (const p of at("rail")) if (p.y1 < T - 0.4) add(p.y0);
    for (const p of at("door")) if (p.y1 - p.y0 > 1.5) add(p.y0);
    for (const p of at("slats")) if (!p.n) add(p.y0); for (const p of [...at("window"), ...at("glass")]) if (!floors.some((f) => p.y0 >= f - 0.1 && p.y0 < f + 2)) add(p.y0 - (p.y1 - p.y0 > 1.9 ? 0.15 : 0.85));
    floors.sort((a, b) => a - b); const n = Math.max(q.storeys || 1, floors.length + 1);
    while (floors.length < n - 1) { const lo = [0, ...floors], hi = [...floors, T - 0.5], k = lo.map((v, i) => hi[i] - v).reduce((b, g, i, G) => (g > G[b] ? i : b), 0); floors.splice(k, 0, k ? (lo[k] + hi[k]) / 2 : Math.max(Math.min(3.4, hi[0] / 2), hi[0] / Math.max(2, n - floors.length))); }
    q.storeys = n; q.ys = [...floors, T - (n > 1 ? 0.45 : 0.3)]; q.h0 = q.ys[0]; q.guess = [...(q.guess || []), "h0"];
    const sheet = /alu|corrugated|sheet/.test(q.mat || ""), storey = (lo, hi) => {
      const on = openings.filter((p) => (p.y0 + p.y1) / 2 > lo && (p.y0 + p.y1) / 2 < hi), rail = P.find((p) => p.t === "rail" && p.y0 > lo - 0.4 && p.y0 < lo + 1), band = P.find((p) => p.t === "slats" && p.y0 > lo - 0.3 && p.y0 < lo + 1);
      if (band && on[0]) return { t: "glass", a0: on[0].a0, a1: on[0].a1, sill: on[0].y0 - lo, win: [on[0].a1 - on[0].a0, on[0].y1 - on[0].y0], band: true, slat: band.col, bay: 99 };
      const back = openings.filter((p) => p.out < -0.4 && p.y1 > lo + 0.4 && p.y1 <= hi + 0.3), up = (p) => [p.a0, p.a1, p.t === "door" ? lo : p.y1 - p.y0 < 0.6 ? Math.max(lo + 0.9, p.y1 - 1.3) : p.y0, Math.max(p.y1, p.t === "door" ? Math.min(lo + 2.1, hi - 0.4) : 0), { n: p.n, col: p.col }];
      if (back.length) { const here = openings.filter((p) => (p.y0 + p.y1) / 2 > lo && (p.y0 + p.y1) / 2 < hi), flat = here.filter((p) => !back.includes(p)), rest = [...back, ...P.filter((p) => p.t === "rail" && p.y0 > lo - 0.5 && p.y0 < lo + 1)], a0 = Math.min(...rest.map((p) => p.a0)) - 0.15, a1 = Math.max(...rest.map((p) => p.a1)) + 0.15, part = flat.length && flat.every((p) => p.a1 < a0 + 0.3 || p.a0 > a1 - 0.3);
        return { t: "loggia", ...(part ? { span: [a0, a1], front: flat.map(up) } : {}), rail: "none", bay: 99, deep: back.map((p) => -p.out).sort((p, s) => p - s)[back.length >> 1], at: (part ? back : here).map(up) }; }
      const hall = P.find((p) => p.t === "loggia" && p.y0 > lo - 0.6 && p.y0 < lo + 1.5 && p.a1 - p.a0 > (q.a1 - q.a0) * 0.6); if (hall) return { t: "loggia", rail: "none", bay: 99, deep: 1.3, at: on.map((p) => [p.a0, p.a1, p.y0, p.y1, { n: p.n, col: p.col }]) };
      if (on.length) return { t: "window", at: on.map((p) => [p.a0, p.a1, p.y0, p.y1]), panes: on[0].panes || 2 };
      if (P.some((p) => p.t === "lattice" && p.y0 < (lo + hi) / 2 && p.y1 > (lo + hi) / 2)) return { t: "blank", joints: 99 };
      if (rail) return { t: "window", win: [1.7, Math.min(2.3, hi - lo - 0.5), 0.12], bay: 2.4, guess: true };
      return sheet ? { t: "panel" } : { t: "window", win: [1.2, 1.3, 0.95], bay: 2.6, guess: true };
    };
    q.up = q.ys.slice(0, -1).map((lo, k) => storey(lo, q.ys[k + 1]));
    /** A shop's openings that stand side by side, each a row of its own; its board, number and the rest stay with the widest. What covers another (a shutter before
     *  panes) and panes beside doors are one. */
    function apart(s) {
      const pane = (p) => p.t === "glass" || p.t === "door", G = []; for (const p of [...(s.open || [])].sort((a, b) => a.a0 - b.a0)) { const g = G.find((g) => g.some((o) => Math.min(o.a1, p.a1) - Math.max(o.a0, p.a0) > 0.3 * Math.min(o.a1 - o.a0, p.a1 - p.a0) || (pane(o) && pane(p) && p.a0 - o.a1 < 0.25))); g ? g.push(p) : G.push([p]); }
      if (G.length < 2) return [s]; const wide = (g) => Math.max(...g.map((p) => p.a1)) - Math.min(...g.map((p) => p.a0)), big = G.reduce((b, g) => (wide(g) > wide(b) ? g : b));
      return G.map((g) => (g === big ? { ...s, open: g, sign: s.sign && { ...s.sign, a0: s.sign.a0 ?? s.a0, a1: s.sign.a1 ?? s.a1 } } : { trade: s.trade, states: s.states, open: g, sign: null, no: null, t: undefined }));
    }
    /** What closes a shop: its doors and panes by day, the shutter before them by the hour (semi.js); how far its opening lies back. */
    function shop(s) {
      const L = s.open || [], day = L.filter((p) => p.t === "glass" || p.t === "door"), all = day.length ? day : L; if (!L.length) return; const roll = L.find((p) => p.t === "shutter"), fold = L.find((p) => p.t === "grillgate");
      s.a0 = Math.max(q.a0 + 0.1, Math.min(...L.map((p) => p.a0)) - 0.2); s.a1 = Math.min(q.a1 - 0.1, Math.max(...L.map((p) => p.a1)) + 0.2); s.top = Math.max(...L.map((p) => p.y1)); const back = Math.max(0, ...L.map((p) => -(p.out || 0)));
      s.deep = back > 0.2 ? Math.min(back, 3.5) : undefined; if (roll) s.col = roll.col; else if (fold) s.col = fold.col;
      if (s.t === "open" && !roll) { delete s.open; return; } if (day.length) { s.t = "glass"; s.frame = day[0].col; } else if (roll) s.t = "shutter"; else if (fold && s.t !== "open") { s.t = "gate"; }
      s.leaves = day.reduce((n, p) => n + (p.n || 1), 0) || undefined; delete s.open;
    }
    for (const s of q.shops || []) {
      if (s.no && /not readable|unknown/i.test(s.no)) { delete s.no; miss("house number not readable"); }
      if (s.sign) s.sign = say(s.sign, (s.sign.a1 ?? s.a1) - (s.sign.a0 ?? s.a0), s.sign.y1 - s.sign.y0); else s.sign = null;
      if (s.blade) { const lit = s.blade.light; s.blade = { ...say(s.blade, s.blade.w || 0.7, s.blade.y1 - s.blade.y0), light: GLOW[lit] || "none", }; if (/running frame/.test(s.blade.look || "")) s.blade.art = [{ rect: [0.03, 0.05, 0.94, 0.9], col: "#ff3a28", line: 0.05 }]; }
    }
    // words read twice at one height: the smaller go below the larger, none under 2 m
    const words = [...(q.shops || []).filter((s) => s.sign).map((s) => ({ a0: s.a0, a1: s.a1, ...s.sign })), ...[...at("board"), ...at("awningtext"), ...at("banner"), ...at("letters")]], gone = new Set();
    words.forEach((p, i) => { for (const s of words.slice(0, i)) { const ov = Math.min(p.y1, s.y1) - Math.max(p.y0, s.y0); if (gone.has(s) || ov < 0.12 || Math.min(p.a1, s.a1) - Math.max(p.a0, s.a0) < 0.3) continue; const h = p.y1 - p.y0; p.y1 = s.y0 - 0.03; p.y0 = p.y1 - Math.min(h, 0.5); miss("words that overlap a larger board, set below it"); if (p.y0 < 1.95) { gone.add(p); miss("words with no room of their own"); } } });
    const drawn = (p) => openings.includes(p) && q.up.some((u) => [...(u.at || []), ...(u.front || [])].some((v) => v[0] === p.a0 && v[1] === p.a1 && v[3] >= p.y1 - 0.01));
    q.parts = P.filter((p) => !gone.has(p) && !drawn(p) && !(p.t === "loggia" || ((p.t === "window" || p.t === "door") && p.y1 < q.h0))).flatMap((p) => {
      const w = p.a1 - p.a0, h = p.y1 - p.y0, aw = () => at("awning").find((s) => s.a0 < p.a1 && s.a1 > p.a0);
      if (p.t === "rail") return { ...p, t: "balcony", kind: { panel: "solid", undefined: "bars" }[p.kind] || p.kind };
      if (p.t === "awningtext") return { ...say(p, w, h), t: p.ink ? "board" : "letters", col: p.ink && p.col, ink: p.ink || p.col, out: (aw()?.out || 0.1) + 0.03 };
      if (p.t === "awning" && p.text) return [{ ...p, text: undefined }, { ...say(p, w, h * 0.8), t: "board", ink: p.ink || contrast(p.col), y0: p.y0 + h * 0.05, y1: p.y0 + h * 0.75, out: (p.out || 1) + 0.03 }];
      if (p.t === "blade") { const z = p.out || 0.7, m = (p.a0 + p.a1) / 2; return { ...say(p, z, h), t: "board", hangs: true, a0: m - z / 2, a1: m + z / 2, out: z + 0.12 }; }
      if (p.t === "grille" && /level slats/.test(p.what || "")) return { ...p, t: "louvres" };
      if (p.t === "grille") return { ...p, t: "balcony", kind: "bars", out: p.out || 0.05 };
      if (p.t === "slats" && /upright/.test(p.what || "")) return { ...p, t: "balcony", kind: "bars", out: 0.06 };
      if (p.t === "shutter") return { ...p, t: "sheetwall", out: Math.max(0.05, p.out || 0) };
      if (p.t === "lattice") return { ...p, t: "screen" };
      if (p.t === "gate" || p.t === "grillgate") return { ...p, t: "grillgate", bars: true };
      if (["board", "letters"].includes(p.t) && !p.out) { const s = at("awning").find((s) => s.a0 < p.a0 + w / 2 && s.a1 > p.a0 + w / 2 && s.y0 < (p.y0 + p.y1) / 2 && s.y1 > (p.y0 + p.y1) / 2); if (s) p = { ...p, out: (s.out || 1) + 0.03 }; } // (it hangs on the awning)
      if (["board", "letters", "banner", "signbox", "led", "poster", "roundsign", "plate"].includes(p.t) && p.text) return { ...say(p, w, h), t: p.t === "poster" ? "board" : p.t, ...(p.t === "led" ? { light: "box" } : {}), ...(p.t === "letters" ? { ink: p.ink || p.col, col: undefined } : { ink: p.ink || contrast(p.col) }) };
      return p;
    });
  }
  if (doc.across) doc.across = doc.across.filter((q) => q.top != null || miss("house across the end without a height"));
  // the kerbs' bends at the ends, apart from the line between them; a slanted crossing bar by bar
  if (doc.kerb_line && !doc.kerb_ends) for (const side of ["left", "right"]) {
    const L = doc.kerb_line[side]; if (!L) continue; const s = side === "left" ? 1 : -1, off = L.map(([, o]) => o * s).sort((p, q) => p - q)[L.length >> 2], i = L.findIndex(([, o]) => o * s < off + 0.4), j = L.length - 1 - [...L].reverse().findIndex(([, o]) => o * s < off + 0.4);
    const lo = !i && doc.a0 != null && L[0][0] <= doc.a0 ? 1 : i, hi = j === L.length - 1 && doc.a1 != null && L[j][0] >= doc.a1 ? j - 1 : j; // (read right to an end that lies in the middle of its street: it runs on there, no corner)
    (doc.kerb_ends ||= {})[side] = { lo: L.slice(0, lo), hi: L.slice(hi + 1) }; doc.kerb_line[side] = L.slice(lo, hi + 1);
  }
  for (const m of doc.marks || []) if (!m.line) { m.o0 ??= m.o; if (m.a1 == null || m.o0 == null) miss(`mark: ${m.t} without its two ends`); }
  for (const [k, v] of Object.entries(doc)) if (!LISTS.has(k) && v && typeof v === "object" && Object.keys(v).length) miss(`list: ${k}`);
  for (const z of doc.zebra || []) if (z.quad) { const [A, B, C, D] = z.quad, n = z.n || 10, W = Math.abs(z.o1 - z.o0), P = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; z.bars = Array.from({ length: n }, (_, k) => { const b = (z.bar || 0.45) / W, t = (k * (1 - b)) / (n - 1); return [P(A, B, t), P(D, C, t), P(D, C, t + b), P(A, B, t + b)]; }); }
  // the lanes that open into it: their middle and width, out to where the houses stand
  doc.side_streets ||= (doc.openings || []).map((o) => ({ side: o.side, a0: o.a0, a1: o.a1, way: o.way, lane: true, col: o.what && /concrete/.test(o.what) ? "#8d8a84" : undefined, road: [o.a0, o.a1], o1: o.o1 ?? (o.side === "left" ? 1 : -1) * 9.5, r: o.r ?? 0.4 }));
  // signs on posts: one post for those on one spot, none where a lamp or a pole carries them; who drives on the right reads those on his right
  const posts = [...(doc.lamps || []), ...(doc.furniture || []).filter((t) => t.t === "pole")], S = doc.signs || [];
  S.forEach((s, i) => { const own = S.filter((p) => Math.hypot(p.a - s.a, p.o - s.o) < 0.3); s.face ??= s.o < mid(s.a) ? 1 : -1; if (s.on === "pole" && !s.pole && own[0] === s && !near(posts, s.a, s.o, 0.75)) s.pole = Math.max(...own.map((p) => p.pole_y || p.y + (p.h || p.d || 0.6) / 2 + 0.05));
    if (/triangle/.test(s.shape || "")) { const c = s.col || "#e8c21c"; s.art = [{ poly: [[0.5, 0], [1, 1], [0, 1]], col: "#b8232c" }, { poly: [[0.5, 0.12], [0.9, 0.93], [0.1, 0.93]], col: c }, { text: s.text, x: 0.5, y: 0.75, h: 0.26, w: 0.6, col: "#1c1d20", font: "800|Helvetica, Arial, sans-serif" }]; s.bare = true; } else if (s.code === "text" && / \/ /.test(s.text || "")) s.art = lines(s.text, s.w, s.h).map((l) => ({ text: l.t, x: 0.5, y: 1 - l.y, h: l.size, w: 0.94, col: s.ink || "#ffffff", font: "700|Helvetica, Arial, sans-serif" })); });
  // things by what they are
  doc.furniture = (doc.furniture || []).flatMap((t) => {
    if (t.t === "billboard" && t.a1 == null) { const L = String(t.text || "").split(" | "), h = (t.h - (t.z0 || 0)) / L.length; return L.map((x, i) => ({ ...t, t: "board", text: /^LKG$/i.test(x) ? "" : x, z0: (t.z0 || 0) + (L.length - 1 - i) * h, h: h - 0.06 })); }
    if (t.t === "aboard" && (t.z0 || t.lines || t.h > 1.3)) { const z = t.z0 || (t.legs ?? 0.12); return { ...t, t: "board", legs: undefined, z0: z, h: t.z0 ? (t.h > t.z0 ? t.h - t.z0 : t.h) : t.h - z, art: t.text ? undefined : t.art, light: GLOW[t.light] }; }
    if (t.t === "parasol" && /folded/.test(t.what || "")) return { ...t, t: "folded" };
    if (!DRAWN.has(t.t)) miss(`furniture: ${t.t}`); return t;
  });
  for (const t of doc.trees || []) if (t.sp === "unknown") { t.sp = "ficus"; t.guess = [...(t.guess || []), "sp"]; if (!/ficus|sộp/i.test(t.what || "")) miss("tree of unknown species, drawn as a ficus"); } else if (!TREES.has(t.sp)) miss(`tree: ${t.sp}`);
  if (doc.kerbs?.length && !doc.section) { const p = (doc.paving || []).find((v) => /block|tile/.test(v.t || "")); doc.section = p ? { foot_col: "#8f8a80" } : {}; }
  return doc;
}
const contrast = (c) => { const v = /^#(..)(..)(..)/.exec(c || "")?.slice(1).map((x) => parseInt(x, 16)); return v && v[0] * 0.3 + v[1] * 0.59 + v[2] * 0.11 > 140 ? "#8a2424" : "#f2eee2"; };
/** The kinds of furniture that have a shape (things.js, semi.js, life.js), and the trees (trees.js). */
export const DRAWN = new Set(["motorbikes", "cars", "chairs", "parasol", "folded", "billboard", "planter", "aboard", "bollard", "bin", "transformer", "lattice", "board", "bush", "stand", "bench", "hydrant", "pole", "cabinet", "cart", "cooler", "rack", "ramp"]), TREES = new Set(["tamarind", "dipterocarp", "khaya", "terminalia", "bush", "ficus", "breadfruit", "barringtonia", "mango", "casuarina", "bougainvillea", "clipped", "coconut", "fanpalm", "youngpalm", "bottlebrush"]);
