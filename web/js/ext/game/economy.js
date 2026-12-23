// Lightweight Vietnamese street economy (VNĐ wallet, food stalls, vehicle repair & repaint, tailor wardrobe, ward police fine).
// Pure pricing & atomic transaction helpers run in Node; `.gm-dialog` modal helpers render on demand in 3D hubs/features.
import { t } from "../../i18n.js";
import { esc, int } from "../../format.js";
import { DEFAULT_VND } from "../../core/gamestate.js";
import { DMG_STAGE } from "./drive/damage.js";

export const FINE_PER_STAR = 15000;
export const REPAIR_TARIFF = Object.freeze({
  repair: 30000,
  repaint: 20000,
});

export const FOOD_MENU = Object.freeze([
  Object.freeze({ id: "pho_bo", nameKey: "Beef Phở", price: 35000, hp: 55, stamina: 60 }),
  Object.freeze({ id: "ca_phe_sua", nameKey: "Iced Milk Coffee", price: 25000, hp: 15, stamina: 80 }),
  Object.freeze({ id: "banh_mi", nameKey: "Bánh mì", price: 25000, hp: 35, stamina: 45 }),
  Object.freeze({ id: "tra_da", nameKey: "Iced Tea", price: 0, hp: 5, stamina: 25 }),
]);

export const VN_PAINT_PALETTE = Object.freeze([
  Object.freeze({ hex: "#c0392b", nameKey: "Lacquer Red" }),
  Object.freeze({ hex: "#1f7a4c", nameKey: "Jade Green" }),
  Object.freeze({ hex: "#2e86c1", nameKey: "Sky Blue" }),
  Object.freeze({ hex: "#f4f1e8", nameKey: "Pearl White" }),
  Object.freeze({ hex: "#1b2631", nameKey: "Obsidian Black" }),
  Object.freeze({ hex: "#d99b26", nameKey: "Amber Gold" }),
  Object.freeze({ hex: "#5d6d7e", nameKey: "Titanium Silver" }),
  Object.freeze({ hex: "#2a8b55", nameKey: "Tech-Bike Green" }),
]);

export const WARDROBE_CATALOG = Object.freeze([
  Object.freeze({ id: "aobaba", kind: "outfit", nameKey: "Áo bà ba", price: 30000, lookOutfit: 1 }),
  Object.freeze({ id: "school", kind: "outfit", nameKey: "School uniform", price: 35000, lookOutfit: 3 }),
  Object.freeze({ id: "xeom_driver", kind: "outfit", nameKey: "Xe ôm jacket", price: 40000, lookOutfit: 4 }),
  Object.freeze({ id: "aodai", kind: "outfit", nameKey: "Áo dài", price: 60000, lookOutfit: 0 }),
  Object.freeze({ id: "doctor", kind: "outfit", nameKey: "Doctor 115 coat", price: 75000, lookOutfit: 5 }),
  Object.freeze({ id: "police", kind: "outfit", nameKey: "Traffic patrol uniform", price: 80000, lookOutfit: 6 }),
  Object.freeze({ id: "hat_nonla", kind: "hat", nameKey: "Nón lá", price: 30000, lookHat: 1 }),
]);

const FOOD_BY_ID = Object.fromEntries(FOOD_MENU.map((x) => [x.id, x]));
const WARDROBE_BY_ID = Object.fromEntries(WARDROBE_CATALOG.map((x) => [x.id, x]));

/** Format integer VNĐ amount with locale grouping. */
export function formatVnd(amount) {
  if (amount == null || !Number.isFinite(amount)) return "–";
  const v = Math.trunc(amount);
  return v < 0 ? `−${int(-v)} VNĐ` : `${int(v)} VNĐ`;
}

export function walletOf(save) {
  return Number.isFinite(save?.vnd) ? Math.max(0, Math.trunc(save.vnd)) : DEFAULT_VND;
}

export function canAfford(save, amount) {
  if (!Number.isFinite(amount) || amount < 0) return false;
  return walletOf(save) >= Math.trunc(amount);
}

/** Atomically deduct VNĐ from GameState store (`gs`). */
export function spendVnd(gs, amount, reason = "purchase", now = Date.now()) {
  if (!gs || !Number.isFinite(amount) || amount < 0) {
    return { ok: false, reason: "invalid_amount", vnd: walletOf(gs?.get?.()), spent: 0 };
  }
  const cost = Math.trunc(amount);
  const cur = walletOf(gs.get());
  if (cost === 0) return { ok: true, vnd: cur, spent: 0 };
  if (cur < cost) {
    return { ok: false, reason: "insufficient_funds", needed: cost - cur, vnd: cur, spent: 0 };
  }
  const ok = gs.dispatch({ t: "vnd", delta: -cost, reason }, now);
  return ok
    ? { ok: true, vnd: walletOf(gs.get()), spent: cost }
    : { ok: false, reason: "insufficient_funds", needed: cost - cur, vnd: cur, spent: 0 };
}

/** Atomically credit VNĐ to GameState store (`gs`). */
export function earnVnd(gs, amount, reason = "reward", now = Date.now()) {
  if (!gs || !Number.isFinite(amount) || amount <= 0) {
    return { ok: false, reason: "invalid_amount", vnd: walletOf(gs?.get?.()), earned: 0 };
  }
  const gain = Math.trunc(amount);
  const before = walletOf(gs.get());
  gs.dispatch({ t: "vnd", delta: gain, reason }, now);
  const after = walletOf(gs.get());
  return { ok: true, vnd: after, earned: after - before };
}

/** Purchase a food/drink item and apply HP/stamina restoration to `vitals`. */
export function buyFood(gs, vitals, itemId = "pho_bo", now = Date.now()) {
  const item = FOOD_BY_ID[itemId];
  if (!item) return { ok: false, reason: "unknown_item" };
  const pay = spendVnd(gs, item.price, `food:${item.id}`, now);
  if (!pay.ok) return { ...pay, item };
  if (vitals) {
    const maxHp = vitals.maxHp ?? 100;
    const maxSt = vitals.maxStamina ?? 100;
    vitals.hp = Math.min(maxHp, (vitals.hp ?? maxHp) + item.hp);
    vitals.stamina = Math.min(maxSt, (vitals.stamina ?? maxSt) + item.stamina);
  }
  return {
    ok: true,
    item,
    spent: pay.spent,
    vnd: pay.vnd,
    hp: vitals?.hp ?? null,
    stamina: vitals?.stamina ?? null,
  };
}

/** Restore vehicle durability to 100% and clear smoke, fire, broken lamps, and steering bias. */
export function repairVehicle(gs, target, now = Date.now()) {
  const st = target?.st || target;
  const vh = target?.health || st?.health || (target && "hp" in target ? target : null);
  if (!vh) return { ok: false, reason: "no_vehicle" };
  const pay = spendVnd(gs, REPAIR_TARIFF.repair, "repair_vehicle", now);
  if (!pay.ok) return pay;
  vh.hp = vh.maxHp || 100;
  vh.stage = DMG_STAGE.OK;
  vh.brokenLightL = false;
  vh.brokenLightR = false;
  vh.steerBias = 0;
  vh.dents = null; // (its body, glass, lamps and lost parts: drive/dents.js)
  vh.burnTimer = 0;
  vh.exploded = false;
  vh.explodedAt = null;
  vh.wreckCleanupAt = null;
  if (st?.dyn) {
    st.dyn.steerBias = 0;
    st.dyn.stalledUntil = 0;
  }
  return { ok: true, spent: pay.spent, vnd: pay.vnd, health: vh };
}

/** Repaint vehicle using VN palette color (`#rrggbb`). */
export function repaintVehicle(gs, target, color, now = Date.now()) {
  const cleanColor = typeof color === "string" ? color.trim() : "";
  if (!/^#[0-9a-fA-F]{6}$/.test(cleanColor)) return { ok: false, reason: "invalid_color" };
  if (!target) return { ok: false, reason: "no_vehicle" };
  const pay = spendVnd(gs, REPAIR_TARIFF.repaint, "repaint_vehicle", now);
  if (!pay.ok) return pay;
  target.paint = cleanColor;
  if (target.st) target.st.paint = cleanColor;
  return { ok: true, color: cleanColor, spent: pay.spent, vnd: pay.vnd };
}

export function hasWardrobeItem(save, itemId) {
  return Array.isArray(save?.wardrobe) && save.wardrobe.includes(itemId);
}

/** Unlock an outfit/accessory item in `GameState.wardrobe` (idempotent if already unlocked). */
export function buyWardrobeItem(gs, itemId, now = Date.now()) {
  const item = WARDROBE_BY_ID[itemId];
  if (!item) return { ok: false, reason: "unknown_item" };
  const save = gs?.get?.();
  if (hasWardrobeItem(save, item.id)) {
    return { ok: true, alreadyOwned: true, item, spent: 0, vnd: walletOf(save) };
  }
  const pay = spendVnd(gs, item.price, `wardrobe:${item.id}`, now);
  if (!pay.ok) return { ...pay, item };
  gs.dispatch({ t: "wardrobe", item: item.id }, now);
  return { ok: true, alreadyOwned: false, item, spent: pay.spent, vnd: walletOf(gs.get()) };
}

/** Compute administrative fine for wanted stars (1–4). Star 1 supports one free warning if unused. */
export function computePoliceFine(stars, { freeWarningUsed = false } = {}) {
  const s = Math.max(0, Math.min(4, stars | 0));
  const fineAmount = s * FINE_PER_STAR;
  const canWarn = s === 1 && !freeWarningUsed;
  return {
    stars: s,
    fineAmount,
    amount: canWarn ? 0 : fineAmount,
    canWarn,
  };
}

/** Clear wanted stars at Công An Phường via warning (1st star once) or administrative fine (15,000 VNĐ/star). */
export function payPoliceFine(gs, wanted, { useWarning = false, freeWarningUsed = false } = {}, now = Date.now()) {
  if (!wanted || (wanted.stars | 0) <= 0) return { ok: false, reason: "not_wanted" };
  const stars = Math.max(1, Math.min(4, wanted.stars | 0));
  const info = computePoliceFine(stars, { freeWarningUsed });
  let paid = 0;
  let warned = false;
  if (useWarning && info.canWarn) {
    warned = true;
  } else {
    const pay = spendVnd(gs, info.fineAmount, `police_fine:${stars}`, now);
    if (!pay.ok) return { ...pay, stars, fineAmount: info.fineAmount };
    paid = pay.spent;
  }
  wanted.stars = 0;
  wanted.heat = 0;
  wanted.evadeMsLeft = 0;
  wanted.arrestHoldS = 0;
  wanted.evading = false;
  return {
    ok: true,
    cleared: true,
    starsCleared: stars,
    paid,
    warned,
    vnd: walletOf(gs?.get?.()),
  };
}

// --- .gm-dialog UI helpers (invoked by hubs3d / living / M6 interactions) -------------------------------------------

function moneyHeader(save) {
  return `<p class="gm-muted">${esc(t("Wallet"))}: <b>${esc(formatVnd(walletOf(save)))}</b></p>`;
}

/** Open the roadside Phở & Cà phê `.gm-dialog` shop. */
export function openFoodShopDialog(S, { vitals, onBought } = {}) {
  if (!S?.dialog) return null;
  const render = () => {
    const save = S.save;
    const rows = FOOD_MENU.map((item) => {
      const afford = canAfford(save, item.price);
      const priceTxt = item.price === 0 ? t("Free") : formatVnd(item.price);
      return `<div class="gm-srow">
        <span><b>${esc(t(item.nameKey))}</b> · <small class="gm-muted">+${item.hp} HP · +${item.stamina} ST</small></span>
        <button type="button" class="gm-btn${afford ? " gm-primary" : ""}" data-food="${esc(item.id)}"${afford ? "" : " disabled"}>${esc(priceTxt)}</button>
      </div>`;
    }).join("");
    const d = S.dialog(`<h2>🍜 ${esc(t("Phở & Iced Coffee Stall"))}</h2>${moneyHeader(save)}${rows}
      <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
    d.querySelectorAll("[data-food]").forEach((b) => {
      b.addEventListener("click", () => {
        const res = buyFood(S.gs, vitals, b.dataset.food);
        if (!res.ok) {
          S.toast?.(t("Not enough VNĐ!"));
          return;
        }
        onBought?.(res);
        S.toast?.(t("Enjoyed {item}!", { item: t(res.item.nameKey) }));
        S.closeDialog?.();
      });
    });
  };
  render();
}

/** Open the sidewalk Tiệm Sửa Xe `.gm-dialog` modal (repair + VN paint swatches). */
export function openRepairShopDialog(S, { car, onRepaired, onRepainted } = {}) {
  if (!S?.dialog) return null;
  const save = S.save;
  const vh = car?.st?.health;
  const hpPct = vh ? Math.round((vh.hp / Math.max(1, vh.maxHp)) * 100) : 100;
  const canRepair = !!vh && canAfford(save, REPAIR_TARIFF.repair);
  const canPaint = !!car && canAfford(save, REPAIR_TARIFF.repaint);
  const swatches = VN_PAINT_PALETTE.map((c) => `
    <button type="button" class="gm-btn" data-paint="${esc(c.hex)}"${canPaint ? "" : " disabled"} title="${esc(t(c.nameKey))}">
      <span style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${esc(c.hex)};vertical-align:middle;margin-right:4px"></span>${esc(t(c.nameKey))}
    </button>`).join("");
  const d = S.dialog(`<h2>🔧 ${esc(t("Sidewalk Repair & Paint Shop"))}</h2>${moneyHeader(save)}
    ${car
      ? `<p>${esc(t("Vehicle durability"))}: <b>${hpPct}%</b></p>
         <div class="gm-srow">
           <span>${esc(t("Full engine repair & lights"))}</span>
           <button type="button" class="gm-btn gm-primary" data-repair="1"${canRepair ? "" : " disabled"}>${esc(formatVnd(REPAIR_TARIFF.repair))}</button>
         </div>
         <p class="gm-muted">${esc(t("Repaint vehicle"))} (${esc(formatVnd(REPAIR_TARIFF.repaint))})</p>
         <div class="gm-row">${swatches}</div>`
      : `<p class="gm-muted">${esc(t("Drive or ride a vehicle near the shop to repair or repaint it."))}</p>`}
    <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
  d.querySelector("[data-repair]")?.addEventListener("click", () => {
    const res = repairVehicle(S.gs, car);
    if (!res.ok) return S.toast?.(t("Not enough VNĐ!"));
    onRepaired?.(res);
    S.toast?.(t("Vehicle repaired to 100%!"));
    S.closeDialog?.();
  });
  d.querySelectorAll("[data-paint]").forEach((b) => {
    b.addEventListener("click", () => {
      const res = repaintVehicle(S.gs, car, b.dataset.paint);
      if (!res.ok) return S.toast?.(t("Not enough VNĐ!"));
      onRepainted?.(res);
      S.toast?.(t("Vehicle repainted!"));
      S.closeDialog?.();
    });
  });
}

/** Open Tiệm Trang Phục `.gm-dialog` outfit & accessory shop. */
export function openTailorShopDialog(S, { onEquip } = {}) {
  if (!S?.dialog) return null;
  const render = () => {
    const save = S.save;
    const rows = WARDROBE_CATALOG.map((item) => {
      const owned = hasWardrobeItem(save, item.id);
      const afford = canAfford(save, item.price);
      const btnText = owned ? t("Equip") : formatVnd(item.price);
      return `<div class="gm-srow">
        <span><b>${esc(t(item.nameKey))}</b></span>
        <button type="button" class="gm-btn${owned || afford ? " gm-primary" : ""}" data-item="${esc(item.id)}"${owned || afford ? "" : " disabled"}>${esc(btnText)}</button>
      </div>`;
    }).join("");
    const d = S.dialog(`<h2>👘 ${esc(t("Tailor & Outfit Shop"))}</h2>${moneyHeader(save)}${rows}
      <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
    d.querySelectorAll("[data-item]").forEach((b) => {
      b.addEventListener("click", () => {
        const res = buyWardrobeItem(S.gs, b.dataset.item);
        if (!res.ok) return S.toast?.(t("Not enough VNĐ!"));
        onEquip?.(res.item);
        S.toast?.(res.alreadyOwned ? t("Equipped {item}!", { item: t(res.item.nameKey) }) : t("Unlocked & equipped {item}!", { item: t(res.item.nameKey) }));
        render();
      });
    });
  };
  render();
}

/** Open Công An Phường administrative fine / warning `.gm-dialog`. */
export function openPoliceFineDialog(S, { wanted, freeWarningUsed = false, onCleared } = {}) {
  if (!S?.dialog) return null;
  const stars = Math.max(0, wanted?.stars | 0);
  const info = computePoliceFine(stars, { freeWarningUsed });
  const save = S.save;
  const affordFine = canAfford(save, info.fineAmount);
  const d = S.dialog(`<h2>⭐ ${esc(t("Ward Police Station"))}</h2>${moneyHeader(save)}
    ${stars > 0
      ? `<p>${esc(t("Current wanted level: {stars} star(s)", { stars }))}</p>
         <div class="gm-row">
           ${info.canWarn ? `<button type="button" class="gm-btn gm-primary" data-warn="1">${esc(t("Accept 1st-star warning (Free)"))}</button>` : ""}
           <button type="button" class="gm-btn${info.canWarn ? "" : " gm-primary"}" data-fine="1"${affordFine ? "" : " disabled"}>${esc(t("Pay administrative fine"))} (${esc(formatVnd(info.fineAmount))})</button>
         </div>`
      : `<p class="gm-muted">${esc(t("No active wanted level. Enjoy a cup of iced tea!"))}</p>`}
    <div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Close"))}</button></div>`);
  d.querySelector("[data-warn]")?.addEventListener("click", () => {
    const res = payPoliceFine(S.gs, wanted, { useWarning: true, freeWarningUsed });
    if (!res.ok) return;
    onCleared?.(res);
    S.toast?.(t("Warning accepted — wanted level cleared!"));
    S.closeDialog?.();
  });
  d.querySelector("[data-fine]")?.addEventListener("click", () => {
    const res = payPoliceFine(S.gs, wanted, { useWarning: false, freeWarningUsed });
    if (!res.ok) return S.toast?.(t("Not enough VNĐ!"));
    onCleared?.(res);
    S.toast?.(t("Paid {amount} fine — wanted level cleared!", { amount: formatVnd(res.paid) }));
    S.closeDialog?.();
  });
}
