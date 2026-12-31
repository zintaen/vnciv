// Main controller for the local Asset Studio dashboard (web/dev/assets.html).
// Preserves the regress contract (window.__ready, window.__assets, #list .row, #e-note, #save, #status)
// while adding CyberSkill dashboard views, single-model GLB upgrade, LOD/lighting/animation inspection,
// CDN sync tracking, local backups, and background pipeline job polling.
import { archetypeOfModel, fromGame, showPicked } from "./assets_from_game.js";
import { HIT } from "./inspect.js";
import { createViewer } from "./assets_viewer.js";
import { initVehiclesStudio } from "./assets_vehicles.js";
import { initPeopleStudio } from "./assets_people.js";
import { initPlain } from "./assets_plain.js";
import { SB, getDoc, loadReview, reviewGeneral, markOf, faultOf, dateOf, reviewCard, editPanel, markPill, markMatches, markOptions } from "./assets_edit.js";
import {
  DOM_VI,
  DOM_TONE,
  RESOURCE_GROUPS,
  ENTITY_GROUPS,
  groupById,
  groupForDomain,
  refSheetsStore,
  renderRefComparePaneHtml,
  wireRefCompareControls,
  ICONS,
  esc,
  fmtBytes,
  fmtInt,
  showToast,
  showConfirmDialog,
  renderOverviewHtml,
  renderCatalogBrowserHtml,
  renderDetailHtml,
  preflightDiffHtml,
  evaluatePreflight,
  formHtml,
  infoTableHtml,
  renderPacksHtml,
  renderTexturesHtml,
  renderPipelineHtml,
} from "./assets_ui.js";

const P = new URLSearchParams(location.search);
const SAND = P.get("sandbox") === "1";
const $ = (s, root = document) => root.querySelector(s);

const getJ = async (u) => {
  const r = await fetch(u, { cache: "no-store" });
  if (r.ok) return r.json();
  const j = await r.json().catch(() => ({}));
  throw new Error(j.error || `${u}: ${r.status}`);
};

const postJ = async (u, body) => {
  const r = await fetch(u, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `${u}: ${r.status}`);
  return j;
};

const viewer = createViewer();
const vehiclesStudio = initVehiclesStudio({
  viewer,
  getOverview: () => S.ov,
  refreshOverview: async () => {
    await refreshOverview();
    return S.ov;
  },
});
/** What an edit changes on the 2D and 2.5D maps shows once its picture is baked again: offered after a save. */
function offerRebake(sprite) {
  if (S.spr?.models?.[sprite]) {
    showToast({ title: "Ảnh trên bản đồ 2D và 2.5D chưa đổi", description: SAND ? "Ở chế độ thử không nướng lại ảnh được." : `Nướng lại ảnh ${sprite} để bản đồ thấy thay đổi (vài phút).`, tone: "info", timeout: SAND ? 6500 : 0, // (stays until pressed or closed)
      ...(SAND ? {} : { actionLabel: "Nướng lại ảnh 2D", onAction: () => runJob("bake2d-one", null, sprite) }) });
  }
}
const peopleStudio = initPeopleStudio({ viewer, rebake: (sprite) => offerRebake(sprite) });

const S = {
  view: "overview",
  index: null,
  all: [],
  entities: [],
  entityGroup: "",
  spr: null,
  kit: null,
  lod: null,
  chars: null,
  vehiclesManifest: null,
  ov: null,
  filteredRows: [],
  queueTab: "review",
  reviewMark: "fix",
  reviewGroup: "",
  browserMode: "grid",
  packFilter: "all",
  packQuery: "",
  texGroup: "all",
  texQuery: "",
  texBust: Date.now(),
  activeJob: null,
  jobs: [],
  jobTimer: 0,
  ed: {
    a: null,
    kind: null,
    name: null,
    rec: null,
    pair: 0,
    hairs: [],
    props: [],
    clips: [],
    lods: [],
    activeLod: 0,
    staged: null,
    compareMode: "old",
    refViewMode: "3d",
    refSource: "auto",
    previewStats: null,
    transformOpts: { rotate_y: 0, scale: 1, target_height: 0, snap_ground: true, center_xz: true },
  },
};

const sheets = new Map();
function clearSheetCache() { sheets.clear(); }
function sheet(f) {
  if (!sheets.has(f)) {
    sheets.set(f, new Promise((ok) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => ok(null);
      i.src = `../assets/twofive/${f}?v=${S.texBust}`;
    }));
  }
  return sheets.get(f);
}

const spriteOf = (a) => [a.visual?.sprite, a.visual?.lod_far, a.visual?.model, a.visual?.chars && `char_${a.visual.chars}`].find((n) => n && S.spr?.models?.[n]) || null;
const spriteTurn = (a) => ((S.spr?.models?.[spriteOf(a)]?.headings || 1) > 1 ? Math.PI / 2 : 0);
const byId = (id) => S.all.find((a) => a.id === id);

function cellOf(name, fine) {
  if (!S.spr) return null;
  if (fine) {
    for (const mp of [...(S.spr.mips || [])].reverse()) {
      const c = mp.cells[name]?.[0];
      if (c) return { c, file: mp.files[c[6] ?? 0] };
    }
  }
  const c = S.spr.models[name]?.cells?.[0];
  return c ? { c, file: S.spr.files?.[c[6] ?? 0] || S.spr.file } : null;
}

async function drawSprite(cv, name, fine) {
  if (!cv) return false;
  const g = cv.getContext("2d");
  const W = cv.width;
  const H = cv.height;
  g.clearRect(0, 0, W, H);
  const e = name && cellOf(name, fine);
  const im = e && (await sheet(e.file));
  if (!im) return false;
  const [x, y, w, h] = e.c;
  const k = Math.min((W - 4) / w, (H - 4) / h, fine ? 4 : 8);
  g.imageSmoothingEnabled = k < 1;
  g.drawImage(im, x, y, w, h, (W - w * k) / 2, (H - h * k) / 2, w * k, h * k);
  return true;
}

async function loadVehiclesManifestSafe() {
  if (S.ov?.vehicles_manifest === false) return null;
  try {
    const r = await fetch("../assets/game/vehicles/manifest.json", { cache: "no-store" });
    return r.ok ? r.json() : null;
  } catch {
    return null;
  }
}

async function loadData(reloadOv = true) {
  const [index, spr, kit, lod, chars] = await Promise.all([
    getJ("../data/catalog/index.json"),
    getJ("../assets/twofive/sprites.json"),
    getJ("../assets/game/kit.json"),
    getJ("../assets/game/lod.json"),
    getJ("../assets/game/chars/chars.json"),
  ]);
  S.index = index;
  S.spr = spr;
  S.kit = kit;
  S.lod = lod;
  S.chars = chars;
  S.all = (await Promise.all(Object.values(index.domains).map((d) => getJ(`../data/catalog/${d.file}`)))).flatMap((d) => d.archetypes);
  S.entities = S.all.filter((a) => a.domain !== "person" && a.domain !== "vehicle");
  if (reloadOv) await refreshOverview();
  S.vehiclesManifest = await loadVehiclesManifestSafe();
  await refSheetsStore.load({ ov: S.ov, vehiclesManifest: S.vehiclesManifest });
  await loadReview();
  updateNavBadges();
}

async function refreshOverview() {
  try {
    S.ov = await getJ(`/dev-api/overview?x=1${SB}`);
    window.__assets.overview = S.ov;
  } catch (e) {
    S.ov = null;
    console.warn("overview:", e);
  }
  updateNavBadges();
}

function updateNavBadges() {
  const vehCount = S.vehiclesManifest?.total_vehicles
    ?? Object.keys(S.vehiclesManifest?.vehicles || {}).length
    ?? (S.ov?.vehicles_total || 0);
  const peopleCount = Object.keys(S.chars?.characters || {}).length;
  const totalCount = vehCount + peopleCount + S.entities.length;
  if ($("#nav-total-count")) $("#nav-total-count").textContent = String(totalCount || S.entities.length);

  for (const g of ENTITY_GROUPS) {
    const el = $(`#${g.badgeId}`);
    if (!el) continue;
    const n = S.entities.filter((a) => g.domains.includes(a.domain)).length;
    el.textContent = String(n);
  }

  $("#nav-packs-count").textContent = String(S.ov?.packs?.length ?? Object.keys(S.kit?.packs || {}).length);
  $("#nav-tex-count").textContent = String(S.ov?.textures?.length ?? "-");
  const dirty = (S.ov?.cdn?.dirty || []).length;
  const cdnEl = $("#nav-cdn-badge");
  cdnEl.textContent = dirty ? `${dirty} chờ` : "Sạch";
  vehiclesStudio.setBadgeFromOverview(S.ov);
  peopleStudio.setBadgeFromChars(S.chars);
}

function populateFilters() {
  const packCounts = new Map();
  for (const a of S.entities) {
    if (a.visual?.pack) packCounts.set(a.visual.pack, (packCounts.get(a.visual.pack) || 0) + 1);
  }
  const packSel = $("#pack-filter");
  const curPack = packSel.value;
  packSel.innerHTML = '<option value="">Mọi gói 3D</option>';
  for (const p of [...packCounts.keys()].sort()) {
    packSel.add(new Option(`${p} (${packCounts.get(p)})`, p));
  }
  packSel.value = packCounts.has(curPack) ? curPack : "";
}

// --- Theme ----------------------------------------------------------------------------------------------------------
function syncThemeUI() {
  const cur = document.documentElement.dataset.theme || "light";
  document.querySelectorAll("#theme-switch [data-theme-val]").forEach((b) => {
    if (b.dataset.themeVal === cur) b.setAttribute("data-pressed", "");
    else b.removeAttribute("data-pressed");
  });
}

function setTheme(val) {
  document.documentElement.dataset.theme = val;
  try { localStorage.setItem("vnciv-assets-theme", val); } catch {}
  syncThemeUI();
  viewer.refreshTheme();
}

// --- Entity List Filtering & Catalog Browser ------------------------------------------------------------------------
function filterEntities() {
  const q = ($("#q").value || "").trim().toLowerCase();
  const grp = groupById(S.entityGroup);
  const uf = $("#uf").value;
  const pk = $("#pack-filter").value;
  const sort = $("#sort").value;
  const kitAssets = S.kit?.assets || {};

  const rows = S.entities.filter((a) => {
    if (grp?.domains?.length && !grp.domains.includes(a.domain)) return false;
    if (pk && a.visual.pack !== pk) return false;
    if (!markMatches(a.id, $("#rev").value)) return false;
    if (uf === "non_pbr" && !(a.visual.model && !kitAssets[a.visual.model]?.pbr)) return false;
    if (uf === "pbr" && !(a.visual.model && kitAssets[a.visual.model]?.pbr)) return false;
    if (uf === "has_6view" && !refSheetsStore.lookup(a.domain, [a.visual.model, a.id]).hasAny) return false;
    if (uf === "no_6view" && refSheetsStore.lookup(a.domain, [a.visual.model, a.id]).hasAny) return false;
    if (uf === "no_sprite" && spriteOf(a)) return false;
    if (uf === "tinted" && !(a.visual.tint?.length)) return false;
    if (q && !`${a.id} ${a.name.vi} ${a.name.en} ${a.visual.pack || ""} ${a.visual.model || ""}`.toLowerCase().includes(q)) return false;
    return true;
  });

  if (sort === "tris_desc") rows.sort((a, b) => (b.visual.tris || 0) - (a.visual.tris || 0));
  else if (sort === "tris_asc") rows.sort((a, b) => (a.visual.tris || 0) - (b.visual.tris || 0));
  else if (sort === "pack") rows.sort((a, b) => (a.visual.pack || "zzz").localeCompare(b.visual.pack || "zzz") || a.name.vi.localeCompare(b.name.vi, "vi"));
  else rows.sort((a, b) => a.name.vi.localeCompare(b.name.vi, "vi"));

  S.filteredRows = rows;
  const grpBar = $("#entity-group-bar");
  const grpBadge = $("#entity-group-badge");
  if (grpBar && grpBadge) {
    grpBar.hidden = !grp;
    if (grp) {
      grpBadge.dataset.tone = grp.tone || "primary";
      const lbl = $(".cs-badge-label", grpBadge);
      if (lbl) lbl.textContent = `${grp.label} (${rows.length})`;
    }
  }
  const hasFilter = !!(q || S.entityGroup || uf || pk || $("#rev").value);
  $("#btn-reset-filters").hidden = !hasFilter;
  return rows;
}

function renderList() {
  const rows = filterEntities();
  const kitAssets = S.kit?.assets || {};
  $("#list").innerHTML = rows.map((a) => {
    const isPbr = !!kitAssets[a.visual.model]?.pbr;
    const has6v = refSheetsStore.lookup(a.domain, [a.visual.model, a.id]).hasAny;
    const on = S.ed.a?.id === a.id ? " on" : "";
    const pbrPill = isPbr
      ? '<span class="studio-row-pill" data-pbr="1">PBR</span>'
      : `<span class="studio-row-pill">${fmtInt(a.visual.tris || 0)}</span>`;
    const sixPill = has6v ? '<span class="studio-row-pill" data-6v="1" title="Có ảnh 6 góc">6V</span>' : "";
    return `<div class="row${on}" role="option" aria-selected="${on ? "true" : "false"}" data-id="${esc(a.id)}">
      <canvas width="72" height="72"></canvas>
      <div class="t"><b>${esc(a.name.vi)}</b><small>${esc(a.id)}</small></div>
      <div class="studio-row-pills">${markOf(a.id) ? markPill(a.id) : sixPill + pbrPill}</div>
    </div>`;
  }).join("");

  $("#list").querySelectorAll(".row").forEach((r) => {
    r.onclick = () => { location.hash = r.dataset.id; };
    const a = byId(r.dataset.id);
    if (a) drawSprite(r.querySelector("canvas"), spriteOf(a), false);
  });

  $("#count").textContent = `${rows.length} / ${S.entities.length} thực thể`;
  window.__assets.count = rows.length;
  if (S.view === "entities" && !S.ed.a) renderCatalogBrowser();
}

function renderCatalogBrowser() {
  const host = $("#catalog-browser");
  const grp = groupById(S.entityGroup);
  const singleDomain = !!(grp && grp.domains.length === 1)
    || (S.filteredRows.length > 0 && new Set(S.filteredRows.map((r) => r.domain)).size <= 1);
  host.innerHTML = renderCatalogBrowserHtml({
    rows: S.filteredRows,
    viewMode: S.browserMode,
    kitAssets: S.kit?.assets || {},
    spriteOf,
    singleDomain,
    activeGroup: grp,
  });
  host.querySelectorAll("canvas[data-card-sprite]").forEach((cv) => {
    const name = cv.dataset.cardSprite;
    if (name) drawSprite(cv, name, true);
  });
  host.querySelectorAll("[data-browser-mode]").forEach((b) => {
    b.onclick = () => { S.browserMode = b.dataset.browserMode; renderCatalogBrowser(); };
  });
  host.querySelectorAll("[data-open-id]").forEach((el) => {
    el.onclick = () => { location.hash = el.dataset.openId; };
  });
}

// --- View Switching & Non-Entity Views ------------------------------------------------------------------------------
const ALL_VIEWS = ["overview", "entities", "vehicles", "people", "streets", "signs", "packs", "textures", "pipeline"];

function updateSidebarActiveState() {
  const navItems = document.querySelectorAll("#studio-nav .cs-side-nav-item");
  let activeView = S.view;
  let activeGroup = S.view === "entities" ? S.entityGroup : "";
  if (S.view === "entities" && S.ed.a && !S.entityGroup) {
    if (S.ed.a.domain === "person") activeView = "people";
    else if (S.ed.a.domain === "vehicle") activeView = "vehicles";
    else activeGroup = groupForDomain(S.ed.a.domain)?.id || "";
  }
  navItems.forEach((b) => {
    const match = b.dataset.entityGroup
      ? (S.view === "entities" && b.dataset.entityGroup === activeGroup)
      : (b.dataset.view === activeView && !(S.view === "entities" && activeGroup));
    if (match) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
}

function activateShellView(view) {
  const prevView = S.view;
  if (prevView === "vehicles" && view !== "vehicles") vehiclesStudio.leave();
  if (prevView === "people" && view !== "people") peopleStudio.leave();
  S.view = view;
  updateSidebarActiveState();
  for (const name of ALL_VIEWS) {
    $(`#view-${name}`).hidden = name !== view;
  }
  $("#studio-rail").classList.remove("open");
}

function setView(view, { keepDetail = false, clearHash = false } = {}) {
  activateShellView(view);
  if (clearHash && location.hash) {
    history.replaceState(null, "", location.pathname + location.search);
  }

  if (view === "overview") renderOverview();
  else if (view === "entities") {
    if (!keepDetail) {
      S.ed.a = null;
      window.__assets.opened = null;
      $("#detail").hidden = true;
      $("#catalog-browser").hidden = false;
      updateSidebarActiveState();
      renderCatalogBrowser();
    } else {
      $("#catalog-browser").hidden = !!S.ed.a;
      $("#detail").hidden = !S.ed.a;
      updateSidebarActiveState();
    }
  } else if (view === "streets") import("./assets_streets.js").then((m) => m.renderStreets($("#view-streets")));
  else if (view === "signs") import("./assets_signs.js").then((m) => m.renderSigns($("#view-signs")));
  else if (view === "vehicles") vehiclesStudio.render();
  else if (view === "people") peopleStudio.render();
  else if (view === "packs") renderPacks();
  else if (view === "textures") renderTextures();
  else if (view === "pipeline") renderPipeline();
}

async function openVehicleHash(vid) {
  if (S.view !== "vehicles") activateShellView("vehicles");
  await vehiclesStudio.openById(vid);
}

async function openCharHash(cid) {
  if (S.view !== "people") activateShellView("people");
  await peopleStudio.openById(cid);
}

function wireCommonActions(scope) {
  scope.querySelectorAll("[data-open-id]").forEach((el) => {
    el.onclick = () => { location.hash = el.dataset.openId; };
  });
  scope.querySelectorAll("[data-open-char]").forEach((el) => {
    el.onclick = () => {
      const cid = el.dataset.openChar || "man";
      location.hash = `char=${encodeURIComponent(cid)}`;
    };
  });
  scope.querySelectorAll("[data-jump-group]").forEach((el) => {
    el.onclick = () => {
      S.entityGroup = el.dataset.jumpGroup || "";
      $("#q").value = "";
      $("#global-q").value = "";
      $("#uf").value = $("#rev").value = "";
      $("#pack-filter").value = "";
      renderList();
      setView("entities", { clearHash: true });
    };
  });
  scope.querySelectorAll("[data-jump-domain]").forEach((el) => {
    el.onclick = () => {
      const g = groupForDomain(el.dataset.jumpDomain);
      S.entityGroup = g ? g.id : "";
      $("#uf").value = $("#rev").value = "";
      $("#pack-filter").value = "";
      renderList();
      setView("entities", { clearHash: true });
    };
  });
  scope.querySelectorAll("[data-jump-pack]").forEach((el) => {
    el.onclick = () => {
      $("#pack-filter").value = el.dataset.jumpPack;
      S.entityGroup = "";
      $("#uf").value = $("#rev").value = "";
      renderList();
      setView("entities", { clearHash: true });
    };
  });
  scope.querySelectorAll("[data-jump-view]").forEach((el) => {
    el.onclick = () => setView(el.dataset.jumpView, { clearHash: true });
  });
  scope.querySelectorAll("[data-run-job]").forEach((el) => {
    el.onclick = () => runJob(el.dataset.runJob);
  });
  scope.querySelectorAll("[data-run-lod]").forEach((el) => {
    el.onclick = () => runJob("lod", el.dataset.runLod);
  });
  scope.querySelectorAll("[data-bake-one]").forEach((el) => {
    el.onclick = () => runJob("bake2d-one", null, el.dataset.bakeOne);
  });
  scope.querySelectorAll("[data-rebake-asset]").forEach((el) => {
    el.onclick = () => runJob("rebake-asset", el.dataset.rebakePack || null, el.dataset.rebakeAsset);
  });
}

function renderOverview() {
  const el = $("#view-overview");
  const row = (key, name, group) => ({ key, name, group, mark: markOf(key), fault: faultOf(key), date: dateOf(key) });
  const rows = [
    ...Object.values(S.vehiclesManifest?.vehicles || {}).map((v) => row(`veh=${v.id}`, v.name, "vehicles")),
    ...Object.entries(S.chars?.characters || {}).map(([id, c]) => row(`char=${id}`, c.label_vi || id, "people")),
    // (people and vehicles drawn from the general kit: they have no page in the two studios, and open from here or the search)
    ...S.all.filter((a) => (a.domain === "person" || a.domain === "vehicle") && !a.visual?.chars).map((a) => row(a.id, `${a.name.vi} (mẫu chung)`, a.domain === "person" ? "people" : "vehicles")),
    ...S.entities.map((a) => row(a.id, a.name.vi, groupForDomain(a.domain)?.id)),
  ];
  el.innerHTML = renderOverviewHtml({
    review: { rows, general: reviewGeneral(), mark: S.reviewMark, group: S.reviewGroup },
    entities: S.entities,
    all: S.all,
    kitAssets: S.kit?.assets || {},
    ov: S.ov,
    vehiclesManifest: S.vehiclesManifest,
    charsDoc: S.chars,
    refSheets: refSheetsStore.data,
    queueTab: S.queueTab,
    spriteOf,
  });
  el.querySelectorAll("[data-review-mark]").forEach((b) => {
    b.onclick = () => { S.reviewMark = b.dataset.reviewMark; S.reviewGroup = ""; S.queueTab = "review"; renderOverview(); $("[data-review-filter]", el)?.scrollIntoView({ block: "start" }); $("[data-review-filter]", el)?.focus({ preventScroll: true }); };
  });
  el.querySelectorAll("[data-review-filter]").forEach((x) => {
    x.onchange = () => { S[x.dataset.reviewFilter === "mark" ? "reviewMark" : "reviewGroup"] = x.value; renderOverview(); $(`[data-review-filter="${x.dataset.reviewFilter}"]`, el).focus(); };
  });
  const qTabs = [...el.querySelectorAll("[data-queue-tab]")];
  const activateQTab = (tabEl, focusNext = false) => {
    const key = tabEl.dataset.queueTab;
    S.queueTab = key;
    renderOverview();
    if (focusNext) $(`[data-queue-tab="${CSS.escape(key)}"]`, $("#view-overview"))?.focus();
  };
  qTabs.forEach((t, idx) => {
    t.onclick = () => activateQTab(t, false);
    t.onkeydown = (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const n = qTabs.length;
      let nextIdx = -1;
      if (e.key === "ArrowRight") nextIdx = (idx + 1) % n;
      else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + n) % n;
      else if (e.key === "Home") nextIdx = 0;
      else if (e.key === "End") nextIdx = n - 1;
      if (nextIdx >= 0) {
        e.preventDefault();
        activateQTab(qTabs[nextIdx], true);
      }
    };
  });
  wireCommonActions(el);
}

function renderPacks() {
  const el = $("#view-packs");
  el.innerHTML = renderPacksHtml({
    packs: S.ov?.packs || [],
    filter: S.packFilter,
    query: S.packQuery,
    tools: S.ov?.tools || {},
  });
  const qEl = $("#pack-q", el);
  if (qEl) {
    qEl.oninput = () => { S.packQuery = qEl.value; renderPacks(); $("#pack-q", el)?.focus(); };
  }
  el.querySelectorAll("[data-pack-filter]").forEach((b) => {
    b.onclick = () => { S.packFilter = b.dataset.packFilter; renderPacks(); };
  });
  el.querySelectorAll("[data-swap-pack-file]").forEach((b) => {
    b.onclick = () => promptRawFileSwap(b.dataset.swapPackFile, ".glb,.gz");
  });
  wireCommonActions(el);
}

function renderTextures() {
  const el = $("#view-textures");
  el.innerHTML = renderTexturesHtml({
    textures: S.ov?.textures || [],
    group: S.texGroup,
    query: S.texQuery,
    cacheBust: S.texBust,
  });
  const qEl = $("#tex-q", el);
  if (qEl) {
    qEl.oninput = () => { S.texQuery = qEl.value; renderTextures(); $("#tex-q", el)?.focus(); };
  }
  el.querySelectorAll("[data-tex-group]").forEach((b) => {
    b.onclick = () => { S.texGroup = b.dataset.texGroup; renderTextures(); };
  });
  el.querySelectorAll("[data-tex-swap]").forEach((b) => {
    b.onclick = async () => {
      const inp = $(`#tex-up-${b.dataset.idx}`, el);
      await swapFile(b.dataset.texSwap, inp);
    };
  });
  wireCommonActions(el);
}

function renderPipeline() {
  const el = $("#view-pipeline");
  el.innerHTML = renderPipelineHtml({ ov: S.ov, activeJob: S.activeJob, jobs: S.jobs });
  el.querySelectorAll("[data-restore-id]").forEach((b) => {
    b.onclick = () => confirmRestore(b.dataset.restoreId);
  });
  wireCommonActions(el);
  const log = $("#job-log", el);
  if (log) log.scrollTop = log.scrollHeight;
}

// --- Entity Editor, Upgrade & Actions --------------------------------------------------------------------------------
const rgb = (hx) => [1, 3, 5].map((o) => parseInt(hx.slice(o, o + 2), 16) / 255);
const status = (t, cls = "") => {
  const s = $("#status");
  if (!s) return;
  s.textContent = t;
  s.className = cls ? `studio-status ${cls}` : "studio-status";
};

async function filesOf(a) {
  const out = [];
  const cdnMap = new Map((S.ov?.cdn?.dirty || []).map((x) => [x.path, x.status]));
  const statusOf = (rel) => {
    if (cdnMap.has(rel)) return cdnMap.get(rel);
    const hit = S.ov?.packs?.find((p) => p.file === rel)?.cdn_status || S.ov?.textures?.find((t) => t.path === rel || t.ktx2_path === rel)?.cdn_status;
    return hit || "local";
  };
  if (a.visual.chars) {
    const m = S.chars || (await getJ("../assets/game/chars/chars.json"));
    const baseKey = `people-${a.visual.chars}`;
    if (m.files[baseKey]) {
      const rel = `web/assets/game/chars/${m.files[baseKey].file}`;
      out.push([rel, "GLB nhân vật (LOD0)", m.files[baseKey].bytes, statusOf(rel)]);
    }
    const hairKey = `people-hair-${m.characters[a.visual.chars]?.body}`;
    if (m.files[hairKey]) {
      const rel = `web/assets/game/chars/${m.files[hairKey].file}`;
      out.push([rel, "GLB tóc dùng chung theo dáng người", m.files[hairKey].bytes, statusOf(rel)]);
    }
  }
  if (a.visual.model) {
    const pInfo = S.kit?.packs?.[a.visual.pack];
    const rel = `web/assets/game/${pInfo.file}`;
    out.push([rel, `GLB gói ${a.visual.pack} (LOD0, gồm ${pInfo.assets.length} mẫu)`, pInfo.bytes, statusOf(rel)]);
    for (const l of S.lod?.assets?.[a.visual.model]?.lods || []) {
      if (l.level) {
        const lrel = `web/assets/game/${l.file}`;
        out.push([lrel, `GLB LOD${l.level}`, l.bytes, statusOf(lrel)]);
      }
    }
  }
  const sp = spriteOf(a);
  if (sp && S.spr) {
    const baseRel = `web/assets/twofive/${S.spr.file}`;
    out.push([baseRel, "Ảnh sprite 2D tổng hợp (cả tấm)", 0, statusOf(baseRel)]);
    const fine = cellOf(sp, true);
    if (fine && fine.file !== S.spr.file) {
      const fRel = `web/assets/twofive/${fine.file}`;
      out.push([fRel, "Ảnh sprite 2D chi tiết (cả tấm)", 0, statusOf(fRel)]);
    }
  }
  return out;
}

function collect() {
  const ed = S.ed;
  const r = structuredClone(ed.rec);
  const life = JSON.parse($("#e-life").value || "{}");
  r.note = $("#e-note").value;
  if (ed.kind === "char") {
    r.paints = [$("#e-pa").value, $("#e-pb").value];
    r.skin = $("#e-skin").value;
    r.hair = $("#e-hair").value;
    r.hat = $("#e-hat").value || null;
    r.scale = Number($("#e-scale").value.replace(",", "."));
    r.life = life;
  } else {
    const ps = [...document.querySelectorAll("#e-paints .studio-paint-row")].map((d) => [...d.querySelectorAll("input[type=color]")].map((i) => i.value));
    r.life = { ...life, ...(ps.length || r.life?.paints ? { paints: ps } : {}) };
  }
  return r;
}

function syncLifeHelpersToTextarea() {
  const ta = $("#e-life");
  if (!ta) return;
  let life;
  try { life = JSON.parse(ta.value || "{}"); } catch { return; }
  const regs = [...document.querySelectorAll("[data-life-region][aria-pressed='true']")].map((b) => b.dataset.lifeRegion);
  const wheres = [...document.querySelectorAll("[data-life-where][aria-pressed='true']")].map((b) => b.dataset.lifeWhere);
  life.regions = regs.length ? regs : null;
  life.where = wheres.length ? wheres : [];
  const gmin = Number($("#e-grp-min")?.value);
  const gmax = Number($("#e-grp-max")?.value);
  if (Number.isFinite(gmin) && Number.isFinite(gmax) && gmin >= 1 && gmax >= gmin) {
    life.group = [Math.round(gmin), Math.round(gmax)];
  }
  ta.value = JSON.stringify(life, null, 1);
}

function syncTextareaToLifeHelpers() {
  const ta = $("#e-life");
  if (!ta) return;
  let life;
  try { life = JSON.parse(ta.value || "{}"); } catch { return; }
  const regs = new Set(life.regions || []);
  const wheres = new Set(life.where || []);
  document.querySelectorAll("[data-life-region]").forEach((b) => {
    b.setAttribute("aria-pressed", regs.has(b.dataset.lifeRegion) ? "true" : "false");
  });
  document.querySelectorAll("[data-life-where]").forEach((b) => {
    b.setAttribute("aria-pressed", wheres.has(b.dataset.lifeWhere) ? "true" : "false");
  });
  if (Array.isArray(life.group)) {
    if ($("#e-grp-min")) $("#e-grp-min").value = life.group[0] ?? 1;
    if ($("#e-grp-max")) $("#e-grp-max").value = life.group[1] ?? 1;
  }
}

let previewT = 0;
let previewSeq = 0;
function syncPreflightDom() {
  const ed = S.ed;
  if (!ed.staged) return;
  const diff = $("#preflight-diff");
  if (diff) diff.innerHTML = preflightDiffHtml({ oldRec: ed.rec, staged: ed.staged, previewStats: ed.previewStats });
  const btn = $("#btn-apply-upgrade");
  if (btn) btn.disabled = evaluatePreflight({ oldRec: ed.rec, staged: ed.staged, previewStats: ed.previewStats }).hasErrors;
}

function syncCompareHud() {
  const ed = S.ed;
  const hud = $("#studio-ab-hud");
  if (hud) hud.hidden = !(ed.staged && ed.compareMode === "ab");
  const badge = $("#viewport-mode-badge");
  if (badge) {
    badge.dataset.tone = ed.staged && ed.compareMode !== "old" ? "accent" : "primary";
    const lbl = $(".cs-badge-label", badge);
    if (lbl) {
      lbl.textContent = ed.staged
        ? (ed.compareMode === "ab" ? "So sánh A/B · AgX · Thước đo (m)" : ed.compareMode === "new" ? "Đang xem: MÔ HÌNH MỚI (chưa lưu)" : "Đang xem: BẢN HIỆN TẠI")
        : "Kéo trái để xoay · Shift/Phải để dịch chuyển · Cuộn để phóng";
    }
  }
}

async function preview(preserveOrbit = true) {
  const ed = S.ed;
  if (!ed.a) return;
  const seq = ++previewSeq;
  try {
    const r = ed.kind ? collect() : null;
    if (ed.staged && ed.compareMode === "ab") {
      ed.previewStats = await viewer.showSideBySideForCatalog(ed.a, r, ed.staged, ed.transformOpts, {
        pair: ed.pair,
        lod: ed.activeLod,
        turn: spriteTurn(ed.a),
        preserveOrbit,
      });
      syncPreflightDom();
      syncCompareHud();
      status("Đang so sánh A/B song song (bên phải là mô hình mới, chưa lưu)", "");
      return;
    }
    if (ed.staged && ed.compareMode === "new") {
      ed.previewStats = viewer.showStagedUpload(ed.staged, ed.transformOpts, spriteTurn(ed.a), preserveOrbit);
      syncPreflightDom();
      syncCompareHud();
      status("Đang xem trước mô hình mới (chưa áp dụng vào gói)", "");
      return;
    }
    await viewer.buildCatalog3d(ed.a, r, {
      pair: ed.pair,
      lod: ed.activeLod,
      turn: spriteTurn(ed.a),
      preserveOrbit,
    });
    syncCompareHud();
    if (seq === previewSeq && ed.kind) status("Xem trước: chưa lưu", "");
  } catch (e) {
    status(`Chưa xem trước được: ${e.message}`, "err");
  }
}

function wireForm() {
  const f = $("#form");
  if (!f || !S.ed.kind) return;
  f.oninput = (e) => {
    if (e.target.id === "e-scale-range" && $("#e-scale")) $("#e-scale").value = e.target.value;
    if (e.target.id === "e-scale" && $("#e-scale-range")) $("#e-scale-range").value = e.target.value;
    if (e.target.id === "e-grp-min" || e.target.id === "e-grp-max") syncLifeHelpersToTextarea();
    if (e.target.id === "e-life") syncTextareaToLifeHelpers();
    clearTimeout(previewT);
    previewT = setTimeout(() => preview(true), 140);
  };
  f.onclick = (e) => {
    const t = e.target.closest("button, input");
    if (!t) return;
    if (t.name === "pp") {
      S.ed.pair = +t.value;
      preview(true);
    } else if (t.dataset.lifeRegion) {
      t.setAttribute("aria-pressed", t.getAttribute("aria-pressed") === "true" ? "false" : "true");
      syncLifeHelpersToTextarea();
    } else if (t.dataset.lifeWhere) {
      t.setAttribute("aria-pressed", t.getAttribute("aria-pressed") === "true" ? "false" : "true");
      syncLifeHelpersToTextarea();
    } else if (t.dataset.del !== undefined) {
      e.preventDefault();
      S.ed.rec = collect();
      S.ed.rec.life.paints.splice(+t.dataset.del, 1);
      S.ed.pair = 0;
      $("#form").innerHTML = formHtml(S.ed);
      wireForm();
      preview(true);
    } else if (t.id === "e-addp") {
      e.preventDefault();
      S.ed.rec = collect();
      (S.ed.rec.life ||= {}).paints = [...(S.ed.rec.life.paints || []), ["#b8322a", "#2a2622"]];
      $("#form").innerHTML = formHtml(S.ed);
      wireForm();
      preview(true);
    }
  };
}

async function save() {
  const ed = S.ed;
  let rec;
  try {
    rec = collect();
  } catch (e) {
    status(`JSON sai: ${e.message}`, "err");
    return;
  }
  status("Đang lưu và chạy regen…");
  try {
    const j = await postJ(`/dev-api/entity?x=1${SB}`, { kind: ed.kind, id: ed.name, record: rec });
    ed.rec = (await getJ(`/dev-api/source?kind=${ed.kind}&id=${encodeURIComponent(ed.name)}${SB}`)).record;
    if (!SAND) {
      await loadData(true);
      const updated = byId(ed.a.id) || ed.a;
      ed.a = updated;
      if ($("#info")) $("#info").innerHTML = infoTableHtml(updated);
      renderList();
    }
    status(
      `Đã lưu ${j.saved}${j.sandbox ? " (sandbox)" : ""}${j.regen_ok === false ? ` — regen LỖI: ${(j.regen || []).join(" ")}` : j.regen ? " — regen xong" : ""}. Sprite 2D đã nướng đổi khi chạy lại tools/twofive_bake.py.`,
      j.regen_ok === false ? "err" : "ok",
    );
    window.__assets.saved = j;
    showToast({ title: "Đã lưu cấu hình thực thể", description: j.saved, tone: j.regen_ok === false ? "warning" : "success" });
  } catch (e) {
    status(`Không lưu: ${e.message}`, "err");
    showToast({ title: "Lưu thất bại", description: e.message, tone: "danger" });
  }
}

async function swapFile(path, input) {
  const f = input?.files?.[0];
  if (!f) {
    showToast({ title: "Chưa chọn tệp", description: "Hãy chọn tệp thay thế trước.", tone: "warning" });
    return;
  }
  status(`Đang thay ${path}…`);
  try {
    const r = await fetch(`/dev-api/file?path=${encodeURIComponent(path)}${SB}`, { method: "POST", body: f });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
    viewer.resetAssetCaches();
    clearSheetCache();
    S.texBust = Date.now();
    if (!SAND) await loadData(true);
    else await refreshOverview();
    if (S.view === "textures") renderTextures();
    if (S.view === "packs") renderPacks();
    if (S.ed.a) await open(S.ed.a.id, { preserveStaged: false });
    status(`Đã thay ${path}${j.note ? ` — ${j.note}` : ""}`, "ok");
    showToast({
      title: `Đã thay ${path}`,
      description: j.note || "Tệp nguồn đã được cập nhật.",
      tone: "success",
      actionLabel: j.backup_id ? "Hoàn tác" : "",
      onAction: j.backup_id ? () => restoreBackup(j.backup_id) : null,
    });
  } catch (e) {
    status(`Không thay: ${e.message}`, "err");
    showToast({ title: "Thay tệp thất bại", description: e.message, tone: "danger" });
  }
}

function promptRawFileSwap(path, accept) {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = accept;
  inp.onchange = () => swapFile(path, inp);
  inp.click();
}

async function stageUpgradeFile(file) {
  if (!file || !S.ed.a) return;
  try {
    status("Đang phân tích tệp GLB…");
    const staged = await viewer.parseUploadedGlb(file);
    viewer.disposeStaged(S.ed.staged);
    S.ed.staged = staged;
    S.ed.compareMode = "ab";
    S.ed.previewStats = null;
    mountDetailDom();
    await preview(false);
    showToast({
      title: `Đã nạp ${file.name}`,
      description: `${fmtInt(staged.verts)} đỉnh · ${fmtInt(staged.tris)} tam giác. Đang so sánh A/B với bản gốc.`,
      tone: "info",
    });
  } catch (e) {
    status(e.message, "err");
    showToast({ title: "Không đọc được GLB", description: e.message, tone: "danger" });
  }
}

async function applyUpgrade() {
  const ed = S.ed;
  if (!ed.staged || !ed.a || ed.kind !== "kit") return;
  const o = ed.transformOpts;
  const qs = new URLSearchParams({
    id: ed.name,
    rotate_y: String(o.rotate_y || 0),
    scale: String(o.scale || 1),
    target_height: String(o.target_height || 0),
    center_xz: o.center_xz ? "1" : "0",
    snap_ground: o.snap_ground ? "1" : "0",
  });
  if (SAND) qs.set("sandbox", "1");

  const btn = $("#btn-apply-upgrade");
  if (btn) btn.disabled = true;
  status("Đang chuẩn hóa và ghép mô hình vào gói…");
  try {
    const r = await fetch(`/dev-api/replace-model?${qs.toString()}`, { method: "POST", body: ed.staged.file });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);

    viewer.disposeStaged(ed.staged);
    ed.staged = null;
    ed.compareMode = "old";
    ed.previewStats = null;
    viewer.resetAssetCaches();
    if (!SAND) await loadData(true);
    else await refreshOverview();
    renderList();
    await open(ed.a.id);
    showToast({
      title: `Đã nâng cấp 3D cho ${ed.name}`,
      description: j.note || `Tam giác mới: ${fmtInt(j.new_stats?.tris || 0)}. Nhớ chạy lại LOD / Sprite 2D nếu cần.`,
      tone: "success",
      actionLabel: j.backup_id ? "Hoàn tác" : "",
      onAction: j.backup_id ? () => restoreBackup(j.backup_id) : null,
    });
  } catch (e) {
    if (btn) btn.disabled = false;
    status(`Nâng cấp thất bại: ${e.message}`, "err");
    showToast({ title: "Không thể ghép mô hình", description: e.message, tone: "danger" });
  }
}

async function restoreBackup(backupId) {
  try {
    const j = await postJ(`/dev-api/restore?x=1${SB}`, { backup_id: backupId });
    viewer.resetAssetCaches();
    clearSheetCache();
    S.texBust = Date.now();
    if (!SAND) await loadData(true);
    else await refreshOverview();
    renderList();
    if (S.view === "pipeline") renderPipeline();
    if (S.ed.a) await open(S.ed.a.id);
    showToast({
      title: "Đã khôi phục bản sao lưu",
      description: (j.restored || []).join(", "),
      tone: "success",
    });
  } catch (e) {
    showToast({ title: "Khôi phục thất bại", description: e.message, tone: "danger" });
  }
}

function confirmRestore(backupId) {
  showConfirmDialog({
    title: "Khôi phục bản sao lưu cũ?",
    description: "Thao tác này sẽ ghi đè lại tệp gói / metadata hiện tại bằng bản đã sao lưu trước đó, sau đó tự chạy tools/regen.py.",
    confirmLabel: "Khôi phục ngay",
    tone: "danger",
    onConfirm: () => restoreBackup(backupId),
  });
}

// --- Background Jobs ------------------------------------------------------------------------------------------------
function updateJobPill() {
  const pill = $("#job-pill");
  const j = S.activeJob;
  if (!j) { pill.hidden = true; return; }
  pill.hidden = false;
  if (j.status === "running" || j.status === "queued") {
    pill.dataset.tone = "info";
    pill.textContent = `Đang chạy: ${j.action}…`;
  } else if (j.status === "done") {
    pill.dataset.tone = "success";
    pill.textContent = `Xong: ${j.action}`;
  } else {
    pill.dataset.tone = "danger";
    pill.textContent = `Lỗi: ${j.action}`;
  }
}

async function pollJob(jid) {
  clearInterval(S.jobTimer);
  const step = async () => {
    try {
      const j = await getJ(`/dev-api/job?id=${encodeURIComponent(jid)}`);
      S.activeJob = j;
      S.jobs = [j, ...S.jobs.filter((x) => x.id !== j.id)];
      updateJobPill();
      if (S.view === "pipeline") renderPipeline();
      if (j.status === "done" || j.status === "error") {
        clearInterval(S.jobTimer);
        S.jobTimer = 0;
        viewer.resetAssetCaches();
        clearSheetCache();
        S.texBust = Date.now();
        await loadData(true);
        renderList();
        if (S.view === "pipeline") renderPipeline();
        else if (S.view === "overview") renderOverview();
        else if (S.view === "packs") renderPacks();
        else if (S.view === "textures") renderTextures();
        if (S.ed.a) await open(S.ed.a.id);
        showToast({
          title: j.status === "done" ? `Tác vụ ${j.action} hoàn tất` : `Tác vụ ${j.action} thất bại`,
          description: (j.log || []).slice(-2).join(" · "),
          tone: j.status === "done" ? "success" : "danger",
        });
      }
    } catch {
      clearInterval(S.jobTimer);
      S.jobTimer = 0;
    }
  };
  S.jobTimer = setInterval(step, 700);
}

async function runJob(action, pack = null, model = null) {
  if (SAND) {
    showToast({ title: "Đang ở chế độ Sandbox", description: "Không chạy tác vụ nền ghi vào repo khi mở ?sandbox=1.", tone: "warning" });
    return;
  }
  try {
    const j = await postJ("/dev-api/job", { action, pack, model });
    S.activeJob = j.job;
    updateJobPill();
    showToast({ title: `Đã khởi chạy ${action}`, description: "Xem tiến độ ở mục Pipeline & Đồng bộ.", tone: "info" });
    if (S.view === "pipeline") renderPipeline();
    pollJob(j.job.id);
  } catch (e) {
    showToast({ title: `Không chạy được ${action}`, description: e.message, tone: "danger" });
  }
}

// --- hand edits and the mark by eye of a kit model (assets_edit.js) ----------------------------------------------------
function mountHandEdits() {
  const { a, kind, name, rec } = S.ed;
  reviewCard($("#ent-review"), a.visual.chars ? `char=${a.visual.chars}` : a.id, renderList);
  if (kind !== "kit" || !S.edits) {
    if ($("#kit-edit")) $("#kit-edit").innerHTML = `<a class="cs-button" data-variant="secondary" data-size="sm" href="#char=${encodeURIComponent(name)}">Chỉnh nhân vật này ở mục Con người</a>`;
    return;
  }
  const real = !!rec.landmark || name.startsWith("lma_"), base = rec.base || {};
  const was = structuredClone(rec), now = (part, f) => (part === "life" ? was.life : was)?.[f]; // (rec takes the draft, for the preview)
  editPanel($("#kit-edit"), {
    doc: S.edits, title: a.name.vi, open: S.editOpen || ["text", "look"],
    where: {
      text: `Tên hiện ở trang này và trong danh mục thực thể.${SAND ? " Ở chế độ thử, tên trên đầu trang chưa đổi vì danh mục không dựng lại." : ""}`,
      look: real
        ? "Nơi có thật: vị trí và kích thước theo số đo, bị khóa. Đèn đêm và phủ màu hiện ở nhập vai 3D; bản đồ 2D và 2.5D dùng ảnh nướng sẵn, cần nướng lại ảnh thì màu mới đổi."
        : `Hiện ngay ở nhập vai 3D${a.domain === "building" ? " (nhà ở nông thôn luôn vừa nền nhà thật nên cỡ chỉ đổi ở nơi khác)" : ""}. Bản đồ 2D và 2.5D dùng ảnh nướng sẵn: màu cần nướng lại ảnh; cỡ không đổi vì ảnh trên bản đồ là ký hiệu. Lệch màu và chiếu sáng ban đêm chỉ có ở nhập vai 3D; muốn xem đèn thì chọn "Đêm" trên khung 3D.`,
      life: "Đổi ở nhập vai 3D và ở cảnh sinh hoạt trên bản đồ 2D, 2.5D, không cần nướng lại. Chỉ có tác dụng nơi cảnh tự chọn mẫu, không đổi vật có vị trí thật.",
    },
    only: (part, f) => f !== "note" && !(f === "k" && real) && !(f === "night" && !real && !["building", "structure", "prop"].includes(a.domain)) && !(f === "vary" && (real || !["building", "structure", "prop", "flora"].includes(a.domain))) && !(part === "life" && f !== "share"),
    scopes: [{ section: "kit", id: name, label: "Mẫu này", parts: ["text", "look", ...(real ? [] : ["life"])], slow: "Đang lưu và dựng lại danh mục…" }],
    value: (part, f) => now(part, f) ?? (f === "tone" ? "#ffffff" : f === "k" ? 1 : f === "vary" ? 0 : undefined),
    base: (part, f) => (`${part}.${f}` in base ? base[`${part}.${f}`][0] : now(part, f)) ?? (f === "tone" ? "#ffffff" : f === "k" ? 1 : f === "vary" ? 0 : f === "label_vi" ? "theo ghi chú" : undefined),
    onDraft: (d) => { for (const f of ["k", "tone", "vary"]) S.ed.rec[f] = d.look?.[f]; S.ed.rec.night = d.look?.night ?? ("look.night" in base ? base["look.night"][0] : was.night); preview(true); },
    onOpen: (l) => { S.editOpen = l; },
    onSaved: async (res, touched) => {
      if (!SAND) { viewer.resetAssetCaches(); await loadData(true); renderList(); }
      S.edits = await getDoc("edits");
      await open(a.id);
      if (touched("tone")) offerRebake(spriteOf(a));
    },
  });
}

// --- Detail Mount & Wiring ------------------------------------------------------------------------------------------
function mountDetailDom() {
  const ed = S.ed;
  const a = ed.a;
  const d = $("#detail");
  const fallbackRef = a.domain === "person" && S.chars?.characters?.[a.visual?.chars]
    ? { realUrl: `/dev-api/npc-ref?sector=${encodeURIComponent(S.chars.characters[a.visual.chars].sector || "agri_culture_life")}` }
    : {};
  const refInfo = refSheetsStore.lookup(a.domain, [a.visual?.model, a.visual?.chars, a.id], fallbackRef);

  d.innerHTML = renderDetailHtml({
    a,
    kind: ed.kind,
    name: ed.name,
    spriteName: spriteOf(a),
    rec: ed.rec,
    hairs: ed.hairs,
    props: ed.props,
    clips: ed.clips,
    files: ed.files || [],
    lods: ed.lods,
    activeLod: ed.activeLod,
    viewerState: viewer.state,
    staged: ed.staged,
    compareMode: ed.compareMode,
    transformOpts: ed.transformOpts,
    previewStats: ed.previewStats,
    overviewTools: S.ov?.tools || {},
    sandbox: SAND,
    pair: ed.pair,
    refViewMode: ed.refViewMode,
    refSource: ed.refSource,
    refInfo,
  });

  const mountRefControls = () => {
    const refHost = $("#entity-ref-host", d);
    if (!refHost) return;
    const curRef = refSheetsStore.lookup(a.domain, [a.visual?.model, a.visual?.chars, a.id], fallbackRef);
    wireRefCompareControls(d, {
      getState: () => S.ed,
      title: `6 góc · ${a.name.vi}`,
      subtitle: ed.name || a.id,
      onRerenderPane: async (mode) => {
        if (mode !== "3d" && !refSheetsStore.loaded && !refSheetsStore.missing) {
          await refSheetsStore.load({ ov: S.ov, vehiclesManifest: S.vehiclesManifest, force: true });
        }
        const latestRef = refSheetsStore.lookup(a.domain, [a.visual?.model, a.visual?.chars, a.id], fallbackRef);
        refHost.hidden = mode === "3d";
        refHost.innerHTML = renderRefComparePaneHtml({
          viewMode: S.ed.refViewMode,
          sourceMode: S.ed.refSource,
          refInfo: latestRef,
          title: `6 góc · ${a.name.vi}`,
          subtitle: ed.name || a.id,
        });
        mountRefControls();
      },
    });
  };
  mountRefControls();

  $("#flat-host").append(viewer.cvF);
  viewer.mount($("#v3-host"));
  const sp = spriteOf(a);
  drawSprite($("#sprite"), sp, true).then((ok) => {
    const note = $("#sp-note");
    if (note) note.textContent = ok ? `${sp} (ảnh đã nướng)` : "Chưa có sprite đã nướng: bản đồ vẽ sticker.";
  });

  wireForm();
  mountHandEdits();
  if ($("#save")) $("#save").onclick = save;
  $("#btn-back-grid").onclick = () => {
    viewer.disposeStaged(S.ed.staged);
    S.ed.staged = null;
    if (S.ed.a?.domain === "person") setView("people", { clearHash: true });
    else if (S.ed.a?.domain === "vehicle") setView("vehicles", { clearHash: true });
    else setView("entities", { keepDetail: false, clearHash: true });
  };
  $("#btn-prev-entity").onclick = () => stepEntity(-1);
  $("#btn-next-entity").onclick = () => stepEntity(1);
  $("#btn-reset-cam").onclick = () => viewer.resetCamera();

  d.querySelectorAll("[data-lod]").forEach((b) => {
    b.onclick = () => {
      S.ed.activeLod = +b.dataset.lod;
      d.querySelectorAll("[data-lod]").forEach((x) => {
        if (+x.dataset.lod === S.ed.activeLod) x.setAttribute("data-pressed", "");
        else x.removeAttribute("data-pressed");
      });
      preview(true);
    };
  });
  d.querySelectorAll("[data-light]").forEach((b) => {
    b.onclick = () => {
      viewer.setOption("light", b.dataset.light);
      d.querySelectorAll("[data-light]").forEach((x) => {
        if (x.dataset.light === b.dataset.light) x.setAttribute("data-pressed", "");
        else x.removeAttribute("data-pressed");
      });
    };
  });
  d.querySelectorAll("[data-vopt]").forEach((b) => {
    b.onclick = () => {
      const k = b.dataset.vopt;
      const next = !viewer.state[k];
      viewer.setOption(k, next);
      b.dataset.variant = next ? "primary" : "quiet";
    };
  });
  d.querySelectorAll("[data-compare]").forEach((b) => {
    b.onclick = () => {
      S.ed.compareMode = b.dataset.compare;
      d.querySelectorAll("[data-compare]").forEach((x) => {
        if (x.dataset.compare === S.ed.compareMode) x.setAttribute("data-pressed", "");
        else x.removeAttribute("data-pressed");
      });
      preview(true);
    };
  });
  syncPreflightDom();
  syncCompareHud();

  // Character animation bar
  if ($("#btn-anim-toggle")) {
    $("#btn-anim-toggle").onclick = () => {
      const next = !viewer.state.animPaused;
      viewer.setOption("animPaused", next);
      $("#btn-anim-toggle").textContent = next ? "▶ Tiếp tục" : "⏸ Tạm dừng";
    };
  }
  if ($("#anim-clip")) {
    $("#anim-clip").onchange = (e) => viewer.playClip(e.target.value);
  }
  if ($("#anim-speed")) {
    $("#anim-speed").oninput = (e) => {
      const v = Number(e.target.value);
      viewer.setOption("animSpeed", v);
      if ($("#anim-speed-val")) $("#anim-speed-val").textContent = String(v);
    };
  }

  // Upgrade dropzone & transform controls
  const dz = $("#upgrade-dropzone");
  const upInp = $("#upgrade-glb");
  if (dz && upInp) {
    dz.onclick = () => upInp.click();
    dz.ondragover = (e) => { e.preventDefault(); dz.setAttribute("data-dragging", ""); };
    dz.ondragleave = () => dz.removeAttribute("data-dragging");
    dz.ondrop = (e) => {
      e.preventDefault();
      dz.removeAttribute("data-dragging");
      const file = e.dataTransfer?.files?.[0];
      if (file) stageUpgradeFile(file);
    };
    upInp.onchange = () => { if (upInp.files[0]) stageUpgradeFile(upInp.files[0]); };
  }
  d.querySelectorAll("[data-rot]").forEach((b) => {
    b.onclick = () => {
      S.ed.transformOpts.rotate_y = +b.dataset.rot;
      d.querySelectorAll("[data-rot]").forEach((x) => {
        if (+x.dataset.rot === S.ed.transformOpts.rotate_y) x.setAttribute("data-pressed", "");
        else x.removeAttribute("data-pressed");
      });
      preview(true);
    };
  });
  if ($("#opt-target-h")) {
    $("#opt-target-h").oninput = (e) => {
      S.ed.transformOpts.target_height = Math.max(0, Number(e.target.value) || 0);
      if ($("#opt-scale")) $("#opt-scale").disabled = S.ed.transformOpts.target_height > 0;
      preview(true);
    };
  }
  if ($("#btn-match-h")) {
    $("#btn-match-h").onclick = () => {
      const h = Number(S.ed.rec?.size?.[1] || 1);
      S.ed.transformOpts.target_height = h;
      if ($("#opt-target-h")) $("#opt-target-h").value = String(h);
      if ($("#opt-scale")) $("#opt-scale").disabled = true;
      preview(true);
    };
  }
  if ($("#opt-scale")) {
    $("#opt-scale").oninput = (e) => {
      S.ed.transformOpts.scale = Math.max(0.01, Number(e.target.value) || 1);
      preview(true);
    };
  }
  if ($("#sw-snap")) {
    $("#sw-snap").onclick = () => {
      const next = !S.ed.transformOpts.snap_ground;
      S.ed.transformOpts.snap_ground = next;
      $("#sw-snap").setAttribute("aria-checked", next ? "true" : "false");
      $("#sw-snap").toggleAttribute("data-checked", next);
      $("#sw-snap .cs-switch-thumb").toggleAttribute("data-checked", next);
      preview(true);
    };
  }
  if ($("#sw-center")) {
    $("#sw-center").onclick = () => {
      const next = !S.ed.transformOpts.center_xz;
      S.ed.transformOpts.center_xz = next;
      $("#sw-center").setAttribute("aria-checked", next ? "true" : "false");
      $("#sw-center").toggleAttribute("data-checked", next);
      $("#sw-center .cs-switch-thumb").toggleAttribute("data-checked", next);
      preview(true);
    };
  }
  if ($("#btn-apply-upgrade")) $("#btn-apply-upgrade").onclick = applyUpgrade;
  if ($("#btn-clear-staged")) {
    $("#btn-clear-staged").onclick = () => {
      viewer.disposeStaged(S.ed.staged);
      S.ed.staged = null;
      S.ed.compareMode = "old";
      S.ed.previewStats = null;
      mountDetailDom();
      preview(false);
    };
  }

  $("#files").onclick = (e) => {
    const btn = e.target.closest("[data-path]");
    if (btn) swapFile(btn.dataset.path, $(`#f${btn.dataset.i}`));
  };
  wireCommonActions(d);
}

async function open(id, { preserveStaged = false } = {}) {
  const a = byId(id);
  if (!a) return;
  const same = S.ed.a?.id === id;
  if (!preserveStaged || !same) {
    viewer.disposeStaged(S.ed.staged);
    S.ed.staged = null;
    S.ed.compareMode = "old";
    S.ed.previewStats = null;
  }
  const kind = a.visual.chars ? "char" : a.visual.model ? "kit" : null;
  const name = a.visual.chars || a.visual.model || null;
  S.ed.a = a;
  S.ed.kind = kind;
  S.ed.name = name;
  S.ed.pair = 0;
  S.ed.activeLod = 0;

  if (a.domain !== "person" && a.domain !== "vehicle" && !S.filteredRows.some((x) => x.id === id)) {
    S.entityGroup = "";
    $("#q").value = "";
    $("#global-q").value = "";
    $("#uf").value = $("#rev").value = "";
    $("#pack-filter").value = "";
    renderList();
  }

  setView("entities", { keepDetail: true });
  document.querySelectorAll("#list .row").forEach((r) => {
    const on = r.dataset.id === id;
    r.classList.toggle("on", on);
    r.setAttribute("aria-selected", on ? "true" : "false");
    if (on) r.scrollIntoView({ block: "nearest" });
  });

  if (kind === "char") {
    const m = S.chars || (await getJ("../assets/game/chars/chars.json"));
    S.ed.hairs = m.hairs || [];
    S.ed.props = Object.keys(m.props || {});
    S.ed.clips = Object.keys(m.clips || {});
    S.ed.lods = [];
  } else if (kind === "kit") {
    S.ed.lods = S.lod?.assets?.[name]?.lods || [];
  } else {
    S.ed.lods = [];
  }

  S.ed.rec = kind ? (await getJ(`/dev-api/source?kind=${kind}&id=${encodeURIComponent(name)}${SB}`)).record : null;
  S.edits = kind === "kit" ? await getDoc("edits") : null;
  S.ed.files = await filesOf(a);
  mountDetailDom();
  await preview(false);
  window.__assets.opened = id;
}

function stepEntity(delta) {
  if (!S.filteredRows.length) return;
  const idx = S.ed.a ? S.filteredRows.findIndex((x) => x.id === S.ed.a.id) : -1;
  const next = S.filteredRows[(idx + delta + S.filteredRows.length) % S.filteredRows.length];
  if (next) location.hash = next.id;
}

// --- Boot & Global Wiring -------------------------------------------------------------------------------------------
window.__assets = {
  count: 0,
  open: (id) => open(id),
  opened: null,
  saved: null,
  overview: null,
  collect: () => collect(),
  save: () => save(),
  setView: (v) => setView(v, { clearHash: v !== "entities" }),
  stageGlb: (file) => stageUpgradeFile(file),
  setCompare: (m) => {
    S.ed.compareMode = m;
    document.querySelectorAll("[data-compare]").forEach((x) => {
      if (x.dataset.compare === m) x.setAttribute("data-pressed", "");
      else x.removeAttribute("data-pressed");
    });
    return preview(true);
  },
  compareMode: () => S.ed.compareMode,
  viewerState: () => ({ ...viewer.state }),
  vehicles: vehiclesStudio,
  people: peopleStudio,
};

if (SAND) $("#sandbox").hidden = false;

$("#btn-nav-toggle").onclick = () => $("#studio-rail").classList.toggle("open");
$("#job-pill").onclick = () => setView("pipeline", { clearHash: true });

document.querySelectorAll("#studio-nav .cs-side-nav-item").forEach((b) => {
  if (b.dataset.entityGroup) {
    b.onclick = () => {
      S.entityGroup = b.dataset.entityGroup;
      $("#q").value = "";
      $("#global-q").value = "";
      $("#uf").value = $("#rev").value = "";
      $("#pack-filter").value = "";
      renderList();
      setView("entities", { clearHash: true });
    };
  } else if (b.dataset.view) {
    b.onclick = () => setView(b.dataset.view, { clearHash: b.dataset.view !== "entities" });
  }
});
document.querySelectorAll("#theme-switch [data-theme-val]").forEach((b) => {
  b.onclick = () => setTheme(b.dataset.themeVal);
});
syncThemeUI();

$("#global-q").oninput = (e) => {
  $("#q").value = e.target.value;
  if (e.target.value.trim()) S.entityGroup = "";
  renderList();
  if (e.target.value.trim() && S.view !== "entities") setView("entities", { clearHash: true });
};

$("#q").oninput = () => { $("#global-q").value = $("#q").value; renderList(); };
$("#uf").onchange = $("#rev").onchange = renderList;
$("#rev").innerHTML = markOptions();
$("#pack-filter").onchange = renderList;
$("#sort").onchange = renderList;
if ($("#btn-all-entities")) {
  $("#btn-all-entities").onclick = () => {
    S.entityGroup = "";
    renderList();
    updateSidebarActiveState();
  };
}
$("#btn-reset-filters").onclick = () => {
  $("#q").value = "";
  $("#global-q").value = "";
  S.entityGroup = "";
  $("#uf").value = $("#rev").value = "";
  $("#pack-filter").value = "";
  renderList();
  updateSidebarActiveState();
};

addEventListener("keydown", (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  const tag = document.activeElement?.tagName;
  const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  if (e.key === "/" && !typing && $("#global-q").offsetParent) {
    e.preventDefault();
    $("#global-q").focus();
  } else if (e.key === "Escape" && $("#modal-root").innerHTML) {
    $("#modal-root").innerHTML = "";
  } else if (!typing && (e.key === "[" || e.key === "]")) {
    const delta = e.key === "]" ? 1 : -1;
    if (S.view === "entities" && S.ed.a) stepEntity(delta);
    else if (S.view === "vehicles") vehiclesStudio.step(delta);
    else if (S.view === "people") peopleStudio.step(delta);
  }
});

/** The page of a hash: a vehicle, a person, what the game's picker found by its model, or a catalog id. */
const PAGES = { home: "overview", kho: "entities", pho: "streets", danhmuc: "entities" }; // the plain view's pages, and their like in the technical one
let known = false; // the library is read
async function openHash(raw) {
  if (!known) return; // (whatever stands in the address by then is opened)
  let id = raw;
  const page = raw.split("/")[0]; // ("danhmuc/p=HCM": the catalogue keeps its place there)
  const root = document.documentElement; // in HQ the switch belongs to a model: the catalogue is for everybody (a grid of file names says nothing about streets)
  if (root.hasAttribute("data-hq") && (page === "danhmuc" || raw && !PAGES[page])) root.toggleAttribute("data-tech", page !== "danhmuc" && localStorage.getItem("vnciv-assets-tech") === "1");
  if (!raw || PAGES[page]) { if (plain.on()) plain.page(page || "home"); else if (raw) setView(PAGES[page]); return; }
  if (raw.startsWith("model=")) {
    id = archetypeOfModel(raw.slice(6).split(","), S.all);
    if (fromGame()) showPicked(!!id);
    if (id) location.hash = id; else if (plain.on()) plain.page("home"); else setView("overview");
    return;
  }
  if (plain.on() && !plain.model(raw)) return;
  if (raw.startsWith("veh=")) await openVehicleHash(raw.slice(4));
  else if (raw.startsWith("char=")) await openCharHash(raw.slice(5));
  else await open(id);
  if (fromGame()) showPicked(true);
  if (plain.on()) plain.shown(raw);
}
const hashNow = () => decodeURIComponent(location.hash.slice(1));
addEventListener("hashchange", () => { if (hashNow() || plain.on()) openHash(hashNow()); });
addEventListener("storage", (e) => { if (e.key === HIT && fromGame()) setTimeout(() => { if (hashNow()) openHash(hashNow()); }, 250); }); // (the same thing picked again gives no new hash; a new hash has arrived by then)

const plain = initPlain({ S, viewer, vehiclesStudio, peopleStudio, spriteOf, drawSprite, refs: refSheetsStore, setTheme,
  toTech: () => { if (hashNow()) openHash(hashNow()); else setView("overview"); }, toPlain: () => openHash(hashNow()) });
window.__assets.plain = plain;
const first = Promise.all([loadData(true), plain.load()]);
if (hashNow().split("/")[0] === "danhmuc" && (plain.on() || document.documentElement.hasAttribute("data-hq"))) { document.documentElement.removeAttribute("data-tech"); plain.page("danhmuc"); window.__ready = true; } // (the catalogue has files of its own: it waits for no library)
await first; known = true;
populateFilters();
renderList();

if (location.hash.length > 1 || plain.on()) {
  await openHash(hashNow());
} else {
  setView("overview");
}
window.__ready = true;
