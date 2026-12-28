// The role-play's own list of sources (mode.js renderCredits), for a player who never opens the atlas's Sources page. Each row
// is an entry of web/data/sources.json by its id; that file is too big to load for a list, so name and licence stand here and
// credits.test.mjs holds them against it.
export const SOURCES = [
  { id: "game_ghsl_height_100m", name: "GHSL (European Commission, JRC)", licence: "CC BY 4.0" },
  { id: "h3_ms_buildings", name: "Microsoft Global ML Building Footprints", licence: "CDLA Permissive 2.0" },
  { id: "game_google_buildings", name: "Google Open Buildings", licence: "ODbL 1.0" },
  { id: "game_google_heights", name: "Google Open Buildings 2.5D Temporal", licence: "CC BY 4.0" },
  { id: "game_fabdem_30", name: "FABDEM V1-2 (University of Bristol)", licence: "CC BY-NC-SA 4.0" },
  { id: "mapillary_photos", name: "Mapillary contributors", licence: "CC BY-SA 4.0", photos: true },
  { id: "kartaview_photos", name: "KartaView contributors", licence: "CC BY-SA 4.0", photos: true },
];
const DIR = "assets/game/LICENSES/";
/** Not data, so not in sources.json: what the figures and models are made with. text: a key of the dictionary. */
export const MADE_WITH = [
  { text: "Recorded movements", name: "100STYLE (Ian Mason, Sebastian Starke, Taku Komura; CC BY 4.0), Open Motion Project (ACCAD, The Ohio State University; CC BY 3.0)", files: ["people-motion.md"] },
  { text: "Many vehicles and animals were made with AI; Tencent has no part in this game and does not endorse it", name: "Tencent Hunyuan 3D 2.0, 2.1", files: ["tencent-hunyuan3d-2.0.txt", "tencent-hunyuan3d-2.1.txt"] },
];

const link = (href, html) => `<a href="${href}" target="_blank" rel="noopener">${html}</a>`;
/** → the list's lines, HTML. */
export const creditLines = (t, esc) => [
  ...SOURCES.map((s) => `${s.photos ? `${esc(t("Measured streets, read off photos"))}: ` : ""}${esc(s.name)} (${esc(s.licence)})`),
  ...MADE_WITH.map((m) => `${esc(t(m.text))}: ${esc(m.name)} · ${m.files.map((f, i) => link(DIR + f, esc(t("Licence text")) + (m.files.length > 1 ? ` ${i + 1}` : ""))).join(" · ")}`),
];
