// The measured streets (measured/frame.js: data, frame, heights and the cut of the generic scene under them): their
// ground, fronts and things, drawn from the file of each street. Nothing here knows a street by name.
import { piece } from "../world/shaped.js";
import { AdditiveBlending, BufferAttribute, Color, CustomBlending, DataTexture, DoubleSide, Frustum, InstancedMesh, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshBasicMaterial, MeshLambertMaterial, RepeatWrapping, SRGBColorSpace, Sphere, SrcColorFactor, ZeroFactor } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { RAINU, grounded, holed, tmpM, tmpP, tmpQ, tmpS, UP } from "../world/materials.js";
import { assetURL, WIND, windPatch } from "../assets.js";
import { preserveGm } from "../detail/mask.js";
import { SURF, surfaced, lmMaterial } from "../lmdraw.js";
import { track, wear } from "../look/shade.js";
import { groundSteps } from "../measured/ground.js";
import { frontSteps } from "../measured/fronts.js";
import { things } from "../measured/things.js";
import { leafAtlas, scanBark, reachOf, shapeOf, treeMesh } from "../measured/trees.js";
import { streaks } from "../measured/wet.js";
import { looseThings } from "../measured/loose.js";
import { createShopfronts } from "../measured/shopfront.js";
import { rootedThings } from "../measured/rooted.js";
import { park } from "../measured/parked.js";
import { parkedAt } from "../measured/life.js";
import { BRIGHT, rowOf, semi, signLight, stateOf } from "../measured/semi.js";
import { now as clockNow, vnHour, vnParts, VN_MS } from "../../../core/clock.js";
import { DAY, glassy, pure, scanned, shaped, street, walls } from "../measured/surfaces.js";
import { FOOT, NIGHT, loadMatter } from "../measured/matter.js";
import { slabs, decals, signAtlas } from "../measured/art.js";
import { SHADOW_ONLY } from "../shown.js";
import { VEIL, Veil, setVeil, veiled } from "../measured/veil.js";

const SIGNS_ON = 16.5; // h: signs shine from here on, by daylight too (photos of 2024-09-16 16:47 and 2025-08-21 17:39)
const CROWN = 19, FINE = 60, SIGHT = 110; // m from the camera: whole crowns; to a chunk's box: rails, frames and cables; panes one sees through
const HIGH = { value: 1 }; // (0 under a closed sky; how much sun comes down through a leaf: by its height, whole from 37° up)
register("scene", { id: "street_measured", order: 150, *build(w) {
  const M = w.C.measured; if (!M) return {};
  let S = M.streets.length ? yield* make(w, M, M.streets) : null, day = null;
  /** A street of the street tiles (measured/stream.js): built in steps, seen once it is whole and its programs are ready; drop: when they go. */
  w.addStreet = function* (st) { if (S) { M.streets.push(st); yield* S.one(st); } else S = yield* make(w, M, [st], M.streets.push(st)); if (day) S.setDay(day); w.kitAt = null; w.resign?.(); };
  w.dropStreet = (st) => { const i = M.streets.indexOf(st); if (i >= 0) M.streets.splice(i, 1); S?.drop(st); w.resign?.(); };
  return { draw() { if (M.streets.length) S.draw(); }, setDay(d) { day = d; S?.setDay(d); }, uploadAll(off) { S?.uploadAll(off); } };
} });
/** The materials the measured streets share, and `streets` built with them. */
const KEEP = ["trees", "lamps", "signs", "law", "props", "solids"];
function* make(w, M, streets) {
  const { scene, keep, aniso, wetMats, texUse, camera } = w, far = [], glow = [], leaves = [];
  /** root: the street's group, which stands at its own middle (st.T): far from the scene a vertex in scene metres would jitter. */
  const put = (st, m, mat, name, { cast = false, recv = true, reach = 0 } = {}) => {
    if (!m.count) return null; const x = new Mesh(m.build(mat.userData.metres, st?.T), wear(mat)); x.name = name; x.castShadow = cast; x.receiveShadow = recv; (st?.root || scene).add(x);
    if (reach) { const b = x.geometry.boundingBox.clone(); if (st?.T) b.translate(x.position.fromArray(st.T)); far.push([x, reach, b]); } else if (st?.T) x.position.fromArray(st.T); x.updateMatrix(); x.matrixAutoUpdate = false; return x; };
  // (pulled towards the camera like the generic layers, systems/ground.js flat: the streets across run on under the ends)
  const lambert = (rough, o = {}, env) => { const m = new MeshLambertMaterial({ vertexColors: true, ...o }); m.userData.pbr = { roughness: rough, ...(env ? { env } : {}) }; return m; };
  const flat = (units, rough, o = {}) => lambert(rough, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: units, ...o });
  const road = surfaced(grounded(flat(-5, 0.84), 0.45), SURF.asphalt), stone = walls(), earth = Object.assign(walls(), { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }); // (earth: lies on the slabs, which are drawn nearer than they are: without its own offset a lawn was only seen from above)
  street(road);
  scanned(road, "street_asphalt", 3, w); if (!w.gpu) loadMatter(aniso);
  const worn = scanned(new MeshBasicMaterial({ color: "#050504", transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -7 }), "street_wear", 17, w, "alphaMap"); // (unlit: as good as black; tyre marks, stains and cracks over the road and the slabs)
  const decal = track(street(flat(-9, 0.75, { map: keep(decals(aniso)), transparent: true, depthWrite: false })));
  texUse.push([road, "asphalt", 1]);
  wetMats.push(road, decal);
  // rooms and curtains glow at night by their own colours (lmdraw.js flood: the whole height alike)
  const lit = pure(lmMaterial({ windows: false, flood: [2.6, 2.0, 1.25] }, 1e5, {}, true));
  const mirror = glassy(track(lambert(0.05, { color: "#6f9fb8" }, 1.6))), clear = glassy(track(lambert(0.04, { color: "#3f4b50", transparent: true, opacity: 0.2, depthWrite: false }, 1.8)));
  const spill = new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false, color: "#000000", polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -12 }), glowMat = spill.clone(), halo = new MeshBasicMaterial({ vertexColors: true, blending: AdditiveBlending, transparent: true, depthWrite: false, fog: false, color: "#000000", polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -12 });
  const shade = new MeshBasicMaterial({ vertexColors: true, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor, transparent: true, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -14 }); // (contact shade: the ground times its colour)
  (w.glassMats ||= []).push(mirror, clear);
  const all = w.measured = { trees: [], lamps: [], signs: [], law: [], props: [], solids: [], loose: looseThings(w), /** What a hard blow fells here (world.js fixtures). */ rooted: (x, y, R) => rooted.near(x, y, R) }; // (for placement.js, lamps.js, signs.js, kit.js; loose: physics/street.js)
  all.shops = createShopfronts({ add: (st, m, name) => (name === "street-dented" ? put(st, m, stone, name, { cast: true }) : put(st, m, decal, name)), glass: track(street(lambert(0.1, { transparent: true, opacity: 0.7, side: DoubleSide }, 1.6))), scene }); // (physics/street.js)
  const leaf = track(street(lambert(0.8, { side: DoubleSide }))), living = new Map(), bright = new Map(), folk = new Map(), wet = streaks(), crowns = [], signs = [halo], lights = [], shops = new Map(), rooted = rootedThings(w, crowns, looseThings(w), () => { eye.x = 1e9; }); let here = null, glowJob = null, dark = false, night = 0; scene.add(wet.mesh); const dayNo = () => Math.floor((clockNow() + VN_MS) / 864e5);
  /** What of the small things one bumps into (world/place.js occupancy). */
  const standing = () => w.sp?.occ?.set("street-loose", all.loose.rows().filter((q) => q.r).map((q) => [q.x, q.y, q.r]));
  function* one(st) {
    const base = st.ground ||= w.baseGround, add = (...a) => put(st, ...a), mid = st.f.at(st.f.length / 2, 0); st.foot = base(...mid);
    if (st.root) { st.T = [Math.round(mid[0]), Math.round(st.foot), Math.round(-mid[1])]; st.root.visible = false; scene.add(st.root); }
    const boards = [], T = things(st, base, boards); for (const k of KEEP) { for (const q of T[k]) q.st = st; all[k].push(...T[k]); } if (st.root) w.sp?.occ?.set(`street-solids@${st.doc.file}`, T.solids);
    const own = [add(T.mesh, stone, "street-things", { cast: true })]; add(T.plants, leaf, "street-plants", { reach: 70 }); const gl = add(T.glow, glowMat, "street-lamplight", { recv: false }); if (gl) gl.renderOrder = 2;
    yield;
    const G = yield* groundSteps(st, base, dayNo()), S = yield* slabs(st.sec.foot_slab || [0.6, 0.4], aniso);
    const laid = (m) => { m.t = m.t.map((v, i) => v / S.tile[i & 1]); return m; }; keep(S.map); keep(S.normal); // (metres → the picture's own: WebGPU reads no texture.repeat)
    spill.map ||= S.map; // (the slabs show in the light)
    const foot = track(street(grounded(flat(-5, 0.8, { map: S.map, normalMap: S.normal }), 0.5)));
    wetMats.push(foot);
    add(G.road, road, "street-road"); yield; add(laid(G.foot), foot, "street-foot"); yield; add(G.stone, stone, "street-stone"); add(G.earth, earth, "street-stone-earth"); yield;
    for (const g of [G.road, G.foot]) { g.t = []; add(g, worn, "street-wear"); }
    add(G.shade, shade, "street-shade", { recv: false });
    const d = add(G.decal, decal, "street-decal"); if (d) d.renderOrder = 1;
    yield;
    const doors = [], chunks = yield* frontSteps(st, base, boards, doors); yield;
    const atlas = signAtlas(boards, aniso); yield;
    if (atlas) keep(atlas);
    const board = atlas && track(street(lmMaterial({ windows: false }, 1e5, { map: atlas, alphaTest: 0.35, emissive: "#ffffff", emissiveMap: atlas, emissiveIntensity: 0 }, true), true)), side = atlas && track(shaped(street(lambert(0.6, { map: atlas, alphaTest: 0.35 })))); if (board) glow.push([board, 0.15]); // (what the street throws back on a board; its own light: signLight)
    const shine = atlas && new MeshBasicMaterial({ map: atlas, vertexColors: true, transparent: true, depthWrite: false, fog: false, color: "#000000", polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 }); if (shine) signs.push(pure(shine));
    const shining = add(T.lit, lit, "street-yard-lamps", { reach: SIGHT }); own.push(add(T.grime, decal, "street-grime", { reach: SIGHT }));
    if (atlas) own.push(add(T.plates, board, "street-plates")); st.loose = T; all.loose.add(T, T.loose, own); standing();
    let nos = null; if (T.nos.count) { const m = holed(lambert(0.8, { map: atlas, alphaTest: 0.35 }), "", true, { lod: false }), was = m.onBeforeCompile, key = m.customProgramCacheKey; m.onBeforeCompile = (s, r) => { was.call(m, s, r); s.vertexShader = s.vertexShader.replace("vec4 so = vec4(0.0, 0.0, 0.0, 1.0);", "vec4 so = vec4(position - vec3(0.0, 1.5, 0.0), 1.0);"); }; m.customProgramCacheKey = () => `${key.call(m)}|street_no`; nos = add(T.nos, track(street(m)), "street-treenos", { reach: 40 }); } // (a number gives way with its trunk when that hides the player)
    rooted.add(st, T.rooted, T.trees, [...own, shining, nos]);
    const cut = []; for (const c of chunks) {
      yield;
      { const m = add(c.mass, stone, "street-fronts", { cast: true }), [x, z, y] = st.T || [0, 0, 0]; cut.push(m); if (m) (st.roofs ||= []).push(w.shapes.add(piece(m.geometry, { x, y: -y, g: z }))); } yield; cut.push(add(c.fine, stone, "street-fine", { reach: FINE })); yield; add(c.near, stone, "street-near", { reach: 14 }); yield; add(c.lit, lit, "street-rooms");
      add(c.glass, mirror, "street-glass", { recv: false }); const p = add(c.clear, clear, "street-panes", { recv: false, reach: SIGHT }); if (p) p.renderOrder = 3; cut.push(p);
      if (atlas) { add(c.board, board, "street-boards"); add(c.edge, side, "street-letters", { reach: FINE }); }
      add(c.ao, shade, "street-corners", { recv: false, reach: SIGHT });
      const g = add(c.grime, decal, "street-grime", { reach: SIGHT }); if (g) g.renderOrder = 1;
    }
    const heads = T.heads.map(([a, o, h]) => [...st.f.at(a, o), h, 1.2, [0.9, 0.62, 0.34]]);
    all.shops.add(st, doors, cut); let was = "", made = [];
    living.set(st, (h, off) => { // (what opens, closes, comes out: drawn anew when a state changes)
      const day = dayNo(), k = stateOf(doors, day, h, off); if (k === was || all.loose.busy(st) || all.shops.busy(st)) return; was = k; // (busy: some of it is knocked over; not before that stands again)
      for (const x of made) { x.geometry.dispose(); x.removeFromParent(); const i = far.findIndex(([m]) => m === x); if (i >= 0) far.splice(i, 1); }
      const c = semi(st, base, doors, day, h, off), s = add(laid(c.spill), spill, "street-spill", { recv: false, reach: SIGHT }), sl = signLight(boards, h, off, st, base), on = atlas && add(sl.on, shine, "street-signlight", { recv: false }), rd = add(sl.round, halo, "street-signglow", { recv: false }), g = add(c.grime, decal, "street-grime", { reach: SIGHT }); bright.set(st, heads.concat(sl.rows)); shops.set(st, c.lamps); st.stand ||= [T.mesh, c.mass, c.shade, ...chunks.map((e) => e.mass)]; if (here === st && st.veil) glowJob = lampsOf(st); folk.set(st, c.people); M.people = [...folk.values()].flat(); for (const e of [s, on, rd]) if (e) e.renderOrder = 2; for (const e of [on, rd]) if (e) e.visible = dark; if (g) g.renderOrder = 1;
      lights.splice(0, lights.length, ...lights.filter((e) => e.parent), ...[on, rd].filter(Boolean)); const stuff = [add(c.mass, stone, "street-shutters", { cast: true }), add(c.shade, stone, "street-parasols", { cast: true }), add(c.soft, leaf, "street-tables", { cast: true, reach: 80 }), atlas && add(c.names, board, "street-plates", { reach: 40 })]; all.shops.living(st, [g, ...stuff]); made = [s, on, rd, g, ...stuff, add(c.sill, stone, "street-sills", { recv: false })].filter(Boolean); for (const x of made) if (x.name === "street-sills") x.visible = false; all.loose.add(st, c.things, stuff); standing();
    });
    if (T.trees.length && st.root) yield* plant(T.trees, st);
    const [h, off] = when(vnHour(clockNow())); living.get(st)(h, off); yield;
    if (!w.gpu) { // ponytail: the awnings as they stand when the street is built; reckon it anew when they move, if the difference shows
      const v = new Veil(st.f.at(0, 0), st.f.at(st.f.length, 0), st.foot);
      for (const e of st.stand) { v.mesh(e); yield; }
      for (const [q, f, W] of st.faces || []) if (q.h0 && q.top) v.house(f, W, q.h0, q.top); yield;
      for (const t of T.trees) v.crown(t, t.r || t.h * reachOf(t.sp)); yield* v.sky(); st.veil = v; yield* lampsOf(st);
    }
    st.stand = null;
    if (!st.root) return; let ok = w.gpu || !w.renderer.compileAsync; if (!ok) w.renderer.compileAsync(st.root, camera, scene).then(() => { ok = true; }, () => { ok = true; }); while (!ok) yield "wait";
    last = null; st.done = true; // (whoever asked for it shows it: detail/draw.js)
  }
  const lampsOf = (st) => st.veil.glow([...(bright.get(st) || []), ...(shops.get(st) || [])]), when = (h) => [h, [0, 6].includes(vnParts(clockNow()).wd)];
  /** A street of tiles that went: its meshes and what stood in it. */
  function drop(st) {
    all.shops.drop(st); all.loose.drop(st); all.loose.drop(st.loose); rooted.drop(st); standing();
    for (const q of st.roofs || []) w.shapes.drop(q); st.roofs = null;
    st.root?.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.dispose?.(); } }); st.root?.removeFromParent(); w.sp?.occ?.set(`street-solids@${st.doc.file}`, []);
    for (const m of [living, bright, folk, shops]) m.delete(st); for (const k of KEEP) all[k].splice(0, Infinity, ...all[k].filter((q) => q.st !== st)); crowns.splice(0, Infinity, ...crowns.filter((c) => c[3] !== st)); far.splice(0, Infinity, ...far.filter(([x]) => x.parent && x.parent !== st.root)); if (here === st) here = null;
  }
  /** ponytail: the street nearest the camera gives all of them its foot height and its veil; one of each a street when two are seen at once from near. */
  function nearest() {
    let best = null, D = Infinity; for (const st of M.streets) { if (!st.foot && st.foot !== 0) continue; const [x0, y0, x1, y1] = st.f.box, x = camera.position.x, y = -camera.position.z, d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)); if (d < D) { D = d; best = st; } }
    if (!best || best === here || (!w.gpu && !best.veil)) return; here = best; FOOT.value = best.foot; if (best.veil) { setVeil(best.veil); glowJob = lampsOf(best); }
  }
  /** The street at hour h: its shops, tables and parked vehicles (life.js). */
  let last = null;
  function live(h) {
    const off = [0, 6].includes(vnParts(clockNow()).wd), rain = w.rainLevel > 0.2 ? 1 : 0; for (const f of living.values()) f(h, off);
    cars.set(M.streets.flatMap((st, n) => parkedAt(st, dayNo(), h, { off, rain }).map((v) => rowOf(st, st.ground, v, n))), last == null || Math.abs(h - last) > 0.2); last = h; // (a jump of the hour changes all at once)
  }
  const cars = park({ add: (...a) => put(null, ...a), shade, aniso, keep, plates: (map) => track(street(lambert(0.5, { map, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }))), onChange: (rows) => { w.sp?.occ?.set("street-parked", rows.flatMap(([kind, x, y, , t]) => kind === "bikes" ? [] : [-1.4, 0, 1.4].map((e) => [x + Math.sin(t) * e, y - Math.cos(t) * e, 0.9]))); w.sp?.occ?.set("street-bikes", rows.filter(([kind]) => kind === "bikes").map(([, x, y]) => [x, y, 0.4])); }, material: (map) => { const m = track(street(lambert(0.35, { map, side: DoubleSide, emissive: w.gpu ? "#000000" : "#ffe2bc", emissiveIntensity: 0 }, 1.2), false, true)); glow.push([m, 0.22]); return m; } });
  all.parked = cars; // (physics/street.js: the motorbikes one can push over)
  yield; for (const st of streets) yield* one(st); live(vnHour(clockNow())); yield; nearest();
  if (all.trees.length && !streets[0].root) yield* plant(all.trees);
  /** The city's own trees near these streets are of their kinds too (systems/placement.js): takes them out of [[x, y, kind]].
   *  under(x, y, R): a power line within R: such a tree stays the city's, which keeps it below the wires (systems/flora.js fit). */
  all.adopt = function* (T, under) { const near = [], rest = M.wild(T).filter((t) => under?.(t[0], t[1], 8) || !M.streets.some(({ f: { box: b } }) => t[0] > b[0] - 60 && t[0] < b[2] + 60 && t[1] > b[1] - 60 && t[1] < b[3] + 60) || !near.push(t)); if (near.length) yield* plant(all.near = near.map(([x, y], i) => ({ x, y, z: w.baseGround(x, y) + 0.1, sp: i % 4 ? "tamarind" : "khaya", h: 8 + ((i * 37) % 50) / 10 }))); return rest; };
  /** Is (x, y), z up, within `off` of a tree of these streets: they keep their measured size, so a wire goes round them (placement.js, lamps.js). */
  all.inCrown = (x, y, z, off = 0.35) => M.streets.some(({ f: { box: b } }) => x > b[0] - 75 && x < b[2] + 75 && y > b[1] - 75 && y < b[3] + 75) && [all.trees, all.near || []].some((L) => L.some((t) => z < t.z + t.h + off && Math.hypot(t.x - x, t.y - y) < (t.r || t.h * reachOf(t.sp)) + off));
  /** The trees: three shapes of each species, turned and sized; they sway like the scene's other plants. */
  function* plant(trees, st = null) {
    const A = leafAtlas(), t = keep(new DataTexture(A.data, A.w, A.h)), kinds = new Map();
    t.colorSpace = SRGBColorSpace; t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; scanBark(A, assetURL("tex/bark_fissured_albedo.webp")).then(() => { t.needsUpdate = true; }, () => {}); // (without it the drawn bark stays)
    const m0 = holed(new MeshLambertMaterial({ map: t, /* one-sided: half the cards of a crown, and the sky shows between */ alphaTest: 0.38, vertexColors: true, shadowSide: DoubleSide, emissive: "#000000", emissiveMap: t }), "", true, { hole: true, lod: false }), was = m0.onBeforeCompile, key = m0.customProgramCacheKey;
    m0.onBeforeCompile = (s, r) => { was?.call(m0, s, r); windPatch(s); veiled(s); // (lamps light a crown from below: its underside, less and less upwards; by day the sun comes through the leaves)
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying float vUnder; varying float vSun;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSun = step(0.01, wind.y); vUnder = smoothstep(0.12, 0.4, position.y) * pow(1.0 - 0.95 * min(1.0, position.y), 1.5) * (0.35 + 0.65 * smoothstep(0.5, -0.6, normal.y));");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vUnder; varying float vSun; uniform float uHigh;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance = totalEmissiveRadiance * vUnder * diffuseColor.rgb * 24.0;").replace("#include <aomap_fragment>", "#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= (1.2 - 0.42 * uHigh) * (1.0 + vSun * vec3(0.017, 0.025, 0.012 + 0.032 * uHigh) / max(diffuseColor.rgb, vec3(0.01))); /* (a leaf's skin mirrors a little of the sky, blue while the sun is out: what a crown's shade looks like) */ reflectedLight.directDiffuse *= (0.35 + 0.65 * uHigh) * (1.0 + vec3(0.95, 1.15, 0.3) * (1.6 * uDay * vSun * uHigh)); // the sun through a leaf: warm, and only where it shines // (a crown shades itself from most of the sky, and from a low sun: green at 17:00 in the photos of eight days)"); s.uniforms.uHigh = HIGH; }; m0.customProgramCacheKey = () => `${key?.call(m0) || "holed"}|street_leaf15`;
    m0.userData.gm = { ...m0.userData.gm, wind: WIND }; m0.userData.look = false; // (a leaf stays the simple material in every tier: a third of what the crowns cost, and nearer to the photos' green)
    const leaf = track(preserveGm(m0)); leaves.push(leaf); // (its emissive: what the lamps under the crowns light, setDay; WebGPU runs no patched shader, so none there)
    trees.forEach((q, i) => { const k = `${q.sp}|${shapeOf(q.sp, q.base, i)}`; (kinds.get(k) || kinds.set(k, []).get(k)).push([q, i]); });
    for (const [k, list] of kinds) { yield; const [sp, v] = k.split("|"), both = [false, true].map((away) => {
      const m = treeMesh(sp, +v, away), g = m.build(), x = new InstancedMesh(g, leaf, list.length), Y = g.attributes.position;
      g.setAttribute("wind", new BufferAttribute(Float32Array.from({ length: 2 * m.count }, (_, i) => (i & 1 ? ((i >> 1) < m.leaf ? 0 : 0.06) : 0.03 * Y.getY(i >> 1) ** 2)), 2)); // (in shares of the height: 25 cm at the top of a tall one)
      list.forEach(([q, i], j) => { tmpM.compose(tmpP.set(q.x, q.z - 0.02, -q.y), tmpQ.setFromAxisAngle(UP, i * 2.4), tmpS.set((q.r || q.h * reachOf(sp)) / reachOf(sp), q.h, (q.r || q.h * reachOf(sp)) / reachOf(sp))); if (q.lean) { tmpM.elements[4] = q.lean[0] * q.h; tmpM.elements[6] = -q.lean[1] * q.h; } x.setMatrixAt(j, tmpM); }); // (a street's trees grow out over the road, towards the light)
      x.name = "street-trees"; x.receiveShadow = true; x.computeBoundingSphere(); (st?.root || scene).add(x); return x;
      });
      // their shadows: the light ones', nearest first, and in each cascade no farther than the last one it can see
      const s = new InstancedMesh(both[1].geometry, leaf, list.length), B = new Sphere(); s.name = "street-tree-shadows"; s.castShadow = true; s.layers.set(SHADOW_ONLY); s.boundingSphere = both[1].boundingSphere.clone(); s.count = 0; s.userData.n = list.length; both[1].geometry.computeBoundingSphere();
      let sees = 0; s.intersectsFrustum = (F) => { let n = s.userData.n; while (n > 0 && !F.intersectsSphere(B.copy(s.geometry.boundingSphere).applyMatrix4(tmpM.fromArray(s.instanceMatrix.array, 16 * (n - 1))))) n--; sees = n; return n > 0; }; // (three asks it for each cascade: one that holds none of them draws nothing at all)
      s.onBeforeShadow = () => { s.count = sees; };
      s.onAfterShadow = () => { s.count = 0; }; (st?.root || scene).add(s);
      crowns.push([list.map(([q], j) => [q.x, -q.y, both[0].instanceMatrix.array.slice(j * 16, j * 16 + 16), q.id ?? `${q.x.toFixed(1)},${q.y.toFixed(1)}`, q.h]), both, s, st]); for (const m of both) m.userData.list = []; // (one tree is one row: taken out here, it is gone at the next sortCrowns)
    }
  }
  /** Whole crowns near the camera, light ones past CROWN; sorted anew every 3 m. */
  const eye = { x: 1e9, z: 0 };
  function sortCrowns() {
    const { x, z } = camera.position, near = w.lodTier === "clean" ? 14 : CROWN; if (Math.hypot(x - eye.x, z - eye.z) < 3) return; eye.x = x; eye.z = z;
    for (const [at, both, s] of crowns) { const n = [0, 0], far = ([tx, tz]) => Math.hypot(tx - x, tz - z); at.sort((a, b) => far(a) - far(b)).forEach((t, i) => { const k = far(t) < near ? 0 : 1; both[k].userData.list[n[k]++] = t; s.instanceMatrix.array.set(t[2], 16 * i); }); s.userData.n = at.length; s.instanceMatrix.needsUpdate = true; both.forEach((m, k) => { m.userData.list.length = n[k]; m.userData.seen = null; }); }
  }
  /** Only the crowns before the camera are drawn: the list of each mesh, nearest first, without those outside its view. */
  const view = new Frustum(), ball = new Sphere();
  function cullCrowns() {
    camera.updateMatrixWorld(); view.setFromProjectionMatrix(tmpM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const [, both] of crowns) for (const m of both) {
      const L = m.userData.list.filter(([, , M, , h]) => view.intersectsSphere(ball.set(tmpP.set(M[12], M[13] + h / 2, M[14]), h * 0.8))), sig = L.map((t) => t[3]).join();
      if (sig === m.userData.seen) continue; m.userData.seen = sig; L.forEach((t, i) => m.instanceMatrix.array.set(t[2], 16 * i)); m.count = L.length; m.visible = L.length > 0; m.instanceMatrix.needsUpdate = true;
    }
  }
  return { one, drop,
    draw() { nearest(); sortCrowns(); cullCrowns(); if (glowJob?.next().done) { glowJob = null; VEIL.uVeil.value.needsUpdate = true; } glowMat.color.setScalar(1.15 * night * (1 - 0.55 * RAINU.uWet.value)); /* (wet ground swallows the lamps' light: it stands in it as streaks) */ wet.update(camera, 0.3 * night * Math.min(1, RAINU.uWet.value * 1.5), [...bright.values()].flat(), w.surface || w.baseGround); cars.tick(camera, w.lodTier === "clean" ? 14 : undefined); for (const [m, reach, box] of far) m.visible = box.distanceToPoint(camera.position) < (w.lodTier === "clean" ? reach * 0.5 : reach); },
    setDay({ hour = vnHour(clockNow()), lit: k = 0, day = 1, dusk = 0, el = 1 }) { HIGH.value = Math.min(1, Math.max(0, el) / 0.6) * (1 - Math.min(1, Math.max(w.rainLevel || 0, ((w.cloudLevel || 0) - 0.4) / 0.6, 0))); live(hour); const on = Math.max(k, hour >= SIGNS_ON ? 0.55 : 0); NIGHT.value = on; VEIL.uVeilN.value = 1.15 * k; DAY.value = day * (1 - dusk); wear(lit).color.setScalar(0.14 + 0.86 * on); lit.color.setScalar(0.14 + 0.86 * on); // (by day a room is dark beside the street)
      for (const [m, e] of glow) wear(m).emissiveIntensity = m.emissiveIntensity = e * k; night = k; dark = on > 0.02; for (const m of signs) { m.color.setScalar(BRIGHT * on); if (m.blending !== AdditiveBlending) m.opacity = Math.min(1, on * 1.5); } /* (a sign that shines covers its daytime face: added to it, every red turns salmon) */ for (const e of lights) e.visible = dark; spill.color.setScalar(1.6 * k); glowMat.color.setScalar(k); if (!w.gpu) for (const m of leaves) { m.emissive.setRGB(0.14 * k, 0.12 * k, 0.05 * k); wear(m).emissive?.copy(m.emissive); } },
    uploadAll(off) { for (const [m] of far) if (!m.visible) { m.visible = true; off.push(m); } },
  };
}
