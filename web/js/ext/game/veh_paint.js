// One photographed vehicle in the several body colours it was sold in. tools/blender/vehicles/paint_mask.py finds where the
// paint lies (a grey picture of 512 px over the albedo), how bright it was and which colours the model had; the shader
// keeps that light and shade and changes the colour. A colour is a copy of the model's material: the same pictures and
// program, one more uniform.
import { BufferAttribute, Color, LinearSRGBColorSpace, RedFormat, TextureLoader } from "../../vendor/three/three.module.js";

const L = [0.2126, 0.7152, 0.0722];
let rows = null;
/** {row, mask, made: the painted copies, disposed with the vehicle} of a vehicle for paint(), or null. url(f): its address under assets/game/vehicles/paint/. */
export async function loadPaint(id, url) {
  // ponytail: only on a local page: the masks are not uploaded yet; drop this line when a release uploads them
  if (!/^(localhost|127\.0\.0\.1)$/.test(globalThis.location?.hostname || "")) return null;
  rows ??= fetch(url("paint.json")).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const row = (await rows)[id]; if (!row) return null;
  let mask = null;
  if (row.base) try { mask = await new TextureLoader().loadAsync(url(`${id}.webp`)); mask.flipY = false; mask.format = RedFormat; mask.colorSpace = LinearSRGBColorSpace; } catch { return null; }
  return { row, mask, made: new Map() };
}
/** The colour of `list` nearest to hex as the eye sees it: hue counts, and how light it is. */
export function nearest(list, hex) {
  const at = (h) => { const [r, g, b] = new Color(h).convertLinearToSRGB().toArray(), y = 0.3 * r + 0.59 * g + 0.11 * b; return [y, 1.6 * (r - y), 1.6 * (b - y)]; }, q = at(hex);
  let best = list[0], d0 = Infinity;
  for (const h of list) { const d = Math.hypot(...at(h).map((v, i) => v - q[i])); if (d < d0) d0 = d, best = h; }
  return best;
}
function material(src, made, mask, k, hex) {
  const id = `${src.uuid}|${hex}`; let m = made.get(id); if (m) return m;
  m = src.clone(); m.userData = src.userData;
  const u = { tPaint: { value: mask }, uPaint: { value: new Color(hex) }, uPaintK: { value: k } };
  m.onBeforeCompile = (s, r) => {
    src.onBeforeCompile.call(src, s, r); Object.assign(s.uniforms, u);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D tPaint;\nuniform vec3 uPaint;\nuniform float uPaintK;")
      .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uPaint * min(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)) * uPaintK, 2.2), texture2D(tPaint, vMapUv).r);");
  };
  m.customProgramCacheKey = () => `${src.customProgramCacheKey()}|bodypaint`;
  made.set(id, m); return m;
}
/** Whether a vertex colour is the paint's: as strong a colour and of its hue (a guard is a little lighter than the catalogue says). */
function sameHue(v, c) {
  const off = (q) => { const m = (q[0] + q[1] + q[2]) / 3; return q.map((x) => x - m); }, p = off(v), q = off(c), hi = Math.max(...v);
  return hi > 0.02 && (hi - Math.min(...v)) / hi > 0.5 && p.reduce((s, x, i) => s + x * q[i], 0) > 0.95 * Math.hypot(...p) * Math.hypot(...q);
}
/** Paints a placed vehicle (chars.js vehicle().object). p: loadPaint()'s; own: the catalogue's colour of the model, which
 *  its parts without a picture (a motorbike's front guard) wear. → the number of meshes painted. */
export function paint(object, p, own, hex) {
  const k = 1 / Math.max((p.row.base || [1, 1, 1]).reduce((s, v, i) => s + v * L[i], 0), 0.02), c0 = new Color(own), c1 = new Color(hex); let n = 0;
  object.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.map && o.userData._embeddedPbr) { if (p.mask) { o.material = material(o.material, p.made, p.mask, k, hex); n++; } return; }
    const { color: a, lamp } = o.geometry.attributes; if (!a) return;
    const id = `${o.geometry.uuid}|${hex}`; let g = p.made.get(id); if (g) { o.geometry = g; n++; return; }
    for (let i = 0; i < a.count; i++) if (!(lamp?.getX(i) > 0) && sameHue([a.getX(i), a.getY(i), a.getZ(i)], c0.toArray())) {
      g ||= (n++, o.geometry = o.geometry.clone(), p.made.set(id, o.geometry), o.geometry.attributes.color = new BufferAttribute(Float32Array.from({ length: a.count * 3 }, (_, q) => a.getComponent(Math.floor(q / 3), q % 3)), 3));
      g.setXYZ(i, c1.r, c1.g, c1.b);
    }
  });
  return n;
}
