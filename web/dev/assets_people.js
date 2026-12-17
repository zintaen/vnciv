// Dedicated "Con người & Nghề nghiệp" rigged character review studio module for web/dev/assets.html.
// Reads web/assets/game/chars/chars.json (64 characters sharing 1 unified 41-bone skeleton & 27 clips),
// groups by 7 Vietnamese social sectors, drives Three.js Inspector via chars.js (loadChars, loadChar, character,
// clipNames, setCharQuality, setHatVisible, setFace), and displays /dev-api/npc-ref reference sheets.
import * as THREE from "../js/vendor/three/three.module.js";
import * as C from "../js/ext/game/chars.js";
import {
  ICONS,
  badge,
  esc,
  fmtBytes,
  fmtInt,
  showToast,
  refSheetsStore,
  renderRefToggleHtml,
  renderRefComparePaneHtml,
  openRefZoomModal,
  wireRefCompareControls,
} from "./assets_ui.js";

const CHARS_URL = "../assets/game/chars/chars.json";
const REVIEW_STORAGE_KEY = "vnciv-people-review-v1";

export const SECTORS = [
  { key: "safety", label: "An ninh – Công vụ – Cứu hộ", tone: "blue" },
  { key: "health_edu", label: "Y tế – Giáo dục", tone: "teal" },
  { key: "office_tech", label: "Văn phòng – Kinh doanh – Công nghệ", tone: "info" },
  { key: "transport", label: "Giao thông – Vận tải – Giao hàng", tone: "amber" },
  { key: "food_service", label: "Ẩm thực – Dịch vụ – Du lịch", tone: "magenta" },
  { key: "trades_env", label: "Kỹ thuật – Lao động – Môi trường", tone: "violet" },
  { key: "agri_culture_life", label: "Nông lâm ngư – Văn hóa – Dân tộc & Đời sống", tone: "success" },
];

const SECTOR_META = Object.fromEntries(SECTORS.map((s) => [s.key, s]));

const FALLBACK_SECTOR = {
  // 1. safety
  police: "safety",
  csgt: "safety",
  firefighter: "safety",
  soldier: "safety",
  militia: "safety",
  guard: "safety",
  // 2. health_edu
  doctor: "health_edu",
  nurse: "health_edu",
  pharmacist: "health_edu",
  student_aodai: "health_edu",
  school_boy: "health_edu",
  child: "health_edu",
  univ_student: "health_edu",
  teacher_f: "health_edu",
  teacher_m: "health_edu",
  // 3. office_tech
  office: "office_tech",
  office_f: "office_tech",
  businessman: "office_tech",
  engineer: "office_tech",
  tech_dev: "office_tech",
  bank_staff: "office_tech",
  // 4. transport
  xeom_driver: "transport",
  shipper: "transport",
  taxi_driver: "transport",
  cyclo_driver: "transport",
  rider: "transport",
  sunjacket_f: "transport",
  // 5. food_service
  chef: "food_service",
  barista_waiter: "food_service",
  vendor: "food_service",
  vendor_ganh: "food_service",
  barber_salon: "food_service",
  tour_guide: "food_service",
  // 6. trades_env
  electrician: "trades_env",
  sanitation: "trades_env",
  worker: "trades_env",
  mechanic: "trades_env",
  factory_worker: "trades_env",
  porter: "trades_env",
  artisan: "trades_env",
  // 7. agri_culture_life
  farmer: "agri_culture_life",
  farmer_f: "agri_culture_life",
  fisherman: "agri_culture_life",
  artist_photographer: "agri_culture_life",
  athlete_jogger: "agri_culture_life",
  elder: "agri_culture_life",
  elder_f: "agri_culture_life",
  elder_m: "agri_culture_life",
  monk: "agri_culture_life",
  monk_khmer: "agri_culture_life",
  hmong_f: "agri_culture_life",
  hmong_m: "agri_culture_life",
  thai_f: "agri_culture_life",
  dao_f: "agri_culture_life",
  dao_m: "agri_culture_life",
  ede_f: "agri_culture_life",
  tay_f: "agri_culture_life",
  cham_f: "agri_culture_life",
  man: "agri_culture_life",
  woman: "agri_culture_life",
  aodai: "agri_culture_life",
  pyjama_f: "agri_culture_life",
  shorts_m: "agri_culture_life",
  winter_m: "agri_culture_life",
};

const FALLBACK_LABEL_VI = {
  man: "Nam giới thường nhật",
  woman: "Nữ giới thường nhật",
  aodai: "Phụ nữ mặc áo dài",
  farmer: "Nông dân nam",
  vendor: "Tiểu thương bán hàng",
  office: "Nhân viên văn phòng (nam)",
  worker: "Công nhân xây dựng",
  elder: "Người cao tuổi (chống gậy)",
  farmer_f: "Nông dân nữ",
  office_f: "Nhân viên văn phòng (nữ)",
  rider: "Người đi xe máy (áo mưa)",
  child: "Học sinh tiểu học",
  pyjama_f: "Phụ nữ mặc đồ bộ",
  sunjacket_f: "Phụ nữ mặc áo chống nắng",
  shorts_m: "Nam giới mặc đồ hè",
  elder_m: "Cụ ông",
  winter_m: "Nam giới mặc áo khoác đông",
  hmong_f: "Phụ nữ H'Mông Hoa",
  thai_f: "Phụ nữ dân tộc Thái",
  dao_f: "Phụ nữ dân tộc Dao Đỏ",
  ede_f: "Phụ nữ dân tộc Ê Đê",
  vendor_ganh: "Người bán hàng rong (đòn gánh)",
  artisan: "Nghệ nhân thủ công",
  monk: "Sư thầy Phật giáo",
  monk_khmer: "Sư Khmer Nam Bộ",
  tay_f: "Phụ nữ dân tộc Tày",
  cham_f: "Phụ nữ dân tộc Chăm",
  elder_f: "Cụ bà",
  student_aodai: "Nữ sinh áo dài trắng",
  school_boy: "Nam sinh khăn quàng đỏ",
  xeom_driver: "Tài xế xe ôm công nghệ",
  hmong_m: "Nam giới H'Mông Đen",
  dao_m: "Nam giới dân tộc Dao Đỏ",
  fisherman: "Ngư dân vùng biển",
  guard: "Nhân viên bảo vệ",
  porter: "Công nhân bốc xếp / Cảng",
  police: "Công an phường",
  doctor: "Bác sĩ 115",
  csgt: "Cảnh sát giao thông (CSGT)",
  firefighter: "Lính cứu hỏa PCCC",
  soldier: "Bộ đội",
  militia: "Dân quân tự vệ",
  nurse: "Y tá / Điều dưỡng",
  pharmacist: "Dược sĩ",
  teacher_f: "Cô giáo áo dài",
  teacher_m: "Thầy giáo",
  univ_student: "Sinh viên đại học",
  businessman: "Doanh nhân",
  engineer: "Kỹ sư công trường",
  tech_dev: "Lập trình viên / Công nghệ",
  bank_staff: "Nhân viên ngân hàng",
  shipper: "Shipper giao hàng",
  taxi_driver: "Tài xế taxi",
  cyclo_driver: "Bác xích lô",
  chef: "Đầu bếp",
  barista_waiter: "Nhân viên pha chế / Phục vụ",
  barber_salon: "Thợ cắt tóc",
  tour_guide: "Hướng dẫn viên du lịch",
  mechanic: "Thợ sửa xe / Cơ khí",
  electrician: "Thợ điện lực (EVN)",
  sanitation: "Công nhân vệ sinh môi trường",
  factory_worker: "Công nhân khu công nghiệp",
  artist_photographer: "Nhiếp ảnh gia",
  athlete_jogger: "Người chạy bộ / Thể thao",
};

const BODY_LABELS = {
  m1: "Nam trung bình (m1)",
  m2: "Nam đậm người (m2)",
  m_slim: "Nam mảnh (m_slim)",
  m_ath: "Nam thể thao (m_ath)",
  m_heavy: "Nam vạm vỡ (m_heavy)",
  f1: "Nữ trung bình (f1)",
  f2: "Nữ đằm thắm (f2)",
  f_slim: "Nữ thanh mảnh (f_slim)",
  f_tall: "Nữ dáng cao (f_tall)",
  el: "Cụ bà (el)",
  el_m: "Cụ ông (el_m)",
  ch: "Trẻ em (ch)",
};

const MALE_BODIES = new Set(["m1", "m2", "m_slim", "m_ath", "m_heavy", "el_m"]);
const FEMALE_BODIES = new Set(["f1", "f2", "f_slim", "f_tall", "el"]);

function faceCompatibleFor(faceId, body, charId) {
  if (!faceId) return false;
  if (faceId === "face_ch") return body === "ch" || charId === "school_boy" || charId === "child";
  if (body === "ch") return false;
  if (MALE_BODIES.has(body)) return /^face_(m(?:\d+|_.*)?|el_m(?:_.*)?)$/.test(faceId);
  if (FEMALE_BODIES.has(body)) return /^face_(f(?:\d+|_.*)?|el(?!_m)(?:_.*)?)$/.test(faceId);
  return true;
}

function loadReviews() {
  try {
    const raw = localStorage.getItem(REVIEW_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveReviews(map) {
  try {
    localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

function downloadText(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function extractLabelVi(id, spec) {
  if (spec?.label_vi) return spec.label_vi;
  if (FALLBACK_LABEL_VI[id]) return FALLBACK_LABEL_VI[id];
  const note = String(spec?.note || "");
  const head = note.split(":")[0]?.trim();
  if (head && /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(head)) {
    return head;
  }
  return id;
}

function resolveSector(id, spec) {
  if (spec?.sector && SECTOR_META[spec.sector]) return spec.sector;
  return FALLBACK_SECTOR[id] || "agri_culture_life";
}

function reviewBadgeHtml(status, compact = false) {
  if (status === "ok") {
    return compact
      ? '<span class="studio-row-pill" data-veh-status="ok">Đạt</span>'
      : badge("Đạt chuẩn", { tone: "success", icon: ICONS.check });
  }
  if (status === "fix") {
    return compact
      ? '<span class="studio-row-pill" data-veh-status="fix">Cần sửa</span>'
      : badge("Cần sửa", { tone: "danger", icon: ICONS.warn });
  }
  return compact
    ? '<span class="studio-row-pill" data-veh-status="pending">Chưa duyệt</span>'
    : badge("Chưa duyệt", { tone: "primary" });
}

export function initPeopleStudio({ viewer, getChars, sandbox = false }) {
  const host = () => document.getElementById("view-people");
  const reviews = loadReviews();

  const S = {
    active: false,
    manifest: null,
    loadingManifest: false,
    manifestError: "",
    items: [],
    filtered: [],
    filters: { q: "", sector: "", body: "", review: "" },
    selectedId: null,
    loadingChar: false,
    charError: "",
    fig: null,
    stageGroup: null,
    camPreset: "full",
    activeClip: "idle",
    hatVisible: true,
    quality: "real",
    activeFace: "",
    activePaints: null,
    refViewMode: "3d",
    refSource: "auto",
    selectSeq: 0,
  };

  function updateBadge(total) {
    const el = document.getElementById("nav-people-count");
    if (!el) return;
    el.textContent = total > 0 ? String(total) : "-";
  }

  function setBadgeFromChars(charsDoc) {
    const src = charsDoc || S.manifest;
    const count = src?.characters ? Object.keys(src.characters).length : 0;
    updateBadge(count);
  }

  function buildItemList(man) {
    const orderMap = new Map(SECTORS.map((s, idx) => [s.key, idx]));
    const chars = man?.characters || {};
    const list = Object.entries(chars).map(([id, spec]) => {
      const sector = resolveSector(id, spec);
      const labelVi = extractLabelVi(id, spec);
      return {
        id,
        spec,
        sector,
        sectorLabel: SECTOR_META[sector]?.label || sector,
        sectorTone: SECTOR_META[sector]?.tone || "blue",
        labelVi,
        body: spec.body || "m1",
        face: spec.face || `face_${spec.body || "m1"}`,
        hat: spec.hat || null,
        tris: Number(spec.tris || 0),
        scale: Number(spec.scale || 1),
        paints: Array.isArray(spec.paints) ? spec.paints : ["#4a5568", "#1e293b"],
        skin: spec.skin || "#c89a74",
      };
    });
    list.sort((a, b) => {
      const sa = orderMap.get(a.sector) ?? 99;
      const sb = orderMap.get(b.sector) ?? 99;
      if (sa !== sb) return sa - sb;
      return a.labelVi.localeCompare(b.labelVi, "vi");
    });
    return list;
  }

  async function loadManifest(force = false) {
    S.loadingManifest = true;
    S.manifestError = "";
    try {
      let man = !force ? getChars?.() : null;
      if (!man) {
        const res = await fetch(CHARS_URL, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        man = await res.json();
      }
      S.manifest = man;
      S.items = buildItemList(man);
      updateBadge(S.items.length);
      return man;
    } catch (e) {
      S.manifest = null;
      S.items = [];
      S.filtered = [];
      S.manifestError = e.message || "Không đọc được chars.json";
      updateBadge(0);
      return null;
    } finally {
      S.loadingManifest = false;
    }
  }

  function disposeCurrentFig() {
    if (S.fig) {
      try { S.fig.dispose(); } catch {}
      S.fig = null;
    }
    S.stageGroup = null;
  }

  function currentItem() {
    return S.items.find((it) => it.id === S.selectedId) || null;
  }

  function applyFilters() {
    const q = S.filters.q.trim().toLowerCase();
    const sec = S.filters.sector;
    const body = S.filters.body;
    const rev = S.filters.review;

    S.filtered = S.items.filter((it) => {
      if (sec && it.sector !== sec) return false;
      if (body && it.body !== body) return false;
      if (rev) {
        const st = reviews[it.id]?.status || "pending";
        if (st !== rev) return false;
      }
      if (q) {
        const hay = `${it.id} ${it.labelVi} ${it.sectorLabel} ${it.body} ${it.face} ${it.hat || ""} ${it.spec?.note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return S.filtered;
  }

  function setCameraPreset(preset) {
    S.camPreset = preset;
    if (!S.fig?.object) return;
    S.fig.object.updateMatrixWorld(true);
    const it = currentItem();
    const sc = it?.scale || 1;
    const b = new THREE.Box3().setFromObject(S.fig.object);
    const center = b.isEmpty() ? new THREE.Vector3(0, 0.85 * sc, 0) : b.getCenter(new THREE.Vector3());
    const size = b.isEmpty() ? new THREE.Vector3(0.5, 1.66 * sc, 0.3) : b.getSize(new THREE.Vector3());
    const span = Math.max(size.x, size.y, size.z, 1.0);

    let eye = new THREE.Vector3(center.x + span * 0.62, center.y + span * 0.24, center.z + span * 2.18);
    let target = center.clone();

    if (preset === "face") {
      const headNode = S.fig.object.getObjectByName("head") || S.fig.object.getObjectByName("Head");
      const hp = new THREE.Vector3();
      if (headNode) {
        headNode.getWorldPosition(hp);
        target.set(hp.x, hp.y + 0.06 * sc, hp.z);
        eye.set(hp.x + 0.18, hp.y + 0.08 * sc, hp.z + 0.72);
      } else {
        target.set(0, 1.48 * sc, 0);
        eye.set(0.18, 1.50 * sc, 0.72);
      }
    } else if (preset === "front") {
      eye.set(center.x, center.y + size.y * 0.06, center.z + span * 2.28);
    } else if (preset === "rear") {
      eye.set(center.x, center.y + size.y * 0.06, center.z - span * 2.28);
    } else if (preset === "left") {
      eye.set(center.x + span * 2.28, center.y + size.y * 0.06, center.z);
    } else if (preset === "right") {
      eye.set(center.x - span * 2.28, center.y + size.y * 0.06, center.z);
    } else if (preset === "3/4") {
      eye.set(center.x + span * 1.38, center.y + span * 0.34, center.z + span * 1.72);
    }

    viewer.setCameraPose(eye, target);
  }

  function onRenderTick(_dt, animDt) {
    if (S.fig) S.fig.update(animDt);
  }

  async function playSelectedClip(clipName) {
    S.activeClip = clipName;
    if (!S.fig) return;
    const cMan = await C.manifest();
    if (cMan?.clips?.[clipName]?.file && !C.hasClip(clipName)) {
      await C.loadPart(cMan.clips[clipName].file);
    }
    if (!S.fig) return;
    S.fig.play(C.hasClip(clipName) ? clipName : "idle", 0.12);
    S.fig.update(0);
  }

  function renderRailList() {
    const rows = applyFilters();
    const listEl = document.getElementById("people-list");
    const countEl = document.getElementById("people-count");
    const resetBtn = document.getElementById("people-btn-reset");
    const statsEl = document.getElementById("people-review-summary");
    if (!listEl) return;

    const hasFilter = !!(S.filters.q || S.filters.sector || S.filters.body || S.filters.review);
    if (resetBtn) resetBtn.hidden = !hasFilter;
    if (countEl) countEl.textContent = `${rows.length} / ${S.items.length} nhân vật`;

    if (statsEl) {
      let okN = 0;
      let fixN = 0;
      for (const it of S.items) {
        const st = reviews[it.id]?.status;
        if (st === "ok") okN++;
        else if (st === "fix") fixN++;
      }
      statsEl.textContent = `Đạt ${okN} · Cần sửa ${fixN}`;
    }

    listEl.innerHTML = rows.length
      ? rows.map((it) => {
          const on = it.id === S.selectedId ? " on" : "";
          const st = reviews[it.id]?.status || "pending";
          return `<div class="row studio-veh-row${on}" role="option" aria-selected="${on ? "true" : "false"}" data-cid="${esc(it.id)}">
            <div class="t">
              <b>${esc(it.labelVi)}</b>
              <small>${esc(it.id)} · ${esc(it.body)}</small>
              <div class="studio-veh-row-meta">
                <span class="studio-mono">${esc(it.face)}</span>
                <span class="studio-veh-jtags">
                  ${it.hat ? `<span class="studio-veh-jtag" title="${esc(it.hat)}">Mũ</span>` : ""}
                  <span class="studio-veh-jtag">${fmtInt(it.tris)}</span>
                </span>
              </div>
            </div>
            ${reviewBadgeHtml(st, true)}
          </div>`;
        }).join("")
      : `<div class="cs-empty-state" data-size="sm"><h3 class="cs-empty-state-title">Không có nhân vật khớp bộ lọc</h3></div>`;

    listEl.querySelectorAll("[data-cid]").forEach((row) => {
      row.onclick = () => selectChar(row.dataset.cid);
    });
  }

  function renderWorkspace() {
    const ws = document.getElementById("people-workspace");
    if (!ws) return;
    const it = currentItem();
    if (!it) {
      ws.innerHTML = `<div class="cs-empty-state">
        <div class="cs-empty-state-icon">${ICONS.person}</div>
        <h3 class="cs-empty-state-title">Chọn một nhân vật ở cột bên trái</h3>
        <p class="cs-empty-state-description">Kiểm tra chi tiết trang phục, khuôn mặt, mũ nón, 27 động tác trên 1 khung xương chung 41 xương và đối chiếu bảng tham chiếu ngành nghề.</p>
      </div>`;
      return;
    }

    const rev = reviews[it.id] || { status: "pending", note: "" };
    const man = S.manifest || {};
    const boneCount = Array.isArray(man.bones) ? man.bones.length : 41;
    const allClips = [...new Set([...(C.clipNames() || []), ...Object.keys(man.clips || {})])];
    const allFaces = Object.keys(man.faces || {});
    const compatFaces = allFaces.filter((fid) => faceCompatibleFor(fid, it.body, it.id));
    const faceOptions = compatFaces.length ? compatFaces : [it.face];
    const refSectorUrl = `/dev-api/npc-ref?sector=${encodeURIComponent(it.sector)}`;
    const refFacesUrl = "/dev-api/npc-ref?sector=faces_hats";
    const refInfo = refSheetsStore.lookup("person", [it.id], { realUrl: refSectorUrl });
    const fileInfo = man.files?.[`people-${it.id}`];
    const paints = S.activePaints || it.paints;
    const propsList = Array.isArray(it.spec?.props) ? it.spec.props : [];

    ws.innerHTML = `
      <div class="studio-detail-stack">
        <div class="studio-detail-header">
          <div class="studio-form-stack" style="gap:var(--space-2)">
            <div class="studio-inline-row">
              <span class="cs-caption">${esc(it.sectorLabel)}</span>
              <span class="cs-caption">·</span>
              <span class="cs-caption studio-mono">${esc(it.id)}</span>
            </div>
            <div class="studio-inline-row">
              <h2 class="cs-h2">${esc(it.labelVi)}</h2>
              <span class="cs-caption">Cao ~${(1.66 * it.scale).toFixed(2)} m · tỉ lệ ${it.scale.toFixed(3)}</span>
            </div>
            <div class="studio-inline-row" id="people-header-badges">
              ${badge(`1 khung xương chung ${boneCount} xương`, { tone: "info", icon: ICONS.check })}
              ${badge(`Dáng: ${it.body}`, { tone: "primary" })}
              ${badge(`Khuôn mặt: ${S.activeFace || it.face}`, { tone: "violet" })}
              ${badge(it.sectorLabel, { tone: it.sectorTone })}
              ${it.hat ? badge(`Mũ: ${it.hat}`, { tone: "amber" }) : ""}
              ${badge(`${fmtInt(it.tris)} tris`, { tone: "primary" })}
              <span id="people-status-badge">${reviewBadgeHtml(rev.status, false)}</span>
            </div>
          </div>
          <div class="studio-inline-row">
            <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="people-btn-reload">Tải lại chars.json</button>
            <div class="cs-button-group">
              <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="people-btn-prev" title="Nhân vật trước ([)">← Trước</button>
              <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="people-btn-next" title="Nhân vật kế tiếp (])">Sau →</button>
            </div>
          </div>
        </div>

        <div class="studio-people-stage-grid studio-stage-wide" data-stage-mode="${esc(S.refViewMode)}">
          <div class="cs-card studio-viewport-card">
            <div class="studio-viewport-toolbar">
              <div class="studio-inline-row">
                ${renderRefToggleHtml(S.refViewMode)}
                <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Góc camera nhân vật">
                  ${[
                    ["full", "Toàn thân"],
                    ["face", `Cận mặt (${allFaces.length})`],
                    ["3/4", "3/4"],
                    ["front", "Trước"],
                    ["rear", "Sau"],
                    ["left", "Trái"],
                    ["right", "Phải"],
                  ].map(([k, lb]) => `<button type="button" class="cs-segmented-control-item" data-pcam="${k}" ${S.camPreset === k ? "data-pressed" : ""}><span class="cs-segmented-control-label">${lb}</span></button>`).join("")}
                </div>
              </div>
              <div class="studio-inline-row">
                <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Ánh sáng">
                  ${[["studio", "Studio"], ["day", "Ban ngày"], ["sunset", "Hoàng hôn"], ["night", "Ban đêm"]].map(([k, lb]) => `<button type="button" class="cs-segmented-control-item" data-people-light="${k}" ${viewer.state.light === k ? "data-pressed" : ""}><span class="cs-segmented-control-label">${lb}</span></button>`).join("")}
                </div>
                <button type="button" class="cs-button" data-variant="${viewer.state.showRuler ? "primary" : "quiet"}" data-size="sm" data-people-vopt="showRuler">Thước 1.66 m</button>
                <button type="button" class="cs-button" data-variant="${viewer.state.showGrid ? "primary" : "quiet"}" data-size="sm" data-people-vopt="showGrid">Lưới</button>
                <button type="button" class="cs-button" data-variant="${viewer.state.wireframe ? "primary" : "quiet"}" data-size="sm" data-people-vopt="wireframe">Wireframe</button>
                <button type="button" class="cs-button" data-variant="${viewer.state.autoRotate ? "primary" : "quiet"}" data-size="sm" data-people-vopt="autoRotate">Tự xoay</button>
              </div>
            </div>

            <div class="studio-compare-stage" data-compare-view="${esc(S.refViewMode)}">
              <div class="studio-compare-3d">
                <div class="studio-viewport-overlay">
                  <span class="cs-badge" data-variant="soft" data-tone="primary" data-size="sm">
                    <span class="cs-badge-label">${S.loadingChar ? "Đang nạp mô hình nhân vật…" : S.charError ? `Lỗi: ${esc(S.charError)}` : "Kéo trái: xoay · Shift/Phải: dịch · Cuộn: phóng"}</span>
                  </span>
                </div>
                <div id="people-v3-host"></div>
              </div>
              <div id="people-ref-host" class="studio-compare-ref-host" ${S.refViewMode === "3d" ? "hidden" : ""}>${renderRefComparePaneHtml({
                viewMode: S.refViewMode,
                sourceMode: S.refSource,
                refInfo,
                title: `6 góc · ${it.labelVi}`,
                subtitle: it.id,
                extraActionsHtml: `<button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-open-npc-ref="${esc(refFacesUrl)}" data-ref-title="Bảng tham chiếu khuôn mặt &amp; mũ nón">Bảng mặt &amp; mũ</button>`,
              })}</div>
            </div>

            <div class="studio-anim-bar">
              <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="people-btn-anim">${viewer.state.animPaused ? "▶ Tiếp tục" : "⏸ Tạm dừng"}</button>
              <label class="cs-caption" for="people-clip">Động tác (${allClips.length})</label>
              <select id="people-clip" class="cs-input studio-select" data-size="sm" style="width:180px">
                ${allClips.map((c) => `<option value="${esc(c)}" ${S.activeClip === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
              </select>
              <label class="cs-caption" for="people-speed">Tốc độ (<span id="people-speed-val">${viewer.state.animSpeed}</span>x)</label>
              <input type="range" id="people-speed" min="0.25" max="2" step="0.25" value="${esc(viewer.state.animSpeed)}">
              <button type="button" class="cs-button" data-variant="${S.hatVisible ? "primary" : "secondary"}" data-size="sm" id="people-btn-hat">${S.hatVisible ? "Đang đội mũ: Bật" : "Đang đội mũ: Tắt"}</button>
              <div class="cs-segmented-control" data-size="sm" role="group" aria-label="Chất lượng hiển thị">
                <button type="button" class="cs-segmented-control-item" data-char-quality="real" ${S.quality === "real" ? "data-pressed" : ""}><span class="cs-segmented-control-label">real (PBR)</span></button>
                <button type="button" class="cs-segmented-control-item" data-char-quality="clean" ${S.quality === "clean" ? "data-pressed" : ""}><span class="cs-segmented-control-label">clean</span></button>
              </div>
            </div>
          </div>

          <div class="studio-2d-col">
            <div class="cs-card studio-2d-card">
              <div class="cs-card-header"><h3 class="cs-card-title">Thử khuôn mặt &amp; màu áo quần</h3></div>
              <div class="cs-field">
                <label class="cs-field-label cs-caption" for="people-face-sel">Khuôn mặt tương thích (${faceOptions.length}/${allFaces.length})</label>
                <select id="people-face-sel" class="cs-input studio-select" data-size="sm">
                  ${faceOptions.map((fid) => `<option value="${esc(fid)}" ${(S.activeFace || it.face) === fid ? "selected" : ""}>${esc(fid)}${fid === it.face ? " (mặc định)" : ""}</option>`).join("")}
                </select>
              </div>
              <div class="studio-paint-row">
                <label class="cs-caption">Màu A <input type="color" id="people-paint-a" value="${esc(paints[0] || "#4a5568")}"></label>
                <label class="cs-caption">Màu B <input type="color" id="people-paint-b" value="${esc(paints[1] || "#1e293b")}"></label>
                <button type="button" class="cs-button" data-variant="ghost" data-size="sm" id="people-reset-look">Mặc định</button>
              </div>
            </div>

            <div class="cs-card studio-2d-card studio-side-ref-card" id="people-side-ref-card">
              <div class="cs-card-header"><h3 class="cs-card-title">Ảnh tham chiếu ngành nghề</h3></div>
              <button type="button" class="studio-people-ref-thumb" data-open-npc-ref="${esc(refSectorUrl)}" data-ref-title="Tham chiếu nhóm: ${esc(it.sectorLabel)}">
                <img src="${esc(refSectorUrl)}" alt="Tham chiếu ${esc(it.sectorLabel)}" loading="lazy">
              </button>
              <div class="studio-inline-row">
                <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="people-btn-split-ref">Chia đôi 3D ↔ 6 góc</button>
                <button type="button" class="cs-button" data-variant="secondary" data-size="sm" data-open-npc-ref="${esc(refFacesUrl)}" data-ref-title="Bảng tham chiếu khuôn mặt &amp; mũ nón">Xem bảng khuôn mặt &amp; mũ</button>
              </div>
            </div>

            <div class="cs-card studio-2d-card">
              <div class="cs-card-header"><h3 class="cs-card-title">Kiểm duyệt &amp; Ghi chú</h3></div>
              <div class="studio-inline-row">
                <button type="button" class="cs-button" data-variant="${rev.status === "ok" ? "primary" : "secondary"}" data-size="sm" data-people-review="ok">✓ Đạt</button>
                <button type="button" class="cs-button" data-variant="${rev.status === "fix" ? "danger" : "secondary"}" data-size="sm" data-people-review="fix">⚠ Cần sửa</button>
                <button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-people-review="pending">Đặt lại</button>
              </div>
              <div class="cs-field">
                <label class="cs-field-label cs-caption" for="people-review-note">Ghi chú kiểm tra (lưu tự động)</label>
                <textarea id="people-review-note" class="cs-input cs-textarea" rows="3" placeholder="Ví dụ: chỉnh mũ, độ nét khuôn mặt, chi tiết túi áo…">${esc(rev.note || "")}</textarea>
              </div>
              <div class="studio-inline-row">
                <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="people-export-json">Xuất JSON</button>
                <button type="button" class="cs-button" data-variant="secondary" data-size="sm" id="people-export-md">Xuất Markdown</button>
              </div>
            </div>
          </div>
        </div>

        <div class="cs-card">
          <div class="cs-card-header"><h3 class="cs-card-title">Thông số Khung xương &amp; Trang phục</h3></div>
          <div class="cs-table-scroll">
            <table class="cs-table">
              <tbody class="cs-table-body">
                <tr class="cs-table-row"><th class="cs-table-head">ID nhân vật</th><td class="cs-table-cell studio-mono">${esc(it.id)}</td><th class="cs-table-head">Nhóm ngành nghề</th><td class="cs-table-cell">${esc(it.sectorLabel)}</td></tr>
                <tr class="cs-table-row"><th class="cs-table-head">Dáng người (Body)</th><td class="cs-table-cell studio-mono">${esc(BODY_LABELS[it.body] || it.body)}</td><th class="cs-table-head">Khuôn mặt mặc định</th><td class="cs-table-cell studio-mono">${esc(it.face)} (${esc(it.spec?.faceSet || "-")})</td></tr>
                <tr class="cs-table-row"><th class="cs-table-head">Khung xương &amp; Clips</th><td class="cs-table-cell">1 khung xương chung ${boneCount} xương · ${allClips.length} clips</td><th class="cs-table-head">Tệp GLB LOD0</th><td class="cs-table-cell studio-mono">${fileInfo ? `${esc(fileInfo.file)} (${fmtBytes(fileInfo.bytes)})` : "-"}</td></tr>
                <tr class="cs-table-row"><th class="cs-table-head">Mũ &amp; Phụ kiện</th><td class="cs-table-cell studio-mono">${esc(it.hat || "không")} · props: ${esc(propsList.join(", ") || "không")}</td><th class="cs-table-head">Mô tả trang phục</th><td class="cs-table-cell">${esc(it.spec?.note || "-")}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    const v3Host = document.getElementById("people-v3-host");
    if (v3Host) v3Host.append(viewer.cv3);

    wireWorkspaceEvents(it);
  }

  function wireWorkspaceEvents(it) {
    const ws = document.getElementById("people-workspace");
    if (!ws) return;

    const refSectorUrl = `/dev-api/npc-ref?sector=${encodeURIComponent(it.sector)}`;
    const refFacesUrl = "/dev-api/npc-ref?sector=faces_hats";
    const bindNpcRefModalButtons = () => {
      ws.querySelectorAll("[data-open-npc-ref]").forEach((btn) => {
        btn.onclick = () => openRefZoomModal({
          title: btn.dataset.refTitle || "Ảnh tham chiếu",
          subtitle: `${it.id} · ${it.labelVi}`,
          url: btn.dataset.openNpcRef,
        });
      });
    };
    const mountPeopleRefControls = () => {
      const refHost = document.getElementById("people-ref-host");
      if (!refHost) return;
      wireRefCompareControls(ws, {
        getState: () => S,
        title: `Tham chiếu 6 góc · ${it.labelVi}`,
        subtitle: it.id,
        onRerenderPane: async (mode) => {
          if (mode !== "3d" && !refSheetsStore.loaded && !refSheetsStore.missing) {
            await refSheetsStore.load({ force: true });
          }
          const latestRef = refSheetsStore.lookup("person", [it.id], { realUrl: refSectorUrl });
          refHost.hidden = mode === "3d";
          refHost.innerHTML = renderRefComparePaneHtml({
            viewMode: S.refViewMode,
            sourceMode: S.refSource,
            refInfo: latestRef,
            title: `6 góc · ${it.labelVi}`,
            subtitle: it.id,
            extraActionsHtml: `<button type="button" class="cs-button" data-variant="ghost" data-size="sm" data-open-npc-ref="${esc(refFacesUrl)}" data-ref-title="Bảng tham chiếu khuôn mặt &amp; mũ nón">Bảng mặt &amp; mũ</button>`,
          });
          bindNpcRefModalButtons();
          mountPeopleRefControls();
        },
      });
    };
    bindNpcRefModalButtons();
    mountPeopleRefControls();

    const splitRefBtn = document.getElementById("people-btn-split-ref");
    if (splitRefBtn) {
      splitRefBtn.onclick = () => {
        ws.querySelector('[data-ref-view="split"]')?.click();
      };
    }

    const btnPrev = document.getElementById("people-btn-prev");
    const btnNext = document.getElementById("people-btn-next");
    if (btnPrev) btnPrev.onclick = () => step(-1);
    if (btnNext) btnNext.onclick = () => step(1);

    const btnReload = document.getElementById("people-btn-reload");
    if (btnReload) btnReload.onclick = () => reloadAll();

    ws.querySelectorAll("[data-pcam]").forEach((b) => {
      b.onclick = () => {
        ws.querySelectorAll("[data-pcam]").forEach((x) => {
          if (x === b) x.setAttribute("data-pressed", "");
          else x.removeAttribute("data-pressed");
        });
        setCameraPreset(b.dataset.pcam);
      };
    });

    ws.querySelectorAll("[data-people-light]").forEach((b) => {
      b.onclick = () => {
        viewer.setOption("light", b.dataset.peopleLight);
        ws.querySelectorAll("[data-people-light]").forEach((x) => {
          if (x.dataset.peopleLight === b.dataset.peopleLight) x.setAttribute("data-pressed", "");
          else x.removeAttribute("data-pressed");
        });
      };
    });

    ws.querySelectorAll("[data-people-vopt]").forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.peopleVopt;
        const next = !viewer.state[k];
        viewer.setOption(k, next);
        b.dataset.variant = next ? "primary" : "quiet";
      };
    });

    const animBtn = document.getElementById("people-btn-anim");
    if (animBtn) {
      animBtn.onclick = () => {
        const next = !viewer.state.animPaused;
        viewer.setOption("animPaused", next);
        animBtn.textContent = next ? "▶ Tiếp tục" : "⏸ Tạm dừng";
      };
    }

    const clipSel = document.getElementById("people-clip");
    if (clipSel) {
      clipSel.onchange = () => playSelectedClip(clipSel.value);
    }

    const speedInp = document.getElementById("people-speed");
    if (speedInp) {
      speedInp.oninput = () => {
        const v = Number(speedInp.value);
        viewer.setOption("animSpeed", v);
        const lb = document.getElementById("people-speed-val");
        if (lb) lb.textContent = String(v);
      };
    }

    const hatBtn = document.getElementById("people-btn-hat");
    if (hatBtn) {
      hatBtn.onclick = () => {
        S.hatVisible = !S.hatVisible;
        if (S.fig) S.fig.setHatVisible(S.hatVisible);
        hatBtn.dataset.variant = S.hatVisible ? "primary" : "secondary";
        hatBtn.textContent = S.hatVisible ? "Đang đội mũ: Bật" : "Đang đội mũ: Tắt";
      };
    }

    ws.querySelectorAll("[data-char-quality]").forEach((b) => {
      b.onclick = () => {
        const q = b.dataset.charQuality;
        S.quality = q;
        C.setCharQuality(q);
        if (S.fig) {
          S.fig.face(q === "real");
          viewer.refreshMaterials?.();
        }
        ws.querySelectorAll("[data-char-quality]").forEach((x) => {
          if (x === b) x.setAttribute("data-pressed", "");
          else x.removeAttribute("data-pressed");
        });
      };
    });

    const faceSel = document.getElementById("people-face-sel");
    if (faceSel) {
      faceSel.onchange = () => {
        S.activeFace = faceSel.value;
        if (S.fig) {
          S.fig.setFace(S.activeFace);
          S.fig.face(S.quality === "real");
          viewer.refreshMaterials?.();
        }
      };
    }

    const paintAEl = document.getElementById("people-paint-a");
    const paintBEl = document.getElementById("people-paint-b");
    const applyLivePaints = () => {
      if (!paintAEl || !paintBEl || !S.fig) return;
      S.activePaints = [paintAEl.value, paintBEl.value];
      S.fig.paints(S.activePaints[0], S.activePaints[1], it.skin);
    };
    if (paintAEl) paintAEl.oninput = applyLivePaints;
    if (paintBEl) paintBEl.oninput = applyLivePaints;

    const resetLookBtn = document.getElementById("people-reset-look");
    if (resetLookBtn) {
      resetLookBtn.onclick = () => {
        S.activeFace = it.face;
        S.activePaints = [...it.paints];
        S.hatVisible = true;
        if (faceSel) faceSel.value = it.face;
        if (paintAEl) paintAEl.value = it.paints[0] || "#4a5568";
        if (paintBEl) paintBEl.value = it.paints[1] || "#1e293b";
        if (hatBtn) {
          hatBtn.dataset.variant = "primary";
          hatBtn.textContent = "Đang đội mũ: Bật";
        }
        if (S.fig) {
          S.fig.paints(it.paints[0], it.paints[1], it.skin);
          S.fig.setFace(it.face);
          S.fig.setHatVisible(true);
          S.fig.face(S.quality === "real");
        }
      };
    }

    const updateReview = (patch) => {
      const prev = reviews[it.id] || { status: "pending", note: "" };
      reviews[it.id] = { ...prev, ...patch, updatedAt: new Date().toISOString() };
      saveReviews(reviews);
      const badgeHost = document.getElementById("people-status-badge");
      if (badgeHost) badgeHost.innerHTML = reviewBadgeHtml(reviews[it.id].status, false);
      ws.querySelectorAll("[data-people-review]").forEach((b) => {
        const st = b.dataset.peopleReview;
        const cur = reviews[it.id].status;
        b.dataset.variant = st === "pending" ? "ghost" : cur === st ? (st === "fix" ? "danger" : "primary") : "secondary";
      });
      renderRailList();
    };

    ws.querySelectorAll("[data-people-review]").forEach((b) => {
      b.onclick = () => updateReview({ status: b.dataset.peopleReview });
    });
    const noteEl = document.getElementById("people-review-note");
    if (noteEl) {
      noteEl.oninput = () => updateReview({ note: noteEl.value });
    }

    const exportJsonBtn = document.getElementById("people-export-json");
    if (exportJsonBtn) exportJsonBtn.onclick = () => exportReport("json");
    const exportMdBtn = document.getElementById("people-export-md");
    if (exportMdBtn) exportMdBtn.onclick = () => exportReport("md");
  }

  function exportReport(fmt) {
    const issues = S.items
      .filter((it) => reviews[it.id]?.status === "fix")
      .map((it) => ({
        id: it.id,
        label_vi: it.labelVi,
        sector: it.sector,
        body: it.body,
        face: it.face,
        hat: it.hat,
        note: reviews[it.id]?.note || "",
        updated_at: reviews[it.id]?.updatedAt || "",
      }));
    const okCount = S.items.filter((it) => reviews[it.id]?.status === "ok").length;
    const pendingCount = S.items.length - okCount - issues.length;

    if (fmt === "json") {
      const payload = JSON.stringify({
        generated_at: new Date().toISOString(),
        sandbox,
        summary: { total: S.items.length, ok: okCount, fix: issues.length, pending: pendingCount },
        issues,
      }, null, 2);
      downloadText("people-review-issues.json", payload, "application/json;charset=utf-8");
      showToast({ title: "Đã xuất JSON nhân vật", description: `${issues.length} nhân vật cần sửa.`, tone: "success" });
      return;
    }

    const lines = [
      "# Báo cáo kiểm duyệt Con người & Nghề nghiệp",
      "",
      `- Tổng nhân vật: **${S.items.length}** | Đạt: **${okCount}** | Cần sửa: **${issues.length}** | Chưa duyệt: **${pendingCount}**`,
      "",
    ];
    if (!issues.length) {
      lines.push("Hiện chưa có nhân vật nào đánh dấu **Cần sửa**.");
    } else {
      lines.push("| ID | Tên nghề | Nhóm | Dáng / Mặt | Ghi chú |");
      lines.push("|---|---|---|---|---|");
      for (const it of issues) {
        const noteSafe = String(it.note || "-").replace(/\|/g, "\\|").replace(/\n+/g, " ");
        lines.push(`| \`${it.id}\` | ${it.label_vi} | ${it.sector} | ${it.body} / ${it.face} | ${noteSafe} |`);
      }
    }
    const md = lines.join("\n") + "\n";
    downloadText("people-review-issues.md", md, "text/markdown;charset=utf-8");
    navigator.clipboard?.writeText?.(md).catch(() => {});
    showToast({ title: "Đã xuất Markdown nhân vật", description: `${issues.length} nhân vật cần sửa.`, tone: "success" });
  }

  async function selectChar(cid, { updateHash = true } = {}) {
    const it = S.items.find((x) => x.id === cid);
    if (!it) return;
    const seq = ++S.selectSeq;
    S.selectedId = cid;
    S.activeFace = it.face;
    S.activePaints = [...it.paints];
    S.hatVisible = true;
    S.loadingChar = true;
    S.charError = "";
    disposeCurrentFig();

    if (updateHash) {
      const wantHash = `#char=${encodeURIComponent(cid)}`;
      if (location.hash !== wantHash) history.replaceState(null, "", `${location.pathname}${location.search}${wantHash}`);
    }

    renderRailList();
    const selRow = document.querySelector(`#people-list [data-cid="${CSS.escape(cid)}"]`);
    selRow?.scrollIntoView?.({ block: "nearest" });
    renderWorkspace();

    try {
      const lb = await C.loadChars();
      if (!lb) throw new Error("Không tải được thư viện nhân vật (chars.js)");
      await C.loadChar(cid);
      if (seq !== S.selectSeq || !S.active) return;

      C.setCharQuality(S.quality);
      const fig = C.character(cid, { hatVisible: S.hatVisible });
      if (!fig) throw new Error(`Không khởi tạo được nhân vật '${cid}'`);

      const cMan = await C.manifest();
      const targetClip = S.activeClip || "idle";
      if (cMan?.clips?.[targetClip]?.file && !C.hasClip(targetClip)) {
        await C.loadPart(cMan.clips[targetClip].file);
      }
      if (seq !== S.selectSeq || !S.active) {
        fig.dispose();
        return;
      }

      fig.play(C.hasClip(targetClip) ? targetClip : "idle", 0);
      if (S.quality === "real") fig.face(true);
      fig.update(0);

      const stageGroup = new THREE.Group();
      stageGroup.add(fig.object);

      S.fig = fig;
      S.stageGroup = stageGroup;
      S.loadingChar = false;
      renderWorkspace();

      viewer.showExternalObject(stageGroup, { preserveOrbit: false });
      setCameraPreset(S.camPreset || "full");
      viewer.setRenderTick(onRenderTick);
      viewer.refreshMaterials?.();
    } catch (e) {
      if (seq !== S.selectSeq) return;
      S.loadingChar = false;
      S.charError = e.message || "Không tải được nhân vật 3D";
      disposeCurrentFig();
      viewer.setRenderTick(null);
      renderWorkspace();
    }
  }

  function step(delta) {
    if (!S.filtered.length) return;
    const idx = S.selectedId ? S.filtered.findIndex((x) => x.id === S.selectedId) : -1;
    const next = S.filtered[(idx + delta + S.filtered.length) % S.filtered.length];
    if (next) selectChar(next.id);
  }

  function renderShell() {
    const root = host();
    if (!root) return;

    if (!S.manifest) {
      root.className = "studio-view";
      root.innerHTML = `
        <div class="cs-card" style="max-width:720px">
          <div class="cs-empty-state">
            <div class="cs-empty-state-icon">${ICONS.person}</div>
            <h2 class="cs-empty-state-title">${S.loadingManifest ? "Đang tải danh sách nhân vật…" : "Chưa nạp được chars.json"}</h2>
            <p class="cs-empty-state-description">
              ${S.manifestError ? `Chi tiết: ${esc(S.manifestError)}` : "Chưa tìm thấy tệp web/assets/game/chars/chars.json."}
            </p>
            <div class="studio-inline-row">
              <button type="button" class="cs-button" data-variant="primary" id="people-btn-retry">Tải lại chars.json</button>
            </div>
          </div>
        </div>
      `;
      const retryBtn = document.getElementById("people-btn-retry");
      if (retryBtn) retryBtn.onclick = () => reloadAll();
      return;
    }

    root.className = "studio-view studio-entities";
    const sectorCounts = {};
    const bodyCounts = {};
    for (const it of S.items) {
      sectorCounts[it.sector] = (sectorCounts[it.sector] || 0) + 1;
      bodyCounts[it.body] = (bodyCounts[it.body] || 0) + 1;
    }
    const bodies = Object.keys(bodyCounts).sort();

    root.innerHTML = `
      <div class="studio-entity-rail">
        <div class="studio-rail-filters">
          <div class="cs-field">
            <label class="cs-field-label cs-caption" for="people-q">Tìm nhân vật &amp; nghề nghiệp</label>
            <input id="people-q" class="cs-input" data-size="sm" type="search" placeholder="Tên nghề, id, dáng, khuôn mặt…" value="${esc(S.filters.q)}">
          </div>
          <select id="people-sector" class="cs-input studio-select" data-size="sm" aria-label="Lọc theo 7 nhóm ngành nghề">
            <option value="">Mọi ngành nghề (${S.items.length})</option>
            ${SECTORS.map((s) => `<option value="${esc(s.key)}" ${S.filters.sector === s.key ? "selected" : ""}>${esc(s.label)} (${sectorCounts[s.key] || 0})</option>`).join("")}
          </select>
          <div class="studio-filter-row">
            <select id="people-body" class="cs-input studio-select" data-size="sm" aria-label="Lọc theo dáng người">
              <option value="">Mọi dáng người</option>
              ${bodies.map((b) => `<option value="${esc(b)}" ${S.filters.body === b ? "selected" : ""}>${esc(b)} (${bodyCounts[b]})</option>`).join("")}
            </select>
            <select id="people-rev" class="cs-input studio-select" data-size="sm" aria-label="Lọc theo trạng thái duyệt">
              <option value="" ${S.filters.review === "" ? "selected" : ""}>Mọi trạng thái</option>
              <option value="pending" ${S.filters.review === "pending" ? "selected" : ""}>Chưa duyệt</option>
              <option value="ok" ${S.filters.review === "ok" ? "selected" : ""}>Đạt</option>
              <option value="fix" ${S.filters.review === "fix" ? "selected" : ""}>Cần sửa</option>
            </select>
          </div>
          <div class="studio-rail-meta">
            <span id="people-count" class="cs-caption">0 / 0 nhân vật</span>
            <span id="people-review-summary" class="cs-caption"></span>
            <button type="button" id="people-btn-reset" class="cs-button" data-variant="ghost" data-size="sm" hidden>Xóa lọc</button>
          </div>
        </div>
        <div id="people-list" class="studio-entity-list" role="listbox" aria-label="Danh sách nhân vật"></div>
      </div>

      <div class="studio-workspace" id="people-workspace"></div>
    `;

    const qEl = document.getElementById("people-q");
    const secEl = document.getElementById("people-sector");
    const bodyEl = document.getElementById("people-body");
    const revEl = document.getElementById("people-rev");
    const resetEl = document.getElementById("people-btn-reset");

    qEl.oninput = () => { S.filters.q = qEl.value; renderRailList(); };
    secEl.onchange = () => { S.filters.sector = secEl.value; renderRailList(); };
    bodyEl.onchange = () => { S.filters.body = bodyEl.value; renderRailList(); };
    revEl.onchange = () => { S.filters.review = revEl.value; renderRailList(); };
    resetEl.onclick = () => {
      S.filters = { q: "", sector: "", body: "", review: "" };
      qEl.value = "";
      secEl.value = "";
      bodyEl.value = "";
      revEl.value = "";
      renderRailList();
    };

    renderRailList();
    renderWorkspace();
  }

  async function reloadAll(desiredId = null) {
    await loadManifest(true);
    if (!S.active) return;
    renderShell();
    const targetId = (desiredId && S.items.some((x) => x.id === desiredId))
      ? desiredId
      : (S.selectedId && S.items.some((x) => x.id === S.selectedId))
        ? S.selectedId
        : S.filtered[0]?.id || S.items[0]?.id || null;
    if (targetId) await selectChar(targetId, { updateHash: !desiredId });
  }

  async function render(desiredId = null) {
    S.active = true;
    const h = host();
    if (h && !h.innerHTML.trim()) renderShell();
    if (!S.manifest) await loadManifest(false);
    if (!S.active) return;
    renderShell();
    const targetId = (desiredId && S.items.some((x) => x.id === desiredId))
      ? desiredId
      : (S.selectedId && S.items.some((x) => x.id === S.selectedId))
        ? S.selectedId
        : S.filtered[0]?.id || S.items[0]?.id || null;
    if (targetId) await selectChar(targetId, { updateHash: false });
  }

  function leave() {
    S.active = false;
    S.selectSeq++;
    viewer.setRenderTick(null);
    disposeCurrentFig();
  }

  return {
    render,
    leave,
    step,
    setBadgeFromChars,
    openById: async (cid) => {
      if (!S.active) await render(cid);
      else await selectChar(cid);
    },
    reloadManifest: () => reloadAll(),
    getManifest: () => S.manifest,
    getState: () => ({ selectedId: S.selectedId, count: S.items.length, filtered: S.filtered.length }),
  };
}
