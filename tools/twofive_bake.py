"""Bake the 2.5D layer's fallback sprites from the role-play's own models (web/js/ext/twofive/bake.js) in headless
Chromium: web/assets/twofive/sprites.webp + sprites.json. Rerun after changing a vehicle or landmark model (kit packs,
tools/lod.py). Needs a GPU-backed Chromium for the shadows (macOS: ANGLE Metal).

    uv run --with playwright --with pillow python tools/twofive_bake.py
"""
import base64
import functools
import http.server
import io
import json
import threading
from pathlib import Path

from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
OUT = WEB / "assets/twofive"


def main():
    kit = json.loads((WEB / "assets/game/kit.json").read_text())
    scenes = sorted({p for ps in kit["scenes"].values() for p in ps if p.startswith("lma-")})
    landmarks = [n for p in scenes for n in kit["packs"][p]["assets"]]
    landmarks += [n for n, a in kit["assets"].items() if a.get("place") and n not in landmarks]
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    class Srv(http.server.ThreadingHTTPServer):
        request_queue_size = 256  # (the bake asks for every LOD file at once)
    srv = Srv(("127.0.0.1", 0), functools.partial(Quiet, directory=str(WEB)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/"
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
        pg = b.new_context(bypass_csp=True).new_page()
        pg.on("console", lambda m: print(m.type, m.text) if m.type in ("error", "warning") else None)
        pg.goto(base + "offline.html")
        r = pg.evaluate("async (lm) => { const m = await import('/js/ext/twofive/bake.js'); return m.bake({ landmarks: lm }); }", landmarks)
        b.close()
    srv.shutdown()
    im = Image.open(io.BytesIO(base64.b64decode(r["png"].split(",", 1)[1]))).convert("RGBA")
    OUT.mkdir(parents=True, exist_ok=True)
    im.save(OUT / "sprites.webp", "WEBP", quality=88, method=6, exact=False)
    idx = r["index"] | {"size": r["size"], "file": "sprites.webp"}
    for n, e in idx["models"].items():  # (kit.json places have no landmarks.json row: their spot comes along)
        if kit["assets"][n].get("place"):
            pl = kit["assets"][n]["place"]
            e["place"] = {"scene": pl["scene"], "x": pl["x"], "y": pl["y"]}
    (OUT / "sprites.json").write_text(json.dumps(idx, separators=(",", ":"), ensure_ascii=False))
    print(f"{len(idx['models'])} models, atlas {r['size']}, "
          f"{(OUT / 'sprites.webp').stat().st_size // 1024} kB webp, {(OUT / 'sprites.json').stat().st_size // 1024} kB json")


if __name__ == "__main__":
    main()
