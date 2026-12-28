// The asset manager as somebody who is no graphics person sees it: three pages (Trang chính, Kho, Phố) and one page a
// model. The technical view behind the switch "Kỹ thuật" is the same page with the same data: here a model is opened by the
// very code of that view, and only its picture is hung elsewhere (viewer.stage). The eight steps: docs/MODEL_STANDARD.md,
// read by the server from the model's file (GET /dev-api/standard).
import { getStandard, markOf, reviewOf, saveMark, savePicture, takeModel, SAND } from "./assets_edit.js";
import { esc, showConfirmDialog, showToast } from "./assets_ui.js";

const root = document.documentElement, KEY = "vnciv-assets-tech", $ = (s, h = document) => h.querySelector(s), $$ = (s, h = document) => [...h.querySelectorAll(s)];
const fold = (t) => String(t).normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
const cap = (t) => t.charAt(0).toLocaleUpperCase("vi") + t.slice(1);
const day = (d) => (d ? d.split("-").reverse().join("/") : "");
const STATE = { ok: "Đạt", fix: "Cần sửa", new: "Chưa xem" };
const CLIPS = [["idle", "Đứng"], ["walk", "Đi bộ"], ["run", "Chạy"], ["sit", "Ngồi"], ["talk", "Nói chuyện"], ["ride", "Lái xe máy"], ["jump", "Nhảy"], ["swim", "Bơi"]];
const PAGE = 48, ROUND = 10, SIDES = [["góc trước bên trái", 0.62], ["góc trước bên phải", -0.62], ["bên hông", Math.PI / 2], ["phía trước", 0], ["phía sau", Math.PI], ["góc sau bên trái", Math.PI - 0.62], ["góc sau bên phải", 0.62 - Math.PI]];
/** From which side a photo shows its vehicle, looked up by eye once (a number of SIDES; the others 0). */
const SHOT = { 1: "car_honda_crv car_hyundai_creta car_hyundai_i10 car_kia_morning car_mazda_6 car_mazda_cx5 car_mitsu_xpander car_peugeot_3008 car_suzuki_super_carry car_toyota_corolla_cross car_toyota_hilux car_toyota_innova car_toyota_vios car_vinfast_lux_a20 car_vinfast_vf5 car_vinfast_vf6 car_vinfast_vfe34 honda_vision honda_wave_alpha honda_wave_rs honda_dream_ii suzuki_hayabusa bus_hyundai_universe truck_isuzu_qkr truck_hyundai_porter truck_kia_frontier truck_howo_dump truck_thaco_ollin yamaha_grande", 5: "car_honda_civic car_toyota_camry car_vinfast_vf7", 4: "car_hyundai_accent", 6: "car_mazda_3 car_toyota_fortuner" };
const shot = (id) => +(Object.keys(SHOT).find((k) => SHOT[k].split(" ").includes(id)) || 0);

export function initPlain({ S, viewer, vehiclesStudio, peopleStudio, spriteOf, drawSprite, refs, setTheme, toTech, toPlain }) {
  const main = $("#plain"), on = () => !root.hasAttribute("data-tech");
  let std = { role: "owner", steps: [], classes: {}, models: {}, doing: {}, needs: [] };
  let find = { q: "", cls: "", state: "" }, many = PAGE, queue = [], now = null, seer = null;
  const owner = () => std.role === "owner";
  const load = async () => { try { std = await getStandard(); } catch (e) { console.warn("standard:", e.message); } };

  // --- what is known of a model ---------------------------------------------------------------------------------------------
  const info = (key) => std.models[key];
  /** ok, fix or new. A yes for a file that has changed since is no yes. */
  const state = (key) => { const m = markOf(key); return info(key)?.stale ? "new" : m === "ok" || m === "fix" ? m : "new"; };
  const arch = (key) => S.all.find((a) => a.id === key);
  function ref(key) {
    const [k, id] = key.split("=");
    if (id && k === "veh") return refs.lookup("vehicle", [id]);
    if (id) return refs.lookup("person", [id]);
    const a = arch(key); if (a?.visual?.chars) return refs.lookup("person", [a.visual.chars, a.id]); return a ? refs.lookup(a.domain, [a.visual?.model, a.id]) : refs.lookup("prop", [key]);
  }
  const fresh = (k) => info(k).stale || !!reviewOf(k)?.sent, far = (k) => info(k).seen + (info(k).cls === "effect" ? 20 : 0);
  /** The models that wait for a look: sent or changed since the last one first, then those met most often in the game, a kind in turn. */
  const waiting = () => Object.keys(std.models).filter((k) => state(k) === "new" && !std.doing[k]).sort((a, b) => fresh(b) - fresh(a) || far(a) - far(b));
  /** Today's short round, the same all day: [key]. more: ten others once it is done. */
  function round(more) {
    const at = `vnciv-assets-round${SAND ? "-try" : ""}`, today = new Date().toDateString(); let r = null;
    try { r = JSON.parse(localStorage.getItem(at)); } catch {}
    if (more || r?.day !== today || !r.keys.every(info)) { r = { day: today, keys: waiting().slice(0, ROUND) }; try { localStorage.setItem(at, JSON.stringify(r)); } catch {} }
    return r.keys;
  }
  const byDay = (keys) => keys.sort((a, b) => (reviewOf(b)?.date || "").localeCompare(reviewOf(a)?.date || ""));
  const ready = (key) => info(key).steps.slice(0, 7).every((s) => s.ok !== false);

  // --- pictures: made from the model itself (viewer.portrait, tools/model_pictures.py), and until there is one the side of its
  // sheet of six views, cut close, or the small picture of the map ----------------------------------------------------------------
  const made = (key) => `/dev-api/thumb?id=${encodeURIComponent(key)}`;
  const sheets = new Map();
  const sheet = (url) => { if (!sheets.has(url)) { sheets.set(url, new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = url; })); if (sheets.size > 160) sheets.delete(sheets.keys().next().value); } return sheets.get(url); };
  async function draw(cv) {
    const key = cv.dataset.pic, own = info(key)?.pic && (await sheet(made(key)));
    if (own) { cv.width = own.width; cv.height = own.height; cv.getContext("2d").drawImage(own, 0, 0); return; }
    const r = ref(key), im = r.studioUrl && (await sheet(r.studioUrl)), g = cv.getContext("2d", { willReadFrequently: true });
    const W = (cv.width = Math.round(cv.clientWidth * Math.min(2, devicePixelRatio)) || 400), H = (cv.height = Math.round(cv.clientHeight * Math.min(2, devicePixelRatio)) || 300);
    if (!im) { const a = arch(key), name = a ? spriteOf(a) : key.startsWith("char=") ? `char_${key.slice(5)}` : null; const s = Object.assign(document.createElement("canvas"), { width: 120, height: Math.round((120 * H) / W) });
      if (await drawSprite(s, name, true)) { g.imageSmoothingQuality = "high"; g.drawImage(s, 0, 0, W, H); } return; }
    const c = im.width / 3, h = Math.round(c * 0.875), side = ["vehicle", "animal"].includes(info(key)?.cls) ? 2 : 0, n = 100, t = document.createElement("canvas");
    t.width = n; t.height = Math.round(n * 0.875);
    const q = t.getContext("2d", { willReadFrequently: true }); q.drawImage(im, side * c + 2, 2, c - 4, h - 4, 0, 0, t.width, t.height);
    const d = q.getImageData(0, 0, t.width, t.height).data; let x0 = n, y0 = n, x1 = 0, y1 = 0;
    for (let y = 0; y < t.height; y++) for (let x = 0; x < n; x++) { const i = (y * n + x) * 4; if (Math.abs(d[i] - d[0]) + Math.abs(d[i + 1] - d[1]) + Math.abs(d[i + 2] - d[2]) > 30) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } }
    if (x1 < x0) { x0 = y0 = 0; x1 = n - 1; y1 = t.height - 1; }
    const u = (c - 4) / n, sx = side * c + 2 + Math.max(0, x0 - 1) * u, sy = 2 + Math.max(0, y0 - 1) * u, sw = Math.min(n, x1 + 2) * u - Math.max(0, x0 - 1) * u, sh = Math.min(t.height, y1 + 2) * u - Math.max(0, y0 - 1) * u, k = Math.min((W * 0.84) / sw, (H * 0.84) / sh);
    g.fillStyle = `rgb(${d[0]},${d[1]},${d[2]})`; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = "high";
    g.drawImage(im, sx, sy, sw, sh, (W - sw * k) / 2, (H - sh * k) / 2, sw * k, sh * k);
  }
  const pictures = (host) => { seer ||= new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { seer.unobserve(e.target); draw(e.target); } }, { rootMargin: "300px" }); for (const c of $$("canvas[data-pic]", host)) seer.observe(c); };
  const pill = (key) => { const s = state(key); return `<span class="pl-pill" data-state="${s}">${STATE[s]}</span>`; };
  const card = (key, note = "") => `<a class="pl-card" href="#${esc(encodeURIComponent(key))}"><canvas data-pic="${esc(key)}" aria-hidden="true"></canvas><span class="pl-card-text"><b>${esc(cap(info(key).name))}</b>${note ? `<small>${esc(note)}</small>` : ""}</span>${pill(key)}</a>`;

  // --- pages -----------------------------------------------------------------------------------------------------------------
  function leave() {
    const s = $("#view-streets"); if (s.parentNode === main) { s.hidden = true; $("#studio-main").append(s); }
    if (now) { viewer.showStreet(false); viewer.showPins([]); viewer.cv3.onclick = null; now.stop?.abort(); now = null; }
    viewer.stage = null; viewer.plainGround(false);
  }
  function show(name, title, html) {
    leave(); main.className = `pl-main pl-${name}`; main.innerHTML = html; main.scrollTop = 0; document.title = title === "Kho mẫu" ? title : `${title} · Kho mẫu`;
    for (const a of $$(".pl-nav a")) if (a.dataset.page === (name === "model" ? "kho" : name)) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    pictures(main);
  }
  const row = (title, keys, note, empty, all = "") => `<section class="pl-row"><h2>${title}${all && keys.length > 4 ? ` <a href="#kho" data-all="${all}">Xem tất cả ${keys.length}</a>` : ""}</h2>${keys.length ? `<div class="pl-cards">${keys.slice(0, 4).map((k) => card(k, note(k))).join("")}</div>` : `<p class="pl-none">${empty}</p>`}</section>`;

  function home() {
    const all = Object.keys(std.models), n = (s) => all.filter((k) => state(k) === s).length, doing = Object.keys(std.doing).filter(info), fix = byDay(all.filter((k) => state(k) === "fix" && !std.doing[k]));
    const wait = waiting(), done = byDay(all.filter((k) => reviewOf(k)?.sent || (markOf(k) === "ok" && !info(k).stale)));
    const today = owner() ? round() : [], left = today.filter((k) => state(k) === "new"), big = owner() ? left : [...fix, ...wait]; queue = big;
    const noted = owner() ? byDay(all.filter((k) => markOf(k) === "fix" || (reviewOf(k)?.fault || reviewOf(k)?.notes) && fresh(k))) : [];
    const title = owner() ? "Đang chờ anh xem" : "Đang cần người làm", since = (k) => `Từ ngày ${day(std.doing[k].since)}`;
    show("home", "Kho mẫu", `
      <header class="pl-head"><h1>${title}</h1><p>${owner() ? today.length ? `${today.length} mẫu hôm nay${left.length < today.length ? `, đã xem ${today.length - left.length}` : ""}` : "" : `${std.needs.length + fix.length} mẫu còn thiếu hoặc cần sửa. Chọn một mẫu để nhận làm.`}</p></header>
      ${std.needs.length ? `<ul class="pl-needs">${std.needs.map((x) => `<li><b>${esc(x.id)}</b> ${esc(x.why)}</li>`).join("")}</ul>` : ""}
      ${big.length ? `<section class="pl-hero"><a class="pl-first" href="#${esc(encodeURIComponent(big[0]))}"><canvas data-pic="${esc(big[0])}" aria-hidden="true"></canvas><span><b>${esc(cap(info(big[0]).name))}</b><i class="pl-go">${owner() ? "Xem mẫu này" : "Mở mẫu này"}</i></span></a>
        <div class="pl-cards">${big.slice(1, 5).map((k) => card(k)).join("")}</div></section>` : `<section class="pl-done"><p>${today.length ? `Xong ${today.length} mẫu hôm nay.` : "Không còn mẫu nào chờ xem."}</p>${wait.length ? '<button type="button" class="pl-big" id="pl-ten">Xem thêm 10 mẫu</button>' : ""}</section>`}
      ${noted.length ? row("Anh đã ghi cần sửa", noted, fate, "", "fix") : ""}
      ${row("Đang làm", doing, since, "Hiện chưa có mẫu nào đang được làm.")}
      ${row("Vừa xong", done, (k) => `${reviewOf(k).sent && markOf(k) !== "ok" ? "Gửi" : "Đạt"} ngày ${day(reviewOf(k).date)}`, "Chưa có mẫu nào xong.")}`);
    for (const a of $$("[data-all]", main)) a.onclick = () => { find = { q: "", cls: "", state: a.dataset.all }; };
    if ($("#pl-ten")) $("#pl-ten").onclick = () => { round(true); home(); };
  }
  /** What became of a note. */
  const fate = (k) => (std.doing[k] ? "Thợ đang sửa" : markOf(k) === "fix" && !fresh(k) ? "Chờ thợ sửa" : fresh(k) ? "Đã sửa, chờ anh xem lại" : "Chờ anh xem");

  function hits() {
    const q = fold(find.q.trim()).split(/\s+/);
    return Object.keys(std.models).filter((k) => (!find.cls || info(k).cls === find.cls) && (!find.state || state(k) === find.state) && q.every((w) => fold(`${info(k).name} ${k}`).includes(w)))
      .sort((a, b) => far(a) - far(b));
  }
  function kho() {
    const chips = (name, label, list) => `<div class="pl-chips" role="group" aria-label="${label}">${list.map(([v, t]) => `<button type="button" data-${name}="${v}" aria-pressed="${find[name] === v}">${t}</button>`).join("")}</div>`;
    show("kho", "Kho", `
      <header class="pl-head"><h1>Kho</h1><input id="pl-q" type="search" placeholder="Tìm theo tên, gõ không dấu cũng được" aria-label="Tìm mẫu" value="${esc(find.q)}"></header>
      ${chips("cls", "Loại", [["", "Tất cả"], ...Object.entries(std.classes)])}
      ${chips("state", "Đã duyệt chưa", [["", "Mọi mẫu"], ["ok", STATE.ok], ["fix", STATE.fix], ["new", STATE.new]])}
      <p class="pl-count" role="status"></p><div class="pl-cards pl-all"></div><button type="button" class="pl-quiet pl-more">Xem thêm</button>
      ${std.makers?.length ? `<details class="pl-makers"><summary>Mẫu được làm từ đâu</summary><div><table><thead><tr><th>Nguồn</th><th>Giấy phép</th><th>Ghi chú</th></tr></thead><tbody>${std.makers.map((w) => `<tr><td>${/^https:/.test(w.link) ? `<a href="${esc(w.link)}" target="_blank" rel="noopener">${esc(w.name)}</a>` : esc(w.name)}</td><td>${esc(w.licence)}</td><td>${esc(w.why)}</td></tr>`).join("")}</tbody></table></div></details>` : ""}`);
    const list = () => {
      const all = (queue = hits());
      $(".pl-count", main).textContent = all.length ? `${all.length} mẫu, hay gặp nhất đứng trước` : "Không có mẫu nào khớp. Thử bỏ bớt điều kiện.";
      $(".pl-all", main).innerHTML = all.slice(0, many).map((k) => card(k)).join(""); $(".pl-more", main).hidden = all.length <= many; pictures(main);
    };
    $("#pl-q").oninput = (e) => { find.q = e.target.value; many = PAGE; list(); };
    for (const b of $$(".pl-chips button", main)) b.onclick = () => { const k = "cls" in b.dataset ? "cls" : "state"; find[k] = b.dataset[k]; many = PAGE; for (const x of $$(`[data-${k}]`, main)) x.setAttribute("aria-pressed", String(x === b)); list(); };
    $(".pl-more", main).onclick = () => { const n = many; many += PAGE; list(); $$(".pl-all a", main)[n]?.focus(); };
    list();
  }
  function pho() {
    show("pho", "Phố", '<header class="pl-head"><h1>Phố</h1><p>Mỗi nơi đã được dựng tới đâu</p></header>');
    const s = $("#view-streets"); main.append(s); s.hidden = false; import("./assets_streets.js").then((m) => m.renderStreets(s));
  }

  // --- one model -------------------------------------------------------------------------------------------------------------
  /** Draws the page of a model and hangs the picture there; false: no such model. */
  function model(raw) {
    const a = arch(raw), key = a?.visual?.chars ? `char=${a.visual.chars}` : raw; // (a figure is one model, by whichever name it is asked for)
    if (!info(key)) { page("home"); return false; }
    if (now?.raw === raw) return true;
    if (!queue.includes(key)) queue = waiting();
    const m = info(key), r = ref(key), wiki = r.realKind === "wiki" && r.realUrl, real = wiki && r.covered && wiki, pic = real || r.targetUrl || (!wiki && r.realUrl) || "";
    const said = real ? (m.cls === "vehicle" ? "Ảnh thật, chưa rõ có đúng đời của mẫu" : "Ảnh thật") : r.targetUrl ? "Hình mẫu, vẽ theo xe thật" : pic ? "Hình mẫu theo nhóm nghề" : "";
    show("model", cap(m.name), `
      <div class="pl-stage"><p class="pl-hint" role="status">Đang mở mẫu…</p><i class="pl-aim" aria-hidden="true"></i><figure class="pl-photo" hidden></figure></div>
      <div class="pl-tries" role="group" aria-label="Thử trên mẫu"></div>
      <aside class="pl-side">
        <header><a class="pl-back" href="#kho">← Kho</a><h1>${esc(cap(m.name))}</h1><p>${esc(std.classes[m.cls] || "")} ${pill(key)}</p></header>
        ${pic ? `<button type="button" class="pl-ref"><img src="${esc(pic)}" alt="${said}: ${esc(m.name)}"><span>${said}. Bấm để đặt cạnh mẫu.</span></button>` : '<p class="pl-none">Chưa có ảnh thật dùng được để so.</p>'}
        <section class="pl-steps"></section>
        <section class="pl-said"></section>
        <footer class="pl-verdict"></footer>
      </aside>`);
    now = { key, raw, side: real ? shot(key.slice(4)) : 0, notes: structuredClone(reviewOf(key)?.notes || []), aim: false, tried: false };
    viewer.stage = $(".pl-stage", main); viewer.stage.prepend(viewer.cv3); viewer.plainGround(true);
    viewer.cv3.setAttribute("aria-label", `Mẫu ${m.name}. Mũi tên để xoay, dấu cộng và trừ để phóng.`);
    if (pic) { now.pic = [pic, said]; $(".pl-ref", main).onclick = () => compare(!now.beside); }
    steps(); said_(); verdict();
    return true;
  }
  /** The model is in the picture: what can be tried with it. */
  function shown(raw) {
    if (now?.raw !== raw) return;
    const key = now.key, veh = key.startsWith("veh="), man = key.startsWith("char="), a = arch(key), err = man || veh ? $(`#${veh ? "veh" : "people"}-workspace .studio-viewport-overlay`)?.textContent.includes("Lỗi") : false;
    viewer.setOption("showRuler", false); viewer.setOption("light", "day"); viewer.setOption("animPaused", false); viewer.setOption("animSpeed", 1);
    if (veh) { viewer.setOption("showBounds", false); for (const t of vehiclesStudio.tryouts()) t.set(false); }
    now.tries = [{ id: "street", label: "Đặt trên phố cạnh người", set: (v) => viewer.showStreet(v, veh || (info(key).cls === "vehicle" && a?.domain === "vehicle")) }, { id: "night", label: "Ban đêm", set: (v) => viewer.setOption("light", v ? "night" : "day") },
      ...(veh ? vehiclesStudio.tryouts() : []), ...(a?.visual?.model && viewer.strikes(a.visual.model) ? [{ id: "strike", label: "Xô đổ", once: true, set: () => viewer.strike(a.visual.model) }] : [])];
    const has = S.chars?.clips || {}, clips = man ? CLIPS.filter(([c]) => has[c]) : [];
    $(".pl-tries", main).innerHTML = (clips.length ? `<span class="pl-chips">${clips.map(([c, t], i) => `<button type="button" data-clip="${c}" aria-pressed="${!i}">${t}</button>`).join("")}</span>` : "")
      + now.tries.map((t, i) => `<button type="button" data-try="${i}" ${t.once ? "" : 'aria-pressed="false"'}>${esc(t.label)}</button>`).join("");
    for (const b of $$("[data-try]", main)) b.onclick = () => { const t = now.tries[+b.dataset.try]; if (t.once) return t.set(true); const v = b.getAttribute("aria-pressed") !== "true"; b.setAttribute("aria-pressed", String(v)); t.set(v); };
    for (const b of $$("[data-clip]", main)) b.onclick = () => { for (const x of $$("[data-clip]", main)) x.setAttribute("aria-pressed", String(x === b)); play(b.dataset.clip); };
    const play = raw === key ? peopleStudio.play : viewer.playClip; // (opened as a catalog entry the technical view shows it itself)
    if (man) play("idle");
    const none = !a?.visual?.model && !veh && !man;
    hint(err || none ? "Chưa có mẫu để xem." : "Kéo để xoay, cuộn để phóng");
    viewer.showPins(now.notes); now.open = true;
    viewer.fit(); if (now.beside) compare(true);
    if (now.aim) aim(true);
    if (!info(key).pic && !none && !err) picture(key);
  }
  /** Keeps the picture of the model that is shown, for the library. */
  async function picture(key) {
    try { const b = await viewer.portrait(); if (b && b.size < 200000) { await savePicture(key, b); info(key).pic = true; } } catch (e) { console.warn("picture:", e.message); }
  }
  /** The photo and the model side by side, as large as each other, the model from the side that is picked. */
  function compare(v, side = now.side || 0) {
    const f = $(".pl-photo", main); now.beside = v; now.side = side; f.hidden = !v; $(".pl-stage", main).toggleAttribute("data-beside", v); $(".pl-ref", main).setAttribute("aria-pressed", String(v));
    if (v) { f.innerHTML = `<img src="${esc(now.pic[0])}" alt="${esc(now.pic[1])}"><button type="button" class="pl-turn">Mẫu nhìn từ ${SIDES[side][0]}. Đổi phía</button>`; $(".pl-turn", f).onclick = () => { compare(true, (side + 1) % SIDES.length); $(".pl-turn", main).focus(); }; }
    if (now.open) viewer.fit(undefined, v ? 1.15 : 0.98, undefined, v ? SIDES[side][1] : 0.62);
  }
  const hint = (t) => { const h = $(".pl-hint", main); if (h) h.textContent = t; };

  function steps() {
    const L = info(now.key).steps, name = (s) => std.steps[s.n - 1], miss = L.filter((s) => s.ok === false), how = (s) => (s.ok ? "xong" : s.ok === null ? "mẫu này không cần" : "còn thiếu"), box = $(".pl-steps", main);
    const rest = miss.length ? `Còn thiếu: ${miss.map((s) => name(s).toLowerCase()).join("; ")}.` : "Đủ các bước.";
    box.innerHTML = `<h2>Các bước làm mẫu</h2><div class="pl-bar">${L.map((s) => `<button type="button" data-step="${s.n}" data-ok="${s.ok}" aria-label="Bước ${s.n}, ${esc(name(s))}: ${how(s)}"></button>`).join("")}</div>
      <p class="pl-step-name">${esc(rest)}</p><details><summary>Xem từng bước</summary><ol>${L.map((s) => `<li><b>${esc(name(s))}</b> ${s.ok ? "Xong." : esc(s.why)}</li>`).join("")}</ol></details>`;
    for (const b of $$("[data-step]", box)) {
      const s = L[+b.dataset.step - 1], say = (t) => { $(".pl-step-name", box).textContent = t; };
      b.onmouseenter = b.onfocus = () => say(`${s.n}. ${name(s)}: ${how(s)}.`); b.onmouseleave = b.onblur = () => say(rest); b.onclick = () => { $("details", box).open = true; };
    }
  }
  function said_() {
    const r = reviewOf(now.key), old = r?.fault, box = $(".pl-said", main);
    if (now.aim) return;
    box.innerHTML = old || now.notes.length ? `<h2>Ghi chú ngày ${day(r.date)}</h2><p><b>${fate(now.key)}</b></p>${old ? `<p>${esc(old)}</p>` : ""}${now.notes.length ? `<ol>${now.notes.map((n) => `<li>${esc(n.text)}</li>`).join("")}</ol>` : ""}` : "";
  }
  function verdict() {
    const f = $(".pl-verdict", main), k = now.key, mine = !!std.doing[k], own = owner();
    f.innerHTML = now.aim ? '<button type="button" class="pl-big" data-do="save">Lưu chỗ cần sửa</button><button type="button" class="pl-quiet" data-do="stop">Thôi, không ghi</button>'
      : own ? '<button type="button" class="pl-big" data-tone="ok" data-do="ok">Đạt</button><button type="button" class="pl-big" data-tone="fix" data-do="fix">Cần sửa</button>'
      : mine ? `<button type="button" class="pl-big" data-do="send" ${ready(k) ? "" : "disabled"}>Gửi chủ dự án xem</button><button type="button" class="pl-quiet" data-do="drop">Thôi không làm</button>${ready(k) ? "" : "<small>Gửi được khi bảy bước đầu đã xong.</small>"}`
      : '<button type="button" class="pl-big" data-do="take">Nhận làm mẫu này</button><button type="button" class="pl-quiet" data-do="fix">Chỉ chỗ cần sửa</button>';
    for (const b of $$("[data-do]", f)) b.onclick = () => act[b.dataset.do]().catch((e) => showToast({ title: "Chưa lưu được", description: e.message, tone: "danger" }));
  }
  async function put(m, title) {
    const key = now.key, i = queue.indexOf(key), next = queue.slice(i + 1).find((k) => k !== key), was = structuredClone(reviewOf(key));
    await saveMark(key, m); await load();
    showToast({ title, description: SAND ? "Đang xem thử: dự án không đổi." : "", tone: "success", actionLabel: "Hoàn tác", onAction: async () => { await saveMark(key, was || null); await load(); if (now?.key === key) now = null; if (decodeURIComponent(location.hash.slice(1)) === key) toPlain(); else location.hash = encodeURIComponent(key); } });
    if (next) location.hash = encodeURIComponent(next); else location.hash = "home";
  }
  const work = async (what, text) => { std.doing = await takeModel(now.key, what); if (text) showToast({ title: text[0], description: text[1], tone: "success", timeout: 12000 }); verdict(); };
  const act = {
    ok: async () => {
      if (viewer.turned() >= 8) return put({ mark: "ok", turned: 8 }, "Đã đánh dấu: Đạt");
      showConfirmDialog({ title: "Anh chưa xem đủ các phía", description: "Mẫu mới được xoay một phần. Xoay hết một vòng để thấy cả mặt sau, hoặc đánh dấu đạt luôn.", confirmLabel: "Vẫn đạt", cancelLabel: "Xem tiếp", tone: "primary",
        onConfirm: () => put({ mark: "ok", turned: viewer.turned() }, "Đã đánh dấu: Đạt").catch((e) => showToast({ title: "Chưa lưu được", description: e.message, tone: "danger" })) });
    },
    fix: async () => { now.aim = true; aim(true); verdict(); },
    stop: async () => { now.aim = false; now.notes = structuredClone(reviewOf(now.key)?.notes || []); aim(false); verdict(); said_(); },
    save: async () => {
      const notes = now.notes.map((n) => ({ ...n, text: n.text.trim() })).filter((n) => n.text), fault = $("#pl-fault").value.trim();
      if (now.notes.length > notes.length) { $$(".pl-said textarea[data-note]", main).find((t) => !t.value.trim())?.focus(); hint("Còn một chỗ chưa ghi cần sửa gì"); return; }
      if (!notes.length && !fault) { hint("Bấm vào chỗ sai trên mẫu trước"); viewer.cv3.focus(); return; }
      await put({ mark: "fix", notes, fault, turned: viewer.turned() }, "Đã ghi, thợ sẽ sửa đúng chỗ này");
    },
    take: () => work("take", ["Đã nhận làm", "Mới ghi trên máy này. Hãy nhờ trợ lý mở yêu cầu nháp trên GitHub để người khác biết."]),
    drop: () => work("drop"),
    send: () => work("send", ["Đã ghi là chờ chủ dự án xem", "Hãy nhờ trợ lý gửi yêu cầu trên GitHub; chủ dự án sẽ xem và quyết định."]),
  };
  function aim(v) {
    const cv = viewer.cv3, stage = $(".pl-stage", main); now.stop?.abort(); viewer.setOption("animPaused", v); stage.toggleAttribute("data-aim", v);
    if (!v) { cv.onclick = null; hint("Kéo để xoay, cuộn để phóng"); viewer.showPins(now.notes); return; }
    if (now.open) { for (const b of $$("[data-try][aria-pressed=true]", main)) b.click(); } // (spots are taken on the model at rest: all shut)
    hint("Bấm vào chỗ sai trên mẫu"); notes();
    let from = null; cv.addEventListener("pointerdown", (e) => { from = [e.clientX, e.clientY]; }, { signal: (now.stop = new AbortController()).signal });
    const add = (x, y) => {
      if (now.notes.length >= 20) return hint("Tối đa 20 chỗ cho một mẫu");
      const p = viewer.pick(x, y); if (!p) return hint("Chỗ đó ở ngoài mẫu, bấm lên mẫu nhé");
      now.notes.push({ ...p, text: "" }); viewer.showPins(now.notes); hint("Ghi cần sửa gì ở ô bên phải, hoặc bấm thêm chỗ khác"); notes(); $$("[data-note]", main).at(-1).focus();
    };
    cv.onclick = (e) => { if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) < 5) add(e.clientX, e.clientY); };
    cv.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }, { signal: now.stop.signal });
  }
  function notes() {
    const box = $(".pl-said", main), fault = $("#pl-fault")?.value ?? reviewOf(now.key)?.fault ?? "";
    box.innerHTML = `<h2>Cần sửa gì?</h2>${now.notes.map((n, i) => `<div class="pl-note"><b>${i + 1}</b><textarea data-note="${i}" rows="2" maxlength="500" aria-label="Chỗ số ${i + 1} cần sửa gì" placeholder="Ví dụ: tay lái bị cong">${esc(n.text)}</textarea><button type="button" class="pl-quiet" data-cut="${i}" aria-label="Bỏ chỗ số ${i + 1}">Bỏ</button></div>`).join("")}
      <label for="pl-fault">Nhận xét chung</label><textarea id="pl-fault" rows="2" maxlength="2000">${esc(fault)}</textarea>`;
    for (const t of $$("[data-note]", box)) t.oninput = () => { now.notes[+t.dataset.note].text = t.value; };
    for (const b of $$("[data-cut]", box)) b.onclick = () => { now.notes.splice(+b.dataset.cut, 1); viewer.showPins(now.notes); notes(); };
  }

  // --- the frame: pages, the switch, light and dark ---------------------------------------------------------------------------
  function page(name) { ({ home, kho, pho })[name](); }
  function sync() {
    for (const b of $$("[data-tech-switch]")) b.setAttribute("aria-checked", String(!on()));
    const dark = root.dataset.theme === "dark" || (root.dataset.theme === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
    $("#pl-theme").textContent = dark ? "Nền sáng" : "Nền tối"; $("#pl-theme").onclick = () => { setTheme(dark ? "light" : "dark"); sync(); };
  }
  for (const b of $$("[data-tech-switch]")) b.onclick = () => {
    const tech = on(); root.toggleAttribute("data-tech", tech); try { localStorage.setItem(KEY, tech ? "1" : "0"); } catch {}
    sync(); if (tech) { leave(); main.innerHTML = ""; toTech(); } else toPlain();
    $$("[data-tech-switch]").find((x) => x.offsetParent)?.focus();
  };
  $("[data-sandbox]").hidden = !SAND; sync();
  return { on, load, page, model, shown, picture, forget: () => { for (const m of Object.values(std.models)) m.pic = false; }, missing: () => Object.keys(std.models).filter((k) => !info(k).pic), state: () => ({ now: now && { ...now }, role: std.role, turned: viewer.turned() }) };
}
