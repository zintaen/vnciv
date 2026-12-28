// "Biển báo và vạch kẻ đường": every sign and marking of QCVN 41:2024 in one place, drawn by the very modules the game uses
// (js/core/signs.js, js/core/markings.js) from data/signs/. Nothing here is a picture of its own, and nothing is written.
import { ROAD, configure as signsFrom, faceOf, loadFaces, loadSigns, outline, plateOf, seeThrough, signCanvas, signDoc, signOf } from "../js/core/signs.js";
import { bounds, configure as marksFrom, drawMark, loadMarks, marks } from "../js/core/markings.js";
import { drawPlateToCanvas, makePlateSpec } from "../js/ext/game/world/plates.js";
import { esc } from "./assets_ui.js";

let host = null, T = null, M = null, N = null, O = null, P = null, // (P: data/law/plates.json)
  ward = new Map(), group = "P", word = "", sel = "P.101", road = ROAD.town, values = {};
const num = (v, d = 0) => v.toLocaleString("vi", { maximumFractionDigits: d }), $ = (q) => host.querySelector(q);
const ROADS = ["Cao tốc, đường đôi ngoài đô thị", "Đường thường ngoài đô thị", "Đường hẹp", "Đường trong đô thị"];
const WARN = { horn: "bóp còi" }, DIR = { left: "rẽ trái", right: "rẽ phải", straight: "đi thẳng", uturn: "quay đầu", anticlockwise: "vòng ngược chiều kim đồng hồ", both: "cả hai phía", begins: "bắt đầu", ends: "kết thúc" };
const DO = { enter: "Cấm đi vào", stop: "dừng", park: "đỗ", faster: "Không chạy nhanh hơn", horn: "Cấm bóp còi", overtake: "Cấm vượt" };
const MUST = { gap_min: "Phải giữ khoảng cách tối thiểu", go: "Phải đi", horn: "Phải bóp còi", one_way: "Đường một chiều", only: "Đường dành riêng", pass: "Phải đi vòng qua chướng ngại vật", roundabout: "Phải đi theo vòng xuyến", slower_not: "Không chạy chậm hơn", stop_check: "Phải dừng để kiểm tra" };
const OVER = { height: "cao", length: "dài", weight: "nặng", width: "rộng" }, UNIT = { t: "tấn" }, list = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);
/** What the machine-readable rule says, in words. */
function say(r, s) {
  const who = list(r.who).map((w) => T.who[w] || w).join(", "), W = list(r.what), d = list(r.dir).map((q) => DIR[q] || q).join(", ");
  const over = r.over ? ` ${OVER[r.over]} quá trị số trên biển${r.unit ? ` (${UNIT[r.unit] || r.unit})` : ""}` : "";
  const till = r.until ? `. Hiệu lực: ${T.until[r.until] || (signOf(r.until) ? `đến biển ${r.until}` : r.until)}` : "", days = r.days ? `, ngày ${r.days === "even" ? "chẵn" : "lẻ"}` : "";
  const A = {
    ban: () => { const turn = W.filter((q) => q in DIR), stop = W.filter((q) => q === "stop" || q === "park"); return `${turn.length ? `Cấm ${turn.map((q) => DIR[q]).join(", ")}` : stop.length ? `Cấm ${stop.map((q) => DO[q]).join(", ")} xe` : DO[W[0]] || W[0]}${who ? `: ${who}` : ""}${over}`; },
    must: () => `${MUST[W[0]] || W[0]}${d ? ` ${d}` : ""}${who ? `: ${who}` : ""}`, end: () => `Hết hiệu lực các biển ${W.join(", ")}`, lane: () => `Làn đường ${W[0] === "only" ? "dành riêng" : "đi theo hướng"}${d ? ` ${d}` : ""}${who ? `: ${who}` : ""}`,
    zone: () => (W[0] === "built_up" ? "Vào khu đông dân cư" : "Vào hầm đường bộ"), endzone: () => (W[0] === "built_up" ? "Hết khu đông dân cư" : "Hết hầm đường bộ"), warn: () => `Báo trước: ${s.name.toLowerCase()}`,
    yield: () => ({ main_road: "Nhường đường cho xe trên đường ưu tiên", oncoming: "Nhường đường cho xe ngược chiều", pedestrian: "Nhường đường cho người đi bộ" })[W[0]], stop: () => `Phải dừng lại${r.then ? `, ${r.then}` : ""}`,
    priority: () => (W[0] === "narrow" ? "Được đi trước trên đoạn hẹp" : "Được ưu tiên qua nơi giao nhau"), endpriority: () => "Hết đoạn đường ưu tiên", place: () => `Nơi: ${s.name.toLowerCase()}`, info: () => (r.modifies ? "Bổ sung ý nghĩa cho biển chính" : `Chỉ dẫn: ${s.name.toLowerCase()}`),
  };
  return `${A[r.act]?.() || r.act}${days}${till}${r.page ? ` (trang ${r.page})` : ""}`;
}
const FIELD = { weight: "Khối lượng", t: "Số tấn", int: "Phần nguyên", dec: "Phần lẻ", m: "Số mét", speed: "Tốc độ", hours: "Giờ", when: "Lúc", line: "Dòng chữ", pct: "Độ dốc", km: "Khoảng cách, lý trình", name: "Tên", name_en: "Tên tiếng Anh", road: "Tên đường", phone: "Số điện thoại", from: "Từ", to: "Đến", distance: "Khoảng cách", axle: "Trục", height: "Chiều cao", after: "Phía sau", before: "Phía trước", route: "Số đường cao tốc", min: "Tốc độ tối thiểu", h: "Cọc H số", frequency: "Tần số" };
const label = (k) => { const [, a, n] = /^(.*?)(\d*)$/.exec(k); return `${FIELD[a] || a}${n ? ` ${n}` : ""}`; };
const pages = (p) => (Array.isArray(p) ? [["danh mục", p[0]], ["ý nghĩa", p[1]], ["hình chế tạo", p[2]]].filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(", ") : p);
const variants = (code) => Object.values(T.signs).find((s) => s.of?.includes(code))?.of || [];
const count = (code) => N.codes[code] || 0;

/** A marking in its own place: alone on asphalt, metres to scale. */
function markCanvas(code, w, h, o = {}) {
  const m = M.marks[code], P = marks(code, m.lines ? { length: 14, speed: o.speed, ...o } : o), b = bounds(P), pad = m.lines ? 0.9 : 0.4, W = b[2] - b[0] + 2 * pad, H = b[3] - b[1] + 2 * pad, s = Math.min(w / W, h / H), q = devicePixelRatio || 1;
  const c = Object.assign(document.createElement("canvas"), { width: w * q, height: h * q }), g = c.getContext("2d"); c.style.width = `${w}px`; c.style.height = `${h}px`;
  g.fillStyle = "#63666a"; g.fillRect(0, 0, c.width, c.height); g.setTransform(s * q, 0, 0, -s * q, (w / 2 - ((b[0] + b[2]) / 2) * s) * q, (h / 2 + ((b[1] + b[3]) / 2) * s) * q); drawMark(g, P); return c;
}
/** A number plate as the game paints it, at `h` px high; `layout`: long, short (cars) or moto. */
function numberPlate(kind, layout, h) {
  const spec = makePlateSpec({ stateAbbr: "HN", kind: layout === "moto" ? "scooter" : "sedan", variant: { business: "taxi", gov: "gov" }[kind] || "", plate: P.kinds[kind] ? kind : "", seed: 24, localOnly: true });
  if (P.stickers[kind]) spec.sticker = kind; if (kind === "rm" && layout === "long") return null; if (kind === "business" && layout === "moto") return null;
  if (kind === "gov" && layout === "moto") spec.scheme = "blue";
  const r = kind === "army" ? { long: 400 / 110, short: 1.4, moto: 1.2 } : { long: 520 / 110, short: 2, moto: 190 / 140 }, q = devicePixelRatio || 1, c = Object.assign(document.createElement("canvas"), { height: Math.round(h * 2 * q), width: Math.round(h * 2 * q * r[layout]) });
  drawPlateToCanvas(c, spec, layout); c.style.height = `${h}px`; c.style.width = `${Math.round(h * r[layout])}px`; return c;
}
/** The sample road: a street of two lanes each way, a crossing, a junction; every kind in its place, the chosen one ringed. */
const PLAN = [ // [code, options, x, y, turn (quarter turns)]
  ["1.3", { length: 24 }, 0, 0], ["1.1", { length: 22, speed: 50 }, 0, 58], ["2.1", { length: 14, speed: 50 }, 3.5, 0], ["2.2", { length: 10 }, 3.5, 14], ["2.1", { length: 24, speed: 50 }, -3.5, 0], ["2.4", { length: 22, speed: 50 }, 3.5, 58], ["2.3", { length: 22 }, -3.5, 58],
  ["3.1a", { length: 24 }, 7.1, 0], ["3.1b", { length: 24 }, -7.1, 0], ["6.1", { length: 22 }, 7.45, 58], ["6.2", { length: 22 }, -7.45, 58], ["7.1", { width: 7 }, 3.6, 24.6], ["7.3", { width: 14.6, length: 4 }, 0, 27], ["7.3", { width: 14.6, length: 4 }, 0, 52.6],
  ["4.4", { width: 14, length: 14 }, 0, 35], ["5.2", { length: 21 }, -3.5, 31.2], ["7.2b", { width: 7 }, 14.4, 45.5, 3], ["1.2", { length: 12 }, 8, 42, 1], ["7.4", { width: 14 }, 10.2, 42, 1],
  ["9.3", { kind: "straight_left" }, 1.75, 17], ["9.3", { kind: "straight_right" }, 5.3, 17], ["9.5c", { width: 3.2 }, -5.3, 72, 2], ["9.6", {}, 5.3, 62], ["7.6", {}, 1.75, 60], ["9.4", { kind: "left", size: "slow" }, 5.3, 68], ["9.2", { length: 12 }, 5.4, 1], ["G2.9", { width: 6.6 }, -3.6, 14], ["9.1", {}, 1.5, 66],
  ["4.1", { width: 2.4, length: 11, opposite: true }, -10.5, 42, 3], ["9.5a", { width: 3.4, size: "slow" }, -14, 38.4, 1], ["7.1", { width: 5.6 }, -9.6, 37.8, 1],
];
function sampleRoad(c) {
  const w = c.clientWidth, h = c.clientHeight, q = devicePixelRatio || 1; c.width = w * q; c.height = h * q; if (!w) return;
  // along the page: the road runs to the right
  const g = c.getContext("2d"), s = Math.min(w / 82, h / 38) * q, X0 = (c.width - 80 * s) / 2, Y0 = c.height / 2;
  g.fillStyle = "#8d9a86"; g.fillRect(0, 0, c.width, c.height); g.setTransform(0, s, s, 0, X0, Y0); // x of the road goes down the page, y to the right
  g.fillStyle = "#b9b4aa"; g.fillRect(-11, -4, 22, 88); g.fillRect(-34, 31, 68, 22); g.fillStyle = "#63666a"; g.fillRect(-7.5, -4, 15, 88); g.fillRect(-34, 34.6, 68, 14.8);
  for (const [code, o, x, y, turn = 0] of PLAN) {
    const P = marks(code, o); g.save(); g.translate(x, y); g.rotate((-turn * Math.PI) / 2); drawMark(g, P);
    if (code === sel) { const b = bounds(P); g.strokeStyle = "#0b63ff"; g.lineWidth = 3 * q / s; g.strokeRect(b[0] - 0.4, b[1] - 0.4, b[2] - b[0] + 0.8, b[3] - b[1] + 0.8); } g.restore();
  }
}

function items() {
  const q = word.trim().toLocaleLowerCase("vi"), hit = (c, s) => !q || c.toLowerCase().includes(q) || s.name.toLocaleLowerCase("vi").includes(q);
  if (group === "mark") return Object.entries(M.marks).filter(([c, m]) => hit(c, m));
  if (group === "plate") return Object.entries({ ...P.kinds, ...P.stickers }).filter(([c, m]) => hit(c, m));
  return Object.entries(T.signs).filter(([c, s]) => !s.todo && !s.of && (q || s.g === group) && hit(c, s)); // (a search looks through every group of signs)
}
function chips() {
  const S = Object.entries(T.signs), n = (g) => S.filter(([, s]) => s.g === g && !s.todo && !s.of).length, todo = S.filter(([, s]) => s.todo).length;
  const C = [...Object.keys(T.groups).filter((g) => n(g)).map((g) => [g, T.groups[g], `${n(g)} mặt biển`]), ["mark", "Vạch kẻ đường", `${Object.keys(M.marks).length} kiểu`], ["plate", "Biển số xe", `${Object.keys(P.kinds).length} loại, ${Object.keys(P.stickers).length} tem`], ["miss", "Còn thiếu", `${num(N.unknown.total)} biển chưa rõ${todo ? `, ${todo} mã chưa vẽ` : ""}`]];
  $(".sg-chips").innerHTML = C.map(([g, a, b]) => `<button type="button" class="lv-chip" data-g="${g}" aria-pressed="${g === group}"><span><b>${esc(a)}</b><small>${esc(b)}</small></span></button>`).join("");
}
function grid() {
  const box = $(".sg-grid"), rd = $(".sg-road"); rd.hidden = group !== "mark"; box.classList.toggle("sg-miss", group === "miss");
  if (group === "miss") { box.innerHTML = missing(); return; }
  const L = items(); $(".sg-say").textContent = L.length ? "" : "Không có biển hay vạch nào khớp với từ đang tìm.";
  box.innerHTML = L.map(([c, s]) => `<button type="button" class="sg-card" data-c="${esc(c)}"${c === sel ? ' aria-current="true"' : ""}><i></i><b>${group === "mark" ? `Vạch ${esc(c)}` : group === "plate" ? esc(s.name) : esc(c)}</b><small>${esc(group === "plate" ? s.colour : s.name)}</small>${group !== "mark" && count(c) ? `<em>${num(count(c))} biển</em>` : ""}</button>`).join("");
  box.querySelectorAll(".sg-card").forEach((b) => { const c = b.dataset.c, q = group === "mark" ? markCanvas(c, 116, 104) : group === "plate" ? numberPlate(c, "short", 54) : signCanvas(c, 208); if (q) { q.setAttribute("aria-hidden", "true"); b.firstChild.append(q); } });
  if (group === "mark") sampleRoad($(".sg-road canvas"));
}
const WHY = { against_map: "Trái với chiều đường trên bản đồ", no_sense: "Hướng nào cũng không hợp", beside: "Của cổng hoặc bãi xe bên đường" };
/** Photographed signs that stand in no street of the game: the traffic could not obey them as the map has the roads. */
function leftOut() {
  const sum = (k) => Object.values(O.codes).reduce((a, c) => a + (c[k] || 0), 0), rows = Object.entries(O.wards).flatMap(([id, L]) => L.map((r) => [id, ...r])).sort((a, b) => b[3] - a[3]), name = (id) => { const w = ward.get(id); return w ? `${w.full || w.n}, ${w.prov}` : id; };
  return `<section class="cs-card"><h3 class="cs-card-title">Biển có mã nhưng chưa dựng được: ${num(sum("out"))} trên ${num(sum("kept") + sum("turned") + sum("out"))}</h3>
    <p class="cs-caption">Đếm trong ${num(O.scenes.length)} khu trung tâm có biển chụp được, chỉ tính biển mà xe phải tuân theo. Nếu dựng những biển này thì xe không còn lối đi theo bản đồ hiện có. Biển có thể mới hơn bản đồ, hoặc có biển phụ (giờ cấm, loại xe được trừ) mà máy chưa đọc. Cần người xem lại ảnh.${sum("turned") ? ` Đã xoay sang hướng hợp lý hơn: ${num(sum("turned"))} biển, vì ảnh không cho biết hướng hoặc hướng đó không hợp.` : ""}</p>
    <table class="cs-table"><thead><tr><th>Phường, xã</th><th>Mã biển</th><th>Lý do</th><th>Số biển</th></tr></thead><tbody>${rows.map(([id, c, y, n]) => `<tr><td>${esc(name(id))}</td><td><b>${esc(c)}</b> ${esc(T.signs[c]?.name || "")}</td><td>${esc(WHY[y] || y)}</td><td>${num(n)}</td></tr>`).join("")}</tbody></table>${O.outside ? `<p class="cs-caption">${num(O.outside)} biển nằm ngoài ranh giới phường, xã.</p>` : ""}</section>`;
}
function missing() {
  const U = N.unknown, W = Object.entries(U.wards).sort((a, b) => b[1] - a[1]), S = Object.entries(T.signs).filter(([, s]) => s.todo);
  return `<section class="cs-card"><h3 class="cs-card-title">Biển thấy trong ảnh nhưng chưa rõ mã: ${num(U.total)} trên ${num(N.total)}</h3>
    <p class="cs-caption">Những biển này không được vẽ trong game và không được đoán hình. Khi đo một đường, người đo phải xem ảnh và ghi mã cho từng biển của đường đó.</p>
    <table class="cs-table"><thead><tr><th>Phường, xã</th><th>Số biển chưa rõ</th></tr></thead><tbody>${W.map(([id, n]) => { const w = ward.get(id); return `<tr><td>${esc(w ? `${w.full || w.n}, ${w.prov}` : id)}</td><td>${num(n)}</td></tr>`; }).join("")}</tbody></table>${U.outside ? `<p class="cs-caption">${num(U.outside)} biển nằm ngoài ranh giới phường, xã (trên cầu, ven bờ).</p>` : ""}</section>
    <section class="cs-card"><h3 class="cs-card-title">Loại của Mapillary chưa ghép được mã</h3><p class="cs-caption">Hình của loại này không trùng với biển nào của Việt Nam, hoặc trùng với nhiều biển.</p>
    <table class="cs-table"><thead><tr><th>Loại</th><th>Số biển</th></tr></thead><tbody>${Object.entries(U.classes).map(([k, [n, name]]) => `<tr><td>${esc(name)}<small class="sg-class">${esc(k)}</small></td><td>${num(n)}</td></tr>`).join("")}</tbody></table></section>
    ${leftOut()}
    ${S.length ? `<section class="cs-card"><h3 class="cs-card-title">Mã chưa vẽ mặt biển: ${S.length}</h3><ul class="sg-todo">${S.map(([c, s]) => `<li><b>${esc(c)}</b> ${esc(s.name)} (trang ${esc(String(s.page[1]))})</li>`).join("")}</ul></section>` : ""}`;
}
/** Front, back and side of a sign with its sizes. */
function views(code) {
  const s = signOf(code), p = plateOf(code, road), front = signCanvas(code, 420, { values: Object.keys(values).length ? values : null }), ring = outline(s, faceOf(code)?.tip || 0), k = 170 / Math.max(p.w, p.h), W = p.w * k, H = p.h * k;
  const cm = (v) => `${num(v * 100, 1)} cm`, clamp = [0.28, 0.72].map((y) => `<rect x="${W * 0.5 - 13}" y="${H * y - 4}" width="26" height="8" rx="2" fill="#8d949b" stroke="#5b626a"/>`).join("");
  const back = seeThrough(s) ? "" : `<figure><svg viewBox="-6 -6 ${W + 12} ${H + 12}" width="${W + 12}" height="${H + 12}" role="img" aria-label="Mặt sau"><polygon points="${ring.map(([x, y]) => `${((1 - x) * W).toFixed(1)},${(y * H).toFixed(1)}`).join(" ")}" fill="#aeb4ba" stroke="#7d848b" stroke-width="2"/><rect x="${W / 2 - 0.04 * k}" y="0" width="${0.08 * k}" height="${H + 6}" fill="#c9cdd1" stroke="#8d949b"/>${clamp}</svg><figcaption>Mặt sau</figcaption></figure>`;
  if (s.d) { // a post is its own body: as deep as the table says, the coloured top all round
    const hue = signDoc().colours, y = (s.head?.[0] || 0) * H, D = (s.d / 100) * k, e = document.createElement("div"); e.className = "sg-views"; front.style.width = `${W}px`; front.style.height = `${H}px`; front.setAttribute("role", "img"); front.setAttribute("aria-label", `Mặt trước ${code}`);
    const f = document.createElement("figure"); f.append(front); f.insertAdjacentHTML("beforeend", `<figcaption>Rộng ${cm(p.w)}, cao ${cm(p.h)}${s.up ? `, mép dưới cách đất ${cm(s.up / 100)}` : ""}</figcaption>`); e.append(f);
    e.insertAdjacentHTML("beforeend", `<figure><svg viewBox="-2 -2 ${D + 4} ${H + 4}" width="${D + 4}" height="${H + 4}" role="img" aria-label="Nhìn ngang"><rect width="${D}" height="${H}" fill="#fff" stroke="#8d949b"/><rect width="${D}" height="${y}" fill="${s.head ? hue[s.head[1]] : "none"}"/></svg><figcaption>Ngang: dày ${cm(s.d / 100)}</figcaption></figure>`); return e;
  }
  const side = `<figure><svg viewBox="-6 -6 34 ${H + 12}" width="34" height="${H + 12}" role="img" aria-label="Nhìn ngang"><rect x="2" y="0" width="3" height="${H}" fill="#8d949b"/><rect x="8" y="0" width="${Math.max(6, 0.08 * k)}" height="${H + 6}" fill="#c9cdd1" stroke="#8d949b"/></svg><figcaption>Ngang</figcaption></figure>`;
  const e = document.createElement("div"); e.className = "sg-views"; const f = document.createElement("figure"); if (front) { front.style.width = `${W}px`; front.style.height = `${H}px`; front.setAttribute("role", "img"); front.setAttribute("aria-label", `Mặt trước biển ${code}`); f.append(front); }
  f.insertAdjacentHTML("beforeend", `<figcaption>Rộng ${cm(p.w)}, cao ${cm(p.h)}</figcaption>`); e.append(f); e.insertAdjacentHTML("beforeend", back + side); return e;
}
function detail() {
  const d = $(".sg-detail"); if (group === "miss") { d.hidden = true; return; } d.hidden = false;
  const row = (k, v) => (v ? `<dt>${k}</dt><dd>${v}</dd>` : "");
  if (group === "mark") {
    const m = M.marks[sel]; if (!m) { d.innerHTML = ""; return; }
    const col = { white: "trắng", yellow: "vàng", black: "đen", red: "đỏ" }, L = (m.lines || []).map((l) => `nét rộng ${l.w} cm${l.wfast ? ` (${l.wfast} cm trên cao tốc)` : ""}${l.dash ? `, sơn ${num(l.dash[0][0] / 100, 1)} đến ${num(l.dash[1][0] / 100, 1)} m, cách ${num(l.dash[0][1] / 100, 1)} đến ${num(l.dash[1][1] / 100, 1)} m` : ", liền"}`);
    d.innerHTML = `<h3 class="cs-card-title">Vạch ${esc(sel)}: ${esc(m.name)}</h3><div class="sg-views"></div><p>${esc(m.text)}</p><dl class="lv-dl">${row("Màu", list(m.colour).map((c) => col[c]).join(", "))}${row("Kích thước", L.join("; ") || (m.size && !Array.isArray(m.size) ? "300, 600 hoặc 900 cm theo tốc độ" : ""))}${row("Nhóm", M.groups[sel[0]] || "Vạch ngang đường")}${row("Trang của tiêu chuẩn", m.page)}${row("Suy ra", m.derived && esc(m.derived))}${row("Ghi chú", m.note && esc(m.note))}</dl>`;
    const v = d.querySelector(".sg-views"); if (m.kinds) for (const kind of m.kinds) v.append(markCanvas(sel, 78, 150, { kind })); else if (m.lines?.some((l) => l.dash)) for (const [t, speed] of [["Đường chậm", 40], ["Đường nhanh", 80]]) { const f = document.createElement("figure"); f.append(markCanvas(sel, 150, 230, { speed })); f.insertAdjacentHTML("beforeend", `<figcaption>${t}</figcaption>`); v.append(f); } else v.append(markCanvas(sel, 310, 230));
    return;
  }
  if (group === "plate") {
    const p = P.kinds[sel] || P.stickers[sel]; if (!p) { d.innerHTML = ""; return; } const [doc, at] = p.src.split(":"), src = P.sources.find((x) => x.id === doc);
    d.innerHTML = `<h3 class="cs-card-title">${esc(p.name)}</h3><div class="sg-views"></div><dl class="lv-dl">${row("Màu", esc(p.colour))}${row("Cỡ", esc(P.sizes[p.size] || ""))}${row("Văn bản", esc(`${src.title}, ${at.replace(/37\.(\d)(\S?)/g, (m, a, b) => `Điều 37 khoản ${a}${b ? ` điểm ${b}` : ""}`).replace(/PL\./g, "phụ lục ")}`))}${row("Ghi chú", esc(p.note || ""))}</dl><p class="cs-caption">${esc(P.numbers)}</p><p class="cs-caption">${esc(P.open)}</p>`;
    for (const [l, name] of [["long", "Biển dài"], ["short", "Biển ngắn"], ["moto", "Xe máy"]]) { const c = numberPlate(sel, l, 62); if (!c) continue; const f = document.createElement("figure"); c.setAttribute("role", "img"); c.setAttribute("aria-label", `${p.name}, ${name.toLowerCase()}`); f.append(c); f.insertAdjacentHTML("beforeend", `<figcaption>${name}</figcaption>`); d.querySelector(".sg-views").append(f); }
    return;
  }
  const s = signOf(sel); if (!s) { d.innerHTML = ""; return; }
  const F = Object.entries(s.fields || {}), alt = variants(sel).filter((c) => c !== sel);
  d.innerHTML = `<h3 class="cs-card-title">${esc(sel)}: ${esc(T.signs[sel].name || s.name)}</h3><div class="sg-slot"></div>
    <label class="sg-row">Cỡ biển <select class="cs-input" data-size="sm" data-road>${ROADS.map((t, i) => (T.zmm[s.z][i] ? `<option value="${i}"${i === road ? " selected" : ""}>${t}</option>` : "")).join("")}</select></label>
    ${F.map(([k, v]) => `<label class="sg-row">${esc(label(k))} <input class="cs-input" data-size="sm" data-field="${esc(k)}" value="${esc(values[k] ?? v)}" maxlength="40"></label>`).join("")}${F.length ? '<p class="cs-caption">Ô trên là phần thay đổi theo từng biển thật; gõ thử để xem, không lưu.</p>' : ""}
    <dl class="lv-dl">${row("Ý nghĩa", (s.rule || []).map((r) => esc(say(r, s))).join("<br>"))}${row("Trong cả nước", `${num(count(sel))} biển thấy trong ảnh`)}${row("Màu", esc(s.colour || ""))}${row("Trang của tiêu chuẩn", esc(pages(s.page) || ""))}${row("Hình khác", alt.map(esc).join(", "))}${row("Ghi chú", s.note && esc(s.note))}</dl>`;
  d.querySelector(".sg-slot").replaceWith(views(sel));
}
const all = () => { chips(); grid(); detail(); };
function wire() {
  host.addEventListener("click", (e) => {
    const g = e.target.closest("[data-g]"), c = e.target.closest("[data-c]");
    if (g) { group = g.dataset.g; word = ""; $("[type=search]").value = ""; sel = items()[0]?.[0] ?? sel; values = {}; all(); $(`[data-g="${group}"]`).focus(); $(".sg-main").scrollTop = 0; }
    else if (c) { sel = c.dataset.c; values = {}; host.querySelectorAll(".sg-card").forEach((b) => (b === c ? b.setAttribute("aria-current", "true") : b.removeAttribute("aria-current"))); detail(); if (group === "mark") sampleRoad($(".sg-road canvas")); }
  });
  host.addEventListener("input", (e) => {
    if (e.target.type === "search") { word = e.target.value; if (group === "miss") { group = "P"; chips(); } grid(); }
    else if (e.target.dataset.field) { values[e.target.dataset.field] = e.target.value; host.querySelector(".sg-views").replaceWith(views(sel)); }
  });
  host.addEventListener("change", (e) => { if (e.target.dataset.road != null) { road = +e.target.value; host.querySelector(".sg-views").replaceWith(views(sel)); } });
  new ResizeObserver(() => { if (group === "mark" && !host.hidden) sampleRoad($(".sg-road canvas")); }).observe($(".sg-road"));
}
export async function renderSigns(el) {
  if (host) { el.hidden = false; return; }
  host = el;
  el.innerHTML = `<div class="lv-head"><h2 class="cs-h3">Biển báo, vạch kẻ đường và biển số xe</h2><p class="cs-caption">Biển và vạch theo QCVN 41:2024/BGTVT, biển số theo Thông tư 79/2024/TT-BCA. Mỗi thứ chỉ có một bản vẽ; bản đồ và game dùng đúng bản này.</p></div>
    <div class="lv-filter sg-chips" role="group" aria-label="Nhóm biển"></div>
    <div class="lv-body"><div class="sg-main"><input type="search" class="cs-input" data-size="sm" placeholder="Tìm theo số hiệu hoặc tên biển" aria-label="Tìm biển hoặc vạch"><p class="sg-say" aria-live="polite">Đang tải…</p>
      <figure class="sg-road" hidden><canvas role="img" aria-label="Đường mẫu với các vạch ở đúng chỗ"></canvas><figcaption class="cs-caption">Đường mẫu, đúng tỉ lệ. Vạch đang chọn có khung xanh.</figcaption></figure><div class="sg-grid"></div></div>
      <div class="lv-side"><section class="cs-card sg-detail" aria-live="polite"></section></div></div>`;
  try {
    const base = new URL("../", document.baseURI).href, J = (f) => fetch(`../data/${f}.json`).then((r) => { if (!r.ok) throw new Error(`${f}.json: ${r.status}`); return r.json(); });
    signsFrom({ base }); marksFrom({ base });
    const [t, m, n, w, st, pl, lo] = await Promise.all([loadSigns(), loadMarks(), J("signs/counts"), J("communes"), J("states"), J("law/plates"), J("signs/left_out")]); T = t; M = m; N = n; P = pl; O = lo;
    const pv = new Map(st.map((s) => [s.abbr, s.name])); for (const c of w.communes) ward.set(String(c.id), { ...c, prov: pv.get(c.p) || c.p });
    await loadFaces(Object.keys(T.signs).filter((c) => !T.signs[c].todo)); wire(); all();
    window.__signs = { get sel() { return sel; }, T, M };
  } catch (e) { $(".sg-say").textContent = `Không tải được bảng biển báo: ${e.message}`; host = null; }
}
