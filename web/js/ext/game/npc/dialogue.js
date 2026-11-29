// Dialogue trees of the fictional locals (phase G5b), pure: no DOM, no three.js. The player only picks preset
// questions (no free text); a local answers with lines, and every line carries a source: a data line its table, a
// persona line the label "fictional local" (what a made-up person says about their own made-up life).
//
// Topics are pluggable (G5e culture content: dishes, crafts, festivals, heritage, landscapes): registerTopic({id, order,
// icon, label(ctx), when(ctx), answer(ctx)}) — see docs/DATA_CONTRACTS.md "Role-play locals". answer returns
// lines [{text, src: {label, url}}] or {lines, follow: [{id, label, action?}]} (sync or a Promise).
//
//   const talk = createTalk({persona, N, D, idx, Q, C, scene, now, storage, cityName, questText});
//   let turn = await talk.start();          // {lines, choices: [{id, label, icon, asked}], action?, end?}
//   turn = await talk.choose(choices[0].id);
import { t } from "../../../i18n.js";
import { int, pct } from "../../../format.js";
import { answer as guideAnswer } from "../../npc/lines.js";
import { questsAt } from "../quests.js";
import { rng } from "./persona.js";
import { daySchedule, whereAt } from "./schedule.js";
import { meet, heard, relation } from "./memory.js";

// --- registry ------------------------------------------------------------------------------------------------------------
const TOPICS = new Map(), GREETS = [];
/** Add (or replace, same id) a topic. t = {id, order (menu position, low first; built-ins 10–80), icon?, label(ctx) →
 *  string, when?(ctx) → bool, answer(ctx) → lines | {lines, follow} | Promise of either}. Returns a remover. */
export function registerTopic(tp) {
  if (!tp?.id || typeof tp.label !== "function" || typeof tp.answer !== "function") throw new Error("registerTopic: id, label() and answer() are required");
  TOPICS.set(tp.id, { order: 50, when: () => true, ...tp });
  return () => TOPICS.delete(tp.id);
}
export const unregisterTopic = (id) => TOPICS.delete(id);
export const listTopics = () => [...TOPICS.values()].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
/** Add a greeting hook: fn(ctx) → a line {text, src} or null, shown after the local's hello (e.g. a sourced regional
 *  greeting from G5e). The most recently added hook that answers wins. Returns a remover. */
export function registerGreeting(fn) { GREETS.unshift(fn); return () => { const i = GREETS.indexOf(fn); if (i >= 0) GREETS.splice(i, 1); }; }

// --- sources ---------------------------------------------------------------------------------------------------------------
export const personaSrc = () => ({ label: t("Fictional local (game persona)"), url: null });
const srcId = (ctx, id) => { const i = ctx.N?.source_info?.[id] || ctx.Q?.source_info?.[id]; return i ? { label: i.publisher.length < 60 ? i.publisher : i.title, url: i.url } : { label: id, url: null }; };
const nso = (ctx, y) => ({ label: t("NSO Statistical Yearbook, {y}", { y: String(y).slice(0, 4) }), url: ctx.N?.source_info?.nso_yearbook?.url || "https://www.nso.gov.vn/" });
const say = (text) => ({ text, src: personaSrc() });
const hm = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;

// --- built-in topics ---------------------------------------------------------------------------------------------------
const AGE_LINE = {
  pupil: "I'm {age}, still at school here in {province}.", student: "I'm {age} and study at a university in {province}.",
  homemaker: "I'm {age}; these days I look after our home.", retired: "I'm {age} and retired now.",
  factory: "I'm {age} and work in a factory.", office: "I'm {age} and work in an office.", trader: "I'm {age} and run a small family business.",
  teacher: "I'm {age} and teach at a school.", doctor: "I'm {age}, a doctor at a public clinic.", fisher: "I'm {age} and fish for a living.",
  farmer: "I'm {age} and farm.", worker: "I'm {age} and take work where I find it: driving, building, helping out.",
};
function jobFact(ctx) {
  const { P, persona: p } = ctx, c = P.counts, y = P.years, province = P.name;
  switch (p.job) {
    case "factory": case "office": return { text: t("{province}: {n} people worked in enterprises at the end of {y}.", { province, n: int(c.enterprise), y: y.enterprise.slice(0, 4) }), src: nso(ctx, y.enterprise) };
    case "trader": return { text: t("{province}: {n} people worked in household businesses in {y}.", { province, n: int(c.household_business), y: y.household_business }), src: nso(ctx, y.household_business) };
    case "teacher": return { text: t("{province} has {n} general-school teachers ({y}).", { province, n: int(c.teachers), y: y.teachers.slice(0, 4) }), src: nso(ctx, y.teachers) };
    case "doctor": return { text: t("{province}: {n} doctors work in State health facilities ({y}).", { province, n: int(c.doctors), y: y.doctors }), src: nso(ctx, y.doctors) };
    case "fisher": return { text: t("{province}'s capture fisheries landed {n} tonnes in {y}.", { province, n: int(c.capture_fishery_t), y: y.fishery.slice(0, 4) }), src: nso(ctx, y.fishery) };
    case "farmer": return { text: t("{province} harvested {n} tonnes of cereals in {y}.", { province, n: int(c.cereal_t), y: y.cereal.slice(0, 4) }), src: nso(ctx, y.cereal) };
    case "pupil": return { text: t("{p} of people in {province} are under 15 (survey of 1 April 2024).", { province, p: pct(P.age.child) }), src: srcId(ctx, "nso_midcensus2024") };
    case "retired": return { text: t("{p} of people in {province} are 65 or older (survey of 1 April 2024).", { province, p: pct(P.age.elderly) }), src: srcId(ctx, "nso_midcensus2024") };
    case "homemaker": return { text: t("{p} of people in {province} are of working age, 15 to 64 (survey of 1 April 2024).", { province, p: pct(P.age.working) }), src: srcId(ctx, "nso_midcensus2024") };
    case "student": return c.students ? { text: t("{n} university students were enrolled in {province} in {y}.", { province, n: int(c.students), y: y.students }), src: nso(ctx, y.students) } : null;
    default: return { text: t("{province}: {n} people were employed in {y}.", { province, n: int(c.employed), y: y.employed.slice(0, 4) }), src: nso(ctx, y.employed) };
  }
}
const ACT = { sleep: "sleeping", breakfast: "having breakfast", coffee: "having a coffee", work: "at work", lunch: "having lunch", stroll: "out for a stroll",
  dinner: "having dinner", class: "at school", play: "playing after school", lecture: "at a lecture", sport: "playing sport", study: "studying",
  field: "working in the fields", rest: "resting", at_sea: "out at sea", sell_catch: "selling the night's catch", mend_nets: "mending nets",
  boat_out: "taking the boat out", set_up: "setting up my stall", sell: "selling at the market", shop: "shopping at the market",
  mind_shop: "minding the shop", shift: "on my shift", chores: "doing the chores", exercise: "exercising in the park" };
const actText = (a) => t(ACT[a] || a);

const BUILTIN = [
  { id: "me", order: 10, icon: "🙂", label: () => t("Tell me about yourself"), answer: (ctx) => {
    const { persona: p, P } = ctx, out = [say(t(AGE_LINE[p.job], { age: p.age, province: P.name }))];
    const f = jobFact(ctx); if (f) out.push(f);
    out.push({ text: t("By the game's job mix, about {p} of the people you meet in {province} do what I do.", { p: pct(P.jobs[p.job]), province: P.name }), src: { label: t("Job mix built from NSO tables (rules in npc.json)"), url: null } });
    out.push(p.hometown !== P.name ? { text: t("I grew up in {former}; since 1 July 2025 it has been part of {province}.", { former: p.hometown, province: P.name }), src: srcId(ctx, "sapnhap_bando_official") }
      : say(t("I grew up right here in {province}.", { province: P.name })));
    return out;
  } },
  { id: "day", order: 20, icon: "🕒", label: () => t("What is your day like?"), answer: (ctx) => {
    const { persona: p, now } = ctx, here = whereAt(p, now), dow = new Date(now + 7 * 36e5).getUTCDay();
    const list = daySchedule(p, dow).filter((s) => s.act !== "sleep").map((s) => `${hm(s.from)} ${actText(s.act)}`).join(", ");
    const school = ["pupil", "student", "teacher"].includes(p.job);
    return [say(t("Right now I'm {act}.", { act: actText(here.act) })),
      { text: t("A usual day: {list}.", { list }), src: school ? { label: t("School hours: HCMC rule 2025–2026; other hours illustrative"), url: srcId(ctx, "hcmc_school_hours").url } : { label: t("Daily hours: illustrative (a typical day, not a survey)"), url: null } }];
  } },
  { id: "tip", order: 25, icon: "📍", label: () => t("Where do you like to go?"), when: (ctx) => ctx.rel >= 2 && !!(ctx.C?.landmarks?.length || ctx.C?.markets?.length), answer: (ctx) => {
    const r = rng(`tip:${ctx.persona.id}`), out = [], C = ctx.C;
    // no place of worship: a local "liking" a temple would hint at a faith
    const lm = (C.landmarks || []).filter((l) => l.name && l.kind !== "place_of_worship"), mk = (C.markets || []).filter((m) => m.name);
    if (lm.length) { const l = lm[Math.floor(r() * lm.length)]; out.push({ text: t("A place I like: {name}. Worth the walk.", { name: l.name }), src: /^Q\d+$/.test(l.wiki || "") ? { label: "Wikidata", url: `https://www.wikidata.org/wiki/${l.wiki}` } : { label: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" } }); }
    if (mk.length) { const m = mk[Math.floor(r() * mk.length)]; out.push({ text: t("In the morning I go to {market}.", { market: m.name }), src: { label: "OpenStreetMap", url: "https://www.openstreetmap.org/copyright" } }); }
    return out;
  } },
  ...[["place", 30, "✨", "What is special around here?", "highlights"], ["season", 40, "🌾", "What is on this season?", "season"],
    ["economy", 60, "💼", "How do people make a living here?", "economy"], ["history", 70, "📜", "Any history here?", "history"]].map(([id, order, icon, q, topic]) => ({
    id, order, icon, label: () => t(q),
    when: (ctx) => ctx.idx >= 0 && !!ctx.D?.states && (topic !== "season" || !!(ctx.D.seasons && ctx.D.raw && ctx.D.grid)) && (topic !== "history" || !!(ctx.D.disasters || (ctx.D.history && ctx.D.grid))),
    answer: (ctx) => { const d = new Date(ctx.now + 7 * 36e5); return guideAnswer(ctx.D, ctx.idx, topic, d.getUTCMonth() + 1, d.getUTCFullYear()).filter((l) => l.src); },
  })),
  { id: "quests", order: 80, icon: "🎯", label: () => t("Anything to do around here?"), when: (ctx) => !!ctx.Q, answer: (ctx) => {
    const qs = questsAt(ctx.Q, ctx.now), here = qs.filter((q) => q.scene === ctx.scene), q = here[0] || qs.find((x) => x.set === "daily") || qs[0];
    if (!q) return [say(t("Nothing special today. Just wander and enjoy it."))];
    const txt = questText(ctx, q), what = txt.task ? `${txt.title}. ${txt.task}` : txt.title;
    const lines = [say(here.length ? t("Here today: {what}", { what }) : t("Not here, but today: {what}", { what })), ...txt.facts.filter((f) => f.src)];
    return { lines, follow: [{ id: "open-quests", label: t("Open my quests"), action: { type: "quests", quest: q.id } }] };
  } },
];
for (const tp of BUILTIN) registerTopic(tp);

/** A quest's {title, task, facts}: G3's own text (play.js text(), passed as ctx.questText) or a short fallback. */
function questText(ctx, q) {
  if (ctx.questText) { const x = ctx.questText(q); return { title: x.title, task: x.task || "", facts: x.facts || [] }; }
  const city = q.scene ? (ctx.cityName?.(q.scene) || ctx.N?.provinces?.[ctx.Q.scenes[q.scene]?.state]?.name || q.scene) : "";
  const title = { market: t("Morning market in {city}", { city }), fish: t("Fishing boats at dusk: {city}", { city }), harvest: t("Rice harvest: {city}", { city }),
    festival: q.festival, landmark: t("A landmark stamp in {city}", { city }), trips: t("On the move"), provinces: t("Province hopping"), home: t("Home for Tết") }[q.kind] || q.kind;
  return { title, task: "", facts: (q.src || []).slice(0, 1).map((id) => ({ text: t("Quest source: {name}.", { name: srcId(ctx, id).label }), src: srcId(ctx, id) })) };
}

// --- greetings -----------------------------------------------------------------------------------------------------------
const HELLO = {
  cheerful: "Hello! I'm {name}. A lovely day to be out in {province}, isn't it?", calm: "Hello, I'm {name}. Take your time, ask me anything.",
  talkative: "Oh, hello! I'm {name}. I could talk about {province} all day. What would you like to know?", reserved: "Hello. I'm {name}.",
  witty: "Hello, traveller! I'm {name}. Lost, or just curious?", practical: "Hello, I'm {name}. Need a tip about {province}?",
};
const BYE = { warm: "Goodbye, safe travels!", brief: "Bye now.", formal: "Goodbye, and have a good trip.", playful: "See you around, traveller!" };
function greeting(ctx) {
  const { persona: p, P, rec } = ctx, out = [];
  out.push(say(rec.met <= 1 ? t(HELLO[p.temperament], { name: p.short, province: P.name })
    : ctx.rel >= 3 ? t("Ah, my friend from the other days! Welcome back. It's {name}.", { name: p.short }) : t("Hello again! It's {name}, remember?", { name: p.short })));
  for (const g of GREETS) { try { const l = g(ctx); if (l?.text && l.src?.label) { out.push(l); break; } } catch (e) { console.warn("npc greeting hook", e); } }
  return out;
}

// --- the engine ------------------------------------------------------------------------------------------------------------
/**
 * opts = {persona (makePersona), N (npc.json), D? ({states, sources, raw, grid, seasons, living, history, disasters,
 * relics, geo} as ext/npc/lines.js reads them), idx (states.json index of the province), Q? (quests.json), C? (scene
 * JSON: landmarks, markets), scene? (scene id), now? (ms), storage? (localStorage), cityName?(id), questText?(q)}.
 */
export function createTalk(opts) {
  const p = opts.persona, P = opts.N?.provinces?.[p?.province];
  if (!P) throw new Error("createTalk: persona and npc.json province needed");
  const asked = new Set();
  const ctx = { ...opts, P, idx: opts.idx ?? -1, now: opts.now ?? Date.now(), rec: null, rel: 0 };
  const menu = () => listTopics().filter((tp) => { try { return tp.when(ctx); } catch { return false; } })
    .map((tp) => ({ id: tp.id, label: tp.label(ctx), icon: tp.icon || "💬", asked: asked.has(tp.id) || ctx.rec.topics.includes(tp.id) }));
  const bye = { id: "bye", label: t("Goodbye"), icon: "👋" };
  let follow = [];
  return {
    persona: p, ctx,
    async start() {
      ctx.rec = meet(opts.storage, p.id, ctx.now); ctx.rel = relation(ctx.rec);
      return { lines: greeting(ctx), choices: [...menu(), bye] };
    },
    async choose(id) {
      if (!ctx.rec) await this.start();
      if (id === "bye") return { end: true, lines: [say(t(BYE[p.speech] || BYE.warm))], choices: [] };
      if (id === "menu") { follow = []; return { lines: [say(t("What else would you like to know?"))], choices: [...menu(), bye] }; }
      const f = follow.find((x) => x.id === id);
      if (f) return { lines: [], action: f.action, choices: [...menu(), bye] };
      const tp = TOPICS.get(id);
      if (!tp) return { lines: [say(t("Sorry, I didn't catch that."))], choices: [...menu(), bye] };
      let res;
      try { res = await tp.answer(ctx); } catch (e) { console.warn("npc topic", id, e); res = []; }
      const lines = (Array.isArray(res) ? res : res?.lines || []).filter((l) => l?.text && l.src?.label);
      follow = Array.isArray(res?.follow) ? res.follow : [];
      asked.add(id); heard(opts.storage, p.id, id, ctx.now); ctx.rec.topics.includes(id) || ctx.rec.topics.push(id);
      return { lines: lines.length ? lines : [say(t("I don't know much about that, sorry."))], choices: [...follow.map((x) => ({ id: x.id, label: x.label, icon: "➡️" })), { id: "menu", label: t("Ask something else"), icon: "💬" }, bye] };
    },
  };
}
