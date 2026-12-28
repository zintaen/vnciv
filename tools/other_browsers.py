"""The main path in the browsers the regress suite does not use: the map, the wheel down into a street, a walk, a ride, back up.

    uv run --offline --no-project --with playwright==1.65.0 python tools/other_browsers.py webkit firefox [chromium]
        [--shots folder]

The playwright version is the one whose browsers are on the machine; nothing is downloaded: a browser that is not there, or
whose WebGL is a software renderer, is said to be NOT RUN. WebKit is Safari's engine without Safari's own additions (a
trackpad's gesture events, its power saving): those are played here (gesture) or stay unproven.
"""
import json
import os
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import Error, sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
from regress import own_base  # noqa: E402

A = sys.argv[1:]
SHOTS = Path(A[A.index("--shots") + 1]) if "--shots" in A else None
NAMES = [a for a in A if a in ("webkit", "firefox", "chromium")] or ["webkit", "firefox"]
ENV = """(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g?.getExtension('WEBGL_debug_renderer_info');
  return { gpu: g ? String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : null, formats: g?.getSupportedExtensions().filter((x) => /compressed|parallel|float|timer/.test(x)),
    lacks: { requestIdleCallback: !window.requestIdleCallback, postTask: !window.scheduler?.postTask, canvasFilter: !('filter' in CanvasRenderingContext2D.prototype), DecompressionStream: !window.DecompressionStream, OffscreenCanvas: !window.OffscreenCanvas, deviceMemory: !navigator.deviceMemory } }; })()"""
WHEEL = "((dy) => document.elementFromPoint(innerWidth / 2, innerHeight / 2 + 20).dispatchEvent(new WheelEvent('wheel', {deltaY: dy, clientX: innerWidth / 2, clientY: innerHeight / 2 + 20, bubbles: true, cancelable: true})))"
PINCH = """(() => { const c = document.getElementById('map'), z = __app.cam.scale, ev = (t, s) => { const e = new Event(t, {bubbles: true, cancelable: true}); Object.assign(e, {scale: s, clientX: innerWidth / 2, clientY: innerHeight / 2}); c.dispatchEvent(e); return e.defaultPrevented; };
  if (!('GestureEvent' in window)) return null; ev('gesturestart', 1); const stopped = ev('gesturechange', 0.8); for (const s of [0.7, 0.6, 0.5]) ev('gesturechange', s); return [stopped, z]; })()"""


STATE = "JSON.stringify([__app?.cam?.scale, __app?.cam?.maxScale, __app?.twofive?.stats, __app?.atlas25d?.stats, __app?.seam?.state])"


def until(pg, js, timeout):
    """Playwright's own wait_for_function needs eval, which the page's policy refuses; WebKit keeps to it even with bypass_csp."""
    end = time.time() + timeout / 1000
    while not pg.evaluate(f"!!({js})"):
        if time.time() > end:
            raise Error(f"not within {timeout / 1000:.0f} s: {js}; {pg.evaluate(STATE)}")
        pg.wait_for_timeout(200)


def path(pg, base, say):
    pg.goto(base + "?twofive=1&seamless=1&hour=10#at=4590.25,7226.15,10.79")
    until(pg, "window.__app?.cam?.maxScale >= 160 && __app.seam?.state === 'ready'", timeout=180000)
    pg.evaluate("__app.cam.zoomBy(innerWidth / 2, innerHeight / 2 + 20, 4)")  # (the link's zoom goes by the window's size)
    until(pg, "__app.cam.scale >= 158", timeout=20000)
    say("map", "scale " + str(pg.evaluate("__app.cam.scale")))
    pinch = pg.evaluate(PINCH)
    if pinch:
        pg.wait_for_timeout(1500)
        now = pg.evaluate("__app.cam.scale")
        say("pinch", f"{pinch[1]} to {now}", pinch[0] and abs(now / pinch[1] - 0.5) < 0.05)
        pg.evaluate("__app.cam.zoomBy(innerWidth / 2, innerHeight / 2 + 20, 4)")
        until(pg, "__app.cam.scale >= 158", timeout=20000)
    pg.wait_for_timeout(3000)
    say("the map's last level", pg.evaluate("__app.atlas25d?.stats?.mode ?? null"))
    pg.evaluate(WHEEL + "(-120)")
    until(pg, "window.__game && !__game.below && !__game.flight || __app.seam?.state === 'failed'", timeout=400000)
    down = pg.evaluate("window.__game && !__game.below ? [__game.px, __game.py, __game.look?.state()] : null")
    say("in the street", down, bool(down))
    if not down:
        return
    pg.wait_for_timeout(8000)
    say("shot", "", shot="street")
    pg.evaluate("__game.canvas.focus()")
    pg.keyboard.down("w")
    pg.wait_for_timeout(5000)
    pg.keyboard.up("w")
    now = pg.evaluate("[__game.px, __game.py]")
    say("walked", now, abs(now[0] - down[0]) + abs(now[1] - down[1]) > 2)
    seat = pg.evaluate("(() => { const G = __game, w = G.world; G.px = 394.3; G.py = 84.4; /* (where the walk ends a house stands on the footway, 2026-12-27) */ const free = (a) => { let d = 2; while (d < 40 && !w.block.hit(G.px + Math.sin(a) * d, G.py + Math.cos(a) * d, 1) && !w.solid?.(G.px + Math.sin(a) * d, G.py + Math.cos(a) * d, 1)) d++; return d; }, best = Array.from({length: 24}, (_, i) => i * Math.PI / 12).reduce((a, b) => (free(b) > free(a) ? b : a)); window.__free = free(best); G.yaw = G.ph = best; /* (the way with the most room: straight on, the ride ends at a wall) */ const p = G.live.callBike(G.px, G.py, best); return !!p && G.live.getOn(p, G.me); })()")
    pg.wait_for_timeout(2500)
    # (a step is at most 0.1 s: under 10 frames a second the game's own time runs slower than the clock, so the ride is judged by it)
    at = pg.evaluate("(() => { const G = __game, u = G.update, r = window.__ride = {sim: 0, frames: 0, t: performance.now(), v: []}; /* (speed and keys held, every fifth step) */ G.update = function (dt, ...a) { r.sim += dt; if (r.frames++ % 5 === 0) r.v.push([+(G.live.car?.st.v ?? 0).toFixed(1), G.keys.size]); return u.call(this, dt, ...a); }; return [G.px, G.py]; })()")
    pg.keyboard.down("w")
    until(pg, "__ride.sim >= 5", timeout=120000)
    pg.keyboard.up("w")
    rode = pg.evaluate("(() => { const G = __game, r = __ride; delete G.update; return {at: [G.px, G.py], kind: G.live.car?.st.kind, sim: +r.sim.toFixed(1), free: __free, fps: +(r.frames / (performance.now() - r.t) * 1000).toFixed(1), v: r.v}; })()")
    rode["metres"] = round(((rode["at"][0] - at[0]) ** 2 + (rode["at"][1] - at[1]) ** 2) ** 0.5, 1)
    say("rode", rode, seat and rode["kind"] == "bicycle" and rode["metres"] > 10)
    say("shot", "", shot="ride")
    pg.keyboard.press("Escape")
    pg.wait_for_timeout(1500)
    if pg.evaluate("window.__game && !__game.below && !__game.flight"):  # (the first Esc gets off or closes what is open)
        pg.keyboard.press("Escape")
    until(pg, "!window.__game || __game.below", timeout=180000)
    pg.wait_for_timeout(1500)
    say("back over the map", pg.evaluate("[__app.cam.x, __app.cam.y, __app.cam.scale]"))
    say("shot", "", shot="map")


def main():
    base, bad = own_base("http://127.0.0.1:8900/"), 0
    home = tempfile.mkdtemp()  # (Firefox on a Mac: "Could not find profile folder" where nobody has opened it yet)
    (Path(home) / "Library/Application Support").mkdir(parents=True)
    with sync_playwright() as p:
        for name in NAMES:
            try:
                b = getattr(p, name).launch(**({"channel": "chromium", "args": ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]} if name == "chromium" else
                                              {"env": {**os.environ, "HOME": home, "CFFIXED_USER_HOME": home}} if name == "firefox" else {}))
            except Error as e:
                print(f"NOT RUN {name}: {str(e).splitlines()[0]}", flush=True)
                continue
            pg, errs = b.new_page(viewport={"width": 1280, "height": 720}), []
            pg.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
            pg.on("console", lambda m: errs.append(f"{m.type}: {m.text}"[:300]) if m.type in ("error", "warning") else None)

            def say(what, val, ok=True, shot=None):
                nonlocal bad
                if shot:
                    if SHOTS:
                        SHOTS.mkdir(parents=True, exist_ok=True)
                        pg.screenshot(path=str(SHOTS / f"{name}-{shot}.png"))
                    return
                bad += not ok
                print(f"{'ok  ' if ok else 'FAIL'} {name} {b.version}: {what}: {json.dumps(val, ensure_ascii=False)}", flush=True)

            try:
                pg.goto(base + "404.html")
                env = pg.evaluate(ENV)
                say("has", env, bool(env["gpu"]))
                path(pg, base, say)
            except Error as e:
                bad += 1
                print(f"FAIL {name}: {str(e)[:1500]}", flush=True)
                if SHOTS:
                    pg.screenshot(path=str(SHOTS / f"{name}-stuck.png"))
            print(f"{name}: {len(errs)} errors and warnings: " + json.dumps(sorted(set(errs))[:20], ensure_ascii=False), flush=True)
            b.close()
    sys.exit(bool(bad))


if __name__ == "__main__":
    main()
