// The player's own figure in the new body: its pieces (faces.js) are read once, then set on today's figure (follow.js), which goes on doing all
// the moving. That one is always the plain man or woman: it is not seen, and no choice of the dialog brings it back.
import { decodeLook, LOOK } from "../logic.js";
import { HAIR, TOPS, WOMAN } from "./faces.js";
import { dress } from "./figure.js";
import { Follow } from "./follow.js";
import { heroLook } from "./hero.js";
import { kept, unbox } from "./keep.js";
import { loadBase } from "./street.js";

// skin: lightness from pale to brown (ITA 60 to −17°), a* and b* no more than measured on people of South East Asia (Thai adults: a* 9, b* 16 to 17), the darker ones a fifth less, as the picture\'s curve gives that much back in the sun
const TONE = ["#dab7a2", "#c9a58d", "#a48673", "#826757"], files = new Map(), here = new Map(); let base = null;
const HERO = { m: ["#1f5355", "#1f5355"], f: ["#f3efe6", "#f3efe6"] };
// the garments with colours of their own: [top, trousers]
const OWN = { uniform: ["#f5f4ee", "#232f4f"], jacket: ["#2f8e4a", "#2b2f38"], coat: ["#f4f6f8", "#2d5a7b"], police: ["#6b7c4f", "#4f5e3a"] };
const names = (l, hero) => { const s = WOMAN.has(l.hair) ? "f" : "m", id = `pl-${s}${l.build}`, top = hero ? "hero" : TOPS[s][l.outfit]; return { sex: s, top, files: [`${id}-${top}`, id, `${id}-${hero && s === "f" ? "plait" : HAIR[l.hair]}`] }; }; // (her costume has its own hair: the plait of the design)
export const files3 = (code, hero) => names(decodeLook(code), hero).files;

const drawn = {}; // the costumes' materials by sex
/** All a look needs, read once: load(file) → Response; hero: in the hero's costume instead of its clothes. A failed one is tried again the next time. */
export async function fetchLook(code, load, hero = false) {
  if (hero) { const { sex } = names(decodeLook(code), true); drawn[sex] = await heroLook(sex, load); }
  const get = (n, how) => files.get(n) || files.set(n, load(`${n}.gz`).then(how).then((x) => { here.set(n, x); return x; }, (e) => { files.delete(n); throw e; })).get(n), [a, b, c] = files3(code, hero); [base] = await Promise.all([loadBase(load), get(a, kept), get(b, unbox), get(c, unbox)]); return true;
}
/** ch: the older man or woman → the new body for it (figure.js dress), on nobody yet; null: its pieces are not all here (fetchLook). */
export function newFigure(ch, code, hero = false) {
  const l = decodeLook(code), { sex, top, files: [a, b, c] } = names(l, hero); if (!base || ![a, b, c].every((n) => here.has(n)) || (hero && !drawn[sex])) return null;
  const body = here.get(a), [hm, hair] = here.get(c), made = { ...body, parts: [...body.parts, ...here.get(b)[1], ...hair], hair: hm.hair }, [c1, c2] = hero ? HERO[sex] : OWN[top] || (l.outfit === 3 ? ["#f8f6f0", "#f8f6f0"] : ch.pa);
  return dress(base.D, base.M, made, { ...(hero ? drawn[sex] : {}), colors: { [hero ? { m: "suit", f: "aodai" }[sex] : top]: c1, trousers: c2 }, look: { tone: TONE[l.skin], ...(l.hairc ? { hair: LOOK.hairc[l.hairc] } : {}) }, move: { phase: 0.2 } });
}
/** Puts it on ch at once; false: not here yet. */
export function newPlayer(ch, code) { const f = newFigure(ch, code); if (f) ch.follow = new Follow(ch, f); return !!f; }
/** fig stands in scene as nothing (its bones and what hangs on none are of no size), so that the GPU gets to know it (admit.js) before ch wears it. → on: ch wears it from the next picture on; off: it goes again. */
export function fitting(ch, fig, scene) {
  const sk = fig.meshes[0].skeleton, f = fig.object, stiff = fig.meshes.filter((x) => !x.isSkinnedMesh); sk.update = function () { this.boneMatrices.fill(0); if (this.boneTexture) this.boneTexture.needsUpdate = true; }; for (const x of stiff) x.scale.setScalar(0); scene.add(f);
  return { on() { f.removeFromParent(); for (const x of stiff) x.scale.setScalar(1); const old = ch.follow; ch.follow = new Follow(ch, fig); old?.dispose(); ch.follow.first = true; for (const x of [ch.mesh, ch.hairMesh, ch.cards, ch.faceMesh]) if (x) x.visible = false; /* (now: a body not drawn yet holds back all that stands with it, admit.js) */ }, off() { f.removeFromParent(); } };
}
