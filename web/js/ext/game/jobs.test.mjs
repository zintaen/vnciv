// Unit tests for 3 Vietnamese mini-jobs (xe_om, food_delivery, xichlo_tour).
// Run: node web/js/ext/game/jobs.test.mjs
import assert from "node:assert/strict";
import * as GS from "../../core/gamestate.js";
import * as J from "./jobs.js";

const mem = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};

const mockScene = {
  roads: [
    [2, 0, 0, 40, 0, 80, 0],
    [2, 80, 0, 80, 70, 0, 70],
  ],
  landmarks: [
    { name: "Chợ Bến Thành", x: 80, y: 0 },
    { name: "Hồ Gươm", x: 80, y: 70 },
    { name: "Phố cổ", x: 0, y: 70 },
  ],
};

// 1. Xe ôm công nghệ: requires 2-wheeler, mounts seat2 passenger, pays 25,000-45,000 VNĐ
{
  const gs = GS.store(mem());
  const emitted = [];
  const mgr = J.createJobManager({ gs, onEvent: (e) => emitted.push(e) });
  const offer = J.buildJobOffer("xe_om", { C: mockScene, cityId: "hcm", px: 0, py: 0, now: 1000, seed: "xeom1" });
  assert.ok(offer.rewardVnd >= 25000 && offer.rewardVnd <= 45000);
  assert.deepEqual(offer.requireVehicle, ["scooter", "underbone"]);

  mgr.accept(offer, { px: 10, py: 10, vehKind: "sedan", now: 1000 });
  assert.equal(mgr.getState().phase, "pickup");

  // Reaching pickup in sedan does NOT mount passenger
  mgr.step({ px: offer.pickup.x, py: offer.pickup.y, vehKind: "sedan", now: 2000 });
  assert.equal(mgr.getState().phase, "pickup");

  // Reaching pickup on scooter mounts pillion passenger onto seat2
  const evPickup = mgr.step({ px: offer.pickup.x, py: offer.pickup.y, vehKind: "scooter", now: 3000 });
  assert.equal(mgr.getState().phase, "active");
  assert.equal(mgr.getState().passengerMounted, true);
  assert.ok(evPickup.some((e) => e.type === "mount_passenger" && e.seat === "seat2"));

  // Reaching dropoff <= 4.5m completes job and pays VNĐ
  const evDone = mgr.step({ px: offer.dropoff.x + 3.0, py: offer.dropoff.y, vehKind: "scooter", now: 15000 });
  assert.equal(mgr.getState().phase, "done");
  assert.equal(mgr.getState().passengerMounted, false);
  assert.ok(evDone.some((e) => e.type === "dismount_passenger"));
  assert.ok(evDone.some((e) => e.type === "job_done" && e.rewardVnd === offer.rewardVnd));
  assert.equal(gs.get().vnd, GS.DEFAULT_VND + offer.rewardVnd);
  assert.equal(gs.get().questProgress["job:xe_om"], 1);
}

// 2. Food delivery: timed 75-110s, quality drop on hard brake (>6.5 m/s^2) & bumps, timeout fails
{
  const gs = GS.store(mem());
  const mgr = J.createJobManager({ gs });
  const offer = J.buildJobOffer("food_delivery", { C: mockScene, cityId: "hn", px: 0, py: 0, now: 1000, seed: "food1" });
  assert.ok(offer.durationMs >= 75000 && offer.durationMs <= 110000);

  // Start right at pickup so it enters active immediately
  mgr.accept(offer, { px: offer.pickup.x, py: offer.pickup.y, vehKind: "underbone", now: 1000 });
  assert.equal(mgr.getState().phase, "active");
  assert.equal(mgr.getState().quality, 100);

  // Hard brake + bump reduce quality
  const evQ1 = mgr.step({
    px: offer.pickup.x + 15,
    py: offer.pickup.y,
    vehKind: "underbone",
    decel: 8.2,
    events: [{ type: "bump", speed: 6 }],
    now: 5000,
  });
  assert.ok(evQ1.some((e) => e.type === "quality_drop"));
  const qAfter = mgr.getState().quality;
  assert.ok(qAfter < 100 && qAfter >= 70);

  // Cooldown prevents instant repeat brake penalty within 1.2s
  mgr.step({ px: offer.pickup.x + 20, py: offer.pickup.y, vehKind: "underbone", decel: 9.0, now: 5500 });
  assert.equal(mgr.getState().quality, qAfter);

  const expectedPay = J.computeFoodPayout(offer.baseRewardVnd, qAfter);
  const evDone = mgr.step({ px: offer.dropoff.x, py: offer.dropoff.y, vehKind: "underbone", now: 30000 });
  assert.equal(mgr.getState().phase, "done");
  assert.equal(evDone.find((e) => e.type === "job_done").rewardVnd, expectedPay);
  assert.equal(gs.get().vnd, GS.DEFAULT_VND + expectedPay);

  // Timeout check
  const offer2 = J.buildJobOffer("food_delivery", { C: mockScene, cityId: "hn", px: 0, py: 0, now: 50000, seed: "food2" });
  mgr.accept(offer2, { px: offer2.pickup.x, py: offer2.pickup.y, vehKind: "bicycle", now: 50000 });
  const evFail = mgr.step({ px: 10, py: 10, vehKind: "bicycle", now: 50000 + offer2.durationMs + 1 });
  assert.equal(mgr.getState().phase, "fail");
  assert.ok(evFail.some((e) => e.type === "job_fail" && e.reason === "timeout"));
}

// 3. Xích lô du lịch: sightseeing waypoint loop on xichlo, pays 40,000-70,000 VNĐ
{
  const gs = GS.store(mem());
  const mgr = J.createJobManager({ gs });
  const offer = J.buildJobOffer("xichlo_tour", { C: mockScene, cityId: "hue", px: 0, py: 0, now: 1000, seed: "xl1" });
  assert.ok(offer.rewardVnd >= 40000 && offer.rewardVnd <= 70000);
  assert.equal(offer.waypoints.length, 3);
  assert.equal(offer.spawnVehicle, "xichlo");

  mgr.accept(offer, { px: offer.pickup.x, py: offer.pickup.y, vehKind: "xichlo", now: 1000 });
  assert.equal(mgr.getState().phase, "active");
  assert.equal(mgr.getState().passengerMounted, true);

  for (let i = 0; i < offer.waypoints.length; i++) {
    const wp = offer.waypoints[i];
    const evWp = mgr.step({ px: wp.x, py: wp.y, vehKind: "xichlo", now: 5000 + i * 5000 });
    assert.ok(evWp.some((e) => e.type === "waypoint" && e.wpIdx === i + 1));
  }
  const evDone = mgr.step({ px: offer.dropoff.x, py: offer.dropoff.y, vehKind: "xichlo", now: 30000 });
  assert.equal(mgr.getState().phase, "done");
  assert.equal(gs.get().vnd, GS.DEFAULT_VND + offer.rewardVnd);
}

// 3b. only the food job has a time limit (owner 2026-12-23): the others run as long as the ride takes, and show no timer
for (const [kind, vehKind] of [["xe_om", "underbone"], ["xichlo_tour", "xichlo"]]) {
  const mgr = J.createJobManager({}), offer = J.buildJobOffer(kind, { C: mockScene, px: 0, py: 0, now: 1000 });
  assert.ok(!("deadlineMs" in offer) && !("durationMs" in offer), kind);
  mgr.accept(offer, { px: offer.pickup.x, py: offer.pickup.y, vehKind, now: 1000 });
  mgr.step({ px: 500, py: 500, vehKind, now: 1000 + 86400000 });
  assert.equal(mgr.getState().phase, "active", `${kind} a day later`);
  assert.equal(J.formatJobStatus(mgr.getState(), 0, 0, 1000 + 86400000).remainingS, null);
}

// 4. formatVnd re-export for features/jobs.js
assert.equal(typeof J.formatVnd, "function");
assert.match(J.formatVnd(45000), /45[.,]000 VNĐ/);

// 5. a landmark off the road (a tower in its lake, a hall inside its walls): the stop is on the nearest road, under its name
{
  const C = { roads: [[2, 0, 0, 400, 0]], landmarks: [{ name: "Tháp Rùa", x: 120, y: 90 }] };
  assert.deepEqual(J.atRoad(C, 120, 90), { x: 120, y: 0 });
  assert.deepEqual(J.atRoad(null, 3, 4), { x: 3, y: 4 });
  for (const kind of J.JOB_KINDS) {
    const o = J.buildJobOffer(kind, { C, px: 10, py: 2, now: 0 });
    for (const p of [o.pickup, o.dropoff, ...(o.waypoints || [])]) assert.equal(p.y, 0, `${kind}: ${p.label} on the road`);
  }
  assert.equal(J.buildJobOffer("xe_om", { C, px: 10, py: 2 }).dropoff.label, "Tháp Rùa");
}

console.log("jobs ok");
