"""tools/regress checks: the seamless zoom (?seamless=1, web/js/ext/twofive/seam.js, ext/game/flight.js): one more step of the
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
        url="?twofive=1&seamless=1&hour=10#at=4590.25,7226.15,10", ready="Boolean(window.__app?.cam)",
        steps=[("until", "__app.cam.maxScale >= 160", 120000),
               ("js", "window.__k = setInterval(() => { if (window.__game || __app.seam?.state === 'failed') return clearInterval(__k); dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true })); }, 700)"), # (a person presses on until it goes)
               ("until", "(window.__game && !__game.below && !__game.flight) || " + _NO, 400000),
               ("save", "down", "window.__game ? Math.hypot(__game.px - 484, __game.py - 108) : null"),
               ("js", "clearInterval(__k); dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))"),
               ("until", "!window.__game || __game.below || !!__app.seam?.near", 60000), ("save", "scale", "__app.cam.scale")],
        expect="S.down !== null && S.down < 60 && S.scale >= 100 || (console.log(JSON.stringify(S)), false)"),
    dict(
        name="seamless zoom: one step past the map's last level lands in the street under the pointer (Tôn Thất Thiệp), without a loading screen; Esc leads back over the same place",
        url="?twofive=1&seamless=1&hour=10#at=4590.25,7226.15,10.79", ready="Boolean(window.__app?.cam)",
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
        url="?twofive=1&seamless=1&hour=10#at=4587.89,7226.7,10.79", ready="Boolean(window.__app?.cam)",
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
        url=f"?twofive=1&seamless=1&hour=10#at={at},10.79", ready="Boolean(window.__app?.cam)",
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
for _c in CHECKS:
    _c["gpu"] = True  # (the runner says NOT RUN without a graphics chip)
