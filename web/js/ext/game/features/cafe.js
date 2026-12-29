// Sitting down at a pavement café: E on a free stool, a short menu, somebody brings it, one eats or drinks, E (or any
// step) stands up again. Places and menu: data/game/cafe.json. Costs nothing. The stool stays a thing of the street
// (measured/loose.js): while someone sits on it, it stands fast as under every guest; before and after, it obeys physics/.
import { t } from "../../../i18n.js";
import { esc } from "../../../format.js";
import { register } from "../registry.js";
import { keyOf } from "../keys.js";
import { HOLD } from "../pose.js";
import { BoxGeometry, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from "../../../vendor/three/three.module.js";

let D = null, asked = false;
const data = () => { if (!asked) { asked = true; fetch(new URL("data/game/cafe.json", document.baseURI)).then((r) => r.json()).then((d) => { D = d; }, (e) => { asked = false; console.warn("cafe:", e); }); } return D; };
const WAITER = "cafe-waiter", GO = 1.15; // m/s

/** The place (x, y) belongs to, or null: within 2.2 m of its row of tables. */
export function placeAt(places, st, x, y) {
  for (const p of places) {
    if (p.street !== st?.doc?.id) continue; const [ax, ay] = st.f.at(p.a[0], p.o), [bx, by] = st.f.at(p.a[1], p.o), L = Math.hypot(bx - ax, by - ay) || 1, u = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L / L));
    if (Math.hypot(ax + (bx - ax) * u - x, ay + (by - ay) * u - y) < 2.2) return p;
  }
  return null;
}
/** Where one gets up to: where one came from, else the nearest free ground round the stool. */
export function outOf(x, y, from, free) {
  if (from && free(...from)) return from;
  for (let r = 0.6; r < 3; r += 0.2) for (let k = 0; k < 16; k++) { const p = [x + Math.cos(k * 0.3927) * r, y + Math.sin(k * 0.3927) * r]; if (free(...p)) return p; }
  return from || [x, y];
}

const loose = (S) => S.world?.measured?.loose, lies = (S, q) => !!S.phys?.bikes?.get(q)?.moved;
const free = (S) => (x, y) => !S.world.solid(x, y, 0.3) && !(loose(S)?.rows() || []).some((q) => (q.kind === "stool" || q.kind === "table") && Math.hypot(q.x - x, q.y - y) < (q.kind === "table" ? 0.5 : 0.36)) && ![...(S.phys?.bikes?.values() || [])].some((b) => b.moved && Math.hypot(b.h.p[0] - x, b.h.p[2] + y) < (b.K.reach || 0.7) + 0.3);

/** The nearest free stool within reach → {q, table, place, d}, or null. */
function stoolNear(S) {
  const L = loose(S); if (!L || !S.livingData || !S.C?.measured && !S.world.measured) return null; if (!data()) return null;
  let best = null; const rows = L.rows();
  for (const q of rows) { if (q.kind !== "stool" || q.sat) continue; const d = Math.hypot(q.x - S.px, q.y - S.py); if (d > D.reach.v || (best && d >= best.d) || lies(S, q)) continue; const table = rows.find((e) => e.id === table_(q.id)), place = table && !lies(S, table) && placeAt(D.places, q.owner, q.x, q.y); if (place) best = { q, table, place, d }; }
  return best;
}

function sit(S, { q, table, place }) {
  if (S.cafe) stand(S); clear(S);
  const yaw = Math.atan2(table.x - q.x, table.y - q.y);
  S.cafe = { q, table, menu: D.menus[place.menu], from: [S.px, S.py], item: null, t: 0, phase: "menu" };
  q.sat = true; loose(S).onDrop?.([q]); // (a stool with somebody on it: no body of its own, physics/street.js)
  S.px = q.x; S.py = q.y; S.vel[0] = S.vel[1] = 0; S.ph = S.face = yaw; S.near = null; S.checkNear(0); menu(S);
}
function menu(S) {
  const c = S.cafe, d = S.dialog(`<h2>${esc(t("What would you like?"))}</h2>${c.menu.items.map((m) => `<div class="gm-srow"><span><b>${esc(t(m.name))}</b></span><button type="button" class="gm-btn gm-primary" data-order="${esc(m.id)}">${esc(t("Order"))}</button></div>`).join("")}
    ${c.menu.inferred ? `<p class="gm-muted">${esc(t("What pavement cafés usually serve, not this shop's own list. Free in the game."))}</p>` : ""}<div class="gm-row"><button type="button" class="gm-btn" data-act="close-dialog">${esc(t("Just sit"))}</button></div>`);
  d.querySelectorAll("[data-order]").forEach((b) => b.addEventListener("click", () => { order(S, b.dataset.order); S.closeDialog(); }));
}
export function order(S, id) {
  const c = S.cafe, item = c?.menu.items.find((m) => m.id === id); if (!item || c.phase === "bring") return false;
  const way = wayIn(S, c); Object.assign(c, { item, phase: "bring", t: 0, way, at0: D.wait.v[0] + Math.random() * (D.wait.v[1] - D.wait.v[0]) }); return true;
}
/** The way in between the tables, from the table out: [[x, y], …], its first point beside the table; it ends out of sight if it can, 4 to 10 m off. free(x, y); seen(x, y). */
export function wayOut(tx, ty, free, seen, guest) {
  const G = 0.35, at = (k) => { const [i, j] = k.split(","); return [tx + i * G, ty + j * G]; }, from = new Map(), Q = []; let end = null, far = 0;
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const d = Math.hypot(i, j) * G, x = tx + i * G, y = ty + j * G; if (d >= 0.7 && d < 1 && Math.hypot(x - guest[0], y - guest[1]) > 0.6 && free(x, y)) { from.set(`${i},${j}`, null); Q.push(`${i},${j}`); } }
  for (let n = 0; n < Q.length; n++) {
    const k = Q[n], [x, y] = at(k), d = Math.hypot(x - tx, y - ty), [i, j] = k.split(",").map(Number); if (d > far) { far = d; end = k; } if (d > 4 && !seen(x, y)) { end = k; break; }
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const e = `${i + a},${j + b}`, p = at(e); if (from.has(e) || Math.hypot(p[0] - tx, p[1] - ty) > 10 || Math.hypot(p[0] - tx, p[1] - ty) < 0.7 || !free(...p)) continue; from.set(e, k); Q.push(e); }
  }
  if (!end || far < 1.5) return null; const P = []; for (let k = end; k; k = from.get(k)) P.unshift(at(k));
  const open = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let d = 0; d < L; d += 0.15) if (!free(a[0] + ((b[0] - a[0]) * d) / L, a[1] + ((b[1] - a[1]) * d) / L)) return false; return true; };
  const out = [P[0]]; for (let i = 0; i < P.length - 1;) { let j = P.length - 1; while (j > i + 1 && !open(P[i], P[j])) j--; out.push(P[j]); i = j; } return out; // (straight wherever it can be)
}
/** Along a way: L m from its start → [x, y, the unit vector outwards]. */
export function along(P, L) { for (let i = 1; ; i++) { const [a, b] = [P[i - 1], P[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9, e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; if (L <= l || i === P.length - 1) { const k = Math.min(L, l); return [a[0] + e[0] * k, a[1] + e[1] * k, ...e]; } L -= l; } }
function wayIn(S, c) {
  const C = S.world.camera, P = C.position.clone(), R = loose(S).rows().filter((q) => (q.kind === "stool" || q.kind === "table") && Math.hypot(q.x - c.table.x, q.y - c.table.y) < 11), ok = new Map(); C.updateMatrixWorld();
  const clear = (x, y) => !S.world.solid(x, y, 0.25) && !R.some((q) => Math.hypot(q.x - x, q.y - y) < (q.kind === "table" ? 0.5 : q.sat ? 0.48 : 0.36)), free = (x, y) => { const k = Math.round(x * 20) * 1e5 + Math.round(y * 20); if (!ok.has(k)) ok.set(k, clear(x, y)); return ok.get(k); };
  const seen = (x, y) => { P.set(x, S.world.surface(x, y) + 1, -y).project(C); return P.z < 1 && Math.abs(P.x) < 1.1 && Math.abs(P.y) < 1.6; };
  const way = wayOut(c.table.x, c.table.y, free, seen, [c.q.x, c.q.y]); return way && { P: way, L: way.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - way[i][0], p[1] - way[i][1]), 0) };
}
// --- what stands on the tables: one set of parts for the player's glass and for every guest's -----------------------------
// A tall glass of the pavement cafés: 7.4 cm wide, 13 cm high, ice above the drink; under a coffee a saucer.
let G = null;
const parts = () => (G ||= {
  shell: [new CylinderGeometry(0.037, 0.03, 0.13, 20, 1, true).translate(0, 0.065, 0), { color: "#e6f2f4", transparent: true, opacity: 0.2, roughness: 0.06, side: DoubleSide, depthWrite: false }],
  rim: [new TorusGeometry(0.0365, 0.0014, 6, 24).rotateX(Math.PI / 2).translate(0, 0.13, 0), { color: "#f4fbfc", roughness: 0.1 }],
  base: [new CylinderGeometry(0.0295, 0.0295, 0.008, 20).translate(0, 0.004, 0), { color: "#cfe0e2", roughness: 0.1 }],
  drink: [new CylinderGeometry(0.0345, 0.029, 1, 20).translate(0, 0.5, 0), { roughness: 0.5 }], // (1 m high: scaled to how full it is)
  ice: [new BoxGeometry(0.021, 0.021, 0.021), { color: "#f3fafc", transparent: true, opacity: 0.72, roughness: 0.08 }],
  plate: [new CylinderGeometry(0.062, 0.04, 0.011, 28).translate(0, 0.0055, 0), { color: "#f1efe8", roughness: 0.25 }],
  loaf: [new SphereGeometry(1, 18, 10), { roughness: 0.75 }],
});
const FULL = 0.098, ICE = [[-0.012, 0.004, 0.008, 0.4], [0.013, 0.009, -0.004, 1.1], [0.001, 0.002, -0.016, 2.0], [0.004, 0.016, 0.013, 2.7]];
/** A drink's or a loaf's parts: [part, x, y, z, scale [x, y, z], turn about y, colour?]; full: 1 → 0. */
export function served(item, full = 1) {
  if (item.loaf) return full > 0.02 ? [["loaf", 0, 0.032, 0, [0.036, 0.032, 0.04 + 0.075 * full], 0, item.loaf]] : [];
  const y0 = item.plate ? 0.008 : 0, h = 0.008 + FULL * full, out = [["shell", 0, y0, 0], ["rim", 0, y0, 0], ["base", 0, y0, 0], ["drink", 0, y0 + 0.008, 0, [1, Math.max(0.004, h - 0.008), 1], 0, item.glass]];
  if (item.milk && full > 0.25) out.push(["drink", 0, y0 + 0.0082, 0, [1.004, 0.024, 1.004], 0, item.milk]); // (the condensed milk lies at the bottom)
  for (const [x, y, z, a] of ICE) out.push(["ice", x, y0 + Math.max(0.02, h + y - 0.004), z, null, a]);
  if (item.plate) out.push(["plate", 0, 0, 0]); return out;
}
const mats = new Map(), M = (k, col) => { const id = k + (col || ""); if (!mats.has(id)) mats.set(id, new MeshStandardMaterial({ ...parts()[k][1], ...(col ? { color: col } : {}) })); return mats.get(id); };
const T = new Matrix4(), Q = new Quaternion(), UP = new Vector3(0, 1, 0), V = new Vector3(), ONE = new Vector3(1, 1, 1), SC = new Vector3();
const lay = ([, x, y, z, k, a]) => T.compose(V.set(x, y, z), Q.setFromAxisAngle(UP, a || 0), k ? SC.fromArray(k) : ONE);
/** The player's: a group of its own, filled anew as it empties. */
function thing(item, full = 1) { const g = new Group(); fill(g, item, full); return g; }
function fill(g, item, full) { g.clear(); g.userData.full = full; for (const p of served(item, full)) { const m = new Mesh(parts()[p[0]][0], M(p[0], p[6])); lay(p).decompose(m.position, m.quaternion, m.scale); m.castShadow = !m.material.transparent; m.receiveShadow = true; g.add(m); } }
// every guest has a glass before them (one draw call a part): not while their table lies on the ground
const table_ = (id) => id.replace("stool", "table").replace(/\|\d+$/, "");
function guests(S) {
  const L = loose(S), W = S.world; if (S.cafeGuests && S.cafeGuests.world !== W) S.cafeGuests = null; /* (those went with their city: it was held for ever) */ if (!L || !D) return; const rows = L.rows(), by = new Map(rows.filter((q) => q.kind === "table").map((q) => [q.id, q])), on = rows.filter((q) => q.sat && q !== S.cafe?.q && Math.hypot(q.x - S.px, q.y - S.py) < 45 && by.has(table_(q.id)) && !lies(S, by.get(table_(q.id))));
  const sig = on.map((q) => q.id).join(); let I = S.cafeGuests; if (I && I.sig === sig && I.world === W) return; for (const m of I?.list || []) { m.removeFromParent(); m.dispose(); } I = S.cafeGuests = { sig, world: W, list: [] };
  const menu = D.menus.pavement.items.filter((m) => m.glass), all = new Map(), at = new Matrix4();
  for (const q of on) { const b = by.get(table_(q.id)), k = 0.2 / 0.7, n = [...q.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 9973, 7); at.makeRotationY(n).setPosition(b.x + (q.x - b.x) * k, b.z + b.h, -(b.y + (q.y - b.y) * k)); for (const p of served(menu[n % menu.length], 0.35 + (n % 7) / 10)) { const key = p[0] + (p[6] || ""); (all.get(key) || all.set(key, { p, list: [] }).get(key)).list.push(at.clone().multiply(lay(p))); } }
  for (const { p, list } of all.values()) { const m = new InstancedMesh(parts()[p[0]][0], M(p[0], p[6]), list.length); list.forEach((t, i) => m.setMatrixAt(i, t)); m.computeBoundingSphere(); m.castShadow = !m.material.transparent; m.receiveShadow = true; m.name = "cafe-guests"; W.scene.add(m); I.list.push(m); }
}
/** One sip of SIP s: → {w: the hand's hold, up: 0 on the table … 1 at the mouth, tilt, has: the glass is in the hand}. */
export const SIP = 6;
export function sip(t) { const s = (a, b) => { const k = Math.max(0, Math.min(1, (t - a) / (b - a))); return k * k * (3 - 2 * k); }; return { w: s(0, 0.8) - s(4.6, 5.4), up: s(1, 2.1) - s(3.4, 4.4), tilt: 0.75 * (s(2, 2.5) - s(3.1, 3.6)), has: t > 0.85 && t < 4.55 }; }
function clear(S) { const c = S.cafeLeft; S.cafeLeft = null; c?.mesh?.removeFromParent(); c?.tea?.removeFromParent(); c?.plate?.removeFromParent(); S.live?.removeDynamicNpc?.(WAITER); }
/** Up again: never a way to be held on the stool. */
export function stand(S) {
  const c = S.cafe; if (!c) return; S.cafe = null; c.q.sat = false; S.cafeLeft = c;
  if (S.livingData) Object.assign(S.livingData, { eatStool: false, eatLeftMs: 0, eatUntil: 0 });
  if (S.world && !S.live?.car) { const p = outOf(S.px, S.py, c.from, free(S)); S.px = p[0]; S.py = p[1]; S.vel[0] = S.vel[1] = 0; }
  if (S.world) { S.near = null; S.checkNear(0); }
}
const down = (S) => /knockdown|getup|ko/.test(S.livingData?.vitals?.state) || !!S.livingData?.playerRagdoll;

let guestT = 0;
function frame(S, dt) {
  if (dt > 0 && (guestT -= dt) < 0) { guestT = 0.5; if (S.C?.measured || S.world?.measured) { data(); guests(S); } }
  const c = S.cafe || S.cafeLeft; if (!c || !(dt > 0)) return; const seated = c === S.cafe, d = S.livingData, W = S.world;
  if (seated && (S.live?.car || down(S) || !d || Math.hypot(S.px - c.q.x, S.py - c.q.y) > 0.5 || !loose(S)?.rows().includes(c.q))) return down(S) || S.live?.car || Math.hypot(S.px - c.q.x, S.py - c.q.y) > 0.5 ? away(S) : stand(S); // (knocked off, driven or sent away, or the row was taken in)
  if (seated) Object.assign(d, { eatStool: true, eatLeftMs: 1000, eatUntil: Date.now() + 1000, eatGesture: "rest" });
  c.t += dt; const { table } = c, u = [(c.q.x - table.x) / 0.7, (c.q.y - table.y) / 0.7], on = (a, b) => [table.x + u[0] * a - u[1] * b, table.z + table.h, -(table.y + u[1] * a + u[0] * b)], top = on(0.15, 0.09).map((v, i) => (i === 1 && c.item?.plate ? v + 0.008 : v)), side = on(0.07, -0.14); // (to his right; the iced tea to his left)
  if (c.phase === "bring") {
    const w = c.way; if (!c.mesh) W.scene.add(c.mesh = thing(c.cup = { ...c.item, plate: false })); c.mesh.visible = !!w;
    if (w) { // from there to the table, starting so that the wait is what the data says (a long way takes longer)
      const go = Math.max(0, c.t - Math.max(0, c.at0 - w.L / GO)), L = Math.max(0, w.L - go * GO), [x, y, e, n] = along(w.P, L), yaw = L > 0 ? Math.atan2(-e, -n) : Math.atan2(table.x - x, table.y - y); person(S, x, y, yaw, L > 0 && go > 0 ? GO : 0, "carry");
      c.mesh.position.set(x + Math.sin(yaw) * 0.34, W.surface(x, y) + 1.0, -(y + Math.cos(yaw) * 0.34)); if (L > 0) return; if ((c.served = (c.served || 0) + dt) < 0.6) return;
    } else if (c.t < c.at0) return;
    c.mesh.visible = true; c.mesh.position.set(...top); if (c.item.plate) { W.scene.add(c.plate = new Mesh(parts().plate[0], M("plate"))); c.plate.receiveShadow = true; c.plate.position.set(...on(0.15, 0.09)); } if (c.item.tea) { W.scene.add(c.tea = thing({ glass: c.item.tea }, 0.9)); c.tea.position.set(...side); } c.phase = "have"; c.t = 0; c.left = 0;
  }
  if (c.phase === "have" || c.phase === "done" || c.phase === "left") {
    const w = c.way; if (w && c.left != null) { c.left += dt; const L = Math.min(w.L, Math.max(0, c.left - 0.5) * GO), [x, y, e, n] = along(w.P, L); person(S, x, y, Math.atan2(e, n), c.left > 0.5 && L < w.L ? GO : 0, null); if (L >= w.L) { S.live?.removeDynamicNpc?.(WAITER); c.left = null; } }
    if (lies(S, table) || Math.hypot(S.px - table.x, S.py - table.y) > 25) { c.mesh.removeFromParent(); c.tea?.removeFromParent(); c.plate?.removeFromParent(); c.hold = null; if (!seated) clear(S); return; }
  }
  if (c.phase !== "have") return; const k = c.t - 1, q = Math.min(1, c.t / D.enjoy.v), full = 1 - q;
  if (Math.abs((c.mesh.userData.full ?? 1) - full) > 0.02) fill(c.mesh, c.cup, full);
  if (!seated || q >= 1) { c.hold = null; c.mesh.quaternion.identity(); c.mesh.position.set(...top); if (q >= 1) c.phase = "done"; else c.phase = "left"; return; }
  const n = sip(k < 0 ? 0 : k % SIP), hand = S.me?.getObjectByName("hand_R"), head = S.me?.getObjectByName("head"); if (!hand || !head) return void c.mesh.position.set(...top);
  // his mouth: before and above the head's joint; the glass goes there and back in his hand
  const f = [Math.sin(S.ph), -Math.cos(S.ph)], H = head.getWorldPosition(V), half = c.item.loaf ? 0.03 : 0.075, mouth = [H.x + f[0] * 0.15, H.y - 0.005, H.z + f[1] * 0.15], rest = [top[0], top[1] + half, top[2]], arc = Math.sin(Math.PI * n.up) * 0.03;
  c.hold = { w: n.w, tilt: n.tilt, p: rest.map((v, i) => v + (mouth[i] - v) * n.up + (i === 1 ? arc : 0)) };
  if (n.has && k >= 0) { // it is where the hand is
    hand.getWorldQuaternion(Q); const p = hand.getWorldPosition(new Vector3()), a = new Vector3(HOLD[0], -HOLD[1], 0).applyQuaternion(Q), up = new Vector3(0, 0, 1).applyQuaternion(Q); c.mesh.quaternion.setFromUnitVectors(UP, up); c.mesh.position.copy(p).add(a).addScaledVector(up, -half);
  } else { c.mesh.quaternion.identity(); c.mesh.position.set(...top); }
}
const person = (S, x, y, yaw, speed, act) => S.live?.upsertDynamicNpc?.(WAITER, { char: "barista_waiter", x, y, yaw: Math.PI - yaw, speed, living: act ? { npcAction: act } : null });
/** Thrown off the stool or carried elsewhere: the seat is free, nobody is moved. */
function away(S) { const c = S.cafe; S.cafe = null; if (!c) return; c.q.sat = false; S.cafeLeft = c; if (S.livingData) Object.assign(S.livingData, { eatStool: false, eatLeftMs: 0, eatUntil: 0 }); }

const gone = (S) => { if (S.cafe) away(S); clear(S); for (const m of S.cafeGuests?.list || []) { m.removeFromParent(); m.dispose(); } S.cafeGuests = null; };
register("feature", {
  id: "cafe", order: 4, // (before the jump's)
  key: (S, k) => { if (S.cafe && k === keyOf("jump")) { stand(S); return true; } },
  move: (S, dt, s) => { if (!S.cafe) return; if (s) return void stand(S); return S.world.surface(S.px, S.py); },
  frame, exit: gone, lost: gone,
});
register("feature", {
  id: "cafe-near", order: 95, // (after living.js: on the stool E gets up and nothing else)
  near: (S, best) => {
    if (S.cafe) return { kind: "cafe", prompt: t("Stand up"), use: () => stand(S) };
    if (S.live?.car || S.air || down(S)) return best;
    const n = stoolNear(S); if (!n || (best && !(best.x != null && Math.hypot(best.x - S.px, best.y - S.py) > n.d))) return best;
    return { kind: "cafe", prompt: t("Sit down"), use: () => { const m = stoolNear(S); if (m) sit(S, m); } };
  },
});
