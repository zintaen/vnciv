// The player's pieces (js/ext/game/people/player.js): one body (sex, build) → file name → bytes. In web/dev/bodies.html.
import { Color } from "../../web/js/vendor/three/three.module.js";
import { geometries, shape } from "../../web/js/ext/game/people/body.js";
import { HAIR, playerSpec, TOPS, WOMAN } from "../../web/js/ext/game/people/faces.js";
import { hairOf, make } from "../../web/js/ext/game/people/figure.js";
import { hair } from "../../web/js/ext/game/people/hair.js";
import { box, pack } from "../../web/js/ext/game/people/keep.js";
import { costume } from "./costume.js";
import { thin } from "./thin.js";

/** only: names of garments or hair styles; none: all, and the head. */
export async function pieces(D, M, sex, b, only, out) {
  const id = `pl-${sex}${b}`, want = (n) => !only.length || only.includes(n);
  for (const top of new Set(TOPS[sex])) if (want(top)) { const m = make(D, M, playerSpec(sex, b, top, "buzz"), { hair: null }), head = m.parts.filter(([k]) => k === "head" || k === "eye"); m.parts = m.parts.filter((p) => !head.includes(p)); await out(`${id}-${top}`, pack(await thin(m, [0]))); if (top === "tee") await out(id, box((await thin({ parts: head }, [0])).parts, {})); }
  if (want("hero")) { const m = make(D, M, playerSpec(sex, b, "hero", "buzz"), { hair: null, over: await costume(sex) }); m.parts = m.parts.filter(([k]) => k !== "head" && k !== "eye"); await out(`${id}-hero`, pack(await thin(m, [0]))); }
  const grow = async (style, over) => { const spec = playerSpec(sex, b, over, ""), B = shape(D, spec), g = geometries(D, B), h = hair(D, B, g.head, g.wear, { style, line: spec.look.line, ...spec.look, pale: new Color(hairOf(B.spec, {})).g > 0.08 }), t = await thin({ parts: [["hair", "", h]] }, [0]); await out(`${id}-${style}`, box(t.parts, { hair: { part: h.userData.part, brow: h.userData.brow } })); };
  for (const [i, style] of HAIR.entries()) if (WOMAN.has(i) === (sex === "f") && want(style)) await grow(style, "jacket"); // (over the widest garment: so it lies on every other)
  if (sex === "f" && want("plait")) await grow("plait", "hero");
}
