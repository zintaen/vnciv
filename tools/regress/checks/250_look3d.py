"""tools/regress checks: the role-play's look and feel (feature stream "3D look & feel", owner 2026-12-06)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

_SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
_LOADED = ("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000)
# The camera rides close behind the player (logic.js CAM: 5 m back, 2.3 m up, FOV 55) at rest; holding W the player
# reaches the walk pace (4.7 m/s; the velocity read, not time: CI draws a few frames a second), with Shift the run
# (9.3 m/s) and a wider view (FOV > 55); let go, they stop within 1 m; a desktop's 60 fps choice sets the frame cap.
_REST = ("(() => { const G = __game, c = G.world.camera, g = G.world.surface(G.px, G.py);"
         " return [Math.round(Math.hypot(c.position.x - G.px, -c.position.z - G.py) * 100) / 100, Math.round((c.position.y - g) * 100) / 100, Math.round(c.fov * 10) / 10]; })()")
_K = "window.__k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
CHECKS = [
    dict(name="look3d: the camera rides 5 m behind and 2.3 m up; walk 4.7 m/s, run 9.3 m/s with a wider view; a stop within 1 m; the 60 fps choice",
         url="#game=hn", ready="!!window.__app", init=_SAVE,
         steps=[_LOADED, ("wait", 2500, "the player's first view after the load"),
                ("save", "rest", _REST),
                ("js", _K + " __game.yaw = __game.ph; __k('keydown', 'w')"), ("until", "Math.hypot(...__game.vel) > 4.6", 20000),
                ("save", "walk", "Math.round(Math.hypot(...__game.vel) * 100) / 100"),
                ("js", "__k('keydown', 'Shift')"), ("until", "Math.hypot(...__game.vel) > 9.2 && __game.world.camera.fov > 56.5", 20000),
                ("save", "run", "[Math.round(Math.hypot(...__game.vel) * 100) / 100, Math.round(__game.world.camera.fov * 10) / 10]"),
                ("js", "__k('keyup', 'w'); __k('keyup', 'Shift'); window.__p0 = [__game.px, __game.py]"), ("until", "Math.hypot(...__game.vel) === 0", 20000),
                ("save", "stop", "Math.round(Math.hypot(__game.px - __p0[0], __game.py - __p0[1]) * 100) / 100"),
                ("js", "__game.panel(true); __game.renderTab('display'); const b = document.querySelector('.gm-tabbody [name=fps]'); b.value = '60'; b.dispatchEvent(new Event('change')); __game.panel(false)"),
                ("save", "fps", "[Math.round(__game.frameMs * 10) / 10, localStorage.getItem('vnciv-game-fps')]"),
                ("js", "localStorage.removeItem('vnciv-game-fps'); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="Math.abs(S.rest[0] - 5) < 0.6 && Math.abs(S.rest[1] - 2.3) < 0.4 && Math.abs(S.rest[2] - 55) < 0.5 && S.walk <= 4.71 && S.run[0] <= 9.31 && S.run[1] > 56.5"
                " && S.stop < 1 && S.fps[0] < 17 && S.fps[1] === '60' || (console.log(JSON.stringify(S)), false)"),
]
# The one ⚙️ (owner 2026-12-06): the top bar keeps ← Atlas, the title and the gear (the mode's buttons and the features'
# fold into its panel; no emotes); the panel's tabs come from the "tab" registry (a fixture tab registered at run time
# shows); the Controls tab rebinds Forward to I (I then walks, W no longer does), Reset keys puts W back; the Display
# tab's Cinematic view narrows the field of view to 30°; the welcome card goes by itself.
_PANEL = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true }));"
          " const R = await import('./js/ext/game/registry.js'); R.register('tab', { id: 'fixture', order: 99, label: 'Fixture', render: (S, el) => { el.innerHTML = '<p class=fx-tab>fixture</p>'; } });"
          " const top = [...document.querySelectorAll('.gm-top button')].filter((b) => b.offsetWidth > 0).length, emo = document.querySelectorAll('.gm-emo, .gm-greets').length;"
          " document.querySelector('.gm-gear').click(); const open = !document.querySelector('.gm-set').hidden;"
          " const tabs = [...document.querySelectorAll('.gm-tab')].map((b) => b.dataset.tab).join();"
          " document.querySelector('.gm-tab[data-tab=fixture]').click(); const fx = !!document.querySelector('.gm-tabbody .fx-tab');"
          " document.querySelector('.gm-tab[data-tab=controls]').click(); document.querySelector('[data-rebind=forward]').click(); k('keydown', 'i'); k('keyup', 'i');"
          " const cap = document.querySelector('[data-rebind=forward]').textContent; document.querySelector('.gm-gear').click(); await T(200);"
          " const walk = async (key) => { const p = [G.px, G.py], d = () => Math.hypot(G.px - p[0], G.py - p[1]); G.canvas.focus(); k('keydown', key); for (let i = 0; i < 40 && d() < 1.5; i++) await T(200); k('keyup', key); await T(600); return Math.round(d() * 10) / 10; }; /* (held until 1.5 m or 8 s: CI's slow frames run the game slower than the clock) */"
          " const byI = await walk('i'), byW = await walk('w');"
          " document.querySelector('.gm-gear').click(); document.querySelector('[data-resetkeys]').click(); const back = document.querySelector('[data-rebind=forward]').textContent;"
          " document.querySelector('.gm-tab[data-tab=display]').click(); const v = document.querySelector('.gm-tabbody [name=view]'); v.value = 'cinema'; v.dispatchEvent(new Event('change'));"
          " const fov = G.fov; /* (the view's field of view; the camera eases to it) */ v.value = 'explore'; v.dispatchEvent(new Event('change')); document.querySelector('.gm-gear').click();"
          " return { top, emo, open, tabs, fx, cap, byI, byW, back, fov }; })()")
CHECKS.append(dict(name="look3d: one ⚙️ holds the buttons and the tabs (a registered tab shows); Forward rebinds to I and resets to W; the Cinematic view; no emotes; the welcome card goes by itself; the sources one line, the note one click away",
                   url="#game=hn", ready="!!window.__app", init=_SAVE + "; localStorage.removeItem('vnciv-game-keys'); localStorage.removeItem('vnciv-game-view')",
                   steps=[_LOADED, ("save", "card0", "!document.querySelector('.gm-card').hidden"), ("wait", 1500, "the player's first view after the load"),
                          ("save", "src", "(() => { const g = document.querySelector('.gm-gear'), n = document.querySelector('.gm-note'), b = document.querySelector('.gm-srcbtn'); g.click(); const h0 = n.offsetHeight; b.click(); const h1 = n.offsetHeight; b.click(); g.click(); return [h0, h1 > 0, /OpenStreetMap/.test(b.textContent)]; })()"), ("save", "r", _PANEL), ("until", "document.querySelector('.gm-card').hidden", 30000), ("save", "card1", "document.querySelector('.gm-card').hidden"),
                          ("js", "localStorage.removeItem('vnciv-game-keys'); localStorage.removeItem('vnciv-game-view'); __game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.top <= 3 && S.r.emo === 0 && S.r.open && ['controls', 'display', 'online', 'fixture'].every((x) => S.r.tabs.split(',').includes(x)) && S.r.fx && S.r.cap === 'I' && S.r.byI > 1 && S.r.byW < 0.3"
                          " && S.r.back === 'W' && S.r.fov === 30 && S.card0 && S.card1 && S.src[0] === 0 && S.src[1] && S.src[2] || (console.log(JSON.stringify(S)), false)"))
# The HUD (owner 2026-12-06): a round minimap with pixels drawn (not one flat colour) and the N badge moving as the view
# turns (heading-up), the street under the player in capitals and its ward ("Phường Hoàn Kiếm, Hà Nội": two-level, no
# district), the clock at the fixed hour, a landmark's name in the middle on arrival, M the scene's map (a dialog with
# its canvas; the player stays put), Y north-up.
_HUD = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), k = (key) => { dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })); };"
        " await G.hudP; await G.minimap.ready; G.setHour(9.5); G.px = 133; G.py = -77; G.yaw = 0;"
        " const txt = (q) => document.querySelector(q).textContent; for (let i = 0; i < 50 && !(txt('.gm-street') && /Phường/.test(txt('.gm-ward')) && txt('.gm-clock b') === '09:30'); i++) await T(200); /* (the HUD's own state, not a fixed sleep) */"
        " const cv = document.querySelector('.gm-mini canvas'), d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, cols = new Set(); for (let i = 0; i < d.length; i += 4 * 97) cols.add(d[i] >> 4 << 8 | d[i + 1] >> 4 << 4 | d[i + 2] >> 4);"
        " const b0 = document.querySelector('.gm-nbadge').style.transform; G.yaw = 1.5; for (let i = 0; i < 25 && document.querySelector('.gm-nbadge').style.transform === b0; i++) await T(200); const b1 = document.querySelector('.gm-nbadge').style.transform;"
        " const street = document.querySelector('.gm-street').textContent, ward = document.querySelector('.gm-ward').textContent, clock = document.querySelector('.gm-clock b').textContent;"
        " const p0 = [G.px, G.py]; k('m'); await T(300); const map = !!document.querySelector('.gm-dialog:not([hidden]) canvas.gm-bigmap'); await T(600); const stay = Math.hypot(G.px - p0[0], G.py - p0[1]) < 0.5; G.closeDialog(); /* (M on the street, standing still: the map never moves the player) */"
        " /* (a landmark on land: one in a lake, like Tháp Rùa, puts the player ashore at once, out of its reach, before the near check runs on a slow page) */ let lm = null, lt = ''; for (const it of G.world.items.filter((i) => i.kind === 'landmark').sort((p, q) => Math.hypot(p.x - G.px, p.y - G.py) - Math.hypot(q.x - G.px, q.y - G.py)).slice(0, 8)) { G.px = it.x; G.py = it.y - Math.min(3, it.r / 2); for (let i = 0; i < 25 && document.querySelector('.gm-lmtitle').hidden; i++) await T(200); const title = document.querySelector('.gm-lmtitle'); if (!title.hidden) { lm = it.data; lt = title.textContent; break; } }"
        " k('y'); await T(300); const nu = G.minimap.north; k('y'); /* (the ward in at most 2 lines, the longest kind: TP.HCM's; the weather and °C beside the clock when the file is fresh) */ const wd = document.querySelector('.gm-ward'); wd.textContent = 'Phường Sài Gòn, TP. Hồ Chí Minh'; const wl = Math.round(wd.getBoundingClientRect().height / parseFloat(getComputedStyle(wd).lineHeight || 15)); G.clock = { ...G.clock, weather: { stale: false, value: { t: 31.4, cloud: 80, mm: 0 } } }; for (let i = 0; i < 25 && !/°C/.test(txt('.gm-clock small')); i++) await T(200); const wx = txt('.gm-clock small');"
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
         " const seg = (() => { for (const r of G.C.roads) { if (r[0] > 3) continue; for (let i = 1; i + 3 < r.length; i += 2) { const [ax, ay, bx, by] = r.slice(i, i + 4); if (Math.hypot(bx - ax, by - ay) > 160 && Math.max(Math.abs(ax), Math.abs(ay)) < 600) return [ax, ay, bx, by]; } } return null; })();"
         " if (seg) { const L = Math.hypot(seg[2] - seg[0], seg[3] - seg[1]), ux = (seg[2] - seg[0]) / L, uy = (seg[3] - seg[1]) / L; G.px = seg[0] + ux * 4 + uy * 3; G.py = seg[1] + uy * 4 - ux * 3; G.yaw = G.ph = Math.atan2(ux, uy); await T(1500); } /* (a straight street 160 m long: room for the pace and the boost) */"
         " const offer = G.near?.kind === 'callbike' ? /B/.test(document.querySelector('.gm-prompt').textContent) : !!G.near; /* (something else near takes the prompt) */"
         " k('keydown', 'b'); k('keyup', 'b'); await T(400); const b = G.myBike(), d = b ? Math.round(Math.hypot(b.x - G.px, b.y - G.py) * 10) / 10 : null;"
         " k('keydown', 'e'); k('keyup', 'e'); await T(600); const kind = G.live.car?.st.kind;"
         " return { offer, d, kind }; })()")
_SPD = "Math.round(Math.abs(__game.live.car.st.v) * 100) / 100"
_RIDE = lambda keys: ("(() => { const G = __game, k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true })); dispatchEvent(new Event('blur'));"
                      f" for (const key of {keys!r}) k('keydown', key); let ts = performance.now(), top = 0;"
                      " for (let i = 0; i < 180; i++) { G.update(1 / 30, (ts += 1000 / 30)); top = Math.max(top, Math.abs(G.live.car.st.v)); }"
                      " return { v: Math.round(Math.abs(G.live.car.st.v) * 100) / 100, top: Math.round(top * 100) / 100 }; })()")
CHECKS.append(dict(name="look3d: B calls the player's bicycle beside them, E gets on, 9.5 m/s pedalling and 12.7 boosted; the bottom and hair colour choices",
                   url="#game=hn", ready="!!window.__app", init=_SAVE,
                   steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _BIKE),
                          ("save", "pace", _RIDE(["w"])), ("save", "boost", _RIDE(["w", "Shift"])),
                          ("js", _K + " __k('keyup', 'w'); __k('keyup', 'Shift'); dispatchEvent(new Event('focus')); __game.live.car.st.v = 0; __k('keydown', 'e'); __k('keyup', 'e')"), ("wait", 800, "off the bike"),
                          ("save", "left", "!__game.live.car && !!__game.myBike()"),
                          ("save", "dlg", "(__game.charDialog(false), [!!document.querySelector('.gm-dialog [data-look=bottom]'), !!document.querySelector('.gm-dialog [data-look=hairc]')])"),
                          ("js", "__game.closeDialog(); __game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.offer && S.r.d !== null && S.r.d < 2.2 && S.r.kind === 'bicycle' && S.pace.v > 9.3 && S.pace.top <= 9.51 && S.boost.v > 12.4 && S.boost.top <= 12.71 && S.left && S.dlg[0] && S.dlg[1] || (console.log(JSON.stringify(S)), false)"))
# Statues and park grass (owner 2026-12-06): Hoàn Kiếm's "Tượng đài Lý Thái Tổ" (landmarks.json, tier C) stands on its
# plinth (C.statues; the plinth is solid: no walking through it); a desktop grows grass blades on a city park's lawn
# (cover.js inside the square: instances while the player stands in a park).
_STATUE = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), s = G.C.statues.find((r) => r.name === 'Tượng đài Lý Thái Tổ');"
           " const solid = !!s && !!G.world.solid(s.x, s.y, 0.5);"
           " const pk = G.C.parks.map((p) => { let x = 0, y = 0, n = p.length / 2; for (let i = 0; i < p.length; i += 2) { x += p[i]; y += p[i + 1]; } return [x / n, y / n]; }).filter(([x, y]) => G.stream?.inPark?.(x, y) != null).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0];"
           " if (pk) { G.px = pk[0]; G.py = pk[1]; } for (let i = 0; i < 60 && !(G.stream?.cover?.stats().instances > 0); i++) await T(500);"
           " return { statue: !!s, solid, park: !!pk, grass: G.stream?.cover?.stats().instances || 0 }; })()")
CHECKS.append(dict(name="look3d: the Lý Thái Tổ statue stands (solid plinth); grass blades on a city park's lawn (desktop)",
                   url="#game=hn", ready="!!window.__app", init=_SAVE,
                   steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _STATUE), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.statue && S.r.solid && S.r.park && S.r.grass > 50 || (console.log(JSON.stringify(S)), false)"))
# The frame cap with no choice saved (owner 2026-12-06): a desktop draws 60 fps while a key is held and drops to 30
# once idle (3 s); a phone stays at 30 whatever it does; a saved choice wins (the check above).
_FPS = "Math.round(__game.frameMs * 10) / 10"
CHECKS.append(dict(name="look3d: auto frame cap: a desktop 60 fps while a key is held, 30 after 3 s idle",
                   url="#game=hn", ready="!!window.__app", init=_SAVE + "; localStorage.removeItem('vnciv-game-fps')",
                   steps=[_LOADED, ("wait", 3500, "idle after the load"), ("save", "idle0", _FPS),
                          ("js", _K + " __k('keydown', 'w')"), ("wait", 500, "a key held"), ("save", "held", _FPS),
                          ("js", "__k('keyup', 'w')"), ("wait", 1000, "just let go"), ("save", "after1", _FPS),
                          ("wait", 3000, "idle"), ("save", "idle", _FPS),
                          ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.idle0 === 33.3 && S.held === 16.7 && S.after1 === 16.7 && S.idle === 33.3 || (console.log(JSON.stringify(S)), false)"))
CHECKS.append(dict(name="look3d: auto frame cap: a phone stays at 30 fps while a key is held",
                   url="#game=hn", vp=(390, 844), phone=True, ready="!!window.__app", init=_SAVE + "; localStorage.removeItem('vnciv-game-fps')",
                   steps=[_LOADED, ("js", _K + " __k('keydown', 'w')"), ("wait", 500, "a key held"), ("save", "held", _FPS),
                          ("js", "__k('keyup', 'w'); __game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.held === 33.3 || (console.log(JSON.stringify(S)), false)"))
# Small water (owner 2026-12-06, the plaza pool in front of the HCM People's Committee read as a pale sheet): the water's
# shore line and band are drawn only where open water lies within SHORE.m (world/materials.js SHORE, the same test as the
# shader, on the ground bake's CPU copy); every pool and pond under 300 m² of the scene gets neither, and a lake keeps them.
_WATER = ("(async () => { const G = __game, { SHORE } = await import('./js/ext/game/world/materials.js'); let m = null; G.world.scene.traverse((o) => { if (!m && o.material?.userData?.gm?.kind === 'water') m = o.material; });"
          " const im = m.uniforms.uGB.value.image, H = m.uniforms.uGHalf.value, W = im.width, Hh = im.height, D = im.data;"
          " const b = (x, y) => D[(Math.min(Hh - 1, Math.max(0, Math.floor((H + y) / (2 * H) * Hh))) * W + Math.min(W - 1, Math.max(0, Math.floor((x + H) / (2 * H) * W)))) * 4 + 2] / 255;"
          " const R = SHORE.m, [o0, o1] = SHORE.open, open = (x, y) => { const v = Math.min(b(x, y), b(x + R, y), b(x - R, y), b(x, y + R), b(x, y - R)), t = Math.min(1, Math.max(0, (v - o0) / (o1 - o0))); return t * t * (3 - 2 * t); };"
          " const rows = G.C.water.map((w) => { let a = 0, cx = 0, cy = 0; const n = w.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += w[2 * i] * w[2 * j + 1] - w[2 * j] * w[2 * i + 1]; cx += w[2 * i]; cy += w[2 * i + 1]; } return [Math.abs(a) / 2, open(cx / n, cy / n)]; });"
          " const small = rows.filter((r) => r[0] < 300); return { small: small.length, lit: small.filter((r) => r[1] > 0.05).length, lake: Math.max(...rows.filter((r) => r[0] > 50000).map((r) => r[1])) }; })()")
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
# The HUD on a phone (390 px: the top bar wraps to two rows): the minimap, the street and ward and the clock clear of the
# top bar's chips and of the welcome card, and of each other.
_HUDPHONE = ("(async () => { const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)); await G.hudP; await G.minimap.ready;"
             " for (let i = 0; i < 50 && !document.querySelector('.gm-street').textContent; i++) await T(200);"
             " const box = (e) => e.getBoundingClientRect(), vis = (e) => { const r = box(e); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };"
             " const hud = ['.gm-mini', '.gm-place', '.gm-clock'].map((q) => document.querySelector(q)), other = [...document.querySelectorAll('.gm-top *'), document.querySelector('.gm-card')].filter((e) => e && vis(e));"
             " const hit = (a, b) => { const p = box(a), q = box(b); return p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1; };"
             " const bad = []; hud.forEach((h, i) => { for (const o of other) if (hit(h, o)) bad.push(h.className + ' × ' + o.className); for (const g of hud.slice(i + 1)) if (hit(h, g)) bad.push(h.className + ' × ' + g.className); });"
             " return { bad, n: other.length, card: !!document.querySelector('.gm-card') && vis(document.querySelector('.gm-card')) }; })()")
CHECKS.append(dict(name="look3d (phone): the HUD clear of the top bar, the welcome card and itself",
                   url="#game=hn", vp=(390, 844), phone=True, ready="!!window.__app", init=_SAVE + "; localStorage.setItem('vnciv-lang', 'vi')",  # (Vietnamese: the owner's, and the longer chips)
                   steps=[_LOADED, ("wait", 1500, "the player's first view after the load"), ("save", "r", _HUDPHONE), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r.n > 3 && S.r.bad.length === 0 || (console.log(JSON.stringify(S)), false)"))
