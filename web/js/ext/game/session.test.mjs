// node web/js/ext/game/session.test.mjs — the session's shell on a page that is not there (every element a stub): an error in a
// frame or in one feature never ends the loop, a load that fails says so on /travel, keys let go are let go, Esc on /travel.
import assert from "node:assert/strict";
import { registered } from "./registry.js";

let drop; const net = new Promise((_, no) => { drop = no; }), said = [], on = {}; console.error = (...a) => said.push(a[0]); console.warn = () => {};
const el = () => { const kids = {}, e = { hidden: false, style: { setProperty() {} }, dataset: {}, children: [], classList: { add() {}, remove() {}, toggle() {} }, className: "", textContent: "",
  setAttribute() {}, getAttribute: () => "", appendChild() {}, append() {}, replaceWith() {}, remove() {}, focus() {}, addEventListener() {}, closest: () => null, getContext: () => ({ getExtension() {} }), querySelectorAll: () => [], querySelector: (s) => (kids[s] ||= el()) }; return e; };
Object.assign(globalThis, { document: { createElement: el, body: el(), head: el(), documentElement: el(), baseURI: "http://x/", hidden: false, addEventListener() {}, removeEventListener() {}, getElementById: () => null, querySelector: () => null }, window: globalThis, innerWidth: 9, innerHeight: 9,
  addEventListener: (k, f) => (on[k] ||= []).push(f), removeEventListener() {}, requestAnimationFrame: () => 7, cancelAnimationFrame() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
  location: { hash: "#game=hn", search: "", pathname: "/travel", hostname: "x", href: "http://x/travel" }, history: { replaceState() {} }, fetch: () => net });
const M = await import("./mode.js");

const going = M.open({ data: { states: [] } }, { standalone: true }); while (!globalThis.__game?.onKey) await new Promise((ok) => setTimeout(ok, 5));
const S = globalThis.__game, load = S.$(".gm-loading"), upd = S.update;

// the loop: whatever throws, the next frame is asked for, and it is said once
S.world = {}; S.looked = true; S.entering = false; S.panel(false); S.$(".gm-dialog").hidden = true; said.length = 0;
let drawn = 0; S.update = () => { throw new Error("a system"); }; S.render = () => drawn++;
for (let i = 1; i < 4; i++) { S.raf = 0; S.frame(i * 100); assert.equal(S.raf, 7, "the next frame"); }
assert.equal(drawn, 3); assert.deepEqual(said, ["game: update"]);
// one feature's error is its own
const F = registered("feature"), seen = [], bad = { id: "bad", frame() { throw new Error("mine"); }, act() { throw new Error("mine"); } }, good = { id: "good", frame: () => seen.push(1), act: () => "done" }, all = F.splice(0);
F.push(bad, good); S.hooks("frame", 0.1); assert.deepEqual([seen.length, S.answer("act", "none")], [1, "done"]); F.splice(0, 2, ...all);

// keys: a listener on the window, as the page has it
S.answer = () => undefined;
const target = (tag) => ({ closest: (q) => (tag && q.includes(tag) ? {} : null) });
const key = (type, k, tag = null, more = {}) => S.onKey({ type, key: k, target: target(tag), stopPropagation() {}, preventDefault() {}, ...more });
for (const tag of ["button", "input"]) { key("keydown", "w"); assert.ok(S.keys.has("f")); key("keyup", "w", tag); assert.equal(S.keys.size, 0, `let go while the focus is in a ${tag}: he stands`); }
key("keydown", "w", "input"); key("keydown", "w", "button"); assert.equal(S.keys.size, 0, "written, not walked");
key("keydown", "w"); key("keydown", "Meta", null, { metaKey: true }); key("keydown", "s", null, { metaKey: true }); key("keyup", "Meta"); assert.equal(S.keys.size, 0, "after a shortcut nothing is held");
// Esc on /travel (no atlas under it): the menu, and again: closed
load.hidden = true; S.renderTab = () => {}; S.$(".gm-srclist").hidden = true; assert.equal(S.panelOpen(), false);
key("keydown", "Escape"); assert.ok(S.panelOpen()); key("keydown", "Escape"); assert.ok(!S.panelOpen() && M.isOpen());
// its creation: what is written stays when Esc is pressed, the loading screen under it or not; never out of the game
load.hidden = false; S.$(".gm-dialog").hidden = false; S.mustCreate = true; key("keydown", "Escape", "input"); assert.ok(M.isOpen() && !S.$(".gm-dialog").hidden);
// a load that fails is thrown to app/fresh.js, which says it and offers another try; the page goes nowhere
let went = 0; location.assign = () => went++; S.world = null; drop(new Error("offline")); await assert.rejects(going); assert.ok(!M.isOpen() && !went);
console.log("session ok"); process.exit(0);
