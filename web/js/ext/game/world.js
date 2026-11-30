// Role-play mode: the three.js diorama of one city (web/data/game/<id>.json, built from OpenStreetMap by
// pipeline/build/game_city.py) and everything that moves in it. Loaded only when the mode opens (with three.js).
// G1 art direction "sa bàn tí hon" (a miniature diorama): warm paints, a low sun with one soft shadow that follows the
// player, a hemisphere sky light, a sky gradient and haze by the hour (ACES tone mapping), nhà ống with shop fronts,
// awnings, plain sign boards, tiled or sheet roofs and water tanks, glass towers, window atlases drawn on canvases
// (lit at night), streets with sidewalks, kerbs and markings, street trees, poles and wires, lamps, vehicles shaped
// from street/mix.js kinds (no logos), a water shader, and chibi people. All art is drawn here in code.
// Draw calls stay few: one mesh with material groups for the buildings, merged ribbons, instanced trees, vehicles,
// boats, trains, people, poles and lamps; small groups for landmarks, markers and the avatars.
import {
  ACESFilmicToneMapping, AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, OctahedronGeometry, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Points, PointsMaterial, Quaternion, RepeatWrapping, SRGBColorSpace, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, TubeGeometry, UniformsLib, UniformsUtils, Vector3, WebGLRenderer, Euler, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, PMREMGenerator, Vector2, OrthographicCamera, Vector4,
} from "../../vendor/three/three.module.js"; // named imports: the build keeps only what is used
import { lodBands, lodFade, lodLevel } from "./look/lod.js";
import { wear } from "./look/shade.js";
import { buildings, polygons, ribbons, hex3, MAT, roadIndex, oldFabric, inside, heightGrid, zebras, zebraSpots, markings, offsetRow, topOf } from "./geom.js";
import { postChain } from "./post.js";
import { createRain } from "./rain.js";
import { setSky as groundSky } from "./ground.js";
import { deckLift, densify, hidden, footprint, LM_PREFETCH } from "./landmarks.js";
import { LM_NIGHT, modelMesh, modelExtras, shapeMesh, lightTick } from "./lmdraw.js";
import { getAsset, kitMaterial, kitPatch, kitPlaces, lodEntry, lodFull, lodPatch, kitInfo, packOf, loadPack, needLevel, levelDone, onLevels, WIND, dress, lodRest } from "./assets.js"; // the GLB kit (G1.5 assets stream); every use keeps a procedural fallback
import { rng, pathOf, planVehicles, roadEnds, vehicleAt, animalAt, STROLL, heightAt, decodeLook, LOOK, along, blocker, lookTags } from "./logic.js";
import { VEH, PAL, SHIRTS, mixFor, pick, agentPaint } from "../street/mix.js";

import { ROAD, GROUND, WATER, PARK, WALK, KERB, tmpM, tmpQ, tmpS, tmpP, UP, tmpE, aE, out3, geo, M, merge, NIGHT, tinted, instanced, paint, label, facade, roofTex, noiseTex, COLONIAL_WIKI, FACADE_KIT, HOLE, KITU, holed, blur, groundBake, GB, grounded, TEX, loadTextures, skyDome, waterMat } from "./world/materials.js";
export { merge, label, groundBake } from "./world/materials.js";
import { VSIZE, box, wheel, rider, vehicleGeo, CAR_PAINT, BIKE_PAINT, SHIRT, CONTAINER, blob, shadeCrown, treeGeos, lowTrees } from "./world/meshes.js";
import { HAIR, shade, avatar, preview } from "./world/avatar.js";
import { fitScene } from "./world/streets.js";
import { furniture, frontProps, stalls as marketStalls, crowds, sidewalkWalkers, crossingWalkers, walkAt, separate, onZebra, boatPlan, scheduled, scheduledAt, vnMin, buffaloCrossings, stepCrosser, stepWalker, crossing, stepRound } from "./world/place.js";
import { createSpace, surfaceOf, PAVE, SIDEWALK, ROAD_W, lanesOn } from "../../core/space.js";
import { streetClutter } from "./world/clutter.js";
import { free, turnTo, WALK_V } from "../../core/util.js";
import { vnParts, now as clockNow } from "../../core/clock.js";
export { avatar, preview } from "./world/avatar.js";
/** m a kit model is lifted so its lowest point (kit.json min y: tyres squashed a few cm under 0) stands on the surface. */
const kitDy = (name) => Math.max(0, -(kitInfo(name)?.min?.[1] ?? 0));



// --- landmarks drawn from primitives where the data names them (original silhouettes, not copies of photographs) --
/** A kit model with its LOD levels (look/lod.js; a plain Mesh when it has one level): a Group of one mesh per level,
 * lodUpdate() shows the level(s) of the camera's distance and sets their crossfade. */
function lodObject(name) {
  const e = lodEntry(name), a = getAsset(name);
  if (!e) return new Mesh(a.geometry, a.material);
  const g = new Group();
  const parts = e.lods.map((l) => { const x = l.level ? getAsset(`${name}@${l.level}`) : a, m = new Mesh(x.geometry, x.material); dress(m); m.castShadow = m.receiveShadow = true; m.userData.level = l.level; g.add(m); return m; });
  g.userData.lod = { e, parts, key: "" };
  return g;
}
const lodV = new Vector3();
/** cfg = {fovY, viewH, tier, key}: the bands are recomputed when the key changes. */
function lodUpdate(o, camera, cfg) {
  const L = o.userData.lod;
  if (L.key !== cfg.key) {
    L.key = cfg.key;
    const bands = lodBands(L.e, cfg);
    for (const m of L.parts) {
      const b = (m.userData.band = bands.find((x) => x.level === m.userData.level) || null), n = m.geometry.attributes.position.count;
      if (!b) continue;
      const f = lodFade(b), arr = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) arr.set(f, i * 4);
      m.geometry.setAttribute("lodF", new BufferAttribute(arr, 4));
    }
  }
  const d = camera.position.distanceTo(o.getWorldPosition(lodV));
  for (const m of L.parts) { const b = m.userData.band; m.visible = !!b && d >= b.from * 0.9 - 1 && d < b.to * 1.1 + 1; }
}

function landmarkModels(C, ground) {
  const parts = [], by = (re) => (C.landmarks || []).find((l) => re.test(l.name));
  const at = (l, list) => { const g = ground(l.x, l.y); for (const [geom, c, m] of list) parts.push([geom, c, new Matrix4().makeTranslation(l.x, g, -l.y).multiply(m || new Matrix4())]); };
  const tower = (stone, roof) => [ // a small three-tier tower on a round islet
    [new CylinderGeometry(7, 8, 0.8, 18), "#7f8f62", M(0, 0.3, 0)],
    [box(4.4, 3.2, 4.4), stone, M(0, 2.3, 0)], [box(3.6, 2.6, 3.6), stone, M(0, 5.2, 0)], [box(2.6, 2.2, 2.6), stone, M(0, 7.6, 0)],
    [new ConeGeometry(2.4, 1.4, 4), roof, M(0, 9.4, 0, 0, Math.PI / 4)], [box(1.2, 1.6, 4.5), "#3c3a34", M(0, 1.6, 0)], [box(4.5, 1.6, 1.2), "#3c3a34", M(0, 1.6, 0)],
  ];
  // (only where landmarks.json has no row for the place: a row is drawn by its tier-A model or landmarks.js shapes)
  const shaped = (l) => l && C.lmRows?.some((r) => r.wd && r.wd === l.wiki);
  const tr = by(/^Tháp Rùa$/);
  if (tr && !shaped(tr)) at(tr, tower("#d9cfb4", "#8e8a78"));
  const bt = by(/^Chợ Bến Thành$/);
  if (bt && !shaped(bt)) at(bt, [ // the market's clock tower
    [box(6, 14, 6), "#efe2bc", M(0, 7, 0)], [box(7, 1, 7), "#d9c690", M(0, 14.4, 0)], [box(4.6, 4.5, 4.6), "#efe2bc", M(0, 17, 0)],
    ...[0, 1, 2, 3].map((k) => [new CylinderGeometry(1.4, 1.4, 0.2, 18).rotateX(Math.PI / 2), "#fbfbf2", M(Math.sin((k * Math.PI) / 2) * 2.35, 17, Math.cos((k * Math.PI) / 2) * 2.35, 0, (k * Math.PI) / 2)]),
    [new ConeGeometry(3.6, 2.4, 4), "#a8462a", M(0, 20.4, 0, 0, Math.PI / 4)],
  ]);
  for (const re of [/^Nhà thờ Đức Bà/, /^Nhà thờ Lớn$/]) { // twin bell towers of the cathedrals
    const c = by(re);
    if (c && !shaped(c)) at(c, [-1, 1].flatMap((s) => [[box(6, 30, 6), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(s * 9, 15, 0)], [new ConeGeometry(4.3, 13, 4), "#4f5a62", M(s * 9, 36.5, 0, 0, Math.PI / 4)]]).concat([[box(12, 18, 7), re.source.includes("Đức") ? "#b8644a" : "#9a958a", M(0, 9, 0)]]));
  }
  // Cầu Rồng: a golden dragon arching from the data's "Dragon's Tail" point to its "Dragon's Head" point
  const head = by(/^Dragon's Head$/), tail = by(/^Dragon's Tail$/);
  if (head && tail && !C.lmRows?.some((r) => r.wd === "Q5305270")) {
    const pts = [];
    for (let k = 0; k <= 60; k++) {
      const f = k / 60, x = tail.x + (head.x - tail.x) * f, y = tail.y + (head.y - tail.y) * f;
      pts.push(new Vector3(x, ground(x, y) + 9 + Math.abs(Math.sin(f * Math.PI * 4.5)) * 16 * Math.sin(f * Math.PI * 0.95 + 0.1), -y));
    }
    parts.push([new TubeGeometry(new CatmullRomCurve3(pts), 160, 1.6, 8), "#d9a521"]);
    const hd = new Vector3(head.x, ground(head.x, head.y) + 14, -head.y), dir = Math.atan2(head.x - tail.x, -(head.y - tail.y));
    parts.push([new SphereGeometry(3.2, 12, 10), "#d9a521", M(hd.x, hd.y, hd.z, 0, dir, 0, 1, 0.8, 1.5)], [new ConeGeometry(0.8, 3, 6), "#b3801a", M(hd.x, hd.y + 3, hd.z, -0.5, dir)]);
  }
  return parts.length ? merge(parts) : null;
}

/**
 * Build the scene for city data C. opts: {phone (fewer and cheaper things), canvas}. Returns {scene, camera, renderer,
 * tick(t), view(px, py, pz) (shadow and see-through hole follow the player), ground(x, y), items (interactables),
 * walkers(t), setDay(hour), dispose(), stats, block (collision + camera rays)} (a Promise). opts.pause: () → a Promise
 * awaited between the build's stages (a phone yields to the event loop there: the garbage of one stage is collected
 * before the next allocates; none = one run).
 */
export async function buildWorld(C, opts) {
  const t0 = performance.now(), pause = opts.pause || (() => null);
  C = { ...C, ...fitScene(C) }; // the ground plan: roads fitted between the mapped buildings, ML footprints that clash dropped (world/streets.js)
  const zebraW = (c, row) => Math.min(ROAD[c].w, C.narrow.get(row) ?? Infinity);
  // trains, metro and ferries by their timetables (world/place.js scheduled; transit.json via opts), the side tracks
  // the trains stand on at a station drawn with the rail
  const sp0 = createSpace(C, { roads: C.roads, reuse: C.space }), sched = scheduled(C, opts.transit, opts.travel, sp0);
  delete C.space; // (its grids live on in sp0 where they are the same)
  if (sched.tracks.length) C = { ...C, rail: [...(C.rail || []), ...sched.tracks] };
  await pause();
  const half = C.half_m, phone = !!opts.phone;
  // G2's optional fields: Microsoft footprints where OSM has none (buildings_ms, src 4 = own height), islands (land),
  // reefs, and a sea base (island scenes)
  const allB = (C.buildings || []).concat(C.buildings_ms || []), sea = C.base === "sea";
  // Hoàng Sa (occupier_built, game_city.py OCCUPIED): the structures a foreign force built during the occupation are
  // drawn plain grey, without the kit's Vietnamese shop fronts, tanks or street life (no traffic, walkers, vendors)
  const occ = !!C.occupier_built;
  const ter = C.terrain, relief = ter?.z?.length ? Math.max(...ter.z) - Math.min(...ter.z) : 0;
  const base = ter?.z?.length ? Math.min(...ter.z) : 0;
  // coarse elevation (ETOPO) only where the city has real relief; flat otherwise (a 1.8 km grid would only tilt streets)
  const ground0 = relief > 15 ? (x, y) => heightAt(ter, half, x, y) - base : () => 0;
  // a modelled bridge's raised deck (landmarks.js deckLift): the streets on it, the walkers, vehicles and the player
  // follow it through ground(); the terrain, the water and the models themselves stand on ground0
  const lift = deckLift((C.lmRows || []).filter((r) => kitInfo(r.asset)), kitInfo); // (kit.json: no need for the model itself)
  if (lift && C.roads) C.roads = densify(C.roads, lift);
  const ground = lift ? (x, y) => ground0(x, y) + lift(x, y) : ground0;
  // C14: off the square's own ground (half + 580 m: the country layer comes up there) the ground and the buildings are
  // the stream's (setFar: the country layer's terrain, the street tiles' buildings), for the player and the traffic
  let far = null;
  const groundAll = (x, y) => (far?.ground && (Math.abs(x) > half + 580 || Math.abs(y) > half + 580) ? far.ground(x, y) ?? ground(x, y) : ground(x, y));
  // the one surface every foot and wheel stands on (core/space.js surfaceOf): the street ribbons as drawn below
  // (carriageway, kerb, sidewalk band on ground(), so on a raised bridge deck too), a park's lawn, else the base
  // plane (0.3 m under the ground: the paving is drawn over it); off the square the street tiles' own (detail/draw.js
  // surface), else the country layer's ground. Players, locals, the rigged crowd, sim / planned / parked vehicles,
  // animals and the street furniture all ask this (tools/validate_world.mjs "feet" checks it against the ribbons).
  let lawn = null; // (the parks' and islands' polygons as drawn below: geom.js topOf)
  const surfIn = surfaceOf(C.roads || [], ground, { width: (r) => r.w ?? ROAD_W[r[0]], drawn: (c) => c <= 5, off: (x, y) => { const h = lawn ? lawn(x, y) : -Infinity; return h > -Infinity ? h - ground(x, y) : -0.3; } });
  const surface = (x, y) => {
    if (far && (Math.abs(x) > half || Math.abs(y) > half)) { const s = far.surface?.(x, y); if (s != null) return s; if (Math.abs(x) > half + 580 || Math.abs(y) > half + 580) return far.ground?.(x, y) ?? surfIn(x, y); }
    return surfIn(x, y);
  };
  const gpu = opts.gpu || null; // ?gpu=webgpu: three.js WebGPURenderer (gpu.js), else WebGL 2
  // G5d: a session keeps one WebGL renderer across scenes (opts.renderer): a new scene never re-creates the context
  const shared = !gpu && opts.renderer || null;
  const renderer = shared || (gpu ? new gpu.WebGPURenderer({ canvas: opts.canvas, antialias: !phone, powerPreference: "high-performance" }) : new WebGLRenderer({ canvas: opts.canvas, antialias: !phone, powerPreference: "high-performance" }));
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = PCFShadowMap; // (this three.js build folds PCFSoft into PCF; shadow.radius softens it)
  const aniso = gpu ? (phone ? 2 : 8) : Math.min(phone ? 2 : 8, renderer.capabilities.getMaxAnisotropy());
  const scene = new Scene();
  const sky = new Color("#cfe0ea");
  scene.background = sky;
  // desktop sees past the scene to the G4 country terrain around it (hills, rice, forest) before the haze closes in
  const FAR = phone ? 950 : 3000; // (the haze closes at 3 km: past it the country's trees and houses were 1.2 M triangles of sky colour)
  scene.fog = new Fog(sky, phone ? 70 : 40, FAR); // (the haze of a Vietnamese city: about a third gone at 1 km)
  const camera = new PerspectiveCamera(50, 1, 0.5, FAR + 150); // nothing past the haze is drawn
  camera.layers.enableAll(); // 0 the scene, 1 the labels (the post chain draws them last)
  const hemi = new HemisphereLight("#dfeaff", "#b49a78", 1.2);
  const sun = new DirectionalLight("#fff1d6", 2.4);
  const SH = phone ? 70 : 120;
  sun.castShadow = true;
  sun.shadow.mapSize.set(phone ? 512 : 1024, phone ? 512 : 1024);
  Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 10, far: 1400 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.5; sun.shadow.radius = phone ? 2 : 3;
  scene.add(hemi, sun, sun.target);
  const dome = skyDome(), domeU = dome.material.uniforms; scene.add(dome); // (uniforms kept: gpu.js swaps the material)
  const disposables = [];
  const keep = (x) => { disposables.push(x); return x; };

  // ground: a warm paved base with a faint grain
  const size = half * 2 + 1200, gseg = relief > 15 ? 48 : 1;
  const gg = new PlaneGeometry(size, size, gseg, gseg);
  gg.rotateX(-Math.PI / 2);
  if (gseg > 1) { const p = gg.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, ground0(p.getX(i), -p.getZ(i)) - 0.3); gg.computeVertexNormals(); }
  else gg.translate(0, -0.3, 0);
  const uv = gg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size / 40, uv.getY(i) * size / 40);
  const gtex = keep(noiseTex(3, 236, 12)); gtex.anisotropy = aniso;
  const tb0 = performance.now();
  GB.uGB.value = keep(groundBake(C, allB, half, phone ? 512 : 1024)); GB.uGHalf.value = half;
  const bakeMs = performance.now() - tb0;
  const groundM = new Mesh(gg, grounded(new MeshLambertMaterial({ color: GROUND, map: gtex }), 0.5, true));
  groundM.receiveShadow = true; scene.add(groundM);
  const wmat = waterMat();
  wmat.uniforms.uGB.value = GB.uGB.value; wmat.uniforms.uGHalf.value = half;
  if (sea) { groundM.material.dispose(); groundM.material = wmat; groundM.receiveShadow = false; }

  const flat = (c, o = {}, ao = 0) => { const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: c, ...o }); return ao ? grounded(m, ao) : m; };
  const texUse = []; // [material, texture name, normal too] — filled in when the KTX2 files arrive
  const add = (g, m, recv = true) => { const x = new Mesh(g, m); x.receiveShadow = recv; scene.add(x); return x; };
  if (C.parks?.length) {
    const pb = polygons(C.parks, PARK, 0.05, ground); lawn = topOf([pb]);
    const pg = geo(pb), col = pg.attributes.color, r0 = rng(5);
    for (let i = 0; i < col.count; i++) { const k = 0.9 + r0() * 0.18; col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k); }
    texUse.push([add(pg, flat(-1, {}, 0.45)).material, "grass", 1]);
  }
  if (C.water?.length) add(geo(polygons(C.water, WATER, 0.12, ground0)), Object.assign(wmat, { side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), false);
  if (C.land?.length) { const lb = polygons(C.land, GROUND, 0.16, ground0), lt = topOf([lb]), pt = lawn; lawn = (x, y) => Math.max(lt(x, y), pt ? pt(x, y) : -Infinity); add(geo(lb), flat(-3)); }
  if (C.reefs?.length) add(geo(polygons(C.reefs, "#8fd3c8", 0.14, ground0)), flat(-3, { transparent: true, opacity: 0.6 }), false);
  const riverRows = (C.rivers || []).filter((r) => r[0] > 0);
  if (riverRows.length) add(geo(ribbons(riverRows.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.11 }), ground0)), wmat, false);
  // streets: sidewalk band, kerb line, carriageway, markings (each a merged ribbon; later ones drawn on top)
  if (C.roads?.length) {
    const st = (c, row, f) => (ROAD[c] ? f({ ...ROAD[c], w: row.w ?? ROAD[c].w }, c) : null); // (row.w: the fitted width)
    texUse.push([add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => (c >= 5 ? null : { w: s.w + SIDEWALK(c), c: WALK, lift: PAVE.walk })), ground)), flat(-2, {}, 0.6)).material, "paving", 1]);
    add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => (c >= 5 ? null : { w: s.w + 0.7, c: KERB, lift: PAVE.kerb })), ground)), flat(-3, {}, 0.45));
    texUse.push([add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => ({ ...s, lift: PAVE.road(c) })), ground)), flat(-4, {}, 0.45)).material, "asphalt", 1]);
    add(geo(zebras(C.lines, zebraW, ground)), flat(-6)); // (on the scene rows: their junctions, at the row's narrowest fitted width)
    add(geo(markings(C.roads, (row) => lanesOn(C.edges?.get(row.src), row[0], row.w ?? ROAD_W[row[0]]), ground)), flat(-6)); // (lanes and one-way from the world core)
  }
  // a tier-A rail bridge model's deck (GLB extras "rail": [h, x0, y0, x1, y1…] from the row's x, y): rails and trains ride
  // on it, easing down to the ground over 40 m past its ends (Long Biên: the track leaves the deck at the station)
  const decks = (C.lmRows || []).flatMap((r) => { const d = r.asset && kitInfo(r.asset)?.landmark?.rail; return d ? [[r.x, r.y, d]] : []; });
  const railG = !decks.length ? ground : (x, y) => {
    let lift = 0;
    for (const [ox, oy, d] of decks) for (let i = 1; i + 3 < d.length; i += 2) {
      const ax = ox + d[i], ay = oy + d[i + 1], bx = ox + d[i + 2], by = oy + d[i + 3], L2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2)), e = Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
      lift = Math.max(lift, d[0] * Math.max(0, Math.min(1, 1 - (e - 4) / 40)));
    }
    return ground(x, y) + lift;
  };
  if (C.rail?.length) {
    add(geo(ribbons(C.rail, (k) => ({ w: k ? 7 : 5, c: k ? "#9a8f84" : "#7d6e62", lift: 0.3 }), railG)), flat(-5));
    add(geo(ribbons(C.rail.flatMap((row) => [-0.75, 0.75].map((o) => offsetRow(row, o))), () => ({ w: 0.14, c: "#cfd3d6", lift: 0.36 }), railG)), flat(-7));
  }

  await pause();
  // buildings: one mesh, a material per group (facade atlases lit at night, roofs)
  // in tiles (about 500 m), so the camera and the shadow pass skip what they do not see
  const roadD = roadIndex(C.roads), tile = Math.max(250, (half * 2) / 12), tiles = new Map(); // (≈250 m: finer culling)
  // landmarks.json places (landmarks.js) replace the plain blocks under them; the kit's own landmark models keep theirs
  const lmRows = C.lmRows || [], lmHide = hidden(lmRows);
  // a kit "place" model (a fountain lake: Hồ Con Rùa) clears the blocks whose middle falls within its footprint's circle
  const clear = kitPlaces(C.id).map(([, a]) => [a.place.x, a.place.y, Math.max(a.size[0], a.size[2]) / 2]);
  // a tier-A model also drops the blocks whose middle lies under its low parts (below 8 m: an islet, a bridge deck, a
  // pier, a tower's base), on a 2 m grid; for places OSM gives as a line or a point (no outline to drop by)
  const under = new Set();
  for (const r of lmRows) {
    const a = r.asset && getAsset(r.asset), g = a?.geometry; if (!g || r.ring) continue;
    const P = g.attributes.position.array, I = g.index ? g.index.array : [...Array(P.length / 3).keys()];
    for (let t = 0; t + 2 < I.length; t += 3) {
      const q = [I[t], I[t + 1], I[t + 2]].map((i) => [P[i * 3] + r.x, P[i * 3 + 1], r.y - P[i * 3 + 2]]);
      if (q.some((v) => v[1] > 8)) continue;
      const x0 = Math.floor(Math.min(...q.map((v) => v[0])) / 2), x1 = Math.floor(Math.max(...q.map((v) => v[0])) / 2), y0 = Math.floor(Math.min(...q.map((v) => v[2])) / 2), y1 = Math.floor(Math.max(...q.map((v) => v[2])) / 2);
      if ((x1 - x0) * (y1 - y0) > 100) continue; // (a long sliver: its box is not its footprint)
      for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) under.add(i * 65536 + j);
    }
  }
  const hideR = lmRows.flatMap((r) => (r.asset && kitInfo(r.asset)?.landmark?.hide || []).map((f) => { const q = []; for (let i = 0; i + 1 < f.length; i += 2) q.push([r.x + f[i], r.y + f[i + 1]]); return q; }));
  const inR = (q, x, y) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > y) !== (q[j][1] > y) && x < ((q[j][0] - q[i][0]) * (y - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c; return c; };
  const hideAt = (b) => { if (!hideR.length) return false; let x = 0, y = 0, n = 0; for (let i = 2; i + 1 < b.length; i += 2) { x += b[i]; y += b[i + 1]; n++; } return hideR.some((q) => inR(q, x / n, y / n)); }; // (a model's own "hide" outlines: the blocks it replaces)
  const midXY = (b) => { let x = 0, y = 0, n = 0; for (let i = 2; i + 1 < b.length; i += 2) { x += b[i]; y += b[i + 1]; n++; } return [x / n, y / n]; };
  const mid = (b) => { const [x, y] = midXY(b); return Math.floor(x / 2) * 65536 + Math.floor(y / 2); };
  const cleared = (b) => clear.length > 0 && clear.some(([x, y, r]) => { const [mx, my] = midXY(b); return Math.hypot(mx - x, my - y) < r; });
  for (const row of allB) { if (lmHide(row) || (under.size && under.has(mid(row))) || hideAt(row) || cleared(row)) continue; const k = `${Math.floor(row[2] / tile)},${Math.floor(row[3] / tile)}`; (tiles.get(k) || tiles.set(k, []).get(k)).push(row); }
  const ta0 = performance.now(), grid = heightGrid(allB, half);
  // G1.7: colonial-era facades within 220 m of these French-era landmarks (by Wikidata id, when the scene lists them):
  // TP.HCM Notre-Dame cathedral, Central Post Office, Opera House, City Hall, Fine Arts Museum; Hà Nội Opera House, Bắc
  // Bộ Phủ, St Joseph's Cathedral, National Museum of Vietnamese History. A styling rule, not a heritage map.
  const coAt = (C.landmarks || []).filter((l) => COLONIAL_WIKI.has(l.wiki));
  const bopt = { tags: lookTags(C.look), roadD, old: oldFabric(allB, C.zones), detail: !phone && !occ, grid, blocks: !occ && !!getAsset("mr_shop"), colonial: !occ && coAt.length ? (x, y) => coAt.some((l) => (l.x - x) ** 2 + (l.y - y) ** 2 < 220 * 220) : null };
  const bgeo = { n: 0, styles: {}, tanks: [], tiles: [], kit: [], blocks: [] };
  const tileRows = [...tiles.values()];
  for (const rows of tileRows) {
    const b = buildings(rows, ground, { ...bopt, withFar: true }); // (the far boxes in the same pass: b.far)
    bgeo.n += b.n; for (const v of b.tanks) bgeo.tanks.push(v); bgeo.tiles.push(b);
    for (const o of b.kit) bgeo.kit.push(o);
    for (const o of b.blocks) bgeo.blocks.push(o);
    for (const [k, v] of Object.entries(b.styles)) bgeo.styles[k] = (bgeo.styles[k] || 0) + v;
  }
  const px = phone ? 32 : 64;
  const kinds = [["shop", 11], ["plain", 12], ["house", 13], ["apt", 14], ["glass", 15]].map(([k, s]) => facade(k, px, s));
  for (const f of kinds) { f.map.anisotropy = f.lit.anisotropy = aniso; keep(f.map); keep(f.lit); }
  const bmats = [];
  bmats[MAT.SHOP] = kinds[0]; bmats[MAT.PLAIN] = kinds[1]; bmats[MAT.HOUSE] = kinds[2]; bmats[MAT.APT] = kinds[3]; bmats[MAT.GLASS] = kinds[4];
  // glass (desktop): a light PBR surface reflecting the sky (an environment from the sky dome, setDay); the rest Lambert
  const facadeMats = bmats.map((f, k) => holed(k === MAT.GLASS && !phone ? new MeshStandardMaterial({ vertexColors: true, map: f.map, emissiveMap: f.lit, emissive: new Color("#ffffff"), emissiveIntensity: 0, roughness: 0.22, metalness: 0.45 })
    : new MeshLambertMaterial({ vertexColors: true, map: f.map, emissiveMap: f.lit, emissive: new Color("#ffffff"), emissiveIntensity: 0 }), "box"));
  for (const k of [MAT.SHOP, MAT.PLAIN, MAT.HOUSE, MAT.APT]) texUse.push([facadeMats[k], "plaster", 2]);
  if (!phone) texUse.push([facadeMats[MAT.GLASS], "glass", 3]);
  const rtex = keep(roofTex());
  facadeMats[MAT.ROOF] = holed(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }), "box");
  facadeMats[MAT.PITCH] = holed(new MeshLambertMaterial({ vertexColors: true, map: rtex, side: DoubleSide }), "box");
  texUse.push([facadeMats[MAT.PITCH], "tiles", 1]);
  if (occ) { const grey = holed(new MeshLambertMaterial({ color: "#a3a19c" }), "box"); for (let k = 0; k < facadeMats.length; k++) facadeMats[k] = grey; }
  // PBR hints for the real look (look/shade.js): plaster and paint rough, tiles a little less, glass keeps its own
  for (const [k, p] of [[MAT.SHOP, 0.82], [MAT.PLAIN, 0.9], [MAT.HOUSE, 0.86], [MAT.APT, 0.8], [MAT.ROOF, 0.93], [MAT.PITCH, 0.72]]) facadeMats[k].userData.pbr = { roughness: p };
  // building tiles (≈250 m, frustum-culled by the camera and the shadow pass), each in three meshes crossfaded by the
  // distance of each vertex from the camera (assets.js lodPatch): near = the footprints with their roofs; its details
  // (awnings, balconies, parapets, stair heads) within TILE_D[1]; far = one oriented box with a flat roof per
  // building (geom.js far) beyond TILE_D[0]. One-instance InstancedMeshes: the fade is a per-instance attribute.
  const tileLod = [], tileOne = (g, mat, c) => {
    const m = new InstancedMesh(g, mat, 1);
    m.setMatrixAt(0, tmpM.makeTranslation(c.x, 0, c.z)); m.computeBoundingSphere();
    g.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(4), 4));
    m.castShadow = m.receiveShadow = true; scene.add(m);
    return m;
  };
  bgeo.tiles.forEach((b, ti) => {
    const bg = geo(b, false);
    bg.computeBoundingBox();
    const c = bg.boundingBox.getCenter(new Vector3()).setY(0);
    bg.translate(-c.x, 0, -c.z); // (the instance carries the centre: the shader's distance is to it)
    for (const gr of b.groups) if (gr.mat !== MAT.DETAIL) bg.addGroup(gr.start, gr.count, gr.mat);
    const t = { c, near: tileOne(bg, facadeMats, c), detail: null, far: null };
    t.r = Math.hypot(bg.boundingBox.max.x - bg.boundingBox.min.x, bg.boundingBox.max.z - bg.boundingBox.min.z) / 2;
    const dg = b.groups.find((gr) => gr.mat === MAT.DETAIL);
    if (dg) {
      const g2 = new BufferGeometry();
      for (const k in bg.attributes) if (k !== "lodF") g2.setAttribute(k, bg.attributes[k]);
      g2.setIndex(bg.index); g2.setDrawRange(dg.start, dg.count); bg.computeBoundingSphere(); g2.boundingSphere = bg.boundingSphere;
      t.detail = tileOne(g2, facadeMats[MAT.ROOF], c);
    }
    const fb = b.far, fg = geo(fb, false);
    fg.translate(-c.x, 0, -c.z);
    for (const gr of fb.groups) fg.addGroup(gr.start, gr.count, gr.mat);
    t.far = tileOne(fg, facadeMats, c);
    tileLod.push(t);
  });
  let tileKey = "";
  /** Each draw: which of a tile's meshes are in, and (on a tier change) their fades. */
  function tilesLod() {
    const [D, Dd] = TILE_D(), key = `${D}|${Dd}`, cp = camera.position;
    for (const t of tileLod) {
      if (key !== tileKey) {
        // (negative = by each vertex's distance, assets.js: a tile is ~250 m across)
        t.near.geometry.attributes.lodF.array.set([0, 0, -D * 0.9, -D * 1.1]); t.far.geometry.attributes.lodF.array.set([-D * 0.9, -D * 1.1, 0, 0]);
        t.detail?.geometry.attributes.lodF.array.set([0, 0, -Dd * 0.9, -Dd * 1.1]);
        for (const m of [t.near, t.far, t.detail]) if (m) m.geometry.attributes.lodF.needsUpdate = true;
      }
      const d = Math.hypot(t.c.x - cp.x, t.c.z - cp.z), r = t.r; // (nearest and farthest parts: d ∓ r)
      t.near.visible = d - r < D * 1.1 + 1; t.far.visible = d + r > D * 0.9 - 1; if (t.detail) t.detail.visible = d - r < Dd * 1.1 + 1;
    }
    tileKey = key;
  }
  delete bgeo.tiles;
  bopt.grid = null; // (the AO grid, megabytes: closures of this scope would keep it for the scene's life)
  if (occ) { bgeo.kit.length = 0; bgeo.blocks.length = 0; bgeo.tanks.length = 0; }
  const aoMs = performance.now() - ta0; // (footprints + baked AO + normals)
  const block = blocker(allB, half);
  // rooftop water tanks (stainless, on a small stand)
  const nt = bgeo.tanks.length / 5, TK = bgeo.tanks;
  let tankM = null;
  /** The procedural tanks, less those on the kit houses drawn now (within r of x, y). */
  const fillTanks = (x = 0, y = 0, r = 0, far = Infinity) => {
    if (!tankM) return;
    let n = 0;
    for (let i = 0; i < nt; i++) {
      if (r && Math.hypot(TK[i * 5 + 3] - x, TK[i * 5 + 4] - y) < r) continue;
      if (Math.hypot(TK[i * 5] - x, TK[i * 5 + 2] + y) > far) continue; // (a tank is a few pixels farther off)
      tmpM.compose(tmpP.set(TK[i * 5], TK[i * 5 + 1], TK[i * 5 + 2]), tmpQ.setFromAxisAngle(UP, i * 1.7), tmpS.set(1, 1, 1)); tankM.setMatrixAt(n++, tmpM);
    }
    tankM.count = n; tankM.instanceMatrix.needsUpdate = true;
  };
  if (nt) {
    const tg = merge([[new CylinderGeometry(0.55, 0.55, 1.3, 10), "#d9dde0", M(0, 1.15, 0, 0, 0, Math.PI / 2)], [box(1.2, 0.5, 0.9), "#8d8f90", M(0, 0.25, 0)]]);
    tankM = instanced(tg, new MeshLambertMaterial({ vertexColors: true }), nt);
    fillTanks(); tankM.computeBoundingSphere();
    scene.add(tankM);
  }
  const lodObjs = []; // (kit models with LOD levels: none placed here since the tier-A landmarks, lmdraw.js)
  const lms = []; // tier-A models (lmLod): {name, x, y, r (row | null), grp, parts: Map(level → Mesh), key, want, seen}
  const lmFades = [], LM_FADE = 0.6;
  let levelsOn = false, lmBusy = 0; // (levelsOn: after the first frame, gate)
  let disposed = false; // (dispose(); declared here: the tier-A models already in join their groups during the build)
  const lmGeo = landmarkModels(C, ground);
  if (lmGeo) { const lm = new Mesh(lmGeo, new MeshLambertMaterial({ vertexColors: true })); lm.castShadow = lm.receiveShadow = true; scene.add(lm); }
  if (lmRows.length) { // tier A models (vnkit_lm.py, packs lma-<scene>) at the place's x, y unturned, on the lowest
    // ground under their footprint, lit at night by their kit.json `night` (lmdraw.js); the others shaped from their
    // OSM parts with a type template (flat-shaded, both sides)
    const modelled = new Set();
    // (each a Group of the LOD levels loaded so far, lmLod; its levels stream in after the first frame)
    const lmAt = (name, x, y, g, r) => { const grp = new Group(); grp.name = name; grp.position.set(x, g, -y); modelExtras(grp, name); scene.add(grp); const s = { name, x, y, r, grp, parts: new Map(), key: "", want: new Set(), seen: false }; lms.push(s); if (getAsset(name)) lmPart(s, 0); };
    for (const r of lmRows) {
      if (!r.asset || !kitInfo(r.asset)) continue;
      lmAt(r.asset, r.x, r.y, Math.min(...footprint(r, kitInfo(r.asset)).map(([x, y]) => ground0(x, y))), r); // (the unlifted ground: a bridge stands on the river bed)
      modelled.add(r.id);
    }
    for (const [n, a] of kitPlaces(C.id)) lmAt(n, a.place.x, a.place.y, ground0(a.place.x, a.place.y), null); // tier-A models of places with no registry row (kit.json "place": Hồ Con Rùa)
    const lm = shapeMesh(lmRows, ground, modelled);
    if (lm) scene.add(lm);
  }

  await pause();
  // trees: in parks (illustrative placement inside the mapped parks) and along streets, kept off buildings
  const r = rng(7), tgs = treeGeos(phone), treeAt = [[], [], []];
  const sp = sched.tracks.length ? createSpace(C, { roads: C.roads, reuse: sp0 }) : sp0, F = furniture(C, C.roads, sp, r, phone); // (world/place.js: off every carriageway, building and water)
  if (occ) F.poles.length = F.lamps.length = 0; // (occupier_built: no street furniture among the structures built under the occupation, like the shop fronts)
  for (const [x, y, k] of F.trees) treeAt[k].push([x, y]);
  // over water (a bridge): no trees or power poles there
  const wbox = (C.water || []).map((w) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i + 1 < w.length; i += 2) { a = Math.min(a, w[i]); c = Math.max(c, w[i]); b = Math.min(b, w[i + 1]); d = Math.max(d, w[i + 1]); } return [a, b, c, d, w]; });
  const wet = (x, y) => wbox.some(([a, b, c, d, w]) => x >= a && x <= c && y >= b && y <= d && inside(w, x, y)) !== (sea && !(C.land || []).some((l) => inside(l, x, y)));
  const month = vnParts(clockNow()).m, redBang = month === 12 || month <= 2; // bàng leaves turn red in the cool months
  const leaf = ["#ffffff", "#e8f2d8", "#f4f8e0", "#dcebc8", "#fff3d8", "#eef6e4"];
  const tmat = holed(new MeshLambertMaterial({ vertexColors: true }), "", true), lowTG = lowTrees();
  // the kit's trees (bàng, sao, dầu) in the tiles near the player, the lighter procedural ones farther (view() swaps them)
  const treeTiles = [], TREEK = ["tree_bang", "tree_sao", "tree_dau"];
  treeAt.forEach((all, k) => {
    const byTile = new Map();
    for (const p of all) { const key = `${Math.floor(p[0] / tile)},${Math.floor(p[1] / tile)}`; (byTile.get(key) || byTile.set(key, []).get(key)).push(p); }
    for (const [key, list] of byTile) {
      const ms = [new InstancedMesh(tgs[k], tmat, list.length)];
      ms[0].castShadow = true;
      list.forEach(([x, y], i) => {
        const s = 0.82 + r() * 0.36, ry = r() * 6.28, sy = s * (0.9 + r() * 0.25), c = new Color(k === 0 && redBang && r() < 0.35 ? "#f0a070" : leaf[(i * 7 + k) % leaf.length]);
        tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ.setFromAxisAngle(UP, ry), tmpS.set(s, sy, s)); // (both drawn at real sizes)
        for (const m of ms) { m.setMatrixAt(i, tmpM); m.setColorAt(i, c); }
      });
      for (const m of ms) { m.computeBoundingSphere(); disposables.push(m); } // (data only, not in the scene: treePools draw them)
      const [i0, j0] = key.split(",").map(Number);
      treeTiles.push({ x: (i0 + 0.5) * tile, y: (j0 + 0.5) * tile, far: ms[0], near: null, nearOn: false, k });
    }
  });
  // the procedural trees outside the near kit tiles, per kind: "mid" (the full shapes) within TREE_D of the camera,
  // "low" (lowTrees) beyond, up to the haze; rebucketed per instance every KB_STEP m (tbucket), crossfaded
  const treePools = [0, 1, 2].map((k) => {
    const n = Math.max(1, treeTiles.filter((t) => t.k === k).reduce((a, t) => a + t.far.count, 0));
    const mk = (g, cast) => {
      const m = new InstancedMesh(g.clone(), tmat, n);
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(n * 3), 3);
      m.geometry.setAttribute("lodF", new InstancedBufferAttribute(new Float32Array(n * 4), 4));
      m.count = 0; m.castShadow = cast; scene.add(m);
      return m;
    };
    return { mid: mk(tgs[k], false), mids: mk(tgs[k], true), low: mk(lowTG[k], false) }; // (mids: inside the shadow box, casting)
  });
  const tbAt = [Infinity, Infinity, 0];
  function tbucket() {
    const cx = camera.position.x, cz = camera.position.z;
    if (Math.hypot(cx - tbAt[0], cz - tbAt[1]) < 6 && !turned(tbAt)) return;
    tbAt[0] = cx; tbAt[1] = cz; tbAt[2] = wedgeNow();
    const TD = TREE_D(), FT = FAR_R * 1.6, fm = [0, 0, TD * 0.9, TD * 1.1], fl = [TD * 0.9, TD * 1.1, 0, 0];
    const cnt = treePools.map(() => [0, 0, 0]);
    for (const tt of treeTiles) {
      if (tt.nearOn) continue;
      const P = treePools[tt.k], X = tt.far.instanceMatrix.array, Cc = tt.far.instanceColor.array, c = cnt[tt.k];
      for (let i = 0; i < tt.far.count; i++) {
        const dx = X[i * 16 + 12] - cx, dz = X[i * 16 + 14] - cz, d = Math.hypot(dx, dz);
        if (!inWedge(dx, dz, d)) continue;
        if (d < TD * 1.1 + 6) { const s = inShadow(X[i * 16 + 12], X[i * 16 + 14]) ? 2 : 0, M = s ? P.mids : P.mid, j = c[s]++; M.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); M.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); M.geometry.attributes.lodF.array.set(fm, j * 4); }
        if (d > TD * 0.9 - 6 && d < FT) { const j = c[1]++; P.low.instanceMatrix.array.set(X.subarray(i * 16, i * 16 + 16), j * 16); P.low.instanceColor.array.set(Cc.subarray(i * 3, i * 3 + 3), j * 3); P.low.geometry.attributes.lodF.array.set(fl, j * 4); }
      }
    }
    treePools.forEach((P, k) => { for (const [m, n] of [[P.mid, cnt[k][0]], [P.low, cnt[k][1]], [P.mids, cnt[k][2]]]) { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = m.instanceColor.needsUpdate = m.geometry.attributes.lodF.needsUpdate = true; if (n) m.computeBoundingSphere(); } });
  }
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

  // --- G1.6: the kit near the player, relaid every ~40 m (25 m on phones): the modular nhà ống (shop front, upper floors
  // by a hash: plain, balcony or window cage; the roof by geom.js's roof rule with water tanks and antennas), the things
  // in front of the shops (pot plants, a vertical sign, a food cart with stools, plastic stools) and the kit poles. The
  // houses are the nearest KIT_CAP within KIT_R; their box fronts and roofs are dropped by the shader within kitR.
  // (the look's clean tier: the phone's ranges; on a phone four fifths of them)
  let lodTier = "real", KIT_R, KIT_CAP, POLE_R, POLE_CAP, BLOCK_R, BLOCK_COST, FAR_R;
  const ranges = () => {
    const lite = phone || lodTier === "clean", f = phone && lodTier === "clean" ? 0.8 : 1;
    [KIT_R, KIT_CAP, POLE_R, POLE_CAP, BLOCK_R, BLOCK_COST] = lite ? [110 * f, 120 * f, 70 * f, 14, 100 * f, 1600 * f] : [170, 380, 140, 40, 150, 3600]; // (real: the kit's facade modules to ~170 m (blocks 150 m), the textured boxes beyond)
    FAR_R = (lite ? 380 : 650) * f; // small things (tanks, poles, lamp posts) beyond it are not drawn
  };
  ranges();
  /** [far boxes beyond, details within] in metres from the camera to a tile's centre (≥ the tile's half diagonal) */
  /** The distance (camera → tree) where the procedural trees give way to the far ones. */
  const TREE_D = () => (phone || lodTier === "clean" ? 80 : 150);
  function TILE_D() { const lite = phone || lodTier === "clean"; return phone && lodTier === "clean" ? [240, 180] : lite ? [280, 200] : [420, 240]; }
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
      const n = o.n || 0, X = o.mx, e = lodEntry(o.name), cfg = { fovY, viewH, tier: lodTier, minD: LOD_MIN_D };
      const bands = e ? lodBands(e, cfg) : [{ level: 0, from: 0, to: Infinity }];
      // a coarser level that some instance here falls in but is not loaded: fetch its file (after the first frame;
      // until it lands the finer level covers its band: more triangles for a moment, never less detail)
      const F = levelsOn && lodFull(o.name);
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
            k.m.receiveShadow = true; k.m.userData.cast0 = k.m.castShadow; k.m.castShadow &&= lodTier !== "clean"; scene.add(k.m);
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
        if (Math.hypot(mx[i * 16 + 12] - x, mx[i * 16 + 14] + y) > FAR_R * f.k) continue;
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
  const hk = (k, s) => (Math.imul(k + 1, 2654435761) ^ Math.imul(s + 7, 40503)) >>> 0;
  const P3 = (a) => a.map(hex3);
  const TONC = P3(["#3f6f9a", "#a8432f", "#9aa0a3", "#4f7f5a", "#5f86a8"]), POTC = P3(["#9a5638", "#2e5f9a", "#b06a42", "#3b6f52", "#7a5238", "#c8c0b0"]);
  const SIGNC = P3(["#b0302a", "#e0b828", "#22588f", "#2f8a4c", "#c83a30", "#d8862a", "#1e7a8a", "#e2ded4"]), STOOLC = P3(["#c8402f", "#2d6fb0", "#d9b53e", "#3b8a52"]), GREY = hex3("#9a9a96");
  const MOTOC = P3(["#1c1d20", "#e4e2dc", "#8c1f22", "#9ea2a6", "#23345a", "#5a5e63", "#c8c2b4", "#2a2c30", "#6e1a1c", "#d8d6d0"]); // (parked bikes: black, pearl, wine, silver, navy …)
  let kitAt = null;
  // lettered shop signs, wall AC units and balcony laundry with the kit's fronts (world/clutter.js; not on WebGPU: its
  // atlas cells are a shader patch)
  const clutter = gpu ? null : streetClutter({ phone });
  if (clutter) scene.add(...clutter.meshes);
  const kitStats = { houses: 0, blocks: 0, modules: 0, r: 0, poles: 0 };
  /** The bays of a block's walls (about 4 m each): f(x, z (three), yaw, sx, bay number). */
  function bays(o, f) {
    for (let i = 0, q = 0; i < o.walls.length; i += 4) {
      const ax = o.walls[i], ay = o.walls[i + 1], bx = o.walls[i + 2], by = o.walls[i + 3], L = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(L / 4));
      const nx = (by - ay) / L, ny = -(bx - ax) / L, yaw = Math.atan2(nx, -ny);
      for (let j = 0; j < n; j++, q++) { const t = (j + 0.5) / n; f(ax + (bx - ax) * t + nx * 0.02, -(ay + (by - ay) * t + ny * 0.02), yaw, L / (4 * n), q); }
    }
  }
  /** A block's storeys: [ground height, storey height, storeys above the ground floor, y scale] by kind. */
  const rows = (o) => { const [g0, f0] = o.kind === "tower" || o.kind === "office" ? [6, 14.4] : o.kind === "colonial" ? [4.6, 4.2] : [4.2, 3.3], nf = Math.max(o.kind === "tower" || o.kind === "office" ? 1 : 0, Math.round((o.h - g0) / f0)); return [g0, f0, nf, o.h / (g0 + f0 * nf)]; };
  const blockCost = (o) => (o.cost ??= (() => { let n = 0; bays(o, () => n++); return n * (rows(o)[2] + 2); })());
  /** One block: per bay a ground module, the storeys and a cap (shop, AC/balcony columns and signs; tower glass;
   * colonial arcade, shuttered windows and a cornice). */
  function kitBlock(o) {
    const [g0, f0, nf, sy] = rows(o), top = o.g + o.h, T = o.kind === "tower" || o.kind === "office", Co = o.kind === "colonial";
    const glass = hk(o.k, 500) % 3 ? "tw_glass" : "tw_fins";
    bays(o, (X, Z, yaw, sx, q) => {
      const sb = SIGNC[hk(o.k, 400 + q) % 8];
      kput(T ? "tw_lobby" : Co ? "co_ground" : "mr_shop", X, o.g, Z, yaw, sx, sy, 1, o.paint, sb);
      if (clutter && !T && hk(o.k, 700 + q) % 100 < (Co ? 30 : 85)) {
        const fx = Math.sin(yaw), fz = Math.cos(yaw), h = hk(o.k, 701 + q);
        clutter.sign(X + fx * 0.32, o.g + g0 * sy - 0.6, Z + fz * 0.32, yaw, 4 * sx * 0.86, 0.85, false, h);
        if (!Co && nf > 1 && h % 100 < 22) for (const sd of [1, -1]) clutter.sign(X + fx * 0.6 + Math.cos(yaw) * 1.7 * sx, o.g + (g0 + 1.6) * sy, Z + fz * 0.6 - Math.sin(yaw) * 1.7 * sx, yaw + (sd * Math.PI) / 2, 0.6, 2.4, true, h >>> 4);
      }
      const balc = hk(o.k, 200 + q) % 100 < [80, 45, 12][hk(o.k, 199) % 3]; // (a balcony scheme per block: most, some or few bays)
      for (let s = 0; s < nf; s++) {
        const name = T ? glass : Co ? "co_floor" : s < 2 && hk(o.k, 300 + q * 7 + s) % 100 < 30 ? "mr_floor_sign" : balc ? "mr_floor_balc" : "mr_floor_ac";
        kput(name, X, o.g + (g0 + f0 * s) * sy, Z, yaw, sx, sy, 1, o.paint, SIGNC[hk(o.k, 600 + q * 7 + s) % 8]);
      }
      kput(T ? "tw_crown" : Co ? "co_cornice" : "mr_cap", X, top, Z, yaw, sx, 1, 1, o.paint);
    });
  }
  /** One kit house: modules on the front line, the roof over the footprint, roof things and shop-front things. */
  function kitHouse(o) {
    const Lf = Math.hypot(o.bx - o.ax, o.by - o.ay), nm = Lf > 6.5 ? 2 : 1, sx = Lf / (4 * nm);
    const tall = o.h >= 15 && hasMid, g0 = tall ? 4.2 : 3.6; // G1.7: a narrow mid-rise (5+ storeys) takes the shophouse-block modules
    const nf = Math.max(0, Math.round((o.h - g0) / 3.3)), sy = o.h / (g0 + 3.3 * nf);
    const fx = Math.sin(o.yaw), fz = Math.cos(o.yaw), cy = Math.cos(o.yaw), balc = hk(o.k, 89) % 100 < 50;
    for (let j = 0; j < nm; j++) {
      const f = (j + 0.5) / nm, X = o.ax + (o.bx - o.ax) * f + fx * 0.02, Z = -(o.ay + (o.by - o.ay) * f) + fz * 0.02;
      kput(tall ? "mr_shop" : "no_shop", X, o.g, Z, o.yaw, sx, sy, 1, o.paint, tall ? SIGNC[hk(o.k, 88 + j) % 8] : o.awning);
      if (clutter) { // a lettered board over the shop, often a vertical one out from the wall, AC units, laundry
        const h = hk(o.k, 150 + j), w = Lf / nm, ax = (o.bx - o.ax) / Lf, az = -(o.by - o.ay) / Lf;
        if (h % 100 < 88) clutter.sign(X + fx * 0.34, o.g + g0 * sy - 0.55, Z + fz * 0.34, o.yaw, w * 0.86, 0.8, false, h >>> 3);
        if (nf > 0 && h % 100 < 42) { const e = (w / 2 - 0.35) * (h & 1 ? 1 : -1); for (const sd of [1, -1]) clutter.sign(X + ax * (e + sd * 0.01) + fx * 0.62, o.g + (g0 + 1.5) * sy, Z + az * (e + sd * 0.01) + fz * 0.62, o.yaw + (sd * Math.PI) / 2, 0.6, 2.3, true, h >>> 9); }
        for (let s = 0; s < nf; s++) {
          const v = hk(o.k, 90 + s * 2 + j) % 100, a = hk(o.k, 160 + s * 3 + j), y0 = o.g + (g0 + 3.3 * s) * sy;
          if (a % 100 < 55) { const e = (w / 2 - 0.62) * (a & 2 ? 1 : -1); clutter.ac(X + ax * e + fx * 0.03, y0 + 2.45 * sy, Z + az * e + fz * 0.03, o.yaw, a >>> 4); }
          if (!tall && v >= 38 && v < 74 && a % 100 > 50) clutter.laundry(X + fx * 0.85, y0 + 2.35 * sy, Z + fz * 0.85, o.yaw, a >>> 8);
        }
      }
      for (let s = 0; s < nf; s++) {
        const v = hk(o.k, 90 + s * 2 + j) % 100;
        const name = tall ? (s < 2 && v < 25 ? "mr_floor_sign" : balc !== (v < 15) ? "mr_floor_balc" : "mr_floor_ac") : v < 38 ? "no_floor" : v < 74 ? "no_floor_balcony" : "no_floor_cage";
        kput(name, X, o.g + (g0 + 3.3 * s) * sy, Z, o.yaw, sx, sy, 1, o.paint, SIGNC[(v + j) % 8]);
      }
    }
    const top = o.g + o.h, R = (lx, lz) => [o.x + lx * cy + lz * fx, -o.y - lx * fx + lz * cy]; // roof-local → three x, z
    if (o.roof === "ngoi") kput("no_roof_ngoi", o.x, top, -o.y, o.yaw + Math.PI / 2, o.d / 4, Math.min(1.3, o.w / 4), o.w / 4, o.paint); // (the ridge runs front to back: the gable faces the street)
    else kput(o.roof === "terrace" ? "no_roof_terrace" : "no_roof_flat", o.x, top, -o.y, o.yaw, o.w / 4, 1, o.d / 4, o.paint);
    if (o.roof === "ton") { const dt = Math.min(o.d, 6), [tx, tz] = R(0, -(o.d - dt) / 2); kput("no_roof_ton", tx, top, tz, o.yaw, o.w / 4, 1, dt / 4, GREY, TONC[o.k % 5]); } // a sheet shed over the back of the roof
    const flatTop = o.roof === "flat" || o.roof === "terrace";
    if (flatTop && hk(o.k, 120) % 100 < 65) { const [tx, tz] = R((hk(o.k, 121) % 2 ? 1 : -1) * o.w * 0.24, o.d * 0.12); kput(hk(o.k, 122) % 2 ? "water_tank_v" : "water_tank_h", tx, top + 0.05, tz, o.yaw, 1, 1, 1); }
    if (o.roof !== "ngoi" && hk(o.k, 123) % 100 < 30) { const [tx, tz] = R((hk(o.k, 121) % 2 ? -1 : 1) * o.w * 0.28, -o.d * 0.3); kput(hk(o.k, 124) % 3 ? "antenna_tv" : "antenna_dish", tx, top + (o.roof === "ton" ? 2.85 : 0.05), tz, o.yaw, 1, 1, 1); }
    // on the sidewalk in front of the shop (never on a carriageway, in water or in a building: world/place.js)
    for (const [name, x, y, yaw, pa, pb] of frontProps(o, sp, hk, { POTC, SIGNC, STOOLC, MOTOC })) kput(name, x, surface(x, y) + kitDy(name), -y, yaw, 1, 1, 1, pa, pb);
  }
  function relay(x, y) {
    if (kitAt && Math.hypot(x - kitAt[0], y - kitAt[1]) < (phone ? 25 : 40)) return;
    kitAt = [x, y];
    const near = (list, R) => { const c = []; for (let i = 0; i < list.length; i++) { const o = list[i], d = (o.x - x) ** 2 + (o.y - y) ** 2; if (d < (R + 30) ** 2) c.push([d, i]); } return c.sort((a, b) => a[0] - b[0]); };
    const cut = (c, n, R) => (n < c.length ? (n ? (Math.sqrt(c[n - 1][0]) + Math.sqrt(c[n][0])) / 2 : Math.sqrt(c[0][0]) - 0.01) : R + 30); // halfway to the first one left out
    const c = near(kitHouses, KIT_R), cb = near(kitBlocks, BLOCK_R);
    let n = 0, nb = 0, cost = 0;
    while (n < c.length && n < KIT_CAP && c[n][0] < KIT_R * KIT_R) n++;
    while (nb < cb.length && cb[nb][0] < BLOCK_R * BLOCK_R && cost + blockCost(kitBlocks[cb[nb][1]]) <= BLOCK_COST) cost += blockCost(kitBlocks[cb[nb++][1]]);
    const r = !getAsset("no_shop") && bgeo.kit.length ? 0 : Math.max(0, Math.min(cut(c, n, KIT_R), cut(cb, nb, BLOCK_R))), r2 = r * r; // (one drop radius: every kit house and block inside it is drawn)
    let nh = 0, nbk = 0;
    clutter?.reset();
    for (let q = 0; q < n && c[q][0] < r2; q++, nh++) kitHouse(kitHouses[c[q][1]]);
    for (let q = 0; q < nb && cb[q][0] < r2; q++, nbk++) kitBlock(kitBlocks[cb[q][1]]);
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
    signs?.relay(x, y, kput);
    if (poleFar) { poleFar.count = np; poleFar.instanceMatrix.needsUpdate = true; poleFar.computeBoundingSphere(); }
    const mods = [...kits.values()].reduce((s, o) => s + o.buf.length / 9, 0);
    kflush(); clutter?.flush();
    Object.assign(kitStats, { houses: nh, blocks: nbk, modules: mods, r: Math.round(r), poles: isKit.size });
  }

  // --- G1.5: where the player starts: on a dry sidewalk of a main street near the scene's centre, facing the most open
  // view, with a landmark in sight when one is near (scored over 16 headings; never in water or inside a building)
  function pickStart() {
    const cands = [];
    for (const row of C.roads || []) {
      if (row[0] > 3) continue;
      const len = pathOf(row, 1).len;
      for (let i = 1, run = 0; i + 3 < row.length; run += Math.hypot(row[i + 2] - row[i], row[i + 3] - row[i + 1]), i += 2) {
        const d = Math.hypot(row[i], row[i + 1]);
        if (d < 500) cands.push([d + (run > 22 && len - run > 22 ? 0 : 450), row, i]); // (away from a junction first)
      }
    }
    cands.sort((a, b) => a[0] - b[0]);
    const lms = (C.landmarks || []).filter((l) => !wet(l.x, l.y) || /Dragon/.test(l.name));
    const clutter = [...treeAt.flat(), ...poles, ...lamps];
    const shopG = new Map(), gk = (i, j) => i * 4099 + j; // G1.6: a street lined with nhà ống shops (kit houses within 60 m)
    for (const o of bgeo.kit) { const k = gk(Math.floor(o.x / 30), Math.floor(o.y / 30)); shopG.set(k, (shopG.get(k) || 0) + 1); }
    const shops = (x, y, r = 2, full = 40) => { let n = 0; const i0 = Math.floor(x / 30), j0 = Math.floor(y / 30); for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) n += shopG.get(gk(i, j)) || 0; return Math.min(1, n / full); };
    let best = null;
    for (const [d, row, i] of cands.slice(0, 90)) {
      const hd = Math.atan2(row[i + 3] - row[i + 1], row[i + 2] - row[i]), off = (row.w ?? ROAD[row[0]].w) / 2 + 1.8;
      for (const sd of [1, -1]) {
        const x = (row[i] + row[i + 2]) / 2 + Math.sin(hd) * off * sd, y = (row[i + 1] + row[i + 3]) / 2 - Math.cos(hd) * off * sd;
        if (Math.abs(x) > half - 60 || Math.abs(y) > half - 60 || block.hit(x, y, 0.8) || wet(x, y) || roadD(x, y) < off - 0.4) continue; // (not on the other carriageway)
        if (clutter.some(([px, py]) => Math.abs(px - x) < 5 && Math.abs(py - y) < 5)) continue; // not against a pole or a trunk
        const along0 = Math.atan2(Math.cos(hd), Math.sin(hd)), shop = shops(x, y); // the street's bearing as a yaw
        const poleNear = poles.filter(([px, py]) => Math.abs(px - x) < 20 && Math.abs(py - y) < 20); // (none between the camera and the player)
        for (let k = 0; k < 16; k++) {
          const yaw = (k / 16) * 6.2832, vx = Math.sin(yaw), vy = Math.cos(yaw);
          const open = block.ray(x, y, 3, x + vx * 140, y + vy * 140, 3), back = Math.min(...[-2.2, 0, 2.2].map((o) => block.ray(x + vy * o, y - vx * o, 4, x - vx * 18 + vy * o, y - vy * 18 - vx * o, 10))); // (a camera-wide corridor: kit balconies stand out of the footprints)
          if (back < 0.95 || Math.abs(Math.cos(yaw - along0)) < 0.8) continue; // (the camera would sit in a building, or in the shop fronts' balconies, behind the player)
          if (poleNear.some(([px, py]) => { const t = -((px - x) * vx + (py - y) * vy); return t > 2 && t < 18 && Math.abs((px - x) * vy - (py - y) * vx) < 3; })) continue;
          let see = 0;
          for (const l of lms) {
            const dl = Math.hypot(l.x - x, l.y - y);
            if (dl < 35 || dl > 380) continue;
            const da = Math.abs(((Math.atan2(l.x - x, l.y - y) - yaw + 9.4248) % 6.2832) - 3.1416);
            if (da < 0.55 && block.ray(x, y, 12, l.x, l.y, 12) > 1 - 45 / dl) see = Math.max(see, 1 - da / 0.55); // in sight (the landmark's own building aside)
          }
          const sc = open + 0.5 * back + 1.6 * see + 0.5 * Math.abs(Math.cos(yaw - along0)) + 0.6 * shop + 1.6 * (shops(x + vx * 35, y + vy * 35, 1, 14) + shops(x + vx * 75, y + vy * 75, 1, 14)) / 2 - d / 700; // (looking down a street: traffic and people in view; shops along it)
          if (!best || sc > best.sc) best = { x, y, yaw, sc };
        }
      }
    }
    return best || { x: 0, y: 0, yaw: 0, sc: 0 };
  }
  const start = pickStart();

  // --- things that move: positions = f(t, seed) ---------------------------------------------------------------------
  // a share of the vehicles and the sidewalk walkers live near the player (planned here, re-planned when they walk far)
  const LOCAL_V = occ ? 0 : phone ? 56 : 150, LOCAL_W = occ ? 0 : phone ? 80 : 220; // (G1.6: denser near the player)
  const nearRows = (x, y, R, maxCls) => C.drive.filter((row) => { if (row[0] > maxCls) return false; for (let i = 1; i + 1 < row.length; i += 2) if (Math.abs(row[i] - x) < R && Math.abs(row[i + 1] - y) < R) return true; return false; });
  // (G1.6: the nearest streets fill first, two passes, so the street the player stands on is busy)
  const rowD = (row, x, y) => { let d = Infinity; for (let i = 1; i + 1 < row.length; i += 2) d = Math.min(d, Math.hypot(row[i] - x, row[i + 1] - y)); return d; };
  const ends = roadEnds(C.drive); // (G1.7: short streets drive on through their junctions)
  const localV = (x, y, seed) => {
    const near = nearRows(x, y, 260, 4).map((row) => [Math.min(row[0], 3), ...row.slice(1)]).sort((a, b) => rowD(a, x, y) - rowD(b, x, y)), out = [];
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < near.length && out.length < LOCAL_V; i++) out.push(...planVehicles([near[i]], seed + i * 7 + pass * 1009, LOCAL_V - out.length, 0.22, ends));
    return out;
  };
  const vehicles = occ ? [] : planVehicles(C.drive, 11, (phone ? 160 : 420) - LOCAL_V, 1, ends);
  const lv = localV(start.x, start.y, 17);
  for (let i = 0; i < LOCAL_V && lv.length; i++) vehicles.push({ ...lv[i % lv.length], off: lv[i % lv.length].off + (i >= lv.length ? 37 * i : 0), local: true });
  const relane = (v) => { v.lane = Math.sign(v.lane || 1) * (VEH[v.kind].cls === "bike" ? Math.abs(v.lane) + 0.9 : Math.abs(v.lane)); };
  const cum = mixFor(null, { tourist: C.id === "hn" }), vr = rng(23);
  const byKind = VEH.map(() => []);
  for (const v of vehicles) {
    let k = pick(cum, vr());
    if (VEH[k].cls === "big" && (v.p.len < 120 || vehicles.indexOf(v) % 3)) k = pick(cum, vr() * 0.85); // fewer big ones in a small square (illustrative)
    v.kind = k; relane(v);
    byKind[k].push(v);
  }
  // G1.5 kit LOD: pools of instances refilled every frame, the kit's model near the player, the procedural one farther
  // (riders and walkers are ~1.3k triangles in the kit: a distance cut keeps phones in budget)
  const pl = [start.x, start.y], NEAR_V = phone ? 55 : 70, NEAR_W = phone ? 40 : 55; // (the kit models are 1.3–4.6 k triangles: beyond these a vehicle is a few dozen pixels, the light shape does; 150 m of kit traffic was ~0.7 M triangles and a third of the desktop frame)
  function pool(g, mat, cap) {
    const m = instanced(g, mat, cap);
    m.instanceMatrix.setUsage(DynamicDrawUsage); scene.add(m); // (frustum-culled by the camera and the shadow pass: done() refits its sphere)
    const A = m.geometry.attributes.paintA, B = m.geometry.attributes.paintB;
    let n = 0;
    return {
      m, ok: () => n < cap, reset() { n = 0; },
      put(mx, pa) { // (none beyond 0.6 × FAR_R of the camera or outside the view wedge: people and vehicles are dots there)
        const dx = mx.elements[12] - camera.position.x, dz = mx.elements[14] - camera.position.z, d = Math.hypot(dx, dz);
        if (d > FAR_R * 0.6 || !inWedge(dx, dz, d)) return;
        m.setMatrixAt(n, mx); if (A && pa) { A.setXYZ(n, pa[0][0], pa[0][1], pa[0][2]); B.setXYZ(n, pa[1][0], pa[1][1], pa[1][2]); } n++; },
      done() { m.count = n; m.visible = n > 0; m.instanceMatrix.needsUpdate = true; if (A) A.needsUpdate = B.needsUpdate = true; if (n) m.computeBoundingSphere(); },
    };
  }
  const near = (x, y, R) => Math.abs(x - pl[0]) < R && Math.abs(y - pl[1]) < R;
  const vmat = tinted();
  const vmesh = byKind.map((list, k) => {
    if (!list.length) return null;
    const id = VEH[k].id, cls = VEH[k].cls;
    const paints = list.map((_, i) => [hex3(cls === "car" ? (id === "taxi" ? "#f4f1e8" : CAR_PAINT[(i * 7) % CAR_PAINT.length]) : cls === "big" ? (id === "bus" ? "#2f7f8f" : id === "coach" ? "#f4f1e8" : "#5b5f66") : BIKE_PAINT[(i * 5) % BIKE_PAINT.length]),
      hex3(id === "container" ? CONTAINER[i % 3] : SHIRT[(i * 3) % SHIRT.length])]);
    return { id, list, paints, far: pool(vehicleGeo(id), vmat, list.length), near: null }; // (near: the kit's model, kitLife())
  }).filter(Boolean);
  // boats: a hull with a small cabin, on rivers and canals (illustrative)
  const boats = occ ? [] : [...boatPlan(C, sp), ...sched.filter((o) => o.kind === "ferry").map((o) => ({ sched: o }))]; // (world/place.js: river boats where the water is wide enough, ferries by their timetable)
  let BOATK = ["boat_ghe", "boat_sampan", "boat_ghe", "boat_barge"]; // (rivers: ghe, xuồng, a sand barge now and then; divlife: the catalog's river vessels of the region, setLifeKinds)
  let boatKitM = null; // (kitLife())
  const boatM = instanced(merge([[box(2.6, 0.9, 8), "#ffffff", M(0, 0.45, 0), 1], [new ConeGeometry(1.3, 2.2, 4, 1).rotateX(Math.PI / 2).rotateZ(Math.PI / 4), "#ffffff", M(0, 0.45, 5.0, 0, 0, 0, 1.4, 0.7, 1), 1], [box(2.0, 1.3, 3), "#f4efe2", M(0, 1.5, -1.2)], [box(2.2, 0.15, 3.4), "#2f6a58", M(0, 2.2, -1.2)]]), tinted(), Math.max(1, boats.length));
  boatM.count = boats.length; boatM.frustumCulled = false; scene.add(boatM);
  const boatC = (i) => ["#7a4e2d", "#2e5e8e", "#3d7a52", "#8e2f2a"][(i * 3) % 4];
  boats.forEach((_, i) => paint(boatM, i, boatC(i)));
  // metro / trains: a 3-car train on every rail line, back and forth
  const trains = (occ ? [] : sched).filter((o) => o.kind !== "ferry"), CARS = 4; // (up to 4 cars each; a train shows 3)
  const carM = instanced(merge([[box(3, 3.2, 18), "#ffffff", M(0, 1.9, 0), 1], [box(3.04, 1.0, 16), "#22303c", M(0, 2.4, 0)], [box(3.05, 0.25, 18), "#ffffff", M(0, 1.2, 0), 2], [box(2.6, 0.5, 17), "#3a3530", M(0, 0.25, 0)]]), tinted(), Math.max(1, trains.length * CARS));
  carM.count = trains.length * CARS; carM.frustumCulled = false; scene.add(carM);
  trains.forEach((o, i) => { for (let c = 0; c < CARS; c++) paint(carM, i * CARS + c, o.kind === "metro" ? "#f4f6f7" : "#f0ece2", o.kind === "metro" ? "#2e86c1" : "#1e5e3a"); });

  // interactables: landmarks, markets (stalls + a crowd), stations
  const items = [];
  const markerGeo = new OctahedronGeometry(1.6, 0), markerMat = new MeshLambertMaterial({ color: "#f0c040", emissive: "#7a5a10", flatShading: true });
  const markers = [];
  for (const l of C.landmarks || []) {
    const g = ground(l.x, l.y), mk = new Mesh(markerGeo, markerMat);
    mk.position.set(l.x, g + 22, -l.y); scene.add(mk); markers.push(mk);
    const lab = label(l.name, null, { color: "#ffe9a8", scale: 0.8 }); lab.position.set(l.x, g + 26, -l.y); scene.add(lab);
    items.push({ kind: "landmark", data: l, x: l.x, y: l.y, r: 45, lab });
  }
  const crowd = occ ? [] : crowds(C, sp, phone), stalls = occ ? [] : marketStalls(C, sp); // (world/place.js: off carriageways, buildings and water; occupier_built: none)
  for (const m of C.markets || []) {
    const lab = label(m.name, null); lab.position.set(m.x, ground(m.x, m.y) + 8, -m.y); scene.add(lab);
    items.push({ kind: "market", data: m, x: m.x, y: m.y, r: 16, lab });
  }
  const lv1 = (n) => getAsset(`${n}@1`) || getAsset(n); // (LOD1: a market is one mesh, and LOD0 would only pay off within ~10 m of these small things)
  const cart = lv1("stall_cart"), stools = lv1("stools_set");
  if (stalls.length && cart && stools) { // the kit: a street-food cart and, beside it, a low table with plastic stools
    const cm = instanced(cart.geometry, cart.material, stalls.length), tm = instanced(stools.geometry, stools.material, stalls.length);
    stalls.forEach(([x, y, a, i], k) => {
      const yaw = Math.PI / 2 - a; // facing out of the market's ring
      tmpQ.setFromAxisAngle(UP, yaw);
      tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ, tmpS.set(1, 1, 1)); cm.setMatrixAt(k, tmpM);
      const sx = x + Math.cos(a) * 2.2 - Math.sin(a) * 1.2, sy = y + Math.sin(a) * 2.2 + Math.cos(a) * 1.2;
      tmpM.compose(tmpP.set(sx, ground(sx, sy), -sy), tmpQ, tmpS); tm.setMatrixAt(k, tmpM);
      paint(cm, k, ["#c0392b", "#e67e22", "#2e86c1", "#27ae60", "#f4f1e8"][i % 5]); paint(tm, k, "#d8483a", ["#2e86c1", "#c0392b", "#e9c547", "#3d9a5b"][k % 4]);
    });
    scene.add(cm, tm);
  } else if (stalls.length) { // a table under a striped umbrella
    const sm = instanced(merge([[box(1.8, 0.8, 1.2), "#c9a46a", M(0, 0.4, 0)], [new CylinderGeometry(0.04, 0.04, 2.4, 5), "#5f5a52", M(0, 1.2, 0)], [new ConeGeometry(1.5, 0.6, 8), "#ffffff", M(0, 2.5, 0), 1], [box(1.4, 0.25, 0.9), "#ffffff", M(0, 0.92, 0), 2]]), tinted(), stalls.length);
    stalls.forEach(([x, y, a, i], k) => { tmpM.compose(tmpP.set(x, ground(x, y), -y), tmpQ.setFromAxisAngle(UP, a), tmpS.set(1, 1, 1)); sm.setMatrixAt(k, tmpM); paint(sm, k, ["#c0392b", "#e67e22", "#2e86c1", "#27ae60", "#f4f1e8"][i % 5], ["#e8c35a", "#7bbf6a", "#d8483a", "#f2efe6"][k % 4]); });
    scene.add(sm);
    farSet(cm, 0.3); farSet(tm, 0.3); farSet(sm, 0.3);
  }
  farSet(lampM); // (the lamp heads and their light pools stay: the night's lights far off)
  for (const s of C.stations || []) {
    const g = ground(s.x, s.y);
    const sign = new Mesh(merge([[new CylinderGeometry(0.1, 0.1, 3.3, 6), "#555a60", M(0, 1.65, 0)], [box(1.4, 1.4, 0.3), s.kind === "metro" ? "#c0392b" : "#2e5e8e", M(0, 4, 0)], [box(0.9, 0.2, 0.32), "#ffffff", M(0, 4, 0)]]), new MeshLambertMaterial({ vertexColors: true }));
    sign.position.set(s.x, g, -s.y); sign.castShadow = true; scene.add(sign);
    const lab = label(s.name, null, { color: "#d6ecff" }); lab.position.set(s.x, g + 7, -s.y); scene.add(lab);
    items.push({ kind: "station", data: s, x: s.x, y: s.y, r: 18, lab });
  }
  // near a structure built during the occupation: the note (mode.js checkNear), one item per building
  if (occ) for (const row of allB) items.push({ kind: "occupied", data: { since: C.occupied_since }, x: row[2], y: row[3], r: 30, lab: null });
  // walkers near the player (world/place.js): back and forth on one sidewalk, and a quarter crossing at the zebras
  const sideAt = crowd.length, spots = zebraSpots(C.lines, zebraW);
  const localW = (x, y, seed) => { const nc = Math.round(LOCAL_W / 4), c = crossingWalkers(spots, sp, x, y, seed + 1, nc); return [...c, ...sidewalkWalkers(C.roads, sp, x, y, seed, LOCAL_W - c.length)]; };
  const sw = localW(start.x, start.y, 29);
  for (let i = 0; i < LOCAL_W; i++) crowd.push(sw.length ? { ...sw[i % sw.length], off: sw[i % sw.length].off + (i >= sw.length ? 11 * i : 0) } : { x: 1e5, y: 1e5, a: 0, rad: 0, w: 0, ph: 0 });
  // positions of every walker at t, then kept apart (world/place.js separate: a push only where they stay on foot)
  const WP = new Float64Array(crowd.length * 2), WH = new Float64Array(crowd.length), WV = new Float64Array(crowd.length); // (WV: speed, m/s; 0 waiting)
  const onFoot = (x, y) => (sp.clear(x, y) >= 0.25 || onZebra(spots, x, y)) && !sp.hit(x, y, 0.3) && !sp.wet(x, y);
  // zebra crossers step (place.js stepWalker): they leave the kerb on the pedestrian phase where a signal stands
  // (setSignals, from the shared road graph: live.js) and only with no vehicle too close to stop (the shared sim's
  // within 15 m of the zebra; the f(t) ones, which do not yield, within 25 m); on the zebra they are obstacles the sim
  // brakes for (crossers())
  let pedSig = null, lastWT = null, obstacles = [];
  const canGo = (z) => {
    if (pedSig && pedSig(z, Date.now() / 1000) === false) return false;
    if (ext?.agents.some((a) => Math.abs(a.x - z.x) < 15 && Math.abs(a.y - z.y) < 15)) return false;
    return !carNear(z.x, z.y, 25);
  };
  function walkPos(t) {
    const dt = Math.min(0.5, Math.max(0, t - (lastWT ?? t))); lastWT = t;
    crowd.forEach((o, i) => { if (o.legs) stepWalker(o, dt, canGo, out3); else walkAt(o, t, out3); WP[2 * i] = out3[0]; WP[2 * i + 1] = out3[1]; WH[i] = out3[2]; WV[i] = out3[3]; });
    separate(WP, onFoot);
    if (obstacles.length) stepRound(WP, obstacles, onFoot); // divlife: walkers step round the standing and seated groups (life3d.js setObstacles)
  }
  const crossers = () => { const r = []; crowd.forEach((o, i) => { if (crossing(o)) r.push({ x: WP[2 * i], y: WP[2 * i + 1], v: 0, r: 0.5 }); }); return r; };
  let lifeAt = [start.x, start.y], lifeN = 0;
  /** Re-plan the local vehicles and sidewalk walkers around (x, y) once the player is 250 m from where they were planned. */
  function relife(x, y) {
    if (Math.hypot(x - lifeAt[0], y - lifeAt[1]) < 250) return;
    lifeAt = [x, y]; lifeN++;
    const nv = localV(x, y, 17 + lifeN * 13), nw = localW(x, y, 29 + lifeN * 7);
    let i = 0;
    for (const v of vehicles) if (v.local && nv.length) { const o = nv[i++ % nv.length]; Object.assign(v, { p: o.p, off: o.off + 41 * i, v: o.v, lane: o.lane }); relane(v); }
    for (let k = 0; k < LOCAL_W; k++) crowd[sideAt + k] = nw.length ? { ...nw[k % nw.length], off: nw[k % nw.length].off + 13 * k } : { x: 1e5, y: 1e5, rad: 0, w: 0, a: 0, ph: 0 };
    if (apool.size) animals = planAnimals(x, y, 41 + lifeN);
  }
  // walkers: instanced chibi figures (shirt and trousers as paints), some with a nón lá; tapping near one = a local's line
  const walkerGeo = merge([
    [new CapsuleGeometry(0.17, 0.22, 2, 7), "#ffffff", M(0, 0.78, 0, 0, 0, 0, 1, 1, 0.82), 1],
    [box(0.13, 0.5, 0.14), "#ffffff", M(0.08, 0.3, 0), 2], [box(0.13, 0.5, 0.14), "#ffffff", M(-0.08, 0.3, 0), 2],
    [new SphereGeometry(0.25, 9, 7), "#e2b48c", M(0, 1.22, 0)], [new SphereGeometry(0.262, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55), HAIR, M(0, 1.24, -0.02, -0.25)],
    [new SphereGeometry(0.035, 6, 5), "#241c18", M(0.09, 1.22, 0.23)], [new SphereGeometry(0.035, 6, 5), "#241c18", M(-0.09, 1.22, 0.23)],
  ]);
  // far: the procedural figures (every fourth with a nón lá); near: the kit's walkers by kind (nón lá, áo dài, áo bà ba…)
  const WALKER_FOOT = 0.05; // m: the procedural figure's soles above its origin (the legs' boxes)
  const body = pool(walkerGeo, tinted(), crowd.length), hats = pool(new ConeGeometry(0.46, 0.28, 14), new MeshLambertMaterial({ color: "#e9d8a6" }), crowd.length);
  const WK = ["walker_base", "walker_nonla", "walker_office", "walker_aodai", "walker_base", "walker_school", "walker_aobaba", "walker_nonla", "walker_elderly", "walker_hivis"];
  const wpool = new Map(); // (kitLife())
  const trou = ["#2f3a4f", "#3b4f74", "#24242a", "#f5f0e6", "#6b5a45"];
  const wpaint = crowd.map((_, i) => [hex3(LOOK.colour[i % LOOK.colour.length]), hex3(trou[(i * 3) % trou.length])]);

  // --- G1.6 animals where the land fits (illustrative, near the player): a dog in front of a shop now and then, chickens
  // by low houses (≤ 2 storeys), ducks on rivers and lakes, egrets at the water's edge, a buffalo with an egret on open
  // unbuilt ground of a town (< 6,000 buildings; no building within 40 m, no street within 30 m)
  const ANIM = { dog: phone ? 4 : 8, chicken: phone ? 8 : 18, duck: phone ? 8 : 18, egret: phone ? 4 : 10, buffalo: phone ? 2 : 4 };
  let animals = [];
  const apool = new Map(); // kit model → pool
  // divlife: which model fills a slot (dog, chicken, duck, egret, buffalo: the habitat the planner found) is the entity
  // catalog's pick for the scene's region, month and hour (setLifeKinds, ext/game/life3d.js); the slot name otherwise
  let lifeKinds = null;
  function planAnimals(x, y, seed) {
    const rr = rng(seed), out = [], cnt = {};
    const add = (slot, o) => { if ((cnt[slot] = (cnt[slot] || 0) + 1) <= ANIM[slot]) { const kind = lifeKinds?.animal ? lifeKinds.animal(slot, rr()) : slot; if (kind) out.push({ ...o, kind, slot }); } };
    const circle = (cx, cy, rad, w) => ({ x: cx, y: cy, a: rr() * 6.283, rad, w, ph: rr() * 6.283 });
    for (const o of kitHouses) {
      if (Math.abs(o.x - x) > 140 || Math.abs(o.y - y) > 140) continue;
      const mx = (o.ax + o.bx) / 2 + Math.sin(o.yaw) * 1.6, my = (o.ay + o.by) / 2 - Math.cos(o.yaw) * 1.6;
      if (roadD(mx, my) < 3.4 || wet(mx, my)) continue;
      if (hk(o.k, 130) % 100 < 6) add("dog", circle(mx, my, 0.8 + rr(), (rr() < 0.5 ? -1 : 1) * 0.25));
      if (o.h <= 7.5 && hk(o.k, 131) % 100 < 18) for (let i = 0; i < 3; i++) add("chicken", circle(mx, my, 0.5 + rr(), (rr() < 0.5 ? -1 : 1) * (0.1 + rr() * 0.2)));
    }
    for (const row of C.rivers || []) { // ducks paddle along a river near its bank
      if (row[0] <= 6) continue;
      let close = false;
      for (let i = 1; i + 1 < row.length; i += 2) if (Math.abs(row[i] - x) < 220 && Math.abs(row[i + 1] - y) < 220) { close = true; break; }
      if (!close) continue;
      const p = pathOf(row, 1), lane = Math.min(row[0], 400) / 2 - 4;
      for (let i = 0; i < 4; i++) add("duck", { p, off: rr() * p.len, v: (i % 2 ? 1 : -1) * 0.35, lane, w: 0 });
    }
    for (const w of C.water || []) { // lakes: ducks a few metres in, egrets on the dry edge
      for (let i = 0; i + 1 < w.length; i += 2) {
        const vx = w[i], vy = w[i + 1];
        if (Math.abs(vx - x) > 200 || Math.abs(vy - y) > 200 || rr() > 0.12) continue;
        let cx = 0, cy = 0; for (let j = 0; j + 1 < w.length; j += 2) { cx += w[j]; cy += w[j + 1]; } cx /= w.length / 2; cy /= w.length / 2;
        const L = Math.hypot(cx - vx, cy - vy) || 1, ix = vx + ((cx - vx) / L) * 6, iy = vy + ((cy - vy) / L) * 6, ox = vx - ((cx - vx) / L) * 1.5, oy = vy - ((cy - vy) / L) * 1.5;
        if (wet(ix, iy)) for (let k = 0; k < 3; k++) add("duck", circle(ix, iy, 1.5 + rr() * 2, 0.12));
        if (!wet(ox, oy) && roadD(ox, oy) > 5 && !block.hit(ox, oy, 0.5)) add("egret", circle(ox, oy, 0.1, 0));
      }
    }
    for (let i = 0; i < 60 && allB.length < 6000 && (cnt.buffalo || 0) < ANIM.buffalo; i++) { // open ground, in towns (not the big cities' parks)
      const bx = x + (rr() - 0.5) * 500, by = y + (rr() - 0.5) * 500;
      if (Math.abs(bx) > half - 20 || Math.abs(by) > half - 20 || wet(bx, by) || roadD(bx, by) < 30 || block.hit(bx, by, 40)) continue;
      add("buffalo", circle(bx, by, 2.5, 0.03)); add("egret", circle(bx + 2, by + 1, 0.4, 0.05));
    }
    // and in a town, a buffalo now and then walks across a village street, waiting at the kerb for the traffic (place.js)
    if (allB.length < 6000 && !occ) for (const o of buffaloCrossings(C.roads, sp, x, y, seed + 5, phone ? 1 : 2)) add("buffalo", o);
    return out;
  }
  let lastView = null, lastAT = null, nowT = 0;
  // street-name plates at the corners and QCVN 41 sign posts (world/signs.js, a lazy chunk; the world core's road file),
  // near the player: in once the module is (relay() then puts them in the kit)
  let signs = null;
  const reSign = () => { kitAt = null; if (lastView && !disposed) view(...lastView, true); };
  if (C.coreRoads && !occ) import("./world/signs.js").then((m) => { if (disposed) return; signs = m.createSigns(C.coreRoads, sp, surface, scene, phone, reSign); reSign(); }).catch((e) => console.warn("game: no street signs", e));
  /** A vehicle within 20 m of (x, y): the shared sim's near the player, or the f(t) ones (a buffalo waits for it). */
  const carNear = (x, y, R = 20) => {
    if (ext?.agents.some((a) => Math.abs(a.x - x) < R && Math.abs(a.y - y) < R)) return true;
    const tt = nowT, q = [0, 0, 0];
    return vehicles.some((v) => { vehicleAt(v, tt, q); return Math.abs(q[0] - x) < R && Math.abs(q[1] - y) < R; });
  };
  /** The late kit packs (assets.js LATE: trees, vehicles, people, boats, animals arrive after the first frame): swap
   * them in where they belong; until then the procedural shapes stand in. Safe to call again. */
  function kitLife() {
    if (disposed) return;
    for (const k of vmesh) if (!k.near) { const a = getAsset(`veh_${k.id}`); if (a) { k.near = pool(a.geometry, a.material, Math.min(k.list.length, phone ? 14 : 28)); k.dy = kitDy(`veh_${k.id}`); } }
    for (const n of WK) if (!wpool.has(n)) { const a = getAsset(n); if (a) wpool.set(n, pool(a.geometry, a.material, phone ? 10 : 32)); }
    for (const tt of treeTiles) {
      const tn = tt.model || TREEK[tt.k]; // (divlife: a regional tree of the catalog for this tile, setLifeKinds)
      const a = !tt.near && needLevel(tn, 1) && (getAsset(`${tn}@1`) || getAsset(tn)); // (LOD1: these tiles reach ~240 m, past LOD0's band; fetched for them, kitLife runs again when it lands)
      if (!a) continue;
      const f = tt.far, m = new InstancedMesh(a.geometry, tmat, f.count); dress(m); // (a kit plant: wind, leaf cards and their shadows on tmat)
      m.instanceMatrix.array.set(f.instanceMatrix.array);
      if (f.instanceColor) m.instanceColor = f.instanceColor.clone();
      m.castShadow = true; m.computeBoundingSphere(); m.visible = false; tt.near = m; tt.nearModel = tn; scene.add(m);
    }
    if (!boatKitM && boats.length && BOATK.every((n) => needLevel(n, 0) && getAsset(n))) {
      boatKitM = BOATK.map((n, j) => { const a = getAsset(n), m = instanced(a.geometry, a.material, Math.max(1, boats.filter((_, i) => i % 4 === j).length)); m.frustumCulled = false; scene.add(m); return m; });
      boats.forEach((_, i) => paint(boatKitM[i % 4], i >> 2, boatC(i), boatC(i)));
      boatM.count = 0;
    }
    for (const kind of Object.keys(ANIM)) if (!apool.has(kind)) { const a = getAsset(kind); if (a) apool.set(kind, pool(a.geometry, a.material, ANIM[kind])); }
    if (apool.size && !animals.length) animals = planAnimals(pl[0], pl[1], 41);
    for (const o of animals) if (!apool.has(o.kind) && needLevel(o.kind, 0)) { const a = getAsset(o.kind); if (a) apool.set(o.kind, pool(a.geometry, a.material, phone ? 8 : 18)); } // (catalog kinds: their packs load on need)
    if (gpu) scene.traverse((o) => { if (o.material?.userData?.gm?.kit) o.material = gpu.nodeOf(o.material, o); }); // (the kit's paints on the WebGPU path; no textures to wait for)
    tbAt[0] = Infinity;
    if (lastView) view(...lastView, true);
  }
  const water = wmat.uniforms;
  // G5d: the shared traffic sim (drive/traffic.js) owns the streets within `ext.r` of the player: its agents are drawn
  // here (scaled in and out with their alpha), and the planned f(t) vehicles shrink away inside that ring (no pop)
  let ext = null;
  const tpools = new Map(); // VEH index → {far, near}
  const tpool = (k) => {
    let p = tpools.get(k);
    if (!p) { const id = VEH[k].id, a = getAsset(`veh_${id}`); p = { far: pool(vehicleGeo(id), vmat, phone ? 60 : 160), near: a ? pool(a.geometry, a.material, phone ? 16 : 32) : null, dy: kitDy(`veh_${id}`) }; tpools.set(k, p); }
    return p;
  };
  const tpaint = (a) => agentPaint(a.kind, a.id).map(hex3); // (street/mix.js: the 2.5D map layer paints the same agent alike)
  /** setTraffic(agents | null, r): agents [{id, kind, x, y, h, alpha}] each frame; r = the sim's radius (m). */
  function setTraffic(agents, r = 250) { ext = agents ? { agents, r } : null; if (!agents) for (const p of tpools.values()) { p.far.reset(); p.far.done(); p.near?.reset(); p.near?.done(); } }
  let cutR = 0; // G5d: walkers within cutR of the player are the rigged crowd's (chars.js Crowd); these shrink away there
  function tick(t) {
    nowT = t;
    water.t.value = t % 3600;
    rain?.tick(t);
    lightTick(scene, camera.position, !!chain); // landmark accent lights at night (none in the clean look)
    const R = ext ? ext.r : 0;
    for (const k of vmesh) {
      k.far.reset(); k.near?.reset();
      k.list.forEach((v, i) => {
        vehicleAt(v, t, out3);
        let sc = 1;
        if (R) { const d = Math.hypot(out3[0] - pl[0], out3[1] - pl[1]); if (d < R) return; sc = Math.min(1, (d - R) / (R * 0.2)); }
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2); // path heading (x east, y north) → yaw of a +z-facing model
        const use = k.near?.ok() && near(out3[0], out3[1], NEAR_V) ? k.near : k.far;
        tmpM.compose(tmpP.set(out3[0], surface(out3[0], out3[1]) + (use === k.near ? k.dy : 0) * sc, -out3[1]), tmpQ, tmpS.set(sc, sc, sc));
        use.put(tmpM, k.paints[i]);
      });
      k.far.done(); k.near?.done();
    }
    if (ext) {
      for (const p of tpools.values()) { p.far.reset(); p.near?.reset(); }
      for (const a of ext.agents) {
        const p = tpool(a.kind), f = a.alpha < 1 ? a.alpha * a.alpha * (3 - 2 * a.alpha) : 1;
        if (f <= 0.01) continue;
        tmpQ.setFromAxisAngle(UP, a.h + Math.PI / 2);
        const use = p.near?.ok() && near(a.x, a.y, NEAR_V) ? p.near : p.far;
        tmpM.compose(tmpP.set(a.x, surface(a.x, a.y) + (use === p.near ? p.dy : 0) * f - (1 - f) * 0.6, -a.y), tmpQ, tmpS.set(f, f, f));
        if (use.ok()) use.put(tmpM, tpaint(a));
      }
      for (const p of tpools.values()) { p.far.done(); p.near?.done(); }
    }
    boats.forEach((b, i) => {
      const on = b.sched ? !!scheduledAt(b.sched, vnMin(t), 0, out3) : !!vehicleAt(b, t, out3), k = on ? 1 : 0, fk = b.sched ? 1.6 : 1; // (a ferry: a bigger hull)
      tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
      tmpM.compose(tmpP.set(on ? out3[0] : 0, on ? ground0(out3[0], out3[1]) + 0.1 + Math.sin(t * 1.3 + i) * 0.08 : -1e4, on ? -out3[1] : 0), tmpQ, tmpS.set(k * fk, k * fk, k * fk));
      if (boatKitM) boatKitM[i % 4].setMatrixAt(i >> 2, tmpM); else boatM.setMatrixAt(i, tmpM);
    });
    for (const m of boatKitM || [boatM]) m.instanceMatrix.needsUpdate = true;
    const vm = vnMin(t);
    trains.forEach((o, i) => {
      for (let c = 0; c < CARS; c++) {
        const at = c < o.cars && scheduledAt(o, vm, c, out3);
        tmpQ.setFromAxisAngle(UP, (at ? out3[2] : 0) + Math.PI / 2);
        tmpM.compose(tmpP.set(at ? out3[0] : 0, at ? railG(out3[0], out3[1]) + 0.35 : -1e4, at ? -out3[1] : 0), tmpQ, tmpS.set(at ? 1 : 0, at ? 1 : 0, at ? 1 : 0));
        carM.setMatrixAt(i * CARS + c, tmpM);
      }
    });
    carM.instanceMatrix.needsUpdate = true;
    body.reset(); hats.reset(); for (const p of wpool.values()) p.reset();
    walkPos(t);
    crowd.forEach((o, i) => {
      out3[0] = WP[2 * i]; out3[1] = WP[2 * i + 1]; out3[2] = WH[i];
      let sc = 1;
      if (cutR) { const d = Math.hypot(out3[0] - pl[0], out3[1] - pl[1]); if (d < cutR * 0.9) return; sc = Math.min(1, (d - cutR * 0.9) / (cutR * 0.1)); }
      // (a step bob only while walking, two a stride: its cadence follows the walker's own speed, as a clip would)
      const g = surface(out3[0], out3[1]), bob = WV[i] > 0.1 ? Math.abs(Math.sin((t * WV[i] * Math.PI) / WALK_V + o.ph)) * 0.06 : 0;
      tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
      const kp = wpool.get(WK[i % WK.length]), kit = kp?.ok() && near(out3[0], out3[1], NEAR_W);
      tmpM.compose(tmpP.set(out3[0], g + bob - (kit ? 0 : WALKER_FOOT) * sc, -out3[1]), tmpQ, tmpS.set(sc, sc, sc)); // (the kit's soles are at 0, the procedural legs end WALKER_FOOT up)
      if (kit) { kp.put(tmpM, wpaint[i]); return; }
      body.put(tmpM, wpaint[i]);
      if (i % 4 === 1) { tmpM.compose(tmpP.set(out3[0], g + bob + (1.42 - WALKER_FOOT) * sc, -out3[1]), tmpQ, tmpS); hats.put(tmpM); }
    });
    body.done(); hats.done(); for (const p of wpool.values()) p.done();
    if (animals.length) {
      for (const p of apool.values()) p.reset();
      const dtA = Math.min(0.5, Math.max(0, t - (lastAT ?? t))); lastAT = t;
      for (const o of animals) {
        const ap = apool.get(o.kind);
        if (!ap?.ok()) continue;
        if (o.cross) { stepCrosser(o, dtA, carNear); out3[0] = o.x; out3[1] = o.y; out3[2] = o.h; out3[3] = o.v; }
        else if (o.p) { vehicleAt(o, t, out3); out3[3] = Math.abs(o.v); } else { const S = STROLL[o.slot] || STROLL.dog; animalAt(o, t, S[0], S[1], S[2], out3); }
        // turns are smooth (a buffalo turning round at the end of its walk turns standing); standing: a chicken pecks,
        // a buffalo grazes head down; o.pose = what was drawn (tools/regress.py motion3d)
        o.hs = o.hs === undefined ? out3[2] : turnTo(o.hs, out3[2], 2.5 * dtA);
        const still = out3[3] < 0.05;
        const peck = !still ? 0 : o.slot === "chicken" ? Math.max(0, Math.sin(t * 3 + o.ph)) * 0.35 : o.slot === "buffalo" ? 0.12 + 0.05 * Math.sin(t * 0.5 + o.ph) : 0;
        const ps = (o.pose ||= [0, 0, 0, 0]); ps[0] = out3[0]; ps[1] = out3[1]; ps[2] = o.hs; ps[3] = out3[3];
        tmpQ.setFromEuler(aE.set(peck, o.hs + Math.PI / 2, 0));
        tmpM.compose(tmpP.set(out3[0], o.slot === "duck" ? ground0(out3[0], out3[1]) + 0.08 : surface(out3[0], out3[1]) + kitDy(o.kind), -out3[1]), tmpQ, tmpS.set(1, 1, 1)); // (a duck floats on the water)
        ap.put(tmpM);
      }
      for (const p of apool.values()) p.done();
    }
    for (const mk of markers) mk.rotation.y = t * 0.8;
  }
  /** Follow the player: the shadow box (snapped to its texels, so edges do not shimmer), the sky, the see-through hole. */
  const sunDir = new Vector3(0.4, 0.8, 0.3);
  function view(x, y, z, force = false) {
    lastView = [x, y, z];
    if (force) kitAt = null;
    const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(x / tex) * tex, sz = Math.round(-y / tex) * tex;
    sun.target.position.set(sx, z, sz);
    sun.position.set(sx + sunDir.x * 600, z + sunDir.y * 600, sz + sunDir.z * 600);
    dome.position.copy(camera.position);
    HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
    relife(x, y);
    relay(x, y);
    pl[0] = x; pl[1] = y;
    for (const tt of treeTiles) {
      const n = !!tt.near && Math.hypot(tt.x - x, tt.y - y) < tile * 0.95;
      if (tt.near) tt.near.visible = n;
      if (n !== tt.nearOn) { tt.nearOn = n; tbAt[0] = Infinity; }
    }
  }
  /** Where walker i is now (for "talk to a local"). */
  const walkers = (t) => { walkPos(t); return crowd.map((o, i) => ({ kind: "local", i, x: WP[2 * i], y: WP[2 * i + 1], h: WH[i], v: WV[i] })); };
  /** G5d: follow a point without re-planning the local life (a ride or a cruise far from the player's spot). */
  function follow(x, y, z) {
    const tex = (2 * SH) / sun.shadow.mapSize.x, sx = Math.round(x / tex) * tex, sz = Math.round(-y / tex) * tex;
    sun.target.position.set(sx, z, sz);
    sun.position.set(sx + sunDir.x * 600, z + sunDir.y * 600, sz + sunDir.z * 600);
    dome.position.copy(camera.position);
    HOLE.uEye.value.copy(camera.position); HOLE.uFocus.value.set(x, z + 0.9, -y);
  }

  // light by the hour in Vietnam (UTC+7): the sun's arc, a warm dusk, a blue night; windows, lamps and stars at night
  const C3 = (h) => new Color(h);
  const SKY = { night: [C3("#0e1830"), C3("#26324c")], dusk: [C3("#5a78a8"), C3("#f0b48a")], noon: [C3("#86aed4"), C3("#e2e4df")] };
  const lerp2 = (a, b, f) => a.clone().lerp(b, f);
  // the live weather (core/clock.js weatherAt → mode.js): rain streaks and an overcast sky
  let rain = null, wx = { rain: 0, cloud: 0 }, lastHour = 12;
  function setWeather({ rain: rl = 0, cloud = 0 } = {}) {
    wx = { rain: rl, cloud: Math.max(0, Math.min(1, cloud / 100)) };
    if (rl > 0 && !rain) rain = createRain(scene, camera, { phone });
    rain?.set(rl);
    return setDay(lastHour);
  }
  function setDay(hour) {
    lastHour = hour;
    const a = ((hour - 6) / 12) * Math.PI, el = Math.sin(a);
    const day = Math.max(0, Math.min(1, el * 2.2 + 0.25)), night = 1 - Math.min(1, day * 2.5);
    sunDir.set(Math.cos(a) * 0.75, Math.max(0.18, el), -0.45).normalize();
    if (el < 0) sunDir.set(-0.35, 0.8, 0.45).normalize(); // the moon
    const lo = Math.max(0, 1 - Math.abs(el) * 2.2); // a low sun: warm light
    sun.color.set(el < 0 ? "#9fb4e8" : "#fff1d6").lerp(new Color("#ffb070"), el < 0 ? 0 : lo * 0.7);
    sun.intensity = el < 0 ? 0.3 : 0.45 + 1.55 * day;
    hemi.intensity = 0.75 + 0.25 * day;
    hemi.color.set(el < 0 ? "#7d90c0" : "#dfeaff"); hemi.groundColor.set(el < 0 ? "#3a3440" : "#b49a78");
    const [top, hor] = day < 0.5 ? [lerp2(SKY.night[0], SKY.dusk[0], day * 2), lerp2(SKY.night[1], SKY.dusk[1], day * 2)] : [lerp2(SKY.dusk[0], SKY.noon[0], (day - 0.5) * 2), lerp2(SKY.dusk[1], SKY.noon[1], (day - 0.5) * 2)];
    const du = domeU;
    du.top.value.copy(top); du.hor.value.copy(hor); du.sun.value.copy(sunDir); du.sunC.value.copy(sun.color); du.night.value = night;
    const grey = Math.max(wx.rain, wx.cloud * 0.6); // overcast: a greyer sky, a weaker sun
    if (grey > 0) { const G = new Color(el < 0 ? "#1c2230" : "#8e98a3"); top.lerp(G, grey * 0.7); hor.lerp(G, grey * 0.6); sun.intensity *= 1 - 0.55 * grey; du.top.value.copy(top); du.hor.value.copy(hor); }
    sky.copy(hor); scene.fog.color.copy(hor);
    for (const m of facadeMats) if (m.emissiveMap) m.emissiveIntensity = night * 1.15;
    clutter?.night(night);
    if (lampHeadM) lampHeadM.material.color.set(night > 0.3 ? "#ffe2a8" : "#d8d4c8");
    if (glow) glow.material.opacity = night * (chain ? 0.4 : 1); // (the bloom adds its own halo)
    if (pools) { pools.visible = night > 0.05; pools.material.opacity = night * 0.85; }
    NIGHT.uLamps.value = night; LM_NIGHT.value = night;
    water.sky.value.copy(hor); water.skyTop.value.copy(top); water.refl.value.set(el < 0 ? "#141a20" : "#3d5a3c"); water.sun.value.copy(sunDir); water.sunC.value.copy(sun.color).multiplyScalar(el < 0 ? 0.3 : 1); water.glow.value = night;
    groundSky(top, hor, sunDir, water.sunC.value, night); // (real3: the country's paddies and ponds mirror this sky)
    water.deep.value.set(el < 0 ? "#0c2433" : "#2a6f8f"); water.shallow.value.set(el < 0 ? "#173f48" : "#5fae9f");
    renderer.toneMappingExposure = 1.0 + night * 0.45;
    chain?.setNight(night);
    sky3 = night;
    if (pmrem) { // the glass towers reflect this hour's sky
      envRT?.dispose(); envRT = pmrem.fromScene(envScene, 0, 1, 1200);
      facadeMats[MAT.GLASS].envMap = envRT.texture; facadeMats[MAT.GLASS].envMapIntensity = 0.9 - night * 0.6;
    }
    return day;
  }
  // the KTX2 detail textures arrive after the first frame (no wait for them): then set on their materials
  const inited = gpu ? renderer.init() : Promise.resolve();
  let openGate = null; // late(): after the first frame (the WebGPU path waits for the textures before it, so no gate)
  const gate = new Promise((r) => { openGate = r; });
  if (gpu) openGate();
  // after the first frame: the coarser kit levels on demand (kbucket) and the tier-A models' levels (lmLod)
  const offLevels = onLevels(() => { if (disposed) return; kbAt[0] = Infinity; for (const s of lms) s.key = ""; if (treeTiles.some((t) => !t.near) || (lifeKinds && ((!boatKitM && boats.length) || animals.some((o) => !apool.has(o.kind))))) kitLife(); });
  /** divlife (ext/game/life3d.js): the entity catalog's picks for this scene — {animal(slot, r) → model, vessels() →
   *  [4 models], tree(k, x, y) → model | null}. Re-plans the animals, swaps the near trees and the river boats. */
  function setLifeKinds(k) {
    if (disposed) return;
    lifeKinds = k;
    if (!boatKitM && k.vessels) BOATK = k.vessels() || BOATK;
    for (const tt of treeTiles) {
      tt.model = k.tree?.(tt.k, tt.x, tt.y) || null;
      if (tt.near && tt.nearModel !== (tt.model || TREEK[tt.k])) { tt.near.removeFromParent(); tt.near.dispose(); tt.near = null; tt.nearOn = false; }
    }
    animals = [];
    kitLife();
    if (!animals.length && apool.size) animals = planAnimals(pl[0], pl[1], 41);
  }
  disposables.push({ dispose: offLevels });
  gate.then(() => { levelsOn = true; kbAt[0] = Infinity; });
  // tier-A models with their LOD levels (lod.json, the look/lod.js bands and dithered crossfade, as the kit): a level is
  // fetched when the place falls in its band, or while the camera closes in, within LM_PREFETCH of it (nearest place
  // first, two files at a time; the scene's first frame has only those the build read, assets.js scenePlan); until it
  // lands the nearest loaded level draws that band (finer first); a place's first level fades in over LM_FADE s,
  // compiled off the frame
  const lmV = new Vector3();
  function lmLod(cfg) {
    const cp = camera.position;
    const now = performance.now();
    for (const s of lms) {
      s.d = s.grp.getWorldPosition(lmV).distanceTo(cp);
      if (!(now - s.tRef < 500)) { s.near = s.d < s.dRef - 0.3; s.dRef = s.d; s.tRef = now; } // (closing in: prefetch the finer level)
    }
    if (levelsOn) for (const s of [...lms].sort((a, b) => a.d - b.d)) {
      if (lmBusy >= 2) break;
      const F = lodFull(s.name) || { radius: 1, lods: [{ level: 0 }] }, lv = (d) => lodLevel(F, { ...cfg, dist: d }).level;
      for (const l of new Set([lv(s.d), lv(s.near ? s.d / LM_PREFETCH : s.d)])) {
        if (s.parts.has(l) || s.want.has(l) || lmBusy >= 2) continue;
        s.want.add(l);
        if (needLevel(s.name, l)) { lmPart(s, l); continue; }
        lmBusy++;
        const done = () => {
          lmBusy--;
          if (disposed) return;
          lmPart(s, l);
          if (!l && !getAsset(s.name) && !s.parts.size && s.r && !s.shape) { s.shape = shapeMesh([s.r], ground); if (s.shape) scene.add(s.shape); } // (no model after all: its parametric form)
        };
        (l ? levelDone(s.name, l) : loadPack(packOf(s.name))).then(done, done);
      }
    }
    for (const s of lms) {
      if (!s.parts.size) continue;
      const key = `${cfg.key}|${[...s.parts.keys()]}`;
      if (s.key !== key) { // which loaded level draws each band, and its crossfade
        s.key = key;
        const F = lodFull(s.name), have = [...s.parts.keys()].sort((a, b) => a - b), bands = F ? lodBands(F, cfg) : [{ level: 0, from: 0, to: Infinity }], use = new Map();
        for (const b of bands) {
          const l = s.parts.has(b.level) ? b.level : have.filter((x) => x < b.level).pop() ?? have[0], u = use.get(l);
          if (u) u.to = b.to; else use.set(l, { level: l, from: b.from, to: b.to });
        }
        for (const [l, m] of s.parts) {
          const b = (m.userData.band = use.get(l) || null);
          if (!b) continue;
          const f = lodFade(b), n = m.geometry.attributes.position.count, arr = new Float32Array(n * 4);
          for (let i = 0; i < n; i++) arr.set(f, i * 4);
          m.geometry.setAttribute("lodF", new BufferAttribute(arr, 4));
        }
      }
      for (const m of s.parts.values()) { const b = m.userData.band; m.visible = !!b && s.d >= b.from * 0.9 - 1 && s.d < b.to * 1.1 + 1; }
    }
    for (let i = lmFades.length - 1; i >= 0; i--) {
      const { mat, t0 } = lmFades[i], f = Math.min(1, (performance.now() / 1000 - t0) / LM_FADE);
      mat.opacity = f; // (the original: look/shade.js sync copies it to the twin; it stays "transparent" at opacity 1, as a
      // switch to opaque would compile another program, on the frame)
      if (f >= 1) lmFades.splice(i, 1);
    }
  }
  /** A loaded level of a tier-A place joins its group (the first one fades in). */
  async function lmPart(s, l) {
    if (s.parts.has(l) || !getAsset(l ? `${s.name}@${l}` : s.name)) return;
    const first = !s.seen;
    const m = modelMesh(l ? `${s.name}@${l}` : s.name, { lod: true, bare: true, ...(first ? { transparent: true, opacity: 0 } : {}) }), mat = m.material;
    m.userData.level = l; m.visible = false; s.parts.set(l, m); s.seen = true; s.key = "";
    if (levelsOn) { // (after the first frame: in the look's material (look/shade.js wear: the clean tier's Lambert twin), compiled off the frame)
      m.material = wear(mat, lodTier !== "clean");
      try { s.grp.add(m); if (renderer.extensions?.has("KHR_parallel_shader_compile")) await renderer.compileAsync(m, camera, scene); } catch { /* compiled on first draw instead */ }
    }
    if (disposed) return;
    s.grp.add(m);
    if (first) { if (levelsOn) lmFades.push({ mat, t0: performance.now() / 1000 }); else { mat.opacity = 1; mat.transparent = false; } }
  }
  const ready = inited.then(() => gate).then(() => loadTextures(renderer, phone)).then((T) => {
    if (disposed) return;
    for (const [m, name, mode] of texUse) {
      const t = T[name];
      if (!t?.albedo) continue;
      const own = (x, rep2) => { const c = keep(x.clone()); if (rep2) c.repeat.set(rep2, rep2); return c; };
      if (mode === 1) { m.map = own(t.albedo); if (t.normal) { m.normalMap = own(t.normal); m.normalScale.set(0.8, 0.8); } }
      else if (mode === 2 && t.normal) { m.normalMap = own(t.normal, 13); m.normalScale.set(0.6, 0.6); } // facade uv: one unit ≈ 26 m
      else if (mode === 3) m.roughnessMap = own(t.albedo, 4.4);
      m.needsUpdate = true;
    }
    for (const t of Object.values(T)) for (const x of Object.values(t)) x.dispose();
  }).catch((e) => console.warn("game: textures", e)).then(() => { if (gpu && !disposed) gpu.nodeify(scene); });
  // G4 surroundings (desktop): the country layer's tiles around the scene (country.js), outside the scene's own ground;
  // trees and houses on the nearest tiles. Loaded after the first frame; a failure leaves the plain haze.
  // (G5d: opts.stream = the session streams the country layer itself, stream.js, on every device)
  const countryReady = opts.stream || phone || !C.map ? Promise.resolve(null) : gate.then(() => import("./country.js")).then(async (K) => {
    const man = await K.loadManifest(), { tiles } = await K.around(C.map.x, C.map.y, C.map, { far: 40, split5: 25, split7: 9, treeRange: 10, houseRange: 10 });
    if (disposed) return null;
    const edge = half + 580, mat = new MeshLambertMaterial({ vertexColors: true }), tr = [], hs = [];
    for (const t of tiles) {
      const m = new Mesh(terrainGeo(t, base, edge), mat); m.receiveShadow = false; scene.add(m);
      const out = (X, Y) => Math.abs(X) > edge || Math.abs(Y) > edge;
      for (let i = 0; i + 4 < t.trees.length; i += 5) if (out(t.trees[i], t.trees[i + 1])) tr.push(t.trees[i], t.trees[i + 1], t.trees[i + 2] - base, t.trees[i + 3]);
      for (let i = 0; i + 4 < t.houses.length; i += 5) if (out(t.houses[i], t.houses[i + 1])) hs.push(t.houses[i], t.houses[i + 1], t.houses[i + 2] - base, t.houses[i + 3], t.houses[i + 4]);
    }
    const put = (geo, m0, list, k, f) => { const n = list.length / k; if (!n) return; const im = new InstancedMesh(geo, m0, n); for (let i = 0; i < n; i++) { f(list, i * k); im.setMatrixAt(i, tmpM); } im.computeBoundingSphere(); scene.add(im); };
    const far = merge([[new CylinderGeometry(0.2, 0.3, 2.4, 4, 1, true), "#6b4f35", M(0, 1.2, 0)], [new ConeGeometry(2.6, 5.5, 6), "#5a9442", M(0, 4.6, 0)]]); // (8 m, 16 triangles: far off, in the haze)
    put(far, new MeshLambertMaterial({ vertexColors: true }), tr.slice(0, 4 * 15000), 4, (a, o) => tmpM.compose(tmpP.set(a[o], a[o + 2], -a[o + 1]), tmpQ.setFromAxisAngle(UP, o), tmpS.set(a[o + 3], a[o + 3], a[o + 3])));
    put(merge([[box(1, 1, 1), "#efe3cc", M(0, 0.5, 0)], [new ConeGeometry(0.78, 0.45, 4), "#b4502e", M(0, 1.2, 0, 0, Math.PI / 4)]]), new MeshLambertMaterial({ vertexColors: true }), hs.slice(0, 5 * 30000), 5,
      (a, o) => tmpM.compose(tmpP.set(a[o], a[o + 2], -a[o + 1]), tmpQ.setFromAxisAngle(UP, -a[o + 4]), tmpS.set(Math.min(a[o + 3], 14), 4 + (o % 3) * 2, Math.min(a[o + 3], 14) * 0.8)));
    stats.country = { tiles: tiles.length, trees: Math.min(tr.length / 4, 15000), houses: Math.min(hs.length / 5, 30000) };
    return man.attribution;
  }).catch((e) => { console.warn("game: country layer", e); return null; });

  // the post chain (G1.5): on unless the player turned it off; the light variant on phones
  let chain = null, sky3 = 0;
  const pmrem = phone || gpu ? null : new PMREMGenerator(renderer), envScene = new Scene();
  let envRT = null;
  if (pmrem) envScene.add(new Mesh(dome.geometry, dome.material));
  function setPost(on) {
    if (!on && chain) { chain.dispose(); chain = null; }
    if (on && !chain && !gpu) { chain = postChain(renderer, { phone }); const v = renderer.getSize(new Vector2()); chain.setSize(v.x, v.y); chain.setNight(sky3); }
  }
  setPost(opts.post !== false);
  const lodCfg = { fovY: 0, viewH: 0, tier: "", key: "" };
  /** The look's tier for the LOD levels and the kit's ranges (look/shade.js): "real" | "clean". */
  function setLodTier(t) {
    if (t === lodTier) return;
    lodTier = t; ranges(); kitAt = null;
    // clean: only the buildings and landmarks cast shadows (the small instanced things do not)
    scene.traverse((o) => { if (!o.isInstancedMesh) return; o.userData.cast0 ??= o.castShadow; o.castShadow = o.userData.cast0 && t !== "clean"; });
    if (lastView) view(...lastView, true);
  }
  /** Draw a frame; focus = the camera's distance to the player (the tilt-shift's sharp zone). */
  function draw(focus = 16) {
    WIND.uWindTime.value = performance.now() / 1000; // (the plants' sway: assets.js WIND)
    lodRest(camera); // (the LOD dither settles while the camera rests)
    kbucket(); tbucket(); tilesLod();
    if (lodObjs.length || lms.length) {
      const fovY = (camera.fov * Math.PI) / 180, viewH = renderer.domElement.clientHeight || 900;
      if (lodCfg.fovY !== fovY || lodCfg.viewH !== viewH || lodCfg.tier !== lodTier) Object.assign(lodCfg, { fovY, viewH, tier: lodTier, minD: 30, key: `${fovY}|${viewH}|${lodTier}` });
      for (const o of lodObjs) lodUpdate(o, camera, lodCfg);
      if (lms.length) lmLod(lodCfg);
    }
    // the shadow map every second frame (15 Hz at the loop's 30): the sun does not move and the map keeps its own
    // matrices, so a stale one only lags a moving car's shadow by a frame; the shadow pass is about a third of the frame
    if (!gpu) { renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = (shN++ & 1) === 0; }
    if (chain) chain.render(scene, camera, focus); else renderer.render(scene, camera); }
  let shN = 0;
  /** Every geometry of the scene's own (geo(): building tiles, streets, water…) to the GPU now, in a one-pixel draw
   *  with a camera over the whole square: their CPU arrays go as they upload (world/materials.js geo), tens of MB on a
   *  big scene that the phone's heap otherwise holds until the camera has seen every tile. */
  function uploadAll() {
    if (disposed || gpu) return;
    const R = half + 3000, cam = new OrthographicCamera(-R, R, R, -R, 1, 2e4), off = [];
    cam.position.set(0, 1e4, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
    for (const t of tileLod) for (const m of [t.near, t.detail, t.far]) if (m && !m.visible) { m.visible = true; off.push(m); }
    const sm = renderer.shadowMap.autoUpdate, st = renderer.getScissorTest(), sc = renderer.getScissor(new Vector4()), rt = renderer.getRenderTarget();
    renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(null); renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1);
    try { renderer.render(scene, cam); } finally {
      renderer.setScissor(sc); renderer.setScissorTest(st); renderer.setRenderTarget(rt); renderer.shadowMap.autoUpdate = sm;
      for (const m of off) m.visible = false;
    }
  }
  function resize(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); chain?.setSize(w, h); }
  const stats = { msKept: C.buildings_ms.length, bakeMs: Math.round(bakeMs), aoMs: Math.round(aoMs), buildings: bgeo.n, styles: bgeo.styles, vehicles: vehicles.length, boats: boats.length, trains: trains.length, walkers: crowd.length, trees: treeAt.reduce((s, a) => s + a.length, 0), poles: poles.length, lamps: lamps.length, kitHouses: kitHouses.length, kit: kitStats, get signs() { return signs?.stats || null; }, buildMs: Math.round(performance.now() - t0) };
  function dispose(keepRenderer = false) { // (G5d: keepRenderer = the session moves the renderer to the next scene)
    disposed = true;
    signs?.dispose();
    rain?.dispose(); rain = null;
    chain?.dispose(); envRT?.dispose(); pmrem?.dispose();
    // (shadow: the sun's shadow map, a render target per scene; skeleton: a bone texture per rigged figure)
    // (the scene's own arrays, geo(), and every instance buffer go at once: a phone builds the next scene before a major
    // GC would collect this one; shared kit geometry is only taken off the GPU)
    const own = (g) => { if (g?.userData.own) { free(g.index?.array); for (const k in g.attributes) free(g.attributes[k].array); } };
    const inst = (o) => { if (o.isInstancedMesh) free(o.instanceMatrix.array, o.instanceColor?.array); };
    for (const d of disposables) inst(d);
    scene.traverse((o) => { own(o.geometry); inst(o); o.geometry?.dispose?.(); o.shadow?.dispose?.(); o.skeleton?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { x.map?.dispose?.(); x.emissiveMap?.dispose?.(); x.dispose?.(); }); });
    for (const d of disposables) d.dispose?.();
    if (!shared && !keepRenderer) renderer.dispose();
    scene.clear(); // (nothing kept alive through a stale reference to the scene)
  }
  // the player's collision: buildings, and water away from a street (a bridge's deck stays walkable)
  const walk = { ...block, hit: (x, y, r) => block.hit(x, y, r) || (wet(x, y) && roadD(x, y) > 9) || (!!far?.hit && (Math.abs(x) > half || Math.abs(y) > half) && far.hit(x, y, r)),
    ray: (ax, ay, az, bx, by, bz) => Math.min(block.ray(ax, ay, az, bx, by, bz), far?.ray && (Math.max(Math.abs(ax), Math.abs(ay), Math.abs(bx), Math.abs(by)) > half) ? far.ray(ax, ay, az, bx, by, bz) : 1) }; // (the camera arm: the street tiles' buildings too)
  // the look (look/shade.js) reads these: the two lights, this hour's sky environment, the post chain
  const look = { sun, hemi, env: () => envRT?.texture || null, chain: () => chain, facadeMats };
  return { space: sp, setLifeKinds, setObstacles: (list) => { obstacles = list || []; }, look, setLodTier, base, follow, setTraffic, setSignals: (f) => { pedSig = f; }, crossers, cutCrowd: (r) => { cutR = r; }, setFar: (f) => { far = f; }, scene, camera, renderer, tick, view, ground: groundAll, surface, items, walkers, setDay, setWeather, dispose, stats, along, block: walk, start, draw, resize, setPost, post: () => !!chain, ready, inited, gpu: !!gpu, countryReady, kitLife, late: () => openGate(), uploadAll, kitHouses, kitBlocks, life: () => ({ vehicles, crowd, animals }) };
}



/** A country.js tile's mesh in three space (x east, y up, z south), heights less `base`; inside ±edge (the scene's own
 * ground) pushed under it. */
export function terrainGeo(t, base = 0, edge = 0) {
  const P = t.mesh.positions, n = P.length / 3, pos = new Float32Array(P.length), nor = new Float32Array(P.length), N = t.mesh.normals;
  for (let i = 0; i < n; i++) {
    const X = P[3 * i], Y = P[3 * i + 1], inSq = Math.abs(X) < edge && Math.abs(Y) < edge;
    pos[3 * i] = X; pos[3 * i + 1] = inSq ? Math.min(P[3 * i + 2] - base, -4) : P[3 * i + 2] - base; pos[3 * i + 2] = -Y;
    nor[3 * i] = N[3 * i]; nor[3 * i + 1] = N[3 * i + 2]; nor[3 * i + 2] = -N[3 * i + 1];
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3)); g.setAttribute("normal", new BufferAttribute(nor, 3)); g.setAttribute("color", new BufferAttribute(t.mesh.colors, 3));
  g.setIndex(new BufferAttribute(t.mesh.indices, 1));
  return g;
}
export { vehicleGeo, skyDome };
