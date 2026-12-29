"""Films getting up (web/dev/rise.html) from both sides, 15 pictures a second, each at its own time however slow the machine is: young,
child, old; a light and a hard fall; flat, slope, kerb. The pictures lie in $OUT (or out/rise)/NAME/NNN.jpg.

    python3 -m http.server 8795 -d web &
    uv run --with playwright python tools/people/rise_film.py http://127.0.0.1:8795/ [part/parts]
    ffmpeg -framerate 15 -i out/rise/NAME/%03d.jpg NAME.mp4
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

FILMS = [("univ_student", 0.2, "flat"), ("univ_student", 1, "flat"), ("child", 0.3, "flat"), ("elder_m", 1, "flat"), ("elder_f", 1, "flat"), ("univ_student", 0.6, "slope"), ("univ_student", 0.6, "kerb"), ("child", 0.6, "kerb")]
base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"
i, n = map(int, (sys.argv[2] if len(sys.argv) > 2 else "0/1").split("/"))
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=metal", "--enable-gpu"] if sys.platform == "darwin" else [])
    for who, hard, land in FILMS[i::n]:
        out = Path(os.environ.get("OUT", "out/rise")) / f"{who}-{hard}-{land}"
        out.mkdir(parents=True, exist_ok=True)
        page = b.new_page(viewport={"width": 1680, "height": 900})
        page.on("console", lambda m: print(m.text, flush=True) if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: print("PAGE", e, flush=True))
        page.goto(f"{base.rstrip('/')}/dev/rise.html?film=1&id={who}&hard={hard}&land={land}", timeout=180000)
        page.wait_for_function("window.__ready === true", timeout=600000)
        for k in range(15 * 11):
            new = page.evaluate("(t) => __to(t)", k / 15)
            page.screenshot(path=str(out / f"{k:03d}.jpg"), type="jpeg", quality=80, timeout=120000)
        print(out.name, "the new people" if new else "THE OLDER FIGURES", flush=True)
        page.close()
    b.close()
