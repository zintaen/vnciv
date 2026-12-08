// G5b locals in node: node web/js/ext/game/npc/npc.test.mjs [vi|en]
// Personas (the locals' figures: live.js) are deterministic, follow the data's job weights and carry no forbidden
// attribute. (The dialogue, schedules and memory went with the cut to the reference: tag archive/game3d-extras-2026-12.)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const L = process.argv[2] === "en" ? "en" : "vi";
globalThis.localStorage = { getItem: () => L, setItem() {} };
const { makePersona, FIELDS, JOBS, rng } = await import("./persona.js");
const load = (n) => JSON.parse(readFileSync(new URL(`../../../../data/${n}.json`, import.meta.url)));
const N = load("game/npc");

// --- personas -------------------------------------------------------------------------------------------------------------
const FORBIDDEN = /ethnic|religio|politic|health|gender|sex|disab|faith|party|caste|race|orient/i;
assert.equal(N.provinces && Object.keys(N.provinces).length, 34);
for (const [ab, P] of Object.entries(N.provinces)) {
  const s = Object.values(P.jobs).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(s - 1) < 1e-3, `${ab} jobs sum ${s}`);
  assert.deepEqual(Object.keys(P.jobs).sort(), [...JOBS].sort(), ab);
  for (let i = 0; i < 40; i++) {
    const a = makePersona(N, ab, `scene:${i}`), b = makePersona(N, ab, `scene:${i}`);
    assert.deepEqual(a, b, "deterministic");
    assert.deepEqual(Object.keys(a).sort(), [...FIELDS].sort(), "only the allowed fields");
    for (const k of Object.keys(a)) assert.ok(!FORBIDDEN.test(k), `forbidden field ${k}`);
    assert.ok(/^\S+ \S+ \S+$/.test(a.name), a.name);
    assert.ok(P.formers.some(([f]) => f === a.hometown), a.hometown);
    assert.ok(a.age >= 6 && a.age <= 89);
  }
}
assert.equal(makePersona(N, "XX", "k"), null);
// the job mix follows the weights (20,000 draws, Hà Nội)
const cnt = {}, n = 20000;
for (let i = 0; i < n; i++) { const j = makePersona(N, "HN", `t${i}`).job; cnt[j] = (cnt[j] || 0) + 1; }
for (const [j, w] of Object.entries(N.provinces.HN.jobs)) assert.ok(Math.abs((cnt[j] || 0) / n - w) < 0.015, `${j}: ${(cnt[j] || 0) / n} vs ${w}`);
// south spells Huỳnh / Võ, north Hoàng / Vũ
const surs = (ab) => new Set(Array.from({ length: 3000 }, (_, i) => makePersona(N, ab, `s${i}`).name.split(" ")[0]));
assert.ok(surs("HCM").has("Huỳnh") && !surs("HCM").has("Hoàng") && surs("HN").has("Hoàng") && !surs("HN").has("Huỳnh"));
// no gendered middle names
for (let i = 0; i < 2000; i++) assert.ok(!/ (Văn|Thị) /.test(makePersona(N, "DNA", `g${i}`).name));
assert.notEqual(rng("a")(), rng("b")());

console.log(`npc personas ${L}: 34 provinces ok`);
