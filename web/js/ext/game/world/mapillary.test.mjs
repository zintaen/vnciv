// node web/js/ext/game/world/mapillary.test.mjs — separate ODbL Mapillary traffic-sign layer: loading,
// z12 tile indexing, kerb placement (OSM wins, inferred signs replaced, buildings/water avoided), Section 11 credit.
import assert from "node:assert/strict";
import {
  configure,
  reset,
  loadMapillarySigns,
  mapillarySceneSpots,
  mapillaryTileSpots,
  mapillaryCreditHtml,
  MAPILLARY_URL,
} from "./mapillary.js";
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
    // Inside building / water -> dropped
    { lon: toLonLat(130, 6.5)[0], lat: toLonLat(130, 6.5)[1], qcvn: "W.201", arch: "prop.sign.warn" },
    { lon: toLonLat(-90, -6.5)[0], lat: toLonLat(-90, -6.5)[1], qcvn: "W.201", arch: "prop.sign.warn" },
  ];
  const existing = [
    { kind: "sign", model: "sign_prohibit", x: -40, y: -6, yaw: 0, face: null, code: "P.101", src: 0 }, // real OSM
    { kind: "sign", model: "sign_prohibit", x: 53, y: -6, yaw: 0, face: "#P.123b", code: "P.123b", src: 1 }, // inferred near x=50
    { kind: "plate", model: "sign_street", x: 50, y: -6, yaw: 0, face: "TRÀNG TIỀN", src: 0 }, // plate never blocks or gets dropped
  ];
  const { spots, dropIndices } = mapillarySceneSpots({ features }, C, sp, existing);
  assert.equal(spots.length, 2, "only the 2 clear Mapillary signs survive");
  assert.equal(spots[0].face, "#v50");
  assert.equal(spots[0].model, "sign_prohibit");
  assert.equal(spots[0].y, -6);
  assert.ok(Math.abs(spots[0].yaw - Math.atan2(-1, 0)) < 1e-6, "right side faces oncoming west (-1, 0)");
  assert.equal(spots[0].src, 4);
  assert.equal(spots[0].mapillary, true);

  assert.equal(spots[1].face, "#stop");
  assert.equal(spots[1].y, 6);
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
  assert.equal(spots[0].model, "sign_noentry");
  assert.ok(Math.abs(spots[0].x - 10) < 1e-6);
  assert.equal(spots[0].y, 5); // hw=4 + kerb=1
}

// 4. Section 11 attribution helper
{
  const html = mapillaryCreditHtml((s) => s, (s) => s);
  assert.ok(html.includes(MAPILLARY_URL));
  assert.ok(html.includes("<svg") && html.includes("mly-logo"));
  assert.ok(html.includes("Traffic sign data: Mapillary"));
  assert.ok(!/OpenStreetMap/i.test(html), "Mapillary credit kept separate from OSM");
}

console.log("mapillary tests passed");
