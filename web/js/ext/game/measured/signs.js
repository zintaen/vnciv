// How the signs of a measured street are built (a sign's `make` in the file, docs/DATA_CONTRACTS.md): a box lit from inside, letters
// that stand off a plate, composite panels with their joints, a print stretched on a steel frame, lamps behind a punched sheet or
// drawn as lines, boards of wood. Its words come from the atlas (art.js); what has thickness is drawn here.
import { mul, seen as col } from "./mesh.js";
import { KIT, apart, codeOf, matOf } from "./matter.js";
import { board } from "./fronts.js";

/** The shade that a thing standing out throws on the wall right under it (ao: a mesh the wall is multiplied with): at height y, h m down, k: how dark. */
export function under(f, m, u0, u1, y, d = 0, h = 0.35, k = 0.55) { const a = [1 - k, 1 - k, 1 - k], w = [1, 1, 1]; m.ao.quad(f.p(u0, y - h, d + 0.006), f.p(u1, y - h, d + 0.006), f.p(u1, y, d + 0.006), f.p(u0, y, d + 0.006), [w, w, a, a]); }

/** The sign sg on u0–u1 × y0–y1, its face o m before the wall (or before a canopy's edge: deep); spec: what the atlas draws. */
export const built = (f, x, sg, ...a) => apart(x.m, sg, Math.round((sg.y0 || 0) * 97 + a[0][0] * 31), () => plate(f, x, sg, ...a));
function plate(f, { m, boards, r }, sg, [u0, u1, y0, y1], o, spec, light, by) {
  const K = { ...KIT.signs[sg.make], ...KIT.signs[sg.body] }, c = col(sg.col || "#8f9295"), W = u1 - u0, H = y1 - y0, D = Math.min(o, sg.depth || 0.12), s = sg.mat ? matOf(sg) : codeOf(K.face) ?? 9, back = o - D, near = back < 0.3, edge = col(sg.rim || K.rim || sg.col || "#8f9295"), strip = (a, b, p, q, z = 0.014) => f.box(m.mass, a, b, p, q, o - 0.02, o + z, edge, 26);
  const loose = sg.raise && !sg.col; // (letters straight on the wall)
  if (sg.look === "arched") { // (its outline as the atlas draws it, art.js b.arch: shoulders, and an arch between them)
    const T = [0, 0.2, 0.4, 0.6, 0.8, 1], L = [[0, 0.58], ...T.map((t) => [0.08 + 0.42 * (2 * t * (1 - t) * (1 / 3) + t * t), 0.58 + 0.39 * (2 * t * (1 - t) + t * t)])], A = [...L, ...L.slice(0, -1).reverse().map(([a, b]) => [1 - a, b])].map(([a, b]) => [u0 + a * W, y0 + b * H]);
    for (let i = 1; i < A.length; i++) { const [a, p] = A[i - 1], [b, v] = A[i]; if (b - a < 0.001) continue; m.mass.quad(f.p(a, y0, o), f.p(b, y0, o), f.p(b, v, o), f.p(a, p, o), c, s); m.mass.quad(f.p(a, p, o), f.p(b, v, o), f.p(b, v, back), f.p(a, p, back), edge, 26); }
    f.box(m.mass, u0, u1, y0, y0 + 0.58 * H, back, o - 0.002, edge, 26);
  } else if (!loose) f.box(m.mass, u0, u1, y0, y1, back, o, sg.raise ? c : edge, sg.raise ? s : 26, sg.raise ? "" : "f");
  if (near && !loose) { under(f, m, u0, u1, y0, 0, 0.45); const g = [1, 1, 1], a = [0.55, 0.55, 0.55]; for (const [p, q, L] of [[u0 - 0.2, u0, [g, a, a, g]], [u1, u1 + 0.2, [a, g, g, a]]]) m.ao.quad(f.p(p, y0, 0.006), f.p(q, y0, 0.006), f.p(q, y1, 0.006), f.p(p, y1, 0.006), L); }
  const w = sg.look === "arched" ? 0 : sg.edge ?? K.edge ?? 0; // (its metal edge)
  if (w) { strip(u0, u1, y0, y0 + w); strip(u0, u1, y1 - w, y1); strip(u0, u0 + w, y0 + w, y1 - w); strip(u1 - w, u1, y0 + w, y1 - w); }
  let z = o;
  if (sg.plate) { const [a, b, p, q] = sg.plate.rect, v = [u0 + a * W, u0 + (a + p) * W, y1 - (b + q) * H, y1 - b * H]; z += sg.plate.depth || 0.06; f.box(m.mass, v[0], v[1], v[2], v[3], o, z, col(sg.plate.col || sg.col), s, "b"); under(f, m, v[0] + 0.02, v[1] + 0.03, v[2], o, 0.12, 0.6); m.ao.quad(f.p(v[1], v[2], o + 0.005), f.p(v[1] + 0.07, v[2], o + 0.005), f.p(v[1] + 0.07, v[3], o + 0.005), f.p(v[1], v[3], o + 0.005), [[0.5, 0.5, 0.5], [1, 1, 1], [1, 1, 1], [0.5, 0.5, 0.5]]); }
  if (sg.make === "wood" || s === 6) for (let g = KIT.signs.wood?.joints || 0.12, u = u0 + g; u < u1 - 0.03; u += g) { f.rect(m.fine, u - 0.004, u + 0.004, y0, y1, o + 0.003, mul(c, 0.25)); const y = y0 + H * (0.15 + 0.7 * r()); f.rect(m.near, u - g, u, y, y + 0.005, o + 0.003, mul(c, 0.25)); }
  else if (sg.look !== "arched" && (sg.make === "alu" || (sg.make === "letters" && sg.col))) { const j = sg.joints || K.joints || 1.2; for (let u = u0 + j; u < u1 - 0.2; u += j) f.rect(m.fine, u - 0.005, u + 0.005, y0, y1, o + 0.003, mul(c, 0.3)); for (let u = u0 + 0.05; u < u1; u += j / 2) for (const y of [y0 + 0.05, y1 - 0.05]) f.rect(m.near, u - 0.008, u + 0.008, y - 0.008, y + 0.008, o + 0.004, [0.3, 0.3, 0.3], 9); }
  else if (sg.make === "lightbox") for (let u = u0 + K.seam; u < u1 - 0.4; u += K.seam) f.rect(m.near, u - 0.003, u + 0.003, y0, y1, o + 0.003, mul(c, 0.55)); // (two sheets of acrylic meet)
  else if (sg.make === "film") for (let u = u0 + 0.2; u < u1; u += K.eyelets) for (const y of [y0 + 0.045, y1 - 0.045]) f.rect(m.near, u - 0.012, u + 0.012, y - 0.012, y + 0.012, o + 0.005, [0.35, 0.35, 0.35], 9); // (eyelets)
  if (!sg.raise) board(f, m, boards, u0 + w, u1 - w, y0 + w, y1 - w, o, { ...spec, surf: s }, light, by);
  else {
    const k = { ...spec, id: `${spec.id}r`, bare: true, clean: true, led: sg.make === "led" && s !== 31, back: sg.col, plate: s === 31 ? 0.12 : 1 }, n = Math.min(7, Math.ceil(sg.raise / 0.012)), side = mul(col(sg.side || sg.ink || "#3a3a3c"), 0.45), B = [u0, u1, y0, y1], shell = (du, dy, d, t) => { boards.push({ ...k, w: W, h: H, mesh: m.edge, at: m.edge.count, light: null }); f.rect(m.edge, B[0] + du, B[1] + du, B[2] + dy, B[3] + dy, d, t, 0, [0, 0, 1, 1]); };
    shell(sg.raise * 0.45, -sg.raise * 0.6, z + 0.004, mul(loose ? col("#6b6355") : c, 0.42)); // (their shadow on the plate)
    for (let i = 0; i < n; i++) shell(0, 0, z + 0.006 + (sg.raise * i) / n, side);
    board(f, m, boards, ...B, z + 0.006 + sg.raise, k, light, by);
  }
}
