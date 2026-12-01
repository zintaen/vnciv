"""Role-play memory on the phone profile (390×844 @3×, touch, CPU 4× throttled) while the player enters a scene (from the
2D map with --from-map), walks onto the street tiles, switches scenes and rides a travel leg.

    uv run --no-project --with playwright==1.65.2 python tools/perf_heap.py [base] [--runs 5] [--budget 300] [--gpu-budget 100]
        [--rides N] [--switches N] [--no-streets] [--from-map x,y,z [--map-wait s]] [--snapshot out.heapsnapshot]
    ... tools/perf_heap.py [base] --atlas25d   the map's view switch instead: 2D → the 2.5D atlas (ext/atlas25d) at
        phố cổ, a pan, out to 2D, in again, the A1 street view and back (the world released and built again)

base defaults to http://127.0.0.1:8765/ (`python -m pipeline serve`: it answers byte ranges; the scenes and the country
layer read web/dev/game and web/dev/country on localhost). The budget (owner, 2026-12-01), medians of --runs journeys:
  memory B ≤ 300 MB: the true JS peak (the used heap just before each garbage collection, from the page's GC trace
    events, which fire inside long tasks too) + the ArrayBuffers held (read at every yield of a scene build and at each
    step) + the DOM side (the trace's embedder size);
  GPU ≤ 100 MB: the scene's vertex and index buffers and textures, counted at each step;
  --churn N: V8's "global consumed" (c) no worse than N, a ratchet on allocation volume. (c) is V8's trigger for a full
    GC (ArrayBuffer bytes allocated since the last one, freed or not), not memory held.
Printed for reference: the renderer's resident memory (sampled from outside) and the old sampled total heap.
"""
import json
import os
import shutil
import statistics
import subprocess
import sys
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

args = sys.argv[1:]
BASE = next((a for a in args if a.startswith("http")), "http://127.0.0.1:8765/")
opt = lambda k, d: type(d)(args[args.index(k) + 1]) if k in args else d  # noqa: E731
RIDES, SWITCHES, SNAP = opt("--rides", 2), opt("--switches", 4), opt("--snapshot", "")
RUNS, BUDGET, GPU_BUDGET, CHURN = opt("--runs", 1), opt("--budget", 300.0), opt("--gpu-budget", 100.0), opt("--churn", 0.0)  # (medians of RUNS journeys; --churn: the (c) ratchet, 0 = none)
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
    tiles: g.stream?.stats?.tiles ?? null, streets: g.stream?.detail?.stats.tiles ?? null, gpuMB: gpuMB(g.world.scene) }; })()"""
# the GPU side (a phone tab's limit covers it too): vertex and index buffers of every geometry in the scene (counted once,
# from their sizes: the arrays are gone once uploaded) plus textures at 4 bytes a texel and a third more for mips (every layer of an array texture; a compressed one at its
# own mip bytes, so KTX2 savings show)
GPU = """window.gpuMB = (scene) => { const seen = new Set(); let n = 0;
  const buf = (a) => { if (!a || seen.has(a)) return; seen.add(a); n += a.count * a.itemSize * (a.array?.BYTES_PER_ELEMENT || 4); };
  const tex = (t) => { if (!t?.isTexture || seen.has(t)) return; seen.add(t); const i = t.image; if (!i?.width) return;
    if (t.isCompressedTexture || t.isCompressedArrayTexture) { let b = 0; for (const m of t.mipmaps || []) b += m.data?.byteLength || 0; n += b || i.width * i.height * (i.depth || 1) * 0.5; return; } // (KTX2: its own bytes, mips included)
    n += i.width * i.height * (i.depth || 1) * 4 * (t.generateMipmaps === false ? 1 : 4 / 3); }; // (an array texture: every layer)
  scene.traverse((o) => { const g = o.geometry; if (g) { for (const k in g.attributes) buf(g.attributes[k]); buf(g.index); if (o.isInstancedMesh) { buf(o.instanceMatrix); buf(o.instanceColor); } }
    for (const m of [].concat(o.material || [])) for (const k of ["map", "emissiveMap", "normalMap", "roughnessMap", "aoMap", "alphaMap"]) tex(m[k]); });
  return Math.round(n / 1048576); };"""


def run_once():
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--enable-precise-memory-info", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True, bypass_csp=True)
        pg = ctx.new_page()
        # the true peak: V8's own GC trace events (MinorGC / MajorGC: the used heap just before each collection) fire
        # inside long tasks too, where the 100 ms sampler below never runs (a scene build's houses pass)
        trace = os.path.join(tempfile.mkdtemp(), "gc.json")
        b.start_tracing(page=pg, path=trace, categories=["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-v8.gc"])
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        cdp = ctx.new_cdp_session(pg)
        # the renderer process's resident memory, sampled from outside every 100 ms (never blocked by a long task: what
        # the OS sees, JS heap, ArrayBuffers alive or dead-but-unfreed, DOM, decoded images)
        rss, bcdp = {"peak": 0, "on": True, "pids": []}, b.new_browser_cdp_session()
        renderers = lambda: rss.__setitem__("pids", [int(x["id"]) for x in bcdp.send("SystemInfo.getProcessInfo")["processInfo"] if x["type"] == "renderer"])  # noqa: E731 (refreshed at each step: a navigation may swap the process)
        renderers()
        def watch():
            while rss["on"]:
                for pid in list(rss["pids"]):
                    o = subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
                    if o: rss["peak"] = max(rss["peak"], int(o) / 1024)
                time.sleep(0.1)
        threading.Thread(target=watch, daemon=True).start()
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        pg.add_init_script(SAVE)
        pg.add_init_script(GPU)
        # the peak a phone feels: performance.memory sampled every 100 ms (garbage included), reset after each step
        pg.add_init_script("window.__pk=[0,0];setInterval(()=>{const m=performance.memory;if(m){__pk[0]=Math.max(__pk[0],m.usedJSHeapSize);__pk[1]=Math.max(__pk[1],m.totalJSHeapSize)}},100)")
        rows = []

        abuf = {"max": 0.0}
        def ab_poll():
            h = cdp.send("Runtime.getHeapUsage")  # (answered at the page's next yield: between the build's phases)
            abuf["max"] = max(abuf["max"], h.get("backingStorageSize", 0) / 2**20)
        def wait_ready(expr, timeout):
            """Wait for expr, reading the ArrayBuffers held at every yield meanwhile (after houses, after placement …)."""
            t_end = time.time() + timeout / 1000
            while not pg.evaluate(f"!!({expr})"):
                if time.time() > t_end: raise TimeoutError(expr)
                ab_poll()
                time.sleep(0.05)
        def heap(step):
            renderers()
            ab_poll()
            pm = pg.evaluate("(() => { const r = __pk; window.__pk = [0, 0]; return r; })()")
            cdp.send("HeapProfiler.collectGarbage")
            h = cdp.send("Runtime.getHeapUsage")
            used, ext = h["usedSize"] / 2**20, h.get("backingStorageSize", 0) / 2**20
            info = pg.evaluate(INFO25 if ATLAS else INFO)
            rows.append((step, used + ext, info, pm[1] / 2**20))
            print(f"{step:<30} gc'd heap {used:5.1f} + buffers {ext:5.1f} MB | step peak used {pm[0] / 2**20:5.1f} total {pm[1] / 2**20:5.1f}  {json.dumps(info)}", flush=True)

        if ATLAS:  # --atlas25d: the map's 2D <-> 2.5D <-> A1 switches instead of the role-play journey
            atlas(pg, heap)
        else:
            t0 = time.time()
            if MAP:  # the path most players take: the 2D map at village zoom near Hà Nội, then the role-play from it
                pg.goto(BASE + "#at=" + MAP)
                renderers()
                pg.wait_for_function("!!(window.__app && __app.game && !document.getElementById('loading'))", timeout=180000)
                pg.wait_for_timeout(opt("--map-wait", 8) * 1000)
                heap(f"map at {MAP}")
                t0 = time.time()
                pg.evaluate("__app.game.open()")
            else:
                pg.goto(BASE + "#game=hn")
                renderers()
            wait_ready(READY, 180000)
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
                wait_ready(READY + f" && __game.cityId === '{to}'", 180000)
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
                wait_ready(READY + f" && __game.cityId === '{ok}'", 300000)
                pg.wait_for_timeout(6000)
                heap(f"ride {i + 1} arrived {ok}")
            if SNAP:
                snap = []
                cdp.on("HeapProfiler.addHeapSnapshotChunk", lambda e: snap.append(e["chunk"]))
                cdp.send("HeapProfiler.takeHeapSnapshot", {"reportProgress": False})
                open(SNAP, "w").write("".join(snap))
                print("snapshot", SNAP)
        peak, held = max(r[3] for r in rows), max(r[1] for r in rows)
        b.stop_tracing()
        rss["on"] = False
        true_peak, true_global, dom = true_used(trace)
        bmem = true_peak + abuf["max"] + dom  # B, the gate: what the tab holds at its worst (each part's own peak)
        shutil.rmtree(os.path.dirname(trace), ignore_errors=True)
        gpu = max((r[2].get("gpuMB") or 0) for r in rows)
        print(f"MEMORY (B) {bmem:.1f} MB = true JS peak {true_peak:.1f} (used before a GC, any task) + ArrayBuffers held {abuf['max']:.1f} (at every yield and step) + DOM side {dom:.1f} · GPU buffers + textures {gpu} MB (max at a step) · churn (c) {true_global:.1f} MB (V8's GC trigger: ArrayBuffer bytes allocated since the last full GC, not held memory)")
        print(f"RENDERER RSS peak (sampled from outside, 100 ms) {rss['peak']:.1f} MB")
        print(f"PEAK heap (total, sampled, for reference) {peak:.1f} MB · after GC {held:.1f} MB  errors: {errs[:3]}")
        b.close()
        return {"mem": bmem, "global": true_global, "gpu": gpu, "used": true_peak, "sampled": peak, "rss": rss["peak"], "errs": errs}


def main():
    """The budget (owner, 2026-12-01; the measure, main's call): memory B (true JS peak + ArrayBuffers held + DOM side) ≤
    --budget (300) and GPU buffers + textures ≤ --gpu-budget (100), medians of --runs journeys (5 for the gate: ±20–40 MB
    from run to run); with --churn, V8's (c) no worse than that ratchet (allocation-volume regressions)."""
    out = []
    for i in range(RUNS):
        r = run_once()
        out.append(r)
        print(f"run {i + 1}/{RUNS}: memory B {r['mem']:.1f} · GPU {r['gpu']} · churn (c) {r['global']:.1f} · true JS {r['used']:.1f} · renderer RSS {r['rss']:.1f} · sampled {r['sampled']:.1f} MB", flush=True)
    med = lambda k: statistics.median(r[k] for r in out)  # noqa: E731
    ok = med("mem") <= BUDGET and med("gpu") <= GPU_BUDGET and (not CHURN or med("global") <= CHURN) and not any(r["errs"] for r in out)
    print(f"MEDIAN of {RUNS}: memory B {med('mem'):.1f} MB (budget {BUDGET:g}) · GPU {med('gpu'):.0f} MB (budget {GPU_BUDGET:g}) · churn (c) {med('global'):.1f} MB"
          f"{f' (ratchet {CHURN:g})' if CHURN else ''} · true JS {med('used'):.1f} · renderer RSS {med('rss'):.1f} · sampled total {med('sampled'):.1f} MB (reference) → {'ok' if ok else 'OVER'}")
    return 0 if ok else 1


def atlas(pg, heap):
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
    pg.wait_for_function(settle, timeout=480000)
    zoom(160)
    pg.wait_for_function(settle + " && __app.atlas25d.stats.mode === 'world'", timeout=480000)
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
    pg.wait_for_function(settle, timeout=480000)
    zoom(160)
    pg.wait_for_function(settle + " && __app.atlas25d.stats.mode === 'world'", timeout=480000)
    pg.wait_for_timeout(9000)
    heap("in again (160)")
    # A1: past the closest zoom over the role-play square (twofive.overzoom, the wheel's path), then back to the map
    go(105.8525, 21.0300)
    pg.wait_for_timeout(9000)
    pg.wait_for_function("__app.twofive?.owns(__app.streets.inView(__app.cam.view()))", timeout=480000)
    pg.evaluate("(() => { for (let i = 0; i < 4; i++) __app.cam.zoomAt(__app.cam.w / 2, __app.cam.h / 2, 1.5); })()")
    pg.wait_for_function("__app.twofive?.street && __app.twofive.street.t >= 1", timeout=300000)
    pg.wait_for_timeout(9000)
    heap("A1 street view")
    pg.evaluate("__app.twofive.closeStreet(false)")
    pg.wait_for_timeout(3000)
    pg.wait_for_function(settle + " && __app.atlas25d.stats.mode === 'world'", timeout=480000)
    pg.wait_for_timeout(9000)
    heap("back to 2.5D")


def true_used(path):
    """From the page's GC trace events, MB: (the largest used JS heap just before a collection, on its main thread; the
    largest V8 "global consumed" at a collection: the old generation plus external memory, the ArrayBuffers)."""
    ev = json.load(open(path))["traceEvents"]
    main = {(e["pid"], e["tid"]) for e in ev if e.get("name") == "thread_name" and e.get("args", {}).get("name") == "CrRendererMain"}
    pids = {p for p, _ in main}
    used = max((e["args"]["usedHeapSizeBefore"] for e in ev if e.get("name") in ("MinorGC", "MajorGC") and (e["pid"], e["tid"]) in main
                and "usedHeapSizeBefore" in e.get("args", {})), default=0)
    glob = max((e["args"]["value"]["global_consumed_bytes"] for e in ev if e.get("pid") in pids and isinstance(e.get("args", {}).get("value"), dict)
                and "global_consumed_bytes" in e["args"]["value"]), default=0)
    dom = max((e["args"]["value"]["embedder_size_at_last_gc"] for e in ev if e.get("pid") in pids and isinstance(e.get("args", {}).get("value"), dict)
               and "embedder_size_at_last_gc" in e["args"]["value"]), default=0)
    return used / 2**20, glob / 2**20, dom / 2**20

if __name__ == "__main__":
    sys.exit(main())
