"""tools/regress checks: a street has its people and vehicles when the player is set down in it (a saved place, a journey, back from the map),
not only once he has walked on (29 Dec 2026: at hcm 470,318 one person stood within 35 m of him, in 2026.12.6 ten; the total was the same).
In each place he resumes at a saved spot and is then set down at eight more, 270 m round it (round the game's starting point the two versions
were counted in different streets: that point has moved since 2026.12.6); a minute later he still stands at
the last. Who is near is drawn by lot, one spot may be quiet: the ten counts together are compared with 2026.12.6's.
The clock stands at half past five in the morning in Vietnam, when 2026.12.6 was counted: at Lai Châu the morning market (24 to 40 people at one spot) is
gone by eight, in both versions (29 Dec, 8:50: 2026.12.6 counts 13 people there, this one 22)."""
import json

# place: (city, x, y, 2026.12.6's [people, vehicles driving and parked] within 35 m, the ten counts together, medians of three visits)
PLACES = {
    "a street of District 1": ("hcm", 470, 318, [89, 11]),
    "Tôn Thất Thiệp": ("hcm", 178.6, 118, [76, 14]),
    "Hoàn Kiếm": ("hn", 136.6, -125.8, [118, 8]),
    "Huế": ("hue", 300, 200, [70, 16]),
    "Đà Nẵng": ("dn", 300, 200, [178, 11]),
    "Cần Thơ": ("can-tho", 300, 200, [76, 5]),
    "a town in the mountains, Lai Châu": ("lai-chau", 134, -200, [36, 15]),
    "the Red River delta, Thái Bình": ("thai-binh", 650, 159, [91, 23]),
}
SHARE = 0.8
CLOCK = "{ const D = Date, day = 864e5, o = Math.floor(D.now() / day) * day + 22.5 * 36e5 - D.now(); globalThis.Date = class extends D { constructor(...a) { if (a.length) super(...a); else super(D.now() + o); } static now() { return D.now() + o; } }; } "
COUNT = """(async () => { const G = __game, s = { x: AT_X, y: AT_Y }, T = (ms) => new Promise((r) => setTimeout(r, ms)), people = [], vehicles = [], spots = [];
 const near = (q) => q.filter(([x, y]) => Math.hypot(x - G.px, y - G.py) < 35).length, mid = (a) => a.sort((x, y) => x - y)[1];
 const count = async () => { const p = [], v = []; for (let i = 0; i < 3; i++) { p.push(near([...G.live.crowd.members].map((h) => [h.x, -h.z]))); v.push(near([...G.live.nearAgents, ...G.live.parked].map((a) => [a.x, a.y]))); await T(1000); } spots.push([Math.round(G.px), Math.round(G.py)]); people.push(mid(p)); vehicles.push(mid(v)); };
 await count(); for (let k = 0; k < 8; k++) { const X = s.x + Math.cos((k * Math.PI) / 4) * 270, Y = s.y + Math.sin((k * Math.PI) / 4) * 270; let b = null; for (const r of G.C.roads) for (let i = 1; i + 1 < r.length; i += 2) { const e = Math.hypot(r[i] - X, r[i + 1] - Y); if (!b || e < b[0]) b = [e, r[i], r[i + 1]]; }
  G.px = b[1]; G.py = b[2]; await T(3500); await count(); }
 await T(50000); await count(); const sum = (a) => a.reduce((x, y) => x + y, 0); return { all: [sum(people), sum(vehicles)], people, vehicles, spots }; })()"""


def _check(place, city, x, y, live):
    save = {"v": 1, "char": {"name": "Lan", "home": "HCM", "look": "021050"}, "stamps": {}, "city": city, "pos": {"city": city, "x": x, "y": y, "yaw": 0.6}}
    return dict(
        name=f"arrival: people and vehicles near the player wherever he is set down ({place})",
        url=f"#game={city}", ready="!!window.__app", init=CLOCK + "Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 }); /* (the look and the crowd go by the cores: the light one here and on GitHub alike, it also takes half the time) */ localStorage.setItem('vnciv-game', %s);" % json.dumps(json.dumps(save)),
        steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden && __game.live?.crowd?.members.size > 0", 300000), ("wait", 4000, "the vehicles have come in"), ("save", "r", COUNT.replace("AT_X", str(x)).replace("AT_Y", str(y)))],
        expect="S.r.all.every((n, i) => n >= %s[i]) || (console.log('ARRIVAL ' + JSON.stringify(S.r)), false)" % json.dumps([int(SHARE * live[0]), int(SHARE * live[1] - live[1] ** 0.5)]))  # (vehicles are few: less the chance spread of such a count, its root; three visits to one version gave 5 to 9, 13 to 20)


CHECKS = [_check(place, *v) for place, v in PLACES.items()]
