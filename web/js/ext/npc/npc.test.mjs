// node web/js/ext/npc/npc.test.mjs [vi|en] [-v]: every topic of every province's guide builds from web/data; no
// placeholder left, every factual line has a source, numbers present, and both languages.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const L = process.argv[2] === "en" ? "en" : "vi", verbose = process.argv.includes("-v");
globalThis.localStorage = { getItem: () => L, setItem() {} };
const { answer, intro, TOPICS, guideOf, centreOf, personLines, PERSON } = await import("./lines.js");
const { makeGrid } = await import("../../hex.js");
const { buildChapters } = await import("../story/chapters.js");
const load = (n) => JSON.parse(readFileSync(new URL(`../../../data/${n}.json`, import.meta.url)));
const raw = load("world");
const D = { states: load("states"), raw, grid: makeGrid(raw.grid), relics: load("relics"), geo: load("geo"), seasons: load("seasons"),
  living: load("living"), disasters: load("disasters"), history: load("history"), sources: load("sources") };
D.chapters = buildChapters({ T: load("timeline"), N: load("nation"), states: D.states, raw, grid: D.grid, lenses: load("lenses"), cities: load("cities"),
  history: D.history, merger: load("merger"), disasters: D.disasters, sealevel: load("sealevel"), sources: D.sources });
const chapterIds = new Set(D.chapters.map((c) => c.id));
let n = 0, stories = 0;
for (let idx = 0; idx < D.states.length; idx++) {
  const g = guideOf(D, idx);
  assert.ok(g.title.includes(D.states[idx].name), g.title);
  assert.ok(centreOf(D, idx), `centre ${idx}`);
  const all = [["intro", intro(D, idx)], ...TOPICS.flatMap((tp) => [1, 7, 11].map((m) => [`${tp.id}/${m}`, answer(D, idx, tp.id, m, 2026)]))];
  for (const [id, lines] of all) {
    assert.ok(lines.length >= 1, `${D.states[idx].name} ${id}: no lines`);
    for (const l of lines) {
      n++;
      assert.ok(typeof l.text === "string" && l.text.length > 8, `${id}: ${JSON.stringify(l)}`);
      assert.ok(!/\{\w+\}/.test(l.text), `unfilled placeholder: ${l.text}`);
      assert.ok(!/undefined|NaN|null|\[object/.test(l.text), `bad value: ${l.text}`);
      if (l.story) { stories++; assert.ok(chapterIds.has(l.story), l.story); }
      // a line with a figure must cite its source (the greeting and "nothing here" lines carry none)
      if (/\d/.test(l.text) && !l.story) assert.ok(l.src?.label, `no source: ${l.text}`);
      if (l.src?.url) assert.match(l.src.url, /^https:\/\//);
    }
    if (verbose && idx % 11 === 0) console.log(`[${D.states[idx].name} ${id}]\n  ` + lines.map((l) => `${l.text}${l.src ? `  — ${l.src.label}` : l.story ? "  → story" : ""}`).join("\n  "));
  }
}
// what a tapped tiny person says (ext/people): every kind, every province, filled and sourced
const fest = D.seasons.festivals[0];
for (let idx = 0; idx < D.states.length; idx++) for (const kind of Object.keys(PERSON)) for (const m of [1, 6, 11]) {
  const who = { kind, name: "Chợ X", n: 12, fest };
  for (const l of personLines(D, idx, who, m, 2026)) {
    n++;
    assert.ok(!/\{\w+\}|undefined|NaN|null|\[object/.test(l.text), `${kind}: ${l.text}`);
    if (/\d/.test(l.text)) assert.ok(l.src?.label, `no source: ${l.text}`);
  }
}
if (L === "vi") assert.ok(intro(D, 0)[0].text.startsWith("Xin chào"), intro(D, 0)[0].text);
console.log(`npc ${L} ok: ${n} lines for ${D.states.length} provinces, ${stories} story links`);
