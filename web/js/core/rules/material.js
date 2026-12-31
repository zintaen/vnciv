// core/rules/material.js: what a thing is made of decides how a blow marks it and what may pass through it. Pure; the figures
// are data/game/physics.json materials ({state, fails, thick, holds, through}, as numbers). Which KINDS of entity stop one another is
// solid.js: its table comes first, a material only tells the ways of passing apart where that table lets something pass.
import { between } from "./solid.js";

/** The ways of failing, and whether the mark stays short of being through. */
const STAYS = { shatters: 1, dents: 1, splinters: 1, crumbles: 1, yields: 1, "springs back": 0, splashes: 0, disperses: 0 };
export const WAYS = Object.keys(STAYS);
/** Twice as thick holds three times as much: 20 and 60 kJ/m² for walls of one and of two bricks (docs/DAMAGE.md). */
const thicker = (M, t) => (t / M.thick) ** Math.log2(3);
/** J that 1 m² of M, t m thick, takes until it is through (Infinity: never). */
export const through = (M, t = M.thick) => (M.through == null ? Infinity : M.through * thicker(M, t));
/** A blow of J on A m² of material M, t m thick → {way, degree: 0 no mark … 1 through, or as flat as it gets, stays: how much of that is still there after}. */
export function fail(M, J, A, t = M.thick) {
  const e = J / A, a = (M.holds || 0) * thicker(M, t), b = through(M, t), degree = b === Infinity || !(e > a) ? 0 : Math.min(1, (e - a) / (b - a));
  return { way: M.fails, degree, stays: STAYS[M.fails] || (M.state === "solid" || M.state === "soft") && degree === 1 ? degree : 0 };
}

const STATES = ["solid", "soft", "granular", "liquid", "gas"], PASS = ["blocks", "bends", "sinks", "drags", "swirls"];
/** What two states do to each other; the one that gives way more decides: "blocks", "bends" aside, "sinks" in partly, passes with drag and
 *  lift ("drags"), passes and "swirls". A name nobody knows blocks. */
export const passes = (a, b) => PASS[Math.max(STATES.indexOf(a), STATES.indexOf(b), 0)];
/** The same for two entities of classes a, b (solid.js) made of states sa, sb: what is stopped or pushed there stays so whatever it is made of. */
export function meets(a, b, sa, sb) { const w = between(a, b), p = passes(sa, sb); return (w === "free" || w === "bends") && p !== "blocks" ? p : w; }
/** A puff of smoke, a drop or a splinter at (x, y) on its way by (dx, dy), where shut(x, y) is solid: what is left of the way, [dx, dy], along the wall. One that is inside already goes on. */
export function skirt(x, y, dx, dy, shut) {
  if (!shut(x + dx, y + dy) || shut(x, y)) return [dx, dy];
  return !shut(x + dx, y) ? [dx, 0] : !shut(x, y + dy) ? [0, dy] : [0, 0];
}
