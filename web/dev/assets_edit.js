// Hand edits and marks by eye in the asset manager: one panel and one review card for every kind of entity.
//   GET  /dev-api/doc?name=…, /dev-api/history?id=…      the edits files (their `fields` give unit and range), what was changed
//   POST /dev-api/edit, /dev-api/review                  (pipeline/devapi.py; the server checks every value again)
import { ICONS, badge, esc, showToast, showConfirmDialog } from "./assets_ui.js";

export const SAND = new URLSearchParams(location.search).get("sandbox") === "1";
const AS = new URLSearchParams(location.search).get("as");
export const SB = SAND ? `&sandbox=1${AS ? `&as=${encodeURIComponent(AS)}` : ""}` : "";

async function api(path, body) {
  const r = await fetch(`/dev-api/${path}${path.includes("?") ? "" : "?x=1"}${SB}`, {
    cache: "no-store",
    ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((j.error || `Lỗi ${r.status}`).replace(/^\w+: /, ""));
  if (body && parent !== window) parent.postMessage("hq-saved", location.origin); // (HQ, around this page, shows the marks too)
  return j;
}
export const getDoc = (name) => api(`doc?name=${name}`);
export const approveStreet = (id, sha, yes) => api("approve-street", { id, sha, yes });

// --- marks by eye (data/entity-review.json); a key is the entity's address in the page: veh=<id>, char=<id>, or the catalog id
const MARKS = { ok: ["Đạt", "success"], fix: ["Cần sửa", "danger"], recheck: ["Cần xem lại", "warning"], "": ["Chưa xem", "primary"] };
let marks = {}, general = [];
export const markOf = (key) => marks[key]?.mark || "";
export const faultOf = (key) => marks[key]?.fault || "";
export const dateOf = (key) => marks[key]?.date || "";
/** The whole line of a mark: {mark, date, fault, notes: [{text, at, part}], by, sha, sent}, or undefined. */
export const reviewOf = (key) => marks[key];
export const getStandard = () => api("standard");
export async function saveMark(key, m) { ({ marks } = await api("review", { marks: { [key]: m } })); }
export async function savePicture(key, blob) { const r = await fetch(`/dev-api/thumb?id=${encodeURIComponent(key)}`, { method: "POST", body: blob }); if (!r.ok) throw new Error((await r.json()).error); }
export async function takeModel(id, what) { const j = await api("take", { id, do: what }); marks = j.marks; return j.doing; }
export const reviewGeneral = () => general;

export async function loadReview() {
  try { ({ marks, general = [] } = await getDoc("review")); } catch (e) { console.warn("review:", e.message); return; }
  if (SAND || localStorage.getItem("vnciv-review-imported")) return;
  const old = {}; // (the marks this browser kept before the file; they stay there, and never win over the file's)
  for (const [k, pre] of [["vnciv-pdf-vehicles-review-v1", "veh="], ["vnciv-people-review-v1", "char="]]) {
    for (const [id, r] of Object.entries(JSON.parse(localStorage.getItem(k) || "{}"))) {
      const mark = r?.status === "ok" ? "ok" : r?.status === "fix" || r?.note?.trim() ? "fix" : null;
      if (mark) old[pre + id] = { mark, fault: (r.note || "").slice(0, 2000) };
    }
  }
  const n = Object.keys(old).length;
  if (n) {
    const j = await api("review", { keep: true, marks: old });
    marks = j.marks;
    showToast({ title: "Đã chuyển dấu duyệt từ trình duyệt vào dự án", description: `${j.saved} trong ${n} dấu; dấu đã có trong dự án được giữ.`, tone: "success" });
  }
  localStorage.setItem("vnciv-review-imported", "1");
}

export function countMarks(keys) {
  const n = { ok: 0, fix: 0, recheck: 0, "": 0 };
  for (const k of keys) n[markOf(k)]++;
  return n;
}
export const markSummary = (keys) => { const n = countMarks(keys); return `Đạt ${n.ok} · Cần sửa ${n.fix} · Xem lại ${n.recheck} · Chưa xem ${n[""]}`; };
export const markPill = (key) => `<span class="studio-row-pill" data-veh-status="${markOf(key) || "pending"}" title="${esc(faultOf(key))}">${MARKS[markOf(key)][0]}</span>`;
export const markBadge = (key) => badge(MARKS[markOf(key)][0], { tone: MARKS[markOf(key)][1], icon: markOf(key) === "ok" ? ICONS.check : markOf(key) ? ICONS.warn : "" });
/** A filter's value for a key: "none" = chưa xem. */
export const markMatches = (key, want) => !want || (markOf(key) || "none") === want;
export const markOptions = (sel = "") => [["", "Mọi dấu duyệt"], ["none", "Chưa xem"], ["fix", "Cần sửa"], ["recheck", "Cần xem lại"], ["ok", "Đạt"]]
  .map(([k, l]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${l}</option>`).join("");

/** The review card of one entity, drawn into host; onChange after every save. */
export function reviewCard(host, key, onChange) {
  if (!host) return;
  const draw = () => {
    const m = marks[key];
    host.innerHTML = `
      <div class="cs-card-header"><h3 class="cs-card-title">Duyệt bằng mắt</h3>
        <p class="cs-card-description">${m ? `Đánh dấu ngày ${esc(m.date.split("-").reverse().join("/"))}` : "Chưa ai xem mẫu này."}</p></div>
      <div class="studio-inline-row" role="group" aria-label="Dấu duyệt">
        ${["ok", "fix", "recheck"].map((k) => `<button type="button" class="cs-button" data-size="sm" data-mark="${k}" aria-pressed="${m?.mark === k}"
          data-variant="${m?.mark === k ? (k === "fix" ? "danger" : "primary") : "secondary"}">${MARKS[k][0]}</button>`).join("")}
        ${m ? '<button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-mark="">Bỏ dấu</button>' : ""}
      </div>
      <div class="cs-field">
        <label class="cs-field-label cs-caption" for="${host.id}-fault">Lỗi thấy được (lưu khi rời ô)</label>
        <textarea id="${host.id}-fault" class="cs-input cs-textarea" rows="4" maxlength="2000" placeholder="Ví dụ: chắn bùn sau thiếu, đèn trái bị nhòe">${esc(m?.fault || "")}</textarea>
      </div>`;
    const area = host.querySelector("textarea");
    const save = async (mark) => {
      try {
        marks = (await api("review", { marks: { [key]: mark ? { mark, fault: area.value, notes: mark === "ok" ? [] : m?.notes, turned: m?.turned } : null } })).marks;
      } catch (e) {
        showToast({ title: "Chưa lưu dấu duyệt", description: e.message, tone: "danger" });
        return;
      }
      if (host.isConnected) draw();
      onChange?.();
    };
    host.querySelectorAll("[data-mark]").forEach((b) => { b.onclick = () => save(b.dataset.mark); });
    area.onchange = () => save(markOf(key) || (area.value.trim() ? "fix" : ""));
  };
  draw();
}

// --- the edit panel ------------------------------------------------------------------------------------------------------
const num = (v) => (typeof v === "number" ? String(Math.round(v * 1000) / 1000).replace(".", ",") : v);
const show = (r, v) => (v === undefined || v === "" ? "tự động" : r?.values?.includes(v) ? r.labels?.[r.values.indexOf(v)] ?? String(v) : v === null ? "không có" : Array.isArray(v) || typeof v === "object" ? JSON.stringify(v) : `${num(v)}${r?.unit && typeof v === "number" ? ` ${r.unit}` : ""}`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function control(id, r, v) {
  const at = `id="${id}" class="cs-input" data-size="sm"`;
  if (r.values) {
    return `<select ${at.replace("cs-input", "cs-input studio-select")}><option value="">Tự động</option>${r.values.map((x, i) =>
      `<option value="${i}" ${x === v ? "selected" : ""}>${esc(r.labels?.[i] ?? x)}</option>`).join("")}</select>`;
  }
  if (r.colors) return (v || Array(r.colors).fill("#ffffff")).map((c, i) => `<input type="color" ${i ? "" : `id="${id}"`} aria-label="${esc(r.vi)} ${i + 1}" value="${esc(c)}">`).join("");
  if (r.pattern) return `<input type="color" id="${id}" value="${esc(v || "#ffffff")}">`;
  if (r.chars) return `<input type="text" ${at} maxlength="${r.chars}" value="${esc(v ?? "")}">`;
  return `<input type="number" ${at} min="${r.min}" max="${r.max}" step="${r.step || 0.01}" value="${v ?? ""}" placeholder="tự động"><span class="cs-caption studio-unit">${esc(r.unit || "")}</span>`;
}

/**
 * The hand-edit panel of one entity, drawn into host.
 * o: {doc (an edits file), scopes: [{section, id, label, note, parts: [part]}], value(part, field, scope) (as it is now),
 *     base(part, field, scope) (as generated), where: {part: text} (in which views it shows), onDraft(edit, scope), onSaved(res, touched(look field)),
 *     only(part, field, scope)}
 */
export function editPanel(host, o) {
  if (!host) return null;
  let doc = o.doc, sc = o.scopes[0], draft, saved, open = new Set(), busy = false;
  const reset = () => { saved = doc[sc.section]?.[sc.id] || {}; draft = structuredClone(saved); };
  const ruleOf = (part, f) => {
    const r = doc.fields[doc.parts[part]]?.[f] || {};
    return r.null && r.values ? { ...r, values: [null, ...r.values], labels: ["không có", ...r.labels] } : r;
  };
  const fieldsOf = (part) => Object.keys(doc.fields[doc.parts[part]]).map((f) => [f, ruleOf(part, f)]).filter(([f, r]) => !r.schema && (!r.for || r.for === sc.section) && (!o.only || o.only(part, f, sc)));
  const nameOf = (part) => doc.names[part] || part;
  const changes = () => {
    const set = {}, drop = [];
    for (const part of new Set([...Object.keys(saved), ...Object.keys(draft)])) {
      for (const f of new Set([...Object.keys(saved[part] || {}), ...Object.keys(draft[part] || {})])) {
        const v = draft[part]?.[f];
        if (v === undefined) drop.push([part, f]);
        else if (!same(v, saved[part]?.[f])) (set[part] ||= {})[f] = v;
      }
    }
    return { set, drop, n: drop.length + Object.values(set).reduce((s, x) => s + Object.keys(x).length, 0) };
  };
  const post = async (body, done) => {
    if (busy) return;
    busy = true;
    say(sc.slow || "Đang lưu…");
    host.querySelectorAll("button, input, select").forEach((x) => { x.disabled = true; });
    try {
      const res = await api("edit", { section: sc.section, id: sc.id, ...body });
      showToast({ title: done, description: SAND ? "Đang ở chế độ thử: dữ liệu thật không đổi." : "", tone: "success" });
      window.__assets.edited = res;
      await o.onSaved?.(res, (f) => f in (body.set?.look || {}) || (body.drop || []).some((d) => d[0] === "look" && (d.length === 1 || d[1] === f)));
    } catch (e) {
      host.querySelectorAll("button, input, select").forEach((x) => { x.disabled = false; });
      say(e.message, true);
      showToast({ title: "Chưa lưu", description: e.message, tone: "danger" });
    } finally { busy = false; }
  };
  const say = (t, bad = false) => { const el = host.querySelector(".studio-status"); if (el) { el.textContent = t; el.className = `studio-status${bad ? " err" : ""}`; } };
  const sync = () => {
    const n = changes().n;
    host.querySelector("[data-save]").disabled = !n;
    host.querySelector("[data-undo-draft]").hidden = !n;
    say(n ? `${n} thay đổi chưa lưu` : "");
    o.onDraft?.(draft, sc);
  };

  function draw() {
    const row = (part, [f, r]) => {
      const mine = draft[part]?.[f], has = mine !== undefined, gen = o.base(part, f, sc), id = `ed-${part}-${f}`;
      const range = r.min !== undefined ? `${num(r.min)} đến ${num(r.max)} ${r.unit || ""}` : "";
      return `<div class="studio-edit-row" data-part="${part}" data-field="${f}" ${has ? "data-mine" : ""}>
        <label class="cs-caption" for="${id}">${esc(r.vi)}</label>
        <span class="studio-edit-control">${control(id, r, has ? mine : o.value(part, f, sc))}</span>
        <span class="cs-caption">${[range, `gốc: ${(r.pattern || r.colors) && gen ? [gen].flat().map((c) => `<span class="studio-swatch" style="background:${esc(c)}"></span>`).join(" ") : esc(show(r, gen))}`, r.note ? esc(r.note) : ""].filter(Boolean).join(" · ")}</span>
        <button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-base ${has ? "" : "hidden"}>Trả về bản gốc</button>
      </div>`;
    };
    const any = Object.keys(saved).length;
    host.innerHTML = `
      <div class="cs-card-header"><h3 class="cs-card-title">Chỉnh tay</h3>
        <p class="cs-card-description">Giá trị chỉnh tay nằm riêng một tệp và luôn thắng giá trị máy tạo; dựng lại mẫu không làm mất.</p></div>
      ${o.scopes.length > 1 ? `<div class="cs-segmented-control" data-size="sm" role="group" aria-label="Phạm vi chỉnh">${o.scopes.map((s, i) =>
        `<button type="button" class="cs-segmented-control-item" data-scope="${i}" ${s === sc ? "data-pressed" : ""} aria-pressed="${s === sc}"><span class="cs-segmented-control-label">${esc(s.label)}</span></button>`).join("")}</div>` : ""}
      ${sc.note ? `<p class="cs-caption">${esc(sc.note)}</p>` : ""}
      ${sc.parts.map((part) => {
        const n = Object.keys(draft[part] || {}).length;
        return `<details class="studio-edit-part" data-part-box="${part}" ${open.has(part) ? "open" : ""}>
          <summary>${esc(nameOf(part))}${n ? ` ${badge(`${n} chỉnh tay`, { tone: "accent" })}` : ""}</summary>
          ${o.where?.[part] ? `<p class="cs-caption">${esc(o.where[part])}</p>` : ""}
          ${fieldsOf(part).map((x) => row(part, x)).join("")}
        </details>`;
      }).join("")}
      ${sc.add ? `<div class="studio-inline-row"><button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-add>${esc(sc.add.label)}</button></div>` : ""}
      <div class="studio-save-row">
        <button type="button" class="cs-button" data-size="sm" data-save disabled>Lưu</button>
        <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-undo-draft hidden>Bỏ thay đổi chưa lưu</button>
        ${any ? '<button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-all-base>Trả tất cả về bản gốc</button>' : ""}
        <span class="studio-status" role="status"></span>
      </div>
      <details class="studio-edit-part" data-part-box="_history" ${open.has("_history") ? "open" : ""}><summary>Lịch sử chỉnh</summary><div data-history class="cs-caption">Đang tải…</div></details>`;

    host.querySelectorAll("[data-part-box]").forEach((d) => { d.ontoggle = () => { d.open ? open.add(d.dataset.partBox) : open.delete(d.dataset.partBox); o.onOpen?.([...open]); }; });
    host.querySelectorAll("[data-scope]").forEach((b) => { b.onclick = () => { sc = o.scopes[+b.dataset.scope]; reset(); draw(); o.onDraft?.(draft, sc); }; });
    host.querySelectorAll("[data-field]").forEach((el) => {
      const { part, field } = el.dataset, r = ruleOf(part, field), inp = el.querySelector("input, select"), all = [...el.querySelectorAll("input")];
      const put = (v) => {
        if (v === undefined) { delete draft[part]?.[field]; if (draft[part] && !Object.keys(draft[part]).length) delete draft[part]; }
        else (draft[part] ||= {})[field] = v;
        el.toggleAttribute("data-mine", v !== undefined);
        el.querySelector("[data-base]").hidden = v === undefined;
        sync();
      };
      const read = () => {
        const t = inp.value;
        if (r.colors) return put(all.map((x) => x.value));
        if (r.values) return put(t === "" ? undefined : r.values[+t]);
        if (r.min !== undefined) {
          const v = Number(t), bad = t === "" ? inp.validity.badInput : !(v >= r.min && v <= r.max);
          inp.setAttribute("aria-invalid", bad ? "true" : "false");
          if (bad) return say(`${nameOf(part)}, ${r.vi}: từ ${num(r.min)} đến ${num(r.max)} ${r.unit || ""}`, true);
          return put(t === "" ? undefined : v);
        }
        put(t.trim() === "" ? undefined : t);
      };
      inp.oninput = read;
      for (const x of all) x.oninput = read;
      el.querySelector("[data-base]").onclick = () => { put(undefined); draw(); sync(); };
    });
    const add = host.querySelector("[data-add]");
    if (add) add.onclick = () => { const part = sc.add.make(draft); if (part) { if (!sc.parts.includes(part)) sc.parts.splice(sc.add.at(sc.parts), 0, part); open.add(part); draw(); sync(); } };
    host.querySelector("[data-save]").onclick = () => { const { set, drop } = changes(); post({ set, drop }, `Đã lưu: ${o.title || sc.label}`); };
    host.querySelector("[data-undo-draft]").onclick = () => { reset(); draw(); sync(); };
    const all = host.querySelector("[data-all-base]");
    if (all) all.onclick = () => showConfirmDialog({ title: "Trả tất cả về bản gốc?", description: `Bỏ mọi giá trị chỉnh tay của ${o.title || "thực thể này"} (${sc.label.toLowerCase()}). Có thể lấy lại từng giá trị trong Lịch sử chỉnh.`,
      confirmLabel: "Trả về bản gốc", tone: "danger", onConfirm: () => post({ drop: Object.keys(saved).map((p) => [p]) }, "Đã trả về bản gốc") });
    api(`history?id=${encodeURIComponent(`${sc.section}/${sc.id}`)}`).then(({ rows }) => {
      const el = host.querySelector("[data-history]");
      if (!el) return;
      el.innerHTML = rows.length ? rows.map((h, i) => {
        const r = ruleOf(h.part, h.field);
        return `<div class="studio-edit-row"><span class="studio-mono">${esc(new Date(h.t).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" }))}</span>
          <span class="studio-edit-wide">${esc(nameOf(h.part))}, ${esc(r?.vi || h.field)}: ${esc("from" in h ? show(r, h.from) : "bản gốc")} → <b>${esc("to" in h ? show(r, h.to) : "bản gốc")}</b></span>
          <button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-undo="${i}">Hoàn tác</button></div>`;
      }).join("") : "Chưa có lần chỉnh nào.";
      el.querySelectorAll("[data-undo]").forEach((b) => { b.onclick = () => { const h = rows[+b.dataset.undo]; post("from" in h ? { set: { [h.part]: { [h.field]: h.from } } } : { drop: [[h.part, h.field]] }, "Đã hoàn tác"); }; });
    }).catch((e) => { const el = host.querySelector("[data-history]"); if (el) el.textContent = e.message; });
  }
  reset();
  open = new Set(o.open || []);
  draw();
  return { draft: () => draft, dirty: () => changes().n > 0 };
}
