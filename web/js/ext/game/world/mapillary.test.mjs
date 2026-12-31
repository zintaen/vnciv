// node web/js/ext/game/world/mapillary.test.mjs — separate ODbL Mapillary traffic-sign layer: loading,
// z12 tile indexing, kerb placement (OSM wins, inferred signs replaced, buildings/water avoided), Section 11 credit.
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import {
  junctionsOf, placeSigns,
  configure,
  reset,
  loadMapillarySigns,
  ensureMapillaryForScene,
  ensureMapillaryForTile,
  indexLayer,
  mapillarySceneSpots,
  mapillaryTileSpots,
  mapillaryCreditHtml,
  MAPILLARY_URL,
} from "./mapillary.js";
import { hangers } from "./place.js";
import { createSpace, segGrid, polyGrid } from "../../../core/space.js";
import { lonLatToMap, EARTH_KM } from "../../../core/util.js";

const ORIGIN = { lon: 105.8524622, lat: 21.0291176 };
const KY = (EARTH_KM * 1000 * Math.PI) / 180;
const KX = KY * Math.cos((ORIGIN.lat * Math.PI) / 180);
const toLonLat = (x, y) => [ORIGIN.lon + x / KX, ORIGIN.lat + y / KY];

// 1. loadMapillarySigns via configure({ fetch, base }) + byTile indexing
{
  const [lon, lat] = toLonLat(60, 5);
  const [mx, my] = lonLatToMap(lon, lat);
  const tx = Math.floor(mx / 4), ty = Math.floor(my / 4);
  const fixture = {
    type: "FeatureCollection",
    license: "ODbL 1.0",
    attribution: "Traffic sign data: Mapillary",
    sources: ["mapillary_points"],
    cities: ["hn"],
    count: 1,
    features: [{
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, lat] },
      properties: { qcvn: "P.127:50", arch: "prop.sign.prohibit", v: "regulatory--maximum-speed-limit-50--g1", city: "hn" },
    }],
  };
  let askedUrl = "";
  configure({
    base: "https://example.test/app/",
    fetch: async (u) => {
      askedUrl = u;
      return { ok: true, status: 200, json: async () => fixture };
    },
  });
  const layer = await loadMapillarySigns();
  assert.equal(askedUrl, "https://example.test/app/data/game/mapillary-signs.json");
  assert.equal(layer.count, 1);
  assert.equal(layer.byTile.get(`${tx}/${ty}`)?.length, 1);
  reset();
}

// 2. mapillarySceneSpots: kerb snap, facing traffic, OSM priority, inferred replacement, faces, clearance
{
  const C = {
    origin: ORIGIN,
    half_m: 1500,
    roads: [[2, -200, 0, 200, 0]], // E-W primary road (half-width 6 m)
    buildings: [[80, 1, 120, 5, 140, 5, 140, 20, 120, 20]], // blocks kerb at x=125..140, y=5..20
    water: [[-100, -30, -80, -30, -80, -5, -100, -5]], // blocks kerb at x=-90, y=-7
    land: [],
    rivers: [],
  };
  const sp = createSpace(C, { roads: C.roads });
  const features = [
    // Right side of E->W road (y < 0): x=50, y=-7.5 -> snaps to y = -(5 + 1) = -6 facing west (-1, 0)
    { lon: toLonLat(50, -7.5)[0], lat: toLonLat(50, -7.5)[1], qcvn: "P.127:50", arch: "prop.sign.prohibit" },
    // Left side of E->W road (y > 0): x=20, y=7.5 -> snaps to y = +(5 + 1) = +6 facing east (+1, 0)
    { lon: toLonLat(20, 7.5)[0], lat: toLonLat(20, 7.5)[1], qcvn: "R.122", arch: "prop.sign.prohibit" },
    // Within 10 m of an OSM sign (src: 0) -> dropped (OSM wins)
    { lon: toLonLat(-40, -7.5)[0], lat: toLonLat(-40, -7.5)[1], qcvn: "P.102", arch: "prop.sign.noentry" },
    // > 12 m off road edge -> dropped
    { lon: toLonLat(0, -25)[0], lat: toLonLat(0, -25)[1], qcvn: "W.201", arch: "prop.sign.warn" },
    // Inside a building / water: moved along its street to the nearest kerb with room (owner: no sign seen on a photo is left out)
    { lon: toLonLat(130, 6.5)[0], lat: toLonLat(130, 6.5)[1], qcvn: "W.201", arch: "prop.sign.warn" },
    { lon: toLonLat(-90, -6.5)[0], lat: toLonLat(-90, -6.5)[1], qcvn: "W.201", arch: "prop.sign.warn" },
  ];
  const existing = [
    { kind: "sign", x: -40, y: -6, yaw: 0, codes: [["P.101"]], code: "P.101", src: 0 }, // real OSM
    { kind: "sign", x: 53, y: -6, yaw: 0, codes: [["P.123b"]], code: "P.123b", src: 1 }, // inferred near x=50
    { kind: "plate", model: "sign_street", x: 50, y: -6, yaw: 0, face: "TRÀNG TIỀN", src: 0 }, // plate never blocks or gets dropped
  ];
  const { spots, dropIndices } = mapillarySceneSpots({ features }, C, sp, existing);
  assert.equal(spots.length, 4, "every sign by a street stands, but for the one the map has already");
  for (const q of spots.slice(2)) assert.ok(!sp.hit(q.x, q.y, 0.35) && !sp.wet(q.x, q.y) && sp.clear(q.x, q.y) >= 0.8 && Math.hypot(q.x - (q.x > 0 ? 130 : -90), Math.abs(q.y) - 6.5) < 16, `${q.x} ${q.y}`);
  assert.deepEqual(spots[0].codes, [["P.127", "50"]]);
  assert.equal(spots[0].y, -6.15, "the post 1.15 m off the kerb");
  assert.ok(Math.abs(spots[0].yaw - Math.atan2(-1, 0)) < 1e-6, "right side faces oncoming west (-1, 0)");
  assert.equal(spots[0].src, 4);
  assert.equal(spots[0].mapillary, true);

  assert.equal(spots[1].code, "R.122");
  assert.equal(spots[1].y, 6.15);
  assert.ok(Math.abs(spots[1].yaw - Math.atan2(1, 0)) < 1e-6, "left side faces oncoming east (+1, 0)");

  assert.ok(dropIndices.has(1), "nearby inferred sign (src 1) replaced");
  assert.ok(!dropIndices.has(0), "OSM sign never dropped");
  assert.ok(!dropIndices.has(2), "street-name plate never dropped");
}

// 3. mapillaryTileSpots: z12 tile outside scene square half
{
  const tile = { x: 2000, y: 1500, H: 400, ox: 3000, oy: 0 };
  const cx = (tile.x + 0.5) * 4, cy = (tile.y + 0.5) * 4;
  const mx = cx + 0.05, my = cy - 0.04; // local x = +10 m, y = +8 m
  const road = segGrid([[3, -100, 0, 100, 0]], () => 4);
  const bld = polyGrid([], 2);
  const sp = { road, clear: (x, y, l) => road.clear(x, y, l), hit: (x, y, r) => bld.touch(x, y, r), wet: () => false };
  const layer = {
    byTile: new Map([["2000/1500", [{ mx, my, qcvn: "P.102", arch: "prop.sign.noentry" }]]]),
  };
  const f = { toL: (gx, gy) => [gx, gy] };
  const { spots } = mapillaryTileSpots(layer, tile, sp, [], f, 1500);
  assert.equal(spots.length, 1);
  assert.equal(spots[0].code, "P.102");
  assert.ok(Math.abs(spots[0].x - 10) < 1e-6);
  assert.equal(spots[0].y, 5.15); // hw=4 + kerb=1.15
}

// 4. Section 11 attribution helper
{
  const html = mapillaryCreditHtml((s) => s, (s) => s);
  assert.ok(html.includes(MAPILLARY_URL));
  assert.ok(html.includes("<svg") && html.includes("mly-logo"));
  assert.ok(html.includes("Traffic signs and road surface:<svg") && html.includes("<title>Mapillary</title>"));
  assert.ok(!/OpenStreetMap/i.test(html), "Mapillary credit kept separate from OSM");
}

// 5. Sharded .geojson.gz lazy loading: ensureMapillaryForScene & ensureMapillaryForTile fetch only overlapping shards
{
  const hnPt = toLonLat(40, 10);
  const hcmPt = [106.70098, 10.77689];
  const [hcmMx, hcmMy] = lonLatToMap(hcmPt[0], hcmPt[1]);
  const hcmTile = { x: Math.floor(hcmMx / 4), y: Math.floor(hcmMy / 4) };
  const idx = {
    type: "FeatureCollection",
    license: "ODbL 1.0",
    attribution: "Traffic sign data: Mapillary",
    sources: ["mapillary_points"],
    count: 2,
    features: [],
    shards: [
      { id: "q0", file: "mapillary-signs/q0.geojson.gz", bounds: [105.8, 21.0, 105.9, 21.1], count: 1, bytes: 100 },
      { id: "q1", file: "mapillary-signs/q1.geojson.gz", bounds: [106.6, 10.7, 106.8, 10.85], count: 1, bytes: 100 },
    ],
  };
  const s0 = {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: { type: "Point", coordinates: hnPt }, properties: { qcvn: "P.127:50", arch: "prop.sign.prohibit", city: "hn" } }],
  };
  const s1 = {
    type: "FeatureCollection",
    features: [{ type: "Feature", geometry: { type: "Point", coordinates: hcmPt }, properties: { qcvn: "P.102", arch: "prop.sign.noentry", city: "hcm" } }],
  };
  const fetched = [];
  configure({
    base: "https://example.test/app/",
    fetch: async (u) => {
      fetched.push(u);
      if (u.endsWith("mapillary-signs.json")) return { ok: true, status: 200, json: async () => idx };
      if (u.endsWith("q0.geojson.gz")) return { ok: true, status: 200, arrayBuffer: async () => gzipSync(Buffer.from(JSON.stringify(s0))) };
      if (u.endsWith("q1.geojson.gz")) return { ok: true, status: 200, arrayBuffer: async () => gzipSync(Buffer.from(JSON.stringify(s1))) };
      return { ok: false, status: 404 };
    },
  });
  const layer = await loadMapillarySigns();
  assert.equal(layer.count, 2);
  assert.equal(layer.features.length, 0);
  const nHn = await ensureMapillaryForScene(layer, { origin: ORIGIN, half_m: 1500 });
  assert.equal(nHn, 1);
  assert.equal(layer.features.length, 1);
  assert.deepEqual(fetched, [
    "https://example.test/app/data/game/mapillary-signs.json",
    "https://example.test/app/data/game/mapillary-signs/q0.geojson.gz",
  ]);
  // Re-calling does not refetch
  assert.equal(await ensureMapillaryForScene(layer, { origin: ORIGIN, half_m: 1500 }), 1);
  assert.equal(fetched.length, 2);
  // Tile overlapping HCM fetches q1.geojson.gz
  const nHcm = await ensureMapillaryForTile(layer, hcmTile);
  assert.equal(nHcm, 1);
  assert.equal(layer.features.length, 2);
  assert.equal(fetched[2], "https://example.test/app/data/game/mapillary-signs/q1.geojson.gz");
  assert.equal(await ensureMapillaryForTile(layer, hcmTile), 0, "nothing new: its signs are not laid again");
  { // a tile in two files, asked twice before they are in: each asker is told of both files' signs, once
    const two = indexLayer({ shards: [{ id: "a", file: "mapillary-signs/q1.geojson.gz" }, { id: "b", file: "mapillary-signs/q1.geojson.gz?b" }] });
    const get = () => ({ ok: true, status: 200, arrayBuffer: async () => gzipSync(Buffer.from(JSON.stringify(s1))) }); configure({ base: "https://example.test/", fetch: async (u) => { if (u.endsWith("?b")) await new Promise((r) => setTimeout(r, 20)); return get(); } });
    assert.deepEqual(await Promise.all([ensureMapillaryForTile(two, hcmTile), ensureMapillaryForTile(two, hcmTile)]), [2, 2]); assert.equal(await ensureMapillaryForTile(two, hcmTile), 0);
  }
  reset();
}

// 6. Signs seen at one place stand on one post, in the order of Article 18; one no code is known for is not drawn
{
  const C = { origin: ORIGIN, half_m: 500, roads: [[2, -100, 0, 100, 0]], buildings: [], water: [], land: [], rivers: [] };
  const sp = createSpace(C, { roads: C.roads });
  const features = [
    { lon: toLonLat(30, -7.2)[0], lat: toLonLat(30, -7.2)[1], qcvn: "W.201", arch: "prop.sign.warn" },
    { lon: toLonLat(31.5, -7.2)[0], lat: toLonLat(31.5, -7.2)[1], qcvn: "P.130", arch: "prop.sign.prohibit" },
    { lon: toLonLat(30.4, -7.2)[0], lat: toLonLat(30.4, -7.2)[1], qcvn: "P.127:60", arch: "prop.sign.prohibit" },
    { lon: toLonLat(-30, -7.2)[0], lat: toLonLat(-30, -7.2)[1], qcvn: null, arch: "prop.sign.warn" },
  ];
  const { spots } = mapillarySceneSpots({ features }, C, sp, []);
  assert.equal(spots.length, 1);
  assert.deepEqual(spots[0].codes.map(([c]) => c), ["P.127", "P.130", "W.201"]);
}

{ // no sign seen on a photo is left out: two that face apart stand beside one another; with no room at the kerb it hangs on the pole there; never moved past a junction
  const R = [[2, -200, 0, 200, 0]], base = (b = []) => createSpace({ half_m: 1500, roads: R, buildings: b, water: [], land: [], rivers: [] }, { roads: R }), one = (x, y, h, qcvn = "P.127:50") => ({ x, y, h, qcvn });
  const two = placeSigns([one(50, -6.2, 270), one(51, -6.2, 90, "P.130")], base()).spots; assert.equal(two.length, 2); assert.ok(Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y) > 0.7);
  const n = (...q) => placeSigns(q, base()).spots.length; assert.equal(n(one(50, -6.2, 270), one(70, -6.2, 275)), 1, "one sign, 20 m along"); assert.equal(n(one(50, -6.2, 270), one(80, -6.2, 270)), 2, "30 m on: another"); assert.equal(n(one(50, -6.2, 270), one(55, -6.2, 210)), 1, "its facing read 60 degrees apart");
  const wall = [[80, 1, -200, 5.4, 200, 5.4, 200, 20, -200, 20], [81, 1, -200, -20, 200, -20, 200, -5.4, -200, -5.4]], why = [], full = base(wall); full.hang = hangers([[56, -5.5, 0.15]]);
  const hung = placeSigns([one(50, -6.2, 270)], full, [], { report: (k) => why.push(k) }).spots; assert.equal(why.join(), "on a pole"); assert.ok(hung[0].hung && hung[0].hasPost === false && Math.hypot(hung[0].x - 56, hung[0].y + 5.5) < 0.16);
  const node = { nodes: [{ x: 54, y: 0, e: [0, 1, 2] }], edges: [{ cls: 2 }, { cls: 2 }, { cls: 3 }] }, half = base([[80, 1, 30, 5.4, 70, 5.4, 70, 20, 30, 20], [81, 1, 47, -20, 85, -20, 85, -5.4, 47, -5.4]]);
  const at = (junctions) => placeSigns([one(64, -6.2, 270)], half, [], { junctions }).spots[0]; assert.ok(at(null).x < 47, "the nearest room"); assert.ok(!(at(junctionsOf(node))?.x < 47), "not past the junction"); }
console.log("mapillary tests passed");
