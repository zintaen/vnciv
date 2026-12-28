"""Bake the 2.5D layer's fallback sprites from the role-play's own models (web/js/ext/twofive/bake.js) in headless
Chromium: web/assets/twofive/sprites.webp + sprites.json, and the figures again at MIPS px per metre
(sprites-<ppm>-<page>.webp, listed in sprites.json mips: the 2.5D layer loads one when the figures are drawn that big).
Rerun after changing a model, catalog archetype, or landmark (kit packs, chars.json, tools/lod.py). Needs a GPU-backed
Chromium for the shadows (macOS: ANGLE Metal).

    uv run --with playwright==1.66.0 --with pillow python tools/twofive_bake.py
    uv run --with playwright==1.66.0 --with pillow python tools/twofive_bake.py --only buffalo
"""
from __future__ import annotations

import argparse
import base64
import functools
import http.server
import io
import json
import threading
from pathlib import Path

try:
    from PIL import Image
except ImportError:  # deferred cleanly when tests/scripts run without Pillow installed
    Image = None

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
OUT = WEB / "assets/twofive"
MIPS = [12, 24]  # device px per metre of the figures' finer sheets (the size law reaches ~22 css px per metre at the closest 2D zoom)
ATLAS_W = 4096
PAGE_MAX = 4096


def _decode_png(src) -> Image.Image:
    if isinstance(src, (bytes, bytearray)):
        raw = bytes(src)
    elif isinstance(src, str):
        raw = base64.b64decode(src.split(",", 1)[1] if "," in src else src)
    else:
        raise ValueError("Unsupported PNG payload")
    return Image.open(io.BytesIO(raw)).convert("RGBA")


def patch_atlas_layer(
    out_dir: Path | str,
    prefix: str,
    existing_files: list[str],
    existing_sizes: list[list[int]],
    existing_cells_map: dict[str, list[list]],
    new_pngs: list,
    new_cells_map: dict[str, list[list]],
) -> tuple[list[str], list[list[int]], dict[str, list[list]]]:
    """Patch only changed model cells into existing WebP atlas pages (in-place when fitting, else shelf-append)."""
    out_path = Path(out_dir)
    out_path.mkdir(parents=True, exist_ok=True)
    files = list(existing_files or [])
    sizes = [list(s) for s in (existing_sizes or [])]
    cells_out = {k: [list(c) for c in v] for k, v in (existing_cells_map or {}).items()}
    is_mip = prefix != "sprites"

    src_imgs = [_decode_png(p) for p in new_pngs]
    loaded_pages: dict[int, Image.Image] = {}
    dirty_pages: set[int] = set()

    def get_page(pi: int) -> Image.Image:
        if pi not in loaded_pages:
            fp = out_path / files[pi]
            if fp.is_file():
                loaded_pages[pi] = Image.open(fp).convert("RGBA")
            else:
                w, h = sizes[pi] if pi < len(sizes) else [ATLAS_W, 256]
                loaded_pages[pi] = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        return loaded_pages[pi]

    def clear_old_cells(old_cells: list[list]):
        for oc in old_cells:
            op = oc[6] if len(oc) > 6 else 0
            if op >= len(files):
                continue
            pg = get_page(op)
            ox, oy, ow, oh = int(oc[0]), int(oc[1]), int(oc[2]), int(oc[3])
            if ow > 0 and oh > 0:
                pg.paste(Image.new("RGBA", (ow, oh), (0, 0, 0, 0)), (ox, oy))
                dirty_pages.add(op)

    def ensure_page(w: int, h: int) -> int:
        idx = len(files)
        fname = f"{prefix}.webp" if (prefix == "sprites" and idx == 0) else f"{prefix}-{idx}.webp"
        files.append(fname)
        sizes.append([w, h])
        loaded_pages[idx] = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        dirty_pages.add(idx)
        return idx

    if not files:
        ensure_page(ATLAS_W, 256)

    cur_page = len(files) - 1
    cur_x = 0
    cur_y = sizes[cur_page][1]
    row_h = 0

    for name, new_cells in new_cells_map.items():
        old_cells = cells_out.get(name) or []
        fits_in_place = (
            len(old_cells) == len(new_cells) > 0
            and all(int(nc[2]) <= int(oc[2]) and int(nc[3]) <= int(oc[3]) and (oc[6] if len(oc) > 6 else 0) < len(files)
                    for oc, nc in zip(old_cells, new_cells))
        )
        if fits_in_place:
            clear_old_cells(old_cells)
            patched = []
            for oc, nc in zip(old_cells, new_cells):
                op = oc[6] if len(oc) > 6 else 0
                np_idx = nc[6] if len(nc) > 6 else 0
                nx, ny, nw, nh = int(nc[0]), int(nc[1]), int(nc[2]), int(nc[3])
                ox, oy = int(oc[0]), int(oc[1])
                crop = src_imgs[np_idx].crop((nx, ny, nx + nw, ny + nh))
                get_page(op).paste(crop, (ox, oy))
                dirty_pages.add(op)
                row = [ox, oy, nw, nh, nc[4], nc[5]]
                if is_mip or len(files) > 1 or len(oc) > 6:
                    row.append(op)
                patched.append(row)
            cells_out[name] = patched
            continue

        clear_old_cells(old_cells)
        packed = []
        for nc in new_cells:
            np_idx = nc[6] if len(nc) > 6 else 0
            nx, ny, nw, nh = int(nc[0]), int(nc[1]), int(nc[2]), int(nc[3])
            crop = src_imgs[np_idx].crop((nx, ny, nx + nw, ny + nh))
            if cur_x + nw > ATLAS_W:
                cur_x = 0
                cur_y += row_h
                row_h = 0
            if cur_y + nh > PAGE_MAX:
                cur_page = ensure_page(ATLAS_W, max(256, nh))
                cur_x = 0
                cur_y = 0
                row_h = 0
            pg = get_page(cur_page)
            need_h = max(pg.height, cur_y + nh)
            if need_h > pg.height:
                grown = Image.new("RGBA", (ATLAS_W, need_h), (0, 0, 0, 0))
                grown.paste(pg, (0, 0))
                loaded_pages[cur_page] = grown
                pg = grown
                sizes[cur_page][1] = need_h
            pg.paste(crop, (cur_x, cur_y))
            dirty_pages.add(cur_page)
            row = [cur_x, cur_y, nw, nh, nc[4], nc[5]]
            if is_mip or len(files) > 1:
                row.append(cur_page)
            packed.append(row)
            cur_x += nw
            row_h = max(row_h, nh)
        cells_out[name] = packed

    if is_mip or len(files) > 1:
        for mcells in cells_out.values():
            for c in mcells:
                if len(c) == 6:
                    c.append(0)

    for pi in sorted(dirty_pages):
        pg = get_page(pi)
        sizes[pi] = [pg.width, pg.height]
        pg.save(out_path / files[pi], "WEBP", quality=88, alpha_quality=100, method=6)

    return files, sizes, cells_out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", action="append", default=[], help="Bake/patch only specific sprite model name(s)")
    args = ap.parse_args()
    only = [x.strip() for item in args.only for x in item.split(",") if x.strip()]

    kit = json.loads((WEB / "assets/game/kit.json").read_text())
    lma_packs = sorted(p for p in kit["packs"] if p.startswith("lma-"))
    landmarks = [n for p in lma_packs for n in kit["packs"][p]["assets"]]
    landmarks += [n for n, a in kit["assets"].items() if a.get("place") and n not in landmarks]

    idx_path = OUT / "sprites.json"
    partial = bool(only) and idx_path.is_file()

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

    class Srv(http.server.ThreadingHTTPServer):
        request_queue_size = 256  # (the bake asks for many LOD/pack files)

    srv = Srv(("127.0.0.1", 0), functools.partial(Quiet, directory=str(WEB)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}/"
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
        pg = b.new_context(bypass_csp=True).new_page()
        pg.on("console", lambda m: print(m.type, m.text) if m.type in ("error", "warning") else None)
        pg.goto(base + "offline.html")
        r = pg.evaluate(
            "async ([lm, only]) => { const m = await import('/js/ext/twofive/bake.js'); return m.bake({ landmarks: lm, only }); }",
            [landmarks, only if partial else None],
        )
        mips = {}
        for i, ppm in enumerate(MIPS):  # the figures again, finer, for the closer zooms (sprites-<ppm>-<page>.webp, loaded on first need)
            mips[ppm] = pg.evaluate(
                "async ([k, p, only]) => { const m = await import('/js/ext/twofive/bake.js'); return m.bake({ mip: k, prev: p, only }); }",
                [ppm, MIPS[i - 1] if i else 0, only if partial else None],
            )
        b.close()
    srv.shutdown()

    OUT.mkdir(parents=True, exist_ok=True)
    if partial:
        idx = json.loads(idx_path.read_text())
        if not r["index"]["models"] and not any(m["index"]["models"] for m in mips.values()):
            raise SystemExit(f"no sprite entries matched --only={only}")
        if r["index"]["models"]:
            existing_files = idx.get("files") or ([idx["file"]] if idx.get("file") else ["sprites.webp"])
            existing_sizes = idx.get("sizes") or ([idx["size"]] if idx.get("size") else [[ATLAS_W, 256]])
            existing_cells = {k: v["cells"] for k, v in idx["models"].items()}
            new_cells = {k: v["cells"] for k, v in r["index"]["models"].items()}
            files, sizes, merged_cells = patch_atlas_layer(OUT, "sprites", existing_files, existing_sizes, existing_cells, r["pngs"], new_cells)
            idx["files"] = files
            idx["file"] = files[0]
            idx["sizes"] = sizes
            idx["size"] = sizes[0]
            for name, m_entry in r["index"]["models"].items():
                old_entry = idx["models"].get(name, {})
                idx["models"][name] = {**old_entry, **m_entry, "cells": merged_cells[name]}
                ka = kit["assets"].get(name)
                if ka and ka.get("place"):
                    pl = ka["place"]
                    idx["models"][name]["place"] = {"scene": pl["scene"], "x": pl["x"], "y": pl["y"]}
            for k, cells in merged_cells.items():
                if k in idx["models"]:
                    idx["models"][k]["cells"] = cells

        for ppm, m in mips.items():
            if not m["index"]["models"]:
                continue
            target_mip = next((x for x in idx.get("mips", []) if x["pxPerM"] == ppm), None)
            new_cells = {k: v["cells"] for k, v in m["index"]["models"].items()}
            if target_mip is None:
                m_files = []
                for pg_idx, png in enumerate(m["pngs"]):
                    fname = f"sprites-{ppm}-{pg_idx}.webp"
                    _decode_png(png).save(OUT / fname, "WEBP", quality=88, method=6, exact=False)
                    m_files.append(fname)
                idx.setdefault("mips", []).append({"pxPerM": ppm, "files": m_files, "sizes": m["sizes"], "cells": new_cells})
            else:
                files, sizes, merged_cells = patch_atlas_layer(
                    OUT, f"sprites-{ppm}", target_mip["files"], target_mip["sizes"], target_mip["cells"], m["pngs"], new_cells
                )
                target_mip["files"] = files
                target_mip["sizes"] = sizes
                target_mip["cells"] = merged_cells

        idx_path.write_text(json.dumps(idx, separators=(",", ":"), ensure_ascii=False))
        print(f"patched sprites for {only}: base={idx['sizes']} ({len(idx['files'])}pg)")
        return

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

    idx_path.write_text(json.dumps(idx, separators=(",", ":"), ensure_ascii=False))
    base_kb = sum((OUT / f).stat().st_size for f in base_files) // 1024
    mip_info = ", ".join(f"{m['pxPerM']}:{len(m['files'])}pg" for m in idx["mips"])
    print(f"{len(idx['models'])} models, base {r['sizes']} ({len(base_files)}pg, {base_kb} kB webp), "
          f"mips [{mip_info}], {idx_path.stat().st_size // 1024} kB json")


if __name__ == "__main__":
    main()
