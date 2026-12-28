"""How fast the 3D role-play runs: THE one way to measure it. Drawn frames only, walking, at four places; exits 1 when a place is over the limit.

  python tools/perf_frames.py [BASE] [--limit 17.5] [--places street,crowd,benthanh,caobang] [--free] [--profile DIR] [--query "?people=old"] [--why]

What it counts: from one DRAWN picture to the next. The game draws at most 60 a second while keys are held and 30 when nobody has pressed
one for 3 s (mode.js frameMs), so a probe that stands still measures that limit, and one that counts every requestAnimationFrame counts
calls in which nothing is drawn. Both happened (2026-12-27: 36 ms and 13 ms, the truth was 19).
  own limit (always): W held, the game's limit of 60, an ordinary browser: what a player gets; --limit is for its mean in ms.
  --free: the same without any limit, browser or game: what a picture costs.
work: the game's own script in a picture; as long as the frame itself, the processor is what it waits for, not the graphics card.
Mtris, calls: with the shadow pictures. px: the size drawn (drs.js may lower it). --profile: a processor profile of each place as well.
--why: 20 s more, by Chrome's trace: the processor time each picture really had (what a full machine takes away does not count, so it can be
compared by turns on a busy one), the memory's collections, and the longest pictures with what ran in them (their numbers with the
profiler's own work in them).
Run it alone on the machine, on a real graphics chip: HEAVY_ALONE=1 sh tools/heavy.sh …
"""
import bisect
import collections
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

args = sys.argv[1:]
opt = lambda k, d: type(d)(args[args.index(k) + 1]) if k in args else d  # noqa: E731
sys.path.insert(0, str(Path(__file__).resolve().parent))
from regress import own_base  # noqa: E402

BASE = own_base(next((a for a in args if a.startswith("http")), "http://127.0.0.1:8765/"), explicit=any(a.startswith("http") for a in args))
PLACES = {  # name: (scene, x, y, yaw, the hour in Vietnam)
    "crowd": ("hcm", 504, 356, -0.91, "17:15"), "street": ("hcm", 477.9, 107.1, 1.2, "10:00"),
    "benthanh": ("hcm", 60, -60, 2.4, "17:15"), "caobang": ("cao-bang", 200, -200, 1.2, "10:00"),
}
GPU = ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] if sys.platform == "darwin" else ["--enable-gpu", "--ignore-gpu-blocklist"]
FREE = ["--disable-gpu-vsync", "--disable-frame-rate-limit"]
RUN = """async (free) => { const G = __game, info = G.world.renderer.info, own = G.frame, T = [], W = [], N = [], C = []; let last = 0;
  if (free) Object.defineProperty(G, 'frameMs', { configurable: true, get: () => 0, set() {} }); // (frameMs = 0 would mean: choose it yourself)
  await new Promise((r) => setTimeout(r, 1500)); info.autoReset = false;
  G.frame = function (ts) { const n = G.frames, a = performance.now(); info.reset(); own.call(this, ts); if (G.frames === n) return;
    W.push(performance.now() - a); if (last) T.push(a - last); last = a; N.push(info.render.triangles / 1e6); C.push(info.render.calls); };
  await new Promise((r) => setTimeout(r, 10000)); G.frame = own; info.autoReset = true; delete G.frameMs;
  const all = (l) => { const s = [...l].sort((a, b) => a - b), q = (p) => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(1); return { mean: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1), p50: q(0.5), p95: q(0.95), p99: q(0.99), max: q(1) }; };
  const e = G.world.renderer.domElement; return { drawn: T.length, frame: all(T), work: all(W), Mtris: all(N), calls: all(C), px: [e.width, e.height], look: G.world.lodTier }; }"""


def why(ev, longest=4):
    """The report of a trace's events: the page's main thread."""
    draws = {e["pid"] for e in ev if e.get("name") == "FireAnimationFrame"}
    main_ = next((e["pid"], e["tid"]) for e in ev if e.get("name") == "thread_name" and e["args"].get("name") == "CrRendererMain" and e["pid"] in draws)
    mine = [e for e in ev if (e["pid"], e["tid"]) == main_ and e.get("ph") == "X"]
    frames = sorted((e for e in mine if e["name"] == "FireAnimationFrame"), key=lambda e: e["ts"])[2:]
    cpu, gc = sorted(e.get("tdur", 0) / 1e3 for e in frames if e.get("tdur", 0) > 2000), [e for e in mine if e["name"] in ("MinorGC", "MajorGC")]
    q = lambda f: round(cpu[min(len(cpu) - 1, int(len(cpu) * f))], 1)  # noqa: E731
    nodes, up, at, prof, t = {}, {}, [], None, 0
    for e in sorted((e for e in ev if e.get("name") in ("Profile", "ProfileChunk") and e["pid"] == main_[0]), key=lambda e: e["ts"]):
        d = e["args"]["data"]
        if e["name"] == "Profile":
            if e["tid"] == main_[1]:
                prof, t = e.get("id"), d["startTime"]
        elif e.get("id") == prof:
            for n in d.get("cpuProfile", {}).get("nodes", []):
                c = n["callFrame"]
                nodes[n["id"]], up[n["id"]] = f"{c['functionName'] or '-'} {c.get('url', '').split('/js/')[-1]}:{c.get('lineNumber', -1) + 1}", n.get("parent")
            for i, dt in zip(d.get("cpuProfile", {}).get("samples", []), d.get("timeDeltas", [])):
                t += dt
                at.append((t, i))
    at.sort()
    out = [f"     processor ms a drawn picture{' (with the profiler)' if longest else ''}: mean {sum(cpu) / len(cpu):.1f} p50 {q(.5)} p95 {q(.95)} p99 {q(.99)} max {q(1)}; over 25 ms: {sum(c > 25 for c in cpu)} of {len(cpu)}; memory collected {len(gc)} times, {sum(e.get('tdur', 0) for e in gc) / 1e3:.0f} ms, longest {max([e.get('tdur', 0) for e in gc] or [0]) / 1e3:.0f}"]
    for e in sorted(frames, key=lambda e: -e.get("tdur", 0))[:longest]:
        ran = [i for _, i in at[bisect.bisect(at, (e["ts"],)):bisect.bisect(at, (e["ts"] + e["dur"],))] if i in nodes and "(idle)" not in nodes[i]]
        inn = collections.Counter()
        for i in ran:  # (the samples come seldom on a full machine: each takes an equal share of the picture's time)
            seen = set()
            while i in nodes:
                seen.add(nodes[i])
                i = up[i]
            inn.update(seen)
        out.append(f"     {e.get('tdur', 0) / 1e3:.0f} ms: " + ", ".join(f"{k} {v * e['tdur'] / 1e3 / len(ran):.0f}" for k, v in inn.most_common(14) if "(root)" not in k))
    return "\n".join(out)


def main():
    limit, free, prof, bad = opt("--limit", 17.5), "--free" in args, opt("--profile", ""), []
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chromium", args=GPU + (FREE if free else []))
        for name in opt("--places", ",".join(PLACES)).split(","):
            scene, x, y, yaw, hour = PLACES[name]
            pg = b.new_context(viewport={"width": 1440, "height": 810}, bypass_csp=True, service_workers="block").new_page()
            save = json.dumps({"v": 1, "char": {"name": "Lan", "home": "HCM", "look": "021050"}, "stamps": {}, "city": scene, "pos": {"city": scene, "x": x, "y": y, "yaw": yaw}})
            pg.add_init_script(f"{{ const n = Date.now.bind(Date), d = Date.parse('2026-12-26T{hour}:00+07:00') - n(); Date.now = () => n() + d; }} localStorage.setItem('vnciv-game', {json.dumps(save)})")
            pg.goto(f"{BASE}{opt('--query', '')}#game={scene}")
            pg.wait_for_function("window.__game?.world && document.querySelector('.gm-loading')?.hidden", timeout=300000)
            pg.wait_for_timeout(25000)  # (the trees, people and squares that arrive after the first picture)
            pg.keyboard.down("w")
            r = pg.evaluate(RUN, free)
            if prof:
                c = pg.context.new_cdp_session(pg)
                c.send("Profiler.enable")
                c.send("Profiler.setSamplingInterval", {"interval": 250})
                n = pg.evaluate("__game.frames")
                c.send("Profiler.start")
                pg.wait_for_timeout(10000)
                d = c.send("Profiler.stop")["profile"]
                r["profiled"] = pg.evaluate("__game.frames") - n
                (Path(prof) / f"{name}.cpuprofile").write_text(json.dumps(d))
            told = ""
            if "--why" in args:
                c, got = pg.context.new_cdp_session(pg), []
                c.on("Tracing.dataCollected", lambda d, got=got: got[-1].extend(d["value"]))
                c.on("Tracing.tracingComplete", lambda _, got=got: got.append([]))
                for more in ([], ["disabled-by-default-v8.cpu_profiler"]):  # (the numbers without the profiler: it takes up to a third of a picture itself)
                    got[:] = [[]]
                    c.send("Tracing.start", {"transferMode": "ReportEvents", "traceConfig": {"traceBufferSizeInKb": 600000, "includedCategories": ["toplevel", "devtools.timeline", "disabled-by-default-devtools.timeline", "v8", "__metadata", *more]}})
                    pg.wait_for_timeout(10000)
                    c.send("Tracing.end")
                    while len(got) < 2:
                        pg.wait_for_timeout(200)
                    told += "\n" + why(got[0], 4 if more else 0)
            pg.keyboard.up("w")
            over = not free and r["frame"]["mean"] > limit
            bad += [name] * over
            print("OVER" if over else "ok  ", name, hour, "no limit" if free else "own limit", json.dumps(r), "load", round(os.getloadavg()[0], 1), told, flush=True)
            pg.context.close()
        b.close()
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
