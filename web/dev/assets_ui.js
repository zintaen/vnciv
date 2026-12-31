// UI components, CyberSkill Ink & Gold renderers, icons, toasts, and modal dialogs for web/dev/assets.html.

export const DOM_VI = {
  person: "Người",
  vehicle: "Xe cộ",
  vessel: "Tàu thuyền",
  aircraft: "Máy bay",
  rail: "Đường sắt",
  animal: "Động vật",
  flora: "Cây cối",
  building: "Công trình",
  structure: "Cấu trúc",
  prop: "Đồ vật",
  fx: "Hiệu ứng",
};

export const DOM_TONE = {
  person: "blue",
  vehicle: "amber",
  flora: "teal",
  building: "magenta",
  structure: "violet",
  animal: "teal",
  vessel: "blue",
  prop: "amber",
  rail: "violet",
  fx: "magenta",
  aircraft: "blue",
};

export const REGION_LABELS = [
  ["red_river", "Đồng bằng sông Hồng"],
  ["north_mountains", "Trung du & Miền núi Bắc"],
  ["central_coast", "Duyên hải miền Trung"],
  ["highlands", "Tây Nguyên"],
  ["south_east", "Đông Nam Bộ"],
  ["mekong", "ĐBSCL (Miền Tây)"],
];

export const WHERE_LABELS = [
  ["city", "Đô thị"],
  ["town", "Thị trấn"],
  ["village", "Làng quê"],
  ["market", "Chợ"],
  ["highway", "Quốc lộ"],
  ["port", "Cảng / Bến"],
  ["field", "Đồng ruộng"],
  ["plantation", "Đồn điền"],
  ["forest", "Rừng"],
  ["highland", "Vùng cao"],
  ["river", "Sông"],
  ["lake", "Hồ"],
  ["wetland", "Đất ngập nước"],
  ["coast", "Ven biển"],
  ["island", "Đảo"],
  ["sea", "Biển khơi"],
];

export const RESOURCE_GROUPS = [
  { id: "vehicles", label: "Phương tiện", view: "vehicles", domains: [], badgeId: "nav-vehicles-count", tone: "amber", subtitle: "Luật GT 2024 · xe đạp, xe máy, ô tô, buýt, tải" },
  { id: "people", label: "Con người", view: "people", domains: [], badgeId: "nav-people-count", tone: "blue", subtitle: "41 xương chung · 27 clips · ngành nghề & dân tộc" },
  { id: "animal", label: "Động vật", view: "entities", domains: ["animal"], badgeId: "nav-grp-animal", tone: "teal", subtitle: "Thú rừng, gia súc, chim, thủy sinh" },
  { id: "flora", label: "Cây cối", view: "entities", domains: ["flora"], badgeId: "nav-grp-flora", tone: "teal", subtitle: "Cây đô thị, cây ăn quả, tre nứa, thảm cỏ" },
  { id: "building_structure", label: "Công trình & Di tích", view: "entities", domains: ["building", "structure"], badgeId: "nav-grp-building_structure", tone: "magenta", subtitle: "Di tích lịch sử, nhà cửa, cầu, hạ tầng" },
  { id: "prop", label: "Đạo cụ phố", view: "entities", domains: ["prop"], badgeId: "nav-grp-prop", tone: "amber", subtitle: "Biển báo, đèn đường, sạp hàng, nội thất phố" },
  { id: "vessel_rail", label: "Tàu thuyền & Đường sắt", view: "entities", domains: ["vessel", "rail"], badgeId: "nav-grp-vessel_rail", tone: "violet", subtitle: "Tàu thủy nội địa, tàu biển, tàu hỏa" },
  { id: "fx", label: "Hiệu ứng", view: "entities", domains: ["fx"], badgeId: "nav-grp-fx", tone: "magenta", subtitle: "Khói, lửa, bọt nước, hiệu ứng môi trường" },
];

export const ENTITY_GROUPS = RESOURCE_GROUPS.filter((g) => g.view === "entities");

export function groupById(id) {
  return RESOURCE_GROUPS.find((g) => g.id === id) || null;
}

export function groupForDomain(domain) {
  return RESOURCE_GROUPS.find((g) => g.domains.includes(domain)) || null;
}

export const TIER_LABELS = {
  ai_mv: ["AI 4-View", "violet"],
  scan: ["Quét, chia bộ phận", "green"],
  trellis: ["TRELLIS", "accent"],
  hard_surface: ["Hard-Surface", "info"],
  cc0: ["CC0", "teal"],
};

export function tierBadgeHtml(tier) {
  if (tier && TIER_LABELS[tier]) {
    const [lbl, tone] = TIER_LABELS[tier];
    return badge(lbl, { tone });
  }
  return "";
}

// --- Universal 6-View Reference Sheet Store & Comparison UI ---------------------------------------------------------
export const refSheetsStore = {
  data: null,
  loaded: false,
  missing: false,
  _pending: null,

  async load({ ov = null, vehiclesManifest = null, force = false } = {}) {
    if (this.missing && !force) return this.data;
    const apiAdvertised = !!(ov && ("ref_sheets" in ov || "ref_sheets_ready" in ov || "ref_sheets_counts" in ov))
      || Number(vehiclesManifest?.version || 1) >= 2;
    if (!force && !apiAdvertised) return this.data;
    if (this._pending) return this._pending;
    this._pending = (async () => {
      try {
        const res = await fetch("/dev-api/ref-sheets", { cache: "no-store" });
        if (!res.ok) {
          if (res.status === 404) this.missing = true;
          return this.data;
        }
        const json = await res.json();
        if (json && typeof json === "object") {
          this.data = json;
          this.loaded = true;
          this.missing = false;
        }
      } catch {
        // Ignore network errors cleanly so zero console errors occur.
      } finally {
        this._pending = null;
      }
      return this.data;
    })();
    return this._pending;
  },

  lookup(domain, candidates = [], fallback = {}) {
    const items = this.data?.items || {};
    const domains = domain === "person" ? ["person", "people", "char"] : [domain];
    let hit = null;
    let hitDomain = domain;
    let hitId = "";
    for (const d of domains) {
      for (const rawId of candidates) {
        if (!rawId) continue;
        const entry = items[`${d}/${rawId}`];
        if (entry) {
          hit = entry;
          hitDomain = d;
          hitId = String(rawId);
          break;
        }
      }
      if (hit) break;
    }
    const primaryId = hitId || String(candidates.find(Boolean) || "");
    const studioUrl = hit?.studio
      ? (hit.studio_url || `/dev-api/ref-sheet?domain=${encodeURIComponent(hitDomain)}&id=${encodeURIComponent(primaryId)}&source=studio`)
      : (!this.loaded ? (fallback.studioUrl || "") : "");
    const targetUrl = hit?.target
      ? (hit.target_url || `/dev-api/vehicle-ref?id=${encodeURIComponent(primaryId)}`)
      : hit?.target === false ? "" /* (the server has looked: the pictures are on one computer only, a clone has none) */ : (fallback.targetUrl || "");
    const realUrl = hit?.real
      ? (hit.real_url || `/dev-api/ref-sheet?domain=${encodeURIComponent(hitDomain)}&id=${encodeURIComponent(primaryId)}&source=real`)
      : (!this.loaded ? (fallback.realUrl || "") : "");
    const isDonorTarget = !!fallback.isDonorTarget;
    const realKind = hit?.real_kind || fallback.realKind || (realUrl ? "wiki" : "");
    const hasDistinctReal = !!(realUrl && (!targetUrl || realKind === "wiki"));
    const targetLabel = fallback.targetLabel || (isDonorTarget
      ? "6 góc mẫu tham khảo phân khúc (chưa có sheet riêng)"
      : "6 góc mẫu (Target)");
    const targetBtnLabel = fallback.targetBtnLabel || (isDonorTarget ? "6 góc phân khúc" : "6 góc mẫu");
    const targetTone = fallback.targetTone || (isDonorTarget ? "warning" : "accent");
    const preferRealSecond = !!(fallback.preferRealSecond && hasDistinctReal && realUrl);
    return {
      domain: hitDomain,
      id: primaryId,
      hasStudio: !!studioUrl,
      hasTarget: !!targetUrl,
      hasReal: !!realUrl,
      hasDistinctReal,
      isDonorTarget,
      preferRealSecond,
      targetLabel,
      targetBtnLabel,
      targetTone,
      hasAny: !!(studioUrl || targetUrl || realUrl),
      studioUrl,
      targetUrl,
      realUrl,
      realKind,
      covered: !!hit?.covered, // its number plates and faces are covered (tools/cover_photos.swift)
    };
  },
};

export function renderRefToggleHtml(viewMode = "3d") {
  const modes = [
    ["3d", "Xem 3D"],
    ["ref", "So sánh 6 góc"],
    ["split", "Chia đôi 3D ↔ 6 góc"],
  ];
  return `<div class="cs-segmented-control" data-size="sm" role="group" aria-label="Chế độ đối chiếu 3D và 6 góc">
    ${modes.map(([k, lb]) => `<button type="button" class="cs-segmented-control-item" data-ref-view="${k}" ${viewMode === k ? "data-pressed" : ""}><span class="cs-segmented-control-label">${lb}</span></button>`).join("")}
  </div>`;
}

export function renderRefComparePaneHtml({
  viewMode = "3d",
  sourceMode = "auto",
  refInfo = null,
  title = "Đối chiếu 6 góc",
  subtitle = "",
  extraActionsHtml = "",
}) {
  const info = refInfo || {
    hasStudio: false,
    hasTarget: false,
    hasReal: false,
    hasDistinctReal: false,
    isDonorTarget: false,
    preferRealSecond: false,
    hasAny: false,
    studioUrl: "",
    targetUrl: "",
    realUrl: "",
  };
  const hiddenAttr = viewMode === "3d" ? "hidden" : "";
  const targetLabel = info.targetLabel || (info.isDonorTarget
    ? "6 góc mẫu tham khảo phân khúc (chưa có sheet riêng)"
    : "6 góc mẫu (Target)");
  const targetBtnLabel = info.targetBtnLabel || (info.isDonorTarget ? "6 góc phân khúc" : "6 góc mẫu");
  const targetTone = info.targetTone || (info.isDonorTarget ? "warning" : "accent");
  const hasDistinctReal = !!info.hasDistinctReal && !!info.targetUrl;
  const realCardLabel = (hasDistinctReal || info.realKind === "wiki")
    ? "Ảnh thực tế (Wikimedia)"
    : "Ảnh thực tế / Tham chiếu";
  const preferReal = !!(info.preferRealSecond && hasDistinctReal && info.realUrl);
  const compareTargetUrl = preferReal ? info.realUrl : (info.targetUrl || info.realUrl);
  const compareTargetLabel = preferReal
    ? realCardLabel
    : (info.targetUrl ? targetLabel : realCardLabel);
  const compareTargetTone = preferReal ? "accent" : (info.targetUrl ? targetTone : "accent");
  const hasCompareSecond = !!compareTargetUrl;
  const bothAvailable = info.hasStudio && hasCompareSecond;

  let activeSource = sourceMode;
  if (activeSource === "real" && info.hasTarget && !hasDistinctReal) {
    activeSource = bothAvailable ? "both" : "target";
  }
  if (activeSource === "auto") activeSource = bothAvailable ? "both" : (info.hasStudio ? "studio" : (info.targetUrl ? "target" : "real"));
  if (activeSource === "studio" && !info.hasStudio) activeSource = compareTargetUrl ? (preferReal ? "real" : (info.targetUrl ? "target" : "real")) : "studio";
  if (activeSource === "target" && !info.targetUrl) activeSource = info.hasReal ? "real" : "studio";
  if (activeSource === "real" && !info.hasReal) activeSource = info.targetUrl ? "target" : "studio";
  if (activeSource === "both" && !bothAvailable) activeSource = info.hasStudio ? "studio" : (compareTargetUrl ? (preferReal ? "real" : (info.targetUrl ? "target" : "real")) : "studio");

  const cards = [];
  if ((activeSource === "studio" || activeSource === "both") && info.studioUrl) {
    cards.push({ url: info.studioUrl, label: "Studio 6 góc (Render)", tone: "info" });
  }
  if (activeSource === "both" && compareTargetUrl) {
    cards.push({ url: compareTargetUrl, label: compareTargetLabel, tone: compareTargetTone });
  } else if (activeSource === "target" && info.targetUrl) {
    cards.push({ url: info.targetUrl, label: targetLabel, tone: targetTone });
  } else if (activeSource === "real" && info.realUrl) {
    cards.push({ url: info.realUrl, label: realCardLabel, tone: "accent" });
  }

  const primaryUrl = cards[0]?.url || "";

  return `<div class="studio-compare-ref" ${hiddenAttr}>
    <div class="studio-compare-ref-head">
      <div class="studio-inline-row">
        <strong class="cs-caption" style="font-weight:700">${esc(title)}</strong>
        ${subtitle ? `<span class="cs-caption studio-mono">${esc(subtitle)}</span>` : ""}
        <span class="cs-caption">Trước · Sau · Trái · Phải · Trên · 3/4</span>
      </div>
      <div class="studio-inline-row">
        ${(bothAvailable || hasDistinctReal) ? `
          <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Nguồn ảnh 6 góc">
            ${bothAvailable ? `<button type="button" class="cs-segmented-control-item" data-ref-source="both" ${activeSource === "both" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Cả hai</span></button>` : ""}
            ${info.hasStudio ? `<button type="button" class="cs-segmented-control-item" data-ref-source="studio" ${activeSource === "studio" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Studio 6 góc</span></button>` : ""}
            ${info.hasTarget ? `<button type="button" class="cs-segmented-control-item" data-ref-source="target" ${activeSource === "target" ? "data-pressed" : ""}><span class="cs-segmented-control-label">${esc(targetBtnLabel)}</span></button>` : ""}
            ${(hasDistinctReal || (!info.hasTarget && info.hasReal)) ? `<button type="button" class="cs-segmented-control-item" data-ref-source="real" ${activeSource === "real" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Thực tế</span></button>` : ""}
          </div>
        ` : info.hasStudio ? badge("Studio 6 góc", { tone: "info" }) : info.hasTarget ? badge(targetBtnLabel, { tone: targetTone }) : info.hasReal ? badge("Ảnh tham chiếu", { tone: "accent" }) : ""}
        ${extraActionsHtml}
        ${primaryUrl ? `<button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-ref-zoom="${esc(primaryUrl)}">Phóng to</button>` : ""}
      </div>
    </div>
    <div class="studio-compare-ref-body">
      ${cards.length ? `
        <div class="studio-compare-ref-grid" data-count="${cards.length}">
          ${cards.map((c) => `
            <figure class="studio-compare-ref-figure">
              <div class="studio-compare-ref-caption">${badge(c.label, { tone: c.tone })}<span class="cs-caption">Nhấn để phóng to</span></div>
              <img src="${esc(c.url)}" alt="${esc(title)} — ${esc(c.label)}" data-ref-img="1" data-ref-zoom="${esc(c.url)}" loading="eager">
            </figure>
          `).join("")}
        </div>
      ` : `
        <div class="cs-empty-state" data-size="sm">
          <div class="cs-empty-state-icon">${ICONS.image}</div>
          <h3 class="cs-empty-state-title">Chưa có bảng tham chiếu 6 góc</h3>
          <p class="cs-empty-state-description">Chạy <code class="studio-code-inline">render_6view_sheets.py</code> hoặc <code class="studio-code-inline">fetch_refs.py</code> để tạo bảng đối chiếu cho mục này.</p>
        </div>
      `}
    </div>
  </div>`;
}

export function openRefZoomModal({ title = "Ảnh tham chiếu 6 góc", subtitle = "", url, altLabel = "" }) {
  const modal = document.getElementById("modal-root");
  if (!modal || !url) return;
  modal.innerHTML = `
    <div class="studio-modal-host" role="dialog" aria-modal="true" aria-labelledby="studio-ref-modal-title">
      <div class="studio-modal-backdrop" data-close="1"></div>
      <div class="studio-modal-panel studio-veh-ref-modal">
        <div class="cs-dialog-header">
          <div class="cs-dialog-heading">
            <h2 class="cs-dialog-title" id="studio-ref-modal-title">${esc(title)}</h2>
            ${subtitle ? `<p class="cs-dialog-description studio-mono">${esc(subtitle)}</p>` : ""}
          </div>
          <button type="button" class="cs-dialog-close" data-close="1" aria-label="Đóng">${ICONS.close}</button>
        </div>
        <img class="studio-veh-ref-full" src="${esc(url)}" alt="${esc(altLabel || title)}">
      </div>
    </div>
  `;
  modal.querySelectorAll("[data-close]").forEach((x) => {
    x.onclick = () => { modal.innerHTML = ""; };
  });
}

export function wireRefCompareControls(scope, {
  getState,
  onRerenderPane,
  title = "Đối chiếu 6 góc",
  subtitle = "",
}) {
  if (!scope) return;
  scope.querySelectorAll("[data-ref-view]").forEach((b) => {
    b.onclick = () => {
      const next = b.dataset.refView || "3d";
      const st = getState();
      st.refViewMode = next;
      scope.querySelectorAll("[data-ref-view]").forEach((x) => {
        if (x.dataset.refView === next) x.setAttribute("data-pressed", "");
        else x.removeAttribute("data-pressed");
      });
      const stage = scope.querySelector(".studio-compare-stage");
      if (stage) stage.dataset.compareView = next;
      const stageGrid = scope.querySelector(".studio-veh-stage-grid, .studio-people-stage-grid");
      if (stageGrid) stageGrid.dataset.stageMode = next;
      const refHost = scope.querySelector(".studio-compare-ref-host");
      if (refHost) refHost.hidden = next === "3d";
      const refPane = scope.querySelector(".studio-compare-ref");
      if (refPane) refPane.hidden = next === "3d";
      onRerenderPane?.(next);
    };
  });

  scope.querySelectorAll("[data-ref-source]").forEach((b) => {
    b.onclick = () => {
      const next = b.dataset.refSource || "auto";
      const st = getState();
      st.refSource = next;
      onRerenderPane?.(st.refViewMode || "3d");
    };
  });

  scope.querySelectorAll("[data-ref-zoom]").forEach((el) => {
    el.onclick = () => openRefZoomModal({ title, subtitle, url: el.dataset.refZoom });
  });

  scope.querySelectorAll("img[data-ref-img]").forEach((img) => {
    img.onerror = () => {
      const fig = img.closest(".studio-compare-ref-figure");
      if (fig) {
        fig.innerHTML = `<div class="cs-caption">Không tải được ảnh tham chiếu từ máy chủ cục bộ.</div>`;
      }
    };
  });
}

export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} kB`;
  return `${(v / (1024 * 1024)).toFixed(2)} MB`;
}

export function fmtInt(n) {
  return (Number(n) || 0).toLocaleString("vi-VN");
}

export function fmtTime(iso) {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleString("vi-VN", { hour12: false });
  } catch {
    return iso;
  }
}

export const ICONS = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4m0 4h.01M10.3 3.9 2.6 17.5A2 2 0 0 0 4.3 20.5h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>',
  err: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m15 9-6 6m0-6 6 6"/></svg>',
  info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4m0-4h.01"/></svg>',
  cube: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2 20 6.5v11L12 22 4 17.5v-11L12 2Z"/><path d="M12 22V12m0 0 8-5.5M12 12 4 6.5"/></svg>',
  spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="7" r="4"/><path d="M5 21a7 7 0 0 1 14 0"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 16-5-5-6 6-2-2-5 5"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M17.5 19H7a4 4 0 0 1-.5-7.97A5.5 5.5 0 0 1 17.2 9.5a3.5 3.5 0 0 1 .3 9.5Z"/></svg>',
  upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m0 0-4-4m4 4 4-4"/><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
  undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m18 6-12 12M6 6l12 12"/></svg>',
};

export function badge(label, { tone = "primary", variant = "soft", size = "sm", icon = "" } = {}) {
  const ic = icon ? `<span class="cs-badge-icon" aria-hidden="true">${icon}</span>` : "";
  return `<span class="cs-badge" data-variant="${esc(variant)}" data-tone="${esc(tone)}" data-size="${esc(size)}">${ic}<span class="cs-badge-label">${esc(label)}</span></span>`;
}

export function cdnBadge(status) {
  if (status === "synced") return badge("CDN khớp", { tone: "success", icon: ICONS.check });
  if (status === "modified") return badge("Chờ web-push", { tone: "warning", icon: ICONS.warn });
  if (status === "missing") return badge("Thiếu cục bộ", { tone: "danger", icon: ICONS.err });
  if (status === "oversized") return badge("Vượt 200 kB (CDN)", { tone: "warning", icon: ICONS.warn });
  return badge("Trong Git", { tone: "primary", icon: ICONS.info });
}

export function showToast({ title, description = "", tone = "info", actionLabel = "", onAction = null, timeout = actionLabel ? 12000 : 6500 }) {
  const root = document.getElementById("toast-root");
  if (!root) return;
  const el = document.createElement("div");
  el.className = "studio-toast";
  el.dataset.tone = tone;
  el.setAttribute("role", tone === "danger" ? "alert" : "status");
  const icon = tone === "success" ? ICONS.check : tone === "warning" ? ICONS.warn : tone === "danger" ? ICONS.err : ICONS.info;
  el.innerHTML = `
    <span class="cs-toast-icon" aria-hidden="true">${icon}</span>
    <div class="cs-toast-text">
      <p class="cs-toast-title">${esc(title)}</p>
      ${description ? `<p class="cs-toast-description">${esc(description)}</p>` : ""}
      ${actionLabel ? `<div class="cs-toast-action"><button type="button" class="cs-button" data-variant="secondary" data-size="sm">${esc(actionLabel)}</button></div>` : ""}
    </div>
    <button type="button" class="cs-dialog-close" aria-label="Đóng thông báo">${ICONS.close}</button>
  `;
  const remove = () => el.remove();
  el.querySelector(".cs-dialog-close").onclick = remove;
  if (actionLabel && onAction) {
    el.querySelector(".cs-toast-action button").onclick = () => { remove(); onAction(); };
  }
  root.append(el);
  const end = () => (el.matches(":hover, :focus-within") ? setTimeout(end, 2000) : remove()); // (nothing goes away under the hand)
  if (timeout > 0) setTimeout(end, timeout);
}

export function showConfirmDialog({ title, description, confirmLabel = "Xác nhận", cancelLabel = "Hủy", tone = "danger", onConfirm }) {
  const root = document.getElementById("modal-root");
  if (!root) return;
  root.innerHTML = `
    <div class="studio-modal-host" role="dialog" aria-modal="true" aria-labelledby="dlg-title">
      <div class="studio-modal-backdrop" data-close="1"></div>
      <div class="studio-modal-panel">
        <div class="cs-dialog-header">
          <span class="cs-dialog-icon" data-tone="${esc(tone)}" aria-hidden="true">${tone === "danger" ? ICONS.warn : ICONS.info}</span>
          <div class="cs-dialog-heading">
            <h2 class="cs-dialog-title" id="dlg-title">${esc(title)}</h2>
            <p class="cs-dialog-description">${esc(description)}</p>
          </div>
          <button type="button" class="cs-dialog-close" data-close="1" aria-label="Đóng hộp thoại">${ICONS.close}</button>
        </div>
        <div class="cs-dialog-footer">
          <button type="button" class="cs-button" data-variant="ghost" data-close="1">${esc(cancelLabel)}</button>
          <button type="button" class="cs-button" data-variant="${tone === "danger" ? "danger" : "primary"}" id="dlg-confirm">${esc(confirmLabel)}</button>
        </div>
      </div>
    </div>
  `;
  const close = () => { root.innerHTML = ""; };
  root.querySelectorAll("[data-close]").forEach((b) => { b.onclick = close; });
  root.querySelector("#dlg-confirm").onclick = async () => { close(); await onConfirm?.(); };
}

export function renderOverviewHtml({
  entities = [],
  all = [],
  kitAssets = {},
  ov = null,
  vehiclesManifest = null,
  charsDoc = null,
  refSheets = null,
  queueTab = "review",
  review, // {rows: [{key, name, group, mark, fault, date}] (every entity), general: [text], mark, group (the filter), pill}
  spriteOf,
}) {
  const nonPv = entities.length ? entities : all.filter((a) => a.domain !== "person" && a.domain !== "vehicle");
  const vehTotal = Number(vehiclesManifest?.total_vehicles ?? Object.keys(vehiclesManifest?.vehicles || {}).length ?? ov?.vehicles_total ?? 0);
  const vehList = Object.values(vehiclesManifest?.vehicles || {});
  const vehHasExplicitPbr = Number(vehiclesManifest?.version || 1) >= 2 || vehList.some((v) => typeof v?.pbr === "boolean");
  const vehPbrCount = vehList.length
    ? (vehHasExplicitPbr ? vehList.filter((v) => v.pbr !== false).length : vehList.length)
    : vehTotal;
  const vehRefCount = vehList.length
    ? vehList.filter((v) => v.has_6view || v.ref_sheet).length
    : (Number(refSheets?.counts?.vehicle?.studio || 0) || Number(refSheets?.counts?.vehicle?.real || 0) || vehTotal);

  const charMap = charsDoc?.characters || {};
  const peopleTotal = Object.keys(charMap).length || all.filter((a) => a.domain === "person").length;
  const peopleFacesCount = Object.keys(charsDoc?.faces || {}).length || 18;
  const peopleClipsCount = Object.keys(charsDoc?.clips || {}).length || 27;
  const peopleBytes = Number(charsDoc?.total_bytes || 0);

  const entTotal = nonPv.length;
  const entPbr = nonPv.filter((a) => a.visual.model && kitAssets[a.visual.model]?.pbr).length;
  const spriteCount = nonPv.filter((a) => spriteOf(a)).length;

  const refCounts = refSheets?.counts || ov?.ref_sheets || {};
  const refItems = refSheets?.items || {};
  const hasEntity6v = (a) => {
    const k1 = a.visual?.model ? `${a.domain}/${a.visual.model}` : "";
    const k2 = `${a.domain}/${a.id}`;
    const e = (k1 && refItems[k1]) || refItems[k2];
    return !!(e && (e.studio || e.real));
  };

  let ent6v = 0;
  if (Object.keys(refItems).length) {
    ent6v = nonPv.filter(hasEntity6v).length;
  } else {
    for (const d of ["animal", "flora", "building", "structure", "prop", "vessel", "rail", "fx"]) {
      const dc = refCounts[d];
      if (dc) ent6v += Math.max(Number(dc.studio || 0), Number(dc.real || 0));
    }
  }

  const grandTotal = vehTotal + peopleTotal + entTotal;
  const people6v = refCounts.person
    ? Math.max(Number(refCounts.person.studio || 0), Number(refCounts.person.real || 0), peopleTotal)
    : peopleTotal;
  const total6v = vehRefCount + people6v + ent6v;
  const pct6v = Math.round((total6v / Math.max(1, grandTotal)) * 100);
  const studio6vTotal = Object.values(refCounts).reduce((s, c) => s + Number(c?.studio || 0), 0);

  const packBytes = (ov?.packs || []).reduce((s, p) => s + (p.bytes || 0), 0);
  const vehBytes = Number(vehiclesManifest?.total_bytes || 0);
  const totalBundleBytes = packBytes + vehBytes + peopleBytes;
  const cdnCounts = ov?.cdn?.counts || { total: 0, synced: 0, modified: 0, missing: 0, oversized_local: 0 };
  const dirtyCount = (ov?.cdn?.dirty || []).length;

  // Domain stats strictly for the 328 non-PV entities
  const domMap = new Map();
  for (const a of nonPv) {
    if (!domMap.has(a.domain)) domMap.set(a.domain, { total: 0, pbr: 0, sprite: 0, sixView: 0 });
    const d = domMap.get(a.domain);
    d.total++;
    if (kitAssets[a.visual.model]?.pbr) d.pbr++;
    if (spriteOf(a)) d.sprite++;
    if (hasEntity6v(a)) d.sixView++;
  }

  // Queue tabs (only non-PV entities so zero overlap with Phương tiện / Con người)
  const nonPbr = nonPv
    .filter((a) => a.visual.model && !kitAssets[a.visual.model]?.pbr)
    .sort((a, b) => (b.visual.tris || 0) - (a.visual.tris || 0));
  const noSprite = nonPv.filter((a) => !spriteOf(a));
  const heavyPacks = [...(ov?.packs || [])].sort((a, b) => b.bytes - a.bytes).slice(0, 20);
  const dirtyFiles = ov?.cdn?.dirty || [];

  const countOf = (rows) => rows.reduce((n, x) => { n[x.mark || "none"]++; return n; }, { ok: 0, fix: 0, recheck: 0, none: 0 });
  const seen = countOf(review.rows), okPct = Math.round((seen.ok / Math.max(1, review.rows.length)) * 100);
  const markCell = (k, label, tone) => `<button type="button" class="studio-mark-count" data-tone="${tone}" data-review-mark="${k}"><b>${fmtInt(seen[k])}</b><span>${label}</span></button>`;

  let queueRowsHtml = "";
  if (queueTab === "review") {
    const rows = review.rows.filter((x) => (!review.group || x.group === review.group) && (x.mark || "none") === review.mark);
    queueRowsHtml = `
      <div class="studio-inline-row studio-review-bar">
        <select class="cs-input studio-select" data-size="sm" data-review-filter="mark" aria-label="Dấu duyệt">${[["fix", "Cần sửa"], ["recheck", "Cần xem lại"], ["none", "Chưa xem"], ["ok", "Đạt"]].map(([k, l]) => `<option value="${k}" ${review.mark === k ? "selected" : ""}>${l} (${fmtInt(countOf(review.rows.filter((x) => !review.group || x.group === review.group))[k])})</option>`).join("")}</select>
        <select class="cs-input studio-select" data-size="sm" data-review-filter="group" aria-label="Nhóm"><option value="">Mọi nhóm</option>${RESOURCE_GROUPS.map((g) => `<option value="${esc(g.id)}" ${review.group === g.id ? "selected" : ""}>${esc(g.label)}</option>`).join("")}</select>
        <span class="cs-caption">${fmtInt(rows.length)} mục${rows.length > 200 ? ", hiện 200 mục đầu" : ""}</span>
      </div>
      ${review.general.length && review.mark === "fix" ? `<p class="cs-caption">Lỗi chung chưa gắn vào từng mẫu: ${review.general.map(esc).join("; ")}.</p>` : ""}
      ${rows.length ? `<table class="cs-table">
        <thead class="cs-table-header"><tr class="cs-table-row"><th class="cs-table-head">Thực thể</th><th class="cs-table-head">Nhóm</th><th class="cs-table-head">Lỗi thấy được</th>
          <th class="cs-table-head">Ngày</th><th class="cs-table-head" data-align="end">Thao tác</th></tr></thead>
        <tbody class="cs-table-body">${rows.slice(0, 200).map((x) => `
          <tr class="cs-table-row">
            <td class="cs-table-cell"><b>${esc(x.name)}</b><br><span class="cs-caption studio-mono">${esc(x.key)}</span></td>
            <td class="cs-table-cell">${esc(groupById(x.group)?.label || "-")}</td>
            <td class="cs-table-cell studio-fault">${esc(x.fault || "-")}</td>
            <td class="cs-table-cell">${esc(x.date ? x.date.split("-").reverse().join("/") : "-")}</td>
            <td class="cs-table-cell" data-align="end"><button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-open-id="${esc(x.key)}">Mở</button></td>
          </tr>`).join("")}</tbody></table>`
      : '<div class="cs-empty-state" data-size="sm"><h3 class="cs-empty-state-title">Không có mục nào</h3></div>'}`;
  } else if (queueTab === "non_pbr") {
    queueRowsHtml = nonPbr.length
      ? `<table class="cs-table">
          <thead class="cs-table-header"><tr class="cs-table-row">
            <th class="cs-table-head">Thực thể</th><th class="cs-table-head">Nhóm</th>
            <th class="cs-table-head">Gói 3D</th><th class="cs-table-head" data-align="end" data-numeric>Tam giác</th>
            <th class="cs-table-head" data-align="end">Thao tác</th>
          </tr></thead>
          <tbody class="cs-table-body">${nonPbr.slice(0, 24).map((a) => `
            <tr class="cs-table-row">
              <td class="cs-table-cell"><b>${esc(a.name.vi)}</b><br><span class="cs-caption studio-mono">${esc(a.id)}</span></td>
              <td class="cs-table-cell">${badge(DOM_VI[a.domain] || a.domain, { tone: DOM_TONE[a.domain] || "blue" })}</td>
              <td class="cs-table-cell studio-mono">${esc(a.visual.pack || "-")}</td>
              <td class="cs-table-cell" data-align="end" data-numeric>${fmtInt(a.visual.tris || 0)}</td>
              <td class="cs-table-cell" data-align="end">
                <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-open-id="${esc(a.id)}">Nâng cấp 3D</button>
              </td>
            </tr>`).join("")}
          </tbody></table>`
      : `<div class="cs-empty-state" data-size="sm"><div class="cs-empty-state-icon">${ICONS.check}</div><h3 class="cs-empty-state-title">Tất cả ${fmtInt(entTotal)} thực thể đã đạt chuẩn PBR</h3></div>`;
  } else if (queueTab === "no_sprite") {
    queueRowsHtml = noSprite.length
      ? `<table class="cs-table">
          <thead class="cs-table-header"><tr class="cs-table-row">
            <th class="cs-table-head">Thực thể</th><th class="cs-table-head">Nhóm</th>
            <th class="cs-table-head">Nguồn 3D</th><th class="cs-table-head" data-align="end">Thao tác</th>
          </tr></thead>
          <tbody class="cs-table-body">${noSprite.map((a) => `
            <tr class="cs-table-row">
              <td class="cs-table-cell"><b>${esc(a.name.vi)}</b><br><span class="cs-caption studio-mono">${esc(a.id)}</span></td>
              <td class="cs-table-cell">${badge(DOM_VI[a.domain] || a.domain, { tone: DOM_TONE[a.domain] || "blue" })}</td>
              <td class="cs-table-cell studio-mono">${esc(a.visual.model || "-")}</td>
              <td class="cs-table-cell" data-align="end">
                <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-open-id="${esc(a.id)}">Mở Studio</button>
              </td>
            </tr>`).join("")}
          </tbody></table>`
      : `<div class="cs-empty-state" data-size="sm"><div class="cs-empty-state-icon">${ICONS.check}</div><h3 class="cs-empty-state-title">Đủ sprite 2D cho toàn bộ ${fmtInt(entTotal)} thực thể</h3></div>`;
  } else if (queueTab === "heavy_packs") {
    queueRowsHtml = `<table class="cs-table">
      <thead class="cs-table-header"><tr class="cs-table-row">
        <th class="cs-table-head">Gói 3D</th><th class="cs-table-head" data-align="end" data-numeric>Số mẫu</th>
        <th class="cs-table-head" data-align="end" data-numeric>Nén (.glb.gz)</th><th class="cs-table-head">Trạng thái CDN</th>
        <th class="cs-table-head" data-align="end">Thao tác</th>
      </tr></thead>
      <tbody class="cs-table-body">${heavyPacks.map((p) => `
        <tr class="cs-table-row">
          <td class="cs-table-cell studio-mono"><b>${esc(p.id)}</b></td>
          <td class="cs-table-cell" data-align="end" data-numeric>${p.asset_count}</td>
          <td class="cs-table-cell" data-align="end" data-numeric>${fmtBytes(p.bytes)}</td>
          <td class="cs-table-cell">${cdnBadge(p.cdn_status)}</td>
          <td class="cs-table-cell" data-align="end">
            <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-jump-pack="${esc(p.id)}">Xem mẫu</button>
          </td>
        </tr>`).join("")}
      </tbody></table>`;
  } else {
    queueRowsHtml = dirtyFiles.length
      ? `<table class="cs-table">
          <thead class="cs-table-header"><tr class="cs-table-row">
            <th class="cs-table-head">Đường dẫn tệp</th><th class="cs-table-head" data-align="end" data-numeric>Dung lượng</th>
            <th class="cs-table-head">Trạng thái</th>
          </tr></thead>
          <tbody class="cs-table-body">${dirtyFiles.map((f) => `
            <tr class="cs-table-row">
              <td class="cs-table-cell studio-mono">${esc(f.path)}</td>
              <td class="cs-table-cell" data-align="end" data-numeric>${fmtBytes(f.bytes)}</td>
              <td class="cs-table-cell">${cdnBadge(f.status)}</td>
            </tr>`).join("")}
          </tbody></table>`
      : `<div class="cs-empty-state" data-size="sm"><div class="cs-empty-state-icon">${ICONS.check}</div><h3 class="cs-empty-state-title">Mọi tệp CDN đều khớp với data/web-assets.json</h3><p class="cs-empty-state-description">Không có tệp nào thay đổi cục bộ hoặc vượt ngưỡng 200 KiB chưa quét.</p></div>`;
  }

  return `
    <section class="cs-card studio-hero" data-surface="ink" data-theme="dark">
      <div class="studio-hero-copy">
        <span class="cs-overline">vnciv Asset Studio · ${fmtInt(grandTotal)} Mô Hình 2D/3D</span>
        <h2 class="cs-h2">Trung tâm quản lý &amp; nâng cấp tài sản 3D</h2>
        <p class="cs-body">8 nhóm tài nguyên thống nhất không trùng lặp (${fmtInt(vehTotal)} Phương tiện · ${fmtInt(peopleTotal)} Con người · ${fmtInt(entTotal)} Môi trường, Văn hóa &amp; Động vật). Đối chiếu trực tiếp 3D ↔ 6 góc, kiểm tra chuẩn PBR và đồng bộ CDN trên máy cục bộ.</p>
        <div class="studio-hero-actions">
          <button type="button" class="cs-button" data-variant="accent" data-size="sm" data-review-mark="fix">${ICONS.spark}<span>Xem ${fmtInt(seen.fix)} mẫu cần sửa</span></button>
          <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-jump-view="vehicles">Phương tiện (${fmtInt(vehTotal)})</button>
          <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-jump-view="people">Con người (${fmtInt(peopleTotal)})</button>
          <button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-run-job="regen">Chạy Regen</button>
        </div>
      </div>
      <div class="studio-hero-meter">
        <div class="cs-meter">
          <span class="cs-meter-label">Đã duyệt đạt bằng mắt (gồm ${fmtInt(review.rows.length - grandTotal)} mẫu chung của bản đồ)</span>
          <span class="cs-meter-value">${fmtInt(seen.ok)} / ${fmtInt(review.rows.length)} (${okPct}%)</span>
          <div class="cs-meter-track" role="progressbar" aria-label="Đã duyệt đạt" aria-valuenow="${okPct}" aria-valuemin="0" aria-valuemax="100">
            <div class="cs-meter-indicator" style="width:${okPct}%"></div>
          </div>
        </div>
        <div class="studio-mark-counts" role="group" aria-label="Đếm theo dấu duyệt">
          ${markCell("fix", "Cần sửa", "danger")}${markCell("recheck", "Cần xem lại", "warning")}${markCell("none", "Chưa xem", "primary")}${markCell("ok", "Đạt", "success")}
        </div>
        <div class="cs-meter">
          <span class="cs-meter-label">Độ phủ đối chiếu 6 góc</span>
          <span class="cs-meter-value">${fmtInt(total6v)} / ${fmtInt(grandTotal)} (${pct6v}%)</span>
          <div class="cs-meter-track" role="progressbar" aria-valuenow="${pct6v}" aria-valuemin="0" aria-valuemax="100">
            <div class="cs-meter-indicator" style="width:${pct6v}%"></div>
          </div>
        </div>
        <div class="studio-inline-row">
          ${dirtyCount ? badge(`${dirtyCount} tệp chờ đồng bộ CDN`, { tone: "warning", icon: ICONS.warn }) : badge(`CDN đồng bộ ${cdnCounts.synced}/${cdnCounts.total}`, { tone: "success", icon: ICONS.check })}
          ${ov?.tools?.blender ? badge("Blender sẵn sàng", { tone: "info", icon: ICONS.check }) : badge("Không có Blender", { tone: "warning", icon: ICONS.warn })}
        </div>
      </div>
    </section>

    <section class="studio-stats-grid" aria-label="Thống kê hợp nhất 854 mô hình">
      <article class="cs-stat">
        <span class="cs-stat-label">Tổng tài nguyên hợp nhất</span>
        <span class="cs-stat-value">${fmtInt(grandTotal)}</span>
        <span class="cs-icon-tile" data-tone="primary" aria-hidden="true">${ICONS.cube}</span>
        <div class="cs-stat-meta"><span class="cs-stat-hint">8 nhóm duy nhất · 0 trùng lặp</span></div>
      </article>
      <article class="cs-stat">
        <span class="cs-stat-label">Phương tiện (Luật GT 2024)</span>
        <span class="cs-stat-value">${fmtInt(vehTotal)}</span>
        <span class="cs-icon-tile" data-tone="amber" aria-hidden="true">${ICONS.spark}</span>
        <div class="cs-stat-meta"><span class="cs-stat-hint">${fmtInt(vehPbrCount)} có lớp vật liệu · ${fmtInt(vehRefCount)}/${fmtInt(vehTotal)} có 6 góc</span></div>
      </article>
      <article class="cs-stat">
        <span class="cs-stat-label">Con người (41-bone Rig)</span>
        <span class="cs-stat-value">${fmtInt(peopleTotal)}</span>
        <span class="cs-icon-tile" data-tone="blue" aria-hidden="true">${ICONS.person}</span>
        <div class="cs-stat-meta"><span class="cs-stat-hint">7 ngành nghề · ${peopleFacesCount} mặt · ${peopleClipsCount} clips</span></div>
      </article>
      <article class="cs-stat">
        <span class="cs-stat-label">Môi trường · Văn hóa · Động vật</span>
        <span class="cs-stat-value">${fmtInt(entTotal)}</span>
        <span class="cs-icon-tile" data-tone="teal" aria-hidden="true">${ICONS.image}</span>
        <div class="cs-stat-meta"><span class="cs-stat-hint">${fmtInt(entPbr)}/${fmtInt(entTotal)} có lớp vật liệu · ${fmtInt(spriteCount)} Sprite 2D</span></div>
      </article>
      <article class="cs-stat">
        <span class="cs-stat-label">6-View &amp; Đồng bộ CDN</span>
        <span class="cs-stat-value">${fmtInt(total6v)} / ${fmtInt(grandTotal)}</span>
        <span class="cs-icon-tile" data-tone="magenta" aria-hidden="true">${ICONS.cloud}</span>
        <div class="cs-stat-meta"><span class="cs-stat-hint">${studio6vTotal ? `${fmtInt(studio6vTotal)} Studio · ` : ""}${cdnCounts.synced}/${cdnCounts.total} CDN · ${fmtBytes(totalBundleBytes)}</span></div>
      </article>
    </section>

    <section class="studio-form-stack">
      <div class="studio-section-head">
        <h3 class="cs-h3">8 Nhóm Tài nguyên (0 chồng lấn)</h3>
        <span class="cs-caption">Nhấn vào từng nhóm để mở trình duyệt và đối chiếu 3D ↔ 6 góc</span>
      </div>
      <div class="studio-domain-grid">
        ${RESOURCE_GROUPS.map((g) => {
          let total = 0;
          const done = review.rows.filter((x) => x.group === g.id && x.mark === "ok").length, bad = review.rows.filter((x) => x.group === g.id && x.mark === "fix").length;
          let sixV = 0;
          let actionAttr = "";
          if (g.id === "vehicles") {
            total = vehTotal;
            sixV = vehRefCount;
            actionAttr = `data-jump-view="vehicles"`;
          } else if (g.id === "people") {
            total = peopleTotal;
            sixV = people6v;
            actionAttr = `data-jump-view="people"`;
          } else {
            for (const d of g.domains) {
              const s = domMap.get(d);
              if (s) {
                total += s.total;
                sixV += s.sixView;
              }
            }
            if (g.domains.length === 1 && refCounts[g.domains[0]]) {
              const dc = refCounts[g.domains[0]];
              sixV = Math.max(sixV, Number(dc.studio || 0), Number(dc.real || 0));
            } else if (g.domains.length > 1) {
              let rcSum = 0;
              for (const d of g.domains) {
                if (refCounts[d]) rcSum += Math.max(Number(refCounts[d].studio || 0), Number(refCounts[d].real || 0));
              }
              sixV = Math.max(sixV, rcSum);
            }
            actionAttr = `data-jump-group="${esc(g.id)}"`;
          }
          const all = review.rows.filter((x) => x.group === g.id).length, pct = Math.round((done / Math.max(1, all)) * 100);
          return `<button type="button" class="cs-card studio-domain-card" data-interactive="" ${actionAttr}>
            <div class="studio-domain-top">
              <div class="studio-domain-title">
                <span class="cs-icon-tile" data-tone="${esc(g.tone)}" data-size="sm" aria-hidden="true">${g.id === "people" ? ICONS.person : ICONS.cube}</span>
                <span class="cs-card-title">${esc(g.label)}</span>
              </div>
              <span class="cs-badge" data-variant="soft" data-tone="${esc(g.tone)}" data-size="sm"><span class="cs-badge-label">${fmtInt(total)}</span></span>
            </div>
            <p class="cs-caption">${esc(g.subtitle)}${sixV ? ` · ${fmtInt(sixV)} 6 góc` : ""}</p>
            <div class="cs-meter" data-tone="primary">
              <span class="cs-caption">Đạt${bad ? ` · ${fmtInt(bad)} cần sửa` : ""}</span>
              <span class="cs-meter-value">${fmtInt(done)}/${fmtInt(all)} (${pct}%)</span>
              <div class="cs-meter-track"><div class="cs-meter-indicator" style="width:${pct}%"></div></div>
            </div>
          </button>`;
        }).join("")}
      </div>
    </section>

    <section class="cs-card">
      <div class="studio-section-head">
        <div class="cs-card-header">
          <h3 class="cs-card-title">Việc cần làm</h3>
          <p class="cs-card-description">Danh sách duyệt bằng mắt nằm trong dự án (data/entity-review.json). Các tab sau là số đo kỹ thuật: có lớp vật liệu PBR không có nghĩa là mẫu đẹp.</p>
        </div>
        ${dirtyCount ? `<button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-run-job="web-scan">Chạy web-scan</button>` : ""}
      </div>
      <div class="cs-tabs">
        <div class="cs-tabs-list" role="tablist" aria-label="Hàng đợi kiểm tra">
          <button type="button" class="cs-tabs-tab" role="tab" data-queue-tab="review" aria-selected="${queueTab === "review" ? "true" : "false"}" tabindex="${queueTab === "review" ? "0" : "-1"}" ${queueTab === "review" ? "data-active" : ""}>Duyệt bằng mắt</button>
          <button type="button" class="cs-tabs-tab" role="tab" data-queue-tab="non_pbr" aria-selected="${queueTab === "non_pbr" ? "true" : "false"}" tabindex="${queueTab === "non_pbr" ? "0" : "-1"}" ${queueTab === "non_pbr" ? "data-active" : ""}>Chưa lên PBR (${nonPbr.length})</button>
          <button type="button" class="cs-tabs-tab" role="tab" data-queue-tab="no_sprite" aria-selected="${queueTab === "no_sprite" ? "true" : "false"}" tabindex="${queueTab === "no_sprite" ? "0" : "-1"}" ${queueTab === "no_sprite" ? "data-active" : ""}>Thiếu Sprite 2D (${noSprite.length})</button>
          <button type="button" class="cs-tabs-tab" role="tab" data-queue-tab="heavy_packs" aria-selected="${queueTab === "heavy_packs" ? "true" : "false"}" tabindex="${queueTab === "heavy_packs" ? "0" : "-1"}" ${queueTab === "heavy_packs" ? "data-active" : ""}>Gói 3D nặng nhất (${heavyPacks.length})</button>
          <button type="button" class="cs-tabs-tab" role="tab" data-queue-tab="cdn_dirty" aria-selected="${queueTab === "cdn_dirty" ? "true" : "false"}" tabindex="${queueTab === "cdn_dirty" ? "0" : "-1"}" ${queueTab === "cdn_dirty" ? "data-active" : ""}>Chờ đồng bộ CDN (${dirtyFiles.length})</button>
        </div>
        <div class="cs-tabs-panel" role="tabpanel">
          <div class="cs-table-scroll">${queueRowsHtml}</div>
        </div>
      </div>
    </section>
  `;
}

export function renderCatalogBrowserHtml({ rows, viewMode = "grid", kitAssets, spriteOf, singleDomain = false, activeGroup = null }) {
  const showRows = rows.slice(0, 120);
  const clipped = rows.length > showRows.length;
  const heading = activeGroup ? activeGroup.label : "Tất cả thực thể (Môi trường · Văn hóa · Động vật)";
  const header = `
    <div class="studio-section-head">
      <div>
        <h2 class="cs-h3">${esc(heading)} (${fmtInt(rows.length)})</h2>
        <p class="cs-caption">Chọn thực thể ở cột trái hoặc nhấn thẻ bên dưới để mở Studio 3D/2D &amp; đối chiếu 6 góc. ${clipped ? `Đang hiển thị ${showRows.length} mục đầu tiên.` : ""}</p>
      </div>
      <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Chế độ xem danh sách">
        <button type="button" class="cs-segmented-control-item" data-browser-mode="grid" ${viewMode === "grid" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Lưới thẻ</span></button>
        <button type="button" class="cs-segmented-control-item" data-browser-mode="table" ${viewMode === "table" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Bảng chi tiết</span></button>
      </div>
    </div>
  `;
  if (!rows.length) {
    return `${header}<div class="cs-empty-state"><div class="cs-empty-state-icon">${ICONS.info}</div><h3 class="cs-empty-state-title">Không có thực thể phù hợp bộ lọc</h3><p class="cs-empty-state-description">Hãy thử từ khóa khác hoặc bấm Xóa lọc ở cột trái.</p></div>`;
  }
  if (viewMode === "table") {
    return `${header}
      <div class="cs-table-scroll">
        <table class="cs-table">
          <thead class="cs-table-header"><tr class="cs-table-row">
            <th class="cs-table-head">Tên</th>${singleDomain ? "" : '<th class="cs-table-head">Nhóm</th>'}
            <th class="cs-table-head">Gói 3D</th><th class="cs-table-head">Tier / PBR / 6 góc</th>
            <th class="cs-table-head" data-align="end" data-numeric>Tam giác</th>
            <th class="cs-table-head" data-align="end">Mở</th>
          </tr></thead>
          <tbody class="cs-table-body">${showRows.map((a) => {
            const kitRec = kitAssets[a.visual.model] || {};
            const isPbr = !!kitRec.pbr;
            const refInfo = refSheetsStore.lookup(a.domain, [a.visual.model, a.id]);
            return `<tr class="cs-table-row">
              <td class="cs-table-cell"><b>${esc(a.name.vi)}</b><br><span class="cs-caption studio-mono">${esc(a.id)}</span></td>
              ${singleDomain ? "" : `<td class="cs-table-cell">${badge(DOM_VI[a.domain] || a.domain, { tone: DOM_TONE[a.domain] || "blue" })}</td>`}
              <td class="cs-table-cell studio-mono">${esc(a.visual.pack || "-")}</td>
              <td class="cs-table-cell">
                <div class="studio-inline-row">
                  ${tierBadgeHtml(kitRec.tier)}
                  ${isPbr ? badge("PBR", { tone: "success", icon: ICONS.check }) : badge("Chưa PBR", { tone: "warning", icon: ICONS.warn })}
                  ${refInfo.hasAny ? badge(refInfo.hasStudio ? "6V" : "Ref", { tone: "info" }) : ""}
                </div>
              </td>
              <td class="cs-table-cell" data-align="end" data-numeric>${fmtInt(a.visual.tris || 0)}</td>
              <td class="cs-table-cell" data-align="end"><button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-open-id="${esc(a.id)}">Studio</button></td>
            </tr>`;
          }).join("")}</tbody>
        </table>
      </div>`;
  }
  return `${header}
    <div class="studio-browser-grid">
      ${showRows.map((a) => {
        const kitRec = kitAssets[a.visual.model] || {};
        const isPbr = !!kitRec.pbr;
        const tone = DOM_TONE[a.domain] || "blue";
        const sp = spriteOf(a);
        const refInfo = refSheetsStore.lookup(a.domain, [a.visual.model, a.id]);
        return `<article class="cs-card studio-entity-card" data-interactive="" data-open-id="${esc(a.id)}">
          <div class="studio-entity-card-thumb"><canvas width="128" height="128" data-card-sprite="${esc(sp || "")}"></canvas></div>
          <div class="cs-card-header">
            <h3 class="cs-card-title">${esc(a.name.vi)}</h3>
            <p class="cs-card-description studio-mono">${esc(a.id)}</p>
          </div>
          <div class="studio-inline-row">
            ${singleDomain ? "" : badge(DOM_VI[a.domain] || a.domain, { tone })}
            ${tierBadgeHtml(kitRec.tier)}
            ${isPbr ? badge("PBR", { tone: "success", icon: ICONS.check }) : badge("Chưa PBR", { tone: "warning", icon: ICONS.warn })}
            ${refInfo.hasAny ? badge("6V", { tone: "info" }) : ""}
            ${badge(`${fmtInt(a.visual.tris || 0)} tris`, { tone: "primary" })}
          </div>
        </article>`;
      }).join("")}
    </div>`;
}

export function infoTableHtml(a) {
  const v = a.visual;
  const p = a.provenance || {};
  const row = (k, val) => `<tr class="cs-table-row"><th class="cs-table-head">${esc(k)}</th><td class="cs-table-cell">${val}</td></tr>`;
  const J = (val) => `<code class="studio-code-inline">${esc(JSON.stringify(val))}</code>`;
  const swatches = (ps) => (ps || []).map((pair) => [pair].flat().map((c) => `<span class="studio-swatch" title="${esc(c)}" style="background:${esc(c)}"></span>`).join(" ")).join(" &nbsp; ");
  return `<div class="cs-table-scroll"><table class="cs-table"><tbody class="cs-table-body">
    ${row("ID danh mục", `<code class="studio-code-inline">${esc(a.id)}</code>`)}
    ${row("Tên (VI / EN)", `${esc(a.name.vi)} / ${esc(a.name.en)}`)}
    ${row("Phân loại", `${esc(DOM_VI[a.domain] || a.domain)} › ${esc(a.class)} › ${esc(a.kind)}`)}
    ${row("Kích thước thật (m)", `${J(v.scale?.true_m)} <span class="cs-caption">rộng × cao × dài · đơn vị 2D: ${esc(v.scale?.unit || "-")}</span>`)}
    ${row("Màu sơn", swatches(v.paints) || "-")}
    ${row("Phần nhuộm (tint)", J(v.tint))}
    ${row("Tam giác (LOD0)", `<span class="studio-mono">${fmtInt(v.tris || 0)}</span>`)}
    ${row("Mẫu 3D", `${J(v.model)} · gói ${J(v.pack)} · LOD ${J(v.lods)}`)}
    ${row("Nhân vật (chars)", `${J(v.chars)} · xa ${J(v.lod_far)}`)}
    ${row("Sprite 2D", `${J(v.sprite)} · sticker ${J(v.stickers)}`)}
    ${row("Di chuyển", J(a.motion))}
    ${row("Nơi sống", J(a.habitat))}
    ${row("Thời gian", J(a.time))}
    ${row("Nhóm & tỉ lệ", `${J(a.group)} · ${J(a.share)}`)}
    ${row("Nguồn gốc", `<b>${esc(p.nature)}</b> ${esc(p.note)}<br>${(p.sources || []).map((s) => (s.url ? `<a class="cs-link" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title))).join("<br>")}`)}
  </tbody></table></div>`;
}

export function formHtml({ kind, rec, hairs, props, pair }) {
  const life = { ...(rec.life || {}) };
  delete life.paints;
  const regions = new Set(life.regions || []);
  const wheres = new Set(life.where || []);
  const grp = Array.isArray(life.group) ? life.group : [1, 1];
  const lifeHelper = kind === "kit" || kind === "char" ? `
    <div class="studio-life-helpers">
      <div class="cs-field">
        <span class="cs-field-label cs-caption">Vùng miền (trống = toàn quốc)</span>
        <div class="studio-chip-grid">${REGION_LABELS.map(([id, lb]) => `<button type="button" class="studio-chip-toggle" data-life-region="${esc(id)}" aria-pressed="${regions.has(id) ? "true" : "false"}">${esc(lb)}</button>`).join("")}</div>
      </div>
      <div class="cs-field">
        <span class="cs-field-label cs-caption">Nơi xuất hiện</span>
        <div class="studio-chip-grid">${WHERE_LABELS.map(([id, lb]) => `<button type="button" class="studio-chip-toggle" data-life-where="${esc(id)}" aria-pressed="${wheres.has(id) ? "true" : "false"}">${esc(lb)}</button>`).join("")}</div>
      </div>
      <div class="studio-filter-row">
        <div class="cs-field"><label class="cs-field-label cs-caption" for="e-grp-min">Nhóm tối thiểu</label><input id="e-grp-min" class="cs-input" data-size="sm" type="number" min="1" max="500" value="${esc(grp[0] ?? 1)}"></div>
        <div class="cs-field"><label class="cs-field-label cs-caption" for="e-grp-max">Nhóm tối đa</label><input id="e-grp-max" class="cs-input" data-size="sm" type="number" min="1" max="500" value="${esc(grp[1] ?? 1)}"></div>
      </div>
    </div>
  ` : "";

  if (kind === "char") {
    return `<div class="studio-form-stack">
      <div class="cs-field">
        <label class="cs-field-label" for="e-note">Ghi chú (tên tiếng Việt đứng trước dấu “:”)</label>
        <input type="text" class="cs-input" data-size="sm" id="e-note" value="${esc(rec.note)}">
      </div>
      <div class="studio-paint-row">
        <label class="cs-caption">Màu A <input type="color" id="e-pa" value="${esc(rec.paints[0])}"></label>
        <label class="cs-caption">Màu B <input type="color" id="e-pb" value="${esc(rec.paints[1])}"></label>
        <label class="cs-caption">Da <input type="color" id="e-skin" value="${esc(rec.skin)}"></label>
      </div>
      <div class="studio-filter-row">
        <div class="cs-field">
          <label class="cs-field-label" for="e-hair">Tóc</label>
          <select id="e-hair" class="cs-input studio-select" data-size="sm">${[rec.hair, ...hairs].filter((x, i, l) => l.indexOf(x) === i).map((h) => `<option ${h === rec.hair ? "selected" : ""}>${esc(h)}</option>`).join("")}</select>
        </div>
        <div class="cs-field">
          <label class="cs-field-label" for="e-hat">Mũ</label>
          <select id="e-hat" class="cs-input studio-select" data-size="sm"><option value="">(không)</option>${props.filter((p) => p.startsWith("hat_")).map((h) => `<option ${h === rec.hat ? "selected" : ""}>${esc(h)}</option>`).join("")}</select>
        </div>
      </div>
      <div class="cs-field">
        <label class="cs-field-label" for="e-scale">Tỉ lệ cơ thể (cao ≈ 1,66 m × tỉ lệ; 0,5–1,5)</label>
        <div class="studio-inline-row">
          <input type="range" id="e-scale-range" min="0.5" max="1.5" step="0.01" value="${esc(rec.scale)}">
          <input type="text" class="cs-input studio-mono" data-size="sm" id="e-scale" value="${esc(rec.scale)}" style="width:96px">
        </div>
      </div>
      ${lifeHelper}
      <div class="cs-field">
        <label class="cs-field-label" for="e-life">Tham số “life” (JSON)</label>
        <textarea class="cs-input cs-textarea studio-mono" id="e-life" rows="6">${esc(JSON.stringify(life, null, 1))}</textarea>
      </div>
    </div>`;
  }

  const ps = rec.life?.paints || [];
  return `<div class="studio-form-stack">
    <div class="cs-field">
      <label class="cs-field-label" for="e-note">Ghi chú (tên tiếng Việt đứng trước dấu “:”)</label>
      <input type="text" class="cs-input" data-size="sm" id="e-note" value="${esc(rec.note)}">
    </div>
    <div class="cs-field">
      <span class="cs-field-label">Màu sơn (cặp A, B cho phần nhuộm; ◉ = xem trước)</span>
      <div id="e-paints" class="studio-paint-list">${ps.map((p, i) => `
        <div class="studio-paint-row">
          <label class="cs-caption"><input type="radio" name="pp" value="${i}" ${i === pair ? "checked" : ""} aria-label="Xem trước cặp màu ${i + 1}"> #${i + 1}</label>
          <input type="color" value="${esc(p[0])}" aria-label="Màu A cặp ${i + 1}">
          <input type="color" value="${esc(p[1] || "#5b3a24")}" aria-label="Màu B cặp ${i + 1}">
          <button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-del="${i}">Xóa</button>
        </div>`).join("")}
      </div>
      <div class="studio-inline-row">
        <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="e-addp">+ Thêm cặp màu</button>
        ${rec.tint?.length ? "" : '<span class="cs-caption">(mẫu này chưa đánh dấu phần nhuộm)</span>'}
      </div>
    </div>
    <div class="cs-field">
      <label class="cs-field-label" for="e-size-ro">Kích thước thật (m) — đo từ GLB</label>
      <input type="text" id="e-size-ro" class="cs-input studio-mono" data-size="sm" value="${esc(JSON.stringify(rec.size))}" disabled>
    </div>
    ${lifeHelper}
    <div class="cs-field">
      <label class="cs-field-label" for="e-life">Tham số “life” (JSON)</label>
      <textarea class="cs-input cs-textarea studio-mono" id="e-life" rows="6">${esc(JSON.stringify(life, null, 1))}</textarea>
    </div>
  </div>`;
}

export function evaluatePreflight({ oldRec, staged, previewStats }) {
  if (!staged) return { hasErrors: false, checks: [] };
  const oldSize = oldRec?.size || [0, 0, 0];
  const newSize = previewStats?.size || (staged.rawSize || [0, 0, 0]).map((x) => Number(x.toFixed(2)));
  const newMin = previewStats?.min || (staged.rawMin || [0, 0, 0]).map((x) => Number(x.toFixed(3)));
  const checks = [];

  checks.push({ id: "gltf", level: "ok", label: "Định dạng glTF 2.0", detail: "Không dùng Draco/Meshopt" });

  const badVerts = Number(staged.nonFiniteVerts || 0);
  checks.push(badVerts > 0
    ? { id: "finite", level: "error", label: "Đỉnh hữu hạn", detail: `${badVerts} đỉnh NaN/Infinity — không thể ghép` }
    : { id: "finite", level: "ok", label: "Đỉnh hữu hạn", detail: `${fmtInt(staged.verts)} đỉnh hợp lệ` });

  const fBytes = Number(staged.fileBytes ?? staged.file?.size ?? 0);
  checks.push(fBytes > 25 * 1024 * 1024
    ? { id: "cap", level: "error", label: "Giới hạn Cloudflare 25 MiB", detail: `${fmtBytes(fBytes)} vượt 25 MB` }
    : { id: "cap", level: "ok", label: "Giới hạn Cloudflare 25 MiB", detail: fmtBytes(fBytes) });

  if (staged.missingNormals || staged.missingUvsWithTex) {
    const miss = [staged.missingNormals ? "thiếu NORMAL" : "", staged.missingUvsWithTex ? "có texture nhưng thiếu UV" : ""].filter(Boolean).join("; ");
    checks.push({ id: "attrs", level: "warn", label: "Thuộc tính NORMAL & UV", detail: miss });
  } else {
    checks.push({ id: "attrs", level: "ok", label: "Thuộc tính NORMAL & UV", detail: "Đầy đủ" });
  }

  const maxTex = Number(staged.maxTexDim || 0);
  checks.push(maxTex > 2048
    ? { id: "tex", level: "warn", label: "Texture (<= 2048 px)", detail: `${maxTex} px vượt 2048 px` }
    : { id: "tex", level: "ok", label: "Texture (<= 2048 px)", detail: maxTex ? `${maxTex} px` : "Không dùng texture" });

  const minR = staged.minRoughness;
  checks.push(minR !== null && minR !== undefined && minR < 0.14
    ? { id: "rough", level: "warn", label: "Sàn roughness (>= 0.14)", detail: `${minR} quá bóng, dễ loé bloom` }
    : { id: "rough", level: "ok", label: "Sàn roughness (>= 0.14)", detail: minR != null ? `min ${minR}` : "Mặc định PBR" });

  checks.push(Math.abs(newMin[1]) > 0.03
    ? { id: "ground", level: "warn", label: "Đáy sát mặt đất (minY ≈ 0)", detail: `minY = ${newMin[1]} m (nên bật Đặt đáy sát mặt đất)` }
    : { id: "ground", level: "ok", label: "Đáy sát mặt đất (minY ≈ 0)", detail: `minY = ${newMin[1]} m` });

  if ((oldSize[1] || 0) > 0) {
    const ratio = newSize[1] / oldSize[1];
    checks.push(ratio < 0.25 || ratio > 4.0
      ? { id: "scale", level: "warn", label: "Tỉ lệ chiều cao", detail: `${newSize[1]} m / ${oldSize[1]} m (${ratio.toFixed(2)}x)` }
      : { id: "scale", level: "ok", label: "Tỉ lệ chiều cao", detail: `${newSize[1]} m (${ratio.toFixed(2)}x gốc)` });
  }

  const oldTris = Number(oldRec?.tris || 0);
  const heavy = staged.tris > 25000 || (oldTris > 0 && staged.tris > oldTris * 5 && staged.tris > 4000);
  checks.push(heavy
    ? { id: "tris", level: "warn", label: "Ngân sách tam giác", detail: `${fmtInt(staged.tris)} tris (gốc ${fmtInt(oldTris)})` }
    : { id: "tris", level: "ok", label: "Ngân sách tam giác", detail: `${fmtInt(staged.tris)} tris` });

  return { hasErrors: checks.some((c) => c.level === "error"), checks };
}

export function preflightDiffHtml({ oldRec, staged, previewStats }) {
  if (!staged) return "";
  const oldSize = oldRec?.size || [0, 0, 0];
  const newSize = previewStats?.size || staged.rawSize.map((x) => Number(x.toFixed(2)));
  const newMin = previewStats?.min || staged.rawMin.map((x) => Number(x.toFixed(3)));
  const { hasErrors, checks } = evaluatePreflight({ oldRec, staged, previewStats });
  const iconOf = (lv) => (lv === "error" ? ICONS.err : lv === "warn" ? ICONS.warn : ICONS.check);
  return `
    <div class="cs-table-scroll">
      <table class="cs-table">
        <thead class="cs-table-header"><tr class="cs-table-row">
          <th class="cs-table-head">Chỉ số</th><th class="cs-table-head">Bản hiện tại</th><th class="cs-table-head">Bản mới (sau chỉnh)</th>
        </tr></thead>
        <tbody class="cs-table-body">
          <tr class="cs-table-row"><td class="cs-table-cell">Kích thước (m)</td><td class="cs-table-cell studio-mono">${esc(oldSize.join(" × "))}</td><td class="cs-table-cell studio-mono"><b>${esc(newSize.join(" × "))}</b></td></tr>
          <tr class="cs-table-row"><td class="cs-table-cell">Đáy min Y (m)</td><td class="cs-table-cell studio-mono">${esc((oldRec?.min || [0, 0, 0])[1])}</td><td class="cs-table-cell studio-mono">${esc(newMin[1])}</td></tr>
          <tr class="cs-table-row"><td class="cs-table-cell">Đỉnh / Tam giác</td><td class="cs-table-cell studio-mono">${fmtInt(oldRec?.verts || 0)} / ${fmtInt(oldRec?.tris || 0)}</td><td class="cs-table-cell studio-mono"><b>${fmtInt(staged.verts)} / ${fmtInt(staged.tris)}</b></td></tr>
          <tr class="cs-table-row"><td class="cs-table-cell">Vật liệu / Texture</td><td class="cs-table-cell">${oldRec?.pbr ? "PBR" : "Vertex color"}</td><td class="cs-table-cell">${staged.materials} mat · ${staged.textures} tex</td></tr>
        </tbody>
      </table>
    </div>
    <ul class="studio-check-list" aria-label="Kiểm định trước khi thay thế">
      ${checks.map((c) => `
        <li class="studio-check-item" data-level="${esc(c.level)}">
          <span class="studio-check-icon" aria-hidden="true">${iconOf(c.level)}</span>
          <span class="studio-check-label">${esc(c.label)}</span>
          <span class="studio-check-detail">${esc(c.detail)}</span>
        </li>`).join("")}
    </ul>
    ${hasErrors ? `<div class="cs-alert" data-tone="danger"><span class="cs-alert-icon" aria-hidden="true">${ICONS.err}</span><div class="cs-alert-content"><span class="cs-alert-title">Không thể ghép mô hình</span><p class="cs-alert-description">Hãy xử lý các mục báo lỗi màu đỏ trước khi áp dụng.</p></div></div>` : ""}
  `;
}

export function renderDetailHtml({
  a,
  kind,
  name,
  spriteName,
  rec,
  hairs,
  props,
  clips,
  files,
  lods,
  activeLod,
  viewerState,
  staged,
  compareMode,
  transformOpts,
  previewStats,
  overviewTools,
  sandbox,
  pair,
  refViewMode = "3d",
  refSource = "auto",
  refInfo = null,
}) {
  const tone = DOM_TONE[a.domain] || "blue";
  const isPbr = kind === "kit" && !!rec?.pbr;
  const sbQ = sandbox ? "&sandbox=1" : "";
  const exportUrl = kind ? `/dev-api/export-model?kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(name)}${sbQ}` : "";
  const activeTris = lods.find((l) => l.level === activeLod)?.tris ?? a.visual.tris ?? 0;
  const grp = groupForDomain(a.domain);
  const backLabel = grp ? grp.label : (a.domain === "person" ? "Con người" : a.domain === "vehicle" ? "Phương tiện" : "Danh mục thực thể");
  const resolvedRef = refInfo || refSheetsStore.lookup(a.domain, [a.visual?.model, a.id]);

  const legacyNotice = a.domain === "person"
    ? `<div class="cs-alert studio-legacy-banner" data-tone="info">
        <span class="cs-alert-icon" aria-hidden="true">${ICONS.person}</span>
        <div class="cs-alert-content">
          <span class="cs-alert-title">Đang xem bản ghi danh mục nhân vật (${esc(a.id)})</span>
          <p class="cs-alert-description">64 nhân vật NPC &amp; bộ điều khiển 41 xương đầy đủ được quản lý chính tại mục <b>Con người</b>.</p>
        </div>
        <button type="button" class="cs-button" data-variant="primary" data-size="sm" data-open-char="${esc(a.visual.chars || "man")}">Mở trong Con người →</button>
      </div>`
    : a.domain === "vehicle"
      ? `<div class="cs-alert studio-legacy-banner" data-tone="info">
          <span class="cs-alert-icon" aria-hidden="true">${ICONS.info}</span>
          <div class="cs-alert-content">
            <span class="cs-alert-title">Đang xem bản ghi danh mục phương tiện cũ (${esc(a.id)})</span>
            <p class="cs-alert-description">Phương tiện chuẩn Luật GT 2024 &amp; OEM PBR được quản lý chính tại mục <b>Phương tiện</b>.</p>
          </div>
          <button type="button" class="cs-button" data-variant="primary" data-size="sm" data-jump-view="vehicles">Mở mục Phương tiện →</button>
        </div>`
      : "";

  const lodButtons = [0, 1, 2, 3].map((lv) => {
    const entry = lods.find((l) => l.level === lv);
    const has = lv === 0 || !!entry;
    return `<button type="button" class="cs-segmented-control-item" data-lod="${lv}" ${activeLod === lv ? "data-pressed" : ""} ${has ? "" : "disabled"} title="${entry ? `${fmtInt(entry.tris)} tam giác` : "Chưa có LOD này"}">
      <span class="cs-segmented-control-label">LOD${lv}${entry ? ` · ${fmtInt(entry.tris)}` : ""}</span>
    </button>`;
  }).join("");

  const upgradeSection = kind === "kit" ? `
    <div class="cs-card">
      <div class="cs-card-header">
        <h3 class="cs-card-title">Nâng cấp / Thay thế mô hình 3D (${esc(name)})</h3>
        <p class="cs-card-description">Thay riêng thực thể này bên trong gói <code class="studio-code-inline">${esc(a.visual.pack)}.glb.gz</code> mà không ảnh hưởng các thực thể khác. Tự tạo sao lưu cục bộ trước khi ghi.</p>
      </div>
      <div class="cs-file-upload">
        <button type="button" class="cs-file-upload-zone" id="upgrade-dropzone">
          <span class="cs-file-upload-icon" aria-hidden="true">${ICONS.upload}</span>
          <span>${staged ? `Đã nạp: ${esc(staged.file.name)} (${fmtBytes(staged.file.size)})` : "Kéo thả tệp .glb hoặc .glb.gz vào đây, hoặc nhấn để chọn"}</span>
          <span class="cs-file-upload-hint">Hỗ trợ GLB xuất từ Blender, Meshy, Tripo (tắt nén Draco/Meshopt)</span>
        </button>
        <input id="upgrade-glb" type="file" accept=".glb,.gz" hidden>
      </div>
      ${staged ? `
        <div id="preflight-diff">${preflightDiffHtml({ oldRec: rec, staged, previewStats })}</div>
        <div class="studio-form-stack">
          <div class="cs-field">
            <span class="cs-field-label cs-caption">Xoay quanh trục đứng (Y)</span>
            <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Xoay trục Y">
              ${[0, 90, 180, 270].map((deg) => `<button type="button" class="cs-segmented-control-item" data-rot="${deg}" ${Number(transformOpts.rotate_y) === deg ? "data-pressed" : ""}><span class="cs-segmented-control-label">${deg}°</span></button>`).join("")}
            </div>
          </div>
          <div class="studio-transform-grid">
            <div class="cs-field">
              <label class="cs-field-label cs-caption" for="opt-target-h">Chiều cao mục tiêu (m, 0 = theo tỉ lệ)</label>
              <div class="studio-inline-row">
                <input id="opt-target-h" class="cs-input studio-mono" data-size="sm" type="number" step="0.05" min="0" value="${esc(transformOpts.target_height)}" style="flex:1">
                <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="btn-match-h">Khớp gốc (${esc(rec?.size?.[1] ?? 1)} m)</button>
              </div>
            </div>
            <div class="cs-field">
              <label class="cs-field-label cs-caption" for="opt-scale">Hệ số tỉ lệ (scale)</label>
              <input id="opt-scale" class="cs-input studio-mono" data-size="sm" type="number" step="0.05" min="0.01" max="100" value="${esc(transformOpts.scale)}" ${Number(transformOpts.target_height) > 0 ? "disabled" : ""}>
            </div>
          </div>
          <div class="studio-switch-list">
            <label class="cs-choice-label">
              <button type="button" role="switch" aria-checked="${transformOpts.snap_ground ? "true" : "false"}" class="cs-switch" id="sw-snap" ${transformOpts.snap_ground ? "data-checked" : ""}><span class="cs-switch-thumb" ${transformOpts.snap_ground ? "data-checked" : ""}></span></button>
              <span class="cs-choice-text">Đặt đáy mô hình sát mặt đất (y = 0)</span>
            </label>
            <label class="cs-choice-label">
              <button type="button" role="switch" aria-checked="${transformOpts.center_xz ? "true" : "false"}" class="cs-switch" id="sw-center" ${transformOpts.center_xz ? "data-checked" : ""}><span class="cs-switch-thumb" ${transformOpts.center_xz ? "data-checked" : ""}></span></button>
              <span class="cs-choice-text">Căn giữa tâm theo trục X / Z</span>
            </label>
          </div>
          <div class="studio-inline-row">
            <button type="button" class="cs-button" data-variant="accent" id="btn-apply-upgrade">${ICONS.spark}<span>Áp dụng nâng cấp 3D vào gói</span></button>
            <button type="button" class="cs-button" data-variant="ghost" id="btn-clear-staged">Hủy bản xem trước</button>
          </div>
        </div>
      ` : ""}
      <div class="studio-inline-row">
        <button type="button" class="cs-button" data-variant="primary" data-size="sm" data-rebake-asset="${esc(name)}" data-rebake-pack="${esc(a.visual.pack || "")}" ${spriteName ? "" : "disabled"}>Tạo lại LOD + Sprite 2D (1-click)</button>
        ${spriteName ? `<button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-bake-one="${esc(spriteName)}">Nướng Sprite riêng</button>` : ""}
        <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-run-lod="${esc(a.visual.pack || "")}" ${overviewTools?.blender ? "" : "disabled title='Cần Blender trên máy để tạo LOD'"}>Tạo lại LOD cả gói ${esc(a.visual.pack || "")}</button>
        <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-run-job="bake2d">Nướng toàn bộ Sprite 2D</button>
      </div>
    </div>
  ` : kind === "char" ? `
    <div class="cs-card">
      <div class="cs-card-header">
        <h3 class="cs-card-title">Sprite 2D cho nhân vật (${esc(name)})</h3>
        <p class="cs-card-description">Nướng lại nhanh khung hình sprite 2D của nhân vật này mà không chạy lại toàn bộ các mẫu khác.</p>
      </div>
      <div class="studio-inline-row">
        <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-bake-one="char_${esc(name)}">Nướng lại Sprite 2D (char_${esc(name)})</button>
      </div>
    </div>
  ` : "";

  return `
    <div class="studio-detail-stack">
      ${legacyNotice}
      <div class="studio-detail-header">
        <div class="studio-form-stack" style="gap:var(--space-2)">
          <nav class="cs-breadcrumbs" aria-label="Vị trí">
            <ol class="cs-breadcrumbs-list">
              <li class="cs-breadcrumbs-item"><button type="button" class="cs-button" data-variant="link" data-size="sm" id="btn-back-grid">${esc(backLabel)}</button></li>
              ${backLabel !== (DOM_VI[a.domain] || a.domain) ? `<li class="cs-breadcrumbs-separator" aria-hidden="true">/</li><li class="cs-breadcrumbs-item"><span class="cs-caption">${esc(DOM_VI[a.domain] || a.domain)}</span></li>` : ""}
              <li class="cs-breadcrumbs-separator" aria-hidden="true">/</li>
              <li class="cs-breadcrumbs-item"><span class="cs-caption studio-mono">${esc(a.id)}</span></li>
            </ol>
          </nav>
          <div class="studio-inline-row">
            <h2 class="cs-h2">${esc(a.name.vi)}</h2>
            <span class="cs-caption">${esc(a.name.en)}</span>
          </div>
          <div class="studio-inline-row">
            ${badge(DOM_VI[a.domain] || a.domain, { tone })}
            ${kind === "char" ? badge("Nhân vật Rigged", { tone: "info", icon: ICONS.person }) : tierBadgeHtml(rec?.tier)}
            ${kind === "kit" ? (isPbr ? badge("PBR", { tone: "success", icon: ICONS.check }) : badge("Vertex Color", { tone: "warning", icon: ICONS.warn })) : ""}
            ${resolvedRef.hasAny ? badge(resolvedRef.hasStudio ? "6 góc Studio" : "Có ảnh 6 góc", { tone: "info" }) : ""}
            ${badge(`${fmtInt(activeTris)} tris · LOD${activeLod}`, { tone: "primary" })}
            ${a.visual.pack ? badge(`Gói: ${a.visual.pack}`, { tone: "primary" }) : ""}
          </div>
        </div>
        <div class="studio-inline-row">
          ${exportUrl ? `<a class="cs-button" data-variant="secondary" data-size="sm" href="${esc(exportUrl)}" download>${ICONS.download}<span>Tải GLB hiện tại</span></a>` : ""}
          <div class="cs-button-group">
            <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="btn-prev-entity" title="Thực thể trước ([)">← Trước</button>
            <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="btn-next-entity" title="Thực thể kế tiếp (])">Sau →</button>
          </div>
        </div>
      </div>

      <div class="studio-stage-grid">
        <div class="cs-card studio-viewport-card">
          <div class="studio-viewport-toolbar">
            <div class="studio-inline-row">
              ${renderRefToggleHtml(refViewMode)}
              ${kind === "kit" ? `<div class="cs-segmented-control" data-size="sm" role="group" aria-label="Mức LOD">${lodButtons}</div>` : `<span class="cs-caption">Xem trước nhân vật 3D thời gian thực</span>`}
            </div>
            <div class="studio-inline-row">
              <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Ánh sáng">
                ${[["studio", "Studio"], ["day", "Ngày"], ["sunset", "Hoàng hôn"], ["night", "Đêm"]].map(([k, lb]) => `<button type="button" class="cs-segmented-control-item" data-light="${k}" ${viewerState.light === k ? "data-pressed" : ""}><span class="cs-segmented-control-label">${lb}</span></button>`).join("")}
              </div>
              <button type="button" class="cs-button" data-variant="${viewerState.wireframe ? "primary" : "quiet"}" data-size="sm" data-vopt="wireframe">Khung dây</button>
              <button type="button" class="cs-button" data-variant="${viewerState.showGrid ? "primary" : "quiet"}" data-size="sm" data-vopt="showGrid">Lưới 1m</button>
              <button type="button" class="cs-button" data-variant="${viewerState.showRuler ? "primary" : "quiet"}" data-size="sm" data-vopt="showRuler">Thước đo (m)</button>
              <button type="button" class="cs-button" data-variant="${viewerState.agx ? "primary" : "quiet"}" data-size="sm" data-vopt="agx">AgX</button>
              <button type="button" class="cs-button" data-variant="${viewerState.showBounds ? "primary" : "quiet"}" data-size="sm" data-vopt="showBounds">Khung bao</button>
              <button type="button" class="cs-button" data-variant="${viewerState.autoRotate ? "primary" : "quiet"}" data-size="sm" data-vopt="autoRotate">Tự xoay</button>
              <button type="button" class="cs-button" data-variant="ghost" data-size="sm" id="btn-reset-cam">Đặt lại góc nhìn</button>
            </div>
          </div>

          <div class="studio-compare-stage" data-compare-view="${esc(refViewMode)}">
            <div class="studio-compare-3d">
              <div class="studio-viewport-overlay">
                <span id="viewport-mode-badge" class="cs-badge" data-variant="soft" data-tone="${staged && compareMode !== "old" ? "accent" : "primary"}" data-size="sm">
                  <span class="cs-badge-label">${staged ? (compareMode === "ab" ? "So sánh A/B · AgX · Thước đo (m)" : compareMode === "new" ? "Đang xem: MÔ HÌNH MỚI (chưa lưu)" : "Đang xem: BẢN HIỆN TẠI") : "Kéo trái để xoay · Shift/Phải để dịch chuyển · Cuộn để phóng"}</span>
                </span>
                ${staged ? `
                  <div class="cs-segmented-control" data-size="sm" role="group" aria-label="So sánh cũ mới">
                    <button type="button" class="cs-segmented-control-item" data-compare="old" ${compareMode === "old" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Bản cũ</span></button>
                    <button type="button" class="cs-segmented-control-item" data-compare="new" ${compareMode === "new" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Bản mới</span></button>
                    <button type="button" class="cs-segmented-control-item" data-compare="ab" ${compareMode === "ab" ? "data-pressed" : ""}><span class="cs-segmented-control-label">Song song A/B</span></button>
                  </div>
                ` : ""}
              </div>
              <div id="studio-ab-hud" class="studio-ab-hud" ${staged && compareMode === "ab" ? "" : "hidden"}>
                <div class="studio-ab-divider" aria-hidden="true"></div>
                <span class="studio-ab-label-left">A · Bản hiện tại</span>
                <span class="studio-ab-label-right">B · Bản mới</span>
              </div>
              <div id="v3-host"></div>
            </div>
            <div id="entity-ref-host" class="studio-compare-ref-host" ${refViewMode === "3d" ? "hidden" : ""}>${renderRefComparePaneHtml({
              viewMode: refViewMode,
              sourceMode: refSource,
              refInfo: resolvedRef,
              title: `6 góc · ${a.name.vi}`,
              subtitle: name || a.id,
            })}</div>
          </div>

          ${kind === "char" ? `
            <div class="studio-anim-bar">
              <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="btn-anim-toggle">${viewerState.animPaused ? "▶ Tiếp tục" : "⏸ Tạm dừng"}</button>
              <label class="cs-caption" for="anim-clip">Động tác</label>
              <select id="anim-clip" class="cs-input studio-select" data-size="sm" style="width:180px">
                ${clips.map((c) => `<option value="${esc(c)}" ${viewerState.activeClip === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
              </select>
              <label class="cs-caption" for="anim-speed">Tốc độ (<span id="anim-speed-val">${viewerState.animSpeed}</span>x)</label>
              <input type="range" id="anim-speed" min="0.25" max="2" step="0.25" value="${esc(viewerState.animSpeed)}">
            </div>
          ` : ""}
        </div>

        <div class="studio-2d-col">
          <div class="cs-card studio-2d-card" id="ent-review"></div>
          ${kind ? '<div class="cs-card studio-2d-card" id="kit-edit"></div>' : ""}
          <div class="cs-card studio-2d-card">
            <div class="cs-card-header"><h3 class="cs-card-title">2D: Sprite bản đồ vẽ</h3></div>
            <canvas id="sprite" class="studio-checker-canvas" width="400" height="400"></canvas>
            <p class="cs-caption" id="sp-note"></p>
          </div>
          <div class="cs-card studio-2d-card">
            <div class="cs-card-header"><h3 class="cs-card-title">2D: Chiếu xiên trực tiếp</h3></div>
            <div id="flat-host" class="studio-checker-canvas"></div>
            <p class="cs-caption">Cập nhật ngay khi đổi màu, động tác hoặc mô hình mới.</p>
          </div>
        </div>
      </div>

      <div class="studio-two-col">
        <div class="studio-form-stack">
          ${upgradeSection}
          <div class="cs-card">
            <div class="cs-card-header">
              <h3 class="cs-card-title">Tệp nguồn trên đĩa (thay trực tiếp cùng đường dẫn)</h3>
              <p class="cs-card-description">Thay toàn bộ tệp gói GLB, tệp LOD hoặc ảnh sprite 2D tương ứng.</p>
            </div>
            <ul class="studio-files-list" id="files">
              ${files.map(([p, what, bytes, cdnSt], i) => `
                <li class="studio-file-item">
                  <div class="studio-section-head">
                    <code class="studio-code-inline">${esc(p)}</code>
                    <div class="studio-inline-row">${cdnBadge(cdnSt)}<span class="cs-caption studio-mono">${bytes ? fmtBytes(bytes) : "-"}</span></div>
                  </div>
                  <span class="cs-caption">${esc(what)}</span>
                  <div class="studio-inline-row">
                    <input type="file" id="f${i}" accept="${p.endsWith(".glb.gz") ? ".glb,.gz" : "." + p.split(".").pop()}" style="flex:1;min-width:0">
                    <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-path="${esc(p)}" data-i="${i}">Thay tệp</button>
                  </div>
                </li>`).join("")}
            </ul>
          </div>
        </div>

        <div class="studio-form-stack">
        <div class="cs-card">
          <div class="cs-card-header">
            <h3 class="cs-card-title">Màu, nơi gặp và đời sống: ${esc(name || a.id)}</h3>
            <p class="cs-card-description">${kind ? "Lưu vào tệp chỉnh tay, không đụng tới bản gốc; danh mục được dựng lại ngay." : "Chỉ đọc."}</p>
          </div>
          <div id="form">${kind ? formHtml({ kind, rec, hairs, props, pair }) : '<p class="cs-caption">Thực thể này chưa có nguồn kit hoặc chars chỉnh sửa được.</p>'}</div>
          ${kind ? `<div class="studio-save-row"><button type="button" class="cs-button" id="save">Lưu</button><span id="status" class="studio-status"></span></div>` : ""}
        </div>
        </div>
      </div>

      <div class="cs-card">
        <div class="cs-card-header"><h3 class="cs-card-title">Thông tin danh mục &amp; Nguồn gốc</h3></div>
        <div id="info">${infoTableHtml(a)}</div>
      </div>
    </div>
  `;
}

export function renderPacksHtml({ packs = [], filter = "all", query = "", tools = {} }) {
  const q = query.trim().toLowerCase();
  const rows = packs.filter((p) => {
    if (q && !p.id.toLowerCase().includes(q) && !p.file.toLowerCase().includes(q)) return false;
    if (filter === "core") return p.is_core;
    if (filter === "hcm") return p.scenes.includes("hcm");
    if (filter === "hn") return p.scenes.includes("hn");
    if (filter === "dn") return p.scenes.includes("dn");
    if (filter === "cdn") return p.cdn_status !== "local";
    return true;
  });
  return `
    <div class="studio-section-head">
      <div>
        <h2 class="cs-h2">Gói 3D &amp; Ngân sách (${rows.length} / ${packs.length})</h2>
        <p class="cs-caption">Quản lý dung lượng từng gói .glb.gz, tỉ lệ mô hình PBR, các mức LOD và thay thế hàng loạt.</p>
      </div>
      <div class="studio-inline-row">
        <input id="pack-q" class="cs-input" data-size="sm" type="search" placeholder="Tìm tên gói…" value="${esc(query)}" style="width:210px" aria-label="Tìm tên gói">
        <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Lọc gói">
          ${[["all", "Tất cả"], ["core", "Core"], ["hcm", "TP.HCM"], ["hn", "Hà Nội"], ["dn", "Đà Nẵng"], ["cdn", "Trên CDN"]].map(([k, lb]) => `<button type="button" class="cs-segmented-control-item" data-pack-filter="${k}" ${filter === k ? "data-pressed" : ""}><span class="cs-segmented-control-label">${lb}</span></button>`).join("")}
        </div>
      </div>
    </div>
    <div class="cs-card">
      <div class="cs-table-scroll">
        <table class="cs-table">
          <thead class="cs-table-header"><tr class="cs-table-row">
            <th class="cs-table-head">Gói</th><th class="cs-table-head" data-align="end" data-numeric>Mẫu</th>
            <th class="cs-table-head">Chuẩn PBR</th><th class="cs-table-head" data-align="end" data-numeric>Nén (.glb.gz)</th>
            <th class="cs-table-head" data-align="end" data-numeric>GLB gốc</th><th class="cs-table-head">LOD</th>
            <th class="cs-table-head">CDN</th><th class="cs-table-head" data-align="end">Thao tác</th>
          </tr></thead>
          <tbody class="cs-table-body">
            ${rows.map((p) => {
              const pct = Math.round((p.pbr_count / Math.max(1, p.asset_count)) * 100);
              return `<tr class="cs-table-row">
                <td class="cs-table-cell"><b class="studio-mono">${esc(p.id)}</b>${p.is_core ? ` ${badge("Core", { tone: "info" })}` : ""}${p.scenes.length ? ` <span class="cs-caption">${esc(p.scenes.join(", "))}</span>` : ""}</td>
                <td class="cs-table-cell" data-align="end" data-numeric>${p.asset_count}</td>
                <td class="cs-table-cell">${p.pbr_count}/${p.asset_count} (${pct}%)</td>
                <td class="cs-table-cell" data-align="end" data-numeric>${fmtBytes(p.bytes)}</td>
                <td class="cs-table-cell" data-align="end" data-numeric>${fmtBytes(p.glb_bytes)}</td>
                <td class="cs-table-cell studio-mono studio-nowrap">${esc(p.lod_levels.map((l) => `L${l}`).join(" "))}</td>
                <td class="cs-table-cell studio-nowrap">${cdnBadge(p.cdn_status)}</td>
                <td class="cs-table-cell" data-align="end">
                  <div class="studio-inline-row" style="justify-content:flex-end">
                    <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-jump-pack="${esc(p.id)}">Xem mẫu</button>
                    <button type="button" class="cs-button" data-variant="quiet" data-size="sm" data-swap-pack-file="${esc(p.file)}">Thay gói</button>
                    <button type="button" class="cs-button" data-variant="quiet" data-size="sm" data-run-lod="${esc(p.id)}" ${tools.blender ? "" : "disabled title='Cần Blender'"}>Tạo LOD</button>
                  </div>
                </td>
              </tr>`;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

export function renderTexturesHtml({ textures = [], group = "all", query = "", cacheBust = 0 }) {
  const q = query.trim().toLowerCase();
  const rows = textures.filter((t) => (group === "all" || t.group === group) && (!q || t.name.toLowerCase().includes(q) || t.path.toLowerCase().includes(q)));
  return `
    <div class="studio-section-head">
      <div>
        <h2 class="cs-h2">Textures &amp; Sprite 2D (${rows.length})</h2>
        <p class="cs-caption">Quản lý texture PBR, vật liệu nền, trang phục nhân vật và các tấm sprite 2D đã nướng.</p>
      </div>
      <div class="studio-inline-row">
        <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-run-job="bake2d">${ICONS.image}<span>Nướng lại toàn bộ Sprite 2D</span></button>
      </div>
    </div>
    <div class="studio-section-head">
      <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Nhóm texture">
        ${[["all", "Tất cả"], ["tex", "Vật liệu game"], ["ground", "Mặt đất"], ["chars", "Nhân vật"], ["twofive", "Sprite 2D"]].map(([k, lb]) => `<button type="button" class="cs-segmented-control-item" data-tex-group="${k}" ${group === k ? "data-pressed" : ""}><span class="cs-segmented-control-label">${lb}</span></button>`).join("")}
      </div>
      <input id="tex-q" class="cs-input" data-size="sm" type="search" placeholder="Tìm tệp texture…" value="${esc(query)}" style="width:230px" aria-label="Tìm texture">
    </div>
    <div class="cs-alert" data-tone="info">
      <span class="cs-alert-icon" aria-hidden="true">${ICONS.info}</span>
      <div class="cs-alert-content">
        <span class="cs-alert-title">Ghi chú về KTX2</span>
        <p class="cs-alert-description">Sau khi thay texture WebP gốc trong <code class="studio-code-inline">web/assets/game/tex/</code>, chạy <code class="studio-code-inline">uv run --with numpy --with pillow python tools/ktx2_twins.py --encoder &lt;dir&gt;</code> để tạo lại bản nén GPU KTX2 tương ứng.</p>
      </div>
    </div>
    <div class="studio-tex-grid">
      ${rows.map((t, i) => `
        <article class="cs-card studio-tex-card">
          <div class="studio-tex-preview">
            ${t.ext === "ktx2" ? `<span class="cs-icon-tile" data-tone="violet" data-size="lg">${ICONS.image}</span>` : `<img src="../${esc(t.path.replace(/^web\//, ""))}?v=${cacheBust}" alt="${esc(t.name)}" loading="lazy">`}
          </div>
          <div class="cs-card-header">
            <h3 class="cs-card-title studio-mono">${esc(t.name)}</h3>
            <p class="cs-card-description studio-mono">${esc(t.path)}</p>
          </div>
          <div class="studio-inline-row">
            ${badge(fmtBytes(t.bytes), { tone: "primary" })}
            ${t.has_ktx2 ? badge(`KTX2 · ${fmtBytes(t.ktx2_bytes)}`, { tone: "violet" }) : ""}
            ${cdnBadge(t.cdn_status)}
          </div>
          <div class="studio-inline-row">
            <input type="file" id="tex-up-${i}" accept=".webp,.png,.ktx2" style="flex:1;min-width:0">
            <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-tex-swap="${esc(t.path)}" data-idx="${i}">Thay ảnh</button>
          </div>
        </article>
      `).join("")}
    </div>
  `;
}

export function renderPipelineHtml({ ov, activeJob, jobs = [] }) {
  const dirty = ov?.cdn?.dirty || [];
  const backups = ov?.backups || [];
  const running = activeJob && (activeJob.status === "queued" || activeJob.status === "running");
  return `
    <div class="studio-section-head">
      <div>
        <h2 class="cs-h2">Pipeline cục bộ, Đồng bộ CDN &amp; Sao lưu</h2>
        <p class="cs-caption">Chạy các tác vụ build lại danh mục, quét CDN, nướng sprite 2D hoặc khôi phục lại phiên bản trước.</p>
      </div>
    </div>

    <div class="studio-two-col">
      <section class="cs-card">
        <div class="cs-card-header">
          <h3 class="cs-card-title">Tác vụ Pipeline cục bộ</h3>
          <p class="cs-card-description">Chỉ chạy 1 tác vụ tại một thời điểm trên máy cục bộ.</p>
        </div>
        <div class="studio-inline-row">
          <button type="button" class="cs-button" data-variant="primary" data-run-job="regen" ${running ? "disabled" : ""}>Chạy tools/regen.py</button>
          <button type="button" class="cs-button" data-variant="secondary" data-run-job="bake2d" ${running ? "disabled" : ""}>Nướng lại Sprite 2D</button>
          <button type="button" class="cs-button" data-variant="secondary" data-run-job="web-scan" ${running ? "disabled" : ""}>Quét CDN (web-scan)</button>
        </div>
        ${activeJob ? `
          <div class="cs-progress" data-tone="${activeJob.status === "error" ? "danger" : "primary"}">
            <span class="cs-progress-label">${esc(activeJob.action)}${activeJob.pack ? ` (${esc(activeJob.pack)})` : ""} — ${activeJob.status === "done" ? "Hoàn tất" : activeJob.status === "error" ? "Thất bại" : "Đang chạy…"}</span>
            <span class="cs-progress-value">${activeJob.exit_code ?? "…"}</span>
            <div class="cs-progress-track"><div class="cs-progress-indicator" ${running ? "data-indeterminate" : `style="width:${activeJob.status === "done" ? 100 : 100}%"`}></div></div>
          </div>
          <pre id="job-log" class="studio-log-box">${esc((activeJob.log || []).join("\n") || "Đang chờ log…")}</pre>
        ` : `<p class="cs-caption">Chưa có tác vụ nào chạy trong phiên này. Nhấn một nút phía trên để bắt đầu.</p>`}
        ${jobs.length ? `<div class="studio-inline-row"><span class="cs-caption">Lịch sử gần đây:</span>${jobs.slice(0, 5).map((j) => badge(`${j.action} (${j.status})`, { tone: j.status === "done" ? "success" : j.status === "error" ? "danger" : "info" })).join(" ")}</div>` : ""}
      </section>

      <section class="cs-card">
        <div class="cs-card-header">
          <h3 class="cs-card-title">Đồng bộ CDN (data/web-assets.json)</h3>
          <p class="cs-card-description">Tệp &ge; 200 KiB phải quét lại manifest và đẩy lên Cloudflare R2 (<code class="studio-code-inline">vnciv-tiles</code>) trước khi tạo PR.</p>
        </div>
        ${dirty.length ? `
          <div class="cs-table-scroll">
            <table class="cs-table">
              <thead class="cs-table-header"><tr class="cs-table-row"><th class="cs-table-head">Tệp</th><th class="cs-table-head" data-align="end" data-numeric>Kích thước</th><th class="cs-table-head">Trạng thái</th></tr></thead>
              <tbody class="cs-table-body">${dirty.map((d) => `<tr class="cs-table-row"><td class="cs-table-cell studio-mono">${esc(d.path)}</td><td class="cs-table-cell" data-align="end" data-numeric>${fmtBytes(d.bytes)}</td><td class="cs-table-cell">${cdnBadge(d.status)}</td></tr>`).join("")}</tbody>
            </table>
          </div>
        ` : `<div class="cs-alert" data-tone="success"><span class="cs-alert-icon" aria-hidden="true">${ICONS.check}</span><div class="cs-alert-content"><span class="cs-alert-title">Đồng bộ sạch</span><p class="cs-alert-description">Tất cả ${ov?.cdn?.counts?.total || 0} tệp CDN đều khớp mã băm SHA-256.</p></div></div>`}
        <div class="cs-code-block">
          <div class="cs-code-block-header"><span class="cs-code-block-title">Lệnh đẩy lên CDN khi hoàn tất chỉnh sửa</span><span class="cs-code-block-language">zsh</span></div>
          <pre class="cs-code-block-pre"><code>uv run python tools/store.py web-scan
uv run python tools/store.py web-push
uv run python tools/store.py web-verify</code></pre>
        </div>
      </section>
    </div>

    <section class="cs-card">
      <div class="cs-card-header">
        <h3 class="cs-card-title">Lịch sử sao lưu cục bộ (${backups.length})</h3>
        <p class="cs-card-description">Tự động lưu tối đa 40 bản trước mỗi lần thay mô hình hoặc thay tệp (nằm ngoài repo tại ~/.cache/vnciv-dev-backups).</p>
      </div>
      ${backups.length ? `
        <div class="cs-table-scroll">
          <table class="cs-table">
            <thead class="cs-table-header"><tr class="cs-table-row">
              <th class="cs-table-head">Thời gian</th><th class="cs-table-head">Thao tác</th>
              <th class="cs-table-head">Thực thể / Tệp</th><th class="cs-table-head">Tệp đã sao lưu</th>
              <th class="cs-table-head" data-align="end">Khôi phục</th>
            </tr></thead>
            <tbody class="cs-table-body">${backups.map((b) => `
              <tr class="cs-table-row">
                <td class="cs-table-cell studio-mono">${esc(fmtTime(b.ts))}</td>
                <td class="cs-table-cell">${badge(b.action || "save", { tone: "info" })}</td>
                <td class="cs-table-cell studio-mono"><b>${esc(b.asset || "-")}</b>${b.pack ? ` (${esc(b.pack)})` : ""}</td>
                <td class="cs-table-cell cs-caption">${esc((b.files || []).map((f) => `${f.rel} (${fmtBytes(f.bytes)})`).join(", "))}</td>
                <td class="cs-table-cell" data-align="end"><button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-restore-id="${esc(b.id)}">${ICONS.undo}<span>Khôi phục</span></button></td>
              </tr>`).join("")}
            </tbody>
          </table>
        </div>
      ` : `<p class="cs-caption">Chưa có bản sao lưu nào.</p>`}
    </section>
  `;
}
