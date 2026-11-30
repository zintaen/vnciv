// node web/js/ext/sacred/sacred.test.mjs: the plan rules of ext/sacred (plan.js) and the invariants of sacred.json /
// sacred_rivers.json that the wiring relies on.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { decodePath, bbox, riverClasses, riverLoader, vnDate, lunarOf, solarOf, ruleOn, crowdLevel, inHours, lightCycle, lightOn,
  lightColour, beamUnits, SPRITES, KIT, nightTouch, snowShown, inSeason } from "./plan.js";

const DATA = new URL("../../../data/", import.meta.url);
const load = (f) => (existsSync(new URL(f, DATA)) ? JSON.parse(readFileSync(new URL(f, DATA), "utf8")) : null);

// --- paths
const p = decodePath([3, 9, 4, 1, 2, 0, -1, -1], 2); // skip a name index and one more, q = 2
assert.deepEqual([...p], [2, 0.5, 3, 0.5, 2.5, 0]);
assert.deepEqual(bbox(p), [2, 0, 3, 0.5]);
assert.deepEqual(riverClasses({ river: 4, canal: 10, stream: 18 }, 12), ["river", "canal"]);

// --- calendar
const T = (y, m, d, h = 9) => Date.UTC(y, m - 1, d) + (h - 7) * 3600e3; // Vietnam local
assert.deepEqual(vnDate(T(2026, 2, 17, 23.5)), { y: 2026, m: 2, d: 17, wd: 2, h: 23.5 });
assert.ok(inHours([22, 4], 23) && inHours([22, 4], 3) && !inHours([22, 4], 12) && inHours(null, 9));
const S = load("sacred.json");
if (S) {
  const tab = S.calendar.lunar_months;
  const culture = load("game/culture.json");
  // the lunar table agrees with culture.json's solar dates (built from the same year codes): Lễ hội Đống Đa = 5/1
  const dd = culture?.festivals.find((f) => f.cal === "lunar" && f.solar?.["2026"]);
  if (dd) assert.equal(solarOf(2026, dd.month, dd.day, tab), dd.solar["2026"]);
  const tet = solarOf(2026, 1, 1, tab);
  const [ty, tm, td] = tet.split("-").map(Number);
  assert.deepEqual(lunarOf(T(ty, tm, td), tab), { year: 2026, month: 1, day: 1, leap: false });
  assert.equal(lunarOf(T(ty, tm, td - 1), tab).year, 2025); // the day before Tết is still last lunar year
  const ram = solarOf(2026, 1, 15, tab).split("-").map(Number);
  const rule = { cal: "lunar", days: [1, 15], types: ["chua"], level: 3 };
  assert.ok(ruleOn(rule, T(...ram), tab) && !ruleOn(rule, T(ram[0], ram[1], ram[2] + 1), tab));
  assert.equal(crowdLevel("chua", T(...ram), [rule], tab), 3);
  assert.equal(crowdLevel("dinh", T(...ram), [rule], tab), 1);
  assert.ok(ruleOn({ cal: "weekly", weekdays: [0], hours: [5, 8] }, T(2026, 11, 29, 6), tab)); // a Sunday morning
  assert.equal(nightTouch("nha_tho", T(2026, 12, 24, 20), tab), "christmas");
  assert.equal(nightTouch("chua", T(...ram, 20), tab), "lanterns");
  assert.equal(nightTouch("chua", T(...ram, 12), tab), null);

  // --- sacred.json invariants
  const poi = load("poi.json");
  assert.equal(S.worship.type.length, poi.points.worship.length, "worship types line up with poi.json");
  assert.ok(S.worship.type.every((k) => k >= 0 && k < S.worship.types.length));
  for (const t of S.worship.types) assert.ok(SPRITES[t] && KIT[t], `sprite + kit plan for ${t}`);
  for (const k of ["lights", "waterfalls", "cemeteries", "tombs", "cham_towers", "flag_towers", "islands", "ranges"]) {
    assert.ok(S.rules[k] || S.rules[k.replace(/s$/, "")], `rule for ${k}`);
    assert.equal(S.counts[k], S[k].length);
    for (const r of S[k]) assert.ok(r[0] >= 0 && r[1] >= 0 && r[0] < 11335 && r[1] < 8800, `${k} on the map`);
  }
  assert.ok(S.flag_towers.some((r) => r[2] === "Cột cờ Lũng Cú"));
  assert.ok(S.tombs.some((r) => r[2] === "Lăng Tự Đức" && r[4] === 1));
  for (const l of S.lights.filter((r) => r[4])) {
    const c = lightCycle({ char: l[4], group: l[5], period: l[7], sequence: l[10] });
    const P = c.reduce((s, [, d]) => s + d, 0);
    if (l[7] && !l[10] && !/^(F|Q|VQ)$/.test(l[4])) assert.ok(Math.abs(P - l[7]) < 1e-9 || P > l[7], `period of ${l[2]}`);
  }
  for (const f of S.ferries) assert.ok(["pha", "tau", "do", "ferry"].includes(f[1]) && f[2].length >= 4);
}

// --- lights
assert.deepEqual(lightCycle({ char: "Fl", group: "2", period: 4 }), [[true, 0.5], [false, 1], [true, 0.5], [false, 2]]);
assert.deepEqual(lightCycle({ sequence: "0.5+(1.5),0.5+(5.5)" }), [[true, 0.5], [false, 1.5], [true, 0.5], [false, 5.5]]);
const kg = lightCycle({ char: "Fl", group: "3+1", period: 20 }); // Kê Gà: Fl(3+1) W 20s
assert.equal(kg.filter(([on]) => on).length, 4);
assert.equal(kg.reduce((s, [, d]) => s + d, 0), 20);
const oc = lightCycle({ char: "Oc", period: 6 });
assert.ok(!oc[0][0] && oc.at(-1)[0]); // occulting: mostly on
assert.ok(lightOn([[true, 0.5], [false, 1.5]], 0.2) && !lightOn([[true, 0.5], [false, 1.5]], 1) && lightOn([[true, 0.5], [false, 1.5]], 2.1));
assert.equal(lightColour("red"), "#ff5a4a");
assert.ok(beamUnits(25) <= 60 && beamUnits(null) >= 4);

// --- riverLoader: a part is fetched once, only when its class is first drawn
{
  const fetched = [], loaded = [];
  const get = riverLoader({ rpx: { river: 4, canal: 10, stream: 18 }, lines: { river: [[0, 1, 1]] },
    parts: { canal: "c.json", stream: "s.json" } }, (f) => { fetched.push(f); return Promise.resolve({ lines: [[-1, 2, 2]] }); },
  (c) => loaded.push(c));
  assert.deepEqual(Object.keys(get(5)), ["river"]);
  assert.deepEqual(fetched, []);
  assert.deepEqual(Object.keys(get(12)), ["river"]); // canal requested, not yet here
  get(12);
  assert.deepEqual(fetched, ["c.json"]);
  await Promise.resolve();
  assert.deepEqual(loaded, ["canal"]);
  assert.deepEqual(Object.keys(get(12)), ["river", "canal"]);
  let tries = 0;
  const bad = riverLoader({ rpx: { canal: 10 }, lines: {}, parts: { canal: "c.json" } }, () => (tries++, Promise.reject(new Error("offline"))));
  bad(12); await Promise.resolve(); await Promise.resolve(); bad(12);
  assert.equal(tries, 2); // retried after a failure
}

// --- sacred_rivers.json (+ its parts) invariants
const R = load("sacred_rivers.json");
if (R) {
  assert.deepEqual(Object.keys(R.lines), ["river"]);
  for (const [c, f] of Object.entries(R.parts)) {
    const part = load(f);
    assert.ok(part && part.class === c && part.sources.length && part.count === part.lines.length, f);
    R.lines[c] = part.lines;
  }
  for (const c of R.classes) {
    assert.equal(R.counts[c], R.lines[c].length);
    for (const l of R.lines[c].slice(0, 500)) {
      assert.ok(l[0] >= -1 && l[0] < R.names.length);
      const q = decodePath(l, 1);
      assert.ok(q.length >= 4 && q[0] >= 0 && q[0] <= 11335 && q[1] >= 0 && q[1] <= 8800);
    }
  }
  assert.ok(R.names.includes("Sông Hồng") || R.names.includes("Sông Hồng (Red River)"));
}
// --- sacred_quotes.json: every crowd rule names known types and works with ruleOn
assert.ok(ruleOn({ cal: "solar", range: ["12-30", "01-02"] }, Date.UTC(2027, 0, 1, 3), {}));
assert.ok(!ruleOn({ cal: "solar", range: ["09-25", "10-25"] }, Date.UTC(2026, 9, 26, 3), {}));
const season = { months: [11, 12, 1, 2, 3], max_temp_c: 0 };
assert.ok(snowShown(season, 1, -1) && !snowShown(season, 1, 3) && !snowShown(season, 6, -1) && !snowShown(season, 1, null));
const Qd = load("sacred_quotes.json");
if (Qd && S) {
  const tab = S.calendar.lunar_months;
  for (const r of Qd.crowd) {
    assert.ok(r.types.every((t) => S.worship.types.includes(t)), `types of ${r.id}`);
    assert.ok(["lunar", "solar", "weekly", "daily"].includes(r.cal) && r.level >= 1 && r.level <= 3 && r.quote && r.source);
  }
  const vesak = Qd.crowd.find((r) => r.id === "phat_dan");
  const [vy, vm, vd] = solarOf(2026, 4, 15, tab).split("-").map(Number);
  assert.equal(crowdLevel("chua", T(vy, vm, vd, 10), [vesak], tab), 3);
  assert.equal(crowdLevel("nha_tho", T(2026, 11, 29, 9), Qd.crowd, tab), 3); // a Sunday morning
  for (const k of ["clouds", "snow", "beaches", "place_crowd"]) for (const r of Qd[k]) assert.ok(r.x > 0 && r.y > 0 && r.x < 11335 && r.y < 8800, `${k} ${r.id}`);
  assert.ok(Qd.beaches.every((b) => inSeason(b.months, b.months[0])));
}
console.log("sacred: ok");

// --- clockTable: core/clock's lunar months equal sacred.json's published table (the wiring reads core/clock only)
{
  const { clockTable } = await import("./plan.js");
  const { lunarToSolar } = await import("../../core/clock.js");
  const S = load("sacred.json");
  if (S) for (const y of Object.keys(S.calendar.lunar_months).map(Number).slice(1)) {
    assert.deepEqual(clockTable(y, lunarToSolar)[y], S.calendar.lunar_months[y].map((r) => [r[0], r[1] ? 1 : 0, r[2], r[3]]), `lunar year ${y}`);
  }
}
console.log("sacred clockTable ok");
