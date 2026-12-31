// The vehicles' dipped beams, as light: what a beam falls on answers with its own colour (dark asphalt stays dark, white
// lines shine), in the lit materials' own shader (three's chunks, installed once by systems/sky.js). The nearest BEAMS lit
// vehicles have one, the others their lamps alone. Not in the WebGPU materials: they keep the flat pools (veh_lights.js).
import { ShaderChunk, ShaderLib } from "../../../vendor/three/three.module.js";

export const BEAMS = 8, REACH = 30, FAR = 60; // beams at once; m a beam reaches; m from the player: none past it
/** Two vec4 a beam: the lamp's place and its strength (0: no more beams), then the way ahead (x, z), its slope, half the distance between two lamps. */
export const beamU = { value: new Float32Array(BEAMS * 8) };
/** The beam in one direction: a = how far left of straight ahead (tangent), d = how far below the lamp (tangent, > 0 down). Vietnam drives on
 *  the right: the light ends lower on the left, where the others come from, and reaches along the kerb on the right. */
export const DIPPED = `float dipped(float a, float d) {
  float cut = mix(0.020, 0.052, smoothstep(-0.06, 0.12, a));
  return smoothstep(cut - 0.012, cut + 0.022, d) * (1.0 - smoothstep(0.22, 0.62, d)) * exp(-a * a * 5.0) * (1.0 - smoothstep(0.7, 1.1, abs(a)));
}`;
const PARS = `uniform vec4 uBeam[${BEAMS * 2}];
${DIPPED}
`;
// (a road seen by its own lamps lies almost edge-on to them: bare Lambert left it black beside a glaring wall; the soft knee keeps both in the picture)
const LIGHT = `#if defined( RE_Direct )
if (uBeam[0].w > 0.0) { float bE = 0.0; for (int i = 0; i < ${BEAMS}; i++) {
  vec4 bA = uBeam[2 * i], bB = uBeam[2 * i + 1]; if (bA.w <= 0.0) break;
  vec3 bL = (viewMatrix * vec4(bA.xyz, 1.0)).xyz + vViewPosition; float bR = length(bL); if (bR > ${REACH.toFixed(1)}) continue;
  vec3 bD = -(vec4(bL, 0.0) * viewMatrix).xyz; float bF = dot(bD.xz, bB.xy); if (bF < 0.15) continue;
  float bX = dot(bD.xz, vec2(bB.y, -bB.x)), bS = max(0.0, abs(bX) - bB.w) * sign(bX), bN = max(0.0, dot(normalize(mix(nonPerturbedNormal, geometryNormal, 0.35)), bL / bR));
  bE += bA.w * dipped(bS / bF, bB.z - bD.y / bF) * bN / (bN + 0.07) / (1.0 + bR * bR / 110.0) * (1.0 - smoothstep(${(REACH * 0.7).toFixed(1)}, ${REACH.toFixed(1)}, bR));
}
reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 0.93, 0.80) * (bE / (1.0 + bE)); } // (many beams on one spot: the eye closes a little, the asphalt stays dark)
#endif
`;
export function installBeams() {
  ShaderChunk.lights_pars_begin = PARS + ShaderChunk.lights_pars_begin;
  ShaderChunk.lights_fragment_end = LIGHT + ShaderChunk.lights_fragment_end;
  for (const k of ["lambert", "phong", "standard", "physical"]) ShaderLib[k].uniforms.uBeam = beamU; // (a typed array is shared by the materials' copies of their uniforms, not copied)
}

/** How much of a beam gets past the vehicle in front: 0 right behind it … 1 with 14 m between them (a queue at a light lights one road, not eight times). ahead, aside: m. */
export const past = (ahead, aside) => (ahead <= 0.5 || Math.abs(aside) > 1.2 ? 1 : Math.min(1, Math.max(0, (ahead - 2) / 12)));
const lit = new Set();
/** A vehicle's lamps are on, this frame: {object, at: [x, y, z] its lamp in the object's own frame, half, k: how many of its lamps work (0 … 1)}. */
export const shine = (b) => lit.add(b);
export const dark = (b) => lit.delete(b);
/** Before a picture: the beams go to the lit vehicles nearest (x, z); gain: the light's strength at this hour. */
export function placeBeams(x, z, gain) {
  const U = beamU.value, near = [];
  if (gain > 0) for (const b of lit) {
    let o = b.object; while (o.parent) o = o.parent;
    if (!o.isScene) { lit.delete(b); continue; } // (put away; its lamps' next frame brings it back)
    b.object.updateWorldMatrix(true, false);
    const p = b.object.matrixWorld.elements, d = Math.hypot(p[12] - x, p[14] - z) / Math.max(1, b.k); if (d < FAR && b.k > 0) near.push([d, b]); // (a train's lamps, three times a car's, are seen from three times as far and not left out for the queue at its crossing)
  }
  near.sort((a, b) => a[0] - b[0]);
  const end = Math.min(FAR, near[BEAMS]?.[0] ?? FAR); // (the last one's light goes out softly before another vehicle takes its place)
  let n = 0;
  for (const [d, b] of near.slice(0, BEAMS)) {
    const m = b.object.matrixWorld.elements; let free = 1;
    for (const [, o] of near) if (o !== b) { const q = o.object.matrixWorld.elements, dx = q[12] - m[12], dz = q[14] - m[14]; free = Math.min(free, past(dx * m[8] + dz * m[10], dx * m[10] - dz * m[8])); }
    const s = gain * b.k * free * Math.min(1, (end - d) / 5); if (s <= 0.001) continue;
    const e = b.object.matrixWorld.elements, [lx, ly, lz] = b.at, h = Math.hypot(e[8], e[10]) || 1, i = n++ * 8;
    for (let j = 0; j < 3; j++) U[i + j] = e[j] * lx + e[4 + j] * ly + e[8 + j] * lz + e[12 + j];
    U[i + 3] = s; U[i + 4] = e[8] / h; U[i + 5] = e[10] / h; U[i + 6] = e[9] / h; U[i + 7] = b.half;
  }
  if (n < BEAMS) U[n * 8 + 3] = 0;
  return n;
}
