// What Mapillary's photos show on the road surface (web/data/game/road-surface/, pipeline/build/mapillary_surface.py: positions
// only, small files of 0.04° each), and the covers and inlets of a street tile made with it (iron.js has the rules).
import { gunzip } from "../../../app/worldbin.js";
import { decodeRoads } from "../../../core/roads.js";
import { segGrid, widthOf } from "../../../core/space.js";
import { lonLatToMap, mapToLonLat, mPerDeg } from "../../../core/util.js";
import { ironSoon } from "./iron.js";
import { E, url, M_PER_UNIT } from "../detail/archive.js";

let index = null; const files = new Map();
const get = async (f) => { const r = await E().fetch(url(`data/game/road-surface/${f}`)); if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`); return r; };
const cell = (k, at) => files.get(k) || files.set(k, get(`${k}.json.gz`).then((r) => r.arrayBuffer()).then(gunzip).then((b) => JSON.parse(new TextDecoder().decode(b))).then((d) => d.points.map(([t, x, y]) => [t, d.at[0] + x * 1e-6, d.at[1] + y * 1e-6]))
  .catch((e) => { files.delete(k); console.warn("game: road surface", e); return []; })).get(k);
/** The things seen in photos in a box of degrees: Promise<[[kind (0 cover, 1 inlet, 2 crossing, 3 stop line), lon, lat]]>, empty when the file cannot be read. */
export async function surfaceSeen(lon0, lat0, lon1, lat1) {
  if (!E().fetch) return []; // (a test that hands out tiles alone)
  const I = await (index ??= get("index.json").then((r) => r.json()).catch((e) => { index = null; console.warn("game: road surface", e); return null; })); if (!I) return [];
  const have = new Set(I.cells), c = I.cell_deg, want = [];
  for (let a = Math.floor(lon0 / c); a <= Math.floor(lon1 / c); a++) for (let b = Math.floor(lat0 / c); b <= Math.floor(lat1 / c); b++) if (have.has(`${a}_${b}`)) want.push(cell(`${a}_${b}`));
  return (await Promise.all(want)).flat().filter(([, x, y]) => x >= lon0 && x <= lon1 && y >= lat0 && y <= lat1);
}

/** The same round a scene's origin {lon, lat}, half m each way: [[kind, x, y]] in its metres. */
export async function seenRound(O, half) {
  const [kx, ky] = mPerDeg(O), L = await surfaceSeen(O.lon - half / kx, O.lat - half / ky, O.lon + half / kx, O.lat + half / ky);
  return L.map(([k, a, b]) => [k, (a - O.lon) * kx, (b - O.lat) * ky]);
}
/** The same for a street tile, in its own metres. */
export async function seenInTile(T) {
  if (!T.map || !T.core?.ways) return []; const h = T.half_m / M_PER_UNIT, C = [-h, h].flatMap((i) => [-h, h].map((j) => mapToLonLat(T.map.x + i, T.map.y + j))), lon = C.map((q) => q[0]), lat = C.map((q) => q[1]);
  return (await surfaceSeen(Math.min(...lon), Math.min(...lat), Math.max(...lon), Math.max(...lat))).map(([k, a, b]) => { const [x, y] = lonLatToMap(a, b); return [k, (x - T.map.x) * M_PER_UNIT, (T.map.y - y) * M_PER_UNIT]; });
}

/** Works out once a drawn street tile's covers and inlets: e.plan.iron, in tile metres, a little later. outside(x, y): off the scene's square and the measured streets; wet(x, y): its water. */
export function tileIron(e, outside, wet) {
  const p = e.plan; if (p.iron) return;
  p.iron = []; if (!p.core?.ways) return;
  const { edges, nodes } = decodeRoads(p.core), road = segGrid(p.roads, (r) => (r[0] <= 4 || r[0] === 6 ? widthOf(r) / 2 : 0));
  ironSoon({ edges, nodes, road, real: (p.seen || []).filter((q) => q[0] < 2), level: e.lift, lift: (row, x, y) => e.liftFor?.(row)?.(x, y) || 0, wet, keep: (x, y) => Math.abs(x) <= e.H && Math.abs(y) <= e.H && outside(x, y) })
    .then((L) => { if (e.died != null) return; p.iron = L; if (e.L) delete e.L.iron; }).catch((q) => console.warn("game: covers of a street tile", e.key, q));
}
