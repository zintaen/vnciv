// G5e culture topics in node: node web/js/ext/game/npc/culture-topics.test.mjs [vi|en]
// Every culture topic of every province answers with lines that all carry a source, no unfilled placeholder, and a
// journal follow-up; the regional word greeting follows the hometown's dialect; every t() key has a translation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const L = process.argv[2] === "en" ? "en" : "vi";
globalThis.localStorage = { getItem: () => L, setItem() {} };
const { loadMore } = await import("../../../i18n.js");
await loadMore();
const { makePersona } = await import("./persona.js");
const { createTalk, listTopics } = await import("./dialogue.js");
const CT = await import("./culture-topics.js");
const load = (n) => JSON.parse(readFileSync(new URL(`../../../../data/${n}.json`, import.meta.url)));
const N = load("game/npc"), C = load("game/culture");
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const now = Date.parse("2026-11-29T03:00:00Z");

// every t() key of the module is in the Vietnamese dictionary
const src = readFileSync(new URL("./culture-topics.js", import.meta.url), "utf8");
const dict = (await import("../../../i18n/vi-culture.js")).default;
for (const m of src.matchAll(/t\((?:[^"]*\? )?"([^"]+)"(?: : "([^"]+)")?/g)) for (const k of [m[1], m[2]].filter(Boolean)) assert.ok(dict[k], `untranslated: ${k}`);
for (const k of ["{name}: on UNESCO's list of heritage in need of urgent safeguarding since {year}.", "{name}: on UNESCO's Representative List of the Intangible Cultural Heritage of Humanity since {year}."]) assert.ok(dict[k]);

const remove = CT.installCultureTopics(C);
await remove.ready;
const ids = listTopics().filter((tp) => tp.id.startsWith("culture-")).map((tp) => tp.id);
assert.equal(ids.length, 6);
let answered = 0, greetings = 0;
const seenTopic = new Set();
for (const ab of Object.keys(N.provinces)) {
  for (let i = 0; i < 6; i++) {
    const persona = makePersona(N, ab, `culture:${i}`);
    const talk = createTalk({ persona, N, now, storage: mem() });
    const first = await talk.start();
    for (const l of first.lines) assert.ok(l.src?.label, `${ab} hello source`);
    if (first.lines.length > 1) {
      greetings++;
      const dia = C.provinces[ab].formers.find((r) => r[1] === persona.hometown)?.[3];
      assert.ok(dia === "trung" || dia === "nam", `${ab} ${persona.hometown}: regional word only for Central/Southern`);
    }
    for (const c of first.choices.filter((c) => ids.includes(c.id))) {
      const turn = await talk.choose(c.id);
      assert.ok(turn.lines.length > 0, `${ab} ${c.id}`);
      for (const l of turn.lines) {
        assert.ok(l.src?.label && (l.src.url === null || /^https:\/\//.test(l.src.url)), `${ab} ${c.id} source: ${l.text}`);
        assert.ok(!/[{}]/.test(l.text) && !/undefined|null|NaN/.test(l.text), `${ab} ${c.id}: ${l.text}`);
      }
      const j = turn.choices.find((x) => x.id.startsWith("journal-"));
      if (j) { const a = await talk.choose(j.id); assert.equal(a.action.type, "journal"); assert.ok(a.action.entry.id && a.action.entry.name); }
      answered++; seenTopic.add(c.id);
    }
  }
}
assert.ok(answered > 500, `answered ${answered}`);
assert.equal(seenTopic.size, 6, [...seenTopic].join());
assert.ok(greetings > 10, `greetings ${greetings}`);

// a festival's next date is on or after today; dishes prefer the province's own
const f = C.festivals.find((x) => x.solar);
assert.ok(CT.nextDate(f, now) >= "2026-11-29");
const hn = CT.itemsHere(C, { persona: { province: "HN", hometown: "Hà Nội" } }, "dishes");
assert.ok(hn[0].states.length === 1 && hn[0].states[0] === "HN");

await remove();
assert.ok(!listTopics().some((tp) => tp.id.startsWith("culture-")), "removed");
console.log(`culture topics ok (${L}): ${answered} answers, ${greetings} regional greetings`);
