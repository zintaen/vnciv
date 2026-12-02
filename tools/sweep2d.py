"""Seamless-map sweep: tiles and samples the whole 2D atlas at six zooms (national → 5 m/px), day and night, desktop and
phone, and reports what breaks the picture: straight seams and cut lines, blank holes, labels on labels, sprites on
labels, icons on icons, sprites bigger than their zoom calls for, entities on the wrong ground (land life at sea or
abroad), slow static renders, and pop-ins between neighbouring zoom steps. Per frame the in-page probe
(web/dev/sweep.js) re-renders the map once while recording every text and sprite drawn, then scans the pixels.

    uv run --with playwright --with pillow python tools/sweep2d.py                 # full sweep (~15–25 min)
    uv run --with playwright --with pillow python tools/sweep2d.py --quick         # a few frames per zoom (~3 min)
    ... --out DIR --workers 3 --base http://127.0.0.1:8788/ --pop-only --no-pop --twofive (models mode)

Writes DIR/report.md, DIR/report.json (metrics per category and level), DIR/frames.jsonl, DIR/frames/*.jpg and
contact sheets of the worst cases (DIR/sheet-<category>.jpg). If nothing answers at --base, web/ is served on a free
port. tools/regress.py asserts the key numbers on fixed views (the "sweep:" checks).
"""
import argparse
import base64
import io
import json
import math
import multiprocessing as mp
import os
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
sys.path.insert(0, str(ROOT))

READY = "!!(window.__app && __app.journeys && __app.streets && !document.getElementById('loading'))"
LOAD = "import(new URL('dev/sweep.js', document.baseURI)).then((m) => { window.__sweep = m; })"
# css px per map unit (1 unit = 200 m): national fit, country, region (5 km hexes at 25 px), 16 px/km, city, 5 m/px
LEVELS = {"L0": None, "L1": 0.3, "L2": 1.0, "L3": 3.2, "L4": 10.0, "L5": 40.0}
VIEWS = {"desktop": dict(viewport={"width": 1440, "height": 900}), "phone": dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)}
TIMES = {"day": "2026-06-15T03:00:00Z", "night": "2026-06-15T14:30:00Z"}  # 10:00 and 21:30 in Vietnam
# terrain rules: motion items that draw life on land (never on open sea), and their exceptions ("living" is left out:
# its night layer puts the fishing fleet's lights at sea, ext/living/night.js)
LAND_LIFE = {"people", "regions", "wildlife", "hexlife", "land"}
NOT_ENTITY = {"sky", "now-marks", "motion-traffic-lights", "street-lights"}
# thresholds a frame is flagged at
SPRITE_MAX = {"glyph": 220, "marker": 96}  # css px: the longest side a sprite of this kind may reach
# terrain stamps that are ground (they scale with the land at every zoom), and the suburb blocks drawn to fit them
GROUND_STAMPS = {"coffee", "cracks", "ice", "marsh", "meadow", "pasture", "pond", "suburbGround", "suburbBuild"}


def serve(base):
    try:
        urllib.request.urlopen(base, timeout=2)
        return base
    except OSError:
        import regress
        b = regress.slow_base()
        print("serving web/ at", b)
        return b


def kind_of(layer):
    """render/map.js built-in steps by Z: 40 the terrain glyphs (step:40:<stamp>), 60 the city tiles; everything else is a
    marker. None: not size-checked (ground stamps, other built-in steps)."""
    if layer.startswith("step:40"):
        return None if layer.split(":")[-1] in GROUND_STAMPS else "glyph"
    if layer == "?":  # drawn outside the steps and motion items: the city banners (render/banners.js), not sprites
        return None
    return "city" if layer == "step:60" else None if layer.startswith("step:") else "marker"


# --- the plan -------------------------------------------------------------------------------------------------------------
def tiles(bbox, s, w, h, overlap=0.08):
    x0, y0, x1, y1 = bbox
    vw, vh = w / s * (1 - overlap), h / s * (1 - overlap)
    nx, ny = max(1, math.ceil((x1 - x0) / vw)), max(1, math.ceil((y1 - y0) / vh))
    return [(x0 + (i + 0.5) * (x1 - x0) / nx, y0 + (j + 0.5) * (y1 - y0) / ny) for j in range(ny) for i in range(nx)]


def scene_edges(scenes, k):
    """Points on the role-play squares: centre, and the middle of an edge (so the veil's border is in view)."""
    out = []
    for i, sc in enumerate(scenes[:k]):
        x0, y0, x1, y1 = sc["box"]
        out.append(((x0 + x1) / 2, (y0 + y1) / 2, f"scene {sc['id']}"))
        out.append(((x0, (y0 + y1) / 2), (x1, (y0 + y1) / 2), ((x0 + x1) / 2, y0), ((x0 + x1) / 2, y1))[i % 4] + (f"scene-edge {sc['id']}",))
    return out


def make_jobs(P, quick):
    jobs = []
    n = 0

    def add(view, tm, lvl, x, y, tag):
        nonlocal n
        s = LEVELS[lvl] if LEVELS[lvl] else P["fit"]
        jobs.append(dict(id=f"{n:04d}", view=view, time=tm, level=lvl, x=round(x, 1), y=round(y, 1), s=s, tag=tag))
        n += 1

    bbox = P["bbox"]
    pad = 60
    bb = [bbox[0] - pad, bbox[1] - pad, bbox[2] + pad, bbox[3] + pad]
    cx, cy = (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2
    land, coast, border, frontier, remote, cities = P["land"], P["coast"], P["border"], P["frontier"], P["remote"], P["cities"]
    scenes = sorted(P["scenes"], key=lambda s: s["id"])
    hs = [s for s in remote if s[1] < 3600]  # Hoàng Sa (north of 16° in map units), Trường Sa (south)
    ts = [s for s in remote if s[1] >= 3600]
    q = (lambda a, k: a[: max(1, k // 4)]) if quick else (lambda a, k: a[:k])
    for view in ("desktop", "phone"):
        W, H = (1440, 900) if view == "desktop" else (390, 844)
        for tm in ("day", "night"):
            full = view == "desktop" and tm == "day"
            add(view, tm, "L0", cx, cy, "national")
            if full:
                for x, y in tiles(bb, LEVELS["L1"], W, H):
                    add(view, tm, "L1", x, y, "tile")
                t2 = tiles(bb, LEVELS["L2"], W, H)
                for x, y in (t2[::6] if quick else t2):
                    add(view, tm, "L2", x, y, "tile")
            else:
                for x, y in q(land, 6 if view == "desktop" else 4):
                    add(view, tm, "L2", x, y, "land")
            k = 1 if full else 0.3
            for lvl in ("L3", "L4", "L5"):
                for x, y in q(land, int(10 * k) or 1):
                    add(view, tm, lvl, x, y, "land")
                for x, y in q(coast, int(6 * k) or 1):
                    add(view, tm, lvl, x, y, "coast")
                for x, y in q(border, int(4 * k) or 1):
                    add(view, tm, lvl, x, y, "province border")
                for x, y in q(frontier, int(4 * k) or 1):
                    add(view, tm, lvl, x, y, "national border")
                for x, y, name in q(cities, int(4 * k) or 1):
                    add(view, tm, lvl, x, y, f"city {name}")
            for lvl in ("L1", "L2", "L3"):
                for x, y in (hs[:1] + ts[:1] if not full else hs[:2] + ts[:3]):
                    add(view, tm, lvl, x, y, "islands")
            for lvl in ("L4", "L5"):
                for x, y, tag in q(scene_edges(scenes, 65 if full else 8), 130 if full else 16):
                    add(view, tm, lvl, x, y, tag)
    return jobs


# --- workers --------------------------------------------------------------------------------------------------------------
def worker(args):
    base, out, jobs, wid = args
    from playwright.sync_api import sync_playwright
    res = []
    with sync_playwright() as p:
        br = p.chromium.launch()
        groups = {}
        for j in jobs:
            groups.setdefault((j["view"], j["time"]), []).append(j)
        for (view, tm), js in groups.items():
            ctx = br.new_context(**VIEWS[view], bypass_csp=True)
            pg = ctx.new_page()
            pg.clock.set_fixed_time(TIMES[tm])
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(base)
            pg.wait_for_function(READY, timeout=90000)
            pg.wait_for_timeout(4000)
            pg.evaluate(LOAD)
            pg.wait_for_function("!!window.__sweep")
            for j in js:
                t = time.time()
                try:
                    r = pg.evaluate("(o) => __sweep.frame(o)", dict(x=j["x"], y=j["y"], s=j["s"], img=True))
                except Exception as e:  # a page crash or a timeout: report it as a frame error
                    r = dict(error=f"{type(e).__name__}: {str(e)[:200]}")
                png = r.pop("png", None)
                if png:
                    from PIL import Image
                    im = Image.open(io.BytesIO(base64.b64decode(png.split(",")[1]))).convert("RGB")
                    if im.width != r["size"][0]:
                        im = im.resize(tuple(r["size"]))
                    im.save(out / "frames" / f"{j['id']}.jpg", quality=72)
                r.update(job=j, ms=round((time.time() - t) * 1000), errors=errs[:3])
                errs.clear()
                res.append(r)
                print(f"[w{wid}] {j['id']} {view} {tm} {j['level']} {j['tag']}: {r.get('error') or ''}", flush=True)
            ctx.close()
        br.close()
    return res


def pop_worker(args):
    """Zoom steps (×1.32) through the whole range at a few places, Effects off: how much each step changes the picture
    beyond the zoom itself (the previous step's centre, scaled up, against this step)."""
    base, out, places = args
    from playwright.sync_api import sync_playwright
    from PIL import Image, ImageChops, ImageFilter, ImageStat
    res = []
    with sync_playwright() as p:
        br = p.chromium.launch()
        ctx = br.new_context(**VIEWS["desktop"], bypass_csp=True)
        pg = ctx.new_page()
        pg.clock.set_fixed_time(TIMES["day"])
        pg.goto(base)
        pg.wait_for_function(READY, timeout=90000)
        pg.wait_for_timeout(4000)
        pg.evaluate("__app.motion.setEnabled(false)")
        pg.evaluate(LOAD)
        pg.wait_for_function("!!window.__sweep")
        fit = pg.evaluate("__app.cam.fitScale")
        steps = []
        s = fit
        while s < 40:
            steps.append(s)
            s *= 1.32
        steps.append(40)
        for name, x, y in places:
            prev = None
            for k, s in enumerate(steps):
                pg.evaluate("(o) => __sweep.frame(o)", dict(x=x, y=y, s=s, quiet=400))
                b64 = pg.evaluate("__sweep.thumb(480)")
                im = Image.open(io.BytesIO(base64.b64decode(b64.split(",")[1]))).convert("L")
                if prev is not None:
                    ps, pim = prev
                    f = ps / s  # the previous frame's share of this one's width
                    W, H = pim.size
                    cw, ch = W * f, H * f
                    crop = pim.crop((int((W - cw) / 2), int((H - ch) / 2), int((W + cw) / 2), int((H + ch) / 2))).resize(im.size)
                    a, b = crop.filter(ImageFilter.GaussianBlur(3)), im.filter(ImageFilter.GaussianBlur(3))
                    diff = ImageChops.difference(a, b)
                    d = ImageStat.Stat(diff).mean[0]
                    # the share of the picture that changed a lot (a pop is local and strong)
                    hist = diff.histogram()
                    strong = sum(hist[40:]) / (im.size[0] * im.size[1])
                    pair = Image.new("RGB", (im.size[0] * 2 + 4, im.size[1]), "white")
                    pair.paste(crop.convert("RGB"), (0, 0))
                    pair.paste(im.convert("RGB"), (im.size[0] + 4, 0))
                    fn = f"pop-{name}-{k:02d}.jpg"
                    pair.save(out / "frames" / fn, quality=70)
                    res.append(dict(place=name, step=k, s0=round(ps, 4), s1=round(s, 4), Rpx0=round(ps * 25, 1), Rpx1=round(s * 25, 1), mean=round(d, 2), strong=round(strong, 4), img=fn))
                    print(f"[pop] {name} {ps:.3f}→{s:.3f}: mean {d:.1f} strong {strong:.3f}", flush=True)
                prev = (s, im)
        br.close()
    return res


# --- analysis -------------------------------------------------------------------------------------------------------------
def analyse(frames, pops):
    cats = {k: [] for k in ("seam", "hole", "label-overlap", "sprite-on-label", "marker-overlap", "oversize", "entity-sea", "entity-abroad", "slow-static", "frame-error", "pop")}
    for f in frames:
        j = f["job"]
        where = dict(frame=j["id"], view=j["view"], time=j["time"], level=j["level"], tag=j["tag"], cam=f.get("cam"))
        if f.get("error") or f.get("errors"):
            cats["frame-error"].append(dict(where, what=f.get("error") or "; ".join(f["errors"])))
            if f.get("error"):
                continue
        for q in f["seams"]:
            box = [q["at"] - 4, q["from"], q["at"] + 4, q["to"]] if q["dir"] == "v" else [q["from"], q["at"] - 4, q["to"], q["at"] + 4]
            cats["seam"].append(dict(where, what=f"{q['dir']} edge {q['len']:.0f} px, contrast {q['contrast']}", box=box, score=q["len"] * q["contrast"]))
        if f["holes"]["transparent"] > 50:
            cats["hole"].append(dict(where, what=f"{f['holes']['transparent']:.0f} transparent px", score=f["holes"]["transparent"]))
        for b in f["holes"]["flatBoxes"][:40]:
            pass
        if f["holes"]["flat"] >= 6 and j["level"] != "L0":
            fb = f["holes"]["flatBoxes"]
            x0, y0 = min(b[0] for b in fb), min(b[1] for b in fb)
            x1, y1 = max(b[0] for b in fb) + 24, max(b[1] for b in fb) + 24
            cats["hole"].append(dict(where, what=f"{f['holes']['flat']} flat 24 px blocks ({', '.join(f['holes']['flatColours'][:3])})", box=[x0, y0, x1, y1], score=f["holes"]["flat"]))
        for o in f["overlaps"]["labels"]:
            cats["label-overlap"].append(dict(where, what=f"'{o['a']}' ({o['la']}) × '{o['b']}' ({o['lb']})", box=o["box"], score=1))
        for o in f["overlaps"]["spriteOnLabel"]:
            cats["sprite-on-label"].append(dict(where, what=f"{o['l']} sprite over '{o['t']}'", box=o["box"], score=1))
        for o in f["overlaps"]["markers"]:
            cats["marker-overlap"].append(dict(where, what=f"{o['la']} × {o['lb']}", box=o["box"], score=o["w"]))
        for layer, px in f["biggest"].items():
            k = kind_of(layer)
            if not k or layer in NOT_ENTITY or layer.startswith("overlay:"):
                continue
            # (city tiles are ground art: they cover their hex at every zoom, so their bound follows the hex radius)
            if px > (3 * f["Rpx"] if k == "city" else SPRITE_MAX[k]):
                cats["oversize"].append(dict(where, what=f"{layer} ({k}) sprite {px} px at Rpx {f['Rpx']}", score=px, layer=layer))
        for e in f["entities"]:
            base_l = e["l"]
            if base_l in NOT_ENTITY or base_l not in LAND_LIFE:
                continue
            box = [e["sx"] - 12, e["sy"] - 12, e["sx"] + 12, e["sy"] + 12]
            if not e["land"] and e["water"] == 1:
                cats["entity-sea"].append(dict(where, what=f"{base_l} at sea ({e['x']}, {e['y']})", box=box, score=1))
            elif e["land"] and e["owner"] == -2 and not e.get("vnNear"):
                cats["entity-abroad"].append(dict(where, what=f"{base_l} in a neighbour country ({e['x']}, {e['y']})", box=box, score=1))
        if f.get("staticMs", 0) > 5 * (1 if j["view"] == "desktop" else 1.5):
            cats["slow-static"].append(dict(where, what=f"static {f['staticMs']} ms (cold {f.get('staticColdMs')})", score=f["staticMs"]))
    for p in pops:
        if p["strong"] > 0.06:
            cats["pop"].append(dict(frame=None, img=p["img"], level=f"Rpx {p['Rpx0']}→{p['Rpx1']}", tag=p["place"], what=f"{p['strong'] * 100:.1f}% of the picture changes strongly (mean {p['mean']})", score=p["strong"]))
    return cats


def summary(frames, cats):
    by = {}
    for c, items in cats.items():
        lv = {}
        for it in items:
            lv[it.get("level", "?")] = lv.get(it.get("level", "?"), 0) + 1
        frames_hit = len({it.get("frame") for it in items if it.get("frame")})
        by[c] = dict(count=len(items), frames=frames_hit, by_level=dict(sorted(lv.items())))
    ok = [f for f in frames if not f.get("error")]
    st = sorted(f["staticMs"] for f in ok if isinstance(f.get("staticMs"), (int, float)) and f["staticMs"] == f["staticMs"])
    pct = lambda a, p: a[min(len(a) - 1, int(p * len(a)))] if a else None
    return dict(frames=len(frames), errors=len(frames) - len(ok), categories=by,
                static_ms=dict(p50=pct(st, 0.5), p90=pct(st, 0.9), max=st[-1] if st else None))


def sheets(out, frames, cats, n=12):
    from PIL import Image, ImageDraw
    byid = {f["job"]["id"]: f for f in frames}
    for c, items in cats.items():
        if not items:
            continue
        # one case per frame (the frame's worst), worst frames first
        best = {}
        for it in items:
            k = it.get("frame") or it.get("img")
            if k not in best or it.get("score", 0) > best[k].get("score", 0):
                best[k] = it
        top = sorted(best.values(), key=lambda it: -it.get("score", 0))[:n]
        cw, ch = 420, 300
        sheet = Image.new("RGB", (cw * 3, (ch + 34) * math.ceil(len(top) / 3)), (24, 24, 28))
        d = ImageDraw.Draw(sheet)
        for i, it in enumerate(top):
            if it.get("frame"):
                p = out / "frames" / f"{it['frame']}.jpg"
                if not p.exists():
                    continue
                im = Image.open(p).convert("RGB")
                box = it.get("box")
                if box:
                    dd = ImageDraw.Draw(im)
                    dd.rectangle([box[0], box[1], box[2], box[3]], outline=(255, 40, 40), width=2)
                    mx, my = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
                    vw, vh = min(im.width, 2 * cw), min(im.height, 2 * ch)
                    x0 = max(0, min(im.width - vw, mx - vw / 2)); y0 = max(0, min(im.height - vh, my - vh / 2))
                    im = im.crop((int(x0), int(y0), int(x0 + vw), int(y0 + vh)))
                im.thumbnail((cw, ch))
            else:
                im = Image.open(out / "frames" / it["img"]).convert("RGB")
                im.thumbnail((cw, ch))
            x, y = (i % 3) * cw, (i // 3) * (ch + 34)
            sheet.paste(im, (x, y))
            cap = f"{it.get('frame') or ''} {it.get('view', '')} {it.get('time', '')} {it.get('level')} {it.get('tag')}"
            d.text((x + 4, y + ch + 2), cap[:70], fill=(230, 230, 230))
            d.text((x + 4, y + ch + 17), it["what"][:70], fill=(255, 190, 120))
        sheet.save(out / f"sheet-{c}.jpg", quality=80)


def report(out, frames, pops, cats, summ):
    lines = ["# 2D map sweep", "", f"{summ['frames']} frames ({summ['errors']} errors), {len(pops)} zoom steps; static render ms p50 {summ['static_ms']['p50']}, p90 {summ['static_ms']['p90']}, max {summ['static_ms']['max']}", "",
             "| category | issues | frames | by level |", "|---|---|---|---|"]
    for c, v in summ["categories"].items():
        lines.append(f"| {c} | {v['count']} | {v['frames']} | {' '.join(f'{k}:{n}' for k, n in v['by_level'].items())} |")
    lines.append("")
    for c, items in cats.items():
        if not items:
            continue
        lines += [f"## {c} (worst 15)", ""]
        for it in sorted(items, key=lambda it: -it.get("score", 0))[:15]:
            lines.append(f"- {it.get('frame') or it.get('img')} {it.get('view', '')} {it.get('time', '')} {it.get('level')} {it.get('tag')} cam={it.get('cam')}: {it['what']}")
        lines.append("")
    (out / "report.md").write_text("\n".join(lines))
    (out / "report.json").write_text(json.dumps(dict(summary=summ, categories={c: v[:400] for c, v in cats.items()}), ensure_ascii=False, indent=1))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.environ.get("SWEEP_OUT", str(ROOT / "data/interim/sweep2d")))
    ap.add_argument("--base", default=os.environ.get("REGRESS_BASE", "http://127.0.0.1:8765/"))
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--twofive", action="store_true", help="models mode (?twofive=1: the 3D models, the owner's machine)")
    ap.add_argument("--no-pop", action="store_true")
    ap.add_argument("--pop-only", action="store_true")
    ap.add_argument("--analyse-only", action="store_true", help="re-read DIR/frames.jsonl and DIR/pops.json")
    a = ap.parse_args()
    out = Path(a.out)
    (out / "frames").mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    if a.analyse_only:
        frames = [json.loads(l) for l in (out / "frames.jsonl").read_text().splitlines() if l.strip()]
        pops = json.loads((out / "pops.json").read_text()) if (out / "pops.json").exists() else []
    else:
        from pipeline.build import pack
        pack.ensure()
        base = serve(a.base) + ("?twofive=1" if a.twofive else "")
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            br = p.chromium.launch()
            pg = br.new_context(**VIEWS["desktop"], bypass_csp=True).new_page()
            pg.goto(base)
            pg.wait_for_function(READY, timeout=90000)
            pg.wait_for_function("__app.streets.scenes.size > 0", timeout=30000)
            pg.evaluate(LOAD)
            pg.wait_for_function("!!window.__sweep")
            P = pg.evaluate("__sweep.plan(7)")
            br.close()
        places = [("hanoi", 4131, 1511), ("hue", 5153, 3830), ("dalat", 5065, 6327), ("halong", 4590, 1477), ("mekong", 4250, 7600), ("truongsa", 7350, 7400)]
        pops = []
        frames = []
        jobs = [] if a.pop_only else make_jobs(P, a.quick)
        print(f"{len(jobs)} frames, {0 if a.no_pop else len(places)} zoom runs, {a.workers} workers")
        chunks = [jobs[i::a.workers] for i in range(a.workers)]
        with mp.get_context("spawn").Pool(a.workers + (0 if a.no_pop else 1)) as pool:
            pr = None if a.no_pop else pool.apply_async(pop_worker, ((base, out, places[:2] if a.quick else places),))
            for r in pool.map(worker, [(base, out, c, i) for i, c in enumerate(chunks) if c]):
                frames += r
            if pr:
                pops = pr.get()
        frames.sort(key=lambda f: f["job"]["id"])
        if not a.pop_only:
            (out / "frames.jsonl").write_text("\n".join(json.dumps(f, ensure_ascii=False) for f in frames))
        if pops:
            (out / "pops.json").write_text(json.dumps(pops))
    cats = analyse(frames, pops)
    summ = summary(frames, cats)
    report(out, frames, pops, cats, summ)
    sheets(out, frames, cats)
    print(json.dumps(summ, indent=1))
    print(f"report: {out / 'report.md'} ({time.time() - t0:.0f}s)")


if __name__ == "__main__":
    main()
