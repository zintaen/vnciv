// Role-play mode: the three.js diorama of one city (web/data/game/<id>.json, built from OpenStreetMap by
// pipeline/build/game_city.py) and everything that moves in it. Loaded only when the mode opens (with three.js).
// Draw calls stay few: one merged mesh each for buildings, roads, rail, water and parks; instanced meshes for trees,
// vehicles, boats, trains and walkers; small groups for markers and the avatars.
import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, ConeGeometry, CylinderGeometry, DirectionalLight, DoubleSide, DynamicDrawUsage, Fog, Group, HemisphereLight, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, OctahedronGeometry, PerspectiveCamera, PlaneGeometry, Quaternion, SRGBColorSpace, Scene, SphereGeometry, Sprite, SpriteMaterial, Vector3, WebGLRenderer,
} from "../../vendor/three/three.module.js"; // named imports: the build keeps only what is used
import { buildings, polygons, ribbons, scatter } from "./geom.js";
import { rng, pathOf, planVehicles, vehicleAt, planCrowd, walkerAt, heightAt, decodeLook, LOOK, along } from "./logic.js";

const ROAD = [{ w: 16, c: "#55585e" }, { w: 12, c: "#5d6066" }, { w: 10, c: "#64676c" }, { w: 8, c: "#6b6e72" }, { w: 5.5, c: "#77797c" }, { w: 3.5, c: "#a59c8c" }];
const GROUND = "#c9c2b2", WATER = "#3f8ea6", PARK = "#7fae5e";
const tmpM = new Matrix4(), tmpQ = new Quaternion(), tmpS = new Vector3(1, 1, 1), tmpP = new Vector3(), UP = new Vector3(0, 1, 0);
const out3 = [0, 0, 0];

function geo({ position, color, index }) {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(position, 3));
  g.setAttribute("color", new BufferAttribute(color, 3));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}
/** A text label drawn once into a canvas (constant size on screen). */
export function label(text, sub, { color = "#fff8e6", bg = "rgba(20,24,30,0.72)", scale = 1 } = {}) {
  const c = document.createElement("canvas"), x = c.getContext("2d"), dpr = 2;
  const f1 = `600 ${15 * dpr}px "Be Vietnam Pro", system-ui, sans-serif`, f2 = `${11 * dpr}px "Be Vietnam Pro", system-ui, sans-serif`;
  x.font = f1;
  let w = x.measureText(text).width;
  if (sub) { x.font = f2; w = Math.max(w, x.measureText(sub).width); }
  const H = (sub ? 40 : 24) * dpr;
  c.width = Math.ceil(w + 16 * dpr); c.height = H;
  x.fillStyle = bg;
  x.beginPath(); x.roundRect(0, 0, c.width, H, 7 * dpr); x.fill();
  x.fillStyle = color; x.font = f1; x.textBaseline = "top"; x.fillText(text, 8 * dpr, 4 * dpr);
  if (sub) { x.font = f2; x.fillStyle = "#d8cfb8"; x.fillText(sub, 8 * dpr, 23 * dpr); }
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  const s = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  const k = 0.0016 * scale; // sizeAttenuation off: scale is a share of the view's height, so labels read the same at any distance
  s.scale.set((c.width / dpr) * k, (H / dpr) * k, 1);
  s.renderOrder = 10;
  return s;
}

// --- avatars (original low-poly figures drawn in code) ----------------------------------------------------------------
const mat = (c, o) => new MeshLambertMaterial({ color: c, flatShading: true, ...(o || {}) });
/** A person from a look code; ghost = translucent (another player). Height about 1.7 m; faces +z of its group. */
export function avatar(look, ghost = false) {
  const L = decodeLook(look), g = new Group();
  const o = ghost ? { transparent: true, opacity: 0.55, depthWrite: false } : null;
  const col = LOOK.colour[L.colour], skin = LOOK.skin[L.skin], w = [0.85, 1, 1.18][L.build];
  const add = (geom, c, x, y, z) => { const m = new Mesh(geom, mat(c, o)); m.position.set(x, y, z); g.add(m); return m; };
  const outfit = L.outfit;
  // legs / lower garment
  if (outfit === 0) add(new CylinderGeometry(0.2 * w, 0.26 * w, 0.85, 7), "#f5f0e6", 0, 0.43, 0); // áo dài trousers
  else if (outfit === 1) add(new CylinderGeometry(0.19 * w, 0.24 * w, 0.85, 7), "#24242a", 0, 0.43, 0); // loose dark trousers
  else { add(new BoxGeometry(0.13 * w, 0.85, 0.16), "#2f3a4f", -0.1 * w, 0.43, 0); add(new BoxGeometry(0.13 * w, 0.85, 0.16), "#2f3a4f", 0.1 * w, 0.43, 0); }
  // body
  if (outfit === 0) { add(new CylinderGeometry(0.17 * w, 0.27 * w, 1.0, 8), col, 0, 0.98, 0); } // long tunic with flaps
  else if (outfit === 1) add(new CylinderGeometry(0.2 * w, 0.24 * w, 0.62, 7), col, 0, 1.15, 0);
  else if (outfit === 4) add(new BoxGeometry(0.46 * w, 0.64, 0.3), col, 0, 1.16, 0);
  else add(new BoxGeometry(0.42 * w, 0.6, 0.26), col, 0, 1.15, 0);
  if (outfit === 3) add(new BoxGeometry(0.12, 0.08, 0.27), "#f5f0e6", 0, 1.43, 0.01); // collar
  // arms
  add(new BoxGeometry(0.1, 0.55, 0.12), outfit === 2 ? skin : col, -0.27 * w, 1.13, 0);
  add(new BoxGeometry(0.1, 0.55, 0.12), outfit === 2 ? skin : col, 0.27 * w, 1.13, 0);
  // head
  add(new IcosahedronGeometry(0.17, 1), skin, 0, 1.62, 0);
  const hairC = "#1d1a18";
  if (L.hair === 0) add(new SphereGeometry(0.18, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), hairC, 0, 1.64, -0.01);
  else if (L.hair === 1) { add(new SphereGeometry(0.185, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), hairC, 0, 1.64, -0.01); add(new BoxGeometry(0.3, 0.45, 0.08), hairC, 0, 1.42, -0.13); }
  else if (L.hair === 2) { add(new SphereGeometry(0.18, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), hairC, 0, 1.64, -0.01); add(new SphereGeometry(0.09, 6, 4), hairC, 0, 1.72, -0.16); }
  else if (L.hair === 3) add(new IcosahedronGeometry(0.2, 0), hairC, 0, 1.69, -0.02);
  // hat
  if (L.hat === 1) add(new ConeGeometry(0.42, 0.26, 14), "#e8d9a8", 0, 1.86, 0); // nón lá
  else if (L.hat === 2) add(new SphereGeometry(0.21, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2), "#c0392b", 0, 1.66, 0); // helmet
  else if (L.hat === 3) { add(new SphereGeometry(0.19, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), col, 0, 1.68, 0); add(new BoxGeometry(0.2, 0.03, 0.18), col, 0, 1.69, 0.16); }
  // a nose so the facing reads
  add(new BoxGeometry(0.04, 0.05, 0.06), skin, 0, 1.6, 0.17);
  return g;
}

/**
 * Build the scene for city data C. opts: {phone (fewer things), canvas}. Returns {scene, camera, renderer, tick(t),
 * ground(x, y), items (interactables), setDay(hour), dispose(), stats}.
 */
export function buildWorld(C, opts) {
  const t0 = performance.now();
  const half = C.half_m, phone = !!opts.phone;
  const ter = C.terrain, relief = ter?.z?.length ? Math.max(...ter.z) - Math.min(...ter.z) : 0;
  const base = ter?.z?.length ? Math.min(...ter.z) : 0;
  // coarse elevation (ETOPO) only where the city has real relief; flat otherwise (a 1.8 km grid would only tilt streets)
  const ground = relief > 15 ? (x, y) => heightAt(ter, half, x, y) - base : () => 0;
  const renderer = new WebGLRenderer({ canvas: opts.canvas, antialias: !phone, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, phone ? 1.25 : 1.75));
  renderer.outputColorSpace = SRGBColorSpace;
  const scene = new Scene();
  const sky = new Color("#bcd6e6");
  scene.background = sky;
  scene.fog = new Fog(sky, 250, phone ? 1100 : 1700);
  const camera = new PerspectiveCamera(55, 1, 0.5, 4000);
  const hemi = new HemisphereLight("#f4f1e6", "#7b6f5a", 1.6);
  const sun = new DirectionalLight("#fff4dc", 2.2);
  scene.add(hemi, sun, sun.target);

  // ground
  const size = half * 2 + 600, gseg = relief > 15 ? 48 : 1;
  const gg = new PlaneGeometry(size, size, gseg, gseg);
  gg.rotateX(-Math.PI / 2);
  if (gseg > 1) { const p = gg.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), -p.getZ(i)) - 0.3); gg.computeVertexNormals(); }
  else gg.translate(0, -0.3, 0);
  scene.add(new Mesh(gg, mat(GROUND)));

  const flat = (c) => new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: c });
  if (C.parks?.length) scene.add(new Mesh(geo(polygons(C.parks, PARK, 0.05, ground)), flat(-1)));
  if (C.water?.length) scene.add(new Mesh(geo(polygons(C.water, WATER, 0.12, ground)), flat(-2)));
  const riverRows = (C.rivers || []).filter((r) => r[0] > 0);
  if (riverRows.length) scene.add(new Mesh(geo(ribbons(riverRows.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.11 }), ground)), flat(-2)));
  if (C.roads?.length) scene.add(new Mesh(geo(ribbons(C.roads, (c) => (ROAD[c] ? { ...ROAD[c], lift: 0.2 + (5 - c) * 0.01 } : null), ground)), flat(-3)));
  if (C.rail?.length) scene.add(new Mesh(geo(ribbons(C.rail, (k) => ({ w: k ? 6 : 4, c: k ? "#8e4b3a" : "#4a3f39", lift: 0.32 }), ground)), flat(-4)));
  const bgeo = buildings(C.buildings || [], ground);
  const bmat = new MeshLambertMaterial({ vertexColors: true, flatShading: true });
  scene.add(new Mesh(geo(bgeo), bmat));

  // trees in parks (illustrative placement inside the mapped parks)
  const r = rng(7);
  const trees = scatter(C.parks || [], phone ? 260 : 160, phone ? 900 : 2200, r);
  if (trees.length) {
    const crown = new InstancedMesh(new IcosahedronGeometry(2.6, 0), mat("#4f8a3c"), trees.length);
    const trunk = new InstancedMesh(new CylinderGeometry(0.25, 0.35, 3, 5), mat("#6b4f35"), trees.length);
    trees.forEach(([x, y], i) => {
      const s = 0.7 + r() * 0.7, g = ground(x, y);
      tmpM.compose(tmpP.set(x, g + 3 + 2 * s, -y), tmpQ.identity(), tmpS.set(s, s * 1.1, s)); crown.setMatrixAt(i, tmpM);
      tmpM.compose(tmpP.set(x, g + 1.5, -y), tmpQ.identity(), tmpS.set(1, 1, 1)); trunk.setMatrixAt(i, tmpM);
    });
    scene.add(crown, trunk);
  }

  // --- things that move: positions = f(t, seed) ---------------------------------------------------------------------
  const vehicles = planVehicles(C.roads || [], 11, phone ? 160 : 420);
  const vkinds = [
    { geom: new BoxGeometry(0.7, 1.15, 1.9), y: 0.6, cols: ["#c0392b", "#2c3e50", "#7f8c8d", "#f1c40f", "#2980b9", "#ecf0f1"] }, // motorbike + rider
    { geom: new BoxGeometry(1.8, 1.45, 4.3), y: 0.75, cols: ["#ecf0f1", "#bdc3c7", "#34495e", "#c0392b", "#16a085", "#2c3e50"] },
    { geom: new BoxGeometry(2.5, 3, 11), y: 1.55, cols: ["#27ae60", "#e67e22"] }, // bus
  ];
  const vmesh = vkinds.map((k, ki) => {
    const list = vehicles.filter((v) => v.kind === ki);
    const m = new InstancedMesh(k.geom, mat("#ffffff"), Math.max(1, list.length));
    m.count = list.length;
    list.forEach((_, i) => m.setColorAt(i, new Color(k.cols[i % k.cols.length])));
    m.instanceMatrix.setUsage(DynamicDrawUsage);
    m.frustumCulled = false;
    scene.add(m);
    return { m, list, y: k.y };
  });
  // boats on rivers wider than 30 m and on large water polygons' outlines (illustrative)
  const boatPaths = (C.rivers || []).map((row) => pathOf(row, 1)).filter((p) => p.len > 200);
  const boats = [];
  boatPaths.forEach((p, k) => { const n = Math.min(6, Math.floor(p.len / 350)); for (let i = 0; i < n; i++) boats.push({ p, off: ((i + 0.5) / n) * p.len, v: (k + i) % 2 ? 2.4 : -2.4, lane: 0 }); });
  const boatM = new InstancedMesh(new BoxGeometry(2.6, 1.2, 9), mat("#7a4e2d"), Math.max(1, boats.length));
  boatM.count = boats.length; boatM.frustumCulled = false; scene.add(boatM);
  // metro / trains: a 3-car train on every rail line, back and forth
  const trains = (C.rail || []).map((row) => ({ p: pathOf(row, 1), kind: row[0] })).filter((o) => o.p.len > 150).slice(0, 6)
    .map((o, i) => ({ ...o, off: i * 400, v: o.kind ? 14 : 12, lane: 0 }));
  const carM = new InstancedMesh(new BoxGeometry(3, 3.4, 18), mat("#f4f6f7"), Math.max(1, trains.length * 3));
  carM.count = trains.length * 3; carM.frustumCulled = false; scene.add(carM);

  // interactables: landmarks, markets (stalls + a crowd), stations
  const items = [];
  const markerGeo = new OctahedronGeometry(2.2, 0), markerMat = new MeshLambertMaterial({ color: "#f0c040", emissive: "#7a5a10", flatShading: true });
  const markers = [];
  for (const l of C.landmarks || []) {
    const g = ground(l.x, l.y), mk = new Mesh(markerGeo, markerMat);
    mk.position.set(l.x, g + 34, -l.y); scene.add(mk); markers.push(mk);
    const pole = new Mesh(new CylinderGeometry(0.15, 0.15, 32, 4), mat("#f0c040", { transparent: true, opacity: 0.5 }));
    pole.position.set(l.x, g + 16, -l.y); scene.add(pole);
    const lab = label(l.name, null, { color: "#ffe9a8" }); lab.position.set(l.x, g + 39, -l.y); scene.add(lab);
    items.push({ kind: "landmark", data: l, x: l.x, y: l.y, r: 45, lab });
  }
  const stallGeo = new BoxGeometry(2.4, 0.25, 2.4), poleGeo = new BoxGeometry(2.2, 1.9, 2.2);
  const crowd = [];
  (C.markets || []).forEach((m, k) => {
    const g = ground(m.x, m.y);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * 6.283, x = m.x + Math.cos(a) * 7, y = m.y + Math.sin(a) * 7;
      const roof = new Mesh(stallGeo, mat(["#c0392b", "#e67e22", "#2e86c1", "#27ae60"][i % 4]));
      roof.position.set(x, g + 2.3, -y); scene.add(roof);
      const box = new Mesh(poleGeo, mat("#e8dcc0")); box.position.set(x, g + 1, -y); scene.add(box);
    }
    const lab = label(m.name, null); lab.position.set(m.x, g + 8, -m.y); scene.add(lab);
    items.push({ kind: "market", data: m, x: m.x, y: m.y, r: 16, lab });
    crowd.push(...planCrowd(m.x, m.y, phone ? 8 : 14, 14, 100 + k));
  });
  for (const s of C.stations || []) {
    const g = ground(s.x, s.y);
    const sign = new Mesh(new BoxGeometry(1.4, 1.4, 0.3), mat(s.kind === "metro" ? "#c0392b" : "#2e5e8e"));
    sign.position.set(s.x, g + 4, -s.y); scene.add(sign);
    const post = new Mesh(new CylinderGeometry(0.1, 0.1, 3.3, 4), mat("#555")); post.position.set(s.x, g + 1.65, -s.y); scene.add(post);
    const lab = label(s.name, null, { color: "#d6ecff" }); lab.position.set(s.x, g + 7, -s.y); scene.add(lab);
    items.push({ kind: "station", data: s, x: s.x, y: s.y, r: 18, lab });
  }
  for (const l of C.landmarks || []) crowd.push(...planCrowd(l.x, l.y, phone ? 4 : 8, 20, 300 + crowd.length));
  // walkers: an instanced body + head; tapping near one = a local's line (ext/npc personLines)
  const bodyM = new InstancedMesh(new CylinderGeometry(0.2, 0.25, 1.35, 6), mat("#ffffff"), Math.max(1, crowd.length));
  const headM = new InstancedMesh(new IcosahedronGeometry(0.17, 0), mat("#e0b48c"), Math.max(1, crowd.length));
  bodyM.count = headM.count = crowd.length; bodyM.frustumCulled = headM.frustumCulled = false;
  crowd.forEach((_, i) => bodyM.setColorAt(i, new Color(LOOK.colour[i % LOOK.colour.length])));
  scene.add(bodyM, headM);

  function tick(t) {
    for (const k of vmesh) {
      k.list.forEach((v, i) => {
        vehicleAt(v, t, out3);
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2); // path heading (x east, y north) → yaw of a +z-facing box
        tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + k.y, -out3[1]), tmpQ, tmpS.set(1, 1, 1));
        k.m.setMatrixAt(i, tmpM);
      });
      k.m.instanceMatrix.needsUpdate = true;
    }
    boats.forEach((b, i) => {
      vehicleAt(b, t, out3);
      tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
      tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + 0.5 + Math.sin(t * 1.3 + i) * 0.08, -out3[1]), tmpQ, tmpS.set(1, 1, 1));
      boatM.setMatrixAt(i, tmpM);
    });
    boatM.instanceMatrix.needsUpdate = true;
    trains.forEach((o, i) => {
      for (let c = 0; c < 3; c++) {
        vehicleAt({ ...o, off: o.off - c * 19 * Math.sign(o.v) }, t, out3);
        tmpQ.setFromAxisAngle(UP, out3[2] + Math.PI / 2);
        tmpM.compose(tmpP.set(out3[0], ground(out3[0], out3[1]) + 2, -out3[1]), tmpQ, tmpS.set(1, 1, 1));
        carM.setMatrixAt(i * 3 + c, tmpM);
      }
    });
    carM.instanceMatrix.needsUpdate = true;
    crowd.forEach((o, i) => {
      walkerAt(o, t, out3);
      const g = ground(out3[0], out3[1]), bob = Math.abs(Math.sin(t * 5 + o.ph)) * 0.05;
      tmpM.compose(tmpP.set(out3[0], g + 0.68 + bob, -out3[1]), tmpQ.identity(), tmpS.set(1, 1, 1)); bodyM.setMatrixAt(i, tmpM);
      tmpM.compose(tmpP.set(out3[0], g + 1.55 + bob, -out3[1]), tmpQ, tmpS); headM.setMatrixAt(i, tmpM);
    });
    bodyM.instanceMatrix.needsUpdate = headM.instanceMatrix.needsUpdate = true;
    for (const mk of markers) mk.rotation.y = t * 0.8;
  }
  /** Where walker i is now (for "talk to a local"). */
  const walkers = (t) => crowd.map((o, i) => { walkerAt(o, t, out3); return { kind: "local", i, x: out3[0], y: out3[1] }; });

  // light by the hour in Vietnam (UTC+7): the sun's arc, a warm dusk, a blue night
  function setDay(hour) {
    const a = ((hour - 6) / 12) * Math.PI, el = Math.sin(a);
    const day = Math.max(0, Math.min(1, el * 2.2 + 0.25));
    sun.position.set(Math.cos(a) * 600, Math.max(60, el * 800), -250); sun.target.position.set(0, 0, 0);
    sun.intensity = 0.25 + 2.1 * day;
    hemi.intensity = 0.55 + 1.05 * day;
    const night = new Color("#1d2a40"), dusk = new Color("#e9b48a"), noon = new Color("#bcd6e6");
    const c = day < 0.5 ? night.clone().lerp(dusk, day * 2) : dusk.clone().lerp(noon, (day - 0.5) * 2);
    sky.copy(c); scene.fog.color.copy(c);
    bmat.emissive.set(day < 0.35 ? "#3a2a12" : "#000000"); // lit windows read as a warm glow at night
    return day;
  }
  const stats = { buildings: bgeo.n, vehicles: vehicles.length, boats: boats.length, trains: trains.length, walkers: crowd.length, trees: trees.length, buildMs: Math.round(performance.now() - t0) };
  function dispose() {
    scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach((x) => { x.map?.dispose?.(); x.dispose?.(); }); });
    renderer.dispose();
  }
  return { scene, camera, renderer, tick, ground, items, walkers, setDay, dispose, stats, along };
}
