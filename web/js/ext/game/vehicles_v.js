// Vehicles v2 (phase V) for the role-play mode: the kit pack "vehicles2" (tools/blender/vnkit_v.py →
// assets/game/vehicles2.glb.gz, listed in kit.json but not in its "core" list, so nothing loads it by itself).
// NOT wired into world.js / drive yet: G5d / phase S call these (docs/DATA_CONTRACTS.md "Vehicles v2").
//
//   await loadVehiclesV();                       // never throws; resolves to the number of v2 models available
//   const m = vehicleV("xebo");                  // {geometry, material, kit, asset, lights} or null
//   new InstancedMesh(m.geometry, m.material, n) // paints: paintA / paintB attributes as world.js instanced() adds
//   m.lights = {head: [[x, y, z]…], tail, left, right} in model metres (+z forward): night glows and indicators
import { getAsset, loadPack, manifest } from "./assets.js";

export const PACK = "vehicles2";
/** Sprite kind (sprites-v.json) → kit model, so the 2D and 3D modes name vehicles the same way (VARIANT_ASSET: per
 *  sprite variant where the variants are different loads). */
export const KIND_ASSET = {
  congnong: "veh_congnong", bagac: "veh_bagac", xebo: "veh_xebo", moto_chicken: "veh_moto_chicken", moto_foam: "veh_moto_foam",
  xeom: "veh_xeom", ridehail: "veh_ridehail", courier: "veh_courier",
  rain_bike: "veh_rain_scooter", brt: "veh_brt", schoolbus: "veh_schoolbus", ghe_bau: "boat_ghebau", pha: "boat_pha",
  fast_ferry: "boat_fastferry", cabin: "cable_gondola", cabin_big: "cable_tram", packhorse: "horse_pack",
};
export const VARIANT_ASSET = { moto_tet: ["veh_moto_kumquat", "veh_moto_peach"] };
/** Plain paints (hex) for paint B of riders and boxes: ride-hail / delivery jackets never take a brand colour. */
export const PLAIN_JACKETS = ["#5b6470", "#2c3a5a", "#6a3a3a", "#3a3f48", "#4a5a3a"];

let lights = null; // asset → lights, from kit.json once read
const NONE = Object.freeze({ head: [], tail: [], left: [], right: [] });

/** Load the pack and its light anchors (cached by assets.js). */
export async function loadVehiclesV() {
  const [m, k] = await Promise.all([loadPack(PACK), manifest()]);
  lights = {};
  for (const [n, a] of Object.entries(k?.assets || {})) if (a.pack === PACK) lights[n] = a.lights || NONE;
  return m.size;
}

/** A v2 model by sprite kind or asset name: {geometry, material, kit, asset, lights}; null before loadVehiclesV() unless
 *  a fallback geometry factory is given (then kit: false); variant = the sprite variant (moto_tet: 0 kumquat, 1 peach). */
export function vehicleV(kindOrAsset, fallback = null, variant = 0) {
  const vs = VARIANT_ASSET[kindOrAsset];
  const asset = vs ? vs[variant % vs.length] : KIND_ASSET[kindOrAsset] || kindOrAsset;
  const a = getAsset(asset, fallback);
  return a && { ...a, asset, lights: lights?.[asset] || NONE };
}

/** Whether the indicators show at game time t (s) for a signal (-1 left, 1 right): 1.5 Hz like the 2D overlays. */
export const blinkOn = (t, signal) => !!signal && Math.floor(t * 3) % 2 === 0;
