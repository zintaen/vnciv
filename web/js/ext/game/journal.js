// G5d: the travel journal's data (the 2D notebook reads and imports it; the 3D mode no longer writes it since the cut
// to the reference, tag archive/game3d-extras-2026-12). It keeps, in this browser only:
// photos taken in the game (a camera mode: frame, shutter, a 480 px JPEG each, the last 12), what was tried or seen
// (G5e culture follow-ups: dishes, crafts, festivals, views, markets, buildings, heritage; each with its source page),
// the people met (G5b personas: fictional locals, name and province only) and the passport's stamps (read from the
// save). A shareable card (1200 × 630 PNG) is drawn here on a canvas; nothing is uploaded unless the player shares it.

export const STORE = "vnciv-game-journal", MAX_PHOTOS = 24, MAX_ITEMS = 400;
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
/** A photo as kept, or null: {src (JPEG data URL), city, place, at, and for the notebook's postcards x, y (atlas map
 *  units where it was taken) and wx {t °C, mm/h, cloud %} (the live weather there then, when it was fresh)}.
 *  Also preserves optional Photo Mode landmark metadata: id, lmId, scene, caption, fov, hour. */
export function photoOk(ph) {
  const src = ph?.src || ph?.dataUrl || "";
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(src)) return null;
  const n = (v, k = 10) => (Number.isFinite(v) ? Math.round(v * k) / k : null), w = ph.wx;
  const city = String(ph.city || ph.scene || "").slice(0, 40);
  const place = String(ph.place || ph.caption || "").slice(0, 80);
  const out = { src, city, place, at: Number.isFinite(ph.at) ? ph.at : Date.now() };
  if (typeof ph.id === "string" && ph.id) out.id = ph.id.slice(0, 80);
  if (typeof ph.lmId === "string" && ph.lmId) out.lmId = ph.lmId.slice(0, 120);
  if (typeof ph.scene === "string" && ph.scene) out.scene = ph.scene.slice(0, 40);
  if (typeof ph.caption === "string" && ph.caption) out.caption = ph.caption.slice(0, 120);
  if (Number.isFinite(ph.fov)) out.fov = Math.round(ph.fov * 10) / 10;
  if (Number.isFinite(ph.hour)) out.hour = Math.round(ph.hour * 10) / 10;
  if (n(ph.x) != null && n(ph.y) != null) { out.x = n(ph.x); out.y = n(ph.y); }
  if (w && n(w.t) != null) out.wx = { t: n(w.t), mm: n(w.mm) ?? 0, cloud: n(w.cloud, 1) ?? 0 };
  return out;
}
export function addPhoto(j, ph) {
  const p = photoOk(ph);
  if (!p) return false;
  j.photos.push(p);
  while (j.photos.length > MAX_PHOTOS) j.photos.shift();
  return true;
}
/** Add a Photo Mode landmark snapshot to the journal album and return the stored record (or null). */
export function addLandmarkPhoto(j, entry) {
  const at = Number.isFinite(entry?.at) ? entry.at : Date.now();
  const scene = String(entry?.scene || entry?.city || "").slice(0, 40);
  const caption = String(entry?.caption || entry?.place || "").slice(0, 120);
  const lmId = entry?.lmId ? String(entry.lmId).slice(0, 120) : (scene && caption ? `lm:${scene}:${caption}` : "");
  const id = entry?.id ? String(entry.id).slice(0, 80) : `ph_${at}_${(j.photos?.length || 0) + 1}`;
  const p = photoOk({ ...entry, id, lmId, scene, city: scene, caption, place: caption || scene, at });
  if (!p) return null;
  j.photos.push(p);
  while (j.photos.length > MAX_PHOTOS) j.photos.shift();
  return p;
}
/** Extract landmark passport stamps (`"lm:<city>:<name>" -> timestamp`) sorted newest first. */
export function landmarkStamps(stamps = {}) {
  return Object.entries(stamps || {})
    .filter(([k, v]) => k.startsWith("lm:") && Number.isFinite(v))
    .map(([k, at]) => {
      const parts = k.slice(3).split(":");
      return { key: k, city: parts[0] || "", name: parts.slice(1).join(":") || k, at };
    })
    .sort((a, b) => b.at - a.at);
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
