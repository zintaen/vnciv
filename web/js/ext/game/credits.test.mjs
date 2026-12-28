// node --experimental-strip-types web/js/ext/game/credits.test.mjs: the game's list of sources says what the registry says
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { MADE_WITH, SOURCES, creditLines } from "./credits.js";

const web = new URL("../../../", import.meta.url), read = (f) => readFileSync(new URL(f, web), "utf8");
const reg = Object.fromEntries(JSON.parse(read("data/sources.json")).map((s) => [s.id, s]));
for (const { id, name, licence } of SOURCES) {
  assert.ok(reg[id], `${id} is not in sources.json`);
  assert.ok(reg[id].license.includes(licence), `${id}: "${licence}" here, "${reg[id].license}" in sources.json`);
  assert.ok(`${reg[id].title} ${reg[id].publisher}`.includes(name.split(" ")[0]) || id === "game_ghsl_height_100m", `${id}: ${name}`);
}
// whatever the game's own files are made of by a licence that asks for a name is in the list (OpenStreetMap, the Mapillary
// signs and Copernicus have lines of their own in mode.js)
const files = JSON.parse(read("data/data-licences.json")).files, own = new Set(SOURCES.map((s) => s.id));
for (const f of ["game/far.json", "game/streets.json", "game/heights/hcm.json", "game/measured/index.json"]) {
  for (const id of files[f].sources) if (/^(game_google|game_fabdem|h3_ms|mapillary_photos|kartaview|game_ghsl)/.test(id)) assert.ok(own.has(id), `${f} uses ${id}, the game's list does not name it`);
}
const motion = read("assets/game/LICENSES/people-motion.md");
for (const w of ["100STYLE", "CC BY 4.0", "Open Motion Project", "CC BY 3.0"]) assert.ok(motion.includes(w) && MADE_WITH[0].name.includes(w), w);
for (const m of MADE_WITH) for (const f of m.files) assert.ok(existsSync(new URL(`assets/game/LICENSES/${f}`, web)), f);
const seen = []; creditLines((s) => (seen.push(s), s), (s) => s);
const vi = read("js/i18n/vi-game.js");
for (const s of new Set(seen)) assert.ok(vi.includes(`  ${JSON.stringify(s)}: "`), `no Vietnamese for "${s}"`);
console.log("credits ok");
