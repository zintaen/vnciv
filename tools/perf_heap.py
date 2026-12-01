"""Role-play memory on the phone profile (390×844 @3×, touch, CPU 4× throttled): the JS heap after a forced GC while
the player enters a scene, switches scenes and rides a travel leg. Prints one line per step and the peak.

    uv run --no-project --with playwright==1.65.2 python tools/perf_heap.py [base] [--rides N] [--switches N] [--snapshot out.heapsnapshot] [--no-streets] [--from-map x,y,z]
    ... tools/perf_heap.py [base] --atlas25d   the map's view switch instead: 2D → the 2.5D atlas (ext/atlas25d) at
        phố cổ, a pan, out to 2D, in again, the A1 street view and back (the world released and built again)

base defaults to http://127.0.0.1:8765/ (`python -m pipeline serve`: it answers byte ranges; the scenes and the country
layer read web/dev/game and web/dev/country on localhost). Budget: 250 MB on the phone profile (the peak after GC).
"""
import json
import sys
import time

from playwright.sync_api import sync_playwright

args = sys.argv[1:]
BASE = next((a for a in args if a.startswith("http")), "http://127.0.0.1:8765/")
opt = lambda k, d: type(d)(args[args.index(k) + 1]) if k in args else d  # noqa: E731
RIDES, SWITCHES, SNAP = opt("--rides", 2), opt("--switches", 4), opt("--snapshot", "")
MAP = opt("--from-map", "")  # "x,y,z": open the atlas there first (its 2D layers loaded), then enter the role-play from it
STREETS = "--no-streets" not in args
ATLAS = "--atlas25d" in args
# the 2.5D atlas's own figures (its world: the country stream's tiles and street tiles, the layer's renderer)
INFO25 = """(() => { const a = __app.atlas25d, r = __app.twofive?.layer?.renderer, m = r?.info.memory;
  return { scale: __app.cam.scale, mode: a?.stats.mode ?? null, tiles: a?.stats.tiles ?? null, streets: a?.stats.detail ?? null, q: a?.stats.q ?? null,
    geo: m?.geometries ?? null, tex: m?.textures ?? null, a1: __app.twofive?.stats.a1 ?? null }; })()"""
SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
READY = "window.__game && __game.world && document.querySelector('.gm-loading').hidden && !__game.riding"
INFO = """(() => { const g = window.__game; if (!g?.world) return {}; const m = g.world.renderer.info.memory;
  return { city: g.cityId, geo: m.geometries, tex: m.textures, prog: g.world.renderer.info.programs?.length | 0,
    tiles: g.stream?.stats?.tiles ?? null, streets: g.stream?.detail?.stats.tiles ?? null }; })()"""


def main():
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--enable-precise-memory-info", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True, bypass_csp=True)
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        cdp = ctx.new_cdp_session(pg)
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        pg.add_init_script(SAVE)
        # the peak a phone feels: performance.memory sampled every 100 ms (garbage included), reset after each step
        pg.add_init_script("window.__pk=[0,0];setInterval(()=>{const m=performance.memory;if(m){__pk[0]=Math.max(__pk[0],m.usedJSHeapSize);__pk[1]=Math.max(__pk[1],m.totalJSHeapSize)}},100)")
        rows = []

        def heap(step):
            pm = pg.evaluate("(() => { const r = __pk; window.__pk = [0, 0]; return r; })()")
            cdp.send("HeapProfiler.collectGarbage")
            h = cdp.send("Runtime.getHeapUsage")
            used, ext = h["usedSize"] / 2**20, h.get("backingStorageSize", 0) / 2**20
            info = pg.evaluate(INFO25 if ATLAS else INFO)
            rows.append((step, used + ext, info, pm[1] / 2**20))
            print(f"{step:<30} gc'd heap {used:5.1f} + buffers {ext:5.1f} MB | step peak used {pm[0] / 2**20:5.1f} total {pm[1] / 2**20:5.1f}  {json.dumps(info)}", flush=True)

        if ATLAS:
            return atlas(pg, heap, rows, errs, b)
        t0 = time.time()
        if MAP:  # the path most players take: the 2D map at village zoom near Hà Nội, then the role-play from it
            pg.goto(BASE + "#at=" + MAP)
            pg.wait_for_function("!!(window.__app && __app.game && !document.getElementById('loading'))", timeout=180000)
            pg.wait_for_timeout(opt("--map-wait", 8) * 1000)
            heap(f"map at {MAP}")
            t0 = time.time()
            pg.evaluate("__app.game.open()")
        else:
            pg.goto(BASE + "#game=hn")
        pg.wait_for_function(READY, timeout=180000)
        print(f"first entry {time.time() - t0:.1f} s (firstMs {pg.evaluate('__game.firstMs')})")
        pg.wait_for_timeout(8000)  # the late packs, textures and the country stream
        heap("enter hn" + (" from the map" if MAP else ""))
        if STREETS:  # C14: off the square on the street tiles (the player's spot set directly: a test hook), then back
            for k, (x, y) in enumerate([(1800, 0), (1800, 700), (0, -1850)]):
                pg.evaluate(f"(() => {{ __game.px = {x}; __game.py = {y}; }})()")
                pg.wait_for_function("(__game.stream?.detail?.stats.tiles || 0) >= 2", timeout=120000)
                pg.wait_for_timeout(9000)
                heap(f"streets {k + 1} ({x}, {y})")
            pg.evaluate("(() => { __game.px = 0; __game.py = 0; })()")
            pg.wait_for_timeout(5000)
            heap("back in the square")
        # scene switches: neighbours in the Red River delta (enter() directly, the same path a trip ends in)
        order = ["hn", "hai-phong", "bac-ninh", "hung-yen", "nam-dinh", "ninh-binh", "thai-binh", "hai-duong"]
        for i in range(SWITCHES):
            to = order[(i + 1) % len(order)]
            pg.evaluate(f"__game.enter('{to}')")
            pg.wait_for_function(READY + f" && __game.cityId === '{to}'", timeout=180000)
            pg.wait_for_timeout(6000)
            heap(f"switch {i + 1} → {to}")
        for i in range(RIDES):
            frm = pg.evaluate("__game.cityId")
            ok = pg.evaluate("""(async () => { const K = await import('./js/ext/game/cities.js'), L = await import('./js/ext/game/logic.js');
              const o = L.legsFrom((await K.loadTravel()).legs, __game.cityId, __game.man.cities).find((o) => o.leg.mode === 'rail' || o.leg.mode === 'road');
              if (!o) return false; __game.trip(o); return o.to; })()""")
            if not ok:
                print("no leg from", frm)
                break
            pg.wait_for_function("__game.riding", timeout=60000)
            pg.wait_for_timeout(15000)
            heap(f"ride {i + 1} {frm} → {ok} (mid)")
            pg.wait_for_function(READY + f" && __game.cityId === '{ok}'", timeout=300000)
            pg.wait_for_timeout(6000)
            heap(f"ride {i + 1} arrived {ok}")
        if SNAP:
            snap = []
            cdp.on("HeapProfiler.addHeapSnapshotChunk", lambda e: snap.append(e["chunk"]))
            cdp.send("HeapProfiler.takeHeapSnapshot", {"reportProgress": False})
            open(SNAP, "w").write("".join(snap))
            print("snapshot", SNAP)
        peak, held = max(r[3] for r in rows), max(r[1] for r in rows)
        print(f"PEAK heap (total, sampled) {peak:.1f} MB · after GC {held:.1f} MB (budget 250 for the peak)  errors: {errs[:3]}")
        b.close()
        return 0 if peak < 250 else 1


def atlas(pg, heap, rows, errs, b):
    """--atlas25d: the map's 2D ↔ 2.5D ↔ A1 switches on the phone profile (?twofive=1: the models and the world even
    on the test's software GL, as a phone's GPU draws them)."""
    pg.goto(BASE + "?twofive=1#at=4131.5,1511,1000")
    pg.wait_for_function("window.__app && __app.cam && __app.cam.scale >= 39", timeout=180000)
    pg.wait_for_timeout(6000)
    heap("2D at the old max (40)")
    go = lambda lon, lat: pg.evaluate(f"import('./js/core/util.js').then((u) => {{ const [x, y] = u.lonLatToMap({lon}, {lat}); __app.cam.stop?.(); __app.cam.x = x; __app.cam.y = y; __app.requestDraw(); }})")  # noqa: E731
    zoom = lambda s: pg.evaluate(f"(() => {{ __app.cam.stop?.(); __app.cam.scale = Math.min(__app.cam.maxScale, {s}); __app.requestDraw(); }})()")  # noqa: E731
    settle = "__app.atlas25d?.stats.max >= 160 && __app.atlas25d.stats.queued === 0"
    go(105.8510, 21.0345)
    pg.wait_for_function(settle, timeout=240000)
    zoom(160)
    pg.wait_for_function(settle + " && __app.atlas25d.stats.mode === 'world'", timeout=240000)
    pg.wait_for_timeout(9000)
    heap("2.5D phố cổ (160)")
    for k, (lon, lat) in enumerate([(105.8560, 21.0290), (105.8440, 21.0300)]):
        go(lon, lat)
        pg.wait_for_timeout(12000)
        heap(f"2.5D pan {k + 1}")
    zoom(20)
    pg.wait_for_timeout(9000)
    heap("out to 2D (20)")
    zoom(40)
    pg.wait_for_function(settle, timeout=240000)
    zoom(160)
    pg.wait_for_function(settle + " && __app.atlas25d.stats.mode === 'world'", timeout=240000)
    pg.wait_for_timeout(9000)
    heap("in again (160)")
    # A1: past the closest zoom over the role-play square (twofive.overzoom, the wheel's path), then back to the map
    go(105.8525, 21.0300)
    pg.wait_for_timeout(9000)
    pg.wait_for_function("__app.twofive?.owns(__app.streets.inView(__app.cam.view()))", timeout=240000)
    pg.evaluate("(() => { for (let i = 0; i < 4; i++) __app.cam.zoomAt(__app.cam.w / 2, __app.cam.h / 2, 1.5); })()")
    pg.wait_for_function("__app.twofive?.street && __app.twofive.street.t >= 1", timeout=300000)
    pg.wait_for_timeout(9000)
    heap("A1 street view")
    pg.evaluate("__app.twofive.closeStreet(false)")
    pg.wait_for_timeout(3000)
    pg.wait_for_function(settle + " && __app.atlas25d.stats.mode === 'world'", timeout=240000)
    pg.wait_for_timeout(9000)
    heap("back to 2.5D")
    peak, held = max(r[3] for r in rows), max(r[1] for r in rows)
    print(f"PEAK heap (total, sampled) {peak:.1f} MB · after GC {held:.1f} MB (budget 250 for the peak)  errors: {errs[:3]}")
    b.close()
    return 0 if peak < 250 else 1


if __name__ == "__main__":
    sys.exit(main())
