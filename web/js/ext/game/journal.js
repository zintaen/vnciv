// G5d: the travel journal (Anh's vision: a self-guided trip across the country). It keeps, in this browser only:
// photos taken in the game (a camera mode: frame, shutter, a 480 px JPEG each, the last 12), what was tried or seen
// (G5e culture follow-ups: dishes, crafts, festivals, views, markets, buildings, heritage; each with its source page),
// the people met (G5b personas: fictional locals, name and province only) and the passport's stamps (read from the
// save). A shareable card (1200 × 630 PNG) is drawn here on a canvas; nothing is uploaded unless the player shares it.
import { t, lang } from "../../i18n.js";
import { esc, int } from "../../format.js";

export const STORE = "vnciv-game-journal", MAX_PHOTOS = 12, MAX_ITEMS = 400;
export const KINDS = { dish: "🍜", craft: "🧺", festival: "🏮", view: "🏞️", market: "🛶", architecture: "🏛️", heritage: "🎭" };

export function loadJ(storage) {
  try { const j = JSON.parse(storage?.getItem(STORE) || "null"); if (j?.v === 1) return { v: 1, photos: j.photos || [], items: j.items || {}, people: j.people || {} }; } catch { /* broken: fresh */ }
  return { v: 1, photos: [], items: {}, people: {} };
}
/** Save; when the browser's storage is full the oldest photos go first. → true when saved. */
export function saveJ(storage, j) {
  for (;;) {
    try { storage?.setItem(STORE, JSON.stringify(j)); return true; } catch { if (!j.photos.length) return false; j.photos.shift(); }
  }
}
/** A culture follow-up {kind, id, place, name, url} (npc/culture-topics.js) → true when it is new. */
export function addItem(j, e, city, now = Date.now()) {
  if (!e?.id || !KINDS[e.kind] || j.items[e.id]) return false;
  j.items[e.id] = { kind: e.kind, name: String(e.name || "").slice(0, 80), url: /^https:\/\//.test(e.url || "") ? e.url : null, city, at: now,
    place: /^[a-z]+:[\w:.,-]{1,120}$/.test(e.place || "") ? e.place : null }; // the world core's place id (core/places.js)
  const ks = Object.keys(j.items); if (ks.length > MAX_ITEMS) delete j.items[ks[0]];
  return true;
}
/** A persona met (only its game name and province: no age, job or look). → true when new. */
export function addPerson(j, p, city, now = Date.now()) {
  if (!p?.id || j.people[p.id]) return false;
  j.people[p.id] = { name: p.name, province: p.province, city, at: now };
  const ks = Object.keys(j.people); if (ks.length > MAX_ITEMS) delete j.people[ks[0]];
  return true;
}
export function addPhoto(j, ph) {
  if (!/^data:image\/jpeg;base64,/.test(ph?.src || "")) return false;
  j.photos.push({ src: ph.src, city: ph.city, place: String(ph.place || "").slice(0, 80), at: ph.at || Date.now() });
  while (j.photos.length > MAX_PHOTOS) j.photos.shift();
  return true;
}
/** Counts for the card and the header. */
export function counts(j, stamps = {}) {
  const k = Object.keys(stamps);
  return { photos: j.photos.length, dishes: Object.values(j.items).filter((x) => x.kind === "dish").length, seen: Object.keys(j.items).length, people: Object.keys(j.people).length, cities: k.filter((s) => s.startsWith("city:")).length, stamps: k.filter((s) => !s.startsWith("city:")).length };
}

/** The card: paper, up to 6 photos, the counts. d = {title, sub, lines: [text], photos: [Image], footer}. */
export function drawJournal(canvas, d) {
  const W = 1200, H = 630, c = canvas.getContext("2d");
  canvas.width = W; canvas.height = H;
  c.fillStyle = "#f6ecd4"; c.fillRect(0, 0, W, H);
  c.strokeStyle = "#c9a45c"; c.lineWidth = 6; c.strokeRect(14, 14, W - 28, H - 28);
  const ph = d.photos.slice(-6), cw = 220, ch = 150;
  ph.forEach((im, i) => {
    const x = 40 + (i % 3) * (cw + 14), y = 70 + Math.floor(i / 3) * (ch + 40);
    c.save(); c.translate(x + cw / 2, y + ch / 2); c.rotate(((i % 3) - 1) * 0.03);
    c.fillStyle = "#fff"; c.fillRect(-cw / 2 - 8, -ch / 2 - 8, cw + 16, ch + 30);
    const r = Math.max(cw / im.width, ch / im.height), w = im.width * r, h = im.height * r;
    c.beginPath(); c.rect(-cw / 2, -ch / 2, cw, ch); c.clip(); c.drawImage(im, -w / 2, -h / 2, w, h);
    c.restore();
  });
  if (!ph.length) { c.fillStyle = "#b9ab88"; c.font = "italic 26px Georgia, serif"; c.fillText("📷", 300, 300); }
  const x0 = ph.length ? 760 : 420;
  c.fillStyle = "#2a2216"; c.font = "600 40px Georgia, serif"; c.fillText(d.title, x0, 110, W - x0 - 40);
  c.fillStyle = "#6b5a45"; c.font = "24px system-ui, sans-serif"; c.fillText(d.sub, x0, 150, W - x0 - 40);
  c.fillStyle = "#2a2216"; c.font = "28px system-ui, sans-serif";
  d.lines.forEach((l, i) => c.fillText(l, x0, 220 + i * 50, W - x0 - 40));
  c.fillStyle = "#b8322a"; c.font = "600 22px system-ui, sans-serif"; c.fillText(d.footer, x0, H - 50, W - x0 - 40);
  return canvas;
}

export function attach(s) { const j = new Journal(s); return j; }

class Journal {
  constructor(s) { this.s = s; this.j = loadJ(globalThis.localStorage); }
  save() { saveJ(globalThis.localStorage, this.j); }
  add(entry) { if (addItem(this.j, entry, this.s.cityId)) { this.save(); this.s.toast(`📔 ${t("Added to your journal: {what}", { what: entry.name })}`); } }
  met(p) { if (addPerson(this.j, p, this.s.cityId)) this.save(); }

  // --- the camera mode ------------------------------------------------------------------------------------------------
  get photoOn() { return this.s.el.classList.contains("gm-photo"); }
  photoMode(on = !this.photoOn) {
    const s = this.s;
    s.el.classList.toggle("gm-photo", on);
    let ui = s.el.querySelector(".gm-shot");
    if (on && !ui) {
      ui = document.createElement("div"); ui.className = "gm-shot";
      ui.innerHTML = `<div class="gm-frame" aria-hidden="true"></div><p class="gm-shot-tip">${esc(t("Drag to frame the view, wheel or pinch to zoom."))}</p>
        <div class="gm-shot-row"><button type="button" class="gm-btn gm-primary" data-shot="take">📸 ${esc(t("Take the photo"))}</button><button type="button" class="gm-btn" data-shot="close">${esc(t("Done"))}</button></div>`;
      ui.addEventListener("click", (e) => { const b = e.target.closest("[data-shot]"); if (!b) return; if (b.dataset.shot === "take") this.shoot(); else this.photoMode(false); });
      s.el.appendChild(ui);
    }
    if (ui) ui.hidden = !on;
    if (on) ui.querySelector("[data-shot=take]").focus({ preventScroll: true }); else s.canvas.focus({ preventScroll: true });
    s.kick();
  }
  /** The frame as drawn now → a 480 px JPEG in the journal. */
  shoot() {
    const s = this.s;
    s.render(); // draw, then copy in the same task (the WebGL buffer is still there)
    const src = s.canvas, w = 480, h = Math.round((w * src.height) / Math.max(1, src.width)), cv = document.createElement("canvas");
    cv.width = w; cv.height = h; cv.getContext("2d").drawImage(src, 0, 0, w, h);
    let url;
    try { url = cv.toDataURL("image/jpeg", 0.72); } catch { s.toast(t("The photo could not be saved.")); return; }
    const near = s.world?.items.filter((it) => it.kind === "landmark").map((it) => [Math.hypot(it.x - s.px, it.y - s.py), it]).sort((a, b) => a[0] - b[0])[0];
    const place = near && near[0] < 300 ? near[1].data.name : s.cityName();
    addPhoto(this.j, { src: url, city: s.cityId, place });
    this.save();
    const fl = document.createElement("div"); fl.className = "gm-flash"; s.el.appendChild(fl); setTimeout(() => fl.remove(), 400);
    s.toast(`📸 ${t("Saved to your journal: {place}", { place })}`);
  }

  // --- the journal dialog -----------------------------------------------------------------------------------------------
  dialog() {
    const s = this.s, j = this.j, n = counts(j, s.save.stamps);
    const date = (v) => new Date(v).toLocaleDateString(lang === "en" ? "en-GB" : "vi-VN");
    const items = Object.entries(j.items).sort((a, b) => b[1].at - a[1].at);
    const people = Object.values(j.people).sort((a, b) => b.at - a.at);
    const d = s.dialog(`<h2>📔 ${esc(t("Travel journal"))}</h2>
      <p><b>${esc(t("{c} cities, {s} stamps, {d} dishes, {p} people met, {f} photos", { c: int(n.cities), s: int(n.stamps), d: int(n.dishes), p: int(n.people), f: int(n.photos) }))}</b></p>
      <p class="gm-muted">${esc(t("Kept in this browser only. Photos you take with 📸, what locals told you about and you chose to note, the people you met (fictional locals) and your passport stamps."))}</p>
      <h3 class="gm-kind">📸 ${esc(t("Photos"))}</h3>
      ${j.photos.length ? `<div class="gm-photos">${j.photos.slice().reverse().map((p) => `<figure><img src="${esc(p.src)}" alt="${esc(p.place)}" loading="lazy"><figcaption>${esc(p.place)} · ${esc(date(p.at))}</figcaption></figure>`).join("")}</div>` : `<p class="gm-muted">${esc(t("No photos yet: press 📸 (or C) to frame a view."))}</p>`}
      <h3 class="gm-kind">🍜 ${esc(t("Tried and seen"))}</h3>
      ${items.length ? `<ul class="gm-jl">${items.map(([, x]) => `<li>${KINDS[x.kind]} ${x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.name)}</a>` : esc(x.name)} <span class="gm-muted">· ${esc(s.cityName(x.city))} · ${esc(date(x.at))}</span></li>`).join("")}</ul>` : `<p class="gm-muted">${esc(t("Ask a local about food, crafts, festivals or the scenery, then note what they tell you."))}</p>`}
      <h3 class="gm-kind">🧑‍🤝‍🧑 ${esc(t("People met"))}</h3>
      ${people.length ? `<ul class="gm-jl">${people.map((p) => `<li>${esc(p.name)} <span class="gm-muted">· ${esc(s.provinceName(p.province))} · ${esc(date(p.at))}</span></li>`).join("")}</ul><p class="gm-muted">${esc(t("Fictional locals of the game, drawn from each province's statistics; not real people."))}</p>` : `<p class="gm-muted">${esc(t("Walk up to a local and press E to talk."))}</p>`}
      <h3 class="gm-kind">📤 ${esc(t("Share"))}</h3>
      <canvas class="gm-card-pv" role="img" aria-label="${esc(t("Preview of the card"))}"></canvas>
      <div class="gm-row"><button type="button" class="gm-btn gm-primary" data-j="share">📤 ${esc(t("Share"))}</button><button type="button" class="gm-btn" data-j="save">💾 ${esc(t("Save PNG"))}</button><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div><p class="gm-err" role="status"></p>`, "[data-j=share]");
    const cv = d.querySelector(".gm-card-pv"), c = s.save.char;
    const ims = j.photos.slice(-6).map((p) => { const im = new Image(); im.src = p.src; return im; });
    const data = { title: t("My travel journal"), sub: c ? `${c.name} · ${s.provinceName(c.home)}` : "", photos: ims, footer: "atlasvn.online · " + t("Role-play (game)"),
      lines: [t("{n} cities reached", { n: int(n.cities) }), t("{n} landmark stamps", { n: int(n.stamps) }), t("{n} dishes tried", { n: int(n.dishes) }), t("{n} people met", { n: int(n.people) })] };
    const draw = () => drawJournal(cv, { ...data, photos: ims.filter((im) => im.complete && im.naturalWidth) });
    draw(); ims.forEach((im) => (im.onload = draw));
    const file = () => new Promise((r) => cv.toBlob((b) => r(new File([b], "atlasvn-journal.png", { type: "image/png" })), "image/png"));
    d.querySelector("[data-j=save]").addEventListener("click", async () => { const f = await file(), a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
    d.querySelector("[data-j=share]").addEventListener("click", async () => {
      const f = await file();
      if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: data.title, text: `${data.title} · atlasvn.online` }); } catch { /* cancelled */ } }
      else d.querySelector(".gm-err").textContent = t("This browser cannot share a picture directly. Use Save PNG, then post it.");
    });
  }
}

export const CSS = `
.gm.gm-photo > :not(.gm-c):not(.gm-shot):not(.gm-toast) { visibility: hidden; }
.gm-shot { position: absolute; inset: 0; pointer-events: none; } .gm-shot[hidden] { display: none; }
.gm-frame { position: absolute; inset: 8% 6%; border: 2px solid #fff8; box-shadow: 0 0 0 9999px #0003; border-radius: 4px; }
.gm-shot-tip { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); margin: 0; color: #fff; text-shadow: 0 1px 2px #000; }
.gm-shot-row { position: absolute; bottom: 24px; left: 50%; transform: translateX(-50%); display: flex; gap: 8px; pointer-events: auto; }
.gm-flash { position: absolute; inset: 0; background: #fff; animation: gmflash .4s ease-out forwards; pointer-events: none; }
@keyframes gmflash { from { opacity: .85; } to { opacity: 0; } }
html.no-motion .gm-flash { animation: none; opacity: 0; }
.gm-photos { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
.gm-photos figure { margin: 0; } .gm-photos img { width: 100%; border-radius: 6px; display: block; } .gm-photos figcaption { font-size: 11px; color: var(--ink-dim, #b9ab88); }
.gm-jl { padding-left: 18px; margin: 4px 0; } .gm-jl li { margin: 3px 0; }
.gm-card-pv { width: 100%; height: auto; border-radius: 8px; margin: 6px 0; }
`;
