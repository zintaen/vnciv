"""Browser regression suite: re-checks bugs fixed in earlier audit rounds (hash links, Back/Forward, docks, Esc order,
focus return, the journeys, share captions, idle frames, ...). Each check is a short Playwright journey that ends in
one JS assertion; any page error or console error/warning also fails it.

    uv run --with playwright python tools/regress.py             # every check, against http://127.0.0.1:8765/
    uv run --with playwright python tools/regress.py back esc    # only checks whose name contains "back" or "esc"
    REGRESS_BASE=http://127.0.0.1:8766/ uv run --with playwright python tools/regress.py

If the server at REGRESS_BASE does not serve this checkout's web/ (nothing there, or another worktree's server), the
suite serves web/ itself on a free local port. Needs Playwright's Chromium
(`uv run --with playwright playwright install chromium` once). Takes a few minutes; exits 1 if any check fails.
CI runs it in shards balanced by each check's recorded time (shard(), .github/workflows/gates.yml).

The checks live in tools/regress/checks/<NNN>_<feature>.py, one file per feature, each a CHECKS list (run in file-name
order); the helpers they share (READY, CLOCK, idle(), overlaps(), sweep(), …) are in tools/regress/common.py. A new
feature adds its own checks file and edits nothing else.

A check is a dict: name, url (query + hash after the base), vp (w, h), optional phone / reduced / slow (paths served
`delay` s late by a local slow server, default 1.5) / init (a script run before the page's own) /
ready (the load condition, default READY), steps, and expect (a JS expression that must be truthy at the end). Steps:
("wait", ms) ("js", expr) ("key", key) ("click", selector) ("focus", selector) ("until", expr) ("settle",) ("goto", url) ("reload",)
("save", name, expr) (expect reads it as S.name) ("fast",) (stop slowing) ("resize", w, h) ("mouse", x, y)
("gc",) (the page's memory is collected: what a WeakRef still finds after it is held by something)
("download", selector) (file name in window.__dl). Or name, cmd ([script, args…]): a tool run as `python script BASE
args…` that fails the check with a non-zero exit (the phone heap budget, tools/perf_heap.py).
"""
import http.server
import importlib.util
import json
import os
import re
import sys
import threading
import time
import urllib.request
from pathlib import Path

from regress.common import BASE, GAME_READY, READY, SETTLED, WEATHER, WEATHER_FIXTURE, WEB, serves_this_tree  # noqa: F401

SAVE_S = 1200  # (a "save" step's longest time, s)
CHECKS_DIR = Path(__file__).resolve().parent / "checks"
KNOWN = Path(__file__).resolve().parent / "known_failures.txt"


def known_failures(path=KNOWN):
    """{check name: cause} from known_failures.txt ("<exact check name> | <cause>" per line, # comments)."""
    out = {}
    for line in (path.read_text().splitlines() if path.exists() else []):
        if line.strip() and not line.startswith("#"):
            name, _, cause = line.partition(" | ")
            out[name.strip()] = cause.strip()
    return out


CHECK_SCOPE = {
    "010_layout.py": "2d",
    "020_battery.py": "2d",
    "030_layers_link.py": "2d",
    "040_now.py": "2d",
    "050_at_links.py": "2d",
    "060_history.py": "2d",
    "070_docks.py": "2d",
    "080_keyboard.py": "2d",
    "090_lens_loading.py": "2d",
    "100_share.py": "2d",
    "110_datahub.py": "2d",
    "120_topbar.py": "2d",
    "130_roleplay.py": "both",
    "140_review_fixes.py": "both",
    "150_home.py": "2d",
    "160_one_opener.py": "both",
    "170_notebook.py": "2d",
    "180_motion3d.py": "3d",
    "190_motion2d.py": "2d",
    "200_panels.py": "2d",
    "210_camera3d.py": "3d",
    "210_loop2d_coast.py": "2d",
    "211_loop2d_life.py": "2d",
    "212_loop2d_city.py": "2d",
    "213_loop2d_water.py": "2d",
    "214_loop2d_battery_models.py": "2d",
    "220_country3d.py": "3d",
    "220_map_release.py": "both",
    "230_accuracy.py": "3d",
    "230_atlas25d.py": "both",
    "230_cityview_units.py": "2d",
    "230_gamestate.py": "3d",
    "230_parity.py": "both",
    "240_ants.py": "2d",
    "240_squares2d.py": "2d",
    "245_lakes2d.py": "2d",
    "250_chat.py": "3d",
    "250_look3d.py": "3d",
    "250_zoom2d.py": "2d",
    "251_fun3d.py": "3d",
    "251_zoomfast.py": "2d",
    "252_tag.py": "3d",
    "253_fun_defaults.py": "3d",
    "253_look3d_shots.py": "3d",
    "254_fps3d.py": "3d",
    "254_fun_reference.py": "3d",
    "255_fog3d.py": "3d",
    "255_hud_glass.py": "3d",
    "256_fun_keys.py": "3d",
    "256_game_i18n.py": "3d",
    "257_hud_fit.py": "3d",
    "258_fun_anim.py": "3d",
    "259_hud_reference.py": "3d",
    "260_assets.py": "both",
    "260_collide3d.py": "3d",
    "260_light3d.py": "3d",
    "261_desktop3d.py": "3d",
    "261_night_models2d.py": "2d",
    "262_lamps3d.py": "3d",
    "263_shadowcut3d.py": "3d",
    "270_signals3d.py": "3d",
    "271_seamless3d.py": "3d",
    "272_living3d.py": "3d",
    "275_release_pillars.py": "both",
    "278_crash3d.py": "3d",
    "278_seethrough3d.py": "3d",
    "279_resize3d.py": "3d",
    "277_travel_route.py": "3d",
    "300_shell3d.py": "3d",
    "306_twin_roads.py": "3d",
}


def checks(folder=CHECKS_DIR):
    """Every check, from each checks/*.py file's CHECKS in file-name order (a feature adds its own file). CI's shards:
    REGRESS_FILES=010,020 keeps the files whose names start with one of those; REGRESS_SCOPE=2d|3d|all filters checks
    by CHECK_SCOPE (with "both" always included, and unlisted files defaulting to "both"); REGRESS_NO_CMD=1 leaves out
    the checks that are their own script (the memory gate, which CI runs on its own against main), except those marked
    ci=True; REGRESS_SHARD=i/n keeps shard i of n (shard(): balanced by the recorded times)."""
    out = []
    only = [x for x in os.environ.get("REGRESS_FILES", "").split(",") if x]
    scope = os.environ.get("REGRESS_SCOPE", "").strip()
    if scope not in ("2d", "3d"):
        scope = ""
    for f in sorted(folder.glob("*.py")):
        if only and not f.name.startswith(tuple(only)):
            continue
        file_scope = CHECK_SCOPE.get(f.name, "both")
        if scope and file_scope not in (scope, "both"):
            continue
        spec = importlib.util.spec_from_file_location(f"regress.checks.{f.stem}", f)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        out += [c for c in m.CHECKS if not (c.get("cmd") and os.environ.get("REGRESS_NO_CMD") and not c.get("ci"))]
    i, n = map(int, os.environ.get("REGRESS_SHARD", "0/1").split("/"))
    return shard(out, i, n) if n > 1 else out


TIMES = Path(__file__).resolve().parent / "timings.json"  # {check name: seconds on CI's runners}: tools/regress/timings.py


def shard(todo, i, n, times=None):
    """Shard i of n: the checks with a recorded time longest first, each onto the shard with the least time so far
    (greedy), then the ones without (new or renamed) round robin; each shard keeps the suite's order. Every shard
    computes the same split from the same list."""
    if times is None:
        times = json.loads(TIMES.read_text()) if TIMES.exists() else {}
    load, pick = [0.0] * n, {}
    for k in sorted((k for k, c in enumerate(todo) if c["name"] in times), key=lambda k: (-times[todo[k]["name"]], k)):
        s = min(range(n), key=lambda s: (load[s], s))
        pick[k] = s
        load[s] += times[todo[k]["name"]]
    rest = [k for k in range(len(todo)) if k not in pick]
    pick.update({k: j % n for j, k in enumerate(rest)})
    return [c for k, c in enumerate(todo) if pick[k] == i]


def answers(base):
    try:
        urllib.request.urlopen(base, timeout=5).close()
        return True
    except (OSError, ValueError):
        return False


def own_base(base, explicit=False):
    """base when the server there serves this checkout's web/, else this tree served on a free local port (said so):
    a server of another worktree on the same port would test that tree's code (common.serves_this_tree). An explicit
    URL (the caller named it: an argument or the tool's own variable) is the caller's choice whenever something answers
    there (ci_memory serves main's web/ and passes its URL to head's perf_heap); with nothing there, this tree."""
    if serves_this_tree(base) or (explicit and answers(base)):
        return base
    b = slow_base()  # with nothing slowed it is a plain static server
    print(f"nothing at {base} serves this checkout's web/; serving it at {b}")
    return b


def serve_if_needed():
    global BASE
    BASE = own_base(BASE)


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256  # the default 5 resets connections when the page asks for its ~100 modules at once
    daemon_threads = True

    def handle_error(self, request, client_address):
        # a page that navigates away mid-response closes its socket: a BrokenPipeError per aborted file, printed as a
        # traceback in the log (seen in CI's shards), not a failure of anything
        if not isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            super().handle_error(request, client_address)


class SlowHandler(http.server.SimpleHTTPRequestHandler):
    """Serves web/, answering paths that end with one of SLOW's keys that many seconds late (in its own thread, so the
    page and the checks keep running meanwhile: a slow network for one file)."""
    SLOW = {}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(WEB), **kw)

    def log_message(self, *a):
        pass

    def do_GET(self):
        path = self.path.split("?")[0]
        delay = max((d for k, d in self.SLOW.items() if path.endswith(k)), default=0)
        if delay:
            time.sleep(delay)
        super().do_GET()


_slow_base = None


def slow_base():
    global _slow_base
    if not _slow_base:
        # with byte ranges (pipeline serve's handler): the detailed grid and the role-play scenes read PMTiles archives
        sys.path.insert(0, str(WEB.parent))
        from pipeline.__main__ import _range_handler
        handler = type("SlowRangeHandler", (SlowHandler, _range_handler()), {})
        srv = Server(("127.0.0.1", 0), handler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        _slow_base = f"http://127.0.0.1:{srv.server_address[1]}/"
    return _slow_base


def run(browser, c):
    w, h = c.get("vp", (1440, 900))
    opts = dict(viewport={"width": w, "height": h}, bypass_csp=True)
    if c.get("reduced"):
        opts["reduced_motion"] = "reduce"
    ctx = browser.new_context(**opts, accept_downloads=True)
    # The weather layer is on by default: serve the GFS fixture instead of the live bucket (deterministic, offline-safe).
    ctx.route(WEATHER, lambda r: r.fulfill(path=str(WEATHER_FIXTURE), headers={"Access-Control-Allow-Origin": "*", "Content-Type": "application/json"}))
    # (and its hourly series.json, asked for when the fixture's hour is old: the same fixture, no series → its own hour)
    ctx.route(WEATHER.replace("now.json", "series.json"), lambda r: r.fulfill(path=str(WEATHER_FIXTURE), headers={"Access-Control-Allow-Origin": "*", "Content-Type": "application/json"}))
    # live feeds a check fixes (name → doc: the bucket's quakes.json, storms.json …), served instead of the bucket
    # (storms.json, asked for by the 3D world: none, unless the check says so; from the live bucket a network fault failed a check)
    for name, doc in {"storms.json": {"storms": []}, **(c.get("feeds") or {})}.items():
        body = json.dumps(doc(time.time()) if callable(doc) else doc)
        ctx.route(WEATHER.replace("now.json", name), (lambda b: lambda r: r.fulfill(body=b, headers={"Access-Control-Allow-Origin": "*", "Content-Type": "application/json"}))(body))
    saved = {}
    try:
        # no taking of the mouse: with no mouse there, headless Chromium on Linux answers it with an endless run of moves of its own, and a page
        # that draws in software falls behind: 3 GB of them waiting in the browser and as much in the page within a minute (it took GitHub's machines down)
        ctx.add_init_script("delete Element.prototype.requestPointerLock")
        pg = ctx.new_page()
        if os.environ.get("REGRESS_THROTTLE"):  # N: CDP CPU throttle (rate N), to reproduce a slow CI runner
            cdp = ctx.new_cdp_session(pg)
            cdp.send("Emulation.setCPUThrottlingRate", {"rate": float(os.environ["REGRESS_THROTTLE"])})
        errs = []
        pg.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
        # (Chromium's software GL prints "GL Driver Message … GPU stall due to ReadPixels" for any WebGL page it
        # composites headless: a driver performance note, not a page error)
        pg.on("console", lambda m: errs.append(f"console {m.type}: {m.text}" + (f" {m.location.get('url', '')}" if "Failed to load resource" in m.text else "")) if m.type in ("error", "warning") and "GL Driver Message" not in m.text else None)
        logs = []  # (an expect's `|| (console.log(…), false)`: the failing values, printed with the failure)
        pg.on("console", lambda m: logs.append(m.text[:6000 if os.environ.get("STUTTER") else 2000]) if m.type == "log" else None)
        base = BASE
        if c.get("slow"):
            SlowHandler.SLOW = {k: c.get("delay", 1.5) for k in c["slow"]}
            base = slow_base()
        if c.get("init"):
            pg.add_init_script(c["init"])

        def goto(u):
            pg.goto(base + u)
            # (a link into the role-play loads the map's extensions, READY, only once the mode is left (main.js mapShown): there
            # the game's own signal, its scene built and the loading screen gone)
            game = "ready" not in c and re.search(r"[#&]game=", u)
            pg.wait_for_function(GAME_READY if game else c.get("ready", READY), timeout=180000 if game else c.get("ready_s", 60) * 1000)  # (ready_s: a check's own wait, its reason beside it)
            pg.wait_for_timeout(1500)

        goto(c.get("url", ""))
        for step in c.get("steps", []):
            kind, arg = step[0], (step[1] if len(step) > 1 else None)
            if kind == "wait":
                pg.wait_for_timeout(arg)
            elif kind == "js":
                pg.evaluate(arg)
            elif kind == "key":
                pg.keyboard.press(arg)
                pg.wait_for_timeout(250)
            elif kind == "click":
                pg.click(arg)
                pg.wait_for_timeout(250)
            elif kind == "focus":
                pg.focus(arg)
            elif kind == "until":  # ("until", expr[, ms])
                ms = step[2] if len(step) > 2 else 15000
                try:
                    pg.wait_for_function(arg, timeout=ms)
                except Exception as e:  # (which of its waits, or the red says nothing)
                    raise type(e)(f"{str(e).splitlines()[0][:80]} waiting for {arg[:110]}") from e
            elif kind == "settle":
                pg.wait_for_function(SETTLED, timeout=15000)
                pg.wait_for_timeout(900)
            elif kind == "goto":  # a real load, even when only the hash differs
                pg.goto("about:blank")
                goto(arg)
            elif kind == "save":  # ("save", name, expr): keep a value across reloads; expect sees it as S.name
                # (never an endless wait: a page that stands still, waiting for what does not come, is a red with that reason)
                saved[arg] = pg.evaluate(f"(() => Promise.race([({step[2].strip().rstrip(';')}\n), new Promise((_, no) => setTimeout(() => no(new Error('no end of \"{arg}\" after {SAVE_S} s: the page stands still or is far too slow' + (window.__at ? '; it was at: ' + window.__at.slice(-6).join(', ') : ''))), {SAVE_S * 1000}))]))()")
            elif kind == "gc":  # what nothing holds is let go now (a WeakRef then tells what is still held)
                for _ in range(3):
                    pg.request_gc(); pg.wait_for_timeout(500)
            elif kind == "fast":  # stop slowing the extension files (for a reference load)
                SlowHandler.SLOW = {}
            elif kind == "reload":
                pg.reload()
                pg.wait_for_function(READY, timeout=60000)
                pg.wait_for_timeout(1500)
            elif kind == "mouse":  # ("mouse", x, y): move the real pointer
                pg.mouse.move(arg, step[2])
                pg.wait_for_timeout(100)
            elif kind == "resize":
                pg.set_viewport_size({"width": arg, "height": step[2]})
                pg.wait_for_timeout(1500)
            elif kind == "download":  # click a selector that downloads a file; its name goes to window.__dl
                with pg.expect_download() as d:
                    pg.click(arg)
                pg.evaluate("(f) => { window.__dl = f; }", d.value.suggested_filename)
            else:
                raise ValueError(f"unknown step {kind}")
        ok = pg.evaluate(f"(S) => ({c['expect']})", saved)
        if isinstance(ok, str) and ok.startswith("NOT RUN"):  # (it says itself that it met too little to judge)
            return ok
        if not ok:
            return f"expect false: {c['expect'][:160]}" + (f"\n     saved: {saved}" if saved else "") + "".join(f"\n     log: {x}" for x in logs[-3:]) + "".join(f"\n     page error: {x}" for x in errs[:3])
        if took := [x for x in logs if x.startswith("TOOK ")]:  # (a check that waits long says how long it took, passed or not: a slowdown shows)
            print(*took, sep="\n", flush=True)
        if os.environ.get("STUTTER"):  # (a measurement: its values are wanted when it passes too)
            print(*(x for x in logs if x.startswith("STUTTER")), sep="\n", flush=True)
        if errs:
            return "console: " + " | ".join(errs[:3])
        return None
    finally:
        ctx.close()


def verdict(names, fails, known):
    """(failures that fail the run, listed known failures, listed checks that passed here) for the checks run."""
    return [f for f in fails if f not in known], [f for f in fails if f in known], sorted(set(known) & set(names) - set(fails))


def run_cmd(c):
    """A check that is its own script (cmd: [path, args…], run with BASE first): fails on a non-zero exit, with its last line."""
    import subprocess
    r = subprocess.run([sys.executable, str(WEB.parent / c["cmd"][0]), BASE, *c["cmd"][1:]], capture_output=True, text=True, timeout=1800)
    return None if r.returncode == 0 else ((r.stdout + r.stderr).strip().splitlines() or [f"exit {r.returncode}"])[-1][:300]


def missing_assets(files: dict, root: Path = WEB.parent) -> list[str]:
    """The files of data/web-assets.json that are not on this disk, or empty (a page without one of them waits, or
    goes on without a part of the game, and its check then measures something else)."""
    def size(rel):
        try:
            return (root / rel).stat().st_size
        except OSError:
            return -1
    return sorted(rel for rel in files if size(rel) <= 0)


def main():
    sys.path.insert(0, str(WEB.parent))
    import store
    if gone := missing_assets(store.load_web()["files"]):
        sys.exit(f"nothing was checked: {len(gone)} files of data/web-assets.json are missing here. "
                 "Fetch them: uv run python tools/store.py pull --web\n  " + "\n  ".join(gone))
    from pipeline.build import pack
    pack.ensure()  # the page loads lenses_index.json + lens/<id>.json, made from lenses.json
    serve_if_needed()
    sel = [a.lower() for a in sys.argv[1:]]
    todo = [c for c in checks() if not sel or any(s in c["name"].lower() for s in sel)]
    fails, flaky = [], []
    t0 = time.time()
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        # REGRESS_SW_GL=1: software GL (SwiftShader, as tools/perf_heap.py) on a machine with a GPU, to see whether a
        # failure is the GPU's. (Forced on CI's runners it made every shard 3x slower: they keep Chromium's default.)
        sw = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] if os.environ.get("REGRESS_SW_GL") else []
        # STUTTER=1 measures frame times (291): the machine's own graphics chip, which only the full browser reaches headless
        gpu = dict(channel="chromium", args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]) if os.environ.get("STUTTER") else dict(args=sw)
        browser = p.chromium.launch(**gpu)

        # gpu=True: the check looks at what is only there with a graphics chip (the city from above, the way down); gpu=False: at what stands in for it.
        # Run on the other kind of machine it has seen nothing: "NOT RUN", counted apart, never as passed
        unseen = []
        if any("gpu" in c for c in todo):
            pg = browser.new_page()
            chip = not re.search("swiftshader|llvmpipe|software|basic render|^$", pg.evaluate("(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g?.getExtension('WEBGL_debug_renderer_info'); return g ? String(g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER)) : ''; })()"), re.I)
            pg.close()
            unseen = [c for c in todo if c.get("gpu", chip) != chip]
            todo = [c for c in todo if c not in unseen]
            for c in unseen:
                print(f"NOT RUN {c['name']} ({'no graphics chip here; STUTTER=1 takes the real one' if c['gpu'] else 'only without a graphics chip'})", flush=True)

        def one(c):
            t = time.time()
            try:
                err = run_cmd(c) if c.get("cmd") else run(browser, c)
            except Exception as e:  # a timeout or a selector that no longer exists
                err = f"{type(e).__name__}: {str(e).splitlines()[0][:200]}"
            print(f"{'NOT RUN' if err and err.startswith('NOT RUN') else 'FAIL' if err else 'PASS'} {c['name']} ({time.time() - t:.1f}s)" + (f"\n     {err}" if err else "") + (f"\n     {c['note']}" if c.get("note") else ""), flush=True)
            return err
        told = []  # tells="why": the check runs and prints its figures, a red one decides nothing (and is never counted as passed); for one release, the reason in its file
        first = {}  # every first-try failure: name → its error (the values the expect logged)
        for c in todo:
            if err := one(c):
                if err.startswith("NOT RUN"):
                    unseen.append(c)
                    continue
                if c.get("tells"):
                    told.append(c)
                    continue
                fails.append(c)
                first[c["name"]] = err
        todo = [c for c in todo if c not in unseen and c not in told]  # (never counted as passed)
        if fails and os.environ.get("REGRESS_RETRY"):  # CI: a failed check runs once more; it fails the run only if it
            print("\nretrying the failed checks once")  # fails twice (passing then: FLAKY, reported, not blocking)
            flaky = [c["name"] for c in fails if not one(c)]
            fails = [c for c in fails if c["name"] not in flaky]
        if os.environ.get("REGRESS_FLAKES"):  # the flake report (CI's artifact): which checks to harden, with values
            Path(os.environ["REGRESS_FLAKES"]).write_text(json.dumps(
                [{"name": n, "error": e, "passed_on_retry": n in flaky} for n, e in first.items()], ensure_ascii=False, indent=1))
        browser.close()
    fails = [c["name"] for c in fails]
    # runner-environment failures (known_failures.txt: each passes on main locally, its cause written next to it): they
    # run and are reported, but fail no gate; the fix takes the line off (a listed check that passes is printed as such)
    known = known_failures()
    fails, excused, stale = verdict({c["name"] for c in todo}, fails, known)
    print(f"\n{len(todo) - len(fails) - len(excused)}/{len(todo)} passed in {time.time() - t0:.0f}s" + (f"; NOT RUN here: {len(unseen)}" if unseen else "") + (f"; RED, decides nothing here: {', '.join(c['name'] + ' (' + c['tells'] + ')' for c in told)}" if told else "") + (f"; failed: {', '.join(fails)}" if fails else "")
          + (f"; FLAKY (failed, then passed on retry): {', '.join(flaky)}" if flaky else "")
          + (f"; KNOWN failures (tools/regress/known_failures.txt): {', '.join(excused)}" if excused else "")
          + (f"; PASSING but listed as known failures (take them off once fixed): {', '.join(stale)}" if stale else ""))
    print(f"known_failures.txt lists {len(known)} checks; {len(excused)} of them failed here")
    for x in excused:  # (an annotation on the run's page; it does not fail the job)
        if known[x].startswith("REAL BUG") and os.environ.get("GITHUB_ACTIONS"):
            print(f"::error title=REAL BUG, non-blocking by owner exception::{x}: {known[x]}")
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(f"### Regress {os.environ.get('REGRESS_SHARD', '')}: {len(todo) - len(fails) - len(excused)}/{len(todo)} passed\n\n"
                    + "".join(f"- NOT RUN {c['name']}\n" for c in unseen)
                    + "".join(f"- RED, decides nothing here: {c['name']} ({c['tells']})\n" for c in told)
                    + "".join(f"- FAIL {x}\n" for x in fails)
                    + "".join(f"- FLAKY (failed, then passed on retry; harden it) {x}: `{first[x][:300]}`\n" for x in flaky)
                    + "".join(f"- {'RED, REAL BUG' if known[x].startswith('REAL BUG') else 'KNOWN'} (non-blocking) {x}: {known[x]}\n" for x in excused)
                    + "".join(f"- PASSING but listed as known {x}\n" for x in stale)
                    + f"\nknown_failures.txt lists {len(known)} checks\n")
    # (none to run fails, unless files were named whose checks all run in their own jobs: memory, accuracy)
    sys.exit(1 if fails or not (todo or told or os.environ.get("REGRESS_FILES")) else 0)


if __name__ == "__main__":
    main()
