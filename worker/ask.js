// "Hỏi thêm" AI NPC of the role-play mode (phase G4b), built behind a feature flag that is OFF: until the owner picks a
// provider and a budget, every /api/ask answers 503 {ok: false, error: "chưa bật", enabled: false}. Nothing here holds
// or reads a provider key; PROVIDERS is empty on purpose.
// When it is turned on (var ASK_ENABLED = "1", var ASK_PROVIDER = a key of PROVIDERS, the provider's secret set with
// `wrangler secret put`): the player picks one of TOPICS about the scene they are in (no free text, so no personal data
// can be asked or logged); the answer is written only from present-day atlas facts about the scene's province, each with
// its source (web/data/indicators.json: the latest population and income per head; web/data/relics.json: the special
// national relics there, what they are), and is returned with those citations; an answer holding a number the facts do not hold
// is dropped (the facts are shown instead). Limits: ask_ip per address, ask_all per day for everyone (the budget), one
// cached answer per scene, topic and language. Nothing is logged.
import I from "../web/data/indicators.json" with { type: "json" };
import R from "../web/data/relics.json" with { type: "json" };
import manifest from "../web/data/game/manifest.json" with { type: "json" };
import { hit, readCapped } from "./auth.js";

export const TOPICS = ["population", "income", "history"];
export const PROVIDERS = {}; // name → async (prompt, env) => answer text. Empty until the owner chooses (GAME_ROADMAP.md G4).
const SCENES = new Map(manifest.cities.map((c) => [c.id, c]));
const OFF = { ok: false, error: "chưa bật", enabled: false };
const json = (obj, status = 200, headers = {}) => new Response(JSON.stringify(obj), {
  status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
});
const num = (n, lang) => Number(n).toLocaleString(lang === "en" ? "en-GB" : "vi-VN");

const NSO = { url: "https://www.nso.gov.vn/", label: "NSO Statistical Yearbook" };
const RELICS = { url: "https://vi.wikipedia.org/wiki/Di_t%C3%ADch_qu%E1%BB%91c_gia_%C4%91%E1%BA%B7c_bi%E1%BB%87t_(Vi%E1%BB%87t_Nam)", label: "Wikipedia" };
const latest = (id, abbr) => { const s = I.indicators?.[id], v = s?.frame === "34" ? s.values?.[abbr] : null; return Number.isFinite(v) ? { v, year: s.year } : null; };

/** The facts for a scene and topic: {province, facts: [{text, url, label}]} (texts in lang), or null. */
export function askFacts(scene, topic, lang = "vi") {
  const c = SCENES.get(scene), abbr = c?.state_abbr, name = c?.province;
  if (!abbr || !name || !TOPICS.includes(topic)) return null;
  const vi = lang !== "en", facts = [];
  const pop = latest("population", abbr), inc = latest("income_per_capita_monthly", abbr);
  if (topic === "population" && pop) facts.push({ text: vi ? `Dân số ${name} năm ${pop.year}: ${num(Math.round(pop.v * 1000), lang)} người.` : `Population of ${name} in ${pop.year}: ${num(Math.round(pop.v * 1000), lang)}.`, ...NSO });
  if (topic === "income" && inc) facts.push({ text: vi ? `Thu nhập bình quân đầu người một tháng ở ${name} năm ${inc.year}: ${num(inc.v, lang)} nghìn đồng.` : `Monthly income per head in ${name} in ${inc.year}: ${num(inc.v, lang)} thousand VND.`, ...NSO });
  if (topic === "history") {
    // what the places are (present-day place data), not dated events
    const k = R.cols, si = R.states.indexOf(abbr);
    for (const r of R.relics.filter((x) => x[k.indexOf("state")] === si).slice(0, 4))
      facts.push({ text: vi ? `${r[k.indexOf("name")]}: di tích quốc gia đặc biệt (${r[k.indexOf("category")]}).` : `${r[k.indexOf("name")]}: a special national relic (${r[k.indexOf("category")]}).`, ...RELICS });
  }
  return { province: name, facts };
}

/** True when every number in the answer (digit groups, separators ignored) appears in the facts. */
export function grounded(answer, facts) {
  if (typeof answer !== "string" || !answer.trim() || answer.length > 1200) return false;
  const have = new Set(facts.flatMap((f) => (f.text.match(/\d[\d.,]*/g) || []).map((x) => x.replace(/[.,]/g, ""))));
  return (answer.match(/\d[\d.,]*/g) || []).every((x) => have.has(x.replace(/[.,]/g, "")));
}

/** The prompt a provider gets: the facts and nothing else. */
export const prompt = (q, lang) => [
  lang === "en" ? "Answer in English, in 2-3 short sentences, as a friendly local in a Vietnamese town." : "Trả lời bằng tiếng Việt, 2-3 câu ngắn, giọng một người dân địa phương thân thiện.",
  lang === "en" ? "Use ONLY these facts. Do not add any number, date or claim that is not in them. If they are empty, say you do not know." : "CHỈ dùng các dữ kiện dưới đây. Không thêm số, ngày hay điều gì không có trong đó. Nếu không có dữ kiện, nói là không biết.",
  ...q.facts.map((f, i) => `[${i + 1}] ${f.text}`),
].join("\n");

/** Route /api/ask. providers: for tests (the deployed Worker has none). */
export async function handleAsk(req, env, ctx, now = Date.now(), providers = PROVIDERS) {
  const provider = env.ASK_ENABLED === "1" ? providers[env.ASK_PROVIDER] : null;
  if (!provider) return json(OFF, 503);
  if (req.method === "GET") return json({ ok: true, enabled: true, topics: TOPICS }); // the page asks before showing the NPC
  if (req.method !== "POST") return json({ ok: false }, 405);
  if (!(req.headers.get("Content-Type") || "").startsWith("application/json")) return json({ ok: false }, 415);
  if (!env.DB || !env.PIN_PEPPER) return json(OFF, 503); // no rate limits, no answers
  const text = await readCapped(req, 256);
  if (text == null) return json({ ok: false }, 413);
  let b;
  try { b = JSON.parse(text); } catch { return json({ ok: false }, 400); }
  const lang = b?.lang === "en" ? "en" : "vi";
  const q = SCENES.has(b?.scene) && typeof b.topic === "string" ? askFacts(b.scene, b.topic, lang) : null;
  if (!q) return json({ ok: false }, 400);
  const ip = req.headers.get("CF-Connecting-IP") || "local";
  if (!(await hit(env, "ask_ip", ip, now))) return json({ ok: false, error: "slow" }, 429);
  const cache = typeof caches !== "undefined" ? caches.default : null, ck = new Request(`https://ask.vnciv/${b.scene}/${b.topic}/${lang}`);
  const hitRes = await cache?.match(ck);
  if (hitRes) return hitRes;
  let answer = null;
  if (q.facts.length) {
    if (!(await hit(env, "ask_all", "all", now))) return json({ ok: false, error: "slow" }, 429); // the budget counts provider calls only
    try { answer = await provider(prompt(q, lang), env); } catch { answer = null; }
    if (!grounded(answer, q.facts)) answer = null; // the page shows the facts instead
  }
  const res = json({ ok: true, answer, facts: q.facts, province: q.province }, 200, { "Cache-Control": "public, max-age=86400" });
  if (cache && answer) ctx?.waitUntil?.(cache.put(ck, res.clone()));
  return res;
}
