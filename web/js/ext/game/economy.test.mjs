// Pure tests for VNĐ economy, food/repair/repaint/tailor tariffs, and police fines.
// Run: node web/js/ext/game/economy.test.mjs
import assert from "node:assert/strict";
import * as GS from "../../core/gamestate.js";
import * as E from "./economy.js";
import { createVehicleHealth, DMG_STAGE } from "./drive/damage.js";

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const now = 1_764_558_000_000;

// 1. Formatting & atomic wallet checks
{
  const gs = GS.store(mem());
  assert.equal(E.walletOf(gs.get()), 50000);
  assert.ok(E.canAfford(gs.get(), 50000));
  assert.ok(!E.canAfford(gs.get(), 50001));
  assert.match(E.formatVnd(35000), /35[.,]000 VNĐ/);
  assert.equal(E.formatVnd(null), "–");

  const fail = E.spendVnd(gs, 60000, "too_much", now);
  assert.equal(fail.ok, false);
  assert.equal(fail.reason, "insufficient_funds");
  assert.equal(fail.needed, 10000);
  assert.equal(E.walletOf(gs.get()), 50000);

  const earn = E.earnVnd(gs, 45000, "xe_om", now);
  assert.equal(earn.ok, true);
  assert.equal(earn.vnd, 95000);
}

// 2. Food stall purchase restores HP & stamina
{
  const gs = GS.store(mem());
  const vitals = { hp: 30, maxHp: 100, stamina: 10, maxStamina: 100 };
  const res = E.buyFood(gs, vitals, "pho_bo", now);
  assert.equal(res.ok, true);
  assert.equal(res.spent, 35000);
  assert.equal(res.vnd, 15000);
  assert.equal(vitals.hp, 85);
  assert.equal(vitals.stamina, 70);

  const tea = E.buyFood(gs, vitals, "tra_da", now);
  assert.equal(tea.ok, true);
  assert.equal(tea.spent, 0);
  assert.equal(vitals.stamina, 95);
}

// 3. Vehicle repair & repaint
{
  const gs = GS.store(mem());
  E.earnVnd(gs, 50000, "bonus", now);
  const vh = createVehicleHealth("scooter", 100);
  vh.hp = 12;
  vh.stage = DMG_STAGE.FIRE;
  vh.dents = { parts: { wheel_f: 2 }, flat: { f: true } };
  vh.burnTimer = 2.1;
  const car = { paint: "#111111", st: { health: vh, dyn: { stalledUntil: 9999 } } };

  const rep = E.repairVehicle(gs, car, now);
  assert.equal(rep.ok, true);
  assert.equal(rep.spent, 30000);
  assert.equal(vh.hp, 100);
  assert.equal(vh.stage, DMG_STAGE.OK);
  assert.equal(vh.dents, null);
  assert.equal(vh.burnTimer, 0);
  assert.equal(car.st.dyn.stalledUntil, 0);

  const paint = E.repaintVehicle(gs, car, "#c0392b", now);
  assert.equal(paint.ok, true);
  assert.equal(paint.spent, 20000);
  assert.equal(car.paint, "#c0392b");
  assert.equal(E.walletOf(gs.get()), 50000);
}

// 4. Wardrobe unlocks (idempotent when already owned)
{
  const gs = GS.store(mem());
  E.earnVnd(gs, 100000, "job", now);
  const first = E.buyWardrobeItem(gs, "aodai", now);
  assert.equal(first.ok, true);
  assert.equal(first.alreadyOwned, false);
  assert.equal(first.spent, 60000);
  assert.ok(E.hasWardrobeItem(gs.get(), "aodai"));

  const second = E.buyWardrobeItem(gs, "aodai", now);
  assert.equal(second.ok, true);
  assert.equal(second.alreadyOwned, true);
  assert.equal(second.spent, 0);
  assert.equal(E.walletOf(gs.get()), 90000);
}

{ // the three shops open and show the wallet
  const gs = GS.store(mem()), html = [], S = { gs, save: gs.get(), dialog: (h) => { html.push(h); return { querySelectorAll: () => [], querySelector: () => null }; } };
  E.openFoodShopDialog(S, { vitals: { hp: 100 } }); E.openRepairShopDialog(S, { car: { health: createVehicleHealth() } }); E.openTailorShopDialog(S);
  assert.equal(html.length, 3); for (const h of html) assert.match(h, /gm-muted.*<b>/);
}

console.log("economy ok");
