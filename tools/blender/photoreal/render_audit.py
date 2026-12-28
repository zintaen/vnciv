"""Capture batch WebGL Asset Studio visual audit contact sheets for upgraded NPCs and Wave-1 vehicles."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

_HERE = Path(__file__).resolve().parent
if str(_HERE) not in sys.path:
    sys.path.insert(0, str(_HERE))

import render_poc_compare as rpc  # noqa: E402

DEFAULT_NPCS = [
    "police", "firefighter", "doctor", "nurse",
    "teacher_f", "businessman", "shipper", "chef",
    "electrician", "hmong_f", "elder_f", "child",
]


def capture_npc_audit(page, base: str, cids: list[str], out_path: Path) -> None:
    tiles = []
    for idx, cid in enumerate(cids):
        page.goto(f"{base}/dev/assets.html#char={cid}")
        rpc._wait_char_ready(page)
        clip_sel = page.locator("#people-clip")
        for c_opt in ("idle", "stand"):
            if clip_sel.locator(f'option[value="{c_opt}"]').count() > 0:
                clip_sel.select_option(c_opt)
                page.wait_for_timeout(450)
                break
        if idx == 0:
            # Ensure ruler starts disabled or toggle off if active
            btn_r = page.locator('button[data-people-vopt="showRuler"]')
            if "is-active" in (btn_r.get_attribute("class") or ""):
                btn_r.click()
                page.wait_for_timeout(200)
        page.click('button[data-pcam="3/4"]')
        page.wait_for_timeout(550)
        tiles.append((f"{cid} (3/4)", rpc._shot_canvas(page, "#people-v3-host canvas")))

        page.click('button[data-pcam="face"]')
        page.wait_for_timeout(550)
        tiles.append((f"{cid} (face)", rpc._shot_canvas(page, "#people-v3-host canvas")))

    rpc._make_grid(tiles, cols=6, tw=300, th=280, title="64-NPC 2K PBR Audit (Multi-Sector + Face Portraits)", out_path=out_path)


def capture_veh_audit(page, base: str, vids: list[str], out_path: Path) -> None:
    tiles = []
    for idx, vid in enumerate(vids):
        page.goto(f"{base}/dev/assets.html#veh={vid}")
        rpc._wait_veh_ready(page)
        if idx == 0:
            btn_r = page.locator('button[data-veh-vopt="showRuler"]')
            if "is-active" in (btn_r.get_attribute("class") or ""):
                btn_r.click()
                page.wait_for_timeout(200)
        page.click('button[data-cam-preset="3/4"]')
        page.wait_for_timeout(550)
        tiles.append((f"{vid} (3/4)", rpc._shot_canvas(page, "#veh-v3-host canvas")))

        # Check front or rear shot for grille/headlight crispness
        page.click('button[data-cam-preset="front"]')
        page.wait_for_timeout(450)
        tiles.append((f"{vid} (front)", rpc._shot_canvas(page, "#veh-v3-host canvas")))

    rpc._make_grid(tiles, cols=6, tw=340, th=230, title="Wave-1 Photoreal 6-View 2K PBR Vehicles Audit", out_path=out_path)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--base", default="http://127.0.0.1:8765")
    ap.add_argument("--kind", required=True, choices=("npc", "veh"))
    ap.add_argument("--ids", default="", help="Comma-separated asset IDs")
    ap.add_argument("--out", required=True, type=Path)
    args = ap.parse_args()

    with sync_playwright() as p:
        browser = p.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1600, "height": 1000}, device_scale_factor=1)
        ctx.add_init_script("localStorage.setItem('vnciv-assets-tech', '1')")  # (the asset manager's technical view)
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        if args.kind == "npc":
            ids = [x.strip() for x in args.ids.split(",") if x.strip()] or DEFAULT_NPCS
            capture_npc_audit(pg, args.base.rstrip("/"), ids, args.out.resolve())
        else:
            import wave1_catalog as w1
            ids = [x.strip() for x in args.ids.split(",") if x.strip()] or [r[0] for r in w1.WAVE1_HERO_VEHICLES]
            capture_veh_audit(pg, args.base.rstrip("/"), ids, args.out.resolve())
        ctx.close()
        browser.close()
        if errs:
            print("PAGE ERRORS:", errs[:5])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
