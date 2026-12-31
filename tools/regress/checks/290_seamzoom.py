"""tools/regress checks: the seamless zoom (on by default on a computer, ?seamless=0 turns it off; web/js/ext/twofive/seam.js, ext/game/flight.js): one more step of the
wheel at the map's last level leads down to the street under the pointer, however long the city takes to get ready; Esc leads
back to the map over the same place; (run with STUTTER=1: the machine's own GPU. Without one no city is built: NOT RUN) no loading screen and no second canvas on the way. And what the owner's first tries met: no bare ground
while the 2.5D squares come in, a step of the wheel kept from the first moment, five free metres before the player, no car on
the pavement, a quick way up after a walk, by Esc and by the wheel."""
import os

from regress.common import *  # noqa: F401,F403

_WHEEL = "document.elementFromPoint(innerWidth / 2, innerHeight / 2 + 20).dispatchEvent(new WheelEvent('wheel', {deltaY: -120, clientX: innerWidth / 2, clientY: innerHeight / 2 + 20, bubbles: true, cancelable: true}))"
_OUT = _WHEEL.replace("-120", "240")
_KEY = "((t) => window.dispatchEvent(new KeyboardEvent(t, {key: 'w', code: 'KeyW', bubbles: true})))"
_NO = "__app.seam?.state === 'failed'"  # (a machine whose city cannot be drawn: the map stays, said by the seam itself)
_N = int(os.environ.get("FLIGHT_CYCLES", "3"))

CHECKS = [
    dict(
        name="seamless zoom: by keyboard alone: + at the closest zoom leads down to the street, Esc back to the map",
        url="?twofive=1&hour=10#at=4590.25,7226.15,10", ready="Boolean(window.__app?.cam)",
        steps=[("until", "__app.cam.maxScale >= 160", 120000), ("js", "document.querySelector('.zb-in').focus()"),
               ("js", "window.__k = setInterval(() => { if (window.__game || __app.seam?.state === 'failed') return clearInterval(__k); dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })); }, 700)"), # (a person presses on until it goes)
               ("until", "(window.__game && !__game.below && !__game.flight) || " + _NO, 400000),
               ("save", "down", "window.__game ? Math.hypot(__game.px - 484, __game.py - 108) : null"),
               ("js", "clearInterval(__k); dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))"),
               ("until", "!window.__game || __game.below || !!__app.seam?.near", 60000), ("save", "scale", "__app.cam.scale"), ("until", "document.activeElement === document.querySelector('.zb-in') || " + _NO, 30000)], # (the focus is back on the + he went down by)
        expect="S.down !== null && S.down < 60 && S.scale >= 100 || (console.log(JSON.stringify(S)), false)"),
    dict(
        name="seamless zoom: one step past the map's last level lands in the street under the pointer (Tôn Thất Thiệp), without a loading screen; Esc leads back over the same place",
        url="?twofive=1&hour=10#at=4590.25,7226.15,10.79", ready="Boolean(window.__app?.cam)",
        steps=[
            ("js", "window.__load = 0; (function f() { const l = document.querySelector('.gm-loading'); if (l && !l.hidden && l.checkVisibility({opacityProperty: true, visibilityProperty: true}) && window.__game && !__game.below) __load++; requestAnimationFrame(f); })()"),
            ("until", "__app.cam.maxScale >= 160 && __app.cam.scale >= 158", 120000),
            ("save", "early", "__app.seam?.state !== 'ready'"),
            ("js", _WHEEL),  # (once, however early: the wish is kept)
            ("until", "(window.__game && !__game.below && !__game.flight) || " + _NO, 400000),
            ("save", "down", "window.__game ? [Math.hypot(__game.px - 484, __game.py - 83), __game.world.space.clear(__game.px, __game.py), __load, __game.px, __game.py] : null"),
            # (484, 83): the pointer's own place, 20 px under the picture's middle at 160 px a unit of 200 m
            ("save", "ahead", "(() => { const G = window.__game; if (!G) return 9; let s = 0; while (s < 8 && !G.world.solidStill(G.px + Math.sin(G.yaw) * (s + 1), G.py + Math.cos(G.yaw) * (s + 1), 0.4)) s++; return s; })()"),
            ("until", "!window.__game || __game.live?.parked?.length || " + _NO, 60000),
            ("save", "cars", "window.__game ? __game.live.parked.filter((p) => /sedan|suv|hatch|mpv|taxi|pickup/.test(p.kind) && !p.fall && __game.world.space.clear(p.x, p.y) > 0).length : 0"),
            ("js", f"window.__game && {_KEY}('keydown')"), ("wait", 5000), ("js", f"window.__game && {_KEY}('keyup')"),
            # (the 2.5D world is dropped 3 s after it was last drawn: the street squares' mask must stay the game's, or the country's own woods stand over them, in the camera's face)
            ("js", "import('./js/ext/game/detail/mask.js').then((m) => { window.__mask = m.DET; })"), ("until", "window.__mask?.uDetN.value > 0", 60000), ("wait", 4000, "the 2.5D world is dropped 3 s after it was last drawn: the mask must outlive that"),
            ("save", "mask", "window.__mask.uDetN.value"),
            ("js", "window.__t = performance.now(); window.__up = 0; (function f() { if (window.__game?.flight?.go || !window.__game || __game.below) __up = performance.now() - __t; else setTimeout(f, 20); })(); window.__game && window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}))"),
            ("until", "!window.__game || __game.below", 120000),
            ("save", "upMs", "__up"),
            ("save", "up", "[__app.cam.x, __app.cam.y, __app.cam.scale]"),
            ("until", "__app.seam?.state === 'ready' || " + _NO, 120000), ("wait", 1500, "a person looks before the next step of the wheel"),
            ("js", _WHEEL), ("until", "(window.__game && !__game.below && !__game.flight) || " + _NO, 400000), ("wait", 1500, "a person looks before the next step of the wheel"),
            ("js", "window.__out = setInterval(() => { if (!window.__game || __game.below || __game.flight) clearInterval(__out); else " + _OUT + "; }, 250)"),
            ("until", "!window.__game || __game.below", 120000), ("js", "clearInterval(__out)"),
        ],
        expect="(S.down && S.down[0] < 45 && S.down[1] > 0.3 && S.down[2] === 0 && S.early && S.ahead >= 5 && S.cars === 0 && S.upMs < 4000 && S.mask > 0 && Math.hypot(S.up[0] - 4590.25, S.up[1] - 7226.15) < 0.4) || (console.log(JSON.stringify(S)), false)",
    ),
    dict(
        name="seamless zoom: moving the 2.5D view leaves no bare ground: the flat map stays under a square until its 2.5D picture stands",
        url="?twofive=1&hour=10#at=4587.89,7226.7,10.79", ready="Boolean(window.__app?.cam)",
        steps=[
            ("until", "__app.atlas25d?.stats.whole || " + _NO, 180000),
            # the share of 40 px squares of the picture that hold one flat colour, every 0.4 s
            ("js", """window.__bare = []; window.__took = setInterval(() => { const W = innerWidth, H = innerHeight, c = Object.assign(document.createElement('canvas'), {width: W, height: H}), x = c.getContext('2d', {willReadFrequently: true});
              for (const q of document.querySelectorAll('canvas')) { const r = q.getBoundingClientRect(); if (r.width > W * 0.9 && q.checkVisibility()) x.drawImage(q, r.x, r.y, r.width, r.height); }
              const d = x.getImageData(0, 0, W, H).data; let n = 0, t = 0; for (let j = 80; j + 40 < H; j += 40) for (let i = 0; i + 40 < W; i += 40) { let lo = 255, hi = 0; for (let b = 2; b < 40; b += 4) for (let a = 2; a < 40; a += 4) { const v = d[((j + b) * W + i + a) * 4 + 1]; lo = Math.min(lo, v); hi = Math.max(hi, v); } t++; n += hi - lo < 6; } __bare.push(+(n / t).toFixed(3)); }, 400)"""),
            ("js", f"{_KEY}('keydown')"), ("wait", 5000), ("js", f"{_KEY}('keyup')"), ("wait", 3000), ("js", "clearInterval(__took)"),
        ],
        expect="(__bare.length > 5 && Math.max(...__bare) < 0.1) || (console.log(JSON.stringify(__bare)), false)",
    ),
    # down and up again and again at three places: Esc and the wheel in turn, a walk in between (FLIGHT_CYCLES=10 before a release)
    *[dict(
        name=f"seamless zoom: {_N} times down to the street and back up without a failure ({place})",
        url=f"?twofive=1&hour=10#at={at},10.79", ready="Boolean(window.__app?.cam)",
        steps=[
            ("js", """window.__cyc = { n: 0, bad: null, end: false }; (async () => { const T = (ms) => new Promise((ok) => setTimeout(ok, ms)), until = async (what, f, s) => { /* (wall clock: the flight runs in the page's own frames, as for a visitor) */ for (let t = performance.now(); performance.now() - t < s * 1000; await T(200)) if (f()) return; const F = window.__game?.flight; throw new Error(`${what}: ${__app.seam?.state} ${JSON.stringify([window.__game?.below, F?.go, F?.clock, !!F?.lay, F?.dir])}`); };
              const key = (t, k) => window.dispatchEvent(new KeyboardEvent(t, { key: k, bubbles: true })), wheel = (dy) => document.elementFromPoint(innerWidth / 2, innerHeight / 2).dispatchEvent(new WheelEvent('wheel', { deltaY: dy, clientX: innerWidth / 2, clientY: innerHeight / 2, bubbles: true, cancelable: true }));
              const up = () => !window.__game || __game.below, down = () => window.__game && !__game.below && !__game.flight;
              try { for (; __cyc.n < N; __cyc.n++) {
                await until('ready', () => __app.seam?.state === 'failed' || (__app.seam?.near && __app.seam.state === 'ready'), 240); if (__app.seam.state === 'failed') break;
                await T(500); wheel(-240); await until('landing', down, 120);
                if (__cyc.n % 2) { key('keydown', 'w'); await T(3000); key('keyup', 'w'); }
                await T(500); if (__cyc.n % 3 === 2) { for (let i = 0; i < 40 && !__game.flight; i++) { wheel(100); await T(110); } } else key('keydown', 'Escape');
                await until('the map', up, 60); } } catch (e) { __cyc.bad = String(e); } __cyc.end = true; })()""".replace("< N", f"< {_N}")),
            ("until", "__cyc.end", 500000 * _N)],
        expect="!__cyc.bad && __cyc.n === %d || (console.log(JSON.stringify(__cyc)), false)" % _N)
      for place, at in (("Tôn Thất Thiệp", "4590.25,7226.15"), ("Bến Thành", "4587.89,7226.7"), ("Nguyễn Huệ", "4589.6,7227"))],
]
# what the way down leaves behind: the place is kept (nobody was asked who he is), and "Go on playing" in the ⋯ menu leads back to
# it, also while another street is already built unseen under the map
CHECKS.append(dict(
    name="seamless zoom: the place reached by the zoom is kept when the page is closed, and Go on playing leads back to it",
    url="?twofive=1&lang=en&hour=10#at=4590.25,7226.15,10.79", ready="Boolean(window.__app?.cam)",
    steps=[("until", "__app.cam.maxScale >= 160", 120000), ("until", "document.getElementById('btn-resume')"), ("save", "none", "document.getElementById('btn-resume').hidden"),
           ("js", f"window.__w = setInterval(() => {{ if (window.__game && !__game.below) return clearInterval(__w); {_WHEEL}; }}, 700)"),
           ("until", "window.__game && !__game.below && !__game.flight && JSON.parse(localStorage.getItem('vnciv-save'))?.pos", 400000),
           ("save", "at", "[__game.px, __game.py]"), ("save", "kept", "JSON.parse(localStorage.getItem('vnciv-save'))?.pos"),
           ("goto", "?twofive=1&lang=en&hour=10#at=4587.89,7226.7,160"), ("until", "!!window.__game?.below && !!__game.world", 240000),
           ("click", "#btn-more"), ("click", "#btn-resume"),
           ("until", "window.__game && !__game.below && __game.world && !__game.flight && document.querySelector('.gm-loading')?.hidden", 240000),
           ("save", "back", "[__game.px, __game.py]")],
    expect="S.none && S.kept && Math.hypot(S.kept.x - S.at[0], S.kept.y - S.at[1]) < 3 && Math.hypot(S.back[0] - S.at[0], S.back[1] - S.at[1]) < 5 || (console.log(JSON.stringify(S)), false)"))
# a slow line: at rest nothing is built and he is told that he can ask; the step then leads down all the same
CHECKS.append(dict(
    name="seamless zoom: on a slow line the street is built only when asked for, a line says so, and + leads down",
    url="?twofive=1&lang=en&hour=10#at=4590.25,7226.15,10.79", ready="Boolean(window.__app?.cam)",
    init="Object.defineProperty(navigator, 'connection', {value: {saveData: false, effectiveType: '3g', downlink: 0.7}});"
         " { const f = window.fetch; window.fetch = async (u, ...a) => { while (/game\\/far\\.json/.test(String(u?.url || u)) && !window.__allow) await new Promise((ok) => setTimeout(ok, 100)); return f(u, ...a); }; }",
    steps=[("until", "/On a slow connection/.test(document.querySelector('.seam-line:not([hidden])')?.textContent || '')", 180000), ("wait", 5000, "nothing may be built in this time: he has not asked"), ("save", "rest", "[__app.seam.state, __app.seam.quiet, !!window.__game]"),
           ("js", "window.__k = setInterval(() => { if (window.__game) return clearInterval(__k); dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })); }, 700)"),
           ("until", "/still loading: you go down by yourself/.test(document.querySelector('.seam-line:not([hidden])')?.textContent || '')", 180000), ("js", "window.__allow = true"),  # (the far city's list was held back till now)
           ("until", "window.__game && !__game.below && !__game.flight", 400000)],
    expect="S.rest.join() === 'off,0,false' || (console.log(JSON.stringify(S)), false)"))
# the way itself, picture by picture: the camera is never under the ground (at Hạ Long it came down inside the hill, and the sea showed from below), after Esc it moves
# at once, and the still of the street's last picture gives way to the map at once (its 2.5D houses are built on the way up: twofive/seam.js back, atlas25d come)
# and the map stands whole then: its picture as the still goes is its picture 3 s later (__off: the share of 40 px squares whose colour is another; a river's edge was bare
# ground for 0.7 s: 0.06; the films of a right landing: 0). On the way up the map's streets and lakes answer 0.9 s late, as on a slow line: a fast computer hides who asks for them too late.
# The browser's step back comes 0.5 s late too, as on a busy machine: the link it brings slid the map 6 px aside after the still had gone (off 0.03 to 0.07, two landings of five).
# green: the largest share of a picture on the way up that is the street tiles' dark green water (the far sea gave way too early at Song Tử Tây: 0.05 to 0.12; right: under 0.01).
# Not judged at Hạ Long: it is a colour alone, and the typical fronts there (HQ 240) are painted just so: 0.09 of the picture with no water in it; printed all the same
# lost: pictures on the way up in which the mask that keeps the country's houses out of the street tiles was the unseen map's (at Song Tử Tây a church stood in a plain block)
_WAY = """window.__cells = () => { const q = document.getElementById('map'), W = innerWidth, H = innerHeight, c = Object.assign(document.createElement('canvas'), { width: W / 40 | 0, height: H * 0.58 / 40 | 0 }), x = c.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high'; x.drawImage(q, 0, q.height * 0.12, q.width, q.height * 0.58, 0, 0, c.width, c.height); return x.getImageData(0, 0, c.width, c.height).data; };
window.__off = () => { const a = __way.land, b = __cells(); let n = 0; for (let i = 0; i < b.length; i += 4) n += Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 14; delete __way.land; return __way.off = +(n / (b.length / 4)).toFixed(3); };
window.__way = { under: 0, n: 0, move: null, still: 0, lost: 0 }; import('./js/ext/game/detail/mask.js').then((m) => { window.__mask = m.DET; }); (() => { let esc = null, c0, on = null, by; window.__esc = () => { const F = window.fetch; window.fetch = async (u, ...a) => { if (/core\\/roads\\/|lakes/.test(String(u?.url || u))) await new Promise((ok) => setTimeout(ok, 900)); return F(u, ...a); }; const B = history.back.bind(history); history.back = () => setTimeout(B, 500); esc = performance.now(); by = __mask.by; c0 = __game.world.camera.position.clone(); dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); };
  const f = () => { const G = window.__game, W = G?.world, n = performance.now(); if (W && !G.below && G.flight?.go) { const p = W.camera.position; __way.n++; if (p.y < W.ground(p.x, -p.z) + 0.3) __way.under++; if (esc && __mask.by !== by) __way.lost++; }
    if (esc && __way.move === null && W.camera.position.distanceTo(c0) > 0.02) __way.move = Math.round(n - esc);
    if (esc && G && !G.__seen) { G.__seen = 1; const draw = G.render, c = Object.assign(document.createElement('canvas'), { width: 160, height: 100 }), x = c.getContext('2d', { willReadFrequently: true }); let k = 0;
      G.render = function (...a) { const r = draw.apply(this, a); if (this.flight?.go && ++k % 12 === 0) { x.drawImage(this.canvas, 0, 0, 160, 100); const d = x.getImageData(0, 0, 160, 100).data; let g = 0; for (let i = 0; i < d.length; i += 4) g += d[i + 1] > d[i] + 25 && d[i + 2] < d[i + 1] + 12 && d[i + 2] > d[i] + 15 && d[i + 1] < 140; __way.looks = (__way.looks || 0) + 1; __way.green = Math.max(__way.green || 0, +(g / 16000).toFixed(3)); } return r; }; }
    const s = document.getElementById('seam-up'); if (s && s.style.opacity !== '0') { on ??= n; __way.still = Math.round(n - on); } else if (!s && on && !__way.land && __way.off === undefined) __way.land = __cells(); requestAnimationFrame(f); }; requestAnimationFrame(f); })()"""
CHECKS += [dict(name=f"seamless zoom: down and back up the camera stays over the ground, moves within 0.3 s of Esc, and the map takes over within 0.3 s, whole ({place})",
                url=f"?twofive=1&hour=10#at={at},10.79", ready="Boolean(window.__app?.cam)", gpu=True, init=RUN_CLOCK,
                steps=[("until", "__app.cam.maxScale >= 160 && __app.seam?.near && __app.seam.state === 'ready'", 240000), ("js", _WAY), ("js", _WHEEL),
                       ("until", "window.__game && !__game.below && !__game.flight", 240000), ("wait", 3000, "a person looks round before Esc"), ("js", "__esc()"),
                       ("until", "__game.below && !document.getElementById('seam-up') && __way.land", 60000), ("wait", 3000, "whatever still comes in shows as a difference"), ("save", "off", "__off()")],
                expect="S.off <= 0.01 && __way.looks > 5 && " + ("" if place == "Hạ Long" else "__way.green <= 0.02 && ") + "__way.n > 100 && __way.under === 0 && __way.lost === 0 && __way.move !== null && __way.move <= 300 && __way.still <= 300 || (console.log(JSON.stringify(__way)), false)")
           for place, at in (("Tôn Thất Thiệp", "4590.25,7226.15"), ("Hạ Long", "4766.67,1553.33"), ("Song Tử Tây", "8742.49,6772.01"))]
for _c in CHECKS:
    _c["gpu"] = True  # (the runner says NOT RUN without a graphics chip)

# where the zoom goes no farther it says why, whatever the key or the wheel; nothing may simply not happen
_PLUS = "window.__k = setInterval(() => dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })), 700)"
_SAYS = "document.querySelector('.seam-line:not([hidden])')?.textContent"
CHECKS += [dict(name=f"seamless zoom: + at the closest zoom says why it goes no farther: {what}", url=f"?lang=en{q}#at={at},40",
                steps=[("js", _PLUS), ("until", f"/{words}/.test({_SAYS} || '')", 120000), ("js", "clearInterval(__k)")],
                expect="!window.__game && !document.querySelector('.zb-in').disabled", **more)
           for what, q, at, words, more in (
               ("no graphics chip", "", "4590.25,7226.15", "no graphics chip", {"gpu": False}),
               ("the 3D view turned off", "&twofive=0", "4590.25,7226.15", "turned off", {}),
               ("the open sea, 120 km from any city", "&twofive=1", "6800,6000", "no street view around here", {}))]
# who only looks at the map pays little: at rest over a city up to the flat map's closest zoom, 5 MB of the way down's files at most, no
# city from above, no street begun; nothing at all with data saver on or on a slow line (tools/map_visit.py measures the whole visit)
_REST = ("[__app.seam.quiet, __app.seam.state, performance.getEntriesByType('resource').some((e) => /vnciv_far_/.test(e.name)), "
         "performance.getEntriesByType('resource').some((e) => /ahead\\.json/.test(e.name))]")
_FLY = "__app.flyTo(4590.25, 7226.15, %s)"
CHECKS += [dict(name=f"seamless zoom: resting over a city on the 2D map fetches {what}", url="?twofive=1&lang=en#at=4590.25,7226.15,1",
                init="performance.setResourceTimingBufferSize(4000);" + init,
                steps=[("until", "!!__app.streets?.scenes.size", 60000), ("js", _FLY % 1.5), ("wait", 6000, "the rest being measured: from this high nothing may be fetched ahead"), ("save", "low", "[!!__app.seam && __app.seam.quiet > 0]"),
                       ("js", _FLY % 12), ("until", "!!__app.seam", 60000), ("wait", 15000), ("js", _FLY % 39), ("wait", 8000, "the rest being measured: no more than the limit may be fetched in it"), ("save", "rest", _REST)],
                expect=f"!S.low[0] && S.rest[1] === 'off' && !S.rest[2] && {expect} || (console.log(JSON.stringify(S)), false)")
           for what, init, expect in (
               ("at most 5 MB ahead, and builds no street", "", "S.rest[0] > 1e5 && S.rest[0] <= 5e6"),  # (some of it came: how much in 8 s is the machine's pace)
               ("nothing with data saver on", "Object.defineProperty(navigator, 'connection', {value: {saveData: true, effectiveType: '4g', downlink: 10}});", "S.rest[0] === 0 && !S.rest[3]"),
               ("nothing on a slow line", "Object.defineProperty(navigator, 'connection', {value: {saveData: false, effectiveType: '3g', downlink: 0.7}});", "S.rest[0] === 0 && !S.rest[3]"))]
CHECKS += [
    dict(name="seamless zoom: where the houses are not in the game yet + still goes on to the map's last level, and there it says so", url="?twofive=1&lang=en#at=4590.25,7226.15,40",
         steps=[("js", "import('./js/core/build_level.js').then((m) => m.loadLevels().then((D) => D.bits.fill(0))).then(() => { window.__none = true; })"), ("until", "window.__none"),  # (first of all: at this zoom the street is begun by itself)
                ("until", "!!__app.seam || (dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })), false)", 60000), ("js", _PLUS),
                ("until", f"/has not reached this place/.test({_SAYS} || '')", 120000), ("js", "clearInterval(__k)"), ("save", "s", "__app.cam.scale"), ("wait", 2000, "the line must stay while the key is let go"),
                ("save", "still", f"/has not reached this place/.test({_SAYS} || '')")],
         expect="S.s >= 156 && S.still && !window.__game || (console.log(JSON.stringify(S)), false)"),
    dict(name="seamless zoom: ?seamless=0 leaves the map at its closest zoom, without a word", url="?lang=en&seamless=0&twofive=0#at=4590.25,7226.15,40",
         steps=[("js", _PLUS), ("wait", 4000), ("js", "clearInterval(__k)")],
         expect="!window.__game && !document.querySelector('.seam-line') && document.querySelector('.zb-in').disabled"),
    dict(name="Go on playing: in the ⋯ menu for who has a saved game", url="?lang=en",
         init="localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))",
         steps=[("settle",), ("click", "#btn-more"), ("wait", 200)],
         expect="document.querySelector('#btn-resume').getClientRects().length > 0 && document.querySelector('#btn-resume').innerText.includes('Go on playing')"),
]
# the ground of the far city, seen on the way down and up: its archive is older than the country's shore, whose cells overrule it (fararea.js landAndSea)
CHECKS.append(dict(
    name="seamless zoom: the far city's ground is sea where the country is (Song Tử Tây, Hạ Long), land on the island and where no block is built (Lý Sơn)",
    url="?twofive=0", ready="Boolean(window.__app?.cam)",
    steps=[("js", """(async () => { const { farFiles } = await import('/js/ext/game/farcity.js'), out = {};
  for (const [n, x, y, at] of [['song', 8742.49, 6772.01, [[-6, 0], [6, 0], [0, 8], [0, 0]]], ['halong', 4766.67, 1553.33, [[0, 0]]], ['lyson', 5872.2, 4652, [[0, 0], [30, 0]]]]) {
    const [doc, , , , pic, lots] = await farFiles(x, y), c = new OffscreenCanvas(pic.width, pic.height), g = c.getContext('2d'), k = pic.width / doc.map[2]; g.drawImage(pic, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data; let sea = 0; for (let i = 2; i < d.length; i += 4) if (d[i] > 127) sea++;
    out[n] = { at: at.map(([u, v]) => (d[4 * (Math.floor((y + v - doc.map[1]) * k) * c.width + Math.floor((x + u - doc.map[0]) * k)) + 2] > 127 ? 'sea' : 'land')).join(), sea: +(sea / (c.width * c.height)).toFixed(3), trees: lots.reduce((s, l) => s + l.trees, 0) };
    if (n === 'song') { // (the island's own outline: how much land lies outside it, and the picture's cells within 6 of it, in squares of 100 m)
      const { islands, q } = await (await fetch('data/islands2d.json')).json(), P = new Path2D(); for (const i of islands) { let u = 0, v = 0; for (let e = 0; e < i.p.length; e += 2) P[e ? 'lineTo' : 'moveTo'](((u += i.p[e]) / q - doc.map[0]) * k, ((v += i.p[e + 1]) / q - doc.map[1]) * k); P.closePath(); }
      const m = new OffscreenCanvas(c.width, c.height).getContext('2d'); m.fill(P); m.lineWidth = 2; m.stroke(P); const M = m.getImageData(0, 0, c.width, c.height).data, cell = (k / 2) ** 2; let out1 = 0, isle = 0;
      for (let i = 0; i < d.length; i += 4) { const X = (i / 4 % c.width) / k + doc.map[0], Y = Math.floor(i / 4 / c.width) / k + doc.map[1]; if (Math.hypot(X - x, Y - y) > 6) continue; if (M[i + 3]) isle++; else if (d[i + 2] < 128) out1++; }
      out.song.outside = +(out1 / cell).toFixed(2); out.song.isle = +(isle / cell).toFixed(1);
    }
  } window.__far = out; })().catch((e) => { window.__far = { error: String(e) }; })"""), ("until", "!!window.__far", 180000), ("save", "far", "__far")],
    expect="S.far.song?.at === 'sea,sea,sea,land' && S.far.song.sea > 0.93 && S.far.song.isle > 5 && S.far.song.outside < 0.5 && S.far.halong.at === 'land' && S.far.halong.sea > 0.3 && S.far.halong.sea < 0.7 && S.far.lyson.at === 'land,sea' || (console.log(JSON.stringify(S)), false)"))
