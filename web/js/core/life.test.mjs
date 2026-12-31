// node web/js/core/life.test.mjs — daily life: schedule determinism, regional mixes, no-overlap invariants.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dayOf, moodOf, regionOf, vehRegionAt, levelOf, ACT, ACTS, planPlace, sceneAt, strollAt, memberAt, BODY, formOf, PLACE_R, memberKind, propsOf } from "./life.js";
import { stepRound } from "../ext/game/world/place.js";
import { useCatalog, query as kindsFor, pick as pickKind, registerArchetypes, visualOf } from "./entities.js";

const data = (f) => JSON.parse(readFileSync(new URL(`../../data/${f}`, import.meta.url)));
useCatalog({ activities: data("catalog/activities.json"), spawn: data("catalog/spawn.json") });
for (const d of ["person", "prop", "animal"]) registerArchetypes(data(`catalog/${d}.json`).archetypes); // (divassets' catalog)
const VM = data("vehmix.json"), S = data("seasons.json");
const at = (iso) => Date.parse(`${iso}+07:00`);
const calm = moodOf(null);
const lv = (id, iso, mood = calm, p = {}) => levelOf(ACT[id], dayOf(at(iso)), mood, p);

// --- the day ---------------------------------------------------------------------------------------------------------------
const tue = "2026-12-01T05:45:00"; // a Tuesday; lunar 10/22
assert.equal(dayOf(at(tue)).wd, 2);
assert.equal(dayOf(at("2026-02-17T09:00:00")).tet, true, "mùng 1 Tết 2026");
assert.equal(dayOf(at("2026-02-10T09:00:00")).tetRun, true, "lunar 12/23: flower markets");
assert.equal(dayOf(at("2026-09-25T19:00:00")).trungThu, true, "lunar 8/15 2026");
assert.ok(dayOf(at("2026-03-03T09:00:00"), S).ram, "rằm tháng Giêng 2026");

// --- schedules ----------------------------------------------------------------------------------------------------------------
assert.ok(lv("taichi", tue) > 0.9 && lv("taichi", "2026-12-01T12:00:00") === 0, "dawn exercise only at dawn");
assert.ok(lv("breakfast", "2026-12-01T07:00:00") === 1 && lv("streetfood", "2026-12-01T07:00:00") === 0);
assert.ok(lv("lunch", "2026-12-01T12:00:00") === 1 && lv("lunch", "2026-12-05T12:00:00") === 0, "office lunch on weekdays only");
assert.ok(lv("nap", "2026-12-01T12:45:00") === 1 && lv("coffee", "2026-12-01T15:30:00") > 0.7);
assert.ok(lv("dance", "2026-12-01T19:30:00") > 0.9 && lv("streetfood", "2026-12-01T20:00:00") === 1 && lv("stroll", "2026-12-01T19:30:00") === 1);
for (const a of ACTS) assert.equal(lv(a.id, "2026-12-01T01:30:00", calm, { night: 1, weekday: 2, region: "north" }), 0, `late-night quiet: ${a.id}`);
assert.ok(lv("incense", "2026-03-03T07:00:00") > 3 * lv("incense", "2026-03-06T07:00:00"), "rằm brings the incense crowd");
assert.ok(lv("vendors", "2026-02-17T07:00:00") < 0.3 && lv("flowers", "2026-02-10T09:00:00") === 1 && lv("flowers", "2026-03-10T09:00:00") === 0, "Tết closes markets; flower market before it");
assert.ok(lv("lanterns", "2026-09-25T19:30:00") === 1 && lv("lanterns", "2026-10-25T19:30:00") === 0);
assert.ok(lv("kids", "2026-12-05T09:00:00") > 0.9 && lv("kids", "2026-12-01T09:00:00") === 0, "weekend mornings");
assert.ok(lv("mass", "2026-12-06T05:30:00") === 1 && lv("mass", "2026-12-01T05:30:00") === 0, "Sunday service");
assert.ok(lv("flag", "2026-11-30T07:15:00") === 1 && lv("flag", "2026-12-01T07:15:00") === 0, "Monday flag ceremony");
assert.ok(lv("votive", "2026-08-27T18:00:00") === 1, "rằm tháng Bảy 2026 (27 Aug)");
// weather
const rain = moodOf({ t: 26, mm: 8, ws: 10 }), hot = moodOf({ t: 36, mm: 0, ws: 5 }), wind = moodOf({ t: 26, mm: 0, ws: 50 }), cold = moodOf({ t: 12, mm: 0, ws: 5 });
assert.ok(rain.raincoat > 0.8 && rain.wet && !calm.wet);
assert.ok(lv("dance", "2026-12-01T19:30:00", rain) < 0.15 && lv("streetfood", "2026-12-01T20:00:00", rain) > 0.6, "rain: fewer outside, the covered tables stay");
assert.ok(lv("shade", "2026-12-01T13:00:00", hot) > 0.5 && lv("shade", "2026-12-01T13:00:00") === 0 && lv("badminton", "2026-12-01T12:00:00", hot) === 0, "heat: to the shade");
assert.ok(lv("unload", "2026-12-01T05:30:00") === 1 && lv("unload", "2026-12-01T05:30:00", wind) === 0 && lv("nets", "2026-12-01T15:00:00", wind) === 1, "wind: boats stay in");
assert.ok(lv("typhoonprep", "2026-10-01T09:00:00", wind, { region: "central" }) === 1 && lv("typhoonprep", "2026-10-01T09:00:00", calm, { region: "central" }) === 0);
assert.ok(lv("brazier", "2026-12-01T20:00:00", cold, { region: "north" }) === 1 && lv("brazier", "2026-12-01T20:00:00", cold, { region: "south" }) === 0);
assert.ok(lv("hammock", "2026-12-01T13:00:00", calm, { region: "mekong" }) === 1 && lv("hammock", "2026-12-01T13:00:00", calm, { region: "north" }) === 0);
assert.ok(lv("drying", "2026-12-01T10:00:00", calm, { region: "highlands" }) === 1 && lv("drying", "2026-12-01T10:00:00", calm, { region: "north" }) === 0, "coffee drying in the highlands' dry season");
assert.ok(lv("weekly", "2026-12-06T08:00:00", calm, { weekday: 0 }) === 1 && lv("weekly", "2026-12-05T08:00:00", calm, { weekday: 0 }) === 0, "a weekly market on its own day");

// --- regions and kinds ------------------------------------------------------------------------------------------------------
assert.equal(vehRegionAt(VM, 4124, 1513), "red_river");
assert.equal(vehRegionAt(VM, 4550, 7199), "south_east");
assert.equal(regionOf({ vr: "north_mountains", elev: 900 }), "mountains");
assert.equal(regionOf({ vr: "mekong", coast: true }), "coast");
assert.equal(regionOf({ lat: 10.0 }), "mekong");
const ids = (cat, ctx) => kindsFor(cat, ctx).map((k) => k.id);
assert.ok(ids("vessel", { region: "central" }).includes("vessel.fishing.thung") && !ids("vessel", { region: "mekong" }).includes("vessel.fishing.thung"), "basket boats on the central coast");
assert.ok(ids("person", { region: "highlands" }).includes("person.look.pattern") && !ids("person", { region: "south" }).includes("person.look.pattern"));
assert.ok(ids("person", { region: "mekong" }).includes("person.look.baba") && !ids("person", { region: "north" }).includes("person.look.baba"));
assert.ok(ids("animal", { region: "highlands", h: 9 }).includes("animal.land.horse_pack") && !ids("animal", { region: "north", h: 22 }).includes("animal.land.buffalo"), "buffalo home at night");
assert.ok(ids("person", { mood: rain }).includes("person.look.rain") && !ids("person", { mood: calm }).includes("person.look.rain"));
const share = (cat, ctx, id) => { const k = kindsFor(cat, ctx), s = k.reduce((a, b) => a + b.w, 0); return (k.find((x) => x.id === id)?.w || 0) / s; };
assert.ok(kindsFor("vessel", { region: "mekong", month: 10 })[0].w > kindsFor("vessel", { region: "mekong", month: 4 })[0].w, "flood season: more boats");
assert.ok(ids("prop", { region: "north", day: dayOf(at("2026-02-10T09:00:00")) }).includes("flora.tree.cay_dao") && !ids("prop", { region: "north", day: dayOf(at(tue)) }).includes("flora.tree.cay_dao"));
// a divassets catalog archetype spawns by its own habitat and time: a new kind with its own suitability
registerArchetypes([{ id: "flora.tree.mai_tet", domain: "prop", habitat: { regions: ["south_east", "mekong"] }, time: { when: "tetRun", hours: [[6, 22, 1]] }, spawn_w: 3, visual: { model: "cay_mai", sprite: "mai" } }]);
registerArchetypes([{ id: "animal.air.bat", domain: "animal", habitat: { regions: ["red_river"] }, time: { hours: [[18, 5, 1]] }, visual: { model: "bat" } }]);
assert.ok(ids("animal", { region: "north", h: 23 }).includes("animal.air.bat") && !ids("animal", { region: "north", h: 12 }).includes("animal.air.bat"), "a night window wraps midnight");
assert.deepEqual(visualOf("flora.tree.mai_tet"), { model: "cay_mai", sprite: "mai" });
assert.equal(visualOf("prop.street.stool_plastic").model, "stool_plastic", "spawn.json's interim stub");
assert.ok(ids("prop", { region: "south", day: dayOf(at("2026-02-10T09:00:00")) }).includes("flora.tree.mai_tet") && !ids("prop", { region: "north", day: dayOf(at("2026-02-10T09:00:00")) }).includes("flora.tree.mai_tet"));
// its weight at Tết beside what the game draws by lot (activities.json: "?prefix|prefix"), not beside every prop there is: a new drain or crossing sign takes nothing from it
const LOT = [...new Set(ACTS.flatMap((a) => a.props).filter((p) => p[0] === "?").flatMap((p) => p.slice(1).split("|")))];
assert.ok(LOT.includes("prop.stall") && LOT.includes("prop.street_trade"), `what is drawn by lot: ${LOT}`);
assert.ok(share("prop", { region: "south", day: dayOf(at("2026-02-10T09:00:00")), prefixes: [...LOT, "flora.tree.mai_tet"] }, "flora.tree.mai_tet") > 0.1);
let seen = new Set();
for (let i = 0; i < 200; i++) seen.add(pickKind("vessel", { region: "coast" }, (i + 0.5) / 200));
assert.ok(seen.size >= 3, "a mix, not one kind");

// --- plans, scenes, determinism and no overlap ---------------------------------------------------------------------------------
const kinds = Object.keys(PLACE_R);
const places = [];
for (const kind of kinds) for (let i = 0; i < 25; i++) places.push({ id: `${kind}-${i}`, kind, night: i % 3 === 0, region: ["north", "central", "south", "highlands", "mekong", "coast"][i % 6], weekday: i % 7 });
const days = ["2026-12-01", "2026-12-05", "2026-12-06", "2026-02-10", "2026-02-17", "2026-03-03", "2026-09-25", "2026-08-27", "2026-11-30"];
const moods = [calm, rain, hot, wind, cold];
let active = 0, members = 0;
const P = { x: 0, y: 0 };
for (const pl of places) {
  const plan = planPlace(pl);
  assert.deepEqual(planPlace(pl), plan, "same place → same plan");
  for (const q of plan.groups) if (!q.loop) assert.ok(Math.hypot(q.x, q.y) + q.ext <= (PLACE_R[pl.kind]) * 0.8 + 1e-9 || pl.kind === "street", `${pl.id}: inside`);
  for (const q of plan.groups) if (!q.loop) for (const L of plan.groups) if (L.loop) assert.ok(Math.abs(Math.hypot(q.x, q.y) - L.loop) >= q.ext + BODY, `${pl.id}: ${q.act} stands on the strollers' loop`);
  for (const dd of days) for (let h = 0; h < 24; h += 0.5) {
    const ms = at(`${dd}T${String(Math.floor(h)).padStart(2, "0")}:${h % 1 ? "30" : "00"}:00`), mood = moods[(h * 2) % moods.length];
    const ctx = { day: dayOf(ms), mood }, sc = sceneAt(plan, ms, ctx);
    if (h === 8) assert.deepEqual(sceneAt(plan, ms, ctx).map((g) => [g.act, g.n]), sc.map((g) => [g.act, g.n]), "same time + place → same scene");
    const pts = [];
    for (const g of sc) {
      active++;
      for (let j = 0; j < g.n; j++) {
        memberAt(g.q, j, g.n, ms + h * 997, P); pts.push([P.x, P.y]); // (milling: any instant)
      }
    }
    members += pts.length;
    for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
      const d = Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]);
      assert.ok(d >= 2 * BODY - 1e-6, `${pl.id} ${dd} ${h}h: two people ${d.toFixed(2)} m apart`);
    }
  }
}
assert.ok(active > 5000 && members > 30000, `the scenes are alive (${active} groups, ${members} people)`);
// milling (loop 2D, owner: frozen crowds in rings): >= 60% of the place-bound members move >= 0.1 m and >= 30% a body
// length (2 BODY) within 10 s, and no
// ring is drawn as a perfect circle (the spread of its members' angular gaps over the mean gap >= 0.03)
{
  let n = 0, moved = 0, walked = 0, rings = 0, perfect = 0;
  for (const pl of places) {
    const plan = planPlace(pl);
    for (const q of plan.groups) {
      if (q.loop) continue;
      const N = q.slots.length;
      for (let j = 0; j < N; j++) {
        const a = memberAt(q, j, N, 1e6, {}), path = [...Array(11)].map((_, k) => memberAt(q, j, N, 1e6 + k * 1000, {}));
        n++; if (path.some((p) => Math.hypot(p.x - a.x, p.y - a.y) >= 0.1)) moved++;
        if (path.some((p) => Math.hypot(p.x - a.x, p.y - a.y) >= 2 * BODY)) walked++;
      }
      if (ACT[q.act].form === "ring" && N >= 4) {
        rings++;
        const an = q.slots.map((_, j) => { const p = memberAt(q, j, N, 1e6, {}); return Math.atan2(p.y - q.y, p.x - q.x); }).sort((u, v) => u - v);
        const gaps = an.map((u, k) => (k ? u - an[k - 1] : u + 2 * Math.PI - an.at(-1))), m = (2 * Math.PI) / N;
        if (Math.sqrt(gaps.reduce((s, g) => s + (g - m) ** 2, 0) / N) / m < 0.03) perfect++;
      }
    }
  }
  assert.ok(moved / n >= 0.6, `members milling: ${moved}/${n} moved within 10 s`);
  assert.ok(walked / n >= 0.3, `members walking: ${walked}/${n} moved a body length (0.7 m) within 10 s`);
  assert.ok(rings > 50 && perfect / rings <= 0.1, `rings drawn as perfect circles: ${perfect}/${rings}`);
}
// a 3D test (ok) leaves out spots that fail it
const blocked = planPlace({ id: "p", kind: "park" }, (x) => x < 0);
assert.ok(blocked.groups.every((q) => q.loop || q.slots.every((o) => q.x + o.x < 0)) && blocked.groups.every((q) => !q.loop));
for (const f of ["ring", "table", "rows", "pair", "stall", "line"]) for (let n = 1; n <= 20; n++) {
  const { slots, ext } = formOf(f, n, 0.7);
  for (const o of slots) assert.ok(Math.hypot(o.x, o.y) <= ext + 1e-9, `${f}/${n}: extent`);
}
console.log(`life ok: ${ACTS.length} activities, ${active} groups / ${members} people checked`);
// the catalog is consistent: every activity's props resolve to a visual, every place kind has a radius, provenance is stated
for (const a of ACTS) {
  for (const id of a.props) if (id[0] !== "?") assert.ok(visualOf(id)?.model, `${a.id}: prop ${id} has no model`);
  for (const k of a.at) assert.ok(PLACE_R[k], `${a.id}: place kind ${k}`);
  assert.equal(a.provenance?.nature, "illustrative", a.id);
  assert.ok(a.vi && a.en && a.pose && a.n[0] <= a.n[1], a.id);
}

// members and props come from the entity catalog: regional, weather- and hour-aware, stable
{
  const ctxOf = (iso, mood = calm) => { const d = dayOf(at(iso)); return { day: d, mood, month: d.m, h: d.h }; };
  const kinds = (place, act, iso, mood) => {
    const plan = planPlace(place), out = new Set();
    for (const q of plan.groups) if (q.act === act) for (let j = 0; j < 12; j++) out.add(memberKind(plan, q, j, ctxOf(iso, mood)));
    return out;
  };
  const hi = kinds({ id: "m1", kind: "market", region: "highlands", weekday: 0 }, "weekly", "2026-12-06T08:00:00");
  assert.ok([...hi].some((id) => /^person\.ethnic\.(ede|giarai)/.test(id)) && ![...hi].some((id) => /hmong|dao_|tay_/.test(id)), `highland (Tây Nguyên) market people: ${[...hi]}`);
  const no = kinds({ id: "m2", kind: "market", region: "mountains", weekday: 0 }, "weekly", "2026-12-06T08:00:00");
  assert.ok(![...no].some((id) => /ede|giarai/.test(id)) && [...no].some((id) => /hmong|dao_|tay_/.test(id)), `northern mountain market: ${[...no]}`);
  const wet = kinds({ id: "p1", kind: "park", region: "south" }, "dance", "2026-12-01T19:30:00", rain), dry = kinds({ id: "p1", kind: "park", region: "south" }, "dance", "2026-12-01T19:30:00");
  assert.ok([...wet].some((id) => /raincoat|umbrella/.test(id)) && ![...dry].some((id) => /raincoat/.test(id)), "rain gear in the rain only");
  const pl = planPlace({ id: "p1", kind: "park", region: "south" }), q = pl.groups.find((g) => g.act === "dance");
  assert.equal(memberKind(pl, q, 3, ctxOf("2026-12-01T19:30:00")), memberKind(pl, q, 3, ctxOf("2026-12-01T19:30:00")), "stable");
  const st = planPlace({ id: "s1", kind: "street", region: "north" }), tq = st.groups.find((g) => g.act === "trades");
  const pr = propsOf(st, tq, ctxOf("2026-12-01T10:00:00"));
  assert.ok(pr.length === 1 && /^prop\.(street_trade|stall)\./.test(pr[0]) && visualOf(pr[0])?.model, `a trade's stall from the catalog: ${pr}`);
  const an = kinds({ id: "l1", kind: "lake", region: "mekong" }, "animals", "2026-12-01T09:00:00");
  assert.ok([...an].every((id) => id && id.startsWith("animal.")) && an.size >= 2, `animals: ${[...an]}`);
}

// sidewalk walkers step round the groups (the role-play: world.js walkPos), never into a wall
{
  const P = [0.5, 0, 3, 0, 0, 0.2, -10, 0], G = [{ x: 0, y: 0, r: 1.5 }];
  stepRound(P, G, (x) => x > -1.95);
  assert.ok(Math.hypot(P[0], P[1]) >= 1.95 - 1e-9 && Math.hypot(P[4], P[5]) >= 1.95 - 1e-9, "inside → onto the edge");
  assert.deepEqual([P[2], P[3], P[6], P[7]], [3, 0, -10, 0], "outside: left alone");
  const Q = [-0.5, 0]; stepRound(Q, G, (x) => x > -1.95);
  assert.deepEqual(Q, [-0.5, 0], "no step where it is not on foot");
}

// schools: the run and the gate at arrival and dismissal on school days, the flag on Monday, nothing on Sunday
{
  const pl = planPlace({ id: "sch", kind: "school", region: "north" }), acts = (iso) => sceneAt(pl, at(iso), { day: dayOf(at(iso)), mood: calm }).map((g) => g.act);
  assert.ok(acts("2026-12-01T06:55:00").includes("schoolrun") && acts("2026-12-01T16:40:00").includes("parents") && acts("2026-12-01T16:40:00").includes("gatefood"));
  assert.ok(acts("2026-11-30T07:15:00").includes("flag") && !acts("2026-12-01T07:15:00").includes("flag"), "Monday flag ceremony");
  assert.deepEqual(acts("2026-12-06T16:40:00"), [], "Sunday: no school");
}

// the millers never touch while they walk: every place's scene at 10:00 and 16:30 of a weekday, every 0.25 s for 60 s
{
  let checked = 0;
  for (const pl of places.slice(0, 120)) {
    const plan = planPlace(pl);
    for (const hh of ["10:00", "16:30"]) {
      const ms0 = at(`2026-12-01T${hh}:00`), sc = sceneAt(plan, ms0, { day: dayOf(ms0), mood: calm });
      for (let k = 0; k < 240; k++) {
        const ms = ms0 + k * 250, pts = [];
        for (const g of sc) for (let j = 0; j < g.n; j++) { const p = memberAt(g.q, j, g.n, ms, {}); pts.push([p.x, p.y, g.q.act, j]); }
        for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
          const d = Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]);
          assert.ok(d >= 2 * BODY - 1e-6, `${pl.id} ${hh} +${k / 4}s: ${pts[a][2]}#${pts[a][3]} and ${pts[b][2]}#${pts[b][3]} ${d.toFixed(2)} m apart`);
        }
        checked += pts.length;
      }
    }
  }
  assert.ok(checked > 10000, `millers checked: ${checked}`);
}
