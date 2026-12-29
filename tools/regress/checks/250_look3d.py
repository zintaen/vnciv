"""tools/regress checks: the role-play's look and feel (feature stream "3D look & feel", owner 2026-12-06)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn', pos: {city: 'hn', x: 151.2, y: 28.1, yaw: 3.927}}))"
_LOADED = ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000)
# The camera rides close behind the player (logic.js CAM: 5 m back, 2.3 m up, FOV 55) at rest; holding W the player
# reaches the walk pace (1.4 m/s, owner 2026-12-23: true to life; the velocity read, not time: CI draws a few frames a
# second), with Shift the run (5 m/s, not before 1 s of it: the pace builds up) and, held on, the sprint (7 m/s) with a
# wider view (FOV > 55); let go, they stop within 1 m; a desktop's 60 fps choice sets the frame cap.
_REST = ("(() => { const G = __game, c = G.world.camera, g = G.world.surface(G.px, G.py);"
         " return [Math.round(Math.hypot(c.position.x - G.px, -c.position.z - G.py) * 100) / 100, Math.round((c.position.y - g) * 100) / 100, Math.round(c.fov * 10) / 10]; })()")
_K = "window.__k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
# The run needs a free way: it takes the longest of 48 ways out from the spot, asked as the game asks for his next step (what he stands beside is no wall to who walks away from it:
# by Hồ Gươm he stands 0.3 m from a post, every way counted 0 m and he was sent into the post). Whoever still comes into it (a walker, a vehicle) holds him up; then the
# next way is taken, three at the most, and held says by name what stood there: the view widens with the way he really makes, so a runner held up says nothing of the camera.
_MOVE = (_K + " (() => { const G = __game, W = G.world, p = [G.px, G.py]; dispatchEvent(new Event('blur')); let ts = performance.now() / 1000, slow = 0, stuck = ''; window.__held = [];"
         " const free = (a) => { let d = 0.25; while (d < 60 && !W.solid(p[0] + Math.sin(a) * d, p[1] + Math.cos(a) * d, 0.6, null, null, p[0], p[1], true)) d += 0.25; return d; };"
         " const ways = Array.from({ length: 48 }, (_, i) => (i * Math.PI) / 24).map((a) => [a, free(a)]).sort((u, v) => v[1] - u[1]);"
         " const name = () => { const x = G.px + Math.sin(G.yaw) * 0.6, y = G.py + Math.cos(G.yaw) * 0.6, n = new Set(); W.sp?.occ?.hit(x, y, 0.6, (k) => { n.add(k); return false; }); if (W.block.hit(x, y, 0.6)) n.add('wall or water'); return `${[...n].join('+') || 'something without a name'} at ${x.toFixed(1)}, ${y.toFixed(1)}`; };"
         " const stepTo = (f) => { let i = 0; for (; i < 300 && !f() && !stuck; i++) { const x = G.px, y = G.py; G.update(1 / 30, (ts += 1 / 30)); const v = Math.hypot(...G.vel); slow = v > 1 && Math.hypot(G.px - x, G.py - y) * 30 < v / 2 ? slow + 1 : 0; if (slow > 4) stuck = name(); } return i / 30; };"
         " for (const [a, d] of ways.slice(0, 3)) { [G.px, G.py] = p; G.vel = [0, 0]; G.yaw = G.ph = a; slow = 0; stuck = '';"
         " __k('keydown', 'w'); stepTo(() => Math.hypot(...G.vel) > 1.38); window.__w = Math.round(Math.hypot(...G.vel) * 100) / 100;"
         " __k('keydown', 'Shift'); const t = stepTo(() => Math.hypot(...G.vel) > 4.95), v5 = Math.hypot(...G.vel); stepTo(() => Math.hypot(...G.vel) > 6.95 && G.world.camera.fov > 56.6);"
         " window.__rn = [Math.round(Math.hypot(...G.vel) * 100) / 100, Math.round(G.world.camera.fov * 10) / 10, Math.round(v5 * 100) / 100, Math.round(t * 10) / 10];"
         " const held = stuck; stuck = ''; slow = -1e9; __k('keyup', 'w'); __k('keyup', 'Shift'); const p0 = [G.px, G.py]; stepTo(() => Math.hypot(...G.vel) === 0);"
         " window.__st = Math.round(Math.hypot(G.px - p0[0], G.py - p0[1]) * 100) / 100; window.__free = [d, Math.round(Math.hypot(G.px - p[0], G.py - p[1]))]; if (!held) { window.__held = []; break; } __held.push(held); } dispatchEvent(new Event('focus')); })()")
CHECKS = [
    dict(name="look3d: the camera rides 5 m behind and 2.3 m up; walk 1.4 m/s, run 5 m/s, building up to a sprint of 7, with a wider view; a stop within 1 m; the 60 fps choice",
         url="#game=hn", ready="!!window.__app", init=_SAVE,
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"),
                ("save", "rest", _REST),
                ("js", _MOVE),
                ("save", "walk", "__w"), ("save", "run", "__rn"), ("save", "stop", "__st"), ("save", "held", "__held"), ("save", "free", "__free"),
                ("js", "__game.panel(true); __game.renderTab('display'); const b = document.querySelector('.gm-tabbody [name=fps]'); b.value = '60'; b.dispatchEvent(new Event('change')); __game.panel(false)"),
                ("save", "fps", "[Math.round(__game.frameMs * 10) / 10, localStorage.getItem('vnciv-game-fps')]"),
                ("js", "localStorage.removeItem('vnciv-game-fps'); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="!S.held.length && Math.abs(S.rest[0] - 5) < 0.6 && Math.abs(S.rest[1] - 2.3) < 0.4 && Math.abs(S.rest[2] - 55) < 0.5 && S.walk >= 1.38 && S.walk <= 1.41 && S.run[0] >= 6.95 && S.run[0] <= 7.01 && S.run[1] > 56.5 && S.run[2] >= 4.95 && S.run[2] < 5.2 && S.run[3] > 0.9 && S.run[3] < 2.5"
                " && S.stop < 1 && S.fps[0] < 17 && S.fps[1] === '60' || (console.log(JSON.stringify(S)), false)"),
]
# The one ⚙️ (owner 2026-12-06; the reference's since 2026-12-08: no chips, no welcome card, the credit one plain line
# on the view): the panel's tabs come from the "tab" registry (a fixture tab registered at run time shows); the
# Controls tab rebinds Forward to I (I then walks, W no longer does), the Reset keys pill puts W back; the Display
# tab's Cinematic view narrows the field of view to 30°.
_PANEL = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
          " const R = await import('./js/ext/game/registry.js'); R.register('tab', { id: 'fixture', order: 99, label: 'Fixture', render: (S, el) => { el.innerHTML = '<p class=fx-tab>fixture</p>'; } });"
          " const top = [...document.querySelectorAll('.gm-top button')].filter((b) => b.offsetWidth > 0).length, emo = document.querySelectorAll('.gm-emo, .gm-greets').length;"
          " document.querySelector('.gm-gear').click(); const open = !document.querySelector('.gm-set').hidden;"
          " const tabs = [...document.querySelectorAll('.gm-tab')].map((b) => b.dataset.tab).join();"
          " document.querySelector('.gm-tab[data-tab=fixture]').click(); const fx = !!document.querySelector('.gm-tabbody .fx-tab');"
          " document.querySelector('.gm-tab[data-tab=controls]').click(); document.querySelector('[data-rebind=forward]').click(); k('keydown', 'i'); k('keyup', 'i');"
          " const cap = document.querySelector('[data-rebind=forward]').textContent; document.querySelector('.gm-gear').click(); await T(200);"
          " const walk = (key) => { const p = [G.px, G.py], d = () => Math.hypot(G.px - p[0], G.py - p[1]); G.canvas.focus(); dispatchEvent(new Event('blur')); let ts = performance.now() / 1000; k('keydown', key); for (let i = 0; i < 60 && d() < 1.5; i++) G.update(1 / 30, (ts += 1 / 30)); k('keyup', key); for (let i = 0; i < 15; i++) G.update(1 / 30, (ts += 1 / 30)); dispatchEvent(new Event('focus')); return Math.round(d() * 10) / 10; };"
          " const byI = walk('i'), byW = walk('w');"
          " document.querySelector('.gm-gear').click(); document.querySelector('[data-resetkeys]').click(); const back = document.querySelector('[data-rebind=forward]').textContent;"
          " document.querySelector('.gm-tab[data-tab=display]').click(); const v = document.querySelector('.gm-tabbody [name=view]'); v.value = 'cinema'; v.dispatchEvent(new Event('change'));"
          " const fov = G.fov; /* (the view's field of view; the camera eases to it) */ v.value = 'explore'; v.dispatchEvent(new Event('change')); document.querySelector('.gm-gear').click();"
          " return { top, emo, open, tabs, fx, cap, byI, byW, back, fov }; })()")
CHECKS.append(dict(name="look3d: one ⚙️ holds the tabs (a registered tab shows) and the reference's pills; Forward rebinds to I and resets to W; the Cinematic view; no emotes, chips or welcome card; the credit one plain line",
                   url="#game=hn", ready="!!window.__app", init=_SAVE + "; localStorage.removeItem('vnciv-game-keys'); localStorage.removeItem('vnciv-game-view')",
                   steps=[_LOADED, ("save", "card0", "!document.querySelector('.gm-card, .gm-actions, .gm-srcbtn, .gm-credit, .gm-online')"),
                          ("save", "src", "(() => { const n = document.querySelector('.gm-note'), r = n.getBoundingClientRect(); return [r.height > 0 && r.bottom > innerHeight - 30 && r.right > innerWidth - 30, /OpenStreetMap/.test(n.textContent), !n.closest('.gm-set')]; })()"),
                          ("save", "pills", "[...document.querySelectorAll('.gm-setfoot .gm-btn')].map((b) => b.dataset.act || 'resetkeys').join()"), ("save", "r", _PANEL),
                          ("js", "localStorage.removeItem('vnciv-game-keys'); localStorage.removeItem('vnciv-game-view'); __game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.top <= 3 && S.r.emo === 0 && S.r.open && ['controls', 'display', 'fixture'].every((x) => S.r.tabs.split(',').includes(x)) && S.r.fx && S.r.cap === 'I' && S.r.byI > 1 && S.r.byW < 0.3"
                          " && S.r.back === 'W' && S.r.fov === 30 && S.card0 && S.src.join() === 'true,true,true' && S.pills === 'char,exit,resetkeys,settings' || (console.log(JSON.stringify(S)), false)"))
# The HUD (owner 2026-12-06): a round minimap with pixels drawn (not one flat colour) and the N badge moving as the view
# turns (heading-up), the street under the player in capitals and its ward ("Phường Hoàn Kiếm, Hà Nội": two-level, no
# district), the clock at the fixed hour, a landmark's name in the middle on arrival, M the scene's map (a dialog with
# its canvas; the player stays put), Y north-up.
_HUD = ("(async () => { const G = __game, W = (ms) => new Promise((ok) => setTimeout(ok, ms)), T = (ms) => { G.update(0.03, performance.now() / 1000); return W(ms); }, k = (key) => { dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })); };"
        " dispatchEvent(new Event('blur')); /* (steps the game without the street's pictures: the HUD is no part of them, and on a software-drawn runner each took seconds: 1200 s were not enough) */ const at = (s) => { (window.__at ??= []).push(`${s} ${Math.round(performance.now() / 1000)} s`); }; const ends = (p) => Promise.race([p, W(120000).then(() => { throw new Error('two minutes and no ' + __at.at(-1)); })]); at('hud.js'); await ends(G.hudP); at('hud/hn.json'); await ends(G.minimap.ready); at('street'); G.setHour(9.5); G.px = 133; G.py = -77; G.yaw = 0;"
        " const txt = (q) => document.querySelector(q).textContent; for (let i = 0; i < 50 && !(txt('.gm-street') && /Phường/.test(txt('.gm-ward')) && txt('.gm-clock b') === '09:30'); i++) await T(200); /* (the HUD's own state, not a fixed sleep) */"
        " at('turn'); const cv = document.querySelector('.gm-mini canvas'), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, cols = new Set(); for (let i = 0; i < d.length; i += 4 * 97) cols.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4);"
        " const b0 = document.querySelector('.gm-nbadge').style.transform; G.yaw = 1.5; for (let i = 0; i < 25 && document.querySelector('.gm-nbadge').style.transform === b0; i++) await T(200); const b1 = document.querySelector('.gm-nbadge').style.transform;"
        " const street = document.querySelector('.gm-street').textContent, ward = document.querySelector('.gm-ward').textContent, clock = document.querySelector('.gm-clock b').textContent;"
        " at('map'); const p0 = [G.px, G.py]; k('m'); await T(300); const map = !!document.querySelector('.gm-dialog:not([hidden]) canvas.gm-bigmap'); await T(600); const stay = Math.hypot(G.px - p0[0], G.py - p0[1]) < 0.5; G.closeDialog(); /* (M on the street, standing still: the map never moves the player) */"
        " /* (a landmark on land: one in a lake, like Tháp Rùa, puts the player ashore at once, out of its reach, before the near check runs on a slow page) */ let lm = null, lt = ''; for (const it of G.world.items.filter((i) => i.kind === 'landmark').sort((p, q) => Math.hypot(p.x - G.px, p.y - G.py) - Math.hypot(q.x - G.px, q.y - G.py)).slice(0, 8)) { at(it.data.name); G.px = it.x; G.py = it.y - Math.min(3, it.r / 2); for (let i = 0; i < 25 && document.querySelector('.gm-lmtitle').hidden; i++) await T(200); const title = document.querySelector('.gm-lmtitle'); if (!title.hidden) { lm = it.data; lt = title.textContent; break; } }"
        " at('north-up'); k('y'); await T(300); const nu = G.minimap.north; k('y'); /* (the ward in at most 2 lines, the longest kind: TP.HCM's; the weather and °C beside the clock when the file is fresh) */ const wd = document.querySelector('.gm-ward'); wd.textContent = 'Phường Sài Gòn, TP. Hồ Chí Minh'; const wl = Math.round(wd.getBoundingClientRect().height / parseFloat(getComputedStyle(wd).lineHeight || 15)); at('the weather'); await ends(G.applyClock(Date.now())); G.applyClock = async () => {}; /* (the live one, that comes each minute, would wipe the one set here) */ G.clock = { ...G.clock, weather: { stale: false, value: { t: 31.4, cloud: 80, mm: 0 } } }; for (let i = 0; i < 25 && !/°C/.test(txt('.gm-clock small')); i++) await T(200); const wx = txt('.gm-clock small'); delete G.applyClock; dispatchEvent(new Event('focus'));"
        " return { cols: cols.size, turned: b0 !== b1, street, ward, clock, lt, lm: lm?.name, map, stay, nu, wl, wx }; })()")
CHECKS.append(dict(name="look3d: HUD minimap (drawn, heading-up), street and ward, clock, landmark title on arrival, M map without moving, Y north-up",
                   url="#game=hn", ready="!!window.__app", init=_SAVE + "; localStorage.removeItem('vnciv-game-northup')",
                   steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _HUD),
                          ("js", "localStorage.removeItem('vnciv-game-northup'); __game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.cols >= 4 && S.r.turned && S.r.street.length > 3 && S.r.street === S.r.street.toLocaleUpperCase('vi') && /^Phường Hoàn Kiếm, Hà Nội$/.test(S.r.ward) && S.r.clock === '09:30'"
                          " && S.r.lt === S.r.lm && S.r.map && S.r.stay && S.r.nu === true && S.r.wl <= 2 && / · 31°C$/.test(S.r.wx) || (console.log(JSON.stringify(S)), false)"))
# Call your bike (owner 2026-12-06): with nothing near, the prompt offers B; B parks the player's own xe đạp within 2 m,
# E gets on, W pedals at most 9.5 m/s and Shift boosts to at most 12.7 (drive/vehicle.js KINDS.bicycle); off again,
# the bike stays where it was left (myBike). The character dialog offers the bottom and hair colours. (The speed nears
# its cap from below: the saved speeds are read as "near the cap, never over". The ride runs in game time: the window
# blurred (no drawn frames), the mode's own update stepped at 30 Hz with the keys held (W, then W + Shift), 6 s each
# (a software-drawn runner draws ~2 frames a second and each frame's dt is capped at 0.1 s, so a wall-clock wait for the
# speed ran past 90 s there); the highest speed of each part is kept, the caps themselves pinned in features.test.mjs.)
_BIKE = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
         # a straight street with room for the pace and the boost (110 m), and how far right of its middle: the whole line, the rider's and
         # the bicycle's 1.3 m beside them, 1.5 m inside the carriageway (only its first point was asked: the street narrowed and the ride,
         # which nobody steers, went along the pavement into walkers and trees)
         " const seg = (() => { for (const r of G.C.roads) { if (r[0] > 3) continue; for (let i = 1; i + 3 < r.length; i += 2) { const [ax, ay, bx, by] = r.slice(i, i + 4), L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L; if (!(L > 125) || Math.max(Math.abs(ax), Math.abs(ay)) > 600) continue;"
         " for (let o = 3; o >= 1; o -= 0.5) { const at = (d, q) => [ax + ux * d + uy * q, ay + uy * d - ux * q]; let ok = true; for (let d = 4; d < 120 && ok; d += 2) ok = [o, o + 1.3].every((q) => G.world.space.clear(...at(d, q)) < -1.5); if (ok) return [...at(4, o), Math.atan2(ux, uy)]; } } } return null; })();"
         " if (seg) { [G.px, G.py] = seg; G.yaw = G.ph = seg[2]; await T(1500); }"
         " const offer = G.near?.kind === 'callbike' ? /B/.test(document.querySelector('.gm-prompt').textContent) : !!G.near; /* (something else near takes the prompt) */"
         " k('keydown', 'b'); k('keyup', 'b'); await T(400); const b = G.myBike(), d = b ? Math.round(Math.hypot(b.x - G.px, b.y - G.py) * 10) / 10 : null;"
         " k('keydown', 'e'); k('keyup', 'e'); /* (he walks up and swings on: done on a drawn frame, so not a fixed time) */ for (let i = 0; i < 300 && !G.live.car; i++) await T(200); const kind = G.live.car?.st.kind; if (!kind) throw new Error('E, then a minute, and not on it: ' + JSON.stringify({ offer, d, near: G.near?.kind }));"
         " return { offer, d, kind, seg }; })()")
_SPD = "Math.round(Math.abs(__game.live.car.st.v) * 100) / 100"
# Each part ends a second after it is near its cap (6 s at most): the shorter the ride, the fewer it can meet on the street. met: what the drive reported (a red says it).
# Nobody steers, so the street is kept clear of traffic 40 m round the rider: behind a motorbike at 10 m/s he was held at 11.85, or thrown off (a ride through
# the traffic is not what this asks: the pace is). Thrown all the same, he has the speed 0 and met says by whom.
_RIDE = lambda keys, near: ("(() => { const G = __game, k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true })), drive = G.live.drive, met = [], v = () => Math.abs(G.live.car?.st.v ?? 0); dispatchEvent(new Event('blur'));"
                      " const clear = () => { const A = G.live.nearAgents; for (let i = A.length; i--;) if (Math.hypot(A[i].x - G.px, A[i].y - G.py) < 40) A.splice(i, 1); };"
                      " G.live.drive = (...a) => { clear(); const ev = drive(...a); for (const e of ev) if (met.length < 4) met.push([e.type, e.with ?? e.id ?? null, Math.round((e.speed || 0) * 10) / 10]); return ev; };"
                      f" for (const key of {keys!r}) k('keydown', key); let ts = performance.now(), top = 0, n = 0;"
                      f" for (let i = 0; i < 180 && n < 30 && G.live.car; i++) {{ clear(); G.update(1 / 30, (ts += 1000 / 30)); top = Math.max(top, v()); if (n || v() > {near}) n++; }}"
                      " G.live.drive = drive; return { v: Math.round(v() * 100) / 100, top: Math.round(top * 100) / 100, met }; })()")
CHECKS.append(dict(name="look3d: B calls the player's bicycle beside them, E gets on, 9.5 m/s pedalling and 12.7 boosted; the bottom and hair colour choices",
                   url="#game=hn", ready="!!window.__app", init=_SAVE,
                   steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _BIKE),
                          ("save", "pace", _RIDE(["w"], 9.3)), ("save", "boost", _RIDE(["w", "Shift"], 12.4)),
                          ("js", _K + " __k('keyup', 'w'); __k('keyup', 'Shift'); dispatchEvent(new Event('focus')); __game.live.car.st.v = 0; __k('keydown', 'e'); __k('keyup', 'e')"), ("until", "!__game.live.car", 60000),
                          ("save", "left", "!__game.live.car && !!__game.myBike()"),
                          ("save", "dlg", "(__game.charDialog(false), [!!document.querySelector('.gm-dialog [data-look=bottom]'), !!document.querySelector('.gm-dialog [data-look=hairc]')])"),
                          ("js", "__game.closeDialog(); __game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.seg && S.r.offer && S.r.d !== null && S.r.d < 2.2 && S.r.kind === 'bicycle' && S.pace.v > 9.3 && S.pace.top <= 9.51 && S.boost.v > 12.4 && S.boost.top <= 12.71 && S.left && S.dlg[0] && S.dlg[1] || (console.log(JSON.stringify(S)), false)"))
# Statues and park grass (owner 2026-12-06): Hoàn Kiếm's "Tượng đài Lý Thái Tổ" (landmarks.json, tier C) stands on its
# plinth (C.statues; the plinth is solid: no walking through it); a desktop grows grass blades on a city park's lawn
# (cover.js inside the square: instances while the player stands in a park).
_STATUE = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), s = G.C.statues.find((r) => r.name === 'Tượng đài Lý Thái Tổ');"
           " const solid = !!s && !!G.world.solid(s.x, s.y, 0.5);"
           " const pk = G.C.parks.map((p) => { let x = 0, y = 0, n = p.length / 2; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return [x / n, y / n]; }).filter(([x, y]) => G.stream?.inPark?.(x, y) != null).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0];"
           " if (pk) { G.px = pk[0]; G.py = pk[1]; } for (let i = 0; i < 60 && !(G.stream?.cover?.stats().instances > 50); i++) await T(500);"
           " return { statue: !!s, solid, park: !!pk, grass: G.stream?.cover?.stats().instances || 0 }; })()")
CHECKS.append(dict(name="look3d: the Lý Thái Tổ statue stands (solid plinth); grass blades on a city park's lawn (desktop)",
                   url="#game=hn", ready="!!window.__app", init=_SAVE,
                   steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _STATUE), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.statue && S.r.solid && S.r.park && S.r.grass > 50 || (console.log(JSON.stringify(S)), false)"))
# The frame cap with no choice saved (owner 2026-12-06): a desktop draws 60 fps while a key is held and drops to 30
# once idle (3 s); a saved choice wins (the check above). The idle clock is skipped (CLOCK's __skip) inside one script,
# never waited: on CI's software GL the page was busy for seconds between two steps, so "1 s after the key" read idle.
_FPS = ("(() => { const fps = () => Math.round(__game.frameMs * 10) / 10; __skip(3500); const idle0 = fps();"
        " __k('keydown', 'w'); __skip(500); const held = fps(); __k('keyup', 'w'); __skip(1000); const after1 = fps();"
        " __skip(2500); return { idle0, held, after1, idle: fps() }; })()")
CHECKS.append(dict(name="look3d: auto frame cap: a desktop 60 fps while a key is held, 30 after 3 s idle",
                   url="#game=hn", ready="!!window.__app", init=CLOCK + "; " + _SAVE + "; localStorage.removeItem('vnciv-game-fps')",
                   steps=[_LOADED, ("js", _K), ("save", "r", _FPS),
                          ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.idle0 === 33.3 && S.r.held === 16.7 && S.r.after1 === 16.7 && S.r.idle === 33.3 || (console.log(JSON.stringify(S)), false)"))
# Small water (owner 2026-12-06, the plaza pool in front of the HCM People's Committee read as a pale sheet): the water's
# shore line and band are drawn only where open water lies within SHORE.m (world/materials.js SHORE, the same test as the
# shader, on the ground bake's CPU copy); every pool and pond under 300 m² of the scene gets neither, and a lake keeps them.
_WATER = ("(async () => { const G = __game, { SHORE, groundBake } = await import('./js/ext/game/world/materials.js'); let m = null; G.world.scene.traverse((o) => { if (!m && o.material?.userData?.gm?.kind === 'water') m = o.material; });"
          " const im = m.uniforms.uGB.value.image, H = m.uniforms.uGHalf.value, W = im.width, Hh = im.height, gb = im.data ? null : ((g) => { let r; do r = g.next(); while (!r.done); return r.value; })(groundBake(G.C, [], H, W)), D = im.data || gb.image.data;"
          " const b = (x, y) => D[(Math.min(Hh - 1, Math.max(0, Math.floor((H + y) / (2 * H) * Hh))) * W + Math.min(W - 1, Math.max(0, Math.floor((x + H) / (2 * H) * W)))) * 4 + 2] / 255;"
          " const R = SHORE.m, [o0, o1] = SHORE.open, open = (x, y) => { const v = Math.min(b(x, y), b(x + R, y), b(x - R, y), b(x, y + R), b(x, y - R)), t = Math.min(1, Math.max(0, (v - o0) / (o1 - o0))); return t * t * (3 - 2 * t); };"
          " const rows = G.C.water.map((w) => { let a = 0, cx = 0, cy = 0; const n = w.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += w[2 * i] * w[2 * j + 1] - w[2 * j] * w[2 * i + 1]; cx += w[2 * i]; cy += w[2 * i + 1]; } return [Math.abs(a) / 2, open(cx / n, cy / n)]; });"
          " gb?.dispose?.(); const small = rows.filter((r) => r[0] < 300); return { small: small.length, lit: small.filter((r) => r[1] > 0.05).length, lake: Math.max(...rows.filter((r) => r[0] > 50000).map((r) => r[1])) }; })()")
CHECKS.append(dict(name="look3d: no shore line on a pool or pond (every water body under 300 m² in TP.HCM); a lake keeps it",
                   url="#game=hcm", ready="!!window.__app", init=_SAVE.replace("city: 'hn'", "city: 'hcm'"),
                   steps=[_LOADED, ("save", "r", _WATER), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.small >= 10 && S.r.lit === 0 && S.r.lake > 0.9 || (console.log(JSON.stringify(S)), false)"))
# One person, one design (owner 2026-12-06: a chibi in a nón lá stood among the rigged people): from the first frame the
# characters' library is in (the crowd's rigged people can be drawn), the player is a rigged figure (its LOD1 while its
# LOD0 streams in), never the procedural avatar; another player joining is the crowd's rigged figure too.
_POLL = ("; (() => { window.__bad = 0; let lib = false; setInterval(() => import('./js/ext/game/chars.js').then((c) => { lib = c.charIds().length > 0; }).catch(() => {}), 100);"
         " const f = () => { const m = window.__game?.me; if (m && lib) { if (m.userData.char) window.__rig ??= 1; else window.__bad++; } requestAnimationFrame(f); }; requestAnimationFrame(f); })()")
_PEOPLE = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms));"
           " for (let i = 0; i < 300 && !G.me.userData.char; i++) await T(200);"
           " G.addPeer({ id: 'look3d-peer', name: 'Mai', home: 'HN', look: '021050', x: G.px + G.cellOff[0] + 3, y: G.py + G.cellOff[1] });"
           " const p = G.peers.get('look3d-peer'), peer = !!p?.g.userData.char; G.dropPeer('look3d-peer');"
           " return { me: !!G.me.userData.char, bad: window.__bad, peer }; })()")
CHECKS.append(dict(name="look3d: one person, one design: the player is rigged (never the chibi) once the characters load; another player too",
                   url="#game=hn", ready="!!window.__app", init=_SAVE + _POLL,
                   steps=[_LOADED, ("save", "r", _PEOPLE), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.me && S.r.bad <= 2 && S.r.peer || (console.log(JSON.stringify(S)), false)"))
