"""tools/regress checks: the role-play's first view (loop3d)."""
from regress.common import *  # noqa: F401,F403 (the shared helpers: READY, CLOCK, idle, overlaps, sweep, …)

# The start (systems/start.js) is a real sidewalk spot, never the (0, 0) fallback (Đà Nẵng's centre is the Dragon
# Bridge: hundreds of wet candidates came first), and the crowns near the camera (within 15 m) cover at most 10 % of the
# first view (hn: one hung over the top right third; a tree-lined street's farther canopy is the street, not a fault):
# rays through a 48 × 30 grid of the screen against the spheres of flora.js's crowns query, the one start.js uses. Hà Nội
# opens with Hồ Hoàn Kiếm in frame (Tháp Rùa, Đền Ngọc Sơn, Cầu Thê Húc or Tháp Hòa Phong) and in sight: no building on the
# line from the camera to it, short of its last 45 m (projection alone passed Tháp Hòa Phong behind a block 330 m off).
# Every scene opens on an open street: 40 m clear ahead of the player (hcm faced the museum's side wall 20 m off).
_CROWN = ("(async () => { const T = await import('./js/vendor/three/three.module.js'); const G = __game, w = G.world, c = w.camera.position;"
          " const all = w.crowns(c.x, -c.z, 40), m = Math.min(1e9, ...all.map((k) => Math.hypot(k[0] - c.x, k[2] + c.z)));"
          " const S = all.filter((k) => Math.hypot(k[0] - c.x, k[1] - c.y, k[2] + c.z) < 15 + k[3]).map(([x, y, n, r]) => new T.Sphere(new T.Vector3(x, y, -n), r));"
          " const rc = new T.Raycaster(); let hit = 0, n = 0;"
          " for (let i = 0; i < 48; i++) for (let j = 0; j < 30; j++) { n++; rc.setFromCamera(new T.Vector2((i + 0.5) / 24 - 1, 1 - (j + 0.5) / 15), w.camera);"
          "  if (S.some((s) => rc.ray.intersectsSphere(s))) hit++; }"
          " const lm = (G.C.landmarks || []).some((l) => { const v = new T.Vector3(l.x, w.ground ? w.ground(l.x, l.y) + 8 : 8, -l.y).project(w.camera); const dl = Math.hypot(l.x - c.x, l.y + c.z); return v.z < 1 && Math.abs(v.x) < 0.95 && Math.abs(v.y) < 0.95 && /Rùa|Ngọc Sơn|Thê Húc|Hòa Phong/.test(l.name) && w.block.ray(c.x, -c.z, c.y - w.ground(c.x, -c.z), l.x, l.y, 6) > 1 - 45 / dl; });"
          " return [G.world.start.sc, Math.round(m * 10) / 10, Math.round(hit / n * 1000) / 10, lm, Math.round(w.space.clear(G.world.start.x, G.world.start.y) * 10) / 10, Math.round(60 * w.block.ray(G.px, G.py, 3, G.px + 60 * Math.sin(G.yaw), G.py + 60 * Math.cos(G.yaw), 3, 1))]; })()")
# (the camera eases into its first view after the load; the checks measure that view, not a state to wait on)
FIRST_VIEW = "the player's first view after the load"
CHECKS = [
    *[dict(name=f"camera3d: first entry in {city} starts on a sidewalk spot facing 40 m of open street, near crowns ≤ 10 % of the view{' with the lake in frame' if city == 'hn' else ''}",
         url=f"#game={city}", init=f"localStorage.setItem('vnciv-game', JSON.stringify({{v: 1, char: {{name: 'Lan', home: 'HN', look: '021050'}}, stamps: {{}}, city: '{city}'}}))",
         ready="!!window.__app", steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, FIRST_VIEW),  # (a scene build on a loaded machine)
                ("save", "r", _CROWN), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect=f"S.r[0] > 0 && S.r[2] <= 10 && S.r[4] > 0 && S.r[5] >= 40 {'&& S.r[3] ' if city == 'hn' else ''}|| (console.log(JSON.stringify(S.r)), false)")
    for city in ("hn", "dn", "hcm", "hue")],
    # the view stays where the player turned it: Z / X orbit, and walking (forward and a side) no longer swings it back
    # behind for 4 s after the last look-around (waits on the turn and the walk, not on time: CI's runners draw a few frames a second, and one stalled frame there
    # may let the view follow for that frame: 0.16 rad of a 0.8 rad swing back) (the owner: "the camera can't rotate 360°"); V brings it behind again
    dict(name="camera3d: orbit with Z, then walk forward-left: the view keeps its turn; V puts it behind the player",
         url="#game=hn", ready="!!window.__app",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, FIRST_VIEW),
                ("js", "window.__k = (t, key) => dispatchEvent(new KeyboardEvent(t, { key, bubbles: true })); window.__y0 = __game.yaw; __k('keydown', 'z')"), ("until", "Math.abs(__game.yaw - __y0) > 0.3", 20000),
                ("js", "__k('keyup', 'z'); window.__y1 = __game.yaw; window.__p0 = [__game.px, __game.py]; __k('keydown', 'w'); __k('keydown', 'a')"), ("wait", 1500, "the walk: w and a held 1.5 s"),
                ("js", "__k('keyup', 'w'); __k('keyup', 'a'); window.__y2 = __game.yaw; window.__moved = Math.hypot(__game.px - __p0[0], __game.py - __p0[1]); __k('keydown', 'v'); __k('keyup', 'v')"), ("wait", 300),
                ("save", "r", "[__y0, __y1, __y2, __moved, __game.yaw, __game.ph]"), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
         expect="Math.abs(S.r[1] - S.r[0]) > 0.15 && Math.abs(S.r[2] - S.r[1]) < 0.2 && S.r[3] > 0.1 && Math.abs(S.r[4] - S.r[5]) < 0.01 || (console.log(JSON.stringify(S.r)), false)"),
    # the camera views (owner 2026-12-06): O puts the rig over the right shoulder, then the
    # left, then centred again; L steps through the view presets (⚙️ Display: Cinematic 30°, …, back to Explore 55°) and
    # keeps the choice; I is first person (the eye 1.6 m up at the player, the body hidden; a walk keeps the eye on the
    # head) and I again is back behind; on a touch screen the 👁 button does I's work. Each view eases in (the pivot's
    # CAM_LAG, the field of view's 0.3 s, the arm's way out), so the check runs in game time: the window blurred (no drawn
    # frames), the mode's own update stepped at 30 Hz for a set game time after each key (a software-drawn runner draws
    # ~2 frames a second with each dt capped at 0.1 s: wall-clock waits on the eases timed out there, as the bike's did)
    dict(name="camera3d: views: O over the right shoulder, the left, centred; L the next view preset (kept); I first person (eye at 1.6 m, body hidden, follows a walk) and back; the 👁 button",
         url="#game=hn", ready="!!window.__app",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, FIRST_VIEW),
                ("js", "window.__k = (key) => { dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })); dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true })); };"
                       " window.__c = () => { const G = __game, c = G.world.camera, g = G.world.surface(G.px, G.py), sy = Math.sin(G.yaw), cy = Math.cos(G.yaw), dx = c.position.x - G.px, dy = -c.position.z - G.py;"
                       " return { back: -(dx * sy + dy * cy), side: dx * cy - dy * sy, up: c.position.y - g, me: G.me.visible }; };"
                       " dispatchEvent(new Event('blur')); window.__ts = performance.now() / 1000;"
                       " window.__step = (s) => { for (let i = 0; i < s * 30; i++) __game.update(1 / 30, (__ts += 1 / 30)); };"),
                ("save", "right", "(__k('o'), __step(2), __c().side)"),
                ("save", "left", "(__k('o'), __step(2), __c().side)"),
                ("save", "centre", "(__k('o'), __step(2), __c().side)"),
                ("save", "cinema", "(__k('l'), __step(2), [localStorage.getItem('vnciv-game-view'), Math.round(__game.world.camera.fov)])"),
                ("save", "explore", "(__k('l'), __k('l'), __k('l'), __step(2), [localStorage.getItem('vnciv-game-view'), __game.world.camera.fov])"),
                ("save", "fp", "(__k('i'), __step(1), [__c().me, !!__game.fp, __c().up, __c().back])"),
                ("save", "walk", "(() => { const p0 = [__game.px, __game.py]; __game.yaw = __game.ph; dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true })); __step(3);"
                                 " dispatchEvent(new KeyboardEvent('keyup', { key: 'w', bubbles: true })); __step(0.3); const c = __c();"
                                 " return [Math.abs(c.back) < 0.05 && Math.abs(c.side) < 0.05 && Math.abs(c.up - 1.6) < 0.05, c.me, Math.hypot(__game.px - p0[0], __game.py - p0[1])]; })()"),
                ("save", "tp", "(__k('i'), __step(2), [__c().me, __c().back])"),
                ("save", "btn", "(document.querySelector('.gm-fpbtn').click(), __step(1), [document.querySelector('.gm-fpbtn').getAttribute('aria-pressed'), __c().up])"),
                ("js", "document.querySelector('.gm-fpbtn').click(); localStorage.removeItem('vnciv-game-view'); dispatchEvent(new Event('focus')); __game.exit()"), ("wait", 800, TEARDOWN)],
         expect="S.right > 0.5 && S.left < -0.5 && Math.abs(S.centre) < 0.05 && S.cinema[0] === 'cinema' && S.cinema[1] === 30 && S.explore[0] === 'explore' && S.explore[1] > 54"
                " && S.fp[0] === false && S.fp[1] === true && Math.abs(S.fp[2] - 1.6) < 0.05 && Math.abs(S.fp[3]) < 0.05"
                " && S.walk[0] === true && S.walk[1] === false && S.walk[2] > 2 && S.tp[0] === true && S.tp[1] > 3 && S.btn[0] === 'true' && Math.abs(S.btn[1] - 1.6) < 0.05 || (console.log(JSON.stringify(S)), false)"),
]
# The player never passes through a thing (owner 2026-12-01): walking north into a street tree on the square (world/place.js
# occupancy) and into one on a street tile off the square (detail/draw.js solid) stops short of its trunk; a sidewalk walker
# (systems/walkers.js walkerAt) and a group's stroller (life3d strollerAt: a park's evening loop, hn at 19:00) block a
# step toward them
_INTO = ("(async () => { const G = __game, W = G.world, T = (ms) => new Promise((ok) => setTimeout(ok, ms)), keys = (d) => dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { key: 'w', bubbles: true }));"
         " const walkInto = async (x, y) => { G.px = x; G.py = y - 3; G.yaw = G.ph = 0; await T(400); keys(true); await T(2500); keys(false); await T(200); return Math.round(Math.hypot(G.px - x, G.py - y) * 100) / 100; };"
         " const c = W.crowns(G.px, G.py, 60).map((k) => [Math.hypot(k[0] - G.px, k[2] - G.py), k]).sort((a, b) => a[0] - b[0])[0][1];"
         " const sq = await walkInto(c[0], c[2]);"
         " const hs = G.C.half_m; G.px = hs + 160; G.py = 0; await T(8000);"
         " let off = null; for (let t0 = Date.now(); !off && Date.now() - t0 < 60000; await T(off ? 0 : 3000)) for (let dx = -300; dx <= 300 && !off; dx += 2) for (let dy = -300; dy <= 300 && !off; dy += 2) { const x = hs + 160 + dx, y = dy; if (!W.solid(x, y, 0.3) || W.block.hit(x, y, 0.6)) continue; let c = null; for (let a = -0.4; a <= 0.4 && !c; a += 0.1) for (let b = -0.4; b <= 0.4 && !c; b += 0.1) if (W.solid(x + a, y + b, 0.02)) c = [x + a, y + b]; if (c && !W.solid(c[0], c[1] - 3, 0.6) && !W.block.hit(c[0], c[1] - 1.5, 0.6)) off = c; }"
         " const tile = off ? await walkInto(off[0], off[1]) : null;"
         " G.px = 0; G.py = 0; await T(3000); const L = W.walkers(Date.now() / 1000)[5], wk = [W.solid(L.x, L.y - 0.5, 0.4, null, null, L.x, L.y - 2), W.solid(L.x, L.y - 0.6, 0.4, null, null, L.x, L.y - 0.5)];"
         " G.setHour(19); G.px = -757; G.py = -1385; await T(4000); const st = (G.live.life?.strollers?.() || [])[0], sw = st ? [W.solid(st[0], st[1] - 0.5, 0.4, null, null, st[0], st[1] - 2), W.solid(st[0], st[1] - 0.6, 0.4, null, null, st[0], st[1] - 0.5)] : null;"
         " return [sq, tile, wk, sw]; })()")
CHECKS.append(dict(name="camera3d: the player stops at a street tree on the square and off it, and a step into a sidewalk walker or a group's stroller is blocked",
                   url="#game=hn", ready="!!window.__app",
                   init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
                   steps=[("until", "window.__game && __game.world && document.querySelector('.gm-loading').hidden", 180000), ("wait", 1500, FIRST_VIEW),
                          ("save", "r", _INTO), ("js", "__game.exit()"), ("wait", 800, TEARDOWN)],
                   expect="S.r[0] >= 0.6 && S.r[1] !== null && S.r[1] >= 0.4 && S.r[2][0] === true && S.r[2][1] === false && S.r[3] && S.r[3][0] === true && S.r[3][1] === false || (console.log(JSON.stringify(S.r)), false)"))
