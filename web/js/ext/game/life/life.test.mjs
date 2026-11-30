// node web/js/ext/game/life/life.test.mjs — the playlife rules against life.json and the world clock.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { worldAt } from "../../../core/clock.js";
import * as P from "./logic.js";

const rd = (p) => JSON.parse(readFileSync(new URL(`../../../../data/${p}`, import.meta.url)));
const life = rd("game/life.json"), reg = rd("game/landmarks.json").landmarks, hn = rd("game/hn.json"), dn = rd("game/dn.json");
const HN = { lon: 105.85, lat: 21.03 };

// doors: every pagoda / đình / market of the scene, the stilt-house replica only in Đà Nẵng
assert.equal(P.typeOf(life, "pagoda"), "pagoda"); assert.equal(P.typeOf(life, "khmer"), "pagoda"); assert.equal(P.typeOf(life, "church"), null);
const dh = P.doors(life, reg, "hn", hn);
const want = reg.filter((r) => r.scene === "hn" && ["pagoda", "khmer", "dinh", "market"].includes(r.template)).length;
assert.equal(dh.filter((d) => d.type !== "stilt" && d.type !== "garden").length, want);
assert.ok(dh.some((d) => d.name === "Chùa Quán Sứ" && d.type === "pagoda" && d.r > 20 && d.r <= 60));
assert.ok(!dh.some((d) => d.type === "stilt" && d.name === "Bản sao nhà sàn"));
assert.ok(P.doors(life, reg, "dn", dn).some((d) => d.type === "stilt" && d.x === -1045.7));
// a place in map units lands where toLocal puts it (Mai Châu: ~37 km from no scene loaded here, so only by FAR)
for (const d of dh) assert.ok(Number.isFinite(d.x) && Number.isFinite(d.y) && d.r > 0);

// geometry
const sq = [0, 0, 10, 0, 10, 10, 0, 10];
assert.ok(P.inRing(sq, 5, 5)); assert.ok(!P.inRing(sq, 15, 5));
assert.equal(P.reach(sq, 0, 0), Math.min(60, Math.hypot(10, 10) + 6)); assert.equal(P.reach(null, 0, 0), 20);
assert.ok(P.nearWater({ water: [sq] }, 14, 5, 6)); assert.ok(!P.nearWater({ water: [sq] }, 40, 5, 6));

// the season, from the computed lunar calendar: Trung thu 2026 is 25 Sep (15/8), Tết 2027 is 6 Feb
const at = (iso) => worldAt(Date.parse(iso), HN);
assert.ok(P.seasonOn(life, at("2026-09-25T12:00:00Z")).trungthu, "15/8 at 19:00");
assert.ok(P.seasonOn(life, at("2026-09-22T11:00:00Z")).trungthu, "12/8 at 18:00");
assert.ok(!P.seasonOn(life, at("2026-09-25T05:00:00Z")).trungthu, "15/8 at noon: not yet");
assert.ok(!P.seasonOn(life, at("2026-09-26T12:00:00Z")).trungthu, "16/8: over");
assert.ok(P.seasonOn(life, at("2027-02-01T05:00:00Z")).banhchung, "5 days before Tết");
assert.ok(!P.seasonOn(life, at("2027-01-20T05:00:00Z")).banhchung, "17 days before Tết");
assert.ok(!P.seasonOn(life, at("2027-02-06T05:00:00Z")).banhchung, "mùng 1: done");
// rice: the stage needs living.json (north: harvest in June)
const L = rd("living.json"), wj = worldAt(Date.parse("2026-06-15T05:00:00Z"), HN, { living: L });
assert.equal(P.seasonOn(life, wj).rice, "harvest");
assert.deepEqual(P.actsHere(life, wj, { cls: 2, market: false, water: false, map: null }).map((a) => a.id), ["rice_harvest"]);
assert.deepEqual(P.actsHere(life, wj, { cls: 4, market: false, water: false, map: null }), []);

// places: pottery at Bát Tràng, the basket boat only on the water near a named place
const bt = life.activities.pottery.places[0];
assert.equal(bt.name, "Làng gốm Bát Tràng");
const off = (m, k) => [m[0] + k / 200, m[1]];
assert.deepEqual(P.actsHere(life, at("2026-03-01T05:00:00Z"), { map: off(bt.map, 300) }).map((a) => a.id), ["pottery"]);
assert.deepEqual(P.actsHere(life, at("2026-03-01T05:00:00Z"), { map: off(bt.map, 3000) }), []);
const hoian = life.activities.thung.places.find((p) => /Hội An/.test(p.name));
assert.deepEqual(P.actsHere(life, at("2026-03-01T05:00:00Z"), { map: off(hoian.map, 1000), water: true }).map((a) => a.id), ["thung"]);
assert.deepEqual(P.actsHere(life, at("2026-03-01T05:00:00Z"), { map: off(hoian.map, 1000), water: false }), []);

// steps and journal entries
for (const [id, s] of Object.entries(P.STEPS)) { assert.ok(s.length >= 3 && s.length <= 4, id); assert.ok(P.KIND[id], id); assert.ok(life.activities[P.actOf(id)], id); }
assert.equal(P.entryId("pottery", "Làng gốm Bát Tràng", 2026), "act:pottery:làng-gốm-bát-tràng:2026");
console.log("life ok");

// P4: only a local met on 2+ days remembers; the dish is one of the province's, never one already in the journal
const C = rd("game/culture.json"), persona = { id: "p1", province: "HN" };
assert.equal(P.remember(C, { items: {} }, { rel: 1, persona }), null);
const r1 = P.remember(C, { items: {} }, { rel: 2, persona }, "2026-11-30");
assert.ok(r1.dish && C.provinces.HN.dishes.includes(r1.dish.id) && r1.last === null);
const J = { items: Object.fromEntries(C.provinces.HN.dishes.map((id, i) => [id, { kind: "dish", name: id, at: i }])) };
const r2 = P.remember(C, J, { rel: 3, persona }, "2026-11-30");
assert.equal(r2.dish, null); assert.equal(r2.last.name, C.provinces.HN.dishes.at(-1));
console.log("remember ok");
