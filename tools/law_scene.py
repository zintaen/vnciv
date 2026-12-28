"""Counts, in the role-play itself, the breaches tools/law_count.mjs cannot see: parked vehicles, people on foot, helmets,
lamps, animals, level crossings, boats. (data/law/traffic.json has each rule's words.)

    uv run --no-project --with playwright==1.66.0 python tools/law_scene.py [--min 5] [--hour 10,22] [--base URL] [scene …]

--hour takes hours of the day and the word train: from 2 min before the first train crosses a street there, beside that crossing.
Each place is played for --min minutes of game time per hour of the day, no frame drawn between, and looked at every second.
Prints per place what was looked at and each breach once (rule, who, place, time). Goal 0. exit 1 when there is one.
"""
import argparse
import json
import sys

from playwright.sync_api import sync_playwright

PLACES = "hcm hn dn hue da-lat can-tho hai-phong buon-ma-thuot ha-long lao-cai".split()
PROBE = r"""async ([min, hour, train]) => {
  const [{ parkBan, vnHour }, { laneW, lightAt }, { crossing, onZebra, pedSignals }, { zebraSpots }, { NIGHT }] = await Promise.all(["core/law", "core/graph", "ext/game/world/place", "ext/game/geom", "ext/game/world/materials"].map((m) => import(`./js/${m}.js`)));
  const G = __game, L = G.live, w = G.world.stage, g = L.graph, out = {}, seen = { parked: 0, walkers: 0, riders: 0, lamps: 0, animals: 0, vessels: 0, trains: 0, crossings: 0, closed: 0 }, most = (k, n) => { seen[k] = Math.max(seen[k], n); };
  const hit = (r, id, x, y, t, more = "") => { (out[r] ||= {})[id] ||= [Math.round(x), Math.round(y), Math.round(t), more]; };
  const night = !train && (hour >= 18 || hour < 6), half = (e) => ((e.lanes || 1) * laneW(e)) * (e.oneway ? 0.5 : 1);
  const zebras = [...(w.zebras || zebraSpots(G.C.lines, w.zebraW)), ...(w.far?.foot?.(G.px, G.py, 300)?.zebras || [])], sig = pedSignals(g, lightAt), was = new Map();
  // stand by the busiest street near, off its carriageway: the riders within sight are the ones looked at
  { const B = L.nearAgents.filter((a) => a.group === "bike"), n = (a) => B.filter((b) => Math.hypot(b.x - a.x, b.y - a.y) < 30).length, a = B.sort((p, q) => n(q) - n(p))[0]; let put = false;
    if (a) for (let r = 4; r < 16 && !put; r += 1) for (let k = 0; k < 16 && !put; k++) { const x = a.x + Math.cos(k * 0.393) * r, y = a.y + Math.sin(k * 0.393) * r; if (G.world.space.clear(x, y) > 0.8 && !G.world.block.hit(x, y, 0.5)) { G.px = x; G.py = y; put = true; } } }
  // (seen once, two walkers in Hà Nội at 10 h, cause not found: what the next one needs to be understood)
  const trap = (b, o, p) => { const i = +b.id.slice(6), W = w.walkers(Date.now() / 1000)[i], near = []; for (const f of w.bodies) f((q) => { if (q.id !== b.id && Math.hypot(q.x - b.x, q.y - b.y) < 3) near.push(q.id); }); return JSON.stringify({ at: new Date(now0 + T * 1000).toISOString(), drawn: [b.x, b.y], before: [p.x, p.y], path: [W?.x, W?.y, W?.v], down: b.down, kind: o?.kind, near, player: [G.px, G.py] }, (k, v) => (typeof v === "number" ? +v.toFixed(2) : v)); };
  const riders = new Set(); dispatchEvent(new Event("blur")); let ts = performance.now() / 1000; const W = () => new Promise((r) => setTimeout(r, 0));
  // the clock runs with the steps, not with this machine
  let now0 = Date.now(), X = null, shut = 0; const shutAt = new Map(), real = Date.now, away = new Map();
  if (train) { // the first level crossing a train comes to today
    const { scheduledAt } = await import("./js/ext/game/world/place.js"), q = [0, 0, 0], base = Math.floor((now0 + 252e5) / 864e5) * 864e5 - 252e5; let found = null;
    const { along } = await import("./js/ext/game/logic.js");
    for (const o of w.trains) for (let d = 0; o.p && d < o.p.len; d++) { along(o.p, d, q); const n = g.near(q[0], q[1], 3); if (!(n && n.d < 0.8 && n.s > 14 && n.e.len - n.s > 14 && w.roadD(q[0], q[1]) < 0.5 && Math.abs(w.railG(q[0], q[1]) - w.surface(q[0], q[1])) < 1.5)) continue;
      const x = q[0], y = q[1]; let at = null, bd = 9; for (let m = 330; m < 1430; m += 0.05) { const a = o.at(m); if (a != null && Math.abs(a - d) < bd) { bd = Math.abs(a - d); at = m; } else if (at != null) break; } if (at != null && (!found || at < found[0])) found = [at, x, y]; d += 30; }
    const { pathOf } = await import("./js/ext/game/logic.js"), level = (n) => n && n.d < 0.8 && n.s > 14 && n.e.len - n.s > 14 && w.roadD(q[0], q[1]) < 0.5 && Math.abs(w.railG(q[0], q[1]) - w.surface(q[0], q[1])) < 1.5;
    if (!found && w.trains.length) for (const r of G.C.rail || []) { // (none of the timetable crosses a street: one of them is sent over a mapped crossing)
      const p = r[0] === 0 && pathOf(r, 1); if (!p || found) continue;
      for (let d = 20; d < p.len - 20 && !found; d++) { along(p, d, q); if (!level(g.near(q[0], q[1], 3))) continue; const M = 600; found = [M, q[0], q[1]]; Object.assign(w.trains[0], { p, lane: 0, laneAt: null, dir: 1, cars: 3, at: (m) => { const s = d + (m - M) * 720; return s >= 0 && s <= p.len ? s : null; } }); seen.test = "a train sent by the count"; }
    }
    if (!found) return { seen: { trains: 0, note: `${w.trains.length} lines, none crosses a street on the level here` }, out };
    X = found; now0 = base + X[0] * 6e4 - 120e3; for (let r = 9; r < 24; r++) for (let k = 0; k < 16; k++) { const x = X[1] + Math.cos(k * 0.393) * r, y = X[2] + Math.sin(k * 0.393) * r; if (G.world.space.clear(x, y) > 0.8 && !G.world.block.hit(x, y, 0.5) && !w.railSoon?.(x, y)) { G.px = x; G.py = y; r = 99; break; } }
    seen.at = X.map((v) => Math.round(v));
  } let T = 0; Date.now = () => now0 + T * 1000;
  try {
    for (let k = 0; k < min * 60 * 10; k++) {
      T = k / 10; G.update(0.1, (ts += 0.1)); if (k % 20 === 0) await W(); if (k % 10) continue;
      const cars = L.parked.filter((p) => !/^boat/.test(p.id) && !p.pose && !p.loose && p !== L.ambulance), street = G.world.measured?.parked?.list?.() || []; // (street: a measured street's own, on the footway only where a painted area allows it: measured/life.js lawful, tested there)
      most("parked", cars.length + street.length);
      if (k === 0) for (const p of [...cars, ...street]) {
        const n = g.near(p.x, p.y, 16), off = G.world.space.clear(p.x, p.y) > 0; if (!n || (off && !p.body)) continue;
        const why = parkBan(g, p.x, p.y, p.kind, { hour, bay: off }); if (why) hit(why === "sign" ? "park_sign" : "park_where", p.id, p.x, p.y, T, why);
        const c = Math.cos(p.h) * (n.e.pts[n.i + 2] - n.e.pts[n.i]) + Math.sin(p.h) * (n.e.pts[n.i + 3] - n.e.pts[n.i + 1]); if (c * n.side < 0) hit("park_kerb", p.id, p.x, p.y, T, "against the traffic");
      }
      let people = 0; w.crowdBodies((b) => {
        people++; const o = w.crowd[+b.id.slice(6)], n = g.near(b.x, b.y, 12), on = n && n.d < half(n.e) - 0.4 && G.world.space.clear(b.x, b.y) < -0.4, z = onZebra(o?.zebra ? [o.zebra] : zebras, b.x, b.y), p = was.get(b.id) || {};
        if (on && n.e.expressway) hit("expressway", b.id, b.x, b.y, T);
        const s = on && !z ? (p.s || 0) + 1 : 0; if (s >= 3) hit("ped_side", b.id, b.x, b.y, T, `${trap(b, o, p)} ${o?.state} ${o?.zebra ? Math.abs((b.x - o.zebra.x) * o.zebra.ux + (b.y - o.zebra.y) * o.zebra.uy).toFixed(1) + " m along the street from the middle of its crossing" : ""}`);
        if (crossing(o) && !p.c) { seen.crossings++; const go = (t) => (o.zebra.sig ? o.zebra.sig(t) : sig(o.zebra, t)), t = now0 / 1000 + T; if (go(t) === false && go(t - 1) === false && p.c === false) hit("ped_signal", b.id, b.x, b.y, T); }
        // (one who is on the track when the train is announced walks off it; nobody steps onto it later)
        const R = w.railSoon?.(b.x, b.y) ? (p.R || 0) + 1 : 0, cell = (x, y) => `${Math.floor(x)},${Math.floor(y)}`;
        if (R > 6) hit("rail_gate", b.id, b.x, b.y, T, "on foot, still on the track"); else if (R === 1 && p.R === 0 && T - (shutAt.get(cell(b.x, b.y)) ?? T) >= 2) hit("rail_gate", b.id, b.x, b.y, T, "on foot, stepped onto the track");
        if (seen.closed) for (let u = -3; u < 4; u++) for (let v = -3; v < 4; v++) { const q = cell(b.x + u, b.y + v); if (!w.railSoon(b.x + u, b.y + v)) shutAt.delete(q); else if (!shutAt.has(q)) shutAt.set(q, T); }
        was.set(b.id, { x: b.x, y: b.y, s, R, c: !!crossing(o) });
      }); most("walkers", people);
      for (const e of L.heroes.values()) {
        const two = ["scooter", "underbone"].includes(e.kind); if (!e.rider) continue; if (two) riders.add(e.id); seen.riders = riders.size;
        if (two && !/helmet/.test(e.rider.hat ?? "")) hit("helmet", e.id, e.vehObj.object.position.x, -e.vehObj.object.position.z, T, String(e.rider.hat));
      }
      if (night) { seen.lamps = 1; if (!(NIGHT.uDrive.value > 0.05)) hit("lights", "all", 0, 0, T, String(NIGHT.uDrive.value)); }
      const V = []; let rail = 0; for (const f of w.bodies) f((b) => { if (b.cls === "vessel") V.push({ ...b }); if (b.cls === "rail") rail++; if (b.cls === "animal") { seen.animals++; const n = g.near(b.x, b.y, 10); if (b.L > 1.2 && n && n.d < half(n.e)) hit("animal", b.id, b.x, b.y, T); } });
      most("vessels", V.length); most("trains", rail);
      if (X) { shut = w.railSoon(X[1], X[2]) ? shut + 1 : 0; if (shut) seen.closed++;
        for (const a of L.nearAgents) { const d = Math.hypot(a.x - X[1], a.y - X[2]); if (shut > 3 && d < 3 && away.get(a.id) > 3) hit("rail_gate", a.id, a.x, a.y, T, "drove on when it was closed"); away.set(a.id, d); if (shut && d < 40 && a.v < 0.3) (seen.waited ||= {})[a.id] = 1; } }
      for (const a of L.nearAgents) if (a.v < 0.5 && w.railSoon?.(a.x, a.y) && Math.hypot(a.x - G.px, a.y - G.py) < 150) hit("rail_gate", a.id, a.x, a.y, T, "standing on the track");
      for (let i = 0; i < V.length; i++) for (let j = 0; j < i; j++) { const a = V[i], b = V[j], d = Math.hypot(a.x - b.x, a.y - b.y); if (d < (a.W + b.W) / 2 + 2 && !/^sea/.test(a.id + b.id)) hit("water_right", `${a.id}+${b.id}`, a.x, a.y, T, d.toFixed(1)); }
      if (night && V.length && w.boats?.length && !w.boatLamps?.visible) hit("water_lights", "all", 0, 0, T);
    }
  } finally { Date.now = real; }
  if (seen.waited) seen.waited = Object.keys(seen.waited).length; return { seen, out };
}"""


def main():
    a = argparse.ArgumentParser()
    a.add_argument("scenes", nargs="*")
    a.add_argument("--min", type=float, default=5)
    a.add_argument("--hour", default="10,22")
    a.add_argument("--base", default="http://127.0.0.1:8765/")
    a = a.parse_args()
    total = 0
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal"])
        for sc in a.scenes or PLACES:
            for hour in a.hour.split(","):
                c = b.new_context(viewport={"width": 900, "height": 560}, bypass_csp=True)
                g = c.new_page()
                g.on("pageerror", lambda e: print("  page error:", str(e)[:300]))
                g.add_init_script("localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HCM', look: '021050', gen: 2}, stamps: {}, city: '%s'}))" % sc)
                g.goto(f"{a.base}?lang=vi#game={sc}")
                g.wait_for_function("window.__game && __game.world && __game.live?.graph && document.querySelector('.gm-loading').hidden", timeout=300000)
                train = hour == "train"
                g.evaluate("(h) => __game.setHour(h)", 10 if train else int(hour))
                g.wait_for_timeout(5000)
                r = g.evaluate(PROBE, [a.min, 10 if train else int(hour), train])
                n = {k: len(v) for k, v in r["out"].items()}
                total += sum(n.values())
                print(f"{sc} {hour if train else hour + 'h'}, {a.min:g} min: {json.dumps(r['seen'])} breaches {json.dumps(n)}", flush=True)
                for k, v in r["out"].items():
                    print("  ", k, json.dumps(dict(list(v.items())[:4]), ensure_ascii=False), flush=True)
                c.close()
        b.close()
    print("breaches:", total)
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(main())
