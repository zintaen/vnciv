"""Films the climb out of the water (web/dev/climb.html), 30 pictures a second, each at its own time however slow the machine is.
The pictures lie in $OUT (or out/climb)/WHO-LAND-OVER/NNN.jpg.

    python3 -m http.server 8795 -d web &
    uv run --with playwright python tools/people/climb_film.py http://127.0.0.1:8795/ [who:land:over ...]
    ffmpeg -framerate 30 -i out/climb/NAME/%03d.jpg NAME.mp4
$RATE: other than 30 pictures a second.
"""
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"
FILMS = [a.split(":") for a in sys.argv[2:]] or [["univ_student", "flat", "0.4"], ["child", "flat", "0.4"], ["elder_m", "flat", "0.4"], ["elder_f", "coping", "0.3"], ["univ_student", "coping", "0.55"], ["univ_student", "slope", "0.2"]]
RATE = int(os.environ.get("RATE", 30))
with sync_playwright() as p:
    b = p.chromium.launch(args=["--use-angle=metal", "--enable-gpu"] if sys.platform == "darwin" else [])
    for who, land, over in FILMS:
        out = Path(os.environ.get("OUT", "out/climb")) / f"{who}-{land}-{over}"
        out.mkdir(parents=True, exist_ok=True)
        page = b.new_page(viewport={"width": 1600, "height": 800})
        page.on("console", lambda m: print(m.text, flush=True) if m.type in ("error", "warning") else None)
        page.on("pageerror", lambda e: print("PAGE", e, flush=True))
        page.goto(f"{base.rstrip('/')}/dev/climb.html?film=1&id={who}&land={land}&over={over}", timeout=180000)
        page.wait_for_function("window.__ready === true", timeout=600000)
        for k in range(int(RATE * (10.5 if "elder" in who else 8.8))):
            new = page.evaluate("(t) => __to(t)", k / RATE)
            page.screenshot(path=str(out / f"{k:03d}.jpg"), type="jpeg", quality=85, timeout=120000)
        print(out.name, "the new people" if new else "THE OLDER FIGURES", flush=True)
        page.close()
    b.close()
