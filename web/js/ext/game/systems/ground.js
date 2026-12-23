// The ground: a warm paved base with a faint grain (and the ground bake), the parks, the water, islands and reefs, the
// rivers, the streets (sidewalk band, kerb line, carriageway, zebras and markings) and the rail; the water's shader.
import { BufferAttribute, BufferGeometry, Color, DoubleSide, HalfFloatType, LinearFilter, MeshLambertMaterial, Mesh, PerspectiveCamera, Plane, PlaneGeometry, Vector2, Vector3, WebGLRenderTarget } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { polygons, polygonBorders, ribbons, zebras, markings, offsetRow, topOf } from "../geom.js";
import { setSky as groundSky } from "../ground.js";
import { kitInfo } from "../assets.js";
import { rng } from "../logic.js";
import { ROAD, GROUND, WATER, PARK, WALK, KERB, geo, noiseTex, groundBake, GB, grounded, waterMat, RAINU } from "../world/materials.js";
import { PAVE, SIDEWALK, ROAD_W, lanesOn, polyGrid, segGrid } from "../../../core/space.js";
import { free } from "../../../core/util.js";
import { SURF, surfaced } from "../lmdraw.js";
import { wear, track } from "../look/shade.js";
import { isSoftwareGpu, rendererName } from "../look/tier.js";
import { buildTerrainMesh } from "../world/terrain_mesh.js";
import { bridgeStructures, BRIDGE_SIDEWALK } from "../world/bridges.js";

function drop() { free(this.array); this.array = null; }

/** Build carved terrain + quay wall geometries in an isolated scope so spatial water/ramp grids do not outlive build(). */
function buildCarvedGround(C, half, size, relief, ground0, hasWater, hasRelief) {
  let waterAt = null;
  if (hasWater) {
    const wPoly = polyGrid(C.water || []);
    const lPoly = C.land?.length ? polyGrid(C.land) : null;
    const rSegs = (C.rivers || []).some((r) => r[0] > 0)
      ? segGrid((C.rivers || []).filter((r) => r[0] > 0), (r) => Math.min(r[0], 400) / 2)
      : null;
    waterAt = (e, n) => {
      if (lPoly && lPoly.inside(e, n) >= 0) return null;
      const inPoly = wPoly.inside(e, n) >= 0;
      const inRiver = rSegs ? rSegs.clear(e, n, 1) < 0 : false;
      if (!inPoly && !inRiver) return null;
      return { level: ground0(e, n) + (inPoly ? 0.12 : 0.11), atSea: false };
    };
  }
  const res = hasWater ? 96 : 48;
  let onRamp = null;
  if (hasRelief && relief > 4 && C.roads?.length) {
    const rampLines = [];
    for (const r of C.roads) {
      if (r[0] > 4 || r.length < 5 || (C.edges?.get(r.src)?.flags & 8)) continue;
      for (let i = 1; i + 3 < r.length; i += 2) {
        const ax = r[i], ay = r[i + 1], bx = r[i + 2], by = r[i + 3], L = Math.hypot(bx - ax, by - ay);
        if (L > 1 && Math.abs(ground0(bx, by) - ground0(ax, ay)) > Math.max(1.2, L * 0.075)) {
          rampLines.push([r[0], ax, ay, bx, by]);
        }
      }
    }
    if (rampLines.length) {
      const rg = segGrid(rampLines, (r) => (r.w ?? ROAD_W[r[0]] ?? 4) * 0.5 + 2 + (2 * size) / res);
      onRamp = (e, n) => rg.clear(e, n, 1) < 0;
    }
  }
  const tm = buildTerrainMesh({
    half,
    size,
    res,
    ground0: (e, n) => ground0(e, n) - 0.3,
    waterAt,
    sea: false,
    onRamp,
    hasRelief,
    needHeightAt: false,
  });
  const gg = new BufferGeometry();
  gg.setAttribute("position", new BufferAttribute(tm.terrain.position, 3));
  gg.setAttribute("uv", new BufferAttribute(tm.terrain.uv, 2));
  gg.setIndex(new BufferAttribute(tm.terrain.index, 1));
  gg.computeVertexNormals();
  gg.userData.own = true;
  for (const k in gg.attributes) gg.attributes[k].onUpload(drop);
  gg.index?.onUpload(drop);
  let wallGeo = null;
  if (tm.walls?.index?.length) wallGeo = geo(tm.walls, false);
  else if (tm.walls) free(tm.walls.position, tm.walls.color, tm.walls.uv, tm.walls.index);
  return { gg, wallGeo };
}

register("scene", { id: "ground", order: 100, pause: true, at: { draw: 50 }, build(w) {
  const { C, half, relief, ground0, ground, sea, allB, scene, camera, renderer, keep, aniso, zebraW } = w;
  // ground: a warm paved base with a faint grain (marching-squares carved riverbanks + fine relief where present)
  const size = half * 2 + 1200;
  const hasWater = !sea && !!(C.water?.length || C.rivers?.length);
  const hasRelief = w.hasRelief ?? (relief > 15);
  let gg, wallGeo = null;
  if (!sea && hasRelief) {
    ({ gg, wallGeo } = buildCarvedGround(C, half, size, relief, ground0, hasWater, hasRelief));
  } else {
    gg = new PlaneGeometry(size, size, 1, 1);
    gg.rotateX(-Math.PI / 2);
    gg.translate(0, -0.3, 0);
    const uv = gg.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * size) / 40, (uv.getY(i) * size) / 40);
  }
  const gtex = keep(noiseTex(3, 236, 12)); gtex.anisotropy = aniso;
  const tb0 = performance.now();
  GB.uGB.value = keep(groundBake(C, allB, half, 1024)); GB.uGHalf.value = half;
  w.bakeMs = performance.now() - tb0;
  const groundM = new Mesh(gg, surfaced(grounded(new MeshLambertMaterial({ color: GROUND, map: gtex }), 0.5, true), SURF.slab)); // (stone slabs, grass and bare soil: lmdraw.js)
  groundM.receiveShadow = true; scene.add(groundM);
  if (wallGeo) {
    const qMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
    qMat.userData.pbr = { roughness: 0.88 };
    const qMesh = new Mesh(wallGeo, track(surfaced(grounded(qMat, 0.45), SURF.slab)));
    qMesh.name = "quays";
    qMesh.receiveShadow = true;
    w.markRefl?.(qMesh);
    scene.add(qMesh);
    wallGeo = null;
  }
  if (w.osmBridges?.hasBridges && w.osmBridges.bridges) {
    const sb = bridgeStructures(w.osmBridges.bridges, ground0, C.roads);
    if (sb.index.length) {
      const bMat = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
      bMat.userData.pbr = { roughness: 0.86 };
      const bMesh = new Mesh(geo(sb, false), track(surfaced(bMat, SURF.slab)));
      bMesh.name = "osm-bridges";
      bMesh.castShadow = true;
      bMesh.receiveShadow = true;
      w.markRefl?.(bMesh);
      scene.add(bMesh);
    } else {
      free(sb.position, sb.color, sb.index);
    }
    w.osmBridges.bridges = null;
  }
  const wmat = Object.assign(waterMat(), { side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  wmat.uniforms.uGB.value = GB.uGB.value; wmat.uniforms.uGHalf.value = half; wmat.uniforms.uOpaque.value = sea ? 1 : 0;
  const waterMeshes = [];
  if (sea) { groundM.material.dispose(); groundM.material = wmat; groundM.receiveShadow = false; waterMeshes.push(groundM); }

  const flat = (c, o = {}, ao = 0, rough = 0.88) => { const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: c, ...o }); m.userData.pbr = { roughness: rough }; return ao ? grounded(m, ao) : m; };
  const texUse = w.texUse = []; // [material, texture name, mode] — filled in when the KTX2 files arrive (houses.js: the glass; clean tier: the small albedos)
  const wetMats = w.wetMats = [];
  const add = (g, m, recv = true) => { const x = new Mesh(g, m); x.receiveShadow = recv; scene.add(x); return x; };
  if (C.parks?.length) {
    const pb = polygons(C.parks, PARK, 0.05, ground0); w.lawn = w.park = topOf([pb]); // (park: the parks alone, cover.js grass)
    const pg = geo(pb), col = pg.attributes.color, r0 = rng(5);
    for (let i = 0; i < col.count; i++) { const k = 0.9 + r0() * 0.18; col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k); }
    texUse.push([add(pg, surfaced(flat(-1, {}, 0.45, 0.90), SURF.grass)).material, "grass", 1]);
    add(geo(polygonBorders(C.parks, "#c8c0b0", "#989083", 0.06, -0.32, 0.28, ground0, 0.10), false), surfaced(flat(-1, {}, 0.45, 0.86), SURF.slab));
  }
  if (C.water?.length) {
    const wm = add(geo(polygons(C.water, WATER, 0.12, ground0)), wmat, false); wm.renderOrder = 2; waterMeshes.push(wm);
    if (!sea) add(geo(polygonBorders(C.water, "#b9b1a2", "#75726a", 0.135, -0.34, 0.55, ground0, 0, true), false), surfaced(flat(-1, {}, 0.48, 0.88), SURF.slab));
  }
  if (C.land?.length) { const lb = polygons(C.land, GROUND, 0.16, ground0), lt = topOf([lb]), pt = w.lawn; w.lawn = (x, y) => Math.max(lt(x, y), pt ? pt(x, y) : -Infinity); add(geo(lb), flat(-3)); }
  if (C.reefs?.length) add(geo(polygons(C.reefs, "#8fd3c8", 0.14, ground0)), flat(-3, { transparent: true, opacity: 0.6 }), false);
  const riverRows = (C.rivers || []).filter((r) => r[0] > 0);
  if (riverRows.length) { const rm = add(geo(ribbons(riverRows.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.11 }), ground0)), wmat, false); rm.renderOrder = 2; waterMeshes.push(rm); }
  // streets: sidewalk band, kerb line, carriageway, markings (per-row ground isolates bridges from underpass streets)
  const bg = w.baseGround || ground0;
  const rg = w.rowGround || (() => ground);
  const brLift = (row) => w.osmBridges?.liftFor?.(row) || null;
  const isBr = (row) => !!w.osmBridges?.isBridgeRow?.(row);
  if (C.roads?.length) {
    const st = (c, row, f) => (ROAD[c] ? f({ ...ROAD[c], w: row.w ?? ROAD[c].w }, c) : null); // (row.w: the fitted width)
    const pm = add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => (c >= 5 ? null : { w: s.w + (isBr(row) ? BRIDGE_SIDEWALK(c) : SIDEWALK(c)), wBase: s.w, c: WALK, lift: PAVE.walk, ground: rg(row), bridgeLift: brLift(row) })), bg)), surfaced(flat(-2, {}, 0.6, 0.85), SURF.paving)).material;
    texUse.push([pm, "paving", 1]); wetMats.push(pm);
    add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => (c >= 5 ? null : { w: s.w + 0.7, wBase: s.w, c: KERB, lift: PAVE.kerb, sides: { w: s.w + SIDEWALK(c), lift: PAVE.walk, d: 0.5, c: "#b9b1a2" }, ground: rg(row), bridgeLift: brLift(row) })), bg)), surfaced(flat(-3, {}, 0.45, 0.82), SURF.slab));
    const am = add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => ({ ...s, wBase: s.w, lift: PAVE.road(c), ground: rg(row), bridgeLift: brLift(row) })), bg)), surfaced(flat(-4, {}, 0.45, 0.84), SURF.asphalt)).material;
    texUse.push([am, "asphalt", 1]); wetMats.push(am);
    add(geo(zebras(C.lines.filter((r) => r[0] < 6), zebraW, bg, (z) => isBr(z.row) || (brLift(z.row)?.(z.x, z.y) > 0.4))), flat(-6));
    add(geo(markings(C.roads.filter((r) => r[0] < 6), (row) => lanesOn(C.edges?.get(row.src), row[0], row.w ?? ROAD_W[row[0]]), bg, rg)), flat(-6));
  }
  // a tier-A rail bridge model's deck (GLB extras "rail": [h, x0, y0, x1, y1…] from the row's x, y): rails and trains ride
  // on it, easing down to the ground over 40 m past its ends (Long Biên: the track leaves the deck at the station)
  const decks = (C.lmRows || []).flatMap((r) => { const d = r.asset && kitInfo(r.asset)?.landmark?.rail; return d ? [[r.x, r.y, d]] : []; });
  const railG = w.railG = !decks.length ? bg : (x, y) => {
    let lift = 0;
    for (const [ox, oy, d] of decks) for (let i = 1; i + 3 < d.length; i += 2) {
      const ax = ox + d[i], ay = oy + d[i + 1], bx = ox + d[i + 2], by = oy + d[i + 3], L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)), e = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
      lift = Math.max(lift, d[0] * Math.max(0, Math.min(1, 1 - (e - 4) / 40)));
    }
    return bg(x, y) + lift;
  };
  if (C.rail?.length) {
    add(geo(ribbons(C.rail, (k) => ({ w: k ? 7 : 5, c: k ? "#9a8f84" : "#7d6e62", lift: 0.3 }), railG)), flat(-5));
    add(geo(ribbons(C.rail.flatMap((row) => [-0.75, 0.75].map((o) => offsetRow(row, o))), () => ({ w: 0.14, c: "#cfd3d6", lift: 0.36 }), railG)), flat(-7));
  }
  const water = wmat.uniforms;
  let dusk3 = 0;

  // Half-resolution live planar reflection for lake/river water in WebGL "real" tier
  let reflRT = null, reflCam = null, reflW = 0, reflH = 0, lastReflT = -Infinity, inRefl = false, curT = 0;
  const _sz = new Vector2(), _dir = new Vector3(), _tgt = new Vector3(), _lastPos = new Vector3(Infinity, 0, 0), _lastDir = new Vector3();
  const _clipWorld = new Plane(), _clipView = new Plane(), _clipN = new Vector3(0, 1, 0), _domeOrig = new Vector3();
  const softGpu = isSoftwareGpu(rendererName(renderer));
  const canPlanar = waterMeshes.length > 0 && !softGpu && ((renderer?.isWebGLRenderer && typeof WebGLRenderTarget === "function") || (!!w.gpu && !!renderer?.isWebGPURenderer));
  let wMinX = Infinity, wMaxX = -Infinity, wMinZ = Infinity, wMaxZ = -Infinity;
  if (canPlanar && !sea) {
    for (const wm of waterMeshes) {
      wm.geometry?.computeBoundingBox?.();
      const bb = wm.geometry?.boundingBox;
      if (!bb) continue;
      if (bb.min.x < wMinX) wMinX = bb.min.x;
      if (bb.max.x > wMaxX) wMaxX = bb.max.x;
      if (bb.min.z < wMinZ) wMinZ = bb.min.z;
      if (bb.max.z > wMaxZ) wMaxZ = bb.max.z;
    }
  }
  const REFL_LAYER = w.REFL_LAYER ?? 2, REFL_FAR = 900, REFL_MIN_DT = 1 / 30;
  const reflStats = w.reflStats = { mask: REFL_LAYER, far: REFL_FAR, renders: 0, skipped: 0, lastMs: 0 };
  const updatePlanarReflection = () => {
    if (!canPlanar || inRefl || (w.gpu && !w.gpuInited) || w.lodTier === "clean" || !w.levelsOn) {
      water.uReflOn.value = 0;
      return;
    }
    if (!sea && wMinX <= wMaxX && (camera.position.x < wMinX - 280 || camera.position.x > wMaxX + 280 || camera.position.z < wMinZ - 280 || camera.position.z > wMaxZ + 280)) {
      water.uReflOn.value = 0;
      return;
    }
    const wy = sea
      ? ground0(camera.position.x, -camera.position.z) - 0.3
      : ground0(camera.position.x, -camera.position.z) + 0.115;
    if (camera.position.y <= wy + 0.08) { water.uReflOn.value = 0; return; }
    renderer.getSize(_sz);
    if (_sz.x < 16 || _sz.y < 16) return;
    const pr = Math.min(renderer.getPixelRatio?.() || 1, 1.5);
    const rw = Math.max(128, Math.round(_sz.x * pr * 0.42)), rh = Math.max(96, Math.round(_sz.y * pr * 0.42));
    if (!reflRT) {
      const RT = w.gpu?.RenderTarget || WebGLRenderTarget;
      reflRT = new RT(rw, rh, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
      reflCam = new PerspectiveCamera(camera.fov, camera.aspect, camera.near, Math.min(camera.far, REFL_FAR));
      reflCam.layers.set(REFL_LAYER);
      reflW = rw; reflH = rh;
    } else if (rw !== reflW || rh !== reflH) {
      reflRT.setSize(rw, rh);
      reflW = rw; reflH = rh;
    }
    camera.getWorldDirection(_dir);
    const camMoved = _lastPos.distanceToSquared(camera.position) > 0.01 || _lastDir.dot(_dir) < 0.99996;
    const elapsed = Math.abs(curT - lastReflT);
    if (lastReflT > -1e6 && (elapsed < REFL_MIN_DT || (!camMoved && elapsed < 0.12))) {
      reflStats.skipped++;
      water.uReflOn.value = 1;
      return;
    }
    _lastPos.copy(camera.position); _lastDir.copy(_dir); lastReflT = curT;
    reflCam.fov = camera.fov; reflCam.aspect = camera.aspect; reflCam.near = camera.near;
    reflCam.far = Math.min(camera.far, REFL_FAR);
    reflStats.far = reflCam.far;
    reflCam.zoom = camera.zoom; reflCam.coordinateSystem = camera.coordinateSystem;
    reflCam.updateProjectionMatrix();
    reflCam.position.set(camera.position.x, 2 * wy - camera.position.y, camera.position.z);
    _tgt.set(camera.position.x + _dir.x * 100, 2 * wy - (camera.position.y + _dir.y * 100), camera.position.z + _dir.z * 100);
    reflCam.up.set(0, 1, 0);
    reflCam.lookAt(_tgt);
    reflCam.updateMatrixWorld(true);

    // Oblique near-plane clipping (Lengyel 2007) at water level so DoubleSide ground/roads below wy never occlude reflections
    const clipY = wy + 0.005;
    _clipWorld.set(_clipN, -clipY);
    _clipView.copy(_clipWorld).applyMatrix4(reflCam.matrixWorldInverse);
    const cx = _clipView.normal.x, cy = _clipView.normal.y, cz = _clipView.normal.z, cw = _clipView.constant;
    const P = reflCam.projectionMatrix.elements;
    const qx = (Math.sign(cx) + P[8]) / P[0];
    const qy = (Math.sign(cy) + P[9]) / P[5];
    const qz = -1;
    const qw = (1 + P[10]) / P[14];
    const cDotQ = cx * qx + cy * qy + cz * qz + cw * qw;
    if (cDotQ > 1e-4) {
      const s = (w.gpu ? 1 : 2) / cDotQ; // (WebGPU's clip space: depth 0 … 1, not −1 … 1)
      P[2] = cx * s;
      P[6] = cy * s;
      P[10] = cz * s + (w.gpu ? 0 : 1);
      P[14] = cw * s;
    }

    inRefl = true;
    const prevRT = renderer.getRenderTarget?.() ?? null;
    const prevSm = renderer.shadowMap.autoUpdate;
    const vis = waterMeshes.map((m) => { const v = m.visible; m.visible = false; return v; });
    if (w.dome) {
      _domeOrig.copy(w.dome.position);
      w.dome.position.copy(reflCam.position);
    }
    renderer.shadowMap.autoUpdate = false;
    const rt0 = performance.now();
    try {
      renderer.setRenderTarget(reflRT);
      renderer.clear();
      renderer.render(scene, reflCam);
      reflStats.renders++;
      reflStats.lastMs = +(performance.now() - rt0).toFixed(2);
      water.uReflTex.value = reflRT.texture;
      water.uReflMat.value.multiplyMatrices(reflCam.projectionMatrix, reflCam.matrixWorldInverse);
      water.uReflOn.value = 1;
    } finally {
      if (w.dome) w.dome.position.copy(_domeOrig);
      for (let i = 0; i < waterMeshes.length; i++) waterMeshes[i].visible = vis[i];
      renderer.shadowMap.autoUpdate = prevSm;
      renderer.setRenderTarget(prevRT);
      inRefl = false;
    }
  };

  // The swimmer drawn alone, as the camera sees them, for the water's shader: blended over their body the water hid it
  // (its light is ten times a dark shirt's: a white ghost). Only while w.swimmer is set (mode.js), in the real look.
  const SWIM_LAYER = 3;
  let bodyRT = null, bodyCam = null;
  const _clear = new Color();
  const drawSwimmer = () => {
    water.uBodyOn.value = 0;
    if (!w.swimmer || !canPlanar || (w.gpu && !w.gpuInited) || w.lodTier === "clean") return;
    renderer.getDrawingBufferSize(_sz);
    const rw = Math.max(16, Math.round(_sz.x * 0.75)), rh = Math.max(16, Math.round(_sz.y * 0.75));
    if (!bodyRT) {
      bodyRT = new (w.gpu?.RenderTarget || WebGLRenderTarget)(rw, rh, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
      bodyCam = new PerspectiveCamera();
      scene.traverse((o) => { if (o.isLight) o.layers.enable(SWIM_LAYER); }); // (every light: the same programs as in the scene)
    } else if (rw !== bodyRT.width || rh !== bodyRT.height) bodyRT.setSize(rw, rh);
    w.swimmer.traverse((o) => { if (o.isMesh) o.layers.enable(SWIM_LAYER); });
    bodyCam.copy(camera, false); bodyCam.layers.set(SWIM_LAYER);
    const prevRT = renderer.getRenderTarget?.() ?? null, prevSm = renderer.shadowMap.autoUpdate, bg = scene.background, ca = renderer.getClearAlpha();
    renderer.getClearColor(_clear);
    scene.background = null; renderer.shadowMap.autoUpdate = false; renderer.setClearColor(0x000000, 0);
    try {
      renderer.setRenderTarget(bodyRT);
      renderer.clear();
      renderer.render(scene, bodyCam);
      water.uBody.value = bodyRT.texture;
      water.uBodyMat.value.multiplyMatrices(bodyCam.projectionMatrix, bodyCam.matrixWorldInverse);
      water.uBodyOn.value = 1;
    } finally {
      scene.background = bg; renderer.shadowMap.autoUpdate = prevSm; renderer.setClearColor(_clear, ca); renderer.setRenderTarget(prevRT);
    }
  };

  let ripCursor = 0;
  w.splash = (x, y, strength = 1.0) => {
    const arr = water.uRipples?.value;
    if (arr?.length) {
      arr[ripCursor++ % arr.length].set(x, -y, curT % 3600, Math.max(0.15, Math.min(2.0, strength)));
    }
    w.vfx?.spawnSplash?.(x, w.water?.(x, y) ?? 0, -y, strength);
  };

  return {
    draw() { updatePlanarReflection(); drawSwimmer(); },
    update(t) {
      curT = t;
      water.t.value = t % 3600;
      const envT = w.env?.(), wet = RAINU.uWet.value, dryEnv = 0.38 * (1 - 0.9 * dusk3);
      const wetRamp = Math.min(1, Math.max(0, (wet - 0.005) / 0.25));
      const wetIntensity = wet > 0.005 ? dryEnv + (Math.max(dryEnv, 1.1 * wet) - dryEnv) * wetRamp : dryEnv;
      for (const m of wetMats) {
        const wm = wear(m);
        if (!wm.isMeshStandardMaterial) continue;
        if (envT && wm.envMap !== envT) { wm.envMap = envT; wm.needsUpdate = true; }
        wm.envMapIntensity = wetIntensity;
      }
    },
    setDay({ night, dusk = 0, el, top, mid, hor, sunDir }) {
      dusk3 = dusk;
      lastReflT = -Infinity;
      _lastPos.set(Infinity, 0, 0);
      water.sky.value.copy(hor); water.skyMid.value.copy(mid || hor); water.skyTop.value.copy(top); water.refl.value.set(el < 0 ? "#141a20" : "#366045"); water.sun.value.copy(sunDir); water.sunC.value.copy(w.sun.color).multiplyScalar((el < 0 ? 0.04 : 1) * (1 - 0.9 * Math.max(w.rainLevel || 0, w.cloudLevel || 0))); // (cloud before the sun: hardly any glitter)
      water.glow.value = night;
      groundSky(top, hor, sunDir, water.sunC.value, night); // (real3: the country's paddies and ponds mirror this sky)
      water.deep.value.set(el < 0 ? "#06131e" : "#196e84"); water.shallow.value.set(el < 0 ? "#0b222a" : "#49c8bd");
    },
    dispose() {
      reflRT?.dispose(); bodyRT?.dispose();
      reflRT = bodyRT = null;
      water.uReflOn.value = water.uBodyOn.value = 0;
    },
  };
} });
