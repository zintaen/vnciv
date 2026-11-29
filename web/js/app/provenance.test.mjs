// node web/js/app/provenance.test.mjs: the nature badge, the conflict renderer and the licence rule (same as
// pipeline/licences.py combine: checked against every file in web/data/data-licences.json).
import assert from "node:assert/strict";
import fs from "node:fs";
const { natureBadge, conflictHtml, isConflict, licenceOf, classesOf, conflictsOf, licenceHtml } = await import("./provenance.js");

assert.match(natureBadge("illustrative"), /class="nat nat-illustrative"/);
assert.match(natureBadge("modelled", "NOAA GFS model forecast"), /title="[^"]*NOAA GFS[^"]*"/);
assert.equal(natureBadge("guess"), "");
assert.equal(natureBadge(undefined), "");

const sources = [{ id: "osm_poi", title: "OpenStreetMap", homepage: "https://www.openstreetmap.org/" }];
assert.equal(isConflict([{ value: 1, source: "a" }]), false); // one value is not a disagreement
assert.equal(conflictHtml("Wikipedia and OSM differ"), ""); // only the list convention renders
const html = conflictHtml([{ value: [3], source: "wikipedia_livelihood", quote: "thứ <b>ba</b>" }, { value: [2], source: "osm_poi" }], sources);
assert.match(html, /Sources disagree|Nguồn chưa thống nhất/); // (node runs in Vietnamese)
assert.match(html, /<a href="https:\/\/www.openstreetmap.org\/"/);
assert.match(html, /&lt;b&gt;ba&lt;\/b&gt;/); // quotes are escaped

const L = JSON.parse(fs.readFileSync(new URL("../../data/data-licences.json", import.meta.url)));
assert.deepEqual(licenceOf(["pd", "by"], L), ["by"]);
assert.deepEqual(licenceOf(["by-sa", "odbl", "by"], L), ["by-sa", "odbl"]);
assert.deepEqual(licenceOf(["nc", "odbl"], L), ["nc", "odbl"]);
assert.deepEqual(conflictsOf(["nc", "by-sa", "odbl"]), ["odbl+by-sa", "nc+share-alike"]);
let n = 0;
for (const [f, e] of Object.entries(L.files)) {
  assert.ok(e, `${f}: no licence`);
  const cs = [...classesOf(e.sources, L), ...(e.file_licence ? [e.file_licence] : [])];
  assert.deepEqual(licenceOf(cs, L), e.licence, f);
  assert.deepEqual(conflictsOf(e.licence), e.conflicts, f);
  n++;
}
assert.ok(n > 40);
const line = licenceHtml(L.files["poi.json"], L);
assert.match(line, /ODbL 1.0/);
assert.match(line, /do not mix|không gộp được/);
console.log(`provenance: ok (${n} files)`);
