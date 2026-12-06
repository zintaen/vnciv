// Power poles with sagging wires and service drops to the house fronts, street lamps with their glow and their pools of
// light at night. The kit relay (systems/kit.js) swaps the nearest poles for the kit's.
import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, InstancedMesh, LineBasicMaterial, LineSegments, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Points, PointsMaterial } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { getAsset } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, M, merge, instanced } from "../world/materials.js";
import { box } from "../world/meshes.js";

register("scene", { id: "lamps", order: 500, build(w) {
  const { ground, scene, keep, bgeo, F } = w;
  // power poles with sagging wires (one side of secondary/tertiary/residential streets) and street lamps (main roads)
  // G1.6: the poles are the kit's concrete pole (two crossarms at 9.4 and 8.6 m, a transformer) near the player and a
  // matching cheap one farther; the wires hang from the crossarms' insulators (lateral offset, height, sag)
  const poles = [], wires = [], lamps = [], WIRE = [[0.95, 9.55, 0.55], [-0.95, 9.55, 0.6], [0.75, 8.75, 0.75], [-0.75, 8.75, 0.8],
    // the telecom bundle under them (Hà Nội, Sài Gòn: a dozen cables per span, each its own sag)
    [0.35, 7.9, 0.9], [0.4, 7.7, 1.15], [0.3, 7.6, 0.75], [0.45, 7.4, 1.3], [0.25, 7.3, 1.0], [0.5, 7.15, 1.45], [0.38, 6.9, 1.2], [-0.3, 7.5, 1.05]];
  let prev = null;
  for (const [x, y, hd] of F.poles) {
    poles.push([x, y, hd]);
    if (prev && Math.hypot(prev[0] - x, prev[1] - y) < 45) { // the next pole on (most likely) the same street
      const g0 = ground(prev[0], prev[1]), g1 = ground(x, y);
      for (const [o, hgt, sag] of WIRE) {
        const ax = prev[0] + Math.sin(prev[2]) * o, ay = prev[1] - Math.cos(prev[2]) * o, bx = x + Math.sin(hd) * o, by = y - Math.cos(hd) * o;
        for (let k = 0; k < 4; k++) {
          const f0 = k / 4, f1 = (k + 1) / 4, z = (f) => hgt + g0 + (g1 - g0) * f - sag * 4 * f * (1 - f);
          wires.push(ax + (bx - ax) * f0, z(f0), -(ay + (by - ay) * f0), ax + (bx - ax) * f1, z(f1), -(ay + (by - ay) * f1));
        }
      }
    }
    prev = [x, y, hd];
  }
  // service drops: from each pole a few cables sag to the nearest house fronts (the tangle of an old street), up to
  // four per pole within 22 m, bucketed in 25 m cells
  const fr = new Map(), cell = (x, y) => `${Math.floor(x / 25)},${Math.floor(y / 25)}`;
  for (const o of bgeo.kit) { const mx = (o.ax + o.bx) / 2, my = (o.ay + o.by) / 2, k = cell(mx, my); (fr.get(k) || fr.set(k, []).get(k)).push([mx, my, o.g, o.h]); }
  for (const [x, y] of F.poles) {
    const cx = Math.floor(x / 25), cy = Math.floor(y / 25), near = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const f of fr.get(`${cx + i},${cy + j}`) || []) { const d = Math.hypot(f[0] - x, f[1] - y); if (d < 22 && d > 2) near.push([d, f]); }
    near.sort((a, b) => a[0] - b[0]);
    const g0 = ground(x, y);
    near.slice(0, 4).forEach(([d, [fx, fy, fg, fh]], i) => {
      const h0 = g0 + 7.1 + (i % 3) * 0.3, h1 = fg + Math.min(fh - 0.4, 5.2 + (i % 2) * 0.8), sag = 0.25 + d * 0.035;
      for (let k = 0; k < 4; k++) {
        const f0 = k / 4, f1 = (k + 1) / 4, z = (f) => h0 + (h1 - h0) * f - sag * 4 * f * (1 - f);
        wires.push(x + (fx - x) * f0, z(f0), -(y + (fy - y) * f0), x + (fx - x) * f1, z(f1), -(y + (fy - y) * f1));
      }
    });
  }
  lamps.push(...F.lamps);
  w.F = null; // (the furniture plan: the trees, poles and lamps are placed)
  let poleFar = null;
  if (poles.length) {
    poleFar = instanced(merge([[new CylinderGeometry(0.11, 0.18, 10, 6), "#b9b4aa", M(0, 5, 0)], [box(2.2, 0.12, 0.12), "#8f8a80", M(0, 9.4, 0)], [box(1.8, 0.12, 0.12), "#8f8a80", M(0, 8.6, 0)], [box(0.9, 0.7, 0.6), "#8a8d8f", M(0, 6.9, 0.35)]]), new MeshLambertMaterial({ vertexColors: true }), poles.length);
    scene.add(poleFar);
    if (wires.length) { const wg = new BufferGeometry(); wg.setAttribute("position", new BufferAttribute(new Float32Array(wires), 3)); scene.add(new LineSegments(wg, new LineBasicMaterial({ color: "#2a2622" }))); }
  }
  const lampHeads = [];
  let lampM = null, lampHeadM = null, glow = null, pools = null;
  if (lamps.length) {
    const kl = getAsset("street_lamp"); // (the kit's head sits where the procedural one does: z 1.9, y 7.3)
    lampM = kl ? instanced(kl.geometry, kl.material, lamps.length) : instanced(merge([[new CylinderGeometry(0.07, 0.11, 7.5, 6), "#5f666b", M(0, 3.75, 0)], [box(0.08, 0.08, 2), "#5f666b", M(0, 7.4, 1)]]), new MeshLambertMaterial({ vertexColors: true }), lamps.length);
    lampHeadM = new InstancedMesh(box(0.35, 0.14, 0.7), new MeshBasicMaterial({ color: "#d8d4c8" }), lamps.length);
    lamps.forEach(([x, y, hd, sd], i) => {
      const yaw = Math.atan2(-Math.sin(hd) * sd, -Math.cos(hd) * sd), g0 = ground(x, y); // the arm reaches over the road
      tmpQ.setFromAxisAngle(UP, yaw);
      tmpM.compose(tmpP.set(x, g0, -y), tmpQ, tmpS.set(1, 1, 1)); lampM.setMatrixAt(i, tmpM);
      const hx = x + Math.sin(yaw) * 1.9, hz = -y + Math.cos(yaw) * 1.9;
      tmpM.compose(tmpP.set(hx, g0 + 7.3, hz), tmpQ, tmpS); lampHeadM.setMatrixAt(i, tmpM);
      lampHeads.push(hx, g0 + 7.1, hz);
    });
    scene.add(lampM, lampHeadM);
    const gc = document.createElement("canvas"); gc.width = gc.height = 64;
    const gx = gc.getContext("2d"), grd = gx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,220,160,1)"); grd.addColorStop(0.35, "rgba(255,190,110,0.35)"); grd.addColorStop(1, "rgba(255,170,90,0)");
    gx.fillStyle = grd; gx.fillRect(0, 0, 64, 64);
    const gtx = keep(new CanvasTexture(gc));
    const pg = new BufferGeometry(); pg.setAttribute("position", new BufferAttribute(new Float32Array(lampHeads), 3));
    glow = new Points(pg, new PointsMaterial({ size: 6, map: gtx, transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, sizeAttenuation: true }));
    scene.add(glow);
    // a warm pool of light on the street under each lamp (an additive disc, night only)
    pools = new InstancedMesh(new PlaneGeometry(16, 16).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: gtx, color: "#ffcf90", transparent: true, depthWrite: false, blending: AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), lamps.length);
    for (let i = 0; i < lamps.length; i++) { tmpM.compose(tmpP.set(lampHeads[i * 3], lampHeads[i * 3 + 1] - 6.85, lampHeads[i * 3 + 2]), tmpQ.identity(), tmpS.set(1, 1, 1)); pools.setMatrixAt(i, tmpM); }
    pools.computeBoundingSphere(); pools.visible = false;
    scene.add(pools);
  }
  Object.assign(w, { poles, lamps, poleFar, lampM });
  return {
    setDay({ lit: night }) { // (lit: lamps from a sun 0.15 high, systems/sky.js)
      if (lampHeadM) lampHeadM.material.color.set(night > 0.3 ? "#ffe2a8" : "#d8d4c8");
      if (glow) glow.material.opacity = night * (w.chain ? 0.4 : 1); // (the bloom adds its own halo)
      if (pools) { pools.visible = night > 0.05; pools.material.opacity = night * 0.85; }
    },
  };
} });
