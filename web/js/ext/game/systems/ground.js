// The ground: a warm paved base with a faint grain (and the ground bake), the parks, the water, islands and reefs, the
// rivers, the streets (sidewalk band, kerb line, carriageway, zebras and markings) and the rail; the water's shader.
import { DoubleSide, MeshLambertMaterial, Mesh, PlaneGeometry } from "../../../vendor/three/three.module.js";
import { register } from "../registry.js";
import { polygons, ribbons, zebras, markings, offsetRow, topOf } from "../geom.js";
import { setSky as groundSky } from "../ground.js";
import { kitInfo } from "../assets.js";
import { rng } from "../logic.js";
import { ROAD, GROUND, WATER, PARK, WALK, KERB, geo, noiseTex, groundBake, GB, grounded, waterMat, RAINU } from "../world/materials.js";
import { PAVE, SIDEWALK, ROAD_W, lanesOn } from "../../../core/space.js";
import { SURF, surfaced } from "../lmdraw.js";
import { wear } from "../look/shade.js";

register("scene", { id: "ground", order: 100, build(w) {
  const { C, half, relief, ground0, ground, sea, allB, scene, keep, aniso, zebraW } = w;
  // ground: a warm paved base with a faint grain
  const size = half * 2 + 1200, gseg = relief > 15 ? 48 : 1;
  const gg = new PlaneGeometry(size, size, gseg, gseg);
  gg.rotateX(-Math.PI / 2);
  if (gseg > 1) { const p = gg.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, ground0(p.getX(i), -p.getZ(i)) - 0.3); gg.computeVertexNormals(); }
  else gg.translate(0, -0.3, 0);
  const uv = gg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * size / 40, uv.getY(i) * size / 40);
  const gtex = keep(noiseTex(3, 236, 12)); gtex.anisotropy = aniso;
  const tb0 = performance.now();
  GB.uGB.value = keep(groundBake(C, allB, half, 1024)); GB.uGHalf.value = half;
  w.bakeMs = performance.now() - tb0;
  const groundM = new Mesh(gg, surfaced(grounded(new MeshLambertMaterial({ color: GROUND, map: gtex }), 0.5, true), SURF.slab)); // (stone slabs, grass and bare soil: lmdraw.js)
  groundM.receiveShadow = true; scene.add(groundM);
  const wmat = Object.assign(waterMat(), { side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  wmat.uniforms.uGB.value = GB.uGB.value; wmat.uniforms.uGHalf.value = half;
  if (sea) { groundM.material.dispose(); groundM.material = wmat; groundM.receiveShadow = false; }

  const flat = (c, o = {}, ao = 0, rough = 0.88) => { const m = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: c, ...o }); m.userData.pbr = { roughness: rough }; return ao ? grounded(m, ao) : m; };
  const texUse = w.texUse = []; // [material, texture name, mode] — filled in when the KTX2 files arrive (houses.js: the glass; clean tier: the small albedos)
  const wetMats = w.wetMats = [];
  const add = (g, m, recv = true) => { const x = new Mesh(g, m); x.receiveShadow = recv; scene.add(x); return x; };
  if (C.parks?.length) {
    const pb = polygons(C.parks, PARK, 0.05, ground); w.lawn = w.park = topOf([pb]); // (park: the parks alone, cover.js grass)
    const pg = geo(pb), col = pg.attributes.color, r0 = rng(5);
    for (let i = 0; i < col.count; i++) { const k = 0.9 + r0() * 0.18; col.setXYZ(i, col.getX(i) * k, col.getY(i) * k, col.getZ(i) * k); }
    texUse.push([add(pg, surfaced(flat(-1, {}, 0.45, 0.90), SURF.grass)).material, "grass", 1]);
  }
  if (C.water?.length) add(geo(polygons(C.water, WATER, 0.12, ground0)), wmat, false);
  if (C.land?.length) { const lb = polygons(C.land, GROUND, 0.16, ground0), lt = topOf([lb]), pt = w.lawn; w.lawn = (x, y) => Math.max(lt(x, y), pt ? pt(x, y) : -Infinity); add(geo(lb), flat(-3)); }
  if (C.reefs?.length) add(geo(polygons(C.reefs, "#8fd3c8", 0.14, ground0)), flat(-3, { transparent: true, opacity: 0.6 }), false);
  const riverRows = (C.rivers || []).filter((r) => r[0] > 0);
  if (riverRows.length) add(geo(ribbons(riverRows.map((r) => [Math.min(r[0], 400), ...r.slice(1)]), (w) => ({ w, c: WATER, lift: 0.11 }), ground0)), wmat, false);
  // streets: sidewalk band, kerb line, carriageway, markings (each a merged ribbon; later ones drawn on top)
  if (C.roads?.length) {
    const st = (c, row, f) => (ROAD[c] ? f({ ...ROAD[c], w: row.w ?? ROAD[c].w }, c) : null); // (row.w: the fitted width)
    const pm = add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => (c >= 5 ? null : { w: s.w + SIDEWALK(c), c: WALK, lift: PAVE.walk })), ground)), surfaced(flat(-2, {}, 0.6, 0.85), SURF.paving)).material;
    texUse.push([pm, "paving", 1]); wetMats.push(pm);
    add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => (c >= 5 ? null : { w: s.w + 0.7, c: KERB, lift: PAVE.kerb })), ground)), surfaced(flat(-3, {}, 0.45, 0.82), SURF.slab));
    const am = add(geo(ribbons(C.roads, (c, row) => st(c, row, (s) => ({ ...s, lift: PAVE.road(c) })), ground)), surfaced(flat(-4, {}, 0.45, 0.84), SURF.asphalt)).material;
    texUse.push([am, "asphalt", 1]); wetMats.push(am);
    add(geo(zebras(C.lines, zebraW, ground)), flat(-6)); // (on the scene rows: their junctions, at the row's narrowest fitted width)
    add(geo(markings(C.roads, (row) => lanesOn(C.edges?.get(row.src), row[0], row.w ?? ROAD_W[row[0]]), ground)), flat(-6)); // (lanes and one-way from the world core)
  }
  // a tier-A rail bridge model's deck (GLB extras "rail": [h, x0, y0, x1, y1…] from the row's x, y): rails and trains ride
  // on it, easing down to the ground over 40 m past its ends (Long Biên: the track leaves the deck at the station)
  const decks = (C.lmRows || []).flatMap((r) => { const d = r.asset && kitInfo(r.asset)?.landmark?.rail; return d ? [[r.x, r.y, d]] : []; });
  const railG = w.railG = !decks.length ? ground : (x, y) => {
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
  const water = wmat.uniforms;
  let dusk3 = 0;
  return {
    update(t) {
      water.t.value = t % 3600;
      const envT = w.env?.(), wet = RAINU.uWet.value, dryEnv = 0.38 * (1 - 0.9 * dusk3);
      for (const m of wetMats) {
        const wm = wear(m);
        if (!wm.isMeshStandardMaterial) continue;
        if (envT && wm.envMap !== envT) { wm.envMap = envT; wm.needsUpdate = true; }
        wm.envMapIntensity = wet > 0.005 ? 0.45 + 0.55 * wet : dryEnv;
      }
    },
    setDay({ night, dusk = 0, el, top, mid, hor, sunDir }) {
      dusk3 = dusk;
      water.sky.value.copy(hor); water.skyMid.value.copy(mid || hor); water.skyTop.value.copy(top); water.refl.value.set(el < 0 ? "#141a20" : "#3d5a3c"); water.sun.value.copy(sunDir); water.sunC.value.copy(w.sun.color).multiplyScalar(el < 0 ? 0.04 : 1); water.glow.value = night;
      groundSky(top, hor, sunDir, water.sunC.value, night); // (real3: the country's paddies and ponds mirror this sky)
      water.deep.value.set(el < 0 ? "#06131e" : "#2a6f8f"); water.shallow.value.set(el < 0 ? "#0b222a" : "#5fae9f");
    },
  };
} });
