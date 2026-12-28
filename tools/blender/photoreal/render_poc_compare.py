"""Capture WebGL Asset Studio views for PoC assets and composite side-by-side comparison PNGs.

Usage:
  no_proxy=127.0.0.1,localhost NO_PROXY=127.0.0.1,localhost uv run --with playwright==1.65.2 --with pillow \
    python tools/blender/photoreal/render_poc_compare.py --out-dir /path/to/out
"""
from __future__ import annotations

import argparse
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]
INPUTS = ROOT / "data" / "interim" / "photoreal_3d" / "inputs"


def _load_font(size: int = 18):
    for p in (
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/SFNS.ttf",
        "/Library/Fonts/Arial.ttf",
    ):
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                pass
    return ImageFont.load_default()


def _fit_tile(im: Image.Image, tw: int, th: int, bg=(18, 22, 30)) -> Image.Image:
    im = im.convert("RGB")
    rw, rh = im.size
    sc = min(tw / max(1, rw), th / max(1, rh))
    nw, nh = max(1, int(rw * sc)), max(1, int(rh * sc))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    tile = Image.new("RGB", (tw, th), bg)
    tile.paste(resized, ((tw - nw) // 2, (th - nh) // 2))
    return tile


def _make_grid(tiles: list[tuple[str, Image.Image]], cols: int, tw: int, th: int, title: str, out_path: Path) -> None:
    pad = 14
    hdr_h = 44
    cap_h = 26
    rows = (len(tiles) + cols - 1) // cols
    cw = cols * tw + (cols + 1) * pad
    ch = hdr_h + rows * (th + cap_h) + (rows + 1) * pad
    canvas = Image.new("RGB", (cw, ch), (11, 14, 20))
    draw = ImageDraw.Draw(canvas)
    f_title = _load_font(22)
    f_cap = _load_font(15)
    draw.text((pad, 10), title, fill=(242, 245, 250), font=f_title)
    for idx, (label, img) in enumerate(tiles):
        r, c = divmod(idx, cols)
        x = pad + c * (tw + pad)
        y = hdr_h + pad + r * (th + cap_h + pad)
        tile = _fit_tile(img, tw, th)
        canvas.paste(tile, (x, y))
        draw.rectangle([x, y + th, x + tw, y + th + cap_h], fill=(22, 27, 37))
        draw.text((x + 8, y + th + 4), label, fill=(215, 224, 240), font=f_cap)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_path, format="PNG")
    print(f"wrote {out_path} ({cw}x{ch})")


def _shot_canvas(page, selector: str) -> Image.Image:
    loc = page.locator(selector).first
    loc.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(150)
    raw = loc.screenshot(type="png")
    return Image.open(BytesIO(raw)).convert("RGB")


def _wait_veh_ready(page) -> None:
    page.wait_for_function("() => window.__ready === true", timeout=20000)
    page.wait_for_function(
        "() => { const b = document.querySelector('#veh-workspace .studio-viewport-overlay .cs-badge-label'); return b && !b.textContent.includes('Đang nạp'); }",
        timeout=30000,
    )
    page.wait_for_timeout(900)


def _wait_char_ready(page) -> None:
    page.wait_for_function("() => window.__ready === true", timeout=20000)
    page.wait_for_function(
        "() => { const b = document.querySelector('#view-people .studio-viewport-overlay .cs-badge-label'); return b && !b.textContent.includes('Đang nạp'); }",
        timeout=30000,
    )
    page.wait_for_timeout(900)


def render_vehicle_compare(page, base: str, vid: str, ref_dir: Path, out_path: Path, is_2w: bool) -> None:
    page.goto(f"{base}/dev/assets.html#veh={vid}")
    _wait_veh_ready(page)

    tiles: list[tuple[str, Image.Image]] = []
    # Top row: Reference 6 views (+ hero)
    for lbl, fname in (("REF Hero 3/4", "hero_34.png"), ("REF Front", "front.png"), ("REF Rear", "rear.png"), ("REF Left", "left.png"), ("REF Right", "right.png")):
        p = ref_dir / fname
        if p.exists():
            tiles.append((lbl, Image.open(p)))

    # Capture matching 3D renders
    for lbl, preset in (("3D 3/4", "3/4"), ("3D Front", "front"), ("3D Rear", "rear"), ("3D Left", "left"), ("3D Right", "right")):
        page.click(f'button[data-cam-preset="{preset}"]')
        page.wait_for_timeout(650)
        tiles.append((lbl, _shot_canvas(page, "#veh-v3-host canvas")))

    # Bottom extra verification shots: Top, Under, Articulation, Seated, Paint #1
    for lbl, preset in (("3D Top", "top"), ("3D Under", "under")):
        page.click(f'button[data-cam-preset="{preset}"]')
        page.wait_for_timeout(650)
        tiles.append((lbl, _shot_canvas(page, "#veh-v3-host canvas")))

    if is_2w:
        page.click('button[data-cam-preset="3/4"]')
        page.wait_for_timeout(300)
        page.click("#veh-btn-kickstand")
        page.wait_for_timeout(900)
        tiles.append(("3D Kickstand Deployed", _shot_canvas(page, "#veh-v3-host canvas")))
        page.click("#veh-btn-kickstand")
        page.wait_for_timeout(600)
    else:
        page.click('button[data-cam-preset="3/4"]')
        page.wait_for_timeout(300)
        page.click("#veh-open-all")
        page.wait_for_timeout(900)
        tiles.append(("3D Doors + Trunk Open", _shot_canvas(page, "#veh-v3-host canvas")))
        page.click("#veh-close-all")
        page.wait_for_timeout(600)

    page.click('button[data-seat-mode="driver"]')
    page.wait_for_timeout(1200)
    tiles.append(("3D Driver Seated", _shot_canvas(page, "#veh-v3-host canvas")))
    page.click('button[data-seat-mode="none"]')
    page.wait_for_timeout(300)

    sw1 = page.locator('button[data-swatch-idx="1"]')
    if sw1.count() > 0:
        sw1.first.click()
        page.wait_for_timeout(750)
        tiles.append(("3D OEM Paint #2 Recolor", _shot_canvas(page, "#veh-v3-host canvas")))
    else:
        tiles.append(("REF Top", Image.open(ref_dir / "top.png")))

    _make_grid(tiles, cols=5, tw=420, th=280, title=f"PoC 6-View 2K PBR Comparison — {vid}", out_path=out_path)


def render_csgt_compare(page, base: str, ref_dir: Path, out_path: Path) -> None:
    page.goto(f"{base}/dev/assets.html#char=csgt")
    _wait_char_ready(page)

    tiles: list[tuple[str, Image.Image]] = [
        ("REF Full Front", Image.open(ref_dir / "front.png")),
        ("REF Rear", Image.open(ref_dir / "rear.png")),
        ("REF Face", Image.open(ref_dir / "face_ref.png")),
        ("REF Kepi + Face", Image.open(ref_dir / "head_kepi_ref.png")),
    ]

    for lbl, preset in (("3D Full Front", "full"), ("3D Rear", "rear"), ("3D Left", "left"), ("3D Right", "right")):
        page.click(f'button[data-pcam="{preset}"]')
        page.wait_for_timeout(650)
        tiles.append((lbl, _shot_canvas(page, "#people-v3-host canvas")))

    page.click('button[data-pcam="face"]')
    page.wait_for_timeout(750)
    tiles.append(("3D Face Close-up (Hat ON)", _shot_canvas(page, "#people-v3-host canvas")))

    page.click("#people-btn-hat")
    page.wait_for_timeout(650)
    tiles.append(("3D Face Close-up (Hat OFF)", _shot_canvas(page, "#people-v3-host canvas")))

    page.click("#people-btn-hat")
    page.click('button[data-pcam="3/4"]')
    page.wait_for_timeout(400)
    for clip_lbl, clip_val in (("3D Clip: walk", "walk"), ("3D Clip: ride", "ride")):
        sel = page.locator("#people-clip")
        if sel.locator(f'option[value="{clip_val}"]').count() > 0:
            sel.select_option(clip_val)
            page.wait_for_timeout(850)
            tiles.append((clip_lbl, _shot_canvas(page, "#people-v3-host canvas")))

    _make_grid(tiles, cols=4, tw=440, th=360, title="PoC 2K PBR Comparison — csgt (Shared Skeleton + 27 Clips)", out_path=out_path)


def capture_closeups(page, base: str, out_path: Path) -> None:
    """Capture unobstructed tight closeup shots (with 1.66m ruler toggled OFF) matching user audit angles."""
    tiles: list[tuple[str, Image.Image]] = []

    # 1. Mazda 3 front/3-4 closeup + doors open closeup
    page.goto(f"{base}/dev/assets.html#veh=car_mazda_3")
    _wait_veh_ready(page)
    page.click('button[data-veh-vopt="showRuler"]')
    page.wait_for_timeout(300)
    page.click('button[data-cam-preset="3/4"]')
    page.wait_for_timeout(750)
    page.locator("#veh-v3-host canvas").hover()
    for _ in range(4):
        page.mouse.wheel(0, -140)
        page.wait_for_timeout(60)
    page.wait_for_timeout(500)
    tiles.append(("Mazda 3 Close-Up 3/4 (Closed + Gloss)", _shot_canvas(page, "#veh-v3-host canvas")))

    page.click("#veh-open-all")
    page.click('button[data-seat-mode="driver"]')
    page.wait_for_timeout(1100)
    tiles.append(("Mazda 3 Doors + Trunk Open + Driver", _shot_canvas(page, "#veh-v3-host canvas")))
    page.click('button[data-veh-vopt="showRuler"]')

    # 2. Yamaha Exciter 155 tight closeup
    page.goto(f"{base}/dev/assets.html#veh=yamaha_exciter")
    _wait_veh_ready(page)
    page.click('button[data-veh-vopt="showRuler"]')
    page.wait_for_timeout(300)
    page.click('button[data-cam-preset="3/4"]')
    page.wait_for_timeout(750)
    page.locator("#veh-v3-host canvas").hover()
    for _ in range(4):
        page.mouse.wheel(0, -140)
        page.wait_for_timeout(60)
    page.wait_for_timeout(500)
    tiles.append(("Exciter 155 Close-Up 3/4 (Clean Wheels + Gloss)", _shot_canvas(page, "#veh-v3-host canvas")))
    page.click('button[data-veh-vopt="showRuler"]')

    # 3. CSGT upper body + boots closeup
    page.goto(f"{base}/dev/assets.html#char=csgt")
    _wait_char_ready(page)
    clip_sel = page.locator("#people-clip")
    for c_opt in ("idle", "stand"):
        if clip_sel.locator(f'option[value="{c_opt}"]').count() > 0:
            clip_sel.select_option(c_opt)
            page.wait_for_timeout(600)
            break
    page.click('button[data-people-vopt="showRuler"]')
    page.wait_for_timeout(300)
    page.click('button[data-pcam="3/4"]')
    page.wait_for_timeout(750)
    page.locator("#people-v3-host canvas").hover()
    for _ in range(4):
        page.mouse.wheel(0, -120)
        page.wait_for_timeout(60)
    page.wait_for_timeout(500)
    tiles.append(("CSGT Full-Body Close-Up 3/4 (K07 Twill + AO + Boots)", _shot_canvas(page, "#people-v3-host canvas")))
    page.click('button[data-people-vopt="showRuler"]')

    _make_grid(tiles, cols=2, tw=760, th=500, title="PoC Close-Up Inspection (Showroom HDR + 6-Panel Clean UV)", out_path=out_path)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--out-dir", type=Path, required=True)
    args = ap.parse_args()

    out_dir = args.out_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    base = args.base.rstrip("/")

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1600, "height": 1000}, device_scale_factor=1)
        ctx.add_init_script("localStorage.setItem('vnciv-assets-tech', '1')")  # (the asset manager's technical view)
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: errs.append(f"{m.type}: {m.text}") if m.type == "error" else None)

        render_vehicle_compare(pg, base, "car_mazda_3", INPUTS / "car_mazda_3", out_dir / "poc_mazda3_compare.png", is_2w=False)
        render_vehicle_compare(pg, base, "yamaha_exciter", INPUTS / "yamaha_exciter", out_dir / "poc_exciter155_compare.png", is_2w=True)
        render_csgt_compare(pg, base, INPUTS / "csgt", out_dir / "poc_csgt_compare.png")
        capture_closeups(pg, base, out_dir / "poc_closeups.png")

        ctx.close()
        browser.close()
        if errs:
            print("CONSOLE/PAGE ERRORS:", errs[:5])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
