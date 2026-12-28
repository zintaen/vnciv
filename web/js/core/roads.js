// core/roads: the one road graph both views use, decoded from web/data/core/roads/<scene>.json (pipeline/build/
// core_roads.py: OSM topology and tags, signs, street-name plates). Pure (no DOM); tested by roads.test.mjs.
// Frame: local metres around the scene origin, x east, y north (the scenes' own frame).

const F = { oneway: 1, reverse: 2, roundabout: 4, bridge: 8, tunnel: 16, unpaved: 32, no_moto: 64, no_car: 128, alley: 256, law_no_moto: 512, walk: 1024, no_walk: 2048, concrete: 4096, covered: 8192 };
export const FLAGS = F;
export const CTRL = ["traffic_signals", "stop", "give_way", "crossing", "mini_roundabout"];

/** The sign groups of QCVN 41:2024/BGTVT (Art. 11) by code prefix, with the placeholder shape and colours the
 *  regulation states (Art. 12 red rims on round and triangular signs, Art. 29 triangles, Art. 33 blue round mandatory
 *  signs with white figures, Art. 38 blue rectangular guide signs with white figures and text). The fills of P, DP, W and S
 *  signs are not in the articles fetched (their Appendices B, C): illustrative placeholders until the art is drawn. */
export const SIGN_GROUPS = {
  P: { group: "prohibition", shape: "circle", rim: "#c8102e", fill: "#ffffff", ink: "#111111" },
  DP: { group: "end of prohibition", shape: "circle", rim: "#111111", fill: "#ffffff", ink: "#111111" },
  W: { group: "warning", shape: "triangle", rim: "#c8102e", fill: "#ffd200", ink: "#111111" },
  R: { group: "mandatory", shape: "circle", rim: null, fill: "#1f5fbf", ink: "#ffffff" },
  I: { group: "guide", shape: "rect", rim: null, fill: "#1f5fbf", ink: "#ffffff" },
  IE: { group: "expressway guide", shape: "rect", rim: null, fill: "#1f5fbf", ink: "#ffffff" },
  S: { group: "supplementary", shape: "rect", rim: "#111111", fill: "#ffffff", ink: "#111111" },
};
/** "P.127:50" | "VN:R.420" → {code: "P.127", value: "50", ...SIGN_GROUPS[prefix]} (unknown prefix → a white plate). */
export function signInfo(raw) {
  const s = String(raw).replace(/^VN:/, ""), [code, value = null] = s.split(":");
  const m = /^([A-Z]+)\./.exec(code), g = (m && SIGN_GROUPS[m[1]]) || SIGN_GROUPS.S;
  return { code, value, ...g };
}

/** The scene's road document → {nodes [{x, y, e: [edge ids], ctrl?, cross?}], edges [{id, a, b, pts (Float64Array flat),
 *  cum, len, cls (0–7), flags, oneway (+1 a→b only, −1 b→a only, 0 both), lanes, lanesF, lanesB, maxspeed (km/h or 0
 *  per direction: maxF, maxB), width (m, the OSM width tag, 0 = none), layer, name, ref, osm, row (its index in the file), room (m between the houses where less than its width, tools/lane_room.mjs; 0 else)}], restr Map("from:node" → [{to, kind, scope}]), signs, plates,
 *  strings, doc}. `keep(cls, flags)` filters edges (default: all).
 * @param {(cls: number, flags: number) => boolean} [keep] */
export function decodeRoads(doc, keep = () => true) {
  const S = doc.strings, str = (i) => (i >= 0 ? S[i] : null), N = doc.nodes;
  const nodes = [];
  for (let i = 0; i < N.length; i += 2) nodes.push({ x: N[i], y: N[i + 1], e: [] });
  const edges = [], map = new Int32Array(doc.edges.length).fill(-1);
  doc.edges.forEach((row, k) => {
    const w = doc.ways[row[2]], [osm, cls, fl, lanes, lf, lb, ms, msf, msb, wdm, layer, name, , ref] = w;
    if (!keep(cls, fl)) return;
    const a = row[0], b = row[1], pts = new Float64Array(row.length - 3 + 4);
    pts[0] = nodes[a].x; pts[1] = nodes[a].y;
    for (let i = 3; i < row.length; i++) pts[i - 1] = row[i];
    pts[pts.length - 2] = nodes[b].x; pts[pts.length - 1] = nodes[b].y;
    const cum = new Float64Array(pts.length / 2);
    for (let i = 1; i < cum.length; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    const oneway = fl & F.oneway ? (fl & F.reverse ? -1 : 1) : 0;
    // lanes per direction: lanes:forward/backward, else lanes (split in two on a two-way road), else 0 (class rule)
    const lanesF = lf || (lanes ? (oneway ? (oneway > 0 ? lanes : 0) : Math.max(1, Math.floor(lanes / 2))) : 0);
    const lanesB = lb || (lanes ? (oneway ? (oneway < 0 ? lanes : 0) : Math.max(1, Math.floor(lanes / 2))) : 0);
    const e = { id: edges.length, a, b, pts, cum, len: cum.at(-1), cls, flags: fl, oneway, lanesF, lanesB,
      maxF: msf || ms, maxB: msb || ms, width: wdm > 0 ? wdm / 10 : 0, layer: layer || (fl & F.tunnel ? -1 : fl & F.bridge ? 1 : 0) /* (untagged: a tunnel is under the street, a bridge over it) */, name: str(name), ref: str(ref), osm, busy: w[18] || 1, laneW: w[19] ? w[19] / 100 : 0, row: k, room: doc.room?.[k] ? doc.room[k] / 10 : 0, lineF: (doc.lines?.[k]?.[0] || 0) / 10, lineB: (doc.lines?.[k]?.[1] || 0) / 10 /* (m before b and before a: the painted stop lines, ext/game/world/heads.js linesBy) */ };
    map[k] = e.id;
    edges.push(e); nodes[a].e.push(e.id); if (b !== a) nodes[b].e.push(e.id);
  });
  for (const e of edges) { const q = doc.only?.[e.row]; if (q) { e.onlyF = q[0]; e.onlyB = q[1]; } } // ([lanes there, bits of those that only turn off], as painted)
  for (const e of edges) if (doc.straight?.includes(e.row)) e.straight = true;
  for (const n in doc.near || {}) nodes[n].near = doc.near[n] / 10; // (m to the nearest house, tools/lane_room.mjs)
  for (const [n, kind, sub] of doc.ctrl) { nodes[n].ctrl = CTRL[kind]; if (sub != null) nodes[n].cross = sub; } // (a crossing's crossing=*: 1 marked, 2 unmarked, 3 signals, 0 untagged)
  const restr = new Map();
  for (const [f, n, t, kind, scope = null] of doc.restrictions) {
    if (map[f] < 0 || map[t] < 0) continue;
    const k = `${map[f]}:${n}`;
    (restr.get(k) || restr.set(k, []).get(k)).push({ to: map[t], kind, scope });
  }
  const signs = doc.signs.map(([code, x, y, h, e, src]) => ({ ...signInfo(code), raw: code, x, y, h, e: e >= 0 ? map[e] : -1, src }));
  const plates = doc.plates.map(([s, x, y, h]) => ({ name: S[s], x, y, h }));
  return { nodes, edges, restr, signs, plates, strings: S, doc };
}

/** The road classes vehicles drive (0–4): the one filter every drive graph decodes with (core/simworker.js graphFor,
 *  the role-play's live.js and its detail tiles). */
export const DRIVEN = (cls) => cls <= 4;

/** May a vehicle travel edge e in direction dir (+1 a→b, −1 b→a)? */
export const allowed = (e, dir) => !e.oneway || e.oneway === dir;

/** Does a turn restriction forbid going from edge `from` through node n into edge `to`, for a vehicle group
 *  ("bike" | "car" | "big")? Time-conditional restrictions (restriction:conditional) are not applied (stated). */
export function forbidden(restr, from, n, to, group = "car") {
  const list = restr?.get(`${from}:${n}`);
  if (!list) return false;
  let only = null;
  for (const r of list) {
    if (r.scope && /conditional/.test(r.scope)) continue;
    if (r.scope && /except=[^;]*(motorcycle|moped)/.test(r.scope) && group === "bike") continue;
    if (r.scope && /restriction:(hgv|bus|motorcar)/.test(r.scope) && group === "bike") continue;
    if (r.kind.startsWith("only_")) only = r.to;
    else if (r.to === to) return true;
  }
  return only != null && only !== to;
}

/** Fetch and decode a scene's roads (null when the file is missing: callers keep their fallback).
 * @param {string} id
 * @param {{base?: string, fetch?: typeof fetch, keep?: (cls: number, flags: number) => boolean}} [opts] */
export async function loadRoads(id, { base = "data/core/roads/", fetch: f = globalThis.fetch, keep } = {}) {
  try {
    const r = await f(`${base}${encodeURIComponent(id)}.json`);
    if (!r.ok) return null;
    return decodeRoads(await r.json(), keep);
  } catch { return null; }
}
