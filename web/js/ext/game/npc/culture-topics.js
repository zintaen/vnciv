// G5e: culture and landscape topics for the locals' dialogue (G5b registry), from web/data/game/culture.json
// (pipeline/build/game_culture.py). Every line carries its source (the item's Wikipedia / UNESCO / Wikidata page).
// Usage (G5d): installCultureTopics(loadCulture()) once; remove() unregisters. Pure module: no DOM, no three.js.
// Follow-up actions: {type: "journal", entry: {kind, id, name, url}} (the travel journal adds it) — see
// docs/DATA_CONTRACTS.md "Role-play culture".
import { solarOf } from "../../../core/clock.js";
import { t, lang } from "../../../i18n.js";
import { registerTopic, registerGreeting } from "./dialogue.js";
import { rng } from "./persona.js";

let cache = null;
/** culture.json (cached; a failed load is not cached). */
export function loadCulture(url = "data/game/culture.json", fetchFn = globalThis.fetch) {
  return (cache ??= fetchFn(url).then((r) => { if (!r.ok) throw new Error(`culture.json ${r.status}`); return r.json(); })
    .catch((e) => { cache = null; throw e; }));
}

const en = () => lang === "en";
const nm = (x) => (en() && x.en ? x.en : x.vi);
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString(en() ? "en-GB" : "vi-VN", { timeZone: "UTC", day: "numeric", month: en() ? "long" : "numeric", year: "numeric" });
// English glosses of the craft words of culture.json crafts[].kind (the builder's CRAFT_WORDS)
const CRAFT_EN = { "gốm": "pottery", "lụa": "silk", "dệt": "weaving", "thổ cẩm": "brocade", "thêu": "embroidery", "mây tre": "rattan and bamboo",
  "đan": "basketry", "mộc": "woodwork", "chạm": "carving", "rèn": "blacksmithing", "đúc": "casting", "đồng": "bronze", "bạc": "silver",
  "vàng": "gold", "sơn mài": "lacquer", "tranh": "paintings", "giấy": "paper", "hương": "incense", "nhang": "incense", "nón": "conical hats",
  "chiếu": "mats", "cói": "sedge", "đá": "stone", "khảm": "inlay", "trống": "drums", "bún": "rice vermicelli", "miến": "glass noodles",
  "phở": "phở noodles", "bánh": "cakes", "rượu": "liquor", "chè": "tea", "nước mắm": "fish sauce", "mắm": "fermented fish", "muối": "salt",
  "đường": "sugar", "hoa": "flowers", "cây cảnh": "ornamental plants", "gạch": "bricks", "ngói": "roof tiles", "kèn": "pipes", "rối": "puppetry",
  "thuốc": "herbal medicine" };
const craft = (k) => (en() && CRAFT_EN[k] ? `${k} (${CRAFT_EN[k]})` : k);
const desc = (x) => (en() ? x.den : x.dvi) || null;
const VIW = "https://vi.wikipedia.org/wiki/";
const title = (url) => decodeURIComponent((url || "").replace(VIW, "")).replace(/_/g, " ");
/** The source of an item: its own article when it has one, else the list / page the row came from. */
export function srcOf(C, x, own = true) {
  const url = (own && x.wiki) || x.url;
  if (url?.startsWith(VIW)) return { label: `Wikipedia: ${title(url)}`, url };
  if (url?.startsWith("https://ich.unesco.org/")) return { label: "UNESCO Intangible Cultural Heritage", url };
  if (url?.startsWith("https://www.wikidata.org/")) return { label: "Wikidata", url };
  const i = C.source_info?.[x.src];
  return { label: i ? i.publisher : x.src, url: url || i?.url || null };
}
const wdSrc = (x) => ({ label: "Wikidata", url: `https://www.wikidata.org/wiki/${x.wd}` });
// (place: the world core's registry id, core/places.js, which the 2D atlas resolves too)
const journal = (kind, x, C) => ({ id: `journal-${x.id}`, label: t("Add to my travel journal"), action: { type: "journal", entry: { kind, id: x.id, place: `culture:${x.id}`, name: nm(x), url: srcOf(C, x).url } } });

/** Items of a category in the persona's province; `local` first (one province only, then the hometown's former province). */
export function itemsHere(C, ctx, cat) {
  const ab = ctx.persona.province, p = C.provinces?.[ab];
  if (!p) return [];
  const ids = new Set(p[cat]), home = homeFormer(C, ctx);
  return C[cat].filter((x) => ids.has(x.id)).map((x) => ({ x, s: (x.states.length === 1 ? 2 : 0) + (home && x.formers?.includes(home) ? 1 : 0) }))
    .sort((a, b) => b.s - a.s).map((o) => o.x);
}
/** The former province (ISO) of the persona's hometown, or null. */
export function homeFormer(C, ctx) {
  const f = C.provinces?.[ctx.persona.province]?.formers?.find((r) => r[1] === ctx.persona.hometown);
  return f ? f[0] : null;
}
const pick = (arr, seed, n) => {
  const r = rng(seed), top = arr.slice(0, Math.max(n, Math.min(arr.length, 6))), out = [];
  while (top.length && out.length < n) out.push(top.splice(Math.floor(r() * top.length), 1)[0]);
  return out;
};

/** The next solar date (yyyy-mm-dd) of a festival on or after `now`, from its solar table (UTC+7), or null. */
export function nextDate(f, now) {
  const today = new Date(now + 7 * 36e5).toISOString().slice(0, 10);
  return Object.values(f.cal && f.cal !== "lunar" ? f.solar || {} : solarOf(f, null, null, now)).sort().find((d) => d >= today) || null;
}

function topics(C) {
  const has = (cat) => (ctx) => itemsHere(C, ctx, cat).length > 0;
  const seed = (ctx, k) => `${k}:${ctx.persona.id}`;
  return [
    { id: "culture-food", order: 14, icon: "🍜", label: () => t("What should I eat around here?"), when: has("dishes"), answer: (ctx) => {
      const local = itemsHere(C, ctx, "dishes").filter((x) => !x.national);
      const ds = pick(local, seed(ctx, "food"), 2), out = [];
      for (const d of ds) {
        out.push({ text: d.states.length <= 2 ? t("Try {dish}: it is a dish of {place}.", { dish: d.vi, place: placeName(C, d, ctx) })
          : t("Try {dish}: it is found across {region}.", { dish: d.vi, region: d.regions.join(", ") || C.provinces[ctx.persona.province].name }), src: srcOf(C, d, false) });
        if (desc(d)) out.push({ text: t("{dish}: {desc}.", { dish: d.vi, desc: desc(d) }), src: wdSrc(d) });
      }
      return { lines: out, follow: ds.slice(0, 1).map((d) => journal("dish", d, C)) };
    } },
    { id: "culture-craft", order: 16, icon: "🏺", label: () => t("Any craft villages nearby?"), when: has("crafts"), answer: (ctx) => {
      const cs = pick(itemsHere(C, ctx, "crafts"), seed(ctx, "craft"), 2);
      return { lines: cs.map((c) => ({ text: c.kind ? t("{village}: its craft is {craft}.", { village: c.vi, craft: craft(c.kind) }) : t("There is {village}.", { village: c.vi }), src: srcOf(C, c) })),
        follow: cs.slice(0, 1).map((c) => journal("craft", c, C)) };
    } },
    { id: "culture-festival", order: 17, icon: "🏮", label: () => t("Any festivals around here?"), when: has("festivals"), answer: (ctx) => {
      const fs = itemsHere(C, ctx, "festivals").map((f) => ({ f, d: nextDate(f, ctx.now) })).sort((a, b) => (a.d || "9") < (b.d || "9") ? -1 : 1);
      const out = fs.slice(0, 2).map(({ f, d }) => ({ text: f.when_vi ? t("{festival}: {when}.", { festival: nm(f), when: en() ? f.when_en : f.when_vi }) : d ? t("{festival}: day {day} of lunar month {month}, next on {date}.", { festival: f.vi, day: f.day, month: f.month, date: day(d) })
        : t("{festival}: day {day} of lunar month {month}.", { festival: f.vi, day: f.day, month: f.month }), src: srcOf(C, f) }));
      return { lines: out, follow: fs.slice(0, 1).map(({ f }) => journal("festival", f, C)) };
    } },
    { id: "culture-view", order: 18, icon: "🏞️", label: () => t("Where is the best scenery?"), when: (ctx) => has("landscapes")(ctx) || has("markets")(ctx), answer: (ctx) => {
      const ls = itemsHere(C, ctx, "landscapes").sort((a, b) => b.sitelinks - a.sitelinks).slice(0, 3), ms = itemsHere(C, ctx, "markets");
      const out = ls.map((l) => ({ text: t("{place} ({kind}) is worth the trip.", { place: nm(l), kind: (KIND[l.kind] || [l.kind, l.kind])[en() ? 1 : 0] }), src: srcOf(C, l) }));
      for (const m of ms.slice(0, 1)) out.push({ text: t("Take a boat to {market} early in the morning.", { market: nm(m) }), src: srcOf(C, m) });
      return { lines: out, follow: [...ls.slice(0, 1).map((l) => journal("view", l, C)), ...ms.slice(0, 1).map((m) => journal("market", m, C))] };
    } },
    { id: "culture-arch", order: 19, icon: "🏛️", label: () => t("What buildings are typical here?"), when: has("architecture"), answer: (ctx) => {
      const as = itemsHere(C, ctx, "architecture").filter((a) => !a.national).slice(0, 2), out = [];
      for (const a of as) {
        out.push({ text: `${nm(a)}: ${en() ? a.den : a.dvi}`, src: { label: t("After Wikipedia: {article}", { article: title(a.wiki) }), url: a.wiki } });
        const ex = a.examples.find((e) => (e.states || [e.at?.state]).includes(ctx.persona.province));
        if (ex) out.push({ text: t("One to see: {place}.", { place: ex.vi }), src: ex.wiki ? { label: `Wikipedia: ${title(ex.wiki)}`, url: ex.wiki } : wdSrc(ex) });
      }
      return { lines: out, follow: as.slice(0, 1).map((a) => journal("architecture", a, C)) };
    } },
    { id: "culture-heritage", order: 21, icon: "🎶", label: () => t("Any heritage of humanity here?"), when: has("ich"), answer: (ctx) => {
      const is = itemsHere(C, ctx, "ich").slice(0, 2);
      return { lines: is.map((e) => ({ text: t(e.list === "urgent" ? "{name}: on UNESCO's list of heritage in need of urgent safeguarding since {year}." : "{name}: on UNESCO's Representative List of the Intangible Cultural Heritage of Humanity since {year}.", { name: en() ? e.en : e.vi, year: e.year }), src: srcOf(C, e, false) })),
        follow: is.slice(0, 1).map((e) => journal("heritage", e, C)) };
    } },
  ];
}
const KIND = { bay: ["vịnh", "bay"], beach: ["bãi biển", "beach"], cave: ["hang động", "cave"], waterfall: ["thác", "waterfall"], pass: ["đèo", "mountain pass"], lagoon: ["đầm phá", "lagoon"] };
function placeName(C, d, ctx) {
  const P = C.provinces, here = ctx.persona.province;
  return d.states.includes(here) && d.formers?.length ? d.formers.map((f) => P[here].formers.find((r) => r[0] === f)?.[1]).filter(Boolean).join(", ") || P[here].name
    : d.states.map((s) => P[s]?.name).filter(Boolean).join(", ");
}

/** A regional word line for the hello, by the persona's hometown dialect (Central / Southern only), or null. */
export function regionalGreeting(C, ctx) {
  const home = homeFormer(C, ctx), row = C.provinces?.[ctx.persona.province]?.formers?.find((r) => r[0] === home), dia = row?.[3];
  if (!dia || dia === "bac") return null;
  const r = rng(`word:${ctx.persona.id}`), rows = C.phrases.filter((p) => p[dia].length);
  const p = rows[Math.floor(r() * rows.length)];
  if (!p) return null;
  const forms = p[dia], inArea = forms.find((f) => f.area && C.phrase_areas[f.area]?.includes(home)), f = inArea || forms.find((x) => !x.area);
  if (!f || f.words.join() === p.bac.join()) return null;
  return { text: t("Where I grew up, people say “{local}” for “{std}”.", { local: f.words[0], std: p.bac[0] }), src: { label: "Wikipedia: Phương ngữ tiếng Việt", url: p.url } };
}

/** Register the topics and the greeting; `culture` = culture.json or a Promise of it. Returns remove(). */
export function installCultureTopics(culture) {
  let C = null, offs = [];
  const ready = Promise.resolve(culture).then((c) => {
    C = c;
    offs = topics(C).map((tp) => registerTopic(tp));
    offs.push(registerGreeting((ctx) => regionalGreeting(C, ctx)));
    return C;
  });
  const remove = () => ready.then(() => offs.forEach((f) => f()), () => {});
  remove.ready = ready;
  return remove;
}
