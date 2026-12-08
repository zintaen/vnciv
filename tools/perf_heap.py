"""Role-play memory while the player enters a scene (from the 2D map with --from-map), walks onto the street tiles, switches
scenes and rides a travel leg; on the phone profile (390×844 @3×, touch, CPU 4× throttled), or with --desktop on the
desktop one (1440×900, no touch, no throttle): the role-play's gate since it became desktop-only (owner 2026-12-08:
B ≤ 3072 MB, GPU ≤ 2048 MB, checks/130_roleplay.py). --atlas25d keeps the phone profile (the atlas's phone budget).

    uv run --no-project --with playwright==1.65.2 python tools/perf_heap.py [base] [--runs 5] [--budget 300] [--gpu-budget 100]
        [--rides N] [--switches N] [--no-streets] [--from-map x,y,z [--map-wait s]] [--snapshot out.heapsnapshot] [--desktop]
        [--call-timeout s (240)] [--run-timeout min (40)]: a page or CDP call, or a journey, past these ends the run
        with "HUNG at step …" (exit 3)
    ... tools/perf_heap.py [base] --atlas25d   the map's view switch instead: 2D → the 2.5D atlas (ext/atlas25d) at
        phố cổ, a pan, out to 2D, in again, the A1 street view and back (the world released and built again)

base defaults to http://127.0.0.1:8765/ (`python -m pipeline serve`: it answers byte ranges; the scenes and the country
layer read web/dev/game and web/dev/country on localhost). The budget, medians of --runs journeys (the defaults: the phone's,
owner 2026-12-01; the role-play's desktop gate passes --budget 3072 --gpu-budget 2048):
  memory B ≤ 300 MB: the true JS peak (the used heap just before each garbage collection, from the page's GC trace
    events, which fire inside long tasks too) + the ArrayBuffers held (the most after a step's forced GC: owner
    2026-12-07, B counts held memory after the step's GC) + the DOM side (the trace's embedder size);
  GPU ≤ 100 MB: the tab's textures (every mip, compressed at their own bytes), buffers and render targets, counted at
    the WebGL calls (GPU below), read at each step;
  --churn N: V8's "global consumed" (c), the mean of the runs (main() says why), no worse than N, a ratchet on
    allocation volume. (c) is V8's trigger for a full GC (ArrayBuffer bytes allocated since the last one, freed or
    not), not memory held.
Printed for reference: the renderer's resident memory (sampled from outside) and the old sampled total heap.
"""
import json
import os
import shutil
import statistics
import subprocess
import sys
from pathlib import Path
import tempfile
import threading
import time

from playwright.sync_api import sync_playwright

args = sys.argv[1:]
BASE = next((a for a in args if a.startswith("http")), "http://127.0.0.1:8765/")
sys.path.insert(0, str(Path(__file__).resolve().parent))
from regress import own_base  # noqa: E402

# an explicit URL is the caller's choice (ci_memory serves MAIN's web/ to HEAD's script); only the default port is
# checked, where another worktree's server would measure that tree's code
BASE = own_base(BASE, explicit=any(a.startswith("http") for a in args))
opt = lambda k, d: type(d)(args[args.index(k) + 1]) if k in args else d  # noqa: E731
RIDES, SWITCHES, SNAP = opt("--rides", 2), opt("--switches", 4), opt("--snapshot", "")
CALL_S, RUN_MIN = opt("--call-timeout", 240), opt("--run-timeout", 40)  # (s per page / CDP call; minutes per journey: a hang fails loudly)
RUNS, BUDGET, GPU_BUDGET, CHURN = opt("--runs", 1), opt("--budget", 300.0), opt("--gpu-budget", 100.0), opt("--churn", 0.0)  # (medians of RUNS journeys; --churn: the (c) ratchet, 0 = none)
MAP = opt("--from-map", "")  # "x,y,z": open the atlas there first (its 2D layers loaded), then enter the role-play from it
STREETS = "--no-streets" not in args
ATLAS = "--atlas25d" in args
DESKTOP = "--desktop" in args  # the desktop profile (1440×900, no throttle) in place of the phone
# the 2.5D atlas's own figures (its world: the country stream's tiles and street tiles, the layer's renderer)
INFO25 = """(() => { const a = __app.atlas25d, r = __app.twofive?.layer?.renderer, m = r?.info.memory;
  return { scale: __app.cam.scale, mode: a?.stats.mode ?? null, tiles: a?.stats.tiles ?? null, streets: a?.stats.detail ?? null, q: a?.stats.q ?? null,
    geo: m?.geometries ?? null, tex: m?.textures ?? null, a1: __app.twofive?.stats.a1 ?? null, gpuMB: gpuMB() }; })()"""
SAVE = "localStorage.setItem('vnciv-game', JSON.stringify({v: 1, char: {name: 'Lan', home: 'HN', look: '021050'}, stamps: {}, city: 'hn'}))"
READY = "window.__game && __game.world && document.querySelector('.gm-loading').hidden && !__game.riding"
INFO = """(() => { const g = window.__game; if (!g?.world) return {}; const m = g.world.renderer.info.memory;
  return { city: g.cityId, geo: m.geometries, tex: m.textures, prog: g.world.renderer.info.programs?.length | 0,
    tiles: g.stream?.stats?.tiles ?? null, streets: g.stream?.detail?.stats.tiles ?? null, gpuMB: gpuMB() }; })()"""
# the GPU side (a phone tab's limit covers it too): what the page allocates on the GPU, counted at the WebGL calls
# themselves (every context of the tab: the role-play's, the 2.5D layer's, the map's): textures by their internal format
# and every mip level (a compressed one at its own bytes: KTX2 savings show), uniform-bound arrays included (the ground's
# layers, bound in onBeforeCompile, which a walk of the scene's material slots never saw), vertex and index buffers,
# render targets; a texture, buffer or renderbuffer counts until deleted, a context until lost. The canvas's own drawing
# buffer is left out (the browser's, as before).
GPU = r"""(() => {
  const BPP = { 0x1908: 4, 0x1907: 4, 0x8058: 4, 0x8051: 4, 0x8C43: 4, 0x8C41: 4, 0x1909: 1, 0x1906: 1, 0x190A: 2, 0x8229: 1, 0x822B: 2,
    0x822D: 2, 0x822E: 4, 0x822F: 4, 0x8230: 8, 0x881A: 8, 0x881B: 8, 0x8814: 16, 0x8815: 16, 0x8C3A: 4, 0x8C3D: 4, 0x8D62: 2, 0x8056: 2, 0x8057: 2, 0x8059: 4,
    0x81A5: 2, 0x81A6: 4, 0x8CAC: 4, 0x88F0: 4, 0x8CAD: 8, 0x8D48: 1, 0x84F9: 4,
    0x9270: 0.5, 0x9271: 0.5, 0x9272: 1, 0x9273: 1, 0x9274: 0.5, 0x9275: 0.5, 0x9276: 0.5, 0x9277: 0.5, 0x9278: 1, 0x9279: 1, 0x8D64: 0.5,
    0x83F0: 0.5, 0x83F1: 0.5, 0x83F2: 1, 0x83F3: 1, 0x8C4C: 0.5, 0x8C4D: 0.5, 0x8C4E: 1, 0x8C4F: 1, 0x8E8C: 1, 0x8E8D: 1, 0x93B0: 1, 0x93D0: 1,
    0x8C00: 0.5, 0x8C01: 0.25, 0x8C02: 0.5, 0x8C03: 0.25 };
  const bpp = (f) => BPP[f] ?? 4, S = new Map(); // (context → its allocations)
  const st = (gl) => { let s = S.get(gl); if (!s) S.set(gl, s = { t: new Map(), b: new Map(), r: new Map(), u: 0, bt: {}, bb: {}, rb: null }); return s; };
  const tex = (gl, target) => { const s = st(gl), t = s.bt[s.u + ":" + (target >= 0x8515 && target <= 0x851A ? 0x8513 : target)]; if (!t) return null;
    let m = s.t.get(t); if (!m) s.t.set(t, m = new Map()); return m; };
  const chain = (w, h, d, lv, f, faces, d3) => { let n = 0; for (let i = 0; i < lv; i++) n += Math.max(1, w >> i) * Math.max(1, h >> i) * (d3 ? Math.max(1, d >> i) : d); return n * bpp(f) * faces; }; // (an array's layers stay at every level; a 3D texture's depth halves)
  const wrap = (P, name, f) => { const o = P[name]; if (o) P[name] = function (...a) { const r = o.apply(this, a); try { f(this, a, r); } catch {} return r; }; };
  for (const P of [globalThis.WebGL2RenderingContext?.prototype, globalThis.WebGLRenderingContext?.prototype].filter(Boolean)) {
    wrap(P, "activeTexture", (gl, a) => { st(gl).u = a[0]; });
    wrap(P, "bindTexture", (gl, a) => { const s = st(gl); s.bt[s.u + ":" + a[0]] = a[1]; });
    wrap(P, "bindBuffer", (gl, a) => { st(gl).bb[a[0]] = a[1]; });
    wrap(P, "bindRenderbuffer", (gl, a) => { st(gl).rb = a[1]; });
    wrap(P, "deleteTexture", (gl, a) => { st(gl).t.delete(a[0]); });
    wrap(P, "deleteBuffer", (gl, a) => { st(gl).b.delete(a[0]); });
    wrap(P, "deleteRenderbuffer", (gl, a) => { st(gl).r.delete(a[0]); });
    // storage: the whole chain at once (array textures: every layer at every level; cube maps: 6 faces)
    wrap(P, "texStorage2D", (gl, a) => tex(gl, a[0])?.set("S", chain(a[3], a[4], 1, a[1], a[2], a[0] === 0x8513 ? 6 : 1, false)));
    wrap(P, "texStorage3D", (gl, a) => tex(gl, a[0])?.set("S", chain(a[3], a[4], a[5], a[1], a[2], 1, a[0] === 0x806F)));
    // one level (of one face) at a time: re-uploads replace, never add
    wrap(P, "texImage2D", (gl, a) => { const [w, h] = a.length >= 8 ? [a[3], a[4]] : [a[5]?.width || a[5]?.videoWidth || 0, a[5]?.height || a[5]?.videoHeight || 0];
      tex(gl, a[0])?.set(a[0] + ":" + a[1], w * h * bpp(a[2])); });
    wrap(P, "texImage3D", (gl, a) => tex(gl, a[0])?.set("3:" + a[1], a[3] * a[4] * a[5] * bpp(a[2])));
    wrap(P, "compressedTexImage2D", (gl, a) => tex(gl, a[0])?.set(a[0] + ":" + a[1], typeof a[6] === "object" ? a[6].byteLength : 0));
    wrap(P, "compressedTexImage3D", (gl, a) => tex(gl, a[0])?.set("3:" + a[1], typeof a[7] === "object" ? a[7].byteLength : 0));
    wrap(P, "generateMipmap", (gl, a) => { const m = tex(gl, a[0]); if (m && !m.has("S")) { let b = 0; for (const [k, v] of m) if (/:0$/.test(k)) b += v; m.set("mips", b / 3); } });
    wrap(P, "bufferData", (gl, a) => { const s = st(gl), b = s.bb[a[0]]; if (b) s.b.set(b, typeof a[1] === "number" ? a[1] : ((a[4] || 0) ? a[4] * (a[1].BYTES_PER_ELEMENT || 1) : (a[1]?.byteLength || 0) - (a[3] || 0) * (a[1]?.BYTES_PER_ELEMENT || 1))); });
    wrap(P, "renderbufferStorage", (gl, a) => { const s = st(gl); if (s.rb) s.r.set(s.rb, a[2] * a[3] * bpp(a[1])); });
    wrap(P, "renderbufferStorageMultisample", (gl, a) => { const s = st(gl); if (s.rb) s.r.set(s.rb, Math.max(1, a[1]) * a[3] * a[4] * bpp(a[2])); });
    wrap(P, "getExtension", (gl, a, ext) => { if (a[0] === "WEBGL_lose_context" && ext && !ext.__w) { ext.__w = 1; const o = ext.loseContext; ext.loseContext = function () { S.delete(gl); return o.call(this); }; } });
  }
  window.gpuMB = () => { let n = 0; for (const [gl, s] of S) { if (gl.isContextLost()) { S.delete(gl); continue; }
    for (const m of s.t.values()) for (const v of m.values()) n += v; for (const v of s.b.values()) n += v; for (const v of s.r.values()) n += v; }
    return Math.round(n / 1048576); };
})();"""


# A hung page or CDP call (no timeout of its own: pg.evaluate, cdp.send) or a journey past --run-timeout ends the
# process loudly with the step it was on (exit 3), instead of hanging the job (a local run once hung 2.5 h).
WATCH = {"step": "launch", "call": None, "until": None, "end": None}


def at(step):
    WATCH["step"] = step
    print(f"... {step}", flush=True)


def _watchdog():
    while True:
        time.sleep(1)
        now, u, e = time.time(), WATCH["until"], WATCH["end"]
        if (u and now > u) or (e and now > e):
            why = f"{WATCH['call']} took over {CALL_S} s" if u and now > u else f"the journey took over {RUN_MIN} min"
            print(f"HUNG at step '{WATCH['step']}': {why}", flush=True)
            os._exit(3)


threading.Thread(target=_watchdog, daemon=True).start()


def guarded(fn, name, secs=None):
    """fn under the watchdog: CALL_S (or secs: a wait's own timeout, plus a minute) from each call's start."""
    def call(*a, **k):
        t = k.get("timeout")
        WATCH["call"], WATCH["until"] = f"{name}({str(a[0])[:80] if a else ''})", time.time() + (secs or (t / 1000 + 60 if t else CALL_S))
        try:
            return fn(*a, **k)
        finally:
            WATCH["until"] = None
    return call


def run_once():
    WATCH["end"] = time.time() + RUN_MIN * 60
    at("launch")
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--enable-precise-memory-info", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = (b.new_context(viewport={"width": 1440, "height": 900}, bypass_csp=True) if DESKTOP else  # (--desktop: the role-play's gate, owner 2026-12-08)
               b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True, bypass_csp=True))
        pg = ctx.new_page()
        pg.evaluate, pg.goto = guarded(pg.evaluate, "evaluate"), guarded(pg.goto, "goto", 120)
        pg.wait_for_function, pg.wait_for_timeout = guarded(pg.wait_for_function, "wait_for_function"), guarded(pg.wait_for_timeout, "wait_for_timeout", 600)
        # the true peak: V8's own GC trace events (MinorGC / MajorGC: the used heap just before each collection) fire
        # inside long tasks too, where the 100 ms sampler below never runs (a scene build's houses pass)
        trace = os.path.join(tempfile.mkdtemp(), "gc.json")
        b.start_tracing(page=pg, path=trace, categories=["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-v8.gc"])
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        cdp = ctx.new_cdp_session(pg)
        cdp.send = guarded(cdp.send, "cdp")
        # the renderer process's resident memory, sampled from outside every 100 ms (never blocked by a long task: what
        # the OS sees, JS heap, ArrayBuffers alive or dead-but-unfreed, DOM, decoded images)
        rss, bcdp = {"peak": 0, "on": True, "pids": []}, b.new_browser_cdp_session()
        bcdp.send = guarded(bcdp.send, "browser cdp")
        renderers = lambda: rss.__setitem__("pids", [int(x["id"]) for x in bcdp.send("SystemInfo.getProcessInfo")["processInfo"] if x["type"] == "renderer"])  # noqa: E731 (refreshed at each step: a navigation may swap the process)
        renderers()
        def watch():
            while rss["on"]:
                for pid in list(rss["pids"]):
                    o = subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
                    if o: rss["peak"] = max(rss["peak"], int(o) / 1024)
                time.sleep(0.1)
        threading.Thread(target=watch, daemon=True).start()
        cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1 if DESKTOP else 4})
        pg.add_init_script(SAVE)
        pg.add_init_script(GPU)
        # the peak a phone feels: performance.memory sampled every 100 ms (garbage included), reset after each step
        pg.add_init_script("window.__pk=[0,0];setInterval(()=>{const m=performance.memory;if(m){__pk[0]=Math.max(__pk[0],m.usedJSHeapSize);__pk[1]=Math.max(__pk[1],m.totalJSHeapSize)}},100)")
        rows = []

        # ArrayBuffers: B counts those held after each step's forced GC (owner 2026-12-07: B counts held memory after the
        # step's GC; read before it, dead buffers swung B by 50 MB between runs of one build). The buffers read at the
        # scene builds' yields (dead ones included) are printed for reference only.
        abuf = {"max": 0.0, "yield": 0.0}
        def ab_poll():
            h = cdp.send("Runtime.getHeapUsage")  # (answered at the page's next yield: between the build's phases)
            abuf["yield"] = max(abuf["yield"], h.get("backingStorageSize", 0) / 2**20)
        def wait_ready(expr, timeout):
            """Wait for expr, reading the ArrayBuffers held at every yield meanwhile (after houses, after placement …)."""
            t_end = time.time() + timeout / 1000
            while not pg.evaluate(f"!!({expr})"):
                if time.time() > t_end: raise TimeoutError(expr)
                ab_poll()
                time.sleep(0.05)
        def heap(step):
            at(f"measure: {step}")
            renderers()
            pm = pg.evaluate("(() => { const r = __pk; window.__pk = [0, 0]; return r; })()")
            cdp.send("HeapProfiler.collectGarbage")
            h = cdp.send("Runtime.getHeapUsage")
            used, ext = h["usedSize"] / 2**20, h.get("backingStorageSize", 0) / 2**20
            abuf["max"] = max(abuf["max"], ext)
            info = pg.evaluate(INFO25 if ATLAS else INFO)
            rows.append((step, used + ext, info, pm[1] / 2**20))
            print(f"{step:<30} gc'd heap {used:5.1f} + buffers {ext:5.1f} MB | step peak used {pm[0] / 2**20:5.1f} total {pm[1] / 2**20:5.1f}  {json.dumps(info)}", flush=True)

        if ATLAS:  # --atlas25d: the map's 2D <-> 2.5D <-> A1 switches instead of the role-play journey
            atlas(pg, heap)
        else:
            t0 = time.time()
            at("open" + (f" the map at {MAP}" if MAP else " hn"))
            if MAP:  # the path most players take: the 2D map at village zoom near Hà Nội, then the role-play from it
                pg.goto(BASE + "#at=" + MAP)
                renderers()
                pg.wait_for_function("!!(window.__app && __app.game && !document.getElementById('loading'))", timeout=180000)
                pg.wait_for_timeout(opt("--map-wait", 8) * 1000)
                heap(f"map at {MAP}")
                t0 = time.time()
                at("enter hn from the map")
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
                    at(f"streets {k + 1}")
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
                at(f"switch {i + 1} → {to}")
                pg.evaluate(f"__game.enter('{to}')")
                wait_ready(READY + f" && __game.cityId === '{to}'", 180000)
                pg.wait_for_timeout(6000)
                heap(f"switch {i + 1} → {to}")
            for i in range(RIDES):
                at(f"ride {i + 1}")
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
        at("results")
        peak, held = max(r[3] for r in rows), max(r[1] for r in rows)
        b.stop_tracing()
        rss["on"] = False
        true_peak, true_global, dom = true_used(trace)
        bmem = true_peak + abuf["max"] + dom  # B, the gate: what the tab holds at its worst (each part's own peak)
        shutil.rmtree(os.path.dirname(trace), ignore_errors=True)
        gpu = max((r[2].get("gpuMB") or 0) for r in rows)
        print(f"MEMORY (B) {bmem:.1f} MB = true JS peak {true_peak:.1f} (used before a GC, any task) + ArrayBuffers held {abuf['max']:.1f} (after each step's GC; {abuf['yield']:.1f} at the builds' yields, dead ones included) + DOM side {dom:.1f} · GPU buffers + textures {gpu} MB (max at a step) · churn (c) {true_global:.1f} MB (V8's GC trigger: ArrayBuffer bytes allocated since the last full GC, not held memory)")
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
    # churn: the mean of the runs, not the median. (c) is the most V8 consumed before a full GC, so one journey reads one
    # of a few levels, a full GC early or late (CI, one tree, one commit: direct 248 / 269 / 289 / 320-336, from the map
    # 357 / 390 / 440 / 475 / 530 / 563 MB). A median of 3 then jumps a whole level: main-vs-main flipped the ×1.1
    # ratchet (#112: 320 vs 291). Resampling the 40 head/main pairs of 20 CI runs (same code, 6 journeys each), a false
    # fail: median of 3 5.9 %, mean of 3 2.1 %, mean of 5 1.0 % (min 1.8 %, trimmed mean 6.1 %).
    churn = statistics.mean(r["global"] for r in out)
    ok = med("mem") <= BUDGET and med("gpu") <= GPU_BUDGET and (not CHURN or churn <= CHURN) and not any(r["errs"] for r in out)
    print(f"MEDIAN of {RUNS}: memory B {med('mem'):.1f} MB (budget {BUDGET:g}) · GPU {med('gpu'):.0f} MB (budget {GPU_BUDGET:g}) · churn (c) {churn:.1f} MB (mean of {RUNS})"
          f"{f' (ratchet {CHURN:g})' if CHURN else ''} · true JS {med('used'):.1f} · renderer RSS {med('rss'):.1f} · sampled total {med('sampled'):.1f} MB (reference) → {'ok' if ok else 'OVER'}")
    return 0 if ok else 1


def atlas(pg, heap):
    """--atlas25d: the map's 2D ↔ 2.5D ↔ A1 switches on the phone profile (?twofive=1: the models and the world even
    on the test's software GL, as a phone's GPU draws them)."""
    at("atlas: open the 2D map")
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
