// G5b locals in node: node web/js/ext/game/npc/npc.test.mjs [vi|en]
// Personas are deterministic, follow the data's job weights and carry no forbidden attribute; every schedule covers the
// day; every dialogue turn of every province has a source on every line, no unfilled placeholder; memory is local and
// capped; the topic registry plugs in and out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const L = process.argv[2] === "en" ? "en" : "vi";
globalThis.localStorage = { getItem: () => L, setItem() {} };
const { makePersona, FIELDS, JOBS, rng } = await import("./persona.js");
const { daySchedule, whereAt, PLACES } = await import("./schedule.js");
const M = await import("./memory.js");
const { createTalk, registerTopic, registerGreeting, listTopics } = await import("./dialogue.js");
const { makeGrid } = await import("../../../hex.js");
const load = (n) => JSON.parse(readFileSync(new URL(`../../../../data/${n}.json`, import.meta.url)));
const N = load("game/npc"), Q = load("game/quests"), raw = load("world");
const D = { states: load("states"), raw, grid: makeGrid(raw.grid), seasons: load("seasons"), living: load("living"), disasters: load("disasters"),
  history: load("history"), relics: load("relics"), geo: load("geo"), sources: load("sources") };
const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };
const now = Date.parse("2026-11-29T03:00:00Z");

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

// --- schedules: every job, every weekday, 0–24 with no gap, places known --------------------------------------------------
for (const job of JOBS) for (let look = 0; look < 5; look++) for (let dow = 0; dow < 7; dow++) {
  const day = daySchedule({ job, look }, dow);
  assert.equal(day[0].from, 0); assert.equal(day[day.length - 1].to, 24);
  for (let i = 0; i < day.length; i++) {
    assert.ok(day[i].to > day[i].from, `${job} ${dow} slot ${i} empty`);
    if (i) assert.equal(day[i].from, day[i - 1].to, `${job} ${dow} gap`);
    assert.ok(PLACES.includes(day[i].place), day[i].place);
  }
}
for (let h = 0; h < 48; h++) assert.ok(whereAt(makePersona(N, "HUE", "x"), now + h * 18e5), `hour ${h / 2}`);
// a pupil is at school on a weekday morning (Mon 30 Nov 2026, 09:00 VN), not on Sunday
const pupil = { job: "pupil", look: 2 };
assert.equal(whereAt(pupil, Date.parse("2026-11-30T02:00:00Z")).place, "school");
assert.notEqual(whereAt(pupil, Date.parse("2026-11-29T02:00:00Z")).place, "school");

// --- memory ---------------------------------------------------------------------------------------------------------------
{
  const st = mem();
  assert.equal(M.recall(st, "a").met, 0);
  M.meet(st, "a", now); M.meet(st, "a", now + 1000); M.meet(st, "a", now + 864e5);
  const r = M.recall(st, "a"); assert.equal(r.met, 3); assert.equal(r.days, 2); assert.equal(M.relation(r), 2);
  M.heard(st, "a", "me", now); assert.deepEqual(M.recall(st, "a").topics, ["me"]);
  for (let i = 0; i < 320; i++) M.meet(st, `n${i}`, now + 2e5 + i);
  assert.equal(Object.keys(M.loadMem(st).npcs).length, M.CAP);
  st.setItem(M.NPC_STORE, "{broken"); assert.deepEqual(M.loadMem(st).npcs, {});
  assert.deepEqual(M.loadMem({ getItem() { throw new Error("blocked"); } }).npcs, {});
  M.meet({ getItem: () => null, setItem() { throw new Error("full"); } }, "z", now); // never throws
}

// --- dialogue: walk every reachable turn for 3 locals in each province ----------------------------------------------------
const checkLine = (where, l) => {
  assert.ok(typeof l.text === "string" && l.text.length > 3, `${where}: ${JSON.stringify(l)}`);
  assert.ok(l.src && typeof l.src.label === "string" && l.src.label.length > 1, `${where}: no source for "${l.text}"`);
  assert.ok(!/\{\w+\}/.test(l.text), `${where}: unfilled ${l.text}`);
  assert.ok(!/undefined|NaN|\bnull\b|\[object/.test(l.text), `${where}: bad value ${l.text}`);
};
let lines = 0, turns = 0, actions = 0;
for (const [ab, P] of Object.entries(N.provinces)) {
  const idx = D.states.findIndex((s) => s.abbr === ab), sc = P.scene;
  for (let k = 0; k < 3; k++) {
    const persona = makePersona(N, ab, `${sc}:${k}`), st = mem();
    for (let day = 0; day < 3; day++) M.meet(st, persona.id, now - (day + 1) * 864e5); // met on 3 earlier days → the tip opens
    const C = { landmarks: [{ name: "Chùa Z", kind: "place_of_worship" }, { name: "Bảo tàng X", wiki: "Q1", kind: "museum" }], markets: [{ name: "Chợ Y" }] };
    const talk = createTalk({ persona, N, D, idx, Q, C, scene: sc, now, storage: st });
    const first = await talk.start(); turns++;
    first.lines.forEach((l) => { checkLine(`${ab} hello`, l); lines++; });
    const ids = first.choices.map((c) => c.id);
    for (const id of ["me", "day", "place", "season", "economy", "history", "quests", "tip", "bye"]) assert.ok(ids.includes(id), `${ab}: menu lacks ${id}`);
    for (const c of first.choices) {
      const turn = await talk.choose(c.id); turns++;
      assert.ok(turn.lines.length >= 1, `${ab} ${c.id}: no lines`);
      turn.lines.forEach((l) => { checkLine(`${ab} ${c.id}`, l); lines++; });
      if (c.id === "bye") { assert.ok(turn.end); continue; }
      if (c.id === "tip") assert.deepEqual(turn.lines.map((l) => l.src.label), ["Wikidata", "OpenStreetMap"], "tip: a landmark and a market");
      if (["me", "day", "quests"].includes(c.id)) assert.ok(turn.lines.length >= 2, `${ab} ${c.id}: a data line`);
      assert.ok(turn.choices.some((x) => x.id === "menu") && turn.choices.some((x) => x.id === "bye"));
      for (const f of turn.choices.filter((x) => !["menu", "bye"].includes(x.id))) {
        const a = await talk.choose(f.id); turns++;
        assert.equal(a.action?.type, "quests"); assert.ok(a.action.quest); actions++;
      }
    }
    assert.ok(M.recall(st, persona.id).topics.includes("economy"));
    const again = await createTalk({ persona, N, D, idx, Q, C, scene: sc, now, storage: st }).start();
    assert.ok(again.choices.find((c) => c.id === "me").asked, "remembers what was asked");
  }
}
// without the atlas's data: only the persona's own topics, still sourced
{
  const persona = makePersona(N, "HN", "bare"), talk = createTalk({ persona, N, now, storage: mem() });
  const t0 = await talk.start();
  assert.deepEqual(t0.choices.map((c) => c.id), ["me", "day", "bye"]);
  for (const id of ["me", "day"]) (await talk.choose(id)).lines.forEach((l) => checkLine(`bare ${id}`, l));
  assert.equal((await talk.choose("nope")).lines.length, 1);
}
// the registry: a plug-in topic (as G5e will add) shows, answers, follows up, and is removed; broken ones do not break talk
{
  const off = registerTopic({ id: "food", order: 15, icon: "🍜", label: () => "Food", when: (c) => c.P.region === "north",
    answer: async () => ({ lines: [{ text: "Try phở.", src: { label: "Test source", url: null } }, { text: "no source" }], follow: [{ id: "try", label: "Try it", action: { type: "journal", what: "dish" } }] }) });
  const offBad = registerTopic({ id: "bad", label: () => "Bad", answer: () => { throw new Error("x"); } });
  const offG = registerGreeting(() => ({ text: "Xin chào!", src: { label: "Test greeting", url: null } }));
  const talk = createTalk({ persona: makePersona(N, "HN", "plug"), N, now, storage: mem() });
  const s0 = await talk.start();
  assert.equal(s0.lines[1].text, "Xin chào!");
  assert.deepEqual(s0.choices.slice(0, 3).map((c) => c.id), ["me", "food", "day"]);
  const f = await talk.choose("food");
  assert.equal(f.lines.length, 1, "lines without a source are dropped");
  assert.deepEqual((await talk.choose("try")).action, { type: "journal", what: "dish" });
  assert.equal((await talk.choose("bad")).lines.length, 1);
  assert.ok(!(await createTalk({ persona: makePersona(N, "HCM", "plug"), N, now, storage: mem() }).start()).choices.some((c) => c.id === "food"), "when() hides it");
  off(); offBad(); offG();
  assert.ok(!listTopics().some((x) => x.id === "food" || x.id === "bad"));
  assert.throws(() => registerTopic({ id: "x" }));
}
console.log(`npc G5b ${L}: 34 provinces, ${turns} turns, ${lines} lines (all sourced), ${actions} quest hand-offs: ok`);
