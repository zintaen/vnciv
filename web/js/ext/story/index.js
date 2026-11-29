// The story chapters' data (chapters.js, more.js, occasions.js), and since phase J the "Hành trình / Journeys" library and
// player that plays them (journeys.js), with the tour stops and the historical borders. This file loads what the
// chapters read and rebuilds them when a chapter's own files arrive (NEEDS); journeys.js does the rest. The split screen
// (split.js) and two-province compare (pair.js) live in the data hub (ext/analysis); old links story=split / story=pair
// open them there.
import { buildChapters } from "./chapters.js";
import { installJourneys } from "./journeys.js";

export async function install(app) {
  const [T, history, merger, disasters, sealevel] = await Promise.all(["timeline", "history", "merger", "disasters", "sealevel"].map((n) => app.loadData(n)));
  const D = app.data;
  // Files only some chapters need load when one of them opens (NEEDS); the chapters are rebuilt then.
  const extra = {};
  const NEEDS = { expressway: { roads: "living_roads" }, hcmc: { built: "living_built" }, bacninh: { geo: "geo" }, forest: { forest: "forest_loss" },
    highlands: { ethnic: "ethnic" }, rice: { living: "living" }, unesco: { wonders: "wonders" }, thanglong: { wonders: "wonders" }, sea: { places: "places" },
    // "lens:<id>": a lens's per-hex values (they load on demand; chapters.js reads them from D.lenses)
    mekong: { lensLow: "lens:low_lying" }, ageing: { lensAgeing: "lens:ageing_index" }, floods: { lensDD: "lens:disaster_deaths" },
    tet: { living: "living", geo: "geo", lensMig: "lens:net_migration_rate" }, quockhanh: { wonders: "wonders" }, thongnhat: { borders: "borders_history" } };
  const ready = (id) => Object.keys(NEEDS[id] || {}).every((k) => extra[k] !== undefined);
  let chapters = [];
  const listeners = new Set();
  const rebuild = () => {
    const all = buildChapters({ T, N: D.nation, states: D.states, raw: app.w.raw, grid: app.w.grid, lenses: D.lenses, cities: D.cities, history, merger,
      disasters, sealevel, sources: D.sources, ...extra }, { keepShort: true });
    chapters = all.filter((c) => c.steps.length >= 4 || !ready(c.id));
    for (const fn of listeners) fn();
  };
  rebuild();
  // the Tết dates order the occasions (ext/living loads the same file at start)
  app.loadData("living").then((d) => { if (extra.living === undefined) { extra.living = d; rebuild(); } }, () => {});
  async function ensure(id) {
    const want = Object.entries(NEEDS[id] || {}).filter(([k]) => extra[k] === undefined);
    if (!want.length) return;
    const got = await Promise.all(want.map(([, f]) => (f.startsWith("lens:") ? Promise.resolve(app.lensValues?.(f.slice(5))) : app.loadData(f)).catch(() => null)));
    want.forEach(([k], j) => { if (got[j] !== null || navigator.onLine) extra[k] = got[j]; }); // (offline: asked again next time)
    rebuild();
  }
  installJourneys(app, { chapters: () => chapters, ready, ensure, onRebuild: (fn) => listeners.add(fn), history });
}
