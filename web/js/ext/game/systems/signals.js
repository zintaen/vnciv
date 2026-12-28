// The traffic lights (catalog prop.street.traffic_light, the kit's "signals" pack): one per approach of every signalled
// junction near the camera, in the scene square (the scene's drive graph, live.js setLightGraph) and on the street tiles
// around it (detail/draw.js heads: planned on each tile's own graph, the one its sim drives), placed by world/heads.js.
// The lit lens follows the phase the sim's vehicles obey (world/heads.js headState at Date.now(), the sims' clock):
// opposing approaches green together, crossing ones red. Heads within R of the camera (the player off the square too),
// re-listed every LIST_S; the lenses each frame. world/heads.js comes from live.js with the graph (setLightGraph): its
// core/graph.js and core/traffic.js stay out of the 2.5D atlas, which draws this world with no traffic sim.
import { CircleGeometry, MeshBasicMaterial } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { POST_R, rootedKey } from "../world/place.js";
import { getAsset, kitInfo, loadPack, packOf } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, seeThrough } from "../world/materials.js";

export const R = 220, LIST_S = 0.5, CAP = 400; // m, s, heads drawn at most
const MODEL = "traffic_light", LIT = { red: "#ff3b2f", yellow: "#ffbf1f", green: "#36e07a" };
const STATE_CODE = { red: 0, yellow: 1, green: 2 };

register("scene", { id: "signals", order: 975, build(w) {
  const { C, surface, pool } = w;
  let own = [], near = [], listAt = -1e9, body = null, lens = null, asked = false, H = null;
  let camX = Infinity, camZ = Infinity, camYaw = Infinity, surfAge = 0, polesDirty = true;
  const cachedHeads = []; // cached surface height per head so stationary lights skip spatial queries
  const prevState = new Int8Array(CAP);
  prevState.fill(-1);
  const stats = w.signalStats = { builds: 0, skips: 0, lensUpdates: 0, heads: 0 };
  const sigPose = (hd) => {
    const yaw = H.headYaw(hd.h);
    return { hd, x: hd.x, y: hd.y, yaw, z: surface(hd.x, hd.y) };
  };
  w.setLightGraph = (g, heads) => { // (the scene's own: its nodes inside the square, off its drawn carriageways)
    const h = C.half_m;
    H = heads;
    own = H.signalHeads(g, { keep: (n) => Math.abs(g.nodes[n].x) <= h && Math.abs(g.nodes[n].y) <= h, clear: w.sp ? w.sp.posts || w.sp.clear : null });
    listAt = -1e9;
    polesDirty = true;
    w.settleLights();
  };
  w.settleLights = () => { if (!own.length || !w.sp?.occ) return; H.settleHeads(own, w.sp.posts || w.sp.clear, (x, y) => !!w.sp.occ.hit(x, y, POST_R, (k) => rootedKey(k) || k === "signs" || k === "statue", 0.05, true)); w.sp.occ.set("heads", own.map((q) => [q.x, q.y, POST_R])); /* (they hold their ground as a street tile's do: one walked, drove and flew through them) */ listAt = -1e9; near = []; polesDirty = true; }; // (again when the signs are in: systems/signs.js)
  w.lights = () => near; // (the heads drawn now: the regress checks read their phases)
  function list(t) {
    listAt = t;
    const x = w.camera.position.x, y = -w.camera.position.z, all = own.concat(w.far?.heads?.(x, y, R) || []);
    const next = all.filter((hd) => Math.abs(hd.x - x) < R && Math.abs(hd.y - y) < R).slice(0, CAP);
    let same = next.length === near.length && t - surfAge < 2.0;
    if (same) for (let i = 0; i < next.length; i++) if (next[i] !== near[i]) { same = false; break; }
    near = next;
    stats.heads = near.length;
    if (!same) {
      cachedHeads.length = 0;
      if (H) for (let i = 0; i < near.length; i++) cachedHeads.push(sigPose(near[i]));
      surfAge = t;
      polesDirty = true;
      prevState.fill(-1, 0, CAP);
    }
    if (near.length && !body) {
      const a = getAsset(MODEL);
      if (!a) { if (!asked) { asked = true; const p = packOf(MODEL); if (p) loadPack(p).catch(() => {}); } return; }
      const L = kitInfo(MODEL)?.lights;
      body = pool(a.geometry, seeThrough(a.material), CAP);
      lens = Object.fromEntries(Object.entries(LIT).map(([k, c]) => [k, pool(new CircleGeometry(L?.r || 0.1, 12).translate(...(L?.[k]?.[0] || [0, 3, 0.3])), seeThrough(new MeshBasicMaterial({ color: c, toneMapped: false })), CAP)]));
      polesDirty = true;
    }
  }
  return {
    update() {
      const t = Date.now() / 1000;
      if (Math.abs(t - listAt) > LIST_S) list(t);
      if (!body || !H) return;
      if (!cachedHeads.length && near.length) {
        for (let i = 0; i < near.length; i++) cachedHeads.push(sigPose(near[i]));
        polesDirty = true;
      }
      const cp = w.camera.position, yaw = w.wedgeNow ? w.wedgeNow() : 0;
      const camMoved = Math.hypot(cp.x - camX, cp.z - camZ) > 0.5 || Math.abs(Math.atan2(Math.sin(yaw - camYaw), Math.cos(yaw - camYaw))) > 0.035;
      let lensDirty = polesDirty || camMoved;
      for (let i = 0; i < cachedHeads.length; i++) {
        const st = H.headState(cachedHeads[i].hd, t), code = STATE_CODE[st] ?? 0;
        if (prevState[i] !== code) { prevState[i] = code; lensDirty = true; }
      }
      if (!polesDirty && !camMoved && !lensDirty) {
        stats.skips++;
        return;
      }
      if (polesDirty || camMoved) {
        body.reset();
        for (let i = 0; i < cachedHeads.length; i++) {
          const c = cachedHeads[i];
          tmpQ.setFromAxisAngle(UP, c.yaw);
          tmpM.compose(tmpP.set(c.x, c.z, -c.y), tmpQ, tmpS.set(1, 1, 1));
          body.put(tmpM);
        }
        body.done();
        camX = cp.x; camZ = cp.z; camYaw = yaw;
        polesDirty = false;
        stats.builds++;
      }
      if (lensDirty) {
        for (const k in lens) lens[k].reset();
        for (let i = 0; i < cachedHeads.length; i++) {
          const c = cachedHeads[i];
          tmpQ.setFromAxisAngle(UP, c.yaw);
          tmpM.compose(tmpP.set(c.x, c.z, -c.y), tmpQ, tmpS.set(1, 1, 1)); // (at the post's foot, as the post: they fade as one)
          lens[H.headState(c.hd, t)].put(tmpM);
        }
        for (const k in lens) lens[k].done();
        stats.lensUpdates++;
      }
    },
  };
} });
