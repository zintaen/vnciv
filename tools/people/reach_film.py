"""Films a hand going up behind the back as high as it gets: a slim and a heavy man, both 168 cm (web/dev/bodies.html, people/reach.js). The pictures lie in $OUT (or out)/reach/NNN.jpg, 25 a second.

    python3 -m http.server 8795 -d web &
    uv run --with playwright python tools/people/reach_film.py http://127.0.0.1:8795/
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

base = sys.argv[-1].rstrip("/")
out = Path(os.environ.get("OUT", "out")) / "reach"
out.mkdir(parents=True, exist_ok=True)
MAKE = """async () => {
  const { behind, trunk, show } = await import('../js/ext/game/people/reach.js'); const t = { age: 40, sex: 'm', height: 168, hair: 'crop', wear: ['trousers', 'tee'] };
  __make([{ ...t, id: 'a', build: -0.8, colors: { tee: '#c9cfd6', trousers: '#3a4250' } }, { ...t, id: 'b', build: 1.6, colors: { tee: '#c9cfd6', trousers: '#3a4250' } }], 1.15); __go(1);
  window.R = __figs().map((f) => { const g = trunk(f.mover); for (let i = 0; i < g.R.length; i++) g.R[i] += 0.012; const N = f.body.J.neck.y - f.body.J.hips.y; return { f, N, go: behind(f.mover, 'R', g), show }; });
  const d = (window.T = document.createElement('div')); d.style.cssText = 'position:fixed;left:0;right:0;top:18px;display:flex;justify-content:space-around;font:600 26px system-ui;color:#1b2430'; d.innerHTML = '<span></span><span></span>'; document.body.append(d);
}"""
STEP = """([u, a]) => { const S = T.children, pct = R.map((r) => { r.f.mover.update(1 / 25, 0); const e = r.go(u); r.show(r.f.mover); r.f.place(); return Math.round((100 * e.at.y) / r.N); });
  const [l, r] = Math.cos(a) > 0 ? [0, 1] : [1, 0]; S[0].textContent = ['Gầy', 'Mập'][l] + ' · lòng bàn tay ' + Math.max(0, pct[l]) + ' %'; S[1].textContent = ['Gầy', 'Mập'][r] + ' · lòng bàn tay ' + Math.max(0, pct[r]) + ' %'; __draw(4.6 * Math.sin(a), 1.35, 4.6 * Math.cos(a), 0, 0.98, 0, 27, 1.9); }"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chromium", args=["--use-angle=metal"])
    page = b.new_page(viewport={"width": 1280, "height": 860}, bypass_csp=True)
    page.on("pageerror", lambda e: print("PAGE", e, flush=True))
    page.goto(f"{base}/dev/bodies.html?pr=1&hour=10")
    page.wait_for_function("window.__ready", timeout=180000)
    page.evaluate(MAKE)
    for k in range(25 * 13):
        t = k / 25
        s = lambda x: max(0, min(1, x)) ** 2 * (3 - 2 * max(0, min(1, x)))
        page.evaluate(STEP, [s((t - 1) / 4) * (1 - s((t - 9.5) / 2.5)), 3.14159 + 0.55 * s((t - 5.5) / 2) - 1.0 * s((t - 7.5) / 2)])
        page.screenshot(path=str(out / f"{k:03d}.jpg"), type="jpeg", quality=88)
    b.close()
