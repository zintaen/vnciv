"""Role-play art check: the same vantage points in both looks, for side-by-side sheets against reference photos.

    uv run --no-project --with playwright==1.65.2 python tools/artshot.py OUTDIR [base] [--only real|clean] [--views name,...] [--phone]

base defaults to http://127.0.0.1:8765/ (`python -m pipeline serve`). One PNG per view and look (OUTDIR/<view>-<look>.png)
at 1440×900 on the machine's GPU (Metal ANGLE), plus the median frame time and the scene's draw stats in
OUTDIR/stats.json (--phone: 390×844 @3×, touch, CPU 4× throttled, files <view>-<look>-phone.png). Views: x, y metres in the scene (east, north), yaw (0 = facing north), pitch, camera distance, hour.
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

VIEWS = {  # name: (city, x, y, yaw, pitch, dist, hour)
    "hn-hangdao": ("hn", -140, 445, -0.4, 0.16, 7, 9.5),  # Hàng Đào looking north-north-west to Hàng Ngang
    "hn-hoguom": ("hn", 133, -77, -1.95, 0.14, 7, 9.5),  # Đinh Tiên Hoàng, the lake and Tháp Rùa to the west
    "hcm-nguyenhue": ("hcm", 474, 326, -0.91, 0.16, 7, 9.5),  # Nguyễn Huệ walking street towards the City Hall
    "hcm-ducba": ("hcm", 180, 690, -0.55, 0.16, 7, 9.5),  # Đồng Khởi towards Đức Bà and the post office
    "mekong-road": ("vinh-long", -1078, -530, 1.96, 0.16, 7, 9.5),  # a two-lane road on Vĩnh Long's west edge
    "mekong-out": ("vinh-long", -1650, -400, -1.17, 0.16, 7, 9.5),  # past the scene's square: the country layer
}
args = sys.argv[1:]
OUT = args[0]
BASE = next((a for a in args[1:] if a.startswith("http")), "http://127.0.0.1:8765/")
sys.path.insert(0, str(Path(__file__).resolve().parent))
from regress import own_base  # noqa: E402

BASE = own_base(BASE, explicit=any(a.startswith("http") for a in args[1:]))  # (the default port: maybe another worktree's server)
only = args[args.index("--only") + 1] if "--only" in args else None
pick = args[args.index("--views") + 1].split(",") if "--views" in args else list(VIEWS)
looks = [only] if only else ["real", "clean"]
PHONE = "--phone" in args
READY = "window.__game && __game.world && document.querySelector('.gm-loading').hidden && !__game.riding"
FRAME = """(async () => { const g = __game, w = g.world, ms = [], I = w.renderer.info; let tris = 0, calls = 0;
  for (let i = 0; i < 40; i++) { const t = performance.now(); I.autoReset = false; I.reset(); w.draw(g.camD ?? g.dist); tris = I.render.triangles; calls = I.render.calls; I.autoReset = true; w.renderer.getContext().readPixels(0,0,1,1,0x1908,0x1401,new Uint8Array(4)); ms.push(performance.now() - t); await new Promise(requestAnimationFrame); }
  ms.sort((a, b) => a - b);
  return { ms: Math.round(ms[20] * 10) / 10, tris, calls, heap: Math.round((performance.memory?.usedJSHeapSize || 0) / 2**20) }; })()"""


def main():
    import os
    os.makedirs(OUT, exist_ok=True)
    stats = {}
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist", "--enable-precise-memory-info"])
        for name in pick:
            city, x, y, yaw, pitch, dist, hour = VIEWS[name]
            for look in looks:
                ctx = b.new_context(viewport={"width": 390, "height": 844} if PHONE else {"width": 1440, "height": 900}, bypass_csp=True,
                                    **({"device_scale_factor": 3, "is_mobile": True, "has_touch": True} if PHONE else {}))
                pg = ctx.new_page()
                if PHONE:
                    ctx.new_cdp_session(pg).send("Emulation.setCPUThrottlingRate", {"rate": 4})
                save = {"v": 1, "char": {"name": "Lan", "home": "HN", "look": "021050"}, "stamps": {}, "city": city, "pos": {"city": city, "x": x, "y": y, "yaw": yaw}}
                pg.add_init_script(f"localStorage.setItem('vnciv-game', {json.dumps(json.dumps(save))}); localStorage.setItem('vnciv-game-gfx', '{look}'); localStorage.setItem('vnciv-lang', 'vi')")
                pg.goto(BASE + f"#game={city}")
                pg.wait_for_function(READY, timeout=240000)
                pg.evaluate(f"(() => {{ const g = __game; g.rainFix = 0; g.setHour({hour}); g.look?.force('{look}'); g.pitch = {pitch}; g.dist = {dist}; g.camD = {dist}; g.yaw = {yaw}; }})()")
                pg.wait_for_timeout(9000)  # late packs, textures, the country stream, LOD fades
                key = f"{name}-{look}" + ("-phone" if PHONE else "")
                stats[key] = pg.evaluate(FRAME)
                pg.evaluate("document.querySelectorAll('.gm-top, .gm-hud, .gm-toast, .gm-card, .gm-joy, .gm-mini, .gm-side, .gm-bar').forEach((e) => e.style.visibility = 'hidden')")
                pg.wait_for_timeout(300)
                pg.screenshot(path=f"{OUT}/{key}.png")
                print(key, stats[key], flush=True)
                ctx.close()
        b.close()
    old = {}
    try:
        old = json.load(open(f"{OUT}/stats.json"))
    except (OSError, ValueError):
        pass
    json.dump({**old, **stats}, open(f"{OUT}/stats.json", "w"), indent=1)


main()
