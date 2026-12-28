// Pick a thing in the running game and open its page in the asset manager. Local only: `pipeline serve` adds this file to
// the page it serves (pipeline/__main__.py), web/dev is never published, and no game file knows of it.
// I: picking on / off. A click then opens dev/assets.html on what was hit and leaves what was found in
// localStorage[HIT] for its bar (web/dev/assets_from_game.js): the thing's names, a building's row, a measured row
// (read only) and the way back. Nothing here writes to the project or to the game.
export const HIT = "vnciv-inspect", ON = "vnciv-inspect-on";
const r2 = (v) => Math.round(v * 100) / 100;

/** The names a hit may go by in the catalog, the nearest first: the kit model (its level and part cut off), then its parents'. */
export function namesOf(hit) {
  const o = hit.object, out = [], add = (n) => { n = String(n || "").split(/[@#|]/)[0]; if (n && !out.includes(n)) out.push(n); };
  const ids = o.userData?.geoIds; // (a batch: Map part key → geometry id, systems/kit.js and landmarks.js)
  if (ids && hit.batchId != null) { const g = o.getGeometryIdAt(hit.batchId); for (const [k, v] of ids) if (v === g) add(k); }
  add(o.userData?.model); add(o.geometry?.name);
  for (let p = o; p; p = p.parent) add(p.name);
  return out;
}
/** The vehicle a hit belongs to (vehicles_catalog.js: its root keeps its spec), or null. */
export function vehicleOf(o) { for (let p = o; p; p = p.parent) if (p.userData?.spec?.id) return p.userData.spec.id; return null; }

/** Metres along the ray to an upright figure h m tall and r m round at (x, y, z), or Infinity. */
export function rayPost(O, D, x, y, z, h, r) {
  const a = D.x * D.x + D.z * D.z; if (a < 1e-9) return Infinity;
  const t = ((x - O.x) * D.x + (z - O.z) * D.z) / a, Y = O.y + D.y * t;
  return t > 0 && Math.hypot(O.x + D.x * t - x, O.z + D.z * t - z) < r && Y > y && Y < y + h ? t : Infinity;
}

const LISTS = { tree: ["trees", "cây"], lamp: ["lamps", "đèn đường"], signpost: ["signs", "biển báo"], signal: ["lights", "đèn tín hiệu"] };
const same = (p, q) => Math.abs(p - q) < 0.006;
/** The row of a measured street (its file, docs/DATA_CONTRACTS.md "Measured streets") a mesh run's id names
 *  ("left@60.47/sign@61.03", "lamp@20.12"), or for a tree without one the nearest to (a, o):
 *  → {id, what, rows: [the row, what it hangs on, …]} or null. */
export function measuredRow(doc, id, a, o) {
  const near = (list) => (list || []).filter((t) => t.a != null).map((t) => [Math.hypot(t.a - a, t.o - o), t]).sort((p, q) => p[0] - q[0])[0];
  if (!id) { const n = near(doc.trees); return n && n[0] < 1.5 ? { id: `tree@${n[1].a}`, what: "cây", rows: [n[1]] } : null; }
  const [main, sub] = id.split("/"), [, kind, at] = /^(.*)@(-?[\d.]+)/.exec(main) || [];
  if (kind === "left" || kind === "right") {
    const f = (doc.fronts || []).find((q) => q.side === kind && same(q.a0, +at)); if (!f) return null;
    const [, part, at2] = /^(.*)@(-?[\d.]+)/.exec(sub || "") || [], v = +at2, own = part && part !== "sign" && (f.parts || []).find((q) => q.t === part && same(q.a0, v));
    if (own) return { id, what: `chi tiết mặt tiền (${part})`, rows: [own, f] };
    const shops = (f.shops || []).filter((s) => s.sign), s = part === "sign" && (shops.find((q) => same(q.a0 ?? f.a0, v)) || (shops.length === 1 ? shops[0] : null));
    return s ? { id, what: "biển hiệu", rows: [s.sign, s, f] } : { id, what: f.kind === "wall" || f.kind === "fence" ? "tường rào" : "mặt tiền nhà", rows: [f] };
  }
  if (kind === "yard") return doc.yards?.[+at] ? { id, what: "sân", rows: [doc.yards[+at]] } : null;
  const [key, what] = LISTS[kind] || ["furniture", null], row = (doc[key] || []).find((t) => same(t.a, +at) && (what || t.t === kind));
  return row ? { id, what: what || `đồ trên phố (${kind})`, rows: [row] } : null;
}
/** What the page says of a measured row: [[label, value], …]. */
export function measuredInfo(doc, m) {
  const get = (k) => m.rows.find((r) => r[k] != null)?.[k], own = m.rows[0], shot = doc.photos?.[get("photo")], fresh = get("fresh"), err = get("err"), { seen, src } = own, out = [];
  const say = own.text || own.code; out.push(["Vật đo ngoài thực tế", m.what + (say ? `: ${say}` : "")], ["Mã", `${doc.id} · ${m.id}${own.no != null ? ` · số ${own.no}` : ""}`]);
  out.push(["Chỗ trên phố", `${r2(own.a ?? own.a0 ?? get("a0") ?? 0)} m dọc theo ${doc.name || doc.id}${own.o != null ? `, cách trục ${r2(Math.abs(own.o))} m bên ${own.o < 0 ? "phải" : "trái"}` : ""}`]);
  if (own.what) out.push(["Ghi chú lúc đo (tiếng Anh)", own.what]);
  out.push(["Nguồn", /Mapillary.*KartaView/.test(doc.source) ? "OpenStreetMap (ODbL); vị trí đo từ ảnh đường phố mở của Mapillary và KartaView (CC BY-SA 4.0)" : doc.source || "không ghi"]);
  out.push(["Ngày ảnh", shot?.[1] ? `${shot[1]} (ảnh ${shot[0]})` : fresh ? `năm ${fresh}` : doc.measured ? `trong đợt đo ${doc.measured}` : "không ghi"]);
  const guess = own.guess || []; // (of the thing itself: a sign on a house whose roof was guessed is no guess)
  out.push(["Độ chắc", [src === "inferred" || seen === "inferred" ? "suy ra, chưa thấy tận nơi" : src === "read" ? "đọc trên ảnh" : "đo trên ảnh", err != null && `lệch tối đa khoảng ${err} m`,
    typeof seen === "number" && `thấy trong ${seen} ảnh`, own.conf != null && `đọc chữ chắc ${Math.round(own.conf * 100)}%`, guess.length && `phần đoán (tên trường): ${guess.join(", ")}`].filter(Boolean).join("; ")]);
  return out;
}

const SRC = { 1: "OSM ghi chiều cao", 2: "OSM ghi số tầng", 3: "chiều cao theo ô GHSL", 4: "đo từ ảnh vệ tinh (Microsoft)" };
/** The building at (x, y) of the scene: its footprint's row [h_dm, src, x0, y0, …], or null. */
export function buildingAt(C, x, y) {
  const inside = (r) => { let c = false; for (let i = 2, j = r.length - 2; i < r.length; j = i, i += 2) if (r[i + 1] > y !== r[j + 1] > y && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
  return [...(C?.buildings || []), ...(C?.buildings_ms || [])].find(inside) || null;
}

const SKIP = /^(blobs|vfx|tree_id_plaques|quays|street-(shade|lamplight|wear|decal|corners|spill|grime|signlight|panes))/;
/** The names of the instance that stands nearest to (x, z), at most 0.5 m off: a sign's face is drawn apart from its post. */
function standing(scene, T, x, z) {
  const M = new T.Matrix4(); let best = 0.5, names = [];
  scene.traverseVisible((o) => {
    const n = o.isBatchedMesh ? o.instanceCount : o.isInstancedMesh && o.instanceMatrix.array ? o.count : 0; if (!n || SKIP.test(o.name)) return;
    for (let i = 0; i < n; i++) {
      if (o.isBatchedMesh && !o.getVisibleAt(i)) continue;
      o.getMatrixAt(i, M); M.premultiply(o.matrixWorld); const d = Math.hypot(M.elements[12] - x, M.elements[14] - z); if (d >= best) continue;
      const q = namesOf({ object: o, batchId: i }); if (q.length) { best = d; names = q; }
    }
  });
  return names;
}
/** What stands under the pointer: {hash, text, names, info, measured}, or null (the sky, the bare ground). */
async function pick(G, e, T) {
  const W = G.world, C = W.C || G.C, cam = W.camera, b = G.canvas.getBoundingClientRect(), ray = new T.Raycaster();
  cam.updateMatrixWorld(); ray.setFromCamera(new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2), cam);
  const O = ray.ray.origin, D = ray.ray.direction; let hit = null;
  const visit = (o) => {
    if (!o.visible || o === G.me || (SKIP.test(o.name) && o.name !== "vfxShopSigns")) return;
    if (o.isMesh && !o.isSprite && o.geometry?.attributes.position?.array?.length && (!o.isInstancedMesh || o.instanceMatrix.array)) {
      const m = [o.material].flat()[0], was = o.isInstancedMesh ? o.boundingSphere : 0;
      if (m && m.visible && !(m.transparent && !m.depthWrite)) try {
        if (o.isInstancedMesh) o.boundingSphere = null; // (a pool refills without it)
        for (const h of ray.intersectObject(o, false)) if (!hit || h.distance < hit.distance) hit = h;
      } catch { /* its arrays are on the GPU only */ } finally { if (o.isInstancedMesh) o.boundingSphere = was; }
    }
    o.children.forEach(visit);
  };
  visit(W.scene);
  let far = hit?.distance ?? Infinity, who = null;
  for (const h of [...(G.live?.crowd?.members || [])]) { const t = rayPost(O, D, h.x, h.y, h.z, 1.75, 0.32); if (t < far + 0.4) { far = t; who = h.char; } }
  // (the city's houses and ground keep no arrays: the ray against the footprints, their heights and the ground)
  let house = null, end = Math.min(far, 400);
  for (let t = 0.5; t < end; t += 0.4) {
    const x = O.x + D.x * t, y = -(O.z + D.z * t), z = O.y + D.y * t, g = W.surface(x, y);
    if (z < g) { if (t < far - 0.6) return null; break; }
    const r = z - g < 200 && buildingAt(C, x, y); if (r && z - g < (r[0] / 10 || 6)) { house = r; if (t < far - 1.5) { hit = null; who = null; far = t; } break; }
  }
  if (!hit && !who && !house) return null;
  const x = O.x + D.x * far, y = -(O.z + D.z * far), out = { names: [], info: [], measured: null, hash: "", text: "" };
  if (who) { out.hash = `char=${who}`; out.text = "người"; }
  else if (hit) {
    const v = vehicleOf(hit.object); out.names = namesOf(hit);
    if (v) { out.hash = `veh=${v}`; out.text = "xe"; }
    else if (hit.object.isSkinnedMesh && hit.object.userData.id) { out.hash = `char=${hit.object.userData.id}`; out.text = "người"; }
    else if ([hit.object.material].flat()[0]?.userData?.gm?.sign) { out.names = ["sign_frame_h"]; out.near = true; out.text = "biển hiệu do mã vẽ"; }
  }
  if (!out.hash && !out.names.length) out.names = standing(W.scene, T, x, -y);
  if (!out.hash) out.hash = `model=${out.names.join(",")}`;
  for (const st of C?.measured?.streets || []) {
    const [a, o] = st.f.inv(x, y); if (!(a > -20 && a < st.f.length + 20 && Math.abs(o) < 40)) continue;
    const ids = hit?.object.geometry?.userData?.ids, i = (hit?.faceIndex ?? 0) * 3, id = ids && ids.filter(([, n]) => n <= i).pop()?.[0];
    let row = id && id !== "street" ? measuredRow(st.doc, id, a, o) : null;
    if (!row && /tree|sign|lamp/.test(`${hit?.object.name} ${out.names}`)) { // (an instance: by where it stands)
      const m = new T.Matrix4(); if (hit.instanceId != null) hit.object.getMatrixAt(hit.instanceId, m); else m.setPosition(hit.point);
      const [p, q] = st.f.inv(m.elements[12], -m.elements[14]);
      for (const [k, [key]] of Object.entries(LISTS)) { const t = (st.doc[key] || []).find((t) => Math.hypot(t.a - p, t.o - q) < 0.6); if (t) { row = measuredRow(st.doc, `${k}@${t.a}`, p, q); break; } }
    }
    if (row) { out.measured = measuredInfo(st.doc, row); if (row.what === "cây") { out.names.unshift(...({ tamarind: ["tree_me"], dipterocarp: ["tree_dau"], hopea: ["tree_sao"] }[row.rows[0].sp] || [])); out.near = true; out.hash = `model=${out.names.join(",")}`; } break; }
  }
  if (house && !who && !out.measured) out.info.push(["Nhà", `cao ${r2(house[0] / 10) || "?"} m (${SRC[house[1]] || "chưa rõ chiều cao"}), ${(house.length - 2) / 2} góc`]);
  if (!who && !house && !out.measured && !out.names.length && O.y + D.y * far - W.surface(x, y) < 0.4) return null; // (the ground)
  out.info.push(["Chỗ", `${G.cityId} · ${r2(x)}, ${r2(y)} m`]);
  out.back = { city: G.cityId };
  return out;
}

if (globalThis.document && !location.pathname.includes("/dev/")) {
  const T3 = () => import(new URL("../js/vendor/three/three.module.js", import.meta.url).href);
  let on = false, bar = null, down = null;
  const say = (t, href) => {
    bar ||= document.body.appendChild(Object.assign(document.createElement("div"), { id: "vnciv-inspect", role: "status" }));
    bar.style.cssText = "position:fixed;left:50%;top:72px;transform:translateX(-50%);z-index:99999;padding:10px 16px;border-radius:10px;background:#1b1d22;color:#fff;font:600 14px/1.4 system-ui,sans-serif;box-shadow:0 4px 18px #0006;pointer-events:auto";
    bar.textContent = t; bar.hidden = !t;
    if (href) bar.append(" ", Object.assign(document.createElement("a"), { href, target: "vnciv-kho", textContent: "Mở kho", style: "color:#ffd479" }));
  };
  const HELP = "Chọn vật để sửa: bấm vào người, xe, cây, nhà, đồ vật hoặc biển. Kéo chuột để nhìn quanh. Phím I hoặc Esc để thôi.";
  const set = (v) => { on = v; say(on ? HELP : ""); if (window.__game?.canvas) __game.canvas.style.cursor = on ? "crosshair" : ""; try { localStorage.setItem(ON, "1"); } catch { /* private mode */ } };
  addEventListener("keydown", (e) => {
    if (!window.__game?.world || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.("input, select, textarea, [contenteditable]")) return;
    const k = e.key.toLowerCase(); if (!(k === "i" || (on && k === "escape"))) return;
    if (k === "i" && !on && (__game.capture || Object.values(JSON.parse(localStorage.getItem("vnciv-game-keys") || "{}")).includes("i"))) return; // (the player's own I: the Controls tab waits for a key, or has given it away)
    e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) set(!on && k === "i");
  }, true);
  addEventListener("pointerdown", (e) => { down = on && e.button === 0 && e.target === window.__game?.canvas ? [e.clientX, e.clientY] : null; }, true);
  addEventListener("pointerup", async (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) { down = null; return; }
    down = null; e.stopImmediatePropagation(); __game.canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId: e.pointerId, pointerType: e.pointerType })); // (the game lets go without a blow)
    const got = await pick(__game, e, await T3()).catch((err) => (console.error("inspect:", err), null));
    if (!got) { say("Chỗ này là nền đất, đường hoặc trời, không có vật nào để mở. " + HELP); return; }
    window.name = "vnciv-game";
    localStorage.setItem(HIT, JSON.stringify({ ...got, t: Date.now() }));
    const href = new URL(`assets.html?from=game#${got.hash}`, import.meta.url).href, w = window.open(href, "vnciv-kho");
    if (w) { w.focus(); say(HELP); } else say("Trình duyệt chặn cửa sổ mới.", href);
  }, true);
  // (the open country's instances give up their matrices once drawn: kept here, only for who has used the picker before)
  if (localStorage.getItem(ON)) { const w = setInterval(async () => { if (!window.__game) return; clearInterval(w); const { InstancedBufferAttribute: I } = await T3(), was = I.prototype.onUpload; I.prototype.onUpload = function (cb) { return this.itemSize === 16 ? this : was.call(this, cb); }; }, 100); }
}
