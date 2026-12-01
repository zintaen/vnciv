"""The 2.5D atlas's first readiness (ext/atlas25d): from a deep link at phố cổ (#at=…,160), the ms from the band's start
(zoom ≥ 30) to the first tile, the view covered, the zoom limit raised to 160 and the world drawn at 160; cold cache.

    uv run --with playwright python tools/atlas25d_ready.py BASE [swiftshader|metal] [phone] [cdn "&game_tiles=r2&country_tiles=r2"]

metal: this machine's GPU (real hardware; target ≤ 5 s on desktop); swiftshader: the headless software renderer the
regress runs use (~35-55 s: the software GL, not the data). cdn: the archives from tiles.atlasvn.online, as the live
site reads them (that CDN answers CORS for the live origin only: the same bytes, with the header a local origin needs).
Measured 2026-12-02 (Apple M5): local archives 2.3 s; CDN 3.4-3.8 s desktop, 2.6 s phone; swiftshader 36.6 s.
"""
import json, sys, time
from playwright.sync_api import sync_playwright
base = sys.argv[1]; gl = sys.argv[2] if len(sys.argv) > 2 else "swiftshader"; phone = "phone" in sys.argv; q = next((a for a in sys.argv[3:] if a.startswith("&")), "")
args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] if gl == "swiftshader" else ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"]
with sync_playwright() as p:
    b = p.chromium.launch(args=args)
    ctx = b.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900}, device_scale_factor=2 if phone else 1, is_mobile=phone, has_touch=phone, bypass_csp=True)
    pg = ctx.new_page()
    def cors(route):
        r = route.fetch(); route.fulfill(response=r, headers={**r.headers, "access-control-allow-origin": "*", "access-control-expose-headers": "ETag,Content-Range,Content-Length,Accept-Ranges"})
    if "cdn" in sys.argv: ctx.route("https://tiles.atlasvn.online/**", cors)  # (the CDN allows only the live origin: same bytes, CORS added)
    pg.add_init_script("""window.__T = []; window.__t0 = 0; setInterval(() => { const a = window.__app?.atlas25d?.stats; if (!a) return; if (!__t0 && __app.cam.scale >= 30) __t0 = performance.now();
      if (__t0) __T.push([Math.round(performance.now() - __t0), a.tiles, a.queued, a.detail, a.cover, a.max, a.mode, +(__app.cam.scale).toFixed(0)]); }, 100)""")
    pg.goto(base + "?twofive=1" + q + "#at=4124,1513.5,160")
    t = time.time()
    while time.time() - t < 150:
        pg.wait_for_timeout(500)
        T = pg.evaluate("__T")
        if T and T[-1][6] == "world" and T[-1][7] >= 150: break
    T = pg.evaluate("__T")
    gpu = pg.evaluate("(() => { const g = document.createElement('canvas').getContext('webgl2'); const e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; })()")
    first = lambda f: next((r[0] for r in T if f(r)), None)
    print(json.dumps({"gpu": gpu[:60], "phone": phone, "q": q, "first_tile_ms": first(lambda r: r[1] > 0), "cover1_ms": first(lambda r: r[4] == 1), "max160_ms": first(lambda r: r[5] >= 160),
                      "world_ms": first(lambda r: r[6] == "world"), "tiles_at_max": next((r[1] for r in T if r[5] >= 160), None), "last": T[-1] if T else None}))
    b.close()
