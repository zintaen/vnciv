// The traffic lights (catalog prop.street.traffic_light, the kit's "signals" pack): one per approach of every signalled
// junction near the camera, in the scene square (the scene's drive graph, live.js setLightGraph) and on the street tiles
// around it (detail/draw.js heads: planned on each tile's own graph, the one its sim drives), placed by world/heads.js.
// The lit lens follows the phase the sim's vehicles obey (world/heads.js headState at Date.now(), the sims' clock):
// opposing approaches green together, crossing ones red. Heads within R of the camera (the player off the square too),
// re-listed every LIST_S; the lenses each frame. world/heads.js comes from live.js with the graph (setLightGraph): its
// core/graph.js and core/traffic.js stay out of the 2.5D atlas, which draws this world with no traffic sim.
import { CircleGeometry, MeshBasicMaterial } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { getAsset, kitInfo, loadPack, packOf } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP } from "../world/materials.js";

export const R = 220, LIST_S = 0.5, CAP = 400; // m, s, heads drawn at most
const MODEL = "traffic_light", LIT = { red: "#ff3b2f", yellow: "#ffbf1f", green: "#36e07a" };

register("scene", { id: "signals", order: 975, build(w) {
  const { C, surface, pool } = w;
  let own = [], near = [], listAt = -1e9, body = null, lens = null, asked = false, H = null;
  w.setLightGraph = (g, heads) => { // (the scene's own: its nodes inside the square, off its drawn carriageways)
    const h = C.half_m;
    H = heads;
    own = H.signalHeads(g, { keep: (n) => Math.abs(g.nodes[n].x) <= h && Math.abs(g.nodes[n].y) <= h, clear: w.sp ? (x, y) => w.sp.clear(x, y) : null });
    listAt = -1e9;
  };
  w.lights = () => near; // (the heads drawn now: the regress checks read their phases)
  function list(t) {
    listAt = t;
    const x = w.camera.position.x, y = -w.camera.position.z, all = own.concat(w.far?.heads?.(x, y, R) || []);
    near = all.filter((hd) => Math.abs(hd.x - x) < R && Math.abs(hd.y - y) < R).slice(0, CAP);
    if (near.length && !body) {
      const a = getAsset(MODEL);
      if (!a) { if (!asked) { asked = true; const p = packOf(MODEL); if (p) loadPack(p).catch(() => {}); } return; }
      const L = kitInfo(MODEL)?.lights, g = new CircleGeometry(L?.r || 0.1, 12);
      body = pool(a.geometry, a.material, CAP);
      lens = Object.fromEntries(Object.entries(LIT).map(([k, c]) => [k, { at: L?.[k]?.[0] || [0, 3, 0.3], p: pool(g, new MeshBasicMaterial({ color: c, toneMapped: false }), CAP) }]));
    }
  }
  return {
    update() {
      const t = Date.now() / 1000;
      if (Math.abs(t - listAt) > LIST_S) list(t);
      if (!body || !H) return;
      body.reset(); for (const k in lens) lens[k].p.reset();
      for (const hd of near) {
        const z = surface(hd.x, hd.y), yaw = H.headYaw(hd.h);
        tmpQ.setFromAxisAngle(UP, yaw);
        tmpM.compose(tmpP.set(hd.x, z, -hd.y), tmpQ, tmpS.set(1, 1, 1)); body.put(tmpM);
        const L = lens[H.headState(hd, t)], [ax, ay, az] = L.at, c = Math.cos(yaw), s = Math.sin(yaw);
        tmpM.compose(tmpP.set(hd.x + ax * c + az * s, z + ay, -hd.y - ax * s + az * c), tmpQ, tmpS); L.p.put(tmpM);
      }
      body.done(); for (const k in lens) lens[k].p.done();
    },
  };
} });
