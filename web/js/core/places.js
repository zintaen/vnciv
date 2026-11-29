// core/places: one registry of the world's places with stable ids, for both views. Pure (no DOM); tested by
// places.test.mjs. An id is "<kind>:<key>" where the key comes from the source file itself (never a list position):
//   wonder:<wonders.json id>            relic:<slug of the relic's name> (as the role-play passport's stamps)
//   poi:<category>:<x×10>,<y×10>        geo:<group>:<Wikidata id, else slug of the name>
//   wildlife:<site|species|migration>:<id>   region:<regions.json id>   culture:<game/culture.json id>
//   place:<slug of an island / town of places.json>
// Items are linked across kinds (sameAs): the same Wikidata id (wd, or a Q-id in their id), or the same name within
// 2 km (e.g. wonder:wh-672 Vịnh Hạ Long = culture:land-Q190128). New sources (N1–N4: flora, markets, worship calendars,
// …) plug in with register(kind, {file, list(doc) → [{key, name, name_en, x, y, wd, item}]}).

/** Lower-case ASCII slug (Vietnamese letters folded): the passport's rule for relic keys. */
export function slug(s) {
  return String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
const qid = (s) => (/^Q\d+$/.test(s || "") ? s : (/(?:^|-)(Q\d+)$/.exec(s || "") || [])[1] || null);
const cols = (names, row) => Object.fromEntries(names.map((k, i) => [k, row[i]]));

/** The built-in kinds: file (web/data/<file>.json) and the list of {key, name, name_en, x, y (map units), wd, item}. */
export const KINDS = {
  wonder: { file: "wonders", list: (d) => (d.wonders || []).map((w) => ({ key: w.id, name: w.name, name_en: w.name_en, x: w.x, y: w.y, wd: w.wd || qid(w.id), item: w })) },
  relic: { file: "relics", list: (d) => (d.relics || []).map((r) => cols(d.cols, r)).map((r) => ({ key: slug(r.name), name: r.name, x: r.x, y: r.y, item: r })) },
  poi: { file: "poi", list: (d) => Object.entries(d.points || {}).flatMap(([cat, rows]) => rows.map((r) => cols(d.cols[cat], r))
    .map((r) => ({ key: `${cat}:${Math.round(r.x * 10)},${Math.round(r.y * 10)}`, name: r.name, x: r.x, y: r.y, item: { ...r, cat } }))) },
  geo: { file: "geo", list: (d) => ["peaks", "passes", "lakes", "dams", "gates", "parks", "crafts", "battles", "festivals"]
    .flatMap((g) => (d[g] || []).map((p) => ({ key: `${g}:${p.wd || slug(p.n)}`, name: p.n, name_en: p.en, x: p.x, y: p.y, wd: p.wd, item: { ...p, group: g } }))) },
  wildlife: { file: "wildlife", list: (d) => [["site", d.sites], ["species", d.species], ["migration", d.migrations]]
    .flatMap(([k, l]) => (l || []).map((s) => ({ key: `${k}:${s.id}`, name: s.vi, name_en: s.en, x: s.x ?? null, y: s.y ?? null, wd: s.wd, item: s }))) },
  region: { file: "regions", list: (d) => (d.items || []).map((it) => ({ key: it.id, name: it.vi, name_en: it.en, x: it.x, y: it.y, item: it })) },
  culture: { file: "game/culture", list: (d) => ["ich", "dishes", "crafts", "festivals", "landscapes", "markets", "architecture"]
    .flatMap((g) => (d[g] || []).map((c) => ({ key: c.id, name: c.vi, name_en: c.en, x: c.at?.x ?? null, y: c.at?.y ?? null, wd: c.wd || qid(c.id), item: { ...c, group: g } }))) },
  place: { file: "places", list: (d) => [...(d.islands || []), ...(d.towns || [])].map((p) => ({ key: slug(p.name), name: p.name, name_en: p.en, x: p.x, y: p.y, item: p })) },
};

/** The entries of one kind from its document: [{id, kind, key, name, name_en, x, y, wd, item}] (first key wins). */
export function entriesOf(kind, doc, kinds = KINDS) {
  const seen = new Set(), out = [];
  for (const e of kinds[kind].list(doc)) {
    if (seen.has(e.key)) continue;
    seen.add(e.key);
    out.push({ id: `${kind}:${e.key}`, kind, ...e });
  }
  return out;
}

export const SAME_NAME_UNITS = 10; // map units (2 km)
const nameKey = (e) => e._n ??= slug(e.name || "");
/** Are two entries the same place? Same Wikidata id, or the same name within SAME_NAME_UNITS (a stated rule). */
export function same(a, b) {
  if (a.wd && a.wd === b.wd) return true;
  return !!a.name && a.x != null && b.x != null && nameKey(a) === nameKey(b) && Math.hypot(a.x - b.x, a.y - b.y) <= SAME_NAME_UNITS;
}

/**
 * createPlaces(load(file) → Promise<doc | null>) → {resolve(id), sameAs(id), all(kind), register(kind, spec), kinds}.
 * Files load on first need and stay cached; resolve of an unknown kind or key → null.
 */
export function createPlaces(load) {
  const kinds = { ...KINDS }, byKind = new Map(); // kind → Promise<Map(id → entry)>
  const index = (kind) => {
    if (!kinds[kind]) return Promise.resolve(new Map());
    if (!byKind.has(kind)) byKind.set(kind, Promise.resolve(load(kinds[kind].file)).then((d) => new Map(d ? entriesOf(kind, d, kinds).map((e) => [e.id, e]) : [])).catch(() => new Map()));
    return byKind.get(kind);
  };
  const kindOf = (id) => String(id).split(":", 1)[0];
  return {
    kinds,
    register(kind, spec) { kinds[kind] = spec; byKind.delete(kind); },
    async resolve(id) { return (await index(kindOf(id))).get(id) || null; },
    async all(kind) { return [...(await index(kind)).values()]; },
    /** The same thing in other sources (loading them): the same Wikidata id, or the same name (slug) within
     *  SAME_NAME_UNITS map units; itself excluded. */
    async sameAs(id) {
      const e = await this.resolve(id);
      if (!e) return [];
      const out = [];
      for (const k of Object.keys(kinds)) for (const x of (await index(k)).values()) if (x.id !== id && same(e, x)) out.push(x);
      return out;
    },
  };
}
