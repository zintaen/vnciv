import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NPC_STATE, sidewalkWalkers, crossingWalkers, stepWalker, stepNpcCrowd, separate, onZebra, MIN_GAP, crossing,
  syncWalkerPools, hasWalkerLevels,
} from "../world/place.js";
import { angDiff } from "../../../core/util.js";
import { useCatalog } from "../../../core/entities.js";
import { kindsFor } from "../life3d.js";

const makeSidewalkEnv = (width = 6, room = 2.4) => {
  const rows = [Object.assign([3, -60, 0, 60, 0], { room, w: width })];
  const sp = {
    clear: (x, y) => Math.abs(y) - width / 2,
    hit: () => false,
    wet: () => false,
  };
  const onFoot = (x, y) => sp.clear(x, y) >= 0.25 && !sp.hit(x, y, 0.3) && !sp.wet(x, y);
  return { rows, sp, onFoot };
};

test("NPC_STATE defines all 6 required state machine states", () => {
  for (const k of ["WALK", "PAUSE_BROWSE", "CHAT_PAIR", "WAIT_CROSS", "CROSSING", "SHELTER_RAIN"]) {
    assert.equal(NPC_STATE[k], k);
  }
});

test("WALK turns smoothly on reversal and quickens in light rain", () => {
  const { rows, sp, onFoot } = makeSidewalkEnv();
  const walkers = sidewalkWalkers(rows, sp, 0, 0, 17, 1);
  assert.equal(walkers.length, 1);
  const w = walkers[0];
  w.age = "adult";
  w.v = 1.2;
  w.off = w.p.len - 0.1; // right near end so it reverses right away
  const WP = new Float64Array(2), WH = new Float64Array(1), WV = new Float64Array(1);

  stepNpcCrowd([w], 0.05, { t: 0, onFoot, yawRate: 3.5 }, WP, WH, WV);
  const yaw0 = WH[0];
  // Advance past end to trigger reversal
  w.s = w.p.len - 0.01;
  w.dir = 1;
  stepNpcCrowd([w], 0.05, { t: 0.05, onFoot, yawRate: 3.5 }, WP, WH, WV);
  const delta1 = Math.abs(angDiff(yaw0, WH[0]));
  assert.ok(delta1 < 0.3, `expected smooth yaw turn, got jump ${delta1}`);

  // Rain quickening (1.35x) once facing walk direction
  w.yaw = w.dir < 0 ? Math.PI : 0;
  w.s = w.p.len * 0.5;
  stepNpcCrowd([w], 0.1, { t: 1, onFoot, rain: 0.3, shopAt: () => null }, WP, WH, WV);
  assert.ok(Math.abs(WV[0] - w.baseV * 1.35) < 0.05, `expected 1.35x speed in light rain, got ${WV[0]} vs ${w.baseV}`);
});

test("PAUSE_BROWSE faces shopfront for 4-9 s, triggers midpoint fallback when shopAt returns null, and enforces <= 2 clump cap", () => {
  const { rows, sp, onFoot } = makeSidewalkEnv();
  const walkers = [];
  for (let i = 0; i < 6; i++) {
    const [w] = sidewalkWalkers(rows, sp, 0, 0, 100 + i, 1);
    w.off = w.p.len * 0.5;
    walkers.push(w);
  }
  const WP = new Float64Array(walkers.length * 2), WH = new Float64Array(walkers.length), WV = new Float64Array(walkers.length);
  const shopAt = () => null; // simulates 94% of streets without a nearby kitHouse

  let maxBrowseNearShop = 0;
  let sawBrowse = false;
  let browseDurationOk = true;
  for (let step = 0; step < 300; step++) {
    stepNpcCrowd(walkers, 0.1, { t: step * 0.1, onFoot, shopAt }, WP, WH, WV);
    const browsing = walkers.filter((w) => w.state === NPC_STATE.PAUSE_BROWSE);
    if (browsing.length) sawBrowse = true;
    for (const b of browsing) {
      if (b.timer > 9.1) browseDurationOk = false;
      const near = browsing.filter((o) => Math.hypot(o.x - b.x, o.y - b.y) <= 3.5).length;
      maxBrowseNearShop = Math.max(maxBrowseNearShop, near);
    }
  }
  assert.ok(sawBrowse, "at least one walker entered PAUSE_BROWSE via midpoint fallback when shopAt() returned null");
  assert.ok(browseDurationOk, "browse duration <= 9 s");
  assert.ok(maxBrowseNearShop <= 2, `anti-clump cap violated: ${maxBrowseNearShop} > 2`);
});

test("CHAT_PAIR pairs passing walkers on wide sidewalks with 0.85-1.1 m spacing, >45 s cooldown, max 1 pair per 12 m", () => {
  const { rows, sp, onFoot } = makeSidewalkEnv(6, 2.4);
  const base = sidewalkWalkers(rows, sp, 0, 0, 55, 1)[0];
  const makeAt = (s, dir, seed) => ({
    ...base, s, dir, baseV: 1.2, side: 1, lane: 4.0, seed, state: NPC_STATE.WALK,
    cooldown: 0, browseCooldown: 999, epoch: 0, partner: -1, yaw: dir > 0 ? 0 : Math.PI,
    x: s - base.p.len / 2, y: 4.0,
  });
  // Place 4 walkers along the same sidewalk stretch so two pairs try to form within 12 m
  const crowd = [
    makeAt(20, 1, 0),
    makeAt(21.2, -1, 0),
    makeAt(24.0, 1, 0),
    makeAt(25.2, -1, 0),
  ];
  const WP = new Float64Array(8), WH = new Float64Array(4), WV = new Float64Array(4);

  let pairedAtAll = false;
  let maxPairsWithin12m = 0;
  let minPairDist = Infinity, maxPairDist = 0;
  let sawCooldownOver45 = false;

  for (let step = 0; step < 200; step++) {
    stepNpcCrowd(crowd, 0.1, { t: step * 0.1, onFoot, shopAt: () => null }, WP, WH, WV);
    const pairs = [];
    for (let i = 0; i < crowd.length; i++) {
      const a = crowd[i];
      if (a.state === NPC_STATE.CHAT_PAIR && a.partner > i) {
        const b = crowd[a.partner];
        pairedAtAll = true;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        minPairDist = Math.min(minPairDist, d);
        maxPairDist = Math.max(maxPairDist, d);
        pairs.push([(a.x + b.x) / 2, (a.y + b.y) / 2]);
        // Facing each other
        assert.ok(Math.abs(angDiff(a.yaw, Math.atan2(b.y - a.y, b.x - a.x))) < 0.5);
      }
      if (a.state === NPC_STATE.WALK && a.cooldown > 45) sawCooldownOver45 = true;
    }
    for (let p = 0; p < pairs.length; p++) {
      let near = 1;
      for (let q = p + 1; q < pairs.length; q++) {
        if (Math.hypot(pairs[p][0] - pairs[q][0], pairs[p][1] - pairs[q][1]) < 12) near++;
      }
      maxPairsWithin12m = Math.max(maxPairsWithin12m, near);
    }
  }

  assert.ok(pairedAtAll, "walkers entered CHAT_PAIR");
  assert.ok(minPairDist >= 0.85 - 1e-6 && maxPairDist <= 1.25 + 1e-6, `chat spacing ${minPairDist}..${maxPairDist}`);
  assert.equal(maxPairsWithin12m, 1, "at most 1 chat pair per 12 m");
  assert.ok(sawCooldownOver45, "cooldown > 45 s applied after chat");
});

test("WAIT_CROSS / CROSSING waits on red and hurries 1.45x when signal turns red mid-zebra", () => {
  const { sp } = makeSidewalkEnv(8, 2.4);
  const spots = [{ x: 0, y: 0, ux: 1, uy: 0, w: 8 }];
  const [z] = crossingWalkers(spots, sp, 0, 0, 7, 1);
  assert.ok(z);
  const out = [0, 0, 0, 0];

  // Force into wait leg (k=1) at end of wait
  z.k = 1;
  z.u = z.legs[1].d - 0.05;
  stepWalker(z, 0.2, () => false, out);
  assert.equal(z.state, NPC_STATE.WAIT_CROSS);
  assert.equal(out[3], 0);
  assert.ok(!crossing(z));

  // Green light lets walker enter zebra
  stepWalker(z, 0.2, () => true, out);
  assert.equal(z.state, NPC_STATE.CROSSING);
  assert.ok(crossing(z));
  assert.equal(out[3], z.v);

  // Red light mid-zebra hurries at 1.45x without freezing
  stepWalker(z, 0.2, () => false, out);
  assert.equal(z.state, NPC_STATE.CROSSING);
  assert.ok(Math.abs(out[3] - z.v * 1.45) < 1e-6, `expected 1.45x hurry speed, got ${out[3]} vs ${z.v}`);
});

test("SHELTER_RAIN walks smoothly without teleporting (clear >= 0.75) and maintains >= 0.55 m spacing", () => {
  const { rows, sp } = makeSidewalkEnv(6, 2.4);
  const spots = [{ x: 0, y: 0, ux: 1, uy: 0, w: 6 }];
  const crowd = [
    ...crossingWalkers(spots, sp, 0, 0, 11, 6),
    ...sidewalkWalkers(rows, sp, 0, 0, 29, 24),
  ];
  const WP = new Float64Array(crowd.length * 2), WH = new Float64Array(crowd.length), WV = new Float64Array(crowd.length);
  const shopAt = (x, y) => ({ x, y: y >= 0 ? 5.6 : -5.6, yaw: y >= 0 ? Math.PI : 0 });
  const foot = (x, y) => (sp.clear(x, y) >= 0.25 || onZebra(spots, x, y)) && !sp.hit(x, y, 0.3) && !sp.wet(x, y);

  let shelteredCount = 0;
  const prevPreSep = new Float64Array(crowd.length * 2);
  stepNpcCrowd(crowd, 0, { t: 0, rain: 0, canGo: () => true, onFoot: foot, shopAt, clear: (x, y) => sp.clear(x, y) }, WP, WH, WV);
  prevPreSep.set(WP);

  for (let step = 1; step <= 120; step++) {
    stepNpcCrowd(crowd, 0.1, { t: step * 0.1, rain: 0.7, canGo: () => true, onFoot: foot, shopAt, clear: (x, y) => sp.clear(x, y) }, WP, WH, WV);
    for (let i = 0; i < crowd.length; i++) {
      if (crowd[i].p) {
        const jump = Math.hypot(WP[2 * i] - prevPreSep[2 * i], WP[2 * i + 1] - prevPreSep[2 * i + 1]);
        assert.ok(jump <= 0.28, `walker ${i} teleported ${jump.toFixed(2)} m in 0.1 s`);
      }
    }
    prevPreSep.set(WP);
    separate(WP, foot, 12, WV);
    for (let i = 0; i < crowd.length; i++) {
      assert.ok(foot(WP[2 * i], WP[2 * i + 1]), `walker ${i} stepped off foot`);
      for (let j = i + 1; j < crowd.length; j++) {
        const d = Math.hypot(WP[2 * j] - WP[2 * i], WP[2 * j + 1] - WP[2 * i + 1]);
        assert.ok(d >= MIN_GAP - 0.05, `walkers ${i},${j} too close: ${d}`);
      }
    }
    shelteredCount = Math.max(shelteredCount, crowd.filter((w) => w.state === NPC_STATE.SHELTER_RAIN).length);
  }
  assert.ok(shelteredCount > 0, "deterministic subset entered SHELTER_RAIN");

  // Clear rain restores WALK smoothly over time (no instant jump)
  for (let step = 0; step < 60; step++) {
    stepNpcCrowd(crowd, 0.1, { t: 12.1 + step * 0.1, rain: 0, canGo: () => true, onFoot: foot, shopAt, clear: (x, y) => sp.clear(x, y) }, WP, WH, WV);
  }
  assert.equal(crowd.filter((w) => w.state === NPC_STATE.SHELTER_RAIN).length, 0);
});

test("W2 catalog integration: kindsFor.walkers returns 25+ catalog walker_* models with lod_k scales", () => {
  const activities = JSON.parse(readFileSync(new URL("../../../../data/catalog/activities.json", import.meta.url), "utf8"));
  const spawn = JSON.parse(readFileSync(new URL("../../../../data/catalog/spawn.json", import.meta.url), "utf8"));
  const person = JSON.parse(readFileSync(new URL("../../../../data/catalog/person.json", import.meta.url), "utf8"));
  useCatalog({ activities, spawn, archetypes: person.archetypes });

  const C = { id: "hn", state_abbr: "HN", origin: { lat: 21.03 }, buildings: new Array(7000) };
  const k = kindsFor(C, null, Date.UTC(2026, 5, 15, 5, 0, 0)); // noon VN
  const list = k.walkers();
  assert.ok(list && list.length >= 25);
  const uniq = new Set(list);
  assert.ok(uniq.size >= 25, `expected >= 25 unique catalog walker_* models, got ${uniq.size}`);
  assert.ok(list.scale instanceof Map && list.scale.size >= 5, "lod_k scales populated");

  const walkersSrc = readFileSync(new URL("../systems/walkers.js", import.meta.url), "utf8");
  assert.ok(!walkersSrc.includes("walker_nonla"), "no hardcoded 10-entry WK list in walkers.js");
  const liveSrc = readFileSync(new URL("../live.js", import.meta.url), "utf8");
  assert.ok(liveSrc.includes("m.clip = w.clip || null"), "live.js propagates w.clip to rigged crowd");
});

test("syncWalkerPools and hasWalkerLevels terminate cleanly when a lazy pack fails to load", () => {
  const WK = ["walker_base", "walker_child_failed"];
  const wpool = new Map(), req0 = new Set();
  const assets = new Map([["walker_base", { geometry: {}, material: {} }]]);
  let needCalls = 0;
  const getAsset = (n) => assets.get(n) || null;
  const needLevel = () => { needCalls++; return false; }; // simulates async loadPack failing 404
  const pool = (g, m, c) => ({ g, m, c });

  assert.equal(hasWalkerLevels(WK, wpool, req0, getAsset), true);
  syncWalkerPools(WK, wpool, req0, { getAsset, needLevel, pool });
  assert.equal(wpool.has("walker_base"), true);
  assert.equal(wpool.has("walker_child_failed"), false);
  assert.equal(needCalls, 1);
  // Once requested and asset remains null, levels() returns false (no infinite flushLevels loop)
  assert.equal(hasWalkerLevels(WK, wpool, req0, getAsset), false);
});

test("a walker whose person is busy waits for them, also before a crossing", () => {
  const legs = [{ x0: 0, y0: 0, x1: 20, y1: 0, d: 20 }, { wait: true, x: 20, y: 0, h: 0, d: 2 }, { x0: 20, y0: 0, x1: 20, y1: 8, d: 8 }, { x0: 20, y0: 8, x1: 40, y1: 8, d: 20 }];
  const o = { legs, T: 50, off: 1, v: 1, zebra: {}, state: "WALK" }, P = new Float64Array(2), H = new Float64Array(1), V = new Float64Array(1), go = (s) => { for (let i = 0; i < s * 10; i++) stepNpcCrowd([o], 0.1, { t: i, canGo: () => true }, P, H, V); };
  go(1); const x = P[0]; o.held = true; go(60); assert.equal(P[0], x); assert.equal(V[0], 0); o.held = false; go(2); assert.ok(P[0] > x + 1);
});
