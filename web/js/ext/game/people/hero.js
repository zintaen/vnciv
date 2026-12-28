// What the hero's costume is made of: bronze, leather, gold and palm leaf (the maps of tools/blender/hero) and the gold thread on her silk.
// Its shapes are a garment of the player like any other (player.js; tools/people/costume.js makes them).
import { DoubleSide, MeshStandardMaterial, SRGBColorSpace, Texture } from "../../../vendor/three/three.module.js";

const PARTS = { m: ["armour", "hat"], f: ["gold", "hat"] }, sets = {};
/** Read once by load(file) → Response: { over: { material of each stiff piece }, gold: the thread's map (hers) }. */
export const heroLook = (sex, load) => (sets[sex] ||= (async () => {
  const get = async (n, colour) => { const t = new Texture(await createImageBitmap(await (await load(`hero-${n}.webp`)).blob(), { colorSpaceConversion: "none" })); t.flipY = false; t.needsUpdate = true; t.anisotropy = 8; if (colour) t.colorSpace = SRGBColorSpace; return t; };
  const over = Object.fromEntries(await Promise.all(PARTS[sex].map(async (n) => { const [map, normalMap, orm] = await Promise.all([get(`${n === "hat" ? n + sex : n}_albedo`, true), get(`${n}_normal`), get(`${n}_orm`)]), m = new MeshStandardMaterial({ map, normalMap, aoMap: orm, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, side: DoubleSide }); m.customProgramCacheKey = () => "people-over";
    m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n{ vec4 q = projectionMatrix * vec4(0.0, 0.0, mvPosition.z + 0.007, 1.0); gl_Position.z = q.z / q.w * gl_Position.w; }"); }; return [n, m]; }))); // (drawn a little nearer, as the cloth is: figure.js)
  return { over, gold: sex === "f" ? await get("silk") : null };
})().catch((e) => { delete sets[sex]; throw e; }));
