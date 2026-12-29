// divworld: the drawing half of the country layer's regional life (a lazy chunk with countrylife.js, loaded once the
// player walks on the country layer). stream.js hands it each near z9 tile's group; it draws countrylife.planTile's
// items as the kit's models (instanced, one shared geometry per model), moves the traffic along the country roads, and
// keeps the sea's vessels (planSea) around the player, squid boats lit at night. Pack not in yet: the item is left to
// the layer's plain shapes and the tile is built again once the pack lands (onPack).
import { InstancedMesh, Matrix4, Quaternion, Vector3, Group, MeshLambertMaterial, MeshBasicMaterial, InstancedBufferAttribute, Box3, SphereGeometry, PlaneGeometry, ShaderMaterial, AdditiveBlending } from "../../vendor/three/three.module.js";
import { getAsset, onLevels, packOf, later, loadPack, kitPatch, dress, farShapes, shapeName, spread, varyCopies } from "./assets.js";
import { masked } from "./detail/mask.js";
import { seeThrough, tallProp } from "./world/materials.js";
import * as CL from "./countrylife.js";
import { visualOf } from "../../core/entities.js";
import { free, reflectance as hex } from "../../core/util.js";
import { classOf, trunksOf } from "../../core/rules/solid.js";
import { bodyDiscs } from "./world/place.js";
import { behind } from "./world/behind.js";

function gone() { free(this.array); this.array = null; } // (an array once uploaded: core/util.js free)
const CELL = 6400 / 6; // m: the regional life's LOD cells (a z9 tile is 6.4 km: one level for all of it kept LOD0 trees 3 km off)
const tM = new Matrix4(), tQ = new Quaternion(), tS = new Vector3(), tP = new Vector3(), UP = new Vector3(0, 1, 0);

/** o: {root (the layer's group), elevAt (mx, my) → m, env (countrylife.loadEnv), nowMs (), frame () → {x, y}, base () → m, M (m per
 *  map unit), stats, waterAt (mx, my) → bool, onPack (key)}. */
export function createLifeDraw(o) {
  const { env, M } = o;
  const ready = new Set(); // models whose pack is in
  const geoOf = (model) => ready.has(model) || (getAsset(model) && ready.add(model));
  // a mesh's own geometry over the kit's buffers with its instances' paints (the catalog's: countrylife paintOf)
  const month = () => new Date(o.nowMs() + 7 * 3.6e6).getUTCMonth() + 1;
  const painted = (model, ids, cap = ids.length) => {
    const a = getAsset(model), n = Math.max(1, cap), A = new Float32Array(3 * n).fill(1), B = new Float32Array(3 * n).fill(1), m = month();
    ids.forEach(([id, r], i) => { const p = CL.paintOf(id, r, m); if (p) { A.set(hex(p[0]), 3 * i); B.set(hex(p[1]), 3 * i); } });
    a.geometry.setAttribute("paintA", new InstancedBufferAttribute(A, 3)); a.geometry.setAttribute("paintB", new InstancedBufferAttribute(B, 3));
    a.geometry.userData = { ...a.geometry.userData, painted: true, own: true }; // (disposed with its tile: the kit's buffers upload again for the next user)
    return a.geometry;
  };
  const kitMat = () => { const m = masked(new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0 }), "inst"), mb = m.onBeforeCompile; m.onBeforeCompile = (s) => { mb(s); kitPatch(s); }; m.customProgramCacheKey = () => "det-inst-kit"; return m; };
  const lifeR = CL.LIFE_R, lost = new Set(), offLevels = onLevels((again) => { if (again) for (const k of [...lost]) { lost.delete(k); o.onPack(k); } });

  /** Draw tile t's life into group g (tile-local three space: x east, z south from its corner). free(X, Y north) =
   *  outside the scene square and the landmark sites; dry(X, Y) = on land by the shore's line. → {skipHouse (Set of the layer's house indices drawn as models),
   *  zone ([x, y, r] where the plain trees step aside) or null, movers, mats, cells ([{kit, lv, x0, y0, side}] map units: stream.js relevels each)}. */
  function* tile(g, t, key, near, x0, y0, free, dry) { // (in parts, stream.js finishBuild)
    const plan = yield* CL.planSteps(t, env, { ms: o.nowMs(), near }), groups = new Map(), need = new Map(), skipHouse = new Set(), movers = [], mats = [], cells = new Map();
    for (const it of plan.items) {
      if (!free(it.x, -it.y) || (it.cat === "land" && /^(flora|animal)\./.test(it.id) && !dry(it.x, -it.y))) continue; // (by 100 m cells they stood out over the shore: an island of mangrove was a square block)
      if (!geoOf(it.model)) { const p = packOf(it.model); if (p) need.set(it.model, p); continue; }
      const c = it.cat === "road" ? "road" : `${Math.floor(it.x / CELL)},${Math.floor(it.y / CELL)}`, gk = `${shapeName(it.model, it.x, it.y)}|${c}`; // (a model's instances per cell: their level follows the camera cell by cell)
      if (!groups.has(gk)) groups.set(gk, []);
      groups.get(gk).push(it);
      if (it.house != null) skipHouse.add(it.house);
    }
    if (need.size) Promise.all([...new Set(need.values())].map(later)).then(() => { if ([...need.keys()].some((k) => getAsset(k))) o.onPack(key); else lost.add(key); }); // (a pack that did not come: built again only once it is in after all, or the square was built anew without end)
    if (groups.size) {
      const km = kitMat(); mats.push(km);
      for (const [gk, list] of groups) {
        yield;
        const [model, c] = gk.split("|"), im = new InstancedMesh(painted(model, list.map((it) => [it.id, CL.hash(Math.round(it.x), Math.round(it.y), 5, 0)])), km, list.length);
        { dress(im); if (im.geometry.attributes.wind && tallProp(im.geometry)) im.material = seeThrough(im.material); if (!mats.includes(im.material)) mats.push(im.material); } // (a plant: its wind / leaf-card variant fades with the tile, a tree out of the sightline too)
        im.castShadow = list.length < 400;
        list.forEach((it, i) => {
          tM.compose(tP.set(it.x, it.z, it.y), tQ.setFromAxisAngle(UP, it.yaw), tS.set(it.s[0], it.s[1], it.s[2])); if (it.lean) CL.shear(tM.elements, ...it.lean);
          im.setMatrixAt(i, tM);
          if (it.cat === "road") movers.push({ im, i, it, v: 6 + 8 * ((i * 0.618) % 1) });
        });
        if (c !== "road") varyCopies(im, model);
        im.computeBoundingSphere(); im.userData.model = model;
        if (!cells.has(c)) { const [i, j] = c === "road" ? [0, 0] : c.split(",").map(Number); cells.set(c, { road: c === "road", kit: [], lv: -1, x0: x0 + (i * CELL) / M, y0: y0 + (j * CELL) / M, side: (c === "road" ? 6400 : CELL) / M, g: new Group(), box: new Box3() }), g.add(cells.get(c).g); } // (the traffic moves: its cell is the tile)
        cells.get(c).kit.push(im); cells.get(c).g.add(im); if (c !== "road") { im.computeBoundingBox(); cells.get(c).box.union(im.boundingBox); } // (stream.js relevels each cell by its distance: assets.js relevel)
      }
      for (const { kit, g } of cells.values()) { yield; // (a species' shapes past the first ring: one draw, assets.js farShapes)
        const kinds = new Map(); for (const im of kit) { const s = im.userData.model.replace(/_s\d$/, ""); if (/^(tree|palm)_/.test(s)) (kinds.get(s) || kinds.set(s, []).get(s)).push(im); }
        for (const L of kinds.values()) { const far = farShapes(L); if (!far) continue; dress(far); far.material = L[0].material; far.userData.model = far.geometry.name; varyCopies(far, far.geometry.name); far.computeBoundingSphere(); g.add(far); kit.push(far); }
      }
      for (const { road, kit } of cells.values()) for (const im of kit) if (road || !spread(im)) {
        for (const k of ["paintA", "paintB"]) im.geometry.attributes[k]?.onUpload(gone); // (painted once: on the GPU only)
        if (!road) im.instanceMatrix.onUpload(gone); // (the traffic's move each frame)
      }
      for (const c of cells.values()) if (!c.road && !c.box.isEmpty()) c.behind = behind(g, c.g, c.box, o.eye, o.low);
      o.stats.life += plan.items.length;
    }
    return { skipHouse, zone: need.size ? null : [(near[0] - x0) * M, (near[1] - y0) * M, lifeR], movers, mats, cells: [...cells.values()] };
  }

  /** Traffic on the country roads: each vehicle along its tile's line, on its side, wrapping at the line's end. */
  function move(v, dt) {
    const q = (v.side / 65535) * M, touched = new Set();
    for (const mv of v.movers) {
      const it = mv.it, a = v.t.lines[it.line].xy;
      if (!mv.cum) { // the line's cumulative lengths (m), once
        const n = a.length / 2, c = new Float32Array(n);
        for (let i = 1; i < n; i++) c[i] = c[i - 1] + Math.hypot(a[2 * i] - a[2 * i - 2], a[2 * i + 1] - a[2 * i - 1]) * q;
        mv.cum = c; mv.d = c[it.seg / 2] + it.f * (c[it.seg / 2 + 1] - c[it.seg / 2]);
      }
      const c = mv.cum, L = c[c.length - 1];
      if (L < 20) continue;
      mv.d = (((mv.d + it.dir * mv.v * dt) % L) + L) % L;
      let i = mv.k ?? 1;
      while (i > 1 && c[i - 1] > mv.d) i--;
      while (i < c.length - 1 && c[i] < mv.d) i++;
      mv.k = i;
      const f = (mv.d - c[i - 1]) / (c[i] - c[i - 1] || 1), ax = a[2 * i - 2] * q, ay = a[2 * i - 1] * q, bx = a[2 * i] * q, by = a[2 * i + 1] * q;
      const len = Math.hypot(bx - ax, by - ay) || 1, ux = (bx - ax) / len, uy = (by - ay) / len, x = ax + (bx - ax) * f - uy * it.off, y = ay + (by - ay) * f + ux * it.off;
      const z = Math.max(CL.heightIn(v.t, x, y), 0) + 0.6; // (the road strips' lift)
      mv.im.setMatrixAt(mv.i, tM.compose(tP.set(x, z, y), tQ.setFromAxisAngle(UP, Math.atan2(ux, uy) + (it.dir < 0 ? Math.PI : 0)), tS.set(it.s[0], it.s[1], it.s[2])));
      touched.add(mv.im);
    }
    for (const im of touched) im.instanceMatrix.needsUpdate = true;
  }

  // the sea's vessels: one pool of instances per model, placed again 4 times a second
  const seaG = new Group(), pools = new Map(), seaMat = new MeshLambertMaterial({ vertexColors: true });
  seaMat.onBeforeCompile = kitPatch; seaMat.customProgramCacheKey = () => "kit";
  // squid lamps (real3): rows of bare bulbs over each lit boat, brighter than white (HDR: the real look's bloom haloes
  // them), and a warm pool of light on the water under each boat (additive, no light source)
  const lampM = new MeshBasicMaterial({ color: "#fff3b0", fog: false }); lampM.color.multiplyScalar(5); lampM.userData.look = false;
  const lamps = new InstancedMesh(new SphereGeometry(0.9, 8, 6), lampM, 64 * 6);
  const poolM = new ShaderMaterial({ transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, uniforms: {},
    vertexShader: "varying vec2 vU; void main() { vU = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec2 vU; void main() { float r = length(vU); gl_FragColor = vec4(vec3(1.0, 0.78, 0.42) * 0.55 * pow(max(0.0, 1.0 - r), 2.2), 1.0); }" });
  poolM.userData.look = false;
  const glows = new InstancedMesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolM, 64);
  lamps.count = glows.count = 0; lamps.frustumCulled = glows.frustumCulled = false; seaG.add(lamps, glows); o.root.add(seaG);
  let seaAt = 0, afloat = [];
  function sea(mx, my, tn, how) {
    if (tn - seaAt < 0.25) return;
    seaAt = tn;
    // hulls within range; at night the lit squid boats far out too (their lamps on the horizon, no hull drawn)
    const ms = o.nowMs(), hr = ((ms / 3.6e6 + 7) % 24 + 24) % 24, night = hr >= 18 || hr < 5, R0 = 40;
    const list = how === "air" ? [] : CL.planSea(env, mx, my, ms, { waterAt: night ? (x, y) => (Math.abs(x - mx) > R0 || Math.abs(y - my) > R0 ? true : o.waterAt(x, y)) : o.waterAt, range: night ? 100 : R0 }), used = new Map(), F = o.frame(), base = o.base();
    let nl = 0, ng = 0; afloat = [];
    const glow = (X, Y, r) => { if (ng < 64) glows.setMatrixAt(ng++, tM.compose(tP.set(X, -base + 0.15, -Y), tQ.identity(), tS.set(r, 1, r))); };
    for (const v of list) {
      if (Math.abs(v.mx - mx) > R0 || Math.abs(v.my - my) > R0) { // (far: its light only)
        if (v.light && nl < 64 * 6) { // (past the camera's far plane, ~3 km: drawn at 2.6 km in its direction, scaled to the same angle)
          const d = Math.hypot(v.mx - mx, v.my - my), dm = d * M, k = dm > 2600 ? 2600 / dm : 1, PX = (mx - F.x) * M, PY = (F.y - my) * M;
          const X = PX + ((v.mx - F.x) * M - PX) * k, Y = PY + ((F.y - v.my) * M - PY) * k;
          lamps.setMatrixAt(nl++, tM.compose(tP.set(X, -base + 6 * k, -Y), tQ.identity(), tS.setScalar(Math.min(60, d * 0.35 + 2) * k))); glow(X, Y, Math.min(400, 30 + d * 1.2) * k);
        }
        continue;
      }
      let pool = pools.get(v.model);
      if (!pool) {
        const geo = geoOf(v.model);
        if (!geo) { const p = packOf(v.model); if (p) loadPack(p); continue; }
        pool = new InstancedMesh(painted(v.model, [], 24), seaMat, 24); pool.frustumCulled = false; pool.count = 0; seaG.add(pool); pools.set(v.model, pool);
      }
      const n = used.get(pool) || 0;
      if (n >= 24) continue;
      const X = (v.mx - F.x) * M, Y = (F.y - v.my) * M;
      pool.setMatrixAt(n, tM.compose(tP.set(X, -base, -Y), tQ.setFromAxisAngle(UP, v.yaw), tS.setScalar(1)));
      const pt = CL.paintOf(v.id, CL.hash(Math.round(v.mx * 7), Math.round(v.my * 7), 5, 0), 1), ga = pool.geometry.attributes;
      if (pt && ga.paintA.count > n) { ga.paintA.setXYZ(n, ...hex(pt[0])); ga.paintB.setXYZ(n, ...hex(pt[1])); ga.paintA.needsUpdate = ga.paintB.needsUpdate = true; }
      used.set(pool, n + 1); { const a = getAsset(v.model)?.geometry; if (a) { if (!a.boundingBox) a.computeBoundingBox(); const b = a.boundingBox; afloat.push({ X, Y, h: Math.atan2(-Math.cos(v.yaw), Math.sin(v.yaw)), L: b.max.z - b.min.z, W: b.max.x - b.min.x, H: b.max.y }); } }
      if (v.light) { // a row of bulbs along the hull, ~3.5 m up (squid boats hang 20–40 lamps on lines above the deck)
        const ca = Math.sin(v.yaw), sa = Math.cos(v.yaw);
        for (let b = 0; b < 6 && nl < 64 * 6; b++) { const u = (b - 2.5) * 1.6; lamps.setMatrixAt(nl++, tM.compose(tP.set(X + ca * u, -base + 3.5, -Y + sa * u), tQ.identity(), tS.setScalar(0.32))); }
        glow(X, Y, 26);
      }
    }
    for (const pool of pools.values()) { pool.count = used.get(pool) || 0; pool.instanceMatrix.needsUpdate = true; }
    lamps.count = nl; lamps.instanceMatrix.needsUpdate = true; glows.count = ng; glows.instanceMatrix.needsUpdate = true;
    o.stats.vessels = list.length;
  }
  function dispose() {
    offLevels();
    seaG.removeFromParent();
    lamps.geometry.dispose(); lamps.material.dispose(); glows.geometry.dispose(); poolM.dispose(); seaMat.dispose();
    ready.clear(); // (the kit's buffers are the asset cache's)
  }
  /** The street tiles' trees as kit trees: [[x, y, id?…]] (id: a mapped species) → [{geo, list}], rest, mat; wait: a promise while a model's pack is on its way.
   *  last: no more waiting: a tree without its model takes one that is in, near by the plain shape showed as a green ball. */
  function streetTrees(list, F, last = false) {
    const by = new Map(), rest = [], need = new Set();
    for (const it of list) {
      const [x, y, given] = it;
      const mx = F.x + x / M, my = F.y - y / M, id = given || CL.treeAt(env, mx, my, CL.hash(Math.round(x), Math.round(y), 91, 0), { ms: o.nowMs() });
      const kind = id && visualOf(id)?.model, model = kind && shapeName(kind, x, -y), g = model && geoOf(model);
      if (!g) { rest.push(it); if (model && packOf(model)) need.add(packOf(model)); continue; }
      if (!by.has(model)) by.set(model, { list: [], ids: [] });
      by.get(model).list.push([x, y]); by.get(model).ids.push([id, CL.hash(Math.round(x), Math.round(y), 5, 0)]);
    }
    const wait = need.size ? Promise.all([...need].map((p) => loadPack(p))) : null, have = [...by.keys()]; if (wait && !last) return { wait };
    if (have.length) for (const [x, y] of rest.splice(0)) { const q = by.get(have[Math.floor(CL.hash(Math.round(x), Math.round(y), 17, 0) * have.length)]); q.list.push([x, y]); q.ids.push([q.ids[0][0], CL.hash(Math.round(x), Math.round(y), 5, 0)]); }
    let mat = null;
    if (by.size) { mat = new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0 }); mat.onBeforeCompile = kitPatch; mat.customProgramCacheKey = () => "kit"; } // (not masked: these are the street tile's own)
    return { groups: [...by].map(([model, q]) => ({ geo: painted(model, q.ids), list: q.list, seat: CL.leans(q.ids[0][0]) ? (e, sf, x, y, s) => seat(q.ids[0][0], model, e, sf, x, y, s) : null })), rest, mat, wait };
  }
  /** The ground a kit model takes, as discs [x, z, r] of its own: a body its box, a tree or a stand its trunks (its wood
   *  cut at 0.7 m), a plant none (core/rules/solid.js). */
  const feet = new Map();
  function feetOf(model, id) {
    if (feet.has(model)) return feet.get(model); const c = classOf(id), g = ready.has(model) && getAsset(model)?.geometry; if (!g) return []; let out = [];
    if (c === "trunk") {
      const w = g.attributes.wind; out = trunksOf(g.attributes.position, g.index, (i) => !w || w.getY(i) < 0.01).map(([x, z, r]) => [x, z, Math.max(0.08, r)]).reduce((L, d) => (L.some((q) => Math.hypot(q[0] - d[0], q[1] - d[1]) < q[2] + d[2]) || L.push(d), L), []); /* (culms of one clump of bamboo that grow into one another are one: two posts in each other, at Đồng Xoài) */ if (!out.length && id.startsWith("flora.tree.")) out = [[0, 0, 0.25]]; // (wood: assets.js raise)
    } else if (["animal", "thing", "landmark", "vehicle", "vessel", "building"].includes(c)) { if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox; out = bodyDiscs((b.min.x + b.max.x) / 2, (b.min.z + b.max.z) / 2, 0, b.max.z - b.min.z, b.max.x - b.min.x); }
    feet.set(model, out); return out;
  }
  /** Sets a matrix's height at (x, y north) on the ground sf, and its lean (countrylife.js seat). */
  const seat = (id, model, e, sf, x, y, s) => { const k = env.kit[model]?.size || [2, 2, 2], [z, gx, gy] = CL.seat(sf, id, x, y, (Math.hypot(k[0], k[2]) / 2) * s); e[13] = z; if (gx || gy) CL.shear(e, gx, -gy); };
  /** A street tile's life slots (detail/tiles.js LIFE: a Float32Array of x, y, cls, k, r per slot, frame metres) as the region's kinds →
   *  {groups: [{geo, list: [[x, y, yaw, s]]}], mat} (a model not in yet: its pack starts loading, the slot stays empty). */
  function streetLife(slots, F, lived = false) {
    const by = new Map(), ms = o.nowMs();
    for (let i = 0; i + 4 < (slots?.length || 0); i += 5) {
      const x = slots[i], y = slots[i + 1], c = slots[i + 2], k = slots[i + 3], r = slots[i + 4];
      const mx = F.x + x / M, my = F.y - y / M, q = CL.slotAt(env, mx, my, c, k, r, { ms, elev: o.elevAt?.(mx, my) ?? 0, lived }), g = q && geoOf(q.model);
      if (!g) { if (q && packOf(q.model)) later(packOf(q.model)); continue; }
      if (!by.has(q.model)) by.set(q.model, { list: [], ids: [], feet: feetOf(q.model, q.id), cls: classOf(q.id) });
      by.get(q.model).list.push([x, y, CL.hash(Math.round(x), Math.round(y), k, 99) * 6.283, q.s]); by.get(q.model).ids.push([q.id, CL.hash(Math.round(x), Math.round(y), 5, 0)]);
    }
    let mat = null;
    if (by.size) { mat = new MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0 }); mat.onBeforeCompile = kitPatch; mat.customProgramCacheKey = () => "kit"; }
    return { groups: [...by].map(([model, q]) => ({ geo: painted(model, q.ids), list: q.list, feet: q.feet, cls: q.cls, seat: (e, sf, x, y, s) => seat(q.ids[0][0], model, e, sf, x, y, s) })), mat };
  }
  return { tile, move, sea, dispose, lifeR, streetTrees, streetLife, get afloat() { return afloat; } };
}
