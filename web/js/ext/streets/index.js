// Streets at the closest zooms: the world core's OpenStreetMap road graph (web/data/core/roads/<scene>.json, the same
// graph the role-play drives on) inside the 65 role-play scene squares, drawn into the cached map from hex radius
// MIN_RPX: every street, alley and footway at its class width, one-way streets with a centre arrow, mapped traffic
// lights. Outside the squares the national hex roads (layers/) stay the map's roads. Files load when a square first
// comes into view at that zoom (index.json first, ~5 kB).
import { t } from "../../i18n.js";
import { decodeRoads } from "../../core/roads.js";
import { lonLatToMap, EARTH_KM } from "../../core/util.js";

const MIN_RPX = 110; // hex radius css px (≈ 45 m per css px)
const M_PER_UNIT = 200; // world.json: 1 map unit = 0.2 km
// by class 0 motorway/trunk … 4 residential, 5 pedestrian, 6 service/alley, 7 footway/path/steps: width (m), colours
const STYLE = [
  { w: 16, fill: "#f2c66d", edge: "#a77b2c" }, { w: 13, fill: "#f6dc94", edge: "#a98a4a" },
  { w: 11, fill: "#fbf0c8", edge: "#a99a74" }, { w: 9, fill: "#ffffff", edge: "#9d9486" },
  { w: 6.5, fill: "#ffffff", edge: "#a7a092" }, { w: 5, fill: "#ece6f2", edge: "#a99fb4" },
  { w: 3.5, fill: "#f7f5f0", edge: "#b3ac9f" }, { w: 1.4, fill: "#c46a5a", edge: null },
];
const ORDER = [7, 6, 5, 4, 3, 2, 1, 0];

/** Local metres (x east, y north of lon0/lat0) → map units, through lon/lat and the map's projection. */
export function toMap(lon0, lat0) {
  const ky = (EARTH_KM * 1000 * Math.PI) / 180, kx = ky * Math.cos((lat0 * Math.PI) / 180);
  return (x, y) => lonLatToMap(lon0 + x / kx, lat0 + y / ky);
}

/** A decoded scene → {box, paths [Path2D per class], arrows [[x, y, angle]], lights [[x, y]]} in map units. */
function prepare(sc, g) {
  const P = toMap(sc.lon, sc.lat), paths = STYLE.map(() => new Path2D()), arrows = [], lights = [];
  for (const e of g.edges) {
    const p = paths[e.cls], q = e.pts;
    const a = P(q[0], q[1]);
    p.moveTo(a[0], a[1]);
    for (let i = 2; i < q.length; i += 2) { const b = P(q[i], q[i + 1]); p.lineTo(b[0], b[1]); }
    if (e.oneway && e.len > 40 && e.cls <= 6) {
      const m = Math.floor(q.length / 4) * 2, u = P(q[m - 2] ?? q[0], q[m - 1] ?? q[1]), v = P(q[m], q[m + 1]);
      const ang = Math.atan2(v[1] - u[1], v[0] - u[0]) + (e.oneway < 0 ? Math.PI : 0);
      arrows.push([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, ang]);
    }
  }
  for (const n of g.nodes) if (n.ctrl === "traffic_signals") lights.push(P(n.x, n.y));
  return { paths, arrows, lights };
}

export async function install(app) {
  let on = true, index = null, ver = 0;
  const base = new URL("data/core/roads/", document.baseURI);
  const scenes = new Map(); // id → {id, lon, lat, box, state: 0 idle | 1 loading | 2 ready | 3 missing, art}
  const ready = fetch(new URL("index.json", base)).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((d) => {
    index = d;
    for (const [id, s] of Object.entries(d?.scenes || {})) {
      const P = toMap(s.lon, s.lat), h = s.half_m + 150, a = P(-h, h), b = P(h, -h);
      scenes.set(id, { id, lon: s.lon, lat: s.lat, box: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])], state: 0, art: null });
    }
    app.requestDraw?.();
  });
  function load(sc) {
    sc.state = 1;
    fetch(new URL(`${encodeURIComponent(sc.id)}.json`, base)).then((r) => (r.ok ? r.json() : null)).then((doc) => {
      if (!doc) { sc.state = 3; return; }
      sc.art = prepare(sc, decodeRoads(doc));
      sc.state = 2; ver++;
      app.requestDraw?.();
    }).catch(() => { sc.state = 0; }); // offline: ask again next time it is in view
  }

  app.registerStaticLayer({
    id: "streets", z: 54, minRpx: MIN_RPX,
    visible: () => on && !!index,
    sig: () => `${ver}`,
    draw(ctx, vp, w, o) {
      const s = vp.s, k = s / M_PER_UNIT; // css px per metre
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      for (const sc of scenes.values()) {
        const b = sc.box;
        if (b[2] < vp.x0 || b[0] > vp.x1 || b[3] < vp.y0 || b[1] > vp.y1) continue;
        if (sc.state === 0) load(sc);
        if (sc.state !== 2) continue;
        const A = sc.art;
        for (const c of ORDER) if (STYLE[c].edge) { ctx.strokeStyle = STYLE[c].edge; ctx.lineWidth = Math.max(1.2, STYLE[c].w * k + 1.4) / s; ctx.stroke(A.paths[c]); }
        for (const c of ORDER) {
          ctx.strokeStyle = STYLE[c].fill; ctx.lineWidth = Math.max(c === 7 ? 0.6 : 0.8, STYLE[c].w * k) / s;
          if (c === 7) ctx.setLineDash([2 / s, 2 / s]);
          ctx.stroke(A.paths[c]);
          if (c === 7) ctx.setLineDash([]);
        }
        if (o.Rpx >= 250) { // one-way arrows and mapped lights once the streets are wide enough to carry them
          ctx.fillStyle = "#6b6357";
          const r = Math.max(2.2, 3 * k) / s;
          for (const [x, y, a] of A.arrows) {
            if (x < vp.x0 || x > vp.x1 || y < vp.y0 || y > vp.y1) continue;
            const c = Math.cos(a), d = Math.sin(a);
            ctx.beginPath(); ctx.moveTo(x + c * r, y + d * r); ctx.lineTo(x - c * r * 0.6 - d * r * 0.6, y - d * r * 0.6 + c * r * 0.6); ctx.lineTo(x - c * r * 0.6 + d * r * 0.6, y - d * r * 0.6 - c * r * 0.6); ctx.fill();
          }
          for (const [x, y] of A.lights) {
            if (x < vp.x0 || x > vp.x1 || y < vp.y0 || y > vp.y1) continue;
            ctx.fillStyle = "#2a2a2a"; ctx.beginPath(); ctx.arc(x, y, (r * 0.9), 0, 7); ctx.fill();
            ctx.fillStyle = "#e3483c"; ctx.beginPath(); ctx.arc(x, y, r * 0.5, 0, 7); ctx.fill();
          }
        }
      }
    },
  });

  app.ui?.addMapToggle?.({
    id: "streets", group: "transport", icon: "🛣", default: true,
    label: t("Streets (OpenStreetMap)"),
    title: t("Every street, alley and footway of the 65 role-play squares (province centres and former provincial seats) when zoomed in close, from OpenStreetMap: one-way arrows and mapped traffic lights. The same road network the role-play drives on."),
    get: () => on,
    set: (v) => { on = !!v; app.requestDraw?.(); },
  });
  app.streets = { ready, scenes, get index() { return index; } };
}
