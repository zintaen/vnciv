"""Before and after of measured streets, for the review of a pull request: the game with main's street files beside the game with those of the working tree.

  uv run --with playwright==1.65.2 --with pillow python tools/street_pictures.py AREA OUT [--streets a,b] [--minutes 40] [--summary FILE.md]

`python3 -m pipeline street game AREA STREET` must have written the game's files (the pull request's; main's are read out of git, HEAD). Every street is seen at three places,
near (from the footpath's height) and far (over the roofs), by day and by night: twelve pairs, left main, right the working tree. Camera, hour, weather and
date are the same, people and traffic are off. OUT/index.html shows them all; OUT/pairs.json says how much of each picture changed. Exit 1: a street that is not
drawn, an error in the page, or a pair in which nothing changed near the street."""
import base64
import html
import io
import json
import mimetypes
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
from pipeline import rights  # noqa: E402
from pipeline.street.check import CLUSTER, DATA, NOTES  # noqa: E402
from pipeline.street.game import place  # noqa: E402
from regress import own_base  # noqa: E402
from regress.common import RUN_CLOCK, WEATHER, WEATHER_FIXTURE  # noqa: E402

VIEW, HOURS = (1280, 720), {"day": 10, "night": 20}
HOLD = "(()=>{const r=requestAnimationFrame.bind(window);let q=[];window.__hold=false;window.requestAnimationFrame=cb=>{if(window.__hold){q.push(cb);return 0}return r(cb)};window.__resume=()=>{window.__hold=false;const z=q;q=[];z.forEach(cb=>r(cb))}})()"
# where the scene's cameras stand: {name: [eye, look]} in the scene's metres (x east, y north, z up)
CAMS = """(id) => { const G = __game, st = G.C.measured.streets.find((s) => s.doc.id === id), f = st.f, L = f.length, z = (p) => G.world.surface(p[0], p[1]), out = {};
  [1 / 6, 1 / 2, 5 / 6].forEach((k, i) => { const a = L * k, s = i % 2 ? -1 : 1, e = f.at(Math.max(1, a - 7), -s * 2), l = f.at(Math.min(L - 1, a + 2), s * 7), h = f.at(Math.max(-20, a - 32), 0), g = z(f.at(a, 0));
    out[`${i + 1} near`] = [[...e, g + 1.7], [...l, g + 3.2]]; out[`${i + 1} far`] = [[...h, g + 16], [...f.at(a, 0), g + 2]]; });
  return out; }"""
# the game's own steps without its pictures: drawn in software (GitHub's machines) every frame takes seconds, and what loads would wait for them
STEP = """() => { let ts = performance.now(); const G = __game, T = (ms) => new Promise((ok) => setTimeout(ok, ms)); __hold = true;
  window.__steps = async (ms) => { for (const e = performance.now() + ms; performance.now() < e; await T(20)) G.update(1 / 30, (ts += 1000 / 30) / 1000); };
  const n = () => [performance.getEntriesByType('resource').length, G.stream?.stats?.loads, G.stream?.stats?.builds, G.stream?.stats?.queued, G.stream?.detail?.stats?.builds].join();
  window.__calm = async () => { for (let k = n(), t = performance.now(), e = t + 90000; performance.now() < e && (performance.now() - t < 4000 || G.stream?.stats?.queued); await __steps(200)) if (n() !== k) { k = n(); t = performance.now(); } }; }"""
# one picture: the player stands (unseen) at the place, nobody else is there, the camera is put
SHOT = """async ([eye, look, hour]) => { const G = __game, w = G.world, C = w.camera;
  if (G.hour !== hour) { G.setHour(hour); await __steps(6000); }
  [G.px, G.py] = look; await __steps(500); await __calm();
  const left = () => w.agents().length + G.live.heroes.size;
  if (G.stream?.detail) G.stream.detail.agents = () => {}; // (the street tiles' own traffic)
  for (let i = 0; i < 25 && (i < 3 || left()); i++) { if (G.live?.sim) G.live.sim.agents = []; await __steps(200); }
  G.me.visible = false; const put = () => { C.fov = 55; C.position.set(eye[0], eye[2], -eye[1]); C.lookAt(look[0], look[2], -look[1]); C.updateMatrixWorld(); C.updateProjectionMatrix(); };
  put(); G.render(); await new Promise((ok) => setTimeout(ok, 1000)); put(); for (let i = 0; i < 60 && (i < 3 || w.warm?.(G.camD ?? G.dist)); i++) { await new Promise((ok) => setTimeout(ok, 50)); put(); } /* (what this place shows for the first time, crowns and beds near by, waits for its programs: world/admit.js) */ G.render(); G.render(); /* (the first one brings the materials to the card, the sun's shadows are drawn every second time) */
  const url = G.canvas.toDataURL('image/png'); G.me.visible = true; return { url, left: left() }; }"""


def main_file(path):
    r = subprocess.run(["git", "show", f"HEAD:{path}"], cwd=ROOT, capture_output=True)
    return r.stdout if r.returncode == 0 else None


def street(browser, base, D, cams, old):
    """-> ({name: png}, cameras, [faults]) of one street, with main's street files (old) or the tree's"""
    t0 = time.time()
    ctx, F = browser.new_context(viewport=dict(zip(("width", "height"), VIEW)), bypass_csp=True), []
    J = {"Access-Control-Allow-Origin": "*", "Content-Type": "application/json"}
    for n in ("now.json", "series.json"):
        ctx.route(WEATHER.replace("now.json", n), lambda r: r.fulfill(path=str(WEATHER_FIXTURE), headers=J))
    ctx.route(WEATHER.replace("now.json", "storms.json"), lambda r: r.fulfill(body='{"storms": []}', headers=J))
    if old:
        def serve(r):
            p = "web/" + r.request.url.split("?")[0].split("#")[0][len(base):]
            t = main_file(p)
            r.fulfill(status=200 if t is not None else 404, body=t or b"", content_type=mimetypes.guess_type(p)[0] or "text/plain")
        ctx.route(f"{base}{DATA[4:]}**", serve)
    try:
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: F.append(f"the page fails: {e}"))
        pg.on("console", lambda m: F.append(m.text[:300]) if "a measured street" in m.text else None)
        lon, lat, _ = place(D["axis"])
        pg.add_init_script("delete Element.prototype.requestPointerLock;" + RUN_CLOCK + ";" + HOLD)
        pg.goto(base + "data/game/manifest.json")  # (any file of the origin: only to put the save there and to ask main's own projection where the place is)
        X, Y = pg.evaluate("async ([lon, lat]) => (await import('/js/core/util.js')).lonLatToMap(lon, lat)", [lon, lat])
        x0, y0 = round(X) + 100, round(Y)  # an empty scene 20 km off: all that is seen comes from the street tiles, everywhere in the country alike
        cid = f"open-{x0}-{y0}"
        save = dict(v=1, char=dict(name="T", home="HCM", look="021050"), stamps={}, city=cid, pos=dict(city=cid, x=(X - x0) * 200, y=(y0 - Y) * 200, yaw=1))
        pg.evaluate("([s]) => { localStorage.setItem('vnciv-game', s); localStorage.setItem('vnciv-game-gfx', 'real'); localStorage.setItem('vnciv-lang', 'vi'); }", [json.dumps(save)])
        pg.goto(f"{base}#game={cid}", wait_until="domcontentloaded")
        wait = lambda js, arg, s: next((True for _ in range(s * 2) if pg.evaluate(js, arg) or pg.wait_for_timeout(500)), False)
        if not wait("() => !!(window.__game && __game.world && document.querySelector('.gm-loading')?.hidden)", None, 300):
            return {}, cams, [*F, "the game did not open in 5 minutes"]
        pg.evaluate("() => { __game.rainFix = 0; __game.look?.force('real'); __game.drs?.setDisabled(true); }")
        pg.evaluate(STEP)
        print(f"  {D['id']}{' as main has it' if old else ''}: the game is open after {time.time() - t0:.0f} s", flush=True)
        if not cams:
            if not wait("async (i) => { await __steps(300); return !!__game.C.measured?.streets.some((s) => s.doc.id === i && (s.done || !s.root)); }", D["id"], 300):
                return {}, cams, [*F, "the street does not stand in the game after 5 minutes"]
            cams = pg.evaluate(CAMS, D["id"])
        P = {}
        for h, hour in HOURS.items():
            for k, (eye, look) in cams.items():
                t, r = time.time(), pg.evaluate(SHOT, [eye, look, hour])
                print(f"    {k} {h}: {time.time() - t:.0f} s", flush=True)
                P[f"{k} {h}"] = base64.b64decode(r["url"].split(",")[1])
                if r["left"]:
                    print(f"  note {k} {h}: {r['left']} moving figures are still in the picture", flush=True)
        return P, cams, F
    finally:
        ctx.close()


def pair(a, b, f):
    """Both beside each other -> the share of the picture that changed"""
    from PIL import Image, ImageChops
    A, B = (Image.open(io.BytesIO(x)).convert("RGB") for x in (a, b))
    O = Image.new("RGB", (A.width * 2 + 8, A.height), "white")
    O.paste(A, (0, 0))
    O.paste(B, (A.width + 8, 0))
    O.save(f, quality=88)
    h = ImageChops.difference(A, B).convert("L").histogram()
    return round(sum(h[16:]) / sum(h), 4)


def main(a):
    from playwright.sync_api import sync_playwright
    if len(a) < 2 or not CLUSTER.fullmatch(a[0]) or not (ROOT / DATA / a[0]).is_dir():
        print(__doc__)
        return 2
    d, out, end = ROOT / DATA / a[0], Path(a[1]), time.time() + 60 * float(a[a.index("--minutes") + 1] if "--minutes" in a else 40)
    names = a[a.index("--streets") + 1].split(",") if "--streets" in a else [p.stem for p in sorted(d.glob("*.json")) if p.name not in NOTES]
    unwritten = [s for s in names if f"{a[0]}--{s}" not in json.loads((ROOT / DATA / "index.json").read_text())["streets"]]
    if unwritten:
        print("not in the game's files yet: " + ", ".join(f"python3 -m pipeline street game {a[0]} {s}" for s in unwritten))
        return 2
    out.mkdir(parents=True, exist_ok=True)
    R, bad, took = [], [], 0
    base = own_base("http://127.0.0.1:0/")
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal"] if sys.platform == "darwin" else [])
        for s in names:
            if time.time() + took > end:
                bad.append(f"{s}: no time left for its pictures; run this tool with --streets {s}")
                continue
            t, D = time.time(), json.loads((d / f"{s}.json").read_text())
            new, cams, F = street(b, base, D, None, False)
            old, _, G = street(b, base, D, cams, True) if new else ({}, None, [])
            bad += [f"{s}: {x}" for x in dict.fromkeys(F)] + [f"{s} (main): {x}" for x in dict.fromkeys(G)]
            for k in new:
                if k in old:
                    f = f"{s} {k}.jpg".replace(" ", "-")
                    R.append(dict(street=s, view=k, file=f, changed=pair(old[k], new[k], out / f)))
                    print(f"  {s:32} {k:14} {R[-1]['changed']:.1%} changed", flush=True)
            if new and not any(r["changed"] > .01 for r in R if r["street"] == s and "near" in r["view"]):
                bad.append(f"{s}: near the street nothing changed")
            took = time.time() - t
        b.close()
    (out / "pairs.json").write_text(json.dumps(dict(area=a[0], pairs=R, bad=bad), ensure_ascii=False, indent=1))
    (out / "index.html").write_text('<!doctype html><meta charset="utf-8"><title>Trước và sau</title><style>body{font:16px sans-serif;margin:16px}img{width:100%}</style><h1>' + html.escape(a[0]) + "</h1><p>Trái: bản hiện nay. Phải: bản gửi lên.</p>"
                                    + "".join(f"<h2>{html.escape(r['street'])}, {r['view']}: {r['changed']:.0%}</h2><img loading=lazy src='{html.escape(r['file'])}'>" for r in R))
    if "--summary" in a:
        cell = lambda x: rights.clean(x).replace("|", "/").replace("<", "&lt;")
        with open(a[a.index("--summary") + 1], "a", encoding="utf-8") as f:
            f.write(f"### {a[0]}\n\nPictures: the artifact `street-pictures` below, `index.html` in it. Left main, right this pull request.\n\n| street | view | changed |\n|---|---|---|\n"
                    + "".join(f"| {r['street']} | {r['view']} | {r['changed']:.0%} |\n" for r in R) + "".join(f"\n- NO: {cell(x)}" for x in bad) + "\n")
    print("\n".join("  NO   " + rights.clean(x) for x in bad) or f"{len(R)} pairs")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
