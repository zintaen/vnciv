// "Danh mục": every street and every model with how far it is, to look up, to take on, or to say what is missing. One module for HQ (web/dev/assets_plain.js)
// and the page danh-muc.html; the files: data/catalogue/ (pipeline/catalogue.py, which says what stands in them). It reads only; what is wanted goes to GitHub.
import { LEVELS, WAIT } from "./core/level_table.js";
import { lonLatToMap } from "./core/util.js";
import { REPO_URL } from "./app/brand.js";

const M = 200, PAGE = 100; // m a map unit; rows shown at once
const BEGUN = { 2: 1, 3: 1, 4: 1 };
const MODEL = { none: ["Chưa làm", LEVELS[0].color], redo: ["Cần làm lại", "#7d6a99"], look: ["Có trong game, chưa xem", LEVELS[1].color], fix: ["Cần sửa", "#a5342c"], ok: ["Đạt", LEVELS[4].color] };
const STREET = Object.fromEntries([...LEVELS, WAIT].map((l) => { const s = l === WAIT ? 5 : l.id, low = l.short_vi.toLowerCase(); return [s, [BEGUN[s] ? l.short_vi : l === WAIT ? "Chưa làm, đã có dữ liệu nhà" : s ? "Chưa làm, mới có khối nhà thô" : `Chưa làm, ${low}`, BEGUN[s] ? l.color : LEVELS[0].color]]; }));
STREET.fix = MODEL.fix;
const TAKEN = ["Đã có người nhận", "#7a4fc0"];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const plain = (s) => s.toLowerCase().replace(/đ/g, "d").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const n = (v) => v.toLocaleString("vi"), day = (d) => d.split("-").reverse().map(Number).join("/");
const metres = (m) => (m >= 1000 ? `${(m / 1000).toLocaleString("vi", { maximumFractionDigits: 1 })} km` : `${n(m)} m`);
const folder = (key) => key.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""); // as pipeline/model_claim.py names it
const safe = (s) => s.replace(/["'`$\\!]/g, ""); // (goes into a command line)

/** The issue form with what is known filled in. */
export const report = (kind, name = "", where = "") => `${REPO_URL}/issues/new?${new URLSearchParams({ template: "missing_item.yml", kind, name, where })}`;
/** What somebody gives their own agent to take a thing on. */
export const claimLine = (r) => (r.p ? `BUILD: nhận dựng đường "${safe(r.name)}", ${safe(r.where)}` : `python3 -m pipeline.model_claim ${/^[\w.=]+$/.test(r.key) ? r.key : folder(r.key)} ${r.state === "none" ? `--vi "${safe(r.name)}" --kind LOAI` : '--better "ghi điều sẽ làm tốt hơn"'}`);

/** Streets of one province file → rows {name, where, m, x, y, state, until}. S: state.json. */
export function streetRows(doc, S, p) {
  const at = (list) => list.map(([name, ll, ...r]) => [plain(name), lonLatToMap(...ll), r]);
  const seen = at(S.measured.map(([name, l, ll, fix]) => [name, ll, l, fix])), held = Object.values(S.street).flatMap(([until, names, ll]) => at(names.map((name) => [name, ll, until])));
  const near = (list, r, far) => list.find(([name, [x, y]]) => name === r.key && Math.hypot(x - r.x, y - r.y) * M < far);
  return doc.communes.flatMap(([id, c, cx, cy, , rows]) => rows.map(([name, m, dx, dy, l = 1]) => {
    const r = { p, c: id, name, where: `${c}, ${p[1]}`, m, x: cx + dx / 20, y: cy + dy / 20, state: l, key: plain(name) };
    const s = near(seen, r, 1000), h = near(held, r, 3000);
    if (s) r.state = s[2][1] ? "fix" : s[2][0];
    if (h && !BEGUN[r.state] && h[2][0] >= today()) r.until = h[2][0];
    return r;
  })).concat(S.measured.filter((s) => s[4] === p[0] && s[5]).map(([name, l, ll, fix, , c, m]) => { const [x, y] = lonLatToMap(...ll); return { p, name, where: `${c}, ${p[1]}`, m, x, y, state: fix ? "fix" : l, key: plain(name) }; })); // (measured, and nameless on the map)
}
/** Streets by state, in one province or all: only what somebody measured; everything else is not begun. */
export const measured = (S, p) => S.measured.filter((s) => !p || s[4] === p).reduce((a, [, l, , fix]) => { const k = fix ? "fix" : l; a[k] = (a[k] || 0) + 1; return a; }, {});
const tally = (T, W) => Object.keys(W).filter((k) => T[k]).map((k) => `${n(T[k])} ${W[k][0].toLowerCase().replace("có trong game, ", "")}`).join(", ");
const today = () => new Date().toLocaleDateString("sv");

const F = { what: "s", place: "", q: "", state: "" }; // what is looked for: kept while the reader is elsewhere in HQ
/** Draws the catalogue into el. base: where data/catalogue/ lies; hq: {has(key), model(key), street(row)} where the reader can open things, and
 * tell(text, words): true where one writes to the agent in HQ itself; words: what stands in the box already. address: {read(), write(text, a step for the browser's way back)}. */
export async function renderCatalogue(el, { base = "data/catalogue/", hq = null, address = { read: () => location.hash.slice(1), write: (t, step) => history[step ? "pushState" : "replaceState"](null, "", `#${t}`) } } = {}) {
  const files = new Map(), get = (f) => files.get(f) || files.set(f, fetch(base + f).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); }).catch((e) => { files.delete(f); throw e; })).get(f);
  const $ = (q) => el.querySelector(q);
  let I, S, rows = null, many = PAGE, turn = 0;
  const had = () => new URLSearchParams(address.read()).toString(), came = () => { const A = new URLSearchParams(address.read()); if (["x", "p", "q", "t"].some((k) => A.has(k))) Object.assign(F, { what: A.get("x") === "m" ? "m" : "s", place: A.get("p") || "", q: A.get("q") || "", state: A.get("t") || "" }); return A.size; };
  const now = () => new URLSearchParams(Object.entries({ x: F.what === "m" ? "m" : "", p: F.place, q: F.q.trim(), t: F.state }).filter((a) => a[1])).toString(), keep = (step) => { if (now() !== had()) address.write(now(), step); wrote = now(); };
  let wrote; // (words typed since then stand in no address yet: its own change, told late, must not undo them)
  came();
  el.classList.add("cat"); el.innerHTML = '<p role="status">Đang tải danh mục…</p>';
  try { [I, S] = await Promise.all([get("index.json"), get("state.json")]); } catch { el.innerHTML = '<p role="alert">Chưa tải được danh mục. <button type="button">Thử lại</button></p>'; $("button").onclick = () => renderCatalogue(el, { base, hq, address }); return; }
  const sum = (L, i) => L.reduce((a, r) => a + r[i], 0), own = (p) => S.measured.filter((s) => s[5] && (!p || s[4] === p)).length, streets = () => F.what === "s";
  el.innerHTML = `<div class="cat-kind" role="group" aria-label="Xem danh mục nào"><button type="button" data-what="s">Đường phố <span>${n(sum(I.provinces, 2) + own())}</span></button><button type="button" data-what="m">Mẫu đồ vật <span>${n(sum(I.kinds, 2))}</span></button></div>
    <form class="cat-find" role="search"><label>Tìm theo tên<input type="search" name="q" autocomplete="off" placeholder="Gõ không dấu cũng được"></label><label><span class="cat-pl"></span><select name="place"></select></label><label>Tình trạng<select name="state"></select></label></form><button type="button" class="cat-clear" hidden>Bỏ lọc</button>
    <p class="cat-count" role="status"></p><div class="cat-list"></div><button type="button" class="cat-more" hidden>Xem thêm</button>
    <p class="cat-src">Tên đường: © những người đóng góp OpenStreetMap, bản ngày ${day(I.osm)}. ${I.left_out ? `${n(I.left_out)} tên chỉ vào nhà riêng không đưa vào. ` : ""}Tình trạng tính ngày ${day(S.day)}.${hq ? " Danh mục đếm từng thứ ngoài đời, kho mẫu đếm từng hình đã dựng, nên hai số khác nhau." : ""}</p>`;
  const list = $(".cat-list"), form = $("form"), say = (t) => { $(".cat-count").textContent = t; };
  const word = (r) => (r.until ? TAKEN : (r.p ? STREET : MODEL)[r.state]);

  function choices() {
    const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
    for (const b of el.querySelectorAll("[data-what]")) b.setAttribute("aria-pressed", String(b.dataset.what === F.what));
    $(".cat-pl").textContent = streets() ? "Tỉnh, thành phố" : "Loại";
    form.place.innerHTML = opt("", streets() ? "Chọn tỉnh, thành phố" : "Chọn loại") + (streets() ? I.provinces : I.kinds).map((r) => opt(r[0], `${r[1]} (${n(r[2] + (streets() ? own(r[0]) : 0))})`)).join("") + opt("*", streets() ? "Cả nước" : "Tất cả các loại");
    form.state.innerHTML = opt("", "Mọi tình trạng") + (streets() ? [["-", "Chưa làm"], ...[0, 5, 1, 2, 3, 4, "fix"].map((k) => [k, STREET[k][0]])] : Object.entries(MODEL).map(([k, w]) => [k, w[0]])).concat([["held", TAKEN[0]]]).map(([k, t]) => opt(k, t)).join("");
    if (F.place.includes(",")) { const K = I.kinds.filter((k) => F.place.split(",").includes(k[0])); if (!streets() && K.length > 1) form.place.insertAdjacentHTML("beforeend", opt(F.place, K.map((k) => k[1].split(/:|, ghép/)[0]).join(" + "))); } // (several kinds at once: an address from elsewhere in HQ)
    form.place.value = F.place; form.state.value = F.state; form.q.value = F.q;
    if (form.place.selectedIndex < 0) form.place.value = F.place = ""; if (form.state.selectedIndex < 0) form.state.value = F.state = ""; // (an address somebody typed)
  }
  const hit = (r, W) => (!F.state || (F.state === "held" ? !!r.until : F.state === "-" ? !r.until && !BEGUN[r.state] && r.state !== "fix" : !r.until && String(r.state) === F.state)) && W.every((w) => r.find.includes(w));

  /** "Something is missing or wrong": written in HQ to the project's own agent, or on GitHub by whoever has an account there. */
  const tell = (t, kind, name = "", where = "") => (hq?.tell?.() ? `<button type="button" data-tell="${esc([kind, name && `“${name}”`, where].filter(Boolean).join(", "))}">${t}</button>` : `<a href="${esc(report(kind, name, where))}" target="_blank" rel="noopener">${t} trên GitHub (cần tài khoản)</a>`);
  /** One row; what can be done with it is drawn when it is opened. */
  const line = (r, i) => `<details class="cat-row" data-i="${i}"><summary><b>${esc(r.name)}</b><span class="cat-sub">${esc(r.where)}${r.m ? `. ${metres(r.m)}` : ""}</span><span class="cat-state" style="--c:${word(r)[1]}">${word(r)[0]}${r.until ? ` tới ${day(r.until)}` : ""}</span></summary></details>`;
  function acts(d) {
    const r = shown[d.dataset.i]; if (!r || d.querySelector(".cat-do")) return;
    const can = hq ? r.p || hq.has(r.key) : r.p, free = !r.until && !r.note && !(r.p ? BEGUN[r.state] : r.state === "ok"), [lon, lat] = [r.x, r.y];
    d.insertAdjacentHTML("beforeend", `<div class="cat-do">${can ? (hq ? `<button type="button" class="cat-open">${r.p ? "Xem trên bản đồ" : "Mở mẫu này"}</button>` : `<a href="./#at=${Math.round(lon)},${Math.round(lat)},10">Xem trên bản đồ</a>`) : ""}
      ${tell("Báo thiếu hoặc sai", r.p ? "Đường phố" : "Mẫu đồ vật", r.name, r.p ? r.where : "")}
      ${free && hq?.tell?.() ? `<button type="button" class="cat-give">Giao trợ lý làm</button>` : free && !r.p && !S.take ? "<p>Nhận làm mẫu sẽ mở sau.</p>" : free ? `<div class="cat-take"><p>Muốn nhận làm? Mở trợ lý lập trình của bạn trong bản sao của dự án rồi dán dòng này. <a href="${REPO_URL}/blob/main/docs/BUILD_GUIDE.md" target="_blank" rel="noopener">Cách nhận làm</a></p><code>${esc(claimLine(r))}</code><button type="button" class="cat-copy">Chép dòng này</button></div>` : r.until ? `<p>Có người đang giữ phần này tới ${day(r.until)}. Sau ngày đó mà không có gì mới thì ai cũng nhận được.</p>` : r.note ? `<p>${esc(r.note)}</p>` : ""}</div>`);
    const o = d.querySelector(".cat-open"), c = d.querySelector(".cat-copy");
    const g = d.querySelector(".cat-give"); if (g) g.onclick = () => hq.tell([`${r.p ? "Đường phố" : "Mẫu"} “${r.name}”`, r.p ? r.where : r.key].join(", "), r.state === "none" || r.p ? "Hãy dựng phần này." : "Hãy làm lại phần này.");
    if (o) o.onclick = () => (r.p ? hq.street(r) : hq.model(r.key));
    if (c) c.onclick = async () => { try { await navigator.clipboard.writeText(claimLine(r)); c.textContent = "Đã chép"; } catch { getSelection().selectAllChildren(d.querySelector("code")); c.textContent = "Đã chọn sẵn, hãy bấm chép"; } };
  }
  let shown = [];
  function draw() {
    $(".cat-clear").hidden = !(F.q.trim() || F.place || F.state);
    const W = plain(F.q).split(" ").filter(Boolean);
    $(".cat-more").hidden = true;
    const P = streets() ? I.provinces : I.kinds, W1 = streets() ? STREET : MODEL, tiles = P.filter((r) => W.every((w) => plain(r[1]).includes(w)));
    const tile = (r) => { const T = streets() ? measured(S, r[0]) : { ...r[3], none: 0 }; return `<button type="button" data-place="${r[0]}"><b>${esc(r[1])}</b><span>${streets() ? `${n(r[2] + own(r[0]))} đường có tên` : `${n(r[2])} mẫu`}</span>${tally(T, W1) ? `<span class="cat-how">${tally(T, W1)}</span>` : ""}</button>`; };
    if (!rows) { // no place chosen, nothing looked for: the places themselves, and how far everything is
      const T = streets() ? measured(S) : I.kinds.reduce((a, k) => { for (const [w, v] of Object.entries(k[3])) a[w] = (a[w] || 0) + v; return a; }, {}), all = sum(P, 2) + (streets() ? own() : 0), begun = Object.values(T).reduce((a, v) => a + v, 0);
      const none = streets() ? all - begun : T.none || 0; delete T.none;
      say(`Trong ${n(all)} ${streets() ? "đường có tên" : "mẫu"}: ${[tally(T, W1), none && `${n(none)} chưa làm`].filter(Boolean).join(", ")}.`);
      list.innerHTML = `<div class="cat-states">${Object.keys(W1).filter((k) => T[k]).map((k) => `<button type="button" data-state="${k}"><i style="--c:${W1[k][1]}"></i>Xem ${n(T[k])} ${streets() ? "đường" : "mẫu"} ${W1[k][0].toLowerCase().replace("có trong game, ", "")}</button>`).join("")}</div><div class="cat-places">${tiles.map(tile).join("")}</div>`;
      return;
    }
    const L = rows.filter((r) => hit(r, W)), group = streets() && F.place !== "*" && !W.length && !F.state;
    if (W.length) { const q = W.join(" "), far = (r) => { const k = plain(r.name).replace(/^(duong|pho) /, ""); return k === q ? 0 : k.startsWith(q) ? 1 : 2; }; for (const r of L) r.far = far(r); L.sort((a, b) => a.far - b.far); } // (the thing itself before what is named after it)
    shown = L;
    say(`${n(L.length)} ${streets() ? "đường" : "mẫu"}${group ? ` ở ${rows.doc.communes.length} xã, phường. Chọn xã, phường để xem.` : ""}${!streets() && I.notes[F.place] ? `. ${I.notes[F.place]}` : ""}`);
    if (group) {
      let i = 0;
      list.innerHTML = rows.doc.communes.map(([id, c, , , none, R]) => { const a = i; i += R.length; return `<details class="cat-commune" data-a="${a}" data-n="${R.length}"><summary><b>${esc(c)}</b><span class="cat-sub">${R.length ? `${n(R.length)} đường có tên` : "Chưa có đường nào có tên"}</span></summary><div></div><p class="cat-none">${none ? `Còn ${n(none)} km đường chưa có tên trên bản đồ. ` : ""}${tell("Báo đường còn thiếu ở đây", "Đường phố", "", `${c}, ${rows.p[1]}`)}</p></details>`; }).join("");
      return;
    }
    list.innerHTML = (!F.place && W.length && tiles.length ? `<div class="cat-places">${tiles.map(tile).join("")}</div>` : "") + L.slice(0, many).map(line).join("") || `<p>Không có gì khớp. Thử bỏ bớt điều kiện, hoặc báo cho chúng tôi biết còn thiếu.</p><p>${tell("Báo còn thiếu", streets() ? "Đường phố" : "Mẫu đồ vật", F.q)}</p>`;
    $(".cat-more").hidden = L.length <= many;
    if (!L.length && W.length) other(W);
  }
  /** Says how many of the other list match, under a search that found nothing. */
  async function other(W) {
    const t = turn, q = F.q, s = !streets(), P = s ? I.provinces : I.kinds;
    try {
      const all = (await Promise.all(P.map((r) => get(`${s ? "s" : "m"}-${r[0]}.json`)))).flatMap((d, i) => (s ? d.communes.flatMap(([, c, , , , R]) => R.map(([name]) => `${name} ${c} ${P[i][1]}`)) : d.rows.map(([key, name, g]) => `${name} ${P[i][1]} ${g} ${key}`))).filter((x) => { const f = plain(x); return W.every((w) => f.includes(w)); }).length;
      if (all && t === turn && q === F.q) list.insertAdjacentHTML("afterbegin", `<p><button type="button" data-what="${s ? "s" : "m"}">${n(all)} ${s ? "đường phố" : "mẫu đồ vật"} khớp. Xem ở đó</button></p>`);
    } catch {} // (only a help: the list says already that nothing is here)
  }
  const wide = () => plain(F.q).length > 1 || !!F.state; // looked for without a place: everywhere
  async function load() {
    const t = ++turn, P = streets() ? I.provinces : I.kinds; many = PAGE; rows = null;
    if (!F.place && !wide()) return draw();
    const L = F.place === "*" || !F.place ? P : P.filter((r) => F.place.split(",").includes(r[0]));
    list.innerHTML = ""; $(".cat-more").hidden = true; say(L.length > 1 && streets() ? "Đang tải tên đường cả nước, khoảng 1,2 MB…" : "Đang tải…");
    try {
      const docs = await Promise.all(L.map((r) => get(`${F.what}-${r[0]}.json`)));
      if (t !== turn) return;
      rows = docs.flatMap((d, i) => (streets() ? streetRows(d, S, L[i]) : d.rows.map(([key, name, g, state]) => ({ key, name, where: [L.length > 1 && L[i][1], g].filter(Boolean).join(". ") || L[i][1], state, until: S.model[folder(key)], note: I.notes[L[i][0]] || I.notes[g] }))));
      for (const r of rows) r.find = plain(`${r.name} ${r.where} ${r.p ? "" : r.key}`);
      rows.doc = docs[0]; rows.p = L[0]; draw();
    } catch { if (t === turn) { say("Chưa tải được phần này."); list.innerHTML = '<button type="button" class="cat-again">Thử lại</button>'; $(".cat-again").onclick = load; } }
  }
  el.onclick = (e) => {
    const t = e.target.closest("[data-tell]"); if (t) return void hq.tell(t.dataset.tell);
    const g = e.target.closest("[data-state]"); if (g) { F.state = g.dataset.state; choices(); keep(true); return void load(); }
    const b = e.target.closest("[data-what],[data-place]"); if (!b) return;
    if (b.dataset.what) { if (F.what === b.dataset.what) return; Object.assign(F, { what: b.dataset.what, place: "", state: "" }); } else { const r = [...I.provinces, ...I.kinds].find((r) => r[0] === b.dataset.place); F.place = b.dataset.place; if (plain(F.q).split(" ").every((w) => plain(r[1]).includes(w))) F.q = ""; } // (words that named the place have done their work)
    choices(); keep(true); load(); if (b.dataset.place) { form.place.focus(); el.scrollIntoView?.({ block: "start" }); }
  };
  list.addEventListener("toggle", (e) => {
    const d = e.target; if (!d.open) return;
    if (d.matches(".cat-row")) acts(d);
    else if (d.matches(".cat-commune") && !d.children[1].childElementCount) { const a = +d.dataset.a; d.children[1].innerHTML = shown.slice(a, a + +d.dataset.n).map((r, i) => line(r, a + i)).join(""); }
  }, true);
  $(".cat-clear").onclick = () => { clearTimeout(form.wait); Object.assign(F, { place: "", state: "", q: "" }); choices(); keep(true); load(); form.q.focus(); };
  form.onsubmit = (e) => e.preventDefault();
  form.q.oninput = () => { F.q = form.q.value; many = PAGE; clearTimeout(form.wait); form.wait = setTimeout(() => { keep(); if (F.place || !!rows === wide()) draw(); else load(); }, 200); };
  form.place.onchange = () => { F.place = form.place.value; keep(true); load(); };
  form.state.onchange = () => { F.state = form.state.value; many = PAGE; keep(); if (F.place || !!rows === wide()) draw(); else load(); };
  $(".cat-more").onclick = () => { const from = many; many += PAGE; draw(); list.children[from]?.querySelector("summary")?.focus(); };
  if (!el.dataset.back) { el.dataset.back = "1"; addEventListener("hashchange", () => { if (!el.isConnected || had() === wrote) return; wrote = had(); if (!came()) Object.assign(F, { what: "s", place: "", q: "", state: "" }); choices(); load(); }); }
  choices(); keep(); load();
}
