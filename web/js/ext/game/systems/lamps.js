// Power poles with sagging wires and service drops to the house fronts, street lamps with their glow and their pools of
// light at night. The kit relay (systems/kit.js) swaps the nearest poles for the kit's.
import { AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, ConeGeometry, CylinderGeometry, DoubleSide, InstancedMesh, LineSegments, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, PointLight, Points, PointsMaterial, ShaderMaterial, SpotLight } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { getAsset } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, M, merge, instanced, seeThrough, wireMat, RAINU } from "../world/materials.js";
import { box } from "../world/meshes.js";

// Night light (owner 2026-12-08: "no shadow when standing under a lamp"; pools of lamp light, dark streets between):
// the lamps nearest the player are real spot lights (the nearest SHADOWED of them cast shadows), every other lamp keeps
// its additive pool on the ground; the shophouses' open fronts spill warm light on the sidewalk (a pool each, the
// nearest SHOPS of them a real point light). The lights stay permanently in the scene from startup with intensity = 0
// during daytime (keeping light counts constant in shaders: zero shader recompilation hitch at dusk or dawn).
// Cost at night in a lit street (an M5, 1440×900): about +2.8 ms at DPR 1 and +3.8 ms at DPR 1.75; a second shadowed
// lamp adds about +0.6 ms (each shadowed light adds a map lookup per lit pixel).
export const NIGHT_LIGHTS = { lamps: 3, shadowed: 1, shops: 2, lamp: 220, shop: 22, open: 0.6, every: 10 };
/** Rooms [x, height, z, colour] the front lights light first when the player is within 30 m (social/hubs3d.js: the clinic,
 *  the police post, the phở shop). */
export const hubFronts = [];

register("scene", { id: "lamps", order: 500, at: { draw: 160 }, build(w) {
  const { ground, baseGround, surface, scene, keep, bgeo, F } = w;
  const gnd = baseGround || ground;
  const lampG = surface ? (x, y) => Math.max(gnd(x, y), surface(x, y) - 0.14) : gnd;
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
      const g0 = gnd(prev[0], prev[1]), g1 = gnd(x, y);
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
    const g0 = gnd(x, y);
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
    poleFar = instanced(merge([[new CylinderGeometry(0.11, 0.18, 10, 6), "#b9b4aa", M(0, 5, 0)], [box(2.2, 0.12, 0.12), "#8f8a80", M(0, 9.4, 0)], [box(1.8, 0.12, 0.12), "#8f8a80", M(0, 8.6, 0)], [box(0.9, 0.7, 0.6), "#8a8d8f", M(0, 6.9, 0.35)]]), seeThrough(new MeshLambertMaterial({ vertexColors: true })), poles.length);
    scene.add(poleFar);
    if (wires.length) { const wg = new BufferGeometry(); wg.setAttribute("position", new BufferAttribute(new Float32Array(wires), 3)); scene.add(new LineSegments(wg, wireMat({ color: "#2a2622" }))); }
  }
  const lampHeads = [];
  let lampM = null, lampHeadM = null, glow = null, pools = null;
  if (lamps.length) {
    const kl = getAsset("street_lamp"); // (the kit's head sits where the procedural one does: z 1.9, y 7.3)
    lampM = kl ? instanced(kl.geometry, seeThrough(kl.material), lamps.length) : instanced(merge([[new CylinderGeometry(0.07, 0.11, 7.5, 6), "#5f666b", M(0, 3.75, 0)], [box(0.08, 0.08, 2), "#5f666b", M(0, 7.4, 1)]]), seeThrough(new MeshLambertMaterial({ vertexColors: true })), lamps.length);
    lampHeadM = new InstancedMesh(box(0.35, 0.14, 0.7).translate(0, 7.3, 1.9), seeThrough(new MeshBasicMaterial({ color: "#d8d4c8" })), lamps.length);
    lamps.forEach(([x, y, hd, sd], i) => {
      const yaw = Math.atan2(-Math.sin(hd) * sd, -Math.cos(hd) * sd), g0 = lampG(x, y); // the arm reaches over the road
      tmpQ.setFromAxisAngle(UP, yaw);
      tmpM.compose(tmpP.set(x, g0, -y), tmpQ, tmpS.set(1, 1, 1)); lampM.setMatrixAt(i, tmpM); lampHeadM.setMatrixAt(i, tmpM); // (the head at the pole's foot too: both fade as one)
      const hx = x + Math.sin(yaw) * 1.9, hz = -y + Math.cos(yaw) * 1.9;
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
  const coneLitU = { value: 0 };
  let cones = null;
  if (lamps.length) {
    const coneGeo = new ConeGeometry(3.4, 6.6, 32, 1, true);
    const coneMat = new ShaderMaterial({
      userData: { gm: { kind: "vfx_lamp_cone", uLit: coneLitU, uRain: RAINU.uRain }, look: false },
      uniforms: { uLit: coneLitU, uRain: RAINU.uRain },
      vertexShader: `varying vec3 vLcN; varying vec3 vLcV; varying float vLcY; varying float vLcD; varying float vLcIn;
        void main() {
          vec4 wp = vec4(position, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vec4 wPos = modelMatrix * wp;
          vec4 mv = viewMatrix * wPos;
          vec3 wN = normal;
          #ifdef USE_INSTANCING
            wN = mat3(instanceMatrix) * wN;
          #endif
          vLcN = normalize(mat3(modelMatrix) * wN);
          vLcV = normalize(cameraPosition - wPos.xyz);
          vLcY = clamp((position.y + 3.3) / 6.6, 0.0, 1.0);
          vLcD = -mv.z;
          vec4 co = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            co = instanceMatrix * co;
          #endif
          vec3 ce = cameraPosition - (modelMatrix * co).xyz; // (the eye from the cone's middle: inside it, or within 2 m of its side, the light would veil the whole picture)
          vLcIn = max(smoothstep(0.0, 2.0, length(ce.xz) - 3.4 * clamp((3.3 - ce.y) / 6.6, 0.0, 1.0)), smoothstep(3.3, 5.3, abs(ce.y)));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform float uLit; uniform float uRain;
        varying vec3 vLcN; varying vec3 vLcV; varying float vLcY; varying float vLcD; varying float vLcIn;
        void main() {
          float nv = abs(dot(normalize(vLcN), normalize(vLcV)));
          float edge = pow(clamp(nv, 0.0, 1.0), 1.65);
          float vert = smoothstep(0.0, 0.55, vLcY) * smoothstep(1.0, 0.78, vLcY);
          float distFade = 1.0 - smoothstep(55.0, 95.0, vLcD);
          float a = edge * vert * distFade * vLcIn * uLit * (0.20 + 0.08 * clamp(uRain, 0.0, 1.0));
          gl_FragColor = vec4(1.0, 0.80, 0.48, min(0.28, a));
        }`,
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false,
    });
    cones = new InstancedMesh(coneGeo, coneMat, lamps.length);
    cones.name = "vfxLampCones";
    cones.castShadow = false; cones.receiveShadow = false;
    for (let i = 0; i < lamps.length; i++) {
      tmpM.compose(tmpP.set(lampHeads[i * 3], lampHeads[i * 3 + 1] - 3.35, lampHeads[i * 3 + 2]), tmpQ.identity(), tmpS.set(1, 1, 1));
      cones.setMatrixAt(i, tmpM);
    }
    cones.computeBoundingSphere(); cones.visible = false;
    if (w.gpu) { w.gpu.fixGeo?.(coneGeo, cones); cones.material = w.gpu.nodeOf?.(coneMat, cones) || coneMat; }
    scene.add(cones);
  }
  // the open shop fronts (a seeded share of the shophouses): a warm pool on the sidewalk 1.6 m out from the front
  const N = NIGHT_LIGHTS, shops = [];
  for (const o of bgeo.kit || []) {
    if (((Math.imul(Math.round(o.x * 10) | 0, 73856093) ^ Math.imul(Math.round(o.y * 10) | 0, 19349663)) >>> 0) / 4294967296 >= N.open) continue;
    const mx = (o.ax + o.bx) / 2, my = (o.ay + o.by) / 2, L = Math.hypot(mx - o.x, my - o.y) || 1, ox = (mx - o.x) / L, oy = (my - o.y) / L;
    shops.push([mx + ox * 1.6, o.g + 2.4, -(my + oy * 1.6)]);
  }
  let shopPools = null;
  if (shops.length && pools) {
    shopPools = new InstancedMesh(new PlaneGeometry(7, 7).rotateX(-Math.PI / 2), pools.material.clone(), shops.length);
    shopPools.material.color.set("#ffb56e");
    shops.forEach(([x, y, z], i) => { tmpM.compose(tmpP.set(x, y - 2.38, z), tmpQ.identity(), tmpS.set(1, 1, 1)); shopPools.setMatrixAt(i, tmpM); });
    shopPools.computeBoundingSphere(); shopPools.visible = false; scene.add(shopPools);
  }
  // the real lights, nearest the player: spots under the lamp heads (the first ones with shadows), points at the fronts;
  // permanently added to scene from startup with intensity 0 when inactive so dusk/dawn never recompiles scene shaders
  const spotSize = w.lodTier === "clean" ? 512 : 1024;
  const spots = [...Array(lamps.length ? N.lamps : 0)].map((_, i) => {
    const s = new SpotLight("#ffc983", 0, 36, 1.1, 0.8, 2);
    if (i < N.shadowed) { s.castShadow = true; s.shadow.autoUpdate = false; s.shadow.needsUpdate = false; s.shadow.mapSize.set(spotSize, spotSize); s.shadow.camera.near = 0.5; s.shadow.camera.far = 30; s.shadow.bias = -0.0004; s.shadow.normalBias = 0.02; s.shadow.radius = 2; }
    scene.add(s, s.target);
    return s;
  });
  const fronts = [...Array(shops.length ? N.shops : 0)].map(() => {
    const p = new PointLight("#ffb36b", 0, 13, 2);
    scene.add(p);
    return p;
  });
  let on = false, lit = 0, k = 0, took = [];
  const zero = tmpM.clone().makeScale(0, 0, 0);
  const nearest = (pts, n, x, z) => { // [index] of the n points nearest (x, z) (pts: flat [x, y, z, …] or [[x, y, z]])
    const best = [];
    const m = Array.isArray(pts[0]) ? pts.length : pts.length / 3;
    for (let i = 0; i < m; i++) {
      const px = Array.isArray(pts[0]) ? pts[i][0] : pts[i * 3], pz = Array.isArray(pts[0]) ? pts[i][2] : pts[i * 3 + 2], d = (px - x) ** 2 + (pz - z) ** 2;
      if (best.length < n || d < best[best.length - 1][0]) { best.push([d, i]); best.sort((a, b) => a[0] - b[0]); if (best.length > n) best.pop(); }
    }
    return best.map((b) => b[1]);
  };
  function place() { // (every N.every draws: the lights go to the lamps and fronts nearest the player)
    const x = w.pl[0], z = -w.pl[1];
    for (const i of took) { tmpM.compose(tmpP.set(lampHeads[i * 3], lampHeads[i * 3 + 1] - 6.85, lampHeads[i * 3 + 2]), tmpQ.identity(), tmpS.set(1, 1, 1)); pools.setMatrixAt(i, tmpM); }
    took = spots.length ? nearest(lampHeads, spots.length, x, z) : [];
    took.forEach((i, j) => {
      const s = spots[j], hx = lampHeads[i * 3], hy = lampHeads[i * 3 + 1], hz = lampHeads[i * 3 + 2];
      if (s.position.x !== hx || s.position.z !== hz) s.shadow.needsUpdate = true; // (moved to another lamp: its shadow now)
      s.position.set(hx, hy, hz); s.target.position.set(hx, hy - 7, hz); s.target.updateMatrixWorld();
      pools.setMatrixAt(i, zero); // (the real light draws this pool itself)
    });
    if (pools) pools.instanceMatrix.needsUpdate = true;
    const rooms = hubFronts.filter((h) => Math.hypot(h[0] - x, h[2] - z) < 30).concat(nearest(shops, fronts.length, x, z).map((i) => shops[i]));
    fronts.forEach((p, j) => { const h = rooms[j]; if (h) { p.position.set(h[0], h[1], h[2]); p.color.set(h[3] || "#ffb36b"); } });
  }
  function light(v) { // (toggle active state without adding/removing lights from scene)
    if (v === on) return;
    on = v;
    if (on) place();
    else {
      for (const s of spots) { s.intensity = 0; if (s.shadow) s.shadow.needsUpdate = false; }
      for (const p of fronts) p.intensity = 0;
    }
  }
  Object.assign(w, { poles, lamps, poleFar, lampM, nightLights: { spots, fronts, cones } });
  const syncCones = () => { if (cones) cones.visible = lit > 0.05 && w.lodTier !== "clean" && w.lampConesOn !== false; };
  return {
    draw() {
      if (!on) return;
      if (k % N.every === 0) place();
      // the lamps' shadow maps in turn, one every second draw (world.js draws the shadows every second frame): each map
      // is at most 4 frames old (a walker's shadow lags 0.07 s at 60 fps) for a quarter of the cost of both every frame
      if (k % 2 === 0) { const s = spots[(k / 2) % N.shadowed]; if (s?.castShadow) s.shadow.needsUpdate = true; }
      k++;
    },
    lodTier() { syncCones(); },
    setDay({ lit: night }) { // (lit: lamps from a sun 0.15 high, systems/sky.js)
      lit = night;
      coneLitU.value = night;
      syncCones();
      if (lampHeadM) lampHeadM.material.color.set(night > 0.3 ? "#ffe2a8" : "#d8d4c8");
      if (glow) glow.material.opacity = night * (w.chain ? 0.4 : 1); // (the bloom adds its own halo)
      if (pools) { pools.visible = night > 0.05; pools.material.opacity = night * 0.85; }
      if (shopPools) { shopPools.visible = night > 0.05; shopPools.material.opacity = night * 0.5; }
      light(night > 0.05);
      const scale = on ? lit : 0;
      for (const s of spots) s.intensity = N.lamp * scale;
      for (const p of fronts) p.intensity = N.shop * scale;
    },
    dispose() {
      for (const s of spots) { s.removeFromParent(); s.target.removeFromParent(); s.shadow?.dispose?.(); s.dispose?.(); }
      for (const p of fronts) { p.removeFromParent(); p.dispose?.(); }
      if (cones) { cones.removeFromParent(); cones.geometry.dispose(); cones.material.dispose(); cones = null; }
      shopPools?.geometry.dispose(); shopPools?.material.dispose();
    },
  };
} });
