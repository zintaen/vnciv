"""Bake the 2.5D layer's fallback sprites from the role-play's own models (web/js/ext/twofive/bake.js) in headless
Chromium: web/assets/twofive/sprites.webp + sprites.json, and the figures again at MIPS px per metre
(sprites-<ppm>-<page>.webp, listed in sprites.json mips: the 2.5D layer loads one when the figures are drawn that big).
Rerun after changing a model, catalog archetype, or landmark (kit packs, chars.json, tools/lod.py). Needs a GPU-backed
Chromium for the shadows (macOS: ANGLE Metal).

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
MIPS = [12, 24]  # device px per metre of the figures' finer sheets (the size law reaches ~22 css px per metre at the closest 2D zoom)


def main():
    kit = json.loads((WEB / "assets/game/kit.json").read_text())
    lma_packs = sorted(p for p in kit["packs"] if p.startswith("lma-"))
    landmarks = [n for p in lma_packs for n in kit["packs"][p]["assets"]]
    landmarks += [n for n, a in kit["assets"].items() if a.get("place") and n not in landmarks]

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    class Srv(http.server.ThreadingHTTPServer):
        request_queue_size = 256  # (the bake asks for many LOD/pack files)

    srv = Srv(("127.0.0.1", 0), functools.partial(Quiet, directory=str(WEB)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/"
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
        pg = b.new_context(bypass_csp=True).new_page()
        pg.on("console", lambda m: print(m.type, m.text) if m.type in ("error", "warning") else None)
        pg.goto(base + "offline.html")
        r = pg.evaluate("async (lm) => { const m = await import('/js/ext/twofive/bake.js'); return m.bake({ landmarks: lm }); }", landmarks)
        mips = {}
        for i, ppm in enumerate(MIPS):  # the figures again, finer, for the closer zooms (sprites-<ppm>-<page>.webp, loaded on first need)
            mips[ppm] = pg.evaluate("async ([k, p]) => { const m = await import('/js/ext/twofive/bake.js'); return m.bake({ mip: k, prev: p }); }", [ppm, MIPS[i - 1] if i else 0])
        b.close()
    srv.shutdown()

    OUT.mkdir(parents=True, exist_ok=True)
    for f in OUT.glob("sprites*.webp"):
        f.unlink()

    base_files = []
    for pg_idx, png in enumerate(r["pngs"]):
        if len(png) < 100:
            raise SystemExit(f"base page {pg_idx} of {len(r['pngs'])} rendered empty ({r['sizes'][pg_idx]}: the GPU context was lost?)")
        fname = "sprites.webp" if pg_idx == 0 else f"sprites-{pg_idx}.webp"
        im = Image.open(io.BytesIO(base64.b64decode(png.split(",", 1)[1]))).convert("RGBA")
        im.save(OUT / fname, "WEBP", quality=88, method=6, exact=False)
        base_files.append(fname)

    idx = r["index"] | {"size": r["size"], "file": base_files[0], "sizes": r["sizes"], "files": base_files}
    for n, e in idx["models"].items():  # (kit.json places have no landmarks.json row: their spot comes along)
        ka = kit["assets"].get(n)
        if ka and ka.get("place"):
            pl = ka["place"]
            e["place"] = {"scene": pl["scene"], "x": pl["x"], "y": pl["y"]}

    idx["mips"] = []
    for ppm, m in mips.items():
        files = []
        for pg_idx, png in enumerate(m["pngs"]):
            if len(png) < 100:
                raise SystemExit(f"mip {ppm} page {pg_idx} of {len(m['pngs'])} rendered empty ({m['sizes'][pg_idx]}: the GPU context was lost?)")
            mi = Image.open(io.BytesIO(base64.b64decode(png.split(",", 1)[1]))).convert("RGBA")
            files.append(f"sprites-{ppm}-{pg_idx}.webp")
            mi.save(OUT / files[-1], "WEBP", quality=88, method=6, exact=False)
        idx["mips"].append({"pxPerM": ppm, "files": files, "sizes": m["sizes"], "cells": {n: e["cells"] for n, e in m["index"]["models"].items()}})

    (OUT / "sprites.json").write_text(json.dumps(idx, separators=(",", ":"), ensure_ascii=False))
    base_kb = sum((OUT / f).stat().st_size for f in base_files) // 1024
    mip_info = ", ".join(f"{m['pxPerM']}:{len(m['files'])}pg" for m in idx["mips"])
    print(f"{len(idx['models'])} models, base {r['sizes']} ({len(base_files)}pg, {base_kb} kB webp), "
          f"mips [{mip_info}], {(OUT / 'sprites.json').stat().st_size // 1024} kB json")


if __name__ == "__main__":
    main()
