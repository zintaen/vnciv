// The country layer's lines of a tile (stream.js build; registry "tile"): roads, rail, rivers, canals (tunnels hidden),
// outside the scene square, one strip mesh per kind.
import { MeshLambertMaterial, Mesh } from "../../../vendor/three/three.module.js";
import { masked } from "../detail/mask.js";
import { register } from "../registry.js";
import { mirror } from "../look/sky.js";

const LINE = { 1: ["#4a4c50", (a) => [14, 10, 8][a] || 8, 0.6], 2: ["#8a7f74", () => 4.5, 0.6], 3: ["#3f8ea6", (a) => a || 20, 0.3], 4: ["#4f97ad", () => 6, 0.3] };

register("tile", {
  id: "lines", order: 20,
  build(tile, st) {
    const { t, b, g, out, mats } = tile;
    // lines: roads, rail, rivers, canals (tunnels hidden)
    const byKind = {};
    for (const l of b.lines) {
      if (!LINE[l.kind] || l.flags & 2 || l.pts.length < 6 || (t.z < 9 && l.kind !== 1)) continue;
      const p = l.pts; let a = 0, e; // the first run of points outside the square, as flat x, y, z (three space)
      while (a + 2 < p.length && !out(p[a], p[a + 1])) a += 3;
      for (e = a; e + 2 < p.length && out(p[e], p[e + 1]); e += 3);
      if (e - a < 6) continue;
      const Q = new Float32Array(e - a); for (let i = a; i < e; i += 3) { Q[i - a] = p[i]; Q[i - a + 1] = p[i + 2]; Q[i - a + 2] = -p[i + 1]; }
      (byKind[l.kind] ||= []).push([Q, LINE[l.kind][1](l.attr), LINE[l.kind][2]]);
    }
    for (const [k, list] of Object.entries(byKind)) {
      const m = new MeshLambertMaterial({ color: LINE[k][0], transparent: true, opacity: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
      if (+k === 1 || +k >= 3) masked(m, "frag"); if (+k >= 3) mirror(m); // (C14: the street tiles draw the roads, rivers and canals where they are)
      if (+k === 1) { // R2(c): smooth aerial fade beyond ~650–1450 m in perspective 3D so distant road strips do not alias into dark dashes
        m.userData.fadeAlpha = true;
        m.userData.gm = { ...m.userData.gm, roadFade: true };
        const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
        m.onBeforeCompile = (s, r) => {
          prev?.call(m, s, r);
          s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vRoadWp;\nvarying float vRoadPersp;")
            .replace("#include <project_vertex>", "#include <project_vertex>\nvRoadWp = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoadPersp = step(projectionMatrix[3][3], 0.5);");
          s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vRoadWp;\nvarying float vRoadPersp;")
            .replace("#include <color_fragment>", "#include <color_fragment>\nif (vRoadPersp > 0.5) { float roadF = 1.0 - smoothstep(650.0, 1450.0, distance(cameraPosition, vRoadWp)); if (roadF < 0.005) discard; diffuseColor.a *= roadF; }");
        };
        m.customProgramCacheKey = () => `${prevKey ? prevKey.call(m) : ""}|roadfade`;
      }
      mats.push(m); const mesh = new Mesh(st.uploadOnce(st.stripGeo(list)), m); mesh.userData.part = `line${k}`; mesh.receiveShadow = +k === 2; /* (a rail under a bridge lies in its shade: lit, it seemed to climb to the deck) */ g.add(mesh); // (part: ext/atlas25d shows it by the map's toggles)
    }
  },
});
