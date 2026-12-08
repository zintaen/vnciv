// The asset manager (dev only, never built): every entity of the catalog (web/data/catalog) with its 2D look (the
// sprite the 2D map draws, and a live plan-oblique preview of the model as the map projects it), its 3D model (the
// kit pack through ext/game/assets.js, a rigged figure through ext/game/chars.js), its catalog fields, and an editor
// that saves into the entity's one definition (packs/<pack>.json or chars.json) through `pipeline serve`'s local API
// (pipeline/devapi.py), which then runs tools/regen.py. Open http://127.0.0.1:8765/dev/assets.html (?sandbox=1: saves
// go to a temporary copy, as the regress check does; #<archetype id> opens one).
import * as THREE from "../js/vendor/three/three.module.js";
import * as K from "../js/ext/game/assets.js";
import * as C from "../js/ext/game/chars.js";
import { obliqueMatrix } from "../js/ext/twofive/proj.js";

const P = new URLSearchParams(location.search);
const SB = P.get("sandbox") === "1" ? "&sandbox=1" : "";
const base = new URL("../", location.href).href;
K.configure({ base }); C.configure({ base });
const DOM_VI = { person: "Người", vehicle: "Xe", vessel: "Tàu thuyền", aircraft: "Máy bay", rail: "Tàu hỏa", animal: "Động vật",
  flora: "Cây cối", building: "Công trình", structure: "Cấu trúc", prop: "Đồ vật", fx: "Hiệu ứng" };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const getJ = (u) => fetch(u, { cache: "no-store" }).then((r) => (r.ok ? r.json() : r.json().catch(() => ({})).then((j) => Promise.reject(new Error(j.error || `${u}: ${r.status}`)))));

// --- the catalog and the 2D sprites --------------------------------------------------------------------------------
const index = await getJ("../data/catalog/index.json");
let all = [];
const loadCatalog = async () => { all = (await Promise.all(Object.values(index.domains).map((d) => getJ(`../data/catalog/${d.file}`)))).flatMap((d) => d.archetypes); };
await loadCatalog();
const spr = await getJ("../assets/twofive/sprites.json");
const sheets = new Map();
const sheet = (f) => {
  if (!sheets.has(f)) sheets.set(f, new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = `../assets/twofive/${f}`; }));
  return sheets.get(f);
};
const spriteOf = (a) => [a.visual.sprite, a.visual.lod_far, a.visual.model].find((n) => n && spr.models[n]) || null;
/** The sprite's first cell (paint 0, heading 0): the finest sheet that has it, else the base sheet. */
function cellOf(name, fine) {
  if (fine) for (const mp of [...(spr.mips || [])].reverse()) { const c = mp.cells[name]?.[0]; if (c) return { c, file: mp.files[c[6]] }; }
  return spr.models[name] ? { c: spr.models[name].cells[0], file: spr.file } : null;
}
async function drawSprite(cv, name, fine) {
  const g = cv.getContext("2d"), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  const e = name && cellOf(name, fine), im = e && (await sheet(e.file));
  if (!im) return false;
  const [x, y, w, h] = e.c, k = Math.min((W - 4) / w, (H - 4) / h, fine ? 4 : 8);
  g.imageSmoothingEnabled = k < 1;
  g.drawImage(im, x, y, w, h, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
  return true;
}

// --- the list ------------------------------------------------------------------------------------------------------
for (const d of Object.keys(index.domains)) $("#dom").add(new Option(`${DOM_VI[d] || d} (${index.domains[d].count})`, d));
function renderList() {
  const q = $("#q").value.trim().toLowerCase(), dom = $("#dom").value;
  const rows = all.filter((a) => (!dom || a.domain === dom) && (!q || `${a.id} ${a.name.vi} ${a.name.en}`.toLowerCase().includes(q)));
  $("#list").innerHTML = rows.map((a) => `<div class="row" data-id="${esc(a.id)}"><canvas width="72" height="72"></canvas><div class="t"><b>${esc(a.name.vi)}</b><small>${esc(a.id)}</small></div></div>`).join("");
  $("#list").querySelectorAll(".row").forEach((r) => {
    r.onclick = () => { location.hash = r.dataset.id; };
    const a = byId(r.dataset.id); drawSprite(r.querySelector("canvas"), spriteOf(a), false);
  });
  $("#count").textContent = `${rows.length} / ${all.length} thực thể`;
  window.__assets.count = rows.length;
}
const byId = (id) => all.find((a) => a.id === id);
$("#q").oninput = renderList; $("#dom").onchange = renderList;

// --- 3D (one scene; the 3D view and the plan-oblique 2D preview are two cameras on it) ---------------------------------
const cv3 = document.createElement("canvas"); cv3.id = "view3d";
const cvF = document.createElement("canvas"); cvF.id = "flat"; cvF.width = cvF.height = 400;
const R = new THREE.WebGLRenderer({ canvas: cv3, antialias: true });
R.outputColorSpace = THREE.SRGBColorSpace; R.shadowMap.enabled = true; R.setPixelRatio(Math.min(devicePixelRatio, 2));
const RF = new THREE.WebGLRenderer({ canvas: cvF, antialias: true, alpha: true }); RF.setPixelRatio(1); RF.setClearColor(0, 0);
const scene = new THREE.Scene(); scene.background = new THREE.Color("#cfd6d8");
const sun = new THREE.DirectionalLight("#fff4e6", 2.4); sun.position.set(4, 8, 6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
scene.add(new THREE.HemisphereLight("#dfe8f2", "#8c8270", 1.1), sun, sun.target);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#b8b3a6" }));
ground.receiveShadow = true; ground.layers.set(1); scene.add(ground);
const cam = new THREE.PerspectiveCamera(35, 1, 0.05, 5000); cam.layers.enable(1);
const flatCam = new THREE.Camera();
const orbit = { yaw: 0.7, pitch: 0.35, dist: 5, target: new THREE.Vector3() };
let obj = null, fig = null, box = new THREE.Box3();
function place() {
  const { yaw, pitch, dist, target } = orbit;
  cam.position.set(target.x + dist * Math.cos(pitch) * Math.sin(yaw), target.y + dist * Math.sin(pitch), target.z + dist * Math.cos(pitch) * Math.cos(yaw));
  cam.lookAt(target);
}
let drag = null;
cv3.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; cv3.setPointerCapture(e.pointerId); };
cv3.onpointermove = (e) => { if (!drag) return; orbit.yaw -= (e.clientX - drag[0]) * 0.01; orbit.pitch = Math.max(-0.2, Math.min(1.5, orbit.pitch + (e.clientY - drag[1]) * 0.01)); drag = [e.clientX, e.clientY]; place(); };
cv3.onpointerup = () => { drag = null; };
cv3.onwheel = (e) => { e.preventDefault(); orbit.dist *= Math.exp(e.deltaY * 0.001); place(); };
const rgb = (hx) => [1, 3, 5].map((o) => parseInt(hx.slice(o, o + 2), 16) / 255);

function show(o) {
  if (obj) { scene.remove(obj); obj.traverse?.((n) => { if (n.isInstancedMesh) n.dispose(); }); }
  obj = o; scene.add(o); o.traverse((n) => { n.castShadow = true; });
  o.updateMatrixWorld(true); box.setFromObject(o);
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1, 0.5));
  const size = box.getSize(new THREE.Vector3()), span = Math.max(size.x, size.y, size.z, 0.3);
  box.getCenter(orbit.target); orbit.dist = span * 2.2;
  ground.scale.set(span * 6, 1, span * 6); ground.position.set(orbit.target.x, 0, orbit.target.z);
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.1, far: span * 20 });
  sun.position.set(orbit.target.x + span * 2, span * 4, orbit.target.z + span * 3); sun.target.position.copy(orbit.target);
  sun.shadow.camera.updateProjectionMatrix(); cam.far = span * 50; cam.near = span / 200; cam.updateProjectionMatrix(); place();
  // the 2D preview: the map's plan-oblique projection (twofive/proj.js) at the baked sprite's first heading (a turning
  // figure faces east, a still one is unturned: twofive/bake.js), fitted to the model
  const turn = (spr.models[spriteOf(ed.a)]?.headings || 1) > 1 ? Math.PI / 2 : 0, rot = new THREE.Matrix4().makeRotationY(turn);
  const b = box.clone().applyMatrix4(rot), sz = b.getSize(new THREE.Vector3());
  const A = [1, 0, 0, -1, 0, 0], W = cvF.width, zc = (b.min.z + b.max.z) / 2, hc = (b.min.y + b.max.y) / 2;
  const s = 0.85 * Math.min(W / Math.max(0.1, sz.x), W / Math.max(0.1, sz.z + 0.8 * sz.y));
  const M = new THREE.Matrix4().fromArray(obliqueMatrix({ x: (b.min.x + b.max.x) / 2, y: zc - 0.8 * hc, scale: s, w: W, h: W }, A, new Array(16)));
  flatCam.projectionMatrix.copy(M.multiply(rot));
  flatCam.projectionMatrixInverse.copy(flatCam.projectionMatrix).invert();
}
let last = performance.now();
R.setAnimationLoop((now) => {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  fig?.update(dt);
  if (!cv3.isConnected) return;
  const w = cv3.clientWidth, h = cv3.clientHeight;
  if (cv3.width !== Math.round(w * R.getPixelRatio())) { R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
  R.render(scene, cam); RF.render(scene, flatCam);
});

/** The 3D object of an entity as the game draws it: a kit model (paints on its tinted parts), or its rigged figure. */
async function build3d(a, rec, geo = null) {
  if (a.visual.chars) {
    await C.loadChars(); await C.loadChar(a.visual.chars);
    fig = C.character(a.visual.chars, { paints: rec.paints, skin: rec.skin, hair: rec.hair || undefined, hat: rec.hat ?? null });
    fig.object.scale.setScalar(rec.scale); fig.play("idle", 0);
    const g = new THREE.Group(); g.add(fig.object); return g;
  }
  fig = null;
  if (!a.visual.model) return new THREE.Group();
  let as = null;
  if (geo) as = { geometry: geo, material: K.kitMaterial() };
  else { await K.loadPack(a.visual.pack); as = K.getAsset(a.visual.model); }
  if (!as) throw new Error(`no model ${a.visual.model} in pack ${a.visual.pack}`);
  const m = new THREE.InstancedMesh(as.geometry, as.material, 1);
  m.setMatrixAt(0, new THREE.Matrix4());
  const pair = (rec.life?.paints || [])[ed.pair || 0], pa = new THREE.InstancedBufferAttribute(new Float32Array(pair ? rgb(pair[0]) : [1, 1, 1]), 3);
  const pb = new THREE.InstancedBufferAttribute(new Float32Array(pair?.[1] ? rgb(pair[1]) : [1, 1, 1]), 3);
  as.geometry.setAttribute("paintA", pa); as.geometry.setAttribute("paintB", pb);
  K.dress(m); m.frustumCulled = false;
  return m;
}

// --- the detail and the editor ---------------------------------------------------------------------------------------
const ed = { a: null, kind: null, name: null, rec: null, pair: 0, geo: null };
const lodJ = getJ("../assets/game/lod.json"), kitJ = getJ("../assets/game/kit.json");
async function filesOf(a) {
  const out = [];
  if (a.visual.chars) {
    const m = await C.loadChars().then(() => getJ("../assets/game/chars/chars.json"));
    for (const k of C.charFiles(m, a.visual.chars)) out.push([`web/assets/game/chars/${m.files[k].file}`, "GLB nhân vật"]);
  }
  if (a.visual.model) {
    const kit = await kitJ, lod = (await lodJ).assets[a.visual.model];
    out.push([`web/assets/game/${kit.packs[a.visual.pack].file}`, `GLB gói ${a.visual.pack} (LOD0, mọi mẫu trong gói)`]);
    for (const l of lod?.lods || []) if (l.level) out.push([`web/assets/game/${l.file}`, `GLB LOD${l.level}`]);
  }
  const s = spriteOf(a);
  if (s) {
    out.push([`web/assets/twofive/${spr.file}`, "ảnh sprite 2D (cả tấm)"]);
    const f = cellOf(s, true); if (f && f.file !== spr.file) out.push([`web/assets/twofive/${f.file}`, "ảnh sprite 2D mịn (cả tấm)"]);
  }
  return out;
}
const row = (k, v) => `<tr><td>${k}</td><td>${v}</td></tr>`;
const J = (v) => `<code>${esc(JSON.stringify(v))}</code>`;
const swatches = (ps) => (ps || []).map((p) => [p].flat().map((c) => `<span title="${esc(c)}" style="display:inline-block;width:14px;height:14px;border:1px solid #888;background:${esc(c)}"></span>`).join("")).join(" &nbsp; ");
function infoTable(a) {
  const v = a.visual, p = a.provenance || {};
  return `<table>${row("id", `<code>${esc(a.id)}</code>`)}${row("tên", `${esc(a.name.vi)} / ${esc(a.name.en)}`)}
    ${row("nhóm", `${esc(DOM_VI[a.domain] || a.domain)} › ${esc(a.class)} › ${esc(a.kind)}`)}
    ${row("kích thước thật (m)", `${J(v.scale?.true_m)} <span class="muted">x, cao, dài; đơn vị ký hiệu 2D ${esc(v.scale?.unit || "-")}</span>`)}
    ${row("màu sơn", swatches(v.paints) || "-")}${row("phần nhuộm (tint)", J(v.tint))}${row("tam giác", v.tris)}
    ${row("mẫu 3D", `${J(v.model)} gói ${J(v.pack)} LOD ${J(v.lods)}`)}${row("nhân vật (chars)", `${J(v.chars)} xa: ${J(v.lod_far)}`)}
    ${row("sprite 2D", `${J(v.sprite)} sticker ${J(v.stickers)}`)}${row("di chuyển", J(a.motion))}${row("nơi sống", J(a.habitat))}
    ${row("thời gian", J(a.time))}${row("nhóm đi cùng", J(a.group))}${row("tỉ lệ", J(a.share))}
    ${row("nguồn gốc", `<b>${esc(p.nature)}</b> ${esc(p.note)}<br>${(p.sources || []).map((s) => (s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title))).join("<br>")}`)}</table>`;
}
function formHtml() {
  const r = ed.rec, life = { ...(r.life || {}) };
  delete life.paints;
  if (ed.kind === "char") {
    return `<label>Ghi chú (tên tiếng Việt đứng trước dấu “:”)</label><input type="text" id="e-note" value="${esc(r.note)}">
      <div class="paint">Màu A <input type="color" id="e-pa" value="${esc(r.paints[0])}"> Màu B <input type="color" id="e-pb" value="${esc(r.paints[1])}">
      Da <input type="color" id="e-skin" value="${esc(r.skin)}"></div>
      <label>Tóc</label><select id="e-hair">${[r.hair, ...ed.hairs].filter((x, i, l) => l.indexOf(x) === i).map((h) => `<option ${h === r.hair ? "selected" : ""}>${esc(h)}</option>`).join("")}</select>
      <label>Mũ</label><select id="e-hat"><option value="">(không)</option>${ed.props.filter((p) => p.startsWith("hat_")).map((h) => `<option ${h === r.hat ? "selected" : ""}>${h}</option>`).join("")}</select>
      <label>Tỉ lệ cơ thể (cao ≈ 1,66 m × tỉ lệ; 0,5–1,5)</label><input type="text" id="e-scale" value="${r.scale}">
      <label>Tham số “life” (JSON: vùng, nơi, giờ, tháng, nhóm, tỉ lệ)</label><textarea id="e-life">${esc(JSON.stringify(life, null, 1))}</textarea>`;
  }
  const ps = r.life?.paints || [];
  return `<label>Ghi chú (tên tiếng Việt đứng trước dấu “:”)</label><input type="text" id="e-note" value="${esc(r.note)}">
    <label>Màu sơn (cặp A, B cho phần nhuộm; cặp đầu là mặc định; ◉ = xem trước)</label>
    <div id="e-paints">${ps.map((p, i) => `<div class="paint"><input type="radio" name="pp" value="${i}" ${i === ed.pair ? "checked" : ""}>
      <input type="color" value="${esc(p[0])}"><input type="color" value="${esc(p[1] || "#5b3a24")}"><button data-del="${i}">xóa</button></div>`).join("")}</div>
    <button id="e-addp">+ cặp màu</button> ${r.tint?.length ? "" : `<span class="muted">(mẫu này không có phần nhuộm: màu sơn không đổi hình)</span>`}
    <label>Kích thước (m) — đo từ GLB, chỉ đọc; muốn đổi thì thay tệp GLB</label><input type="text" value="${esc(JSON.stringify(r.size))}" disabled>
    <label>Tham số “life” (JSON: vùng, nơi, giờ, tháng, nhóm, tỉ lệ, sticker…)</label><textarea id="e-life">${esc(JSON.stringify(life, null, 1))}</textarea>`;
}
/** The record the form holds (throws on bad JSON). */
function collect() {
  const r = structuredClone(ed.rec), life = JSON.parse($("#e-life").value || "{}");
  r.note = $("#e-note").value;
  if (ed.kind === "char") {
    r.paints = [$("#e-pa").value, $("#e-pb").value]; r.skin = $("#e-skin").value; r.hair = $("#e-hair").value; r.hat = $("#e-hat").value || null;
    r.scale = Number($("#e-scale").value.replace(",", ".")); r.life = life;
  } else {
    const ps = [...document.querySelectorAll("#e-paints .paint")].map((d) => [...d.querySelectorAll("input[type=color]")].map((i) => i.value));
    r.life = { ...life, ...(ps.length || r.life?.paints ? { paints: ps } : {}) };
  }
  return r;
}
const status = (t, cls = "") => { const s = $("#status"); s.textContent = t; s.className = cls; };
let previewT = 0, gen = 0;
async function preview() {
  const my = ++gen;
  try {
    const r = collect();
    const o = await build3d(ed.a, r, ed.geo);
    if (my === gen) show(o);
    status("Xem trước: chưa lưu", "muted");
  } catch (e) { status(`Chưa xem trước được: ${e.message}`, "err"); }
}
function wireForm() {
  const f = $("#form");
  f.oninput = () => { clearTimeout(previewT); previewT = setTimeout(preview, 150); };
  f.onclick = (e) => {
    const t = e.target;
    if (t.name === "pp") { ed.pair = +t.value; preview(); }
    if (t.dataset.del) { e.preventDefault(); ed.rec = collect(); ed.rec.life.paints.splice(+t.dataset.del, 1); ed.pair = 0; $("#form").innerHTML = formHtml(); preview(); }
    if (t.id === "e-addp") { e.preventDefault(); ed.rec = collect(); (ed.rec.life ||= {}).paints = [...(ed.rec.life.paints || []), ["#b8322a", "#2a2622"]]; $("#form").innerHTML = formHtml(); preview(); }
  };
}

async function save() {
  let rec;
  try { rec = collect(); } catch (e) { return status(`JSON sai: ${e.message}`, "err"); }
  status("Đang lưu và chạy regen…");
  const r = await fetch(`/dev-api/entity?x=1${SB}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind: ed.kind, id: ed.name, record: rec }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return status(`Không lưu: ${j.error || r.status}`, "err");
  ed.rec = (await getJ(`/dev-api/source?kind=${ed.kind}&id=${encodeURIComponent(ed.name)}${SB}`)).record;
  if (!SB) { await loadCatalog(); $("#info").innerHTML = infoTable(byId(ed.a.id) || ed.a); }
  status(`Đã lưu ${j.saved}${j.sandbox ? " (sandbox)" : ""}${j.regen_ok === false ? ` — regen LỖI: ${j.regen.join(" ")}` : j.regen ? " — regen xong" : ""}. Ảnh sprite 2D đã nướng chỉ đổi khi chạy lại tools/twofive_bake.py.`, j.regen_ok === false ? "err" : "ok");
  window.__assets.saved = j;
}

async function swapFile(path, input) {
  const f = input.files[0];
  if (!f) return status("Chọn tệp trước", "err");
  status(`Đang thay ${path}…`);
  const r = await fetch(`/dev-api/file?path=${encodeURIComponent(path)}${SB}`, { method: "POST", body: f });
  const j = await r.json().catch(() => ({}));
  status(r.ok ? `Đã thay ${path}${j.note ? ` — ${j.note}` : ""}${j.regen_ok === false ? " — regen LỖI" : ""}. Tải lại trang để xem.` : `Không thay: ${j.error || r.status}`, r.ok ? "ok" : "err");
}
/** A chosen GLB of the entity's pack, previewed before it is saved. */
async function previewGlb(input) {
  const f = input.files[0];
  if (!f || !ed.a.visual.model || !/\.glb(\.gz)?$/.test(f.name)) return;
  let buf = await f.arrayBuffer();
  if (f.name.endsWith(".gz")) buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const geos = await K.parsePack(buf);
  ed.geo = geos.get(ed.a.visual.model) || null;
  if (!ed.geo) return status(`Tệp mới không có mẫu ${ed.a.visual.model}`, "err");
  await preview(); status("Xem trước GLB mới: chưa lưu", "muted");
}

async function open(id) {
  const a = byId(id);
  if (!a) return;
  document.querySelectorAll("#list .row").forEach((r) => r.classList.toggle("on", r.dataset.id === id));
  Object.assign(ed, { a, kind: a.visual.chars ? "char" : a.visual.model ? "kit" : null, name: a.visual.chars || a.visual.model, pair: 0, geo: null });
  const d = $("#detail");
  d.innerHTML = `<h2 style="margin:0 0 8px">${esc(a.name.vi)} <small class="muted">${esc(a.id)}</small></h2>
    <div class="views"><div class="box"><h3>2D: sprite bản đồ vẽ</h3><canvas id="sprite" width="400" height="400"></canvas><p class="muted" id="sp-note"></p></div>
    <div class="box"><h3>2D: xem trước trực tiếp</h3><div id="flat-host"></div><p class="muted">Mẫu 3D chiếu xiên như bản đồ (twofive/proj.js), theo chỉnh sửa.</p></div>
    <div class="box"><h3>3D: kéo để xoay, cuộn để phóng</h3><div id="v3-host"></div></div></div>
    <div class="grid2"><div class="box"><h3>Thông tin trong danh mục</h3><div id="info">${infoTable(a)}</div></div>
    <div class="box form"><h3>Chỉnh sửa: ${ed.kind === "char" ? "chars.json" : ed.kind ? `packs/${esc(a.visual.pack)}.json` : "(không có nguồn sửa được)"} › ${esc(ed.name)}</h3><div id="form"></div>
    <p><button class="main" id="save">Lưu</button><span id="status"></span></p>
    <h3 style="margin-top:14px">Tệp (thay bằng tệp mới, cùng đường dẫn)</h3><ul class="files" id="files"></ul></div></div>`;
  $("#flat-host").append(cvF); $("#v3-host").append(cv3);
  const sp = spriteOf(a);
  $("#sp-note").textContent = (await drawSprite($("#sprite"), sp, true)) ? `${sp} (ảnh đã nướng)` : "Chưa có sprite đã nướng: bản đồ vẽ sticker.";
  if (!ed.kind) { $("#form").textContent = "Thực thể này chưa có mẫu 3D hay nhân vật."; return; }
  if (ed.kind === "char") { const m = await getJ("../assets/game/chars/chars.json"); ed.hairs = m.hairs; ed.props = Object.keys(m.props); }
  ed.rec = (await getJ(`/dev-api/source?kind=${ed.kind}&id=${encodeURIComponent(ed.name)}${SB}`)).record;
  $("#form").innerHTML = formHtml(); wireForm();
  $("#save").onclick = save;
  $("#files").innerHTML = (await filesOf(a)).map(([p, what], i) => `<li><code>${esc(p)}</code> <span class="muted">${what}</span><br>
    <input type="file" id="f${i}" accept="${p.endsWith(".glb.gz") ? ".glb,.gz" : "." + p.split(".").pop()}"> <button data-path="${esc(p)}" data-i="${i}">Thay tệp</button></li>`).join("");
  $("#files").onclick = (e) => { const p = e.target.dataset.path; if (p) swapFile(p, $(`#f${e.target.dataset.i}`)); };
  $("#files").onchange = (e) => previewGlb(e.target);
  await preview();
  window.__assets.opened = id;
}

window.__assets = { count: 0, open: (id) => open(id), opened: null, saved: null, collect: () => collect(), save: () => save() };
if (SB) $("#sandbox").style.display = "inline";
renderList();
addEventListener("hashchange", () => open(decodeURIComponent(location.hash.slice(1))));
if (location.hash.length > 1) await open(decodeURIComponent(location.hash.slice(1)));
window.__ready = true;
