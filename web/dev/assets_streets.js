// "Phố": how far every place of the country is built, from the whole map down to single streets and their houses. Levels,
// colours and patterns: js/core/build_level.js, the very module the game reads; the data: data/game/level.json (`python -m
// pipeline street level`) and, close up, the published street tiles. Only the owner's click here writes: POST approve-street.
import { SHOWN, STATES, beside, levelAtMap, levels, nameOf, paintLevels, setLevels, shortOf, squareState, swatch } from "../js/core/build_level.js";
import { communePath, decode } from "../js/ext/communes/index.js";
import { configure, getTile, select } from "../js/ext/game/detail/archive.js";
import { decodeRoads } from "../js/core/roads.js";
import { mapToLonLat } from "../js/core/util.js";
import { SAND, getDoc, approveStreet } from "./assets_edit.js";
import { esc, showConfirmDialog, showToast } from "./assets_ui.js";

const M = 200, NEAR = 20, FULL = [560, 150, 4900, 8400]; // m a map unit; px a unit (200 m) from where streets and houses are drawn; the country's box
const NONE = "Chưa ai đo đường này: chưa có mặt tiền, số nhà, biển hiệu, cây, đèn và vỉa hè đo từ ảnh.";
const km = (m) => (m >= 1e4 ? Math.round(m / 1000).toLocaleString("vi") : (m / 1000).toLocaleString("vi", { maximumFractionDigits: 1 }));
const day = (d) => (d ? d.split("-").reverse().join("/") : "");
const pct = (v) => (v > 0 && v < 0.001 ? "< 0,1%" : `${(v * 100).toLocaleString("vi", { maximumFractionDigits: v < 0.1 ? 1 : 0 })}%`);
let host = null, G = null, prov = null, sq = null, sel = null, open = null, on = new Set(SHOWN), V = null, raf = 0, W = [];
const tiles = new Map(); // "x/y" → {roads: [{name, pts (map units), l}], houses: [{ring, l}]} | null

const chip = (l) => `<i class="lv-sw" style="background-image:url(${swatch(l).toDataURL()})" aria-hidden="true"></i>`;
const bar = (m) => { const t = m.reduce((a, b) => a + b, 0) || 1; return `<span class="lv-bar" role="img" aria-label="${SHOWN.map((l) => `${shortOf(l)} ${pct(m[l] / t)}`).join(", ")}">${SHOWN.map((l) => (m[l] ? `<i style="width:${(100 * m[l]) / t}%;min-width:${l > 1 && l < 5 ? 3 : 0}px;background-image:url(${swatch(l).toDataURL()})"></i>` : "")).join("")}</span>`; };

/** Metres of street by state (build_level.js STATES): of every ward (level.json), a measured street's own metres taken out of its ward's. */
function sums() {
  const g = document.createElement("canvas").getContext("2d");
  W = G.communes.map((c) => { const [t, d, h] = levels().doc.wards[c.id] || [0, 0, 0]; return { c, m: [t - d, h, 0, 0, 0, d - h] }; });
  for (const { s, q } of levels().S) {
    const [x, y] = q[q.length >> 1], w = W.find(({ c }) => x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1 && g.isPointInPath(communePath(G, c), x, y, "evenodd"));
    if (w) { s.ward = w.c; w.m[s.l] += s.m; const from = w.m[1] >= s.m ? 1 : 5; w.m[from] = Math.max(0, w.m[from] - s.m); }
  }
}
const total = (L) => L.reduce((a, w) => a.map((v, i) => v + w.m[i]), [0, 0, 0, 0, 0, 0]);

// --- the map -----------------------------------------------------------------------------------------------------------
const canvas = () => host.querySelector("canvas");
function fit([x0, y0, x1, y1], pad = 0.06) {
  const c = canvas(), k = Math.min(c.clientWidth / (x1 - x0), c.clientHeight / (y1 - y0)) * (1 - pad);
  V = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, k: Math.min(k, 900) }; draw();
}
const toMapXY = (px, py) => { const c = canvas(); return [V.x + (px - c.clientWidth / 2) / V.k, V.y + (py - c.clientHeight / 2) / V.k]; };
/** The squares of 800 m as one picture, a pixel each: from afar thousands of them would be drawn one by one. */
function squares() {
  const { w, h } = levels(), c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d"), im = g.createImageData(w, h);
  const rgb = STATES.map((_, l) => [1, 3, 5].map((i) => parseInt(STATES[l].color.slice(i, i + 2), 16)));
  for (let y = 0, p = 0; y < h; y++) for (let x = 0; x < w; x++, p += 4) { const l = squareState(x, y); if (on.has(l)) { im.data.set(rgb[l], p); im.data[p + 3] = 255; } }
  g.putImageData(im, 0, 0); return c;
}
async function tile(x, y) {
  const k = `${x}/${y}`; if (tiles.has(k)) return;
  tiles.set(k, null);
  if (tiles.size > 320) tiles.delete(tiles.keys().next().value);
  try {
    const T = await getTile(x, y); if (!T) return;
    const cx = (x + 0.5) * 4, cy = (y + 0.5) * 4, at = (u, v) => [cx + u / M, cy - v / M], H = 402;
    const roads = T.core ? decodeRoads(T.core, (c) => c <= 6).edges.map((e) => ({ name: e.name, cls: e.cls, pts: Array.from({ length: e.pts.length / 2 }, (_, i) => at(e.pts[2 * i], e.pts[2 * i + 1])) })) : [];
    const homes = [...(T.buildings || []).slice(0, T.ctx?.[0]), ...(T.buildings_ms || []).slice(0, T.ctx?.[1])].filter((r) => r.length >= 8 && Math.abs(r[2]) < H && Math.abs(r[3]) < H).map((r) => {
      const q = []; for (let i = 2; i + 1 < r.length; i += 2) q.push(at(r[i], r[i + 1])); return { q, mid: q.reduce((a, p) => [a[0] + p[0] / q.length, a[1] + p[1] / q.length], [0, 0]) };
    });
    tiles.set(k, { roads, homes }); draw();
  } catch (e) { tiles.delete(k); say(`Không tải được ô phố: ${e.message}`); }
}
/** A tile's houses and streets as one path a level: hundreds of thousands of them pan smoothly. */
function paths(T) {
  const homes = [], roads = [];
  for (const { q, mid } of T.homes) { const p = (homes[Math.max(1, levelAtMap(...mid).level)] ||= new Path2D()); q.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); }
  for (const r of T.roads) for (let i = 0; i + 1 < r.pts.length; i++) {
    const [a, b] = [r.pts[i], r.pts[i + 1]], l = Math.max(1, levelAtMap((a[0] + b[0]) / 2, (a[1] + b[1]) / 2).level), p = ((roads[l] ||= [])[r.cls < 4 ? 1 : 0] ||= new Path2D());
    p.moveTo(...a); p.lineTo(...b);
  }
  return { homes, roads };
}
const say = (text) => { const e = host?.querySelector(".lv-say"); if (e) e.textContent = text; };
function draw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (host && V && !host.hidden) paint(); }); }
function paint() {
  const c = canvas(), dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  if (!w) return;
  if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const g = c.getContext("2d"), k = V.k, box = [...toMapXY(0, 0), ...toMapXY(w, h)], css = getComputedStyle(host), ink = css.color, near = k >= NEAR;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
  g.setTransform(k * dpr, 0, 0, k * dpr, (w / 2 - V.x * k) * dpr, (h / 2 - V.y * k) * dpr);
  g.save(); g.clip(prov.land, "nonzero");
  g.imageSmoothingEnabled = k < 0.25; g.globalAlpha = k < 6 ? 1 : near ? 0.28 : 0.6; // (the ground under streets and houses: calm)
  g.drawImage(sq ||= squares(), 0, 0, levels().w * 4, levels().h * 4);
  g.restore();
  if (near) {
    const S = select(V.x, V.y, Math.hypot(w, h) / 2 / k).slice(0, 160);
    say(S.length === 160 ? "Phóng gần thêm để thấy hết nhà và đường trong khung" : "");
    const fills = STATES.map((_, l) => { const p = g.createPattern(swatch(l, 10 * dpr), "repeat"); p.setTransform(new DOMMatrix().scaleSelf(1 / (k * dpr))); return p; });
    paintLevels(g, box, k * dpr, { show: (l) => on.has(l) && l > 1 && l < 5, squares: false, n: 10 * dpr });
    const L = SHOWN.filter((l) => l && l < 5 && on.has(l)), P = [];
    for (const { x, y } of S) { const T = tiles.get(`${x}/${y}`); if (T) P.push(T.paths ||= paths(T)); else tile(x, y); }
    for (const l of L) for (const p of P) if (p.homes[l]) { g.fillStyle = k < 45 ? STATES[l].color : fills[l]; g.fill(p.homes[l]); if (k >= 45) { g.strokeStyle = "rgba(20,24,30,.55)"; g.lineWidth = 0.7 / k; g.stroke(p.homes[l]); } }
    g.lineCap = "round"; g.lineJoin = "round";
    // every edge line first: no seams at the joints; from afar the streets are light, so that they stand out from the houses
    for (const edge of [1, 0]) for (const l of L) for (const wide of [0, 1]) for (const p of P) if (p.roads[l]?.[wide]) {
      const W0 = Math.max((wide ? 13 : 7) / M, (wide ? 3 : 1.4) / k);
      g.strokeStyle = edge ? "#5b5f66" : k < 45 ? (l > 1 ? STATES[l].color : "#fff6d8") : STATES[l].color; g.lineWidth = W0 + (edge ? (k < 45 ? 0.8 : 2) / k : 0); g.stroke(p.roads[l][wide]);
    }
    // names over it all, each once in view
    const seen = new Set(), full = []; g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.font = "600 12px system-ui"; g.textAlign = "center"; g.lineWidth = 3; g.strokeStyle = css.getPropertyValue("--lv-paper") || "#fff"; g.fillStyle = ink;
    for (const r of S.flatMap(({ x, y }) => tiles.get(`${x}/${y}`)?.roads || []).sort((a, b) => a.cls - b.cls)) { // the bigger street's name first; none over another
      if (!r.name || seen.has(r.name)) continue; const p = r.pts[r.pts.length >> 1], X = (p[0] - V.x) * k + w / 2, Y = (p[1] - V.y) * k + h / 2;
      const W2 = 3.6 * r.name.length + 6;
      if (X < W2 || X > w - W2 || Y < 20 || Y > h - 8 || full.some(([a, b, c2]) => Math.abs(a - X) < W2 + c2 && Math.abs(b - Y) < 18)) continue; seen.add(r.name); full.push([X, Y, W2]); g.strokeText(r.name, X, Y - 6); g.fillText(r.name, X, Y - 6);
    }
    g.restore();
  }
  if (open?.p && !near) { g.globalAlpha = 0.6; g.fillStyle = css.getPropertyValue("--lv-paper") || "#fff"; g.fill(others(open.p)); } // (the province asked for stands out)
  g.strokeStyle = ink; g.globalAlpha = 0.75; g.lineWidth = 1.1 / k; g.stroke(prov.lines);
  if (k > 0.7) { g.globalAlpha = 0.35; g.lineWidth = 0.8 / k; g.beginPath(); for (const a of G.arcs) if (a.inner && a.x1 > box[0] && a.x0 < box[2] && a.y1 > box[1] && a.y0 < box[3]) { g.moveTo(a.pts[0], a.pts[1]); for (let i = 2; i < a.pts.length; i += 2) g.lineTo(a.pts[i], a.pts[i + 1]); } g.stroke(); }
  if (open?.c) { g.globalAlpha = 1; g.lineWidth = 2.4 / k; g.stroke(communePath(G, open.c)); }
  g.globalAlpha = 1;
  // from afar a street is smaller than a dot: a mark of its own, the level's number in it
  if (!near) for (const cl of clusters(k)) {
    if (!on.has(cl.l)) continue; const r = 9 / k; g.beginPath(); g.arc(cl.x, cl.y, r, 0, 7); g.fillStyle = STATES[cl.l].color; g.fill(); g.lineWidth = 2 / k; g.strokeStyle = "#fff"; g.stroke();
    g.save(); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "#fff"; g.font = "700 11px system-ui"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(cl.l), (cl.x - V.x) * k + w / 2, (cl.y - V.y) * k + h / 2 + 0.5); g.restore();
  }
  if (sel?.s) { const o = levels().S.find((q) => q.s.id === sel.s.id); if (o) { g.strokeStyle = ink; g.lineWidth = 3 / k; g.setLineDash([7 / k, 5 / k]); g.beginPath(); o.q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]); } }
}
const rest = new Map();
const others = (p) => { if (!rest.has(p)) { const q = new Path2D(); for (const c of G.communes) if (c.p !== p) q.addPath(communePath(G, c)); rest.set(p, q); } return rest.get(p); };
/** Streets nearer than 22 px to each other share a mark: the furthest built one's. */
function clusters(k) {
  const out = [];
  for (const { s, q } of levels().S) { if (!on.has(s.l)) continue; const [x, y] = q[q.length >> 1], c = out.find((o) => Math.hypot(o.x - x, o.y - y) * k < 22); if (c) { c.l = Math.max(c.l, s.l); } else out.push({ x, y, l: s.l }); }
  return out;
}

// --- the side: what was clicked, the shares, the streets ------------------------------------------------------------------
function pick(px, py) {
  const [x, y] = toMapXY(px, py), a = levelAtMap(x, y); if (!a) return;
  const g = canvas().getContext("2d"); g.save(); g.setTransform(1, 0, 0, 1, 0, 0);
  const ward = W.find(({ c }) => x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1 && g.isPointInPath(communePath(G, c), x, y, "evenodd"))?.c; g.restore();
  // a mark on the map stands for its street; else the street beside, else the nearest of the tile
  let s = a.street, name = "", d = 18 / V.k;
  if (!s && V.k < NEAR) s = levels().S.filter((o) => on.has(o.s.l)).map((o) => [Math.hypot(o.q[o.q.length >> 1][0] - x, o.q[o.q.length >> 1][1] - y) * V.k, o.s]).filter(([q]) => q < 12).sort((p, q) => p[0] - q[0] || q[1].l - p[1].l)[0]?.[1];
  if (!s && V.k >= NEAR) for (const T of tiles.values()) for (const r of T?.roads || []) for (let i = 0; i + 1 < r.pts.length; i++) {
    const [p, q] = [r.pts[i], r.pts[i + 1]], dx = q[0] - p[0], dy = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / (dx * dx + dy * dy || 1))), e = Math.hypot(p[0] + dx * t - x, p[1] + dy * t - y);
    if (e < d) { d = e; name = r.name || "Đường không tên"; }
  }
  sel = s ? { s } : ward ? { l: a.state, name, ward, at: mapToLonLat(x, y) } : null;
  if (ward && open?.p !== ward.p) open = { p: ward.p };
  side(); draw();
}
const provName = new Map();
function detail() {
  if (!sel) return `<p class="cs-caption">Bấm vào một nơi trên bản đồ để xem mức độ dựng, ngày, phần còn thiếu và nguồn.</p>`;
  const { s } = sel, l = s ? s.l : sel.l, ward = s ? s.ward : sel.ward, where = ward ? `${ward.full}, ${provName.get(ward.p)}` : "";
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : "");
  return `<h3 class="cs-card-title">${esc(s ? s.name : sel.name || `Ô 800 m ở ${ward.full}`)}</h3><p class="cs-caption">${esc(where)}</p>
    <p class="lv-level">${chip(l)}<b>${esc(nameOf(l))}</b></p>
    <dl class="lv-dl">${row("Dài", s && `${s.m.toLocaleString("vi")} m`)}${row(s?.src?.length && s.sha ? "Ảnh chụp ngày" : "Ghi nhận ngày", s && day(s.seen))}${row("Số liệu đổi ngày", s && day(s.changed))}${row("Duyệt ngày", s && day(s.day))}
    ${row("Còn thiếu", s ? (s.miss.length ? `<ul>${s.miss.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : l === 4 ? "không" : "chỉ còn chờ duyệt") : l === 5 ? "Có đường nét nhà từ bản đồ mở, nhưng ô này chưa được dựng vào game." : l ? esc(NONE) : "Nguồn mở chưa có nhà nào ở ô này. Nếu ngoài đời có nhà thì đây là chỗ dữ liệu còn trống.")}
    ${row("Nguồn", s ? esc((s.src || []).join(", ")) : l ? "OpenStreetMap, Microsoft Building Footprints" : "OpenStreetMap, Microsoft Building Footprints (đều không có nhà)")}</dl>
    ${s && s.l >= 3 ? `<button type="button" class="cs-button" data-size="sm" data-variant="${s.l === 3 ? "solid" : "soft"}" data-tone="${s.l === 3 ? "success" : "neutral"}" data-act="approve">${s.l === 3 ? "Duyệt đường này" : "Bỏ duyệt"}</button>
      <p class="cs-caption">Chỉ lưu trên máy này${SAND ? " (bản sao tạm)" : ""}. Số liệu của đường đổi thì dấu duyệt hết hiệu lực.</p>` : ""}`;
}
function side() {
  const all = total(W), sum = all.reduce((a, b) => a + b, 0);
  host.querySelector(".lv-filter").innerHTML = SHOWN.map((l) => `<button type="button" class="lv-chip" data-l="${l}" aria-pressed="${on.has(l)}" title="${esc(nameOf(l))}">${chip(l)}<span><b>${esc(shortOf(l))}</b><small>${km(all[l])} km · ${pct(all[l] / sum)}</small></span></button>`).join("");
  host.querySelector(".lv-detail").innerHTML = detail();
  const list = levels().doc.streets.filter((s) => on.has(s.l));
  host.querySelector(".lv-streets:not(.lv-news)").innerHTML = `<h3 class="cs-card-title">Đường đang làm và đã dựng (${list.length})</h3>${list.length ? `<ul>${list.map((s) => `<li><button type="button" data-s="${esc(s.id)}"${sel?.s?.id === s.id ? ' aria-current="true"' : ""}>${chip(s.l)}<span>${esc(s.name)}<small>${esc(shortOf(s.l))}${s.ward ? ` · ${esc(s.ward.n)}` : ""} · ${s.m} m</small></span></button></li>`).join("")}</ul>` : `<p class="cs-caption">Không có đường nào ở các mức đang chọn.</p>`}`;
  const P = open?.p ? W.filter((w) => w.c.p === open.p) : [...provName].map(([p, n]) => ({ p, n, m: total(W.filter((w) => w.c.p === p)) }));
  const key = (w) => { const t = w.m.reduce((a, b) => a + b, 0) || 1; return -(w.m[4] * 4 + w.m[3] * 3 + w.m[2] * 2) * 1e3 - w.m[1] / t; };
  const rows = P.filter((w) => w.m.some((v, l) => v && on.has(l))).sort((a, b) => key(a) - key(b) || (a.n || a.c.n).localeCompare(b.n || b.c.n, "vi"));
  host.querySelector(".lv-shares").innerHTML = `<h3 class="cs-card-title">${open?.p ? `<button type="button" class="cs-link" data-back>Cả nước</button> › ${esc(provName.get(open.p))}` : "Tỉ lệ theo tỉnh, thành"}</h3><p class="cs-caption">Phần đường (tính theo km) ở mỗi mức; bấm để ${open?.p ? "tới phường, xã" : "xem từng phường, xã"}.</p>
    <ul>${rows.map((w) => { const t = w.m.reduce((a, b) => a + b, 0) || 1; return `<li><button type="button" ${w.p ? `data-p="${w.p}"` : `data-w="${w.c.id}"`}${open?.c && w.c === open.c ? ' aria-current="true"' : ""}><span>${esc(w.n || w.c.full)}<small>${w.m[2] + w.m[3] + w.m[4] ? `đang và đã dựng ${pct((w.m[2] + w.m[3] + w.m[4]) / t)} · ` : ""}khối tạm trong game ${pct(w.m[1] / t)}${w.m[5] ? `, chưa vào game ${pct(w.m[5] / t)}` : ""}</small></span>${bar(w.m)}</button></li>`; }).join("")}</ul>`;
}
/** What came since each street was last looked at (python -m pipeline street news, on this computer only): one plain list. */
async function news() {
  const el = host.querySelector(".lv-news"), N = await fetch("street_news.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!N) return;
  const S = N.streets.filter((s) => s.rows.length), side_ = { left: ", bên trái", right: ", bên phải" };
  el.hidden = false;
  el.innerHTML = `<h3 class="cs-card-title">Có gì mới ở các phố đã dựng (${S.length})</h3><p class="cs-caption">Xem ngày ${day(N.day)}. ${Object.entries(N.skipped).map(([k, v]) => `Chưa xem ${esc(k)}: ${esc(v)}. `).join("")}Danh sách này chỉ để biết, số liệu chưa đổi.</p>${
    S.map((s) => `<h4>${esc(s.name)}</h4><ul>${s.rows.map((r) => `<li>${r.a0} đến ${r.a1} m${side_[r.side] || ""}: ${esc(r.text)} <small>${/^https:/.test(r.why) ? `<a href="${esc(r.why)}" target="_blank" rel="noreferrer">nguồn</a>` : esc(r.why)}</small></li>`).join("")}</ul>`).join("") || "<p>Không có gì mới.</p>"}`;
}
function approve() {
  const s = sel.s, yes = s.l === 3;
  showConfirmDialog({ title: yes ? `Duyệt ${s.name}?` : `Bỏ duyệt ${s.name}?`, description: yes ? "Đường lên mức 4 trong trang này và trong game. Dấu duyệt gắn với đúng số liệu hiện tại." : "Đường về lại mức 3.", confirmLabel: yes ? "Duyệt" : "Bỏ duyệt", tone: yes ? "info" : "danger", onConfirm: () => save(s, yes) });
}
async function save(s, yes) {
  try {
    const { row } = await approveStreet(s.id, s.sha, yes); await load(); sel = { s: levels().doc.streets.find((q) => q.id === row.id) }; side(); draw();
    showToast({ title: yes ? "Đã duyệt" : "Đã bỏ duyệt", description: s.name, tone: "success" });
  } catch (e) { showToast({ title: "Chưa lưu được", description: e.message, tone: "danger" }); }
}
async function load() { await setLevels(await getDoc("levels")); sums(); sq = null; for (const T of tiles.values()) if (T) T.paths = null; }

function wire() {
  const c = canvas(); let drag = null;
  c.addEventListener("wheel", (e) => { e.preventDefault(); const r = c.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, [x, y] = toMapXY(px, py), k = Math.max(0.05, Math.min(900, V.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)))); V = { k, x: x - (px - c.clientWidth / 2) / k, y: y - (py - c.clientHeight / 2) / k }; draw(); }, { passive: false });
  c.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY, V.x, V.y, false]; c.setPointerCapture(e.pointerId); });
  c.addEventListener("pointermove", (e) => { if (!drag) return; const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; if (Math.hypot(dx, dy) > 4) drag[4] = true; if (drag[4]) { V = { ...V, x: drag[2] - dx / V.k, y: drag[3] - dy / V.k }; draw(); } });
  c.addEventListener("pointerup", (e) => { const d = drag; drag = null; if (d && !d[4]) { const r = c.getBoundingClientRect(); pick(e.clientX - r.left, e.clientY - r.top); } });
  c.addEventListener("keydown", (e) => { const s = 60 / V.k, m = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key]; if (m) V = { ...V, x: V.x + m[0], y: V.y + m[1] }; else if (e.key === "+" || e.key === "=") V = { ...V, k: Math.min(900, V.k * 1.5) }; else if (e.key === "-") V = { ...V, k: Math.max(0.05, V.k / 1.5) }; else if (e.key === "Enter") pick(c.clientWidth / 2, c.clientHeight / 2); else return; e.preventDefault(); draw(); });
  new ResizeObserver(draw).observe(c);
  host.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return; const q = b.dataset;
    if (q.l) { const l = +q.l; if (on.has(l)) on.delete(l); else on.add(l); sq = null; side(); draw(); }
    else if (q.z) { V = { ...V, k: Math.max(0.05, Math.min(900, V.k * +q.z)) }; draw(); }
    else if (q.act === "home") { open = sel = null; side(); fit(FULL); }
    else if (q.act === "approve") approve();
    else if (q.back != null) { open = null; side(); fit(FULL); }
    else if (q.p) { open = { p: q.p }; side(); const A = G.communes.filter((c2) => c2.p === q.p), L = A.filter((c2) => A.length < 2 || A.some((o) => o !== c2 && Math.hypot(o.x - c2.x, o.y - c2.y) < 300)); fit([Math.min(...L.map((c2) => c2.x0)), Math.min(...L.map((c2) => c2.y0)), Math.max(...L.map((c2) => c2.x1)), Math.max(...L.map((c2) => c2.y1))]); }
    else if (q.w) { const w = G.byId.get(q.w); open = { p: w.p, c: w }; side(); fit([w.x0, w.y0, w.x1, w.y1]); }
    else if (q.s) { const o = levels().S.find((r) => r.s.id === q.s); sel = { s: o.s }; side(); fit(o.box, 0.4); }
  });
}
/** To a place of the map, as if it had been clicked there. */
export function spot(x, y) { fit([x - 2, y - 2, x + 2, y + 2]); pick(canvas().clientWidth / 2, canvas().clientHeight / 2); }
export async function renderStreets(el) {
  if (host) { el.hidden = false; draw(); return; }
  host = el;
  el.innerHTML = `<div class="lv-head"><h2 class="cs-h3">Phố: mức độ dựng</h2><p class="cs-caption">Trang này và công tắc “Xem mức độ dựng” trong game đọc cùng một tệp, do lệnh tính từ dữ liệu thật; chỉ mức 4 là do bạn bấm duyệt.</p></div>
    <div class="lv-filter" role="group" aria-label="Lọc theo mức"></div>
    <div class="lv-body"><div class="lv-map"><canvas tabindex="0" role="application" aria-label="Bản đồ mức độ dựng: kéo để di chuyển, cuộn để phóng, Enter để xem nơi ở giữa"></canvas>
      <div class="lv-zoom"><button type="button" data-z="1.7" aria-label="Phóng gần">+</button><button type="button" data-z="0.59" aria-label="Lùi xa">−</button><button type="button" data-act="home" aria-label="Cả nước">⌂</button></div><p class="lv-say" aria-live="polite"></p></div>
      <div class="lv-side"><section class="cs-card lv-detail" aria-live="polite"><p class="cs-caption">Đang tải…</p></section><section class="cs-card lv-streets lv-news" hidden></section><section class="cs-card lv-streets"></section><section class="cs-card lv-shares"></section></div></div>`;
  try {
    configure({ fetch: (...a) => fetch(...a), base: new URL("../", document.baseURI).href, search: location.search, host: location.hostname });
    const J = (f) => fetch(`../data/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f}.json: ${r.status}`); return r.json(); });
    const [wards, admin, states] = await Promise.all([J("communes"), J("admin_geo"), J("states")]);
    G = decode(wards); for (const s of states) provName.set(s.abbr, s.name);
    const lines = new Path2D(), land = new Path2D();
    for (const a of admin["34"].arcs) { let x = 0, y = 0; for (let i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; if (i) lines.lineTo(x / admin.q, y / admin.q); else lines.moveTo(x / admin.q, y / admin.q); } }
    for (const c of G.communes) land.addPath(communePath(G, c));
    prov = { lines, land };
    await load(); wire(); side(); fit(FULL); news();
    window.__streets = { levelAtMap, beside, squareState, fit, pick, get view() { return V; }, colour(x, y) { const c = canvas(), d = devicePixelRatio || 1; return [...c.getContext("2d").getImageData(((x - V.x) * V.k + c.clientWidth / 2) * d, ((y - V.y) * V.k + c.clientHeight / 2) * d, 1, 1).data].slice(0, 3); } };
  } catch (e) { host.querySelector(".lv-detail").innerHTML = `<p>${esc(e.message)}</p><p class="cs-caption">Tệp mức độ dựng do lệnh này viết: python -m pipeline street level</p>`; host = null; }
}
