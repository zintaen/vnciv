// The kit relay (G1.6): the kit near the player, relaid every ~40 m (25 m on phones) into per-asset instance buffers
// (kput) and rebucketed by distance band and view wedge as the camera moves (kbucket); farSet / farFill keep a static
// mesh's instances within FAR_R of the player; pool: an instanced mesh refilled every frame (vehicles, people,
// animals). The kit houses and blocks are the houses system's (systems/houses.js kitHouse, kitBlock).
import { DynamicDrawUsage, InstancedBufferAttribute, MeshLambertMaterial, Vector3 } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { lodBands, lodFade } from "../look/lod.js";
import { getAsset, lodEntry, lodFull, needLevel } from "../assets.js";
import { tmpM, tmpQ, tmpS, tmpP, UP, instanced, FACADE_KIT, KITU, holed } from "../world/materials.js";
import { kitHouse, kitBlock, blockCost, hk, FRONT_P } from "./houses.js";
import { frontProps, frontKey, frontOrder } from "../world/place.js";

register("scene", { id: "kit", order: 600, at: { draw: 100 }, build(w) {
  const { phone, gpu, scene, camera, renderer, sun, SH, bgeo, poles, surface } = w;
  // --- G1.6: the kit near the player, relaid every ~40 m (25 m on phones): the modular nhà ống (shop front, upper floors
  // by a hash: plain, balcony or window cage; the roof by geom.js's roof rule with water tanks and antennas), the things
  // in front of the shops (pot plants, a vertical sign, a food cart with stools, plastic stools) and the kit poles. The
  // houses are the nearest KIT_CAP within KIT_R; their box fronts and roofs are dropped by the shader within kitR.
  // (the look's clean tier: the phone's ranges; on a phone four fifths of them)
  let KIT_R, KIT_CAP, POLE_R, POLE_CAP, BLOCK_R, BLOCK_COST;
  const ranges = () => {
    const lite = phone || w.lodTier === "clean", f = phone && w.lodTier === "clean" ? 0.8 : 1;
    [KIT_R, KIT_CAP, POLE_R, POLE_CAP, BLOCK_R, BLOCK_COST] = lite ? [110 * f, 120 * f, 70 * f, 14, 100 * f, 1600 * f] : [170, 380, 140, 40, 150, 3600]; // (real: the kit's facade modules to ~170 m (blocks 150 m), the textured boxes beyond)
    w.FAR_R = (lite ? 380 : 650) * f; // small things (tanks, poles, lamp posts) beyond it are not drawn
  };
  ranges();
  // G1.7: the big-city blocks (geom.js `blocks`: shophouse blocks, glass towers, colonial-era facades) within BLOCK_R,
  // nearest first, up to BLOCK_COST facade modules
  const hasMid = !!getAsset("mr_shop"), kitHouses = !getAsset("no_shop") ? [] : bgeo.kit, kitBlocks = hasMid ? bgeo.blocks : [];
  const kmat0 = holed(new MeshLambertMaterial({ vertexColors: true }), "kit"), kmat = gpu ? gpu.nodeOf(kmat0) : kmat0; // (WebGPU: its node version, gpu.js)
  const kits = new Map(); // asset → {name, buf}
  const kms = new Map(); // asset@level → {m, cap} (its instanced mesh)
  const kput = (name, x, y, z, yaw, sx, sy, sz, a, b) => {
    let o = kits.get(name);
    if (!o) { if (!getAsset(name)) return; kits.set(name, (o = { name, buf: [] })); }
    o.buf.push(x, y, z, yaw, sx, sy, sz, a || null, b || null);
  };
  const WHITE = [1, 1, 1], NOFADE = [0, 0, 0, 0];
  // LOD (look/lod.js over lod.json): each asset's instances go to the level of their distance band from the camera,
  // rebucketed every KB_STEP m the camera moves; within the step (+ 10 %) of a band's edge an instance is in both
  // levels, which the shader crossfades by the camera's own distance (no popping)
  const LOD_MIN_D = 30; // (m: the first LOD edge is never nearer: a dithered crossfade a few metres away shows)
  const KB_STEP = 6, kbAt = [Infinity, Infinity, 0];
  // the view's wedge on the ground (the camera's heading ± half the horizontal field + 25°): instances outside it (and
  // over 30 m off) are left out of a bucket; a turn of more than 8° rebuckets
  const wedge = { fx: 0, fz: -1, cos: -1 }, fwd = new Vector3();
  function wedgeNow() {
    camera.getWorldDirection(fwd); const L = Math.hypot(fwd.x, fwd.z) || 1;
    wedge.fx = fwd.x / L; wedge.fz = fwd.z / L;
    const hh = Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect) + (25 * Math.PI) / 180;
    wedge.cos = hh >= Math.PI ? -1 : Math.cos(hh);
    return Math.atan2(wedge.fx, wedge.fz);
  }
  // the shadow camera's box around the player (view()), as a circle on the ground with room for the sun's slant
  const inShadow = (x, z) => Math.hypot(x - sun.target.position.x, z - sun.target.position.z) < SH * 1.6 + 10;
  const inWedge = (dx, dz, d) => d < 30 || (dx * wedge.fx + dz * wedge.fz) / d >= wedge.cos;
  const turned = (at) => { const y = wedgeNow(); return Math.abs(Math.atan2(Math.sin(y - at[2]), Math.cos(y - at[2]))) > (8 * Math.PI) / 180; };
  /** relay() → per asset: its instance matrices and paints (the buffers kput filled), then kbucket(). */
  function kflush() {
    for (const o of kits.values()) {
      const n = o.buf.length / 9, f = o.buf;
      if (!o.mx || o.mx.length < n * 16) { o.mx = new Float32Array(n * 16 + 64); o.pa = new Float32Array(n * 3 + 12); o.pb = new Float32Array(n * 3 + 12); }
      for (let i = 0; i < n; i++) {
        const q = i * 9;
        tmpM.compose(tmpP.set(f[q], f[q + 1], f[q + 2]), tmpQ.setFromAxisAngle(UP, f[q + 3]), tmpS.set(f[q + 4], f[q + 5], f[q + 6]));
        tmpM.toArray(o.mx, i * 16); o.pa.set(f[q + 7] || WHITE, i * 3); o.pb.set(f[q + 8] || WHITE, i * 3);
      }
      o.n = n; o.buf.length = 0;
    }
    kbAt[0] = Infinity; kbucket();
  }
  function kbucket() {
    const cx = camera.position.x, cz = camera.position.z;
    if (Math.hypot(cx - kbAt[0], cz - kbAt[1]) < KB_STEP && !turned(kbAt)) return;
    kbAt[0] = cx; kbAt[1] = cz; kbAt[2] = wedgeNow();
    const used = new Set(), fovY = (camera.fov * Math.PI) / 180, viewH = renderer.domElement.clientHeight || renderer.domElement.height || 900;
    for (const o of kits.values()) {
      const n = o.n || 0, X = o.mx, e = lodEntry(o.name), cfg = { fovY, viewH, tier: w.lodTier, minD: LOD_MIN_D };
      const bands = e ? lodBands(e, cfg) : [{ level: 0, from: 0, to: Infinity }];
      // a coarser level that some instance here falls in but is not loaded: fetch its file (after the first frame;
      // until it lands the finer level covers its band: more triangles for a moment, never less detail)
      const F = w.levelsOn && lodFull(o.name);
      if (F && F.lods.length > (e?.lods.length || 1)) for (const b of lodBands(F, cfg)) {
        if (!b.level || e?.lods.some((l) => l.level === b.level)) continue;
        const lo = b.from * 0.9 - KB_STEP, hi = b.to * 1.1 + KB_STEP;
        for (let i = 0; i < n; i++) {
          const dx = X[i * 16 + 12] - cx, dz = X[i * 16 + 14] - cz, d = Math.hypot(dx, dz);
          if (d >= lo && d < hi && inWedge(dx, dz, d)) { needLevel(o.name, b.level); break; }
        }
      }
      const cast = !FACADE_KIT.test(o.name); // (facades and roofs: the box casts the shadow)
      for (const b of bands) {
        const key0 = b.level ? `${o.name}@${b.level}` : o.name, fade = e ? lodFade(b) : NOFADE;
        const lo = b.from * 0.9 - KB_STEP, hi = b.to * 1.1 + KB_STEP;
        // two meshes per level: the instances inside the shadow box cast, the rest do not (the shadow pass then draws
        // only what can reach the shadow map)
        const pick = [[], []];
        for (let i = 0; i < n; i++) {
          const dx = X[i * 16 + 12] - cx, dz = X[i * 16 + 14] - cz, d = Math.hypot(dx, dz);
          if (d >= lo && d < hi && inWedge(dx, dz, d)) pick[cast && inShadow(X[i * 16 + 12], X[i * 16 + 14]) ? 1 : 0].push(i);
        }
        for (const s of [0, 1]) {
          const key = s ? `${key0}|s` : key0, list = pick[s];
          let k = kms.get(key);
          if (!k) kms.set(key, (k = { m: null, cap: 0 }));
          if (list.length > k.cap) { // grow (a new geometry over the kit's shared buffers, with room for its paints and fades)
            if (k.m) { scene.remove(k.m); k.m.geometry.dispose(); k.m.dispose(); }
            k.cap = Math.ceil(list.length * 1.4) + 8;
            k.m = instanced(getAsset(key0).geometry, kmat, k.cap, !!s);
            k.m.geometry.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(k.cap * 4), 4));
            k.m.receiveShadow = true; k.m.userData.cast0 = k.m.castShadow; k.m.castShadow &&= w.lodTier !== "clean"; scene.add(k.m);
          }
          if (!k.m) continue;
          const m = k.m, IM = m.instanceMatrix.array, A = m.geometry.attributes.paintA, B = m.geometry.attributes.paintB, F = m.geometry.attributes.lodF;
          list.forEach((i, j) => { IM.set(X.subarray(i * 16, i * 16 + 16), j * 16); A.array.set(o.pa.subarray(i * 3, i * 3 + 3), j * 3); B.array.set(o.pb.subarray(i * 3, i * 3 + 3), j * 3); F.array.set(fade, j * 4); });
          m.count = list.length; m.visible = list.length > 0; used.add(key);
          m.instanceMatrix.needsUpdate = A.needsUpdate = B.needsUpdate = F.needsUpdate = true;
          if (list.length) m.computeBoundingSphere();
        }
      }
    }
    for (const [key, k] of kms) if (!used.has(key) && k.m) { k.m.count = 0; k.m.visible = false; }
  }
  /** Instances of a static mesh within FAR_R of the player only (refilled by relay()): keeps its full set aside. */
  const farSets = [];
  function farSet(m, k = 1) {
    if (!m) return;
    const g = m.geometry, attrs = Object.entries(g.attributes).filter(([, a]) => a.isInstancedBufferAttribute).map(([k, a]) => [a, a.array.slice(0, m.count * a.itemSize)]);
    farSets.push({ m, k, n: m.count, mx: m.instanceMatrix.array.slice(0, m.count * 16), col: m.instanceColor?.array.slice(0, m.count * 3), attrs });
  }
  function farFill(x, y) {
    for (const f of farSets) {
      const { m, mx } = f;
      let j = 0;
      for (let i = 0; i < f.n; i++) {
        if (Math.hypot(mx[i * 16 + 12] - x, mx[i * 16 + 14] + y) > w.FAR_R * f.k) continue;
        m.instanceMatrix.array.set(mx.subarray(i * 16, i * 16 + 16), j * 16);
        if (f.col) m.instanceColor.array.set(f.col.subarray(i * 3, i * 3 + 3), j * 3);
        for (const [a, src] of f.attrs) a.array.set(src.subarray(i * a.itemSize, (i + 1) * a.itemSize), j * a.itemSize);
        j++;
      }
      m.count = j; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
      for (const [a] of f.attrs) a.needsUpdate = true;
      m.computeBoundingSphere();
    }
  }
  const kitStats = { houses: 0, blocks: 0, modules: 0, r: 0, poles: 0 };
  function relay(x, y) {
    const { clutter, fillTanks, poleFar, FAR_R } = w;
    if (w.kitAt && Math.hypot(x - w.kitAt[0], y - w.kitAt[1]) < (phone ? 25 : 40)) return;
    w.kitAt = [x, y];
    const near = (list, R) => { const c = []; for (let i = 0; i < list.length; i++) { const o = list[i], d = (o.x - x) ** 2 + (o.y - y) ** 2; if (d < (R + 30) ** 2) c.push([d, i]); } return c.sort((a, b) => a[0] - b[0]); };
    const cut = (c, n, R) => (n < c.length ? (n ? (Math.sqrt(c[n - 1][0]) + Math.sqrt(c[n][0])) / 2 : Math.sqrt(c[0][0]) - 0.01) : R + 30); // halfway to the first one left out
    const c = near(kitHouses, KIT_R), cb = near(kitBlocks, BLOCK_R);
    let n = 0, nb = 0, cost = 0;
    while (n < c.length && n < KIT_CAP && c[n][0] < KIT_R * KIT_R) n++;
    while (nb < cb.length && cb[nb][0] < BLOCK_R * BLOCK_R && cost + blockCost(kitBlocks[cb[nb][1]]) <= BLOCK_COST) cost += blockCost(kitBlocks[cb[nb++][1]]);
    const r = !getAsset("no_shop") && bgeo.kit.length ? 0 : Math.max(0, Math.min(cut(c, n, KIT_R), cut(cb, nb, BLOCK_R))), r2 = r * r; // (one drop radius: every kit house and block inside it is drawn)
    let nh = 0, nbk = 0;
    clutter?.reset();
    for (let q = 0; q < n && c[q][0] < r2; q++, nh++) kitHouse(w, kitHouses[c[q][1]]);
    for (let q = 0; q < nb && cb[q][0] < r2; q++, nbk++) kitBlock(w, kitBlocks[cb[q][1]]);
    KITU.uKit.value.set(x, y, r);
    fillTanks(x, y, r, FAR_R * 0.45);
    // poles: the kit's model for the nearest ones, the light one for the rest
    let np = 0;
    const kitPole = getAsset("pole_transformer") ? poles.map((p, i) => [(p[0] - x) ** 2 + (p[1] - y) ** 2, i]).filter((d) => d[0] < POLE_R * POLE_R).sort((a, b) => a[0] - b[0]).slice(0, POLE_CAP) : [];
    const isKit = new Set(kitPole.map((d) => d[1]));
    poles.forEach(([px, py, hd], i) => {
      if (isKit.has(i)) { kput("pole_transformer", px, surface(px, py), -py, hd - Math.PI / 2, 1, 1, 1); return; }
      if (Math.hypot(px - x, py - y) > FAR_R) return;
      tmpM.compose(tmpP.set(px, surface(px, py), -py), tmpQ.setFromAxisAngle(UP, hd - Math.PI / 2), tmpS.set(1, 1, 1)); poleFar.setMatrixAt(np++, tmpM);
    });
    farFill(x, y);
    w.signs?.relay(x, y, kput);
    if (poleFar) { poleFar.count = np; poleFar.instanceMatrix.needsUpdate = true; poleFar.computeBoundingSphere(); }
    const mods = [...kits.values()].reduce((s, o) => s + o.buf.length / 9, 0);
    kflush(); clutter?.flush();
    Object.assign(kitStats, { houses: nh, blocks: nbk, modules: mods, r: Math.round(r), poles: isKit.size });
  }
  function pool(g, mat, cap, blob = true) { // (blob: a soft contact shadow under each instance, systems/blobs.js)
    const m = instanced(g, mat, cap);
    m.userData.blob = blob;
    m.instanceMatrix.setUsage(DynamicDrawUsage); scene.add(m); // (frustum-culled by the camera and the shadow pass: done() refits its sphere)
    const A = m.geometry.attributes.paintA, B = m.geometry.attributes.paintB;
    let n = 0;
    return {
      m, ok: () => n < cap, reset() { n = 0; },
      put(mx, pa) { // (none beyond 0.6 × FAR_R of the camera or outside the view wedge: people and vehicles are dots there)
        const dx = mx.elements[12] - camera.position.x, dz = mx.elements[14] - camera.position.z, d = Math.hypot(dx, dz);
        if (d > w.FAR_R * 0.6 || !inWedge(dx, dz, d)) return;
        m.setMatrixAt(n, mx); if (A && pa) { A.setXYZ(n, pa[0][0], pa[0][1], pa[0][2]); B.setXYZ(n, pa[1][0], pa[1][1], pa[1][2]); } n++; },
      done() { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; if (A) A.needsUpdate = B.needsUpdate = true; if (n) m.computeBoundingSphere(); },
    };
  }
  // the shops' front things take their ground (world/place.js occupancy) when something asks near them, drawn or not:
  // a parked vehicle or a life group never stands in a row of the shop's bikes beyond the relay's reach
  const fronts = new Map(), FC = 16;
  for (const o of kitHouses) { const k = Math.floor(o.x / FC) * 100003 + Math.floor(o.y / FC); (fronts.get(k) || fronts.set(k, []).get(k)).push(o); }
  const near = (x, y, R, f) => { for (let i = Math.floor((x - R) / FC); i <= Math.floor((x + R) / FC); i++) for (let j = Math.floor((y - R) / FC); j <= Math.floor((y + R) / FC); j++) for (const o of fronts.get(i * 100003 + j) || []) f(o); };
  /** House o's front things on the ground, its earlier neighbours' first (world/place.js frontProps keeps off those). */
  const fill = (o) => { if (w.sp.occ.has(frontKey(o))) return; near(o.x, o.y, 30, (q) => { if (frontOrder(q, o) < 0 && Math.hypot(q.x - o.x, q.y - o.y) < 30) fill(q); }); frontProps(o, w.sp, hk, FRONT_P); };
  if (w.sp?.occ) { w.sp.occ.need = (x, y, R) => near(x, y, R + 14, fill); w.fillFront = fill; }
  Object.assign(w, { hasMid, kitHouses, kitBlocks, kput, wedgeNow, inShadow, inWedge, turned, farSet, pool, kitStats });
  return {
    draw: kbucket,
    view: (x, y) => relay(x, y),
    follow: (x, y) => relay(x, y), // (off the square: the street tiles' signs and plates, world/signs.js more)
    levels() { kbAt[0] = Infinity; },
    levelsOn() { kbAt[0] = Infinity; },
    lodTier: ranges,
  };
} });
