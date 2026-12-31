// What answers a push anywhere in the country, beside a measured street's own rows (measured/parked.js, loose.js): the
// vehicles at the kerb (live.js `parked`) and the shops' things of the model kit (systems/kit.js, world/knock.js THINGS).
// Each is a source for street.js: rows(x, y) → [[row, x, y]], stand(row): its body is made where it is drawn, body(row) →
// the mesh that moves, take/give: out of what draws it and back, gone(row): it left by itself, let(row): its body goes.
import { CONCRETE, meetRooted, trunk, tube } from "../drive/blow.js";
import { Object3D, Quaternion, Vector3 } from "../../../vendor/three/three.module.js";
import { getAsset } from "../assets.js";
import { BODY, TRAFFIC_KG, TWO_WHEELS, hullOf } from "../drive/crash.js";
import { VEHICLE_SPECS } from "../drive/specs.js";
import { KINDS } from "../drive/vehicle.js";
import { FRONT_BODY, frontDiscs } from "../world/place.js";
import { THINGS, pieces, pullOne, shatters } from "../world/knock.js";
import { bikeParts, boxed, hullParts, thingParts } from "./shapes.js";

/** Its body is gone: time brought it home (the row goes back too); struck anew or taken by somebody, it stays where it is. */
const back = (p) => { if (p.from && p.pose && !p.loose && !p.hand) [p.x, p.y, p.h] = p.from; p.from = null; };
const Y = new Vector3(0, 1, 0), Z = new Vector3(), dm = (v) => Math.round(v * 10), at = (kind, x, y, i = 0) => `${kind}|${dm(x)}|${dm(y)}|${i}`;
/** The points of an object's meshes in its own frame, every n-th one, `most` in all. */
function pointsOf(o, most = 3000) {
  const out = [], M = []; o.updateMatrixWorld(true); const inv = o.matrixWorld.clone().invert(); let n = 0;
  o.traverseVisible((m) => { const p = m.isMesh && m.geometry?.attributes.position; if (p) { M.push(m); n += p.count; } });
  const step = Math.max(1, Math.ceil(n / most)), v = new Vector3(), T = inv.clone(); let i = 0;
  for (const m of M) { const p = m.geometry.attributes.position; T.multiplyMatrices(inv, m.matrixWorld); for (; i < p.count; i += step) out.push(v.fromBufferAttribute(p, i).applyMatrix4(T).toArray()); i -= p.count; }
  return out;
}

/** A two-wheeler's parts from its points; a model without wheels that can be told: its box. */
const twoWheels = (P, K, lean) => { const s = bikeParts(P, { foot: K.stand_foot, lean, bar: K.bar_half, grip: K.grip }); return Number.isFinite(s.up) && s.parts.length >= 4 ? s : { parts: [{ box: [0.2, 0.45, 0.95], at: [0, 0.45, 0] }], up: 0 }; };

/** The vehicles at the kerb, drawn near the player (live.js drawParked). While the player rides, those that stand are the
 *  crash code's (drive/crash.js, with its dents); on foot, and once one was moved, they are bodies. put(row, source,
 *  kind, {parts, com, key, kg}, p, q, id): street.js. */
export function kerb(S, KIND, put, model) {
  /** The two-wheeler p on its way down: every end of it (one point in twenty left the lever out, and it stuck in the ground), the bars at their full width, the stand up. */
  const fallen = (p, o) => { const s = model(`fall ${p.visualId || p.kind}`, () => { let k = null; o.traverse((n) => { if (n.userData.folded) k = n; }); /* (its stand is up from now on: chars.js) */ const q = k?.quaternion.clone(); if (k) k.quaternion.copy(k.userData.folded); const P = pointsOf(o, 1e5); if (k) k.quaternion.copy(q); return { ...twoWheels(P, { stand_foot: null, bar_half: 0.45, grip: o.userData.anchors?.grip_l?.[1] }, 0), up: 0 }; }, true); s.com = [0, KIND.motorbike.com_height, -0.05]; return s; };
  const L = S.live, held = new Set(), lying = () => [...held].filter((p) => p.pose), by = (p) => lying().some((q) => Math.hypot(q.pose.position.x - p.x, q.pose.position.z + p.y) < 4), api = { // (by: something lies or falls beside it: it is a body for that, also while the player rides)
    rows: () => (L.car && !lying().length ? [] : L.parked.filter((p) => (!L.car || by(p)) && BODY[p.kind] && !KINDS[p.kind]?.watercraft && !p.loose && !p.hand && !S.phys?.loose.has(p) && L.drawn(p)).map((p) => [p, p.x, p.y])),
    stand(p) {
      const o = L.drawn(p), B = hullOf(p), two = TWO_WHEELS.has(p.kind), falls = two && p.loose, K = KIND[two ? "motorbike" : "vehicle"], kg = VEHICLE_SPECS[p.kind]?.mass || TRAFFIC_KG[p.kind] || 1200; let S1;
      if (two) { const lean = -o.rotation.z, alone = !L.parked.some((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 1.6); /* (in a row the mirrors are left out: they reach over the neighbour) */
        S1 = falls ? fallen(p, o) : model(`kerb ${p.visualId || p.kind} ${lean.toFixed(2)} ${alone}`, () => twoWheels(pointsOf(o), alone ? { ...K, bar_half: 0.55 } : K, lean)); if (!S1) return; S1.com = [0, K.com_height, -0.05]; }
      else S1 = { key: `kerb ${p.kind}`, parts: [{ box: [B[1] / 2, B[2] / 2, B[0] / 2], at: [0, B[2] / 2, 0] }], com: [0, B[2] * 0.4, 0], up: 0 }; // (its wheels and body as one box)
      if (put(p, api, K, { ...S1, kg }, [o.position.x, o.position.y + S1.up, o.position.z], o.quaternion.toArray(), at(p.kind, p.x, p.y))) { p.body = true; held.add(p); L.holdParked(); }
    },
    /** A standing one was pushed over: from here on it has the shape of one that falls (in a row its bars are kept short: they reach over the neighbour). */
    tipped(p) { const o = TWO_WHEELS.has(p.kind) && L.drawn(p); if (!o) return null; p.felled = true; return fallen(p, o); },
    kerb: true, body: () => new Object3D(), // (live.js draws the vehicle where this is)
    take() {}, moved(p, mesh) { p.pose = mesh; }, give(p) { back(p); p.pose = null; p.felled = false; },
    let(p) { if (!held.delete(p)) return; back(p); p.body = false; p.pose = null; p.felled = false; L.holdParked(); },
    /** One that was knocked over or out of the traffic is where its body has got to, for whoever asks its row (the next blow, the traffic, the player's vehicle): the row stayed where it was struck, up to 1.8 m off, and the player rode "into" what lay a metre further on. */
    follow(p, m) {
      if (!(p.felled || p.agent) || p.pose !== m) return; p.from ||= [p.x, p.y, p.h]; const f = Z.set(0, 0, 1).applyQuaternion(m.quaternion);
      p.x = m.position.x; p.y = -m.position.z; if (Math.hypot(f.x, f.z) > 0.3) p.h = Math.atan2(-f.z, f.x);
    },
    gone: (p, moved) => p.loose || !!p.hand || !L.parked.includes(p) || !moved && (!!L.car && !by(p) || !L.drawn(p)),
  };
  return api;
}

// what a thing of the kit is as a body (data/game/physics.json kinds); not here: posts (they are set in the ground) and the altars at a shop's door (nobody kicks those: they stay)
const AS = { stool_plastic: "stool", stools_set: "stool", table_plastic: "table", tra_da: "stall", sign_frame_v: "aboard", o_du_via_he: "parasol", pot_plant: "planter", pot_tall: "planter", planter_box: "planter", stall_cart: "stall", stall_banhmi: "stall", stall_coffee: "stall", stall_nuocmia: "stall", moto_park_scooter: "motorbike", moto_park_underbone: "motorbike" };
/** The things of the kit near the player. One that is made of several (a table with its stools, a stall and its goods) is as many bodies. */
export function kit(S, KIND, put, model, R, own = () => false) {
  const W = S.world, occ = W.space?.occ, things = new Map(), made = new Map();
  const shape = (T) => { // name → [{geometry, parts, com, share}]
    if (made.has(T.name)) return made.get(T.name);
    const g = getAsset(T.name)?.geometry; if (!g) return null;
    return model(`kit ${T.name}`, () => {
      const k = AS[T.name], list = k === "stool" || k === "table" || k === "stall" ? pieces(T.name, g, k === "stall" ? 0 : 8) : [{ geometry: g, share: 1 }], B = FRONT_BODY[T.name];
      const out = list.map((q) => { const p = q.geometry.attributes.position, P = Array.from({ length: p.count }, (_, i) => [p.getX(i), p.getY(i), p.getZ(i)]), b = boxed(P);
        if (k === "motorbike") return { ...q, ...twoWheels(P, KIND[k], 0), com: [0, KIND[k].com_height, -0.05], r: 0 };
        if (k === "parasol") return { ...q, up: 0, r: 0.3, ...thingParts({ kind: k, w: B[0], h: b.max[1], d: B[1] }) };
        return { ...q, up: 0, r: Math.min(1.2, Math.max(0.15, Math.max(b.max[0] - b.min[0], b.max[2] - b.min[2]) * 0.45)), at: [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2], parts: hullParts(P) }; });
      made.set(T.name, out); return { list: out };
    })?.list;
  };
  const q1 = new Quaternion();
  const back = (T, i) => { const m = T.mesh[i]; m.position.set(T.x, T.z, -T.y); m.quaternion.setFromAxisAngle(Y, T.yaw); W.scene.add(m); };
  /** Its ground is the shop's again, not its bodies'. */
  const cede = (T) => { occ?.take(T.x, T.y, 3, (k) => k === "kit-bodies").forEach((d) => { if (!T.held.some((h) => h[0] === d[0] && h[1] === d[1])) occ.add("kit-bodies", [d]); }); for (const d of T.held) occ?.add(d[3], [d]); T.held = []; };
  const api = {
    rows(x, y) {
      for (const T of things.values()) T.seen = false;
      for (const e of W.loosen({ x, y, h: 0, L: 2 * R, W: 2 * R }, 99, true)) if (AS[e.name] && !own(e)) { const id = at(e.name, e.x, e.y); let T = things.get(id); if (!T) things.set(id, (T = { ...e, id, got: null, away: new Set(), bodies: 0, held: [], rows: null })); T.seen = true; }
      const out = [];
      for (const [id, T] of things) { if (!T.seen && !T.got && !T.bodies) { things.delete(id); continue; } if (!T.rows) { if (!T.seen || Math.hypot(T.x - x, T.y - y) > R) continue; const n = shape(T); if (!n) continue; T.rows = n.map((_, i) => ({ T, i })); } if (T.seen || T.got) for (const q of T.rows) out.push([q, T.x, T.y]); }
      return out;
    },
    stand(q) {
      const { T, i } = q, s = made.get(T.name)[i], kind = AS[T.name], K = KIND[kind], kg = Math.max(0.3, THINGS[T.name].kg * s.share); q1.setFromAxisAngle(Y, T.yaw);
      if (!put(q, api, { ...K, reach: s.r || K.reach, mid: s.at }, { key: `kit ${T.name} ${i}`, parts: s.parts, com: s.com || null, kg }, [T.x, T.z + s.up, -T.y], q1.toArray(), `${T.id}.${i}`)) return;
      if (++T.bodies === T.rows.length) { const [w, l] = FRONT_BODY[T.name] || [0.6, 0.6], D = frontDiscs([T.name, T.x, T.y, T.yaw]); T.held = occ?.take(T.x, T.y, Math.max(w, l) / 2, (k, d) => k === "stalls" || k.startsWith("front:") && D.some((q) => Math.hypot(q[0] - d[0], q[1] - d[1]) < 0.06 && Math.abs(q[2] - d[2]) < 0.02)) || []; occ?.add("kit-bodies", T.held); } // (all its bodies stand: they hold its ground now, no wall; its own discs alone, not those of the parasol over it)
    },
    body(q) {
      const { T, i } = q; if (!T.got) {
        const got = pullOne(W, T.name, T.x, T.y); if (!got) return null;
        T.got = got; T.mesh = made.get(T.name).map((s) => { const m = got.mesh(s.geometry); m.name = "street-loose"; return m; }); T.mesh.forEach((_, k) => back(T, k));
      }
      T.away.add(i); return T.mesh[i];
    },
    take() {}, moved() {},
    /** It bursts at v m/s: out of the street for throwThing(), its body goes by gone(); else null. */
    shatter: ({ T }, v) => (!T.got && shatters(T.name, v) ? (cede(T), pullOne(W, T.name, T.x, T.y)) : null), // (its ground first: what is pulled takes that along)
    give({ T, i }) { T.away.delete(i); if (!T.got) return; if (T.away.size) back(T, i); else { for (const m of T.mesh) m.removeFromParent(); T.got.back(); T.got = T.mesh = null; } },
    let(q) { const { T } = q; if (T.bodies-- === T.rows.length) cede(T); },
    gone: ({ T }, moved) => !moved && !T.got && (!T.seen || !!W.isDown?.(T.name, T.x, T.y)),
  };
  return api;
}

/** What a post or a tree (spec) is to a blow: the thickness of a tree from its girth, of a post from its height: a sign, a lamp, a mast; Y: MPa at which steel stays bent. */
const rootedOf = (s, name, Y) => (s.k === "tree" ? trunk(2 * s.r, s.K.strength) : /pole|concrete/.test(name) ? CONCRETE : s.k === "stall" ? tube(0.114, 0.004, Y) : s.h < 3.2 ? tube(0.06, 0.003, Y) : s.h < 5 ? tube(0.09, 0.003, Y) : s.h < 10 ? tube(0.168, 0.004, Y) : tube(0.22, 0.006, Y));
/** What a street tile or a square's rows of trees hold (world.js fixtures): "thing"s are bodies as soon as the player is near; what
 *  is rooted (trunks, posts) stands as it is until a blow is harder than it holds (meet()): then it is a body until it is up again. */
export function fixtures(S, KIND, put, model, R) {
  const W = S.world, L = new Map(), Q = new Quaternion(); let list = [];
  const kindOf = (o) => (o.cls === "trunk" ? "tree" : o.cls === "post" ? "post" : "stall");
  const spec = (o) => { // its box as parts, its weight
    const b = o.size(), [p, q, s] = o.stands(), k = kindOf(o), K = KIND[k], w = (b.max.x - b.min.x) * s.x, h = b.max.y * s.y, d = (b.max.z - b.min.z) * s.z, r = Math.max(0.04, Math.min(o.r * 0.8, h * (K.slim || 0.01)));
    const S1 = k === "stall" ? { parts: [{ box: [Math.max(0.05, w / 2), Math.max(0.05, h / 2), Math.max(0.05, d / 2)], at: [((b.min.x + b.max.x) / 2) * s.x, h / 2, ((b.min.z + b.max.z) / 2) * s.z] }], com: [0, h * 0.35, 0], kg: o.kg || Math.min(300, Math.max(2, w * h * d * K.bulk)) }
      : k === "post" ? { parts: [{ rod: [Math.max(0.05, h / 2 - r), r], at: [0, h / 2, 0] }], com: [0, h * 0.45, 0], kg: o.kg || Math.max(5, h * K.per_m) }
        : { parts: [{ rod: [h * 0.4 - r, r], at: [0, h * 0.4, 0] }, { box: [Math.min(w * 0.3, h * 0.25), h * 0.18, Math.min(d * 0.3, h * 0.25)], at: [0, h * 0.72, 0] }], com: [0, h * 0.45, 0], kg: Math.max(10, Math.PI * r * r * h * K.density * 1.6) }; // (the crown: its boughs, not its leaves)
    return { ...S1, k, K, h, r, p, q, key: `fix ${o.name} ${s.y.toFixed(2)}`, reach: k === "stall" ? Math.max(w, d) / 2 : r };
  };
  const api = {
    rows(x, y) {
      list = W.fixtures(x, y, R); const seen = new Set(); for (const o of list) { seen.add(o.key); let q = L.get(o.key); if (!q || !q.o.alive()) L.set(o.key, (q = { o: o.make(o), body: false })); }
      const out = []; for (const [k, q] of L) { if (!seen.has(k) && !q.body) { L.delete(k); continue; } if (q.o.cls === "thing" || q.o.down) out.push([q, q.o.x, q.o.y]); } return out;
    },
    stand(q) {
      const o = q.o, s = spec(o); if (!s.K) return; if (put(q, api, { ...s.K, reach: s.reach, tall: o.cls === "thing" ? 0 : s.h }, { key: s.key, parts: s.parts, com: s.com, kg: s.kg }, s.p.toArray(), Q.copy(s.q).toArray(), at(o.cls, o.x, o.y))) { q.body = true; o.hold(true); }
    },
    body(q) { const g = new Object3D(); g.add(q.o.lift()); return g; }, take() {}, moved() {},
    give(q) { q.o.back(); q.calm = 99; }, let(q) { if (!q.body) return; q.body = false; q.bent = 0; if (!q.o.alive()) q.o.back(); /* (its street tile left while it lay there: the mesh of its own goes too) */ q.o.hold(false); q.o.rise(); },
    gone: (q, moved) => !q.o.alive() || !moved && q.o.cls !== "thing" && (q.calm = (q.calm || 0) + 1) > 12, // (up again, or never down: rooted as before)
    /** A blow of a = {kind, m} at v m/s at (x, y) on the rooted thing there, by what it holds (drive/blow.js): → {q, own, keeps, bend, down} or null.
     *  bend: it leans so far now (rad), a bent one bends on; down: a body of its own. */
    meet(x, y, a, v) {
      let best = null, bd = 1.1; for (const [, q] of L) { if (q.o.cls === "thing" || q.body && !q.bent || !q.o.alive()) continue; const d = Math.hypot(q.o.x - x, q.o.y - y); if (d < bd) { bd = d; best = q; } } if (!best) return null;
      const r = meetRooted(a, { ...rootedOf(spec(best.o), best.o.name, KIND.post.yield), kept: !!W.kept?.(best.o.x, best.o.y) }, v), bend = Math.max(r.bend, best.bent ? Math.min(Math.PI / 2, best.bent + r.bend) : 0), down = r.down || bend > Math.PI / 3; if (!bend) return { ...r, q: best };
      best.calm = 0; if (down) best.o.fell(); if (best.body) { if (down) best.o.hold(true); } else { api.stand(best); if (!down) best.o.hold(false); } /* (bent, it holds its ground as before) */ best.bent = down ? 0 : bend; return { ...r, bend, down, q: best };
    },
    /** The rooted things within R of (x, y): [[x, y, q]]. */
    near: (x, y, R) => [...L.values()].filter((q) => q.o.cls !== "thing" && (!q.body || q.bent) && q.o.alive() && Math.hypot(q.o.x - x, q.o.y - y) < R).map((q) => [q.o.x, q.o.y, q]),
  };
  return api;
}
