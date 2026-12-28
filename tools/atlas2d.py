"""The 2D map anywhere in the country: a picture sheet and a count of faults for four places in each province (its densest
ward, a small town, a village, and an island, mountain or remotest commune), at every level, by day and by night.

    sh tools/heavy.sh uv run --no-project --with playwright==1.66.0 --with pillow --with numpy python tools/atlas2d.py OUT \
        [--base http://127.0.0.1:8765/] [--places HN,LCA:village+special] [--levels 0.8,3,13,28,60,140] [--times 1000,1910] [--part 1/4]

OUT/<province>.jpg: a row a place and time, a column a level; OUT/faults.json: every fault with its place, level and time.
Faults (thresholds below, on the picture and the page's own state):
  empty   one flat colour fills the view          jump    the view's mean colour leaps between two levels (28 → 60 → 140)
  noroad  a mapped main road in view has no line  noname  not one name in view
  lights  by night, lights but no road under them (noroad at a view with lights)
"""
import argparse, unicodedata
import io
import json
import math
from collections import Counter
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
EMPTY = 0.93    # the share of the picture's 24 px blocks with next to no detail
JUMP = 34       # mean RGB distance between neighbouring close levels
STILL = 0.9     # mean RGB change between two looks 1.2 s apart at which a view has come to rest
ROAD = 5        # the luminance step across a road's edge that reads as a line


def places():
    """{province: {kind: (name, x, y)}} from communes.json, by rule (no hand-picked list)."""
    out = {}
    d = json.loads((ROOT / "web/data/communes.json").read_text())
    by = {}
    for c in d["communes"]:
        if c.get("density"):
            by.setdefault(c["p"], []).append(c)
    for p, cs in sorted(by.items()):
        land = [c for c in cs if c["k"] != 2] or cs
        top = max(land, key=lambda c: c["density"])
        far = [c for c in land if math.dist((c["x"], c["y"]), (top["x"], top["y"])) > 75] or land  # 15 km
        near = lambda q, v: min(q, key=lambda c: abs(math.log(c["density"] / v)))
        mid = sorted(c["density"] for c in land)[len(land) // 3]
        isle = [c for c in cs if c["k"] == 2 and c["density"] > 1]
        special = max(isle, key=lambda c: c["population"] or 0) if isle else min(land, key=lambda c: c["density"])
        out[p] = {k: (c["n"], c["x"], c["y"]) for k, c in (("centre", top), ("town", near(far, 1500)), ("village", near(far, mid)), ("special", special))}
        if p == "AGI":
            out[p]["forest"], out[p]["special"] = out[p]["special"], ("Dương Đông", 3090, 7530)  # (Phú Quốc twice: its middle is the forest)
    return out


# the settlement mapped nearest a commune's middle (a centroid is often a hill), and the main roads in a view
SETTLE = """async ([x, y]) => { const K = await import(new URL('js/ext/game/country.js', document.baseURI)); let b = null;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const t = await K.getTile(9, Math.floor(x / 32) + i, Math.floor(y / 32) + j); for (const p of t?.meta.points || []) if (['town', 'village', 'hamlet', 'city'].includes(p[0])) { const d = Math.hypot(p[2] - x, p[3] - y); if (!b || d < b[0]) b = [d, p[2], p[3]]; } }
  return b && b[0] < 30 ? [b[1], b[2]] : [x, y]; }"""
# the square kilometre with the most street within 5 km of a town's middle (its street tiles, 800 m each, three by three)
CENTRE = """async ([x, y]) => { const F = await import(new URL('js/ext/world/footprints.js', document.baseURI)), U = F.TILE_UNITS, n = Math.round(25 / U), X = Math.floor(x / U), Y = Math.floor(y / U), W = 2 * n + 1;
  const L = await Promise.all(Array.from({ length: W * W }, async (_, k) => { const t = await F.getTile(X - n + k % W, Y - n + Math.floor(k / W)).catch(() => null); let m = 0; for (const [, ...q] of t?.roads || []) for (let i = 0; i + 3 < q.length; i += 2) m += Math.hypot(q[i + 2] - q[i], q[i + 3] - q[i + 1]); return m; }));
  let b = [0, x, y]; for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) { let m = 0; for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) m += L[(j + v) * W + i + u] * (u || v ? 1 : 3); if (m > b[0]) b = [m, (X - n + i + 0.5) * U, (Y - n + j + 0.5) * U]; }
  return [b[1], b[2]]; }"""
ROADS = """async () => { const K = await import(new URL('js/ext/game/country.js', document.baseURI)), c = __app.cam, v = c.view(), out = [], z = c.scale < 6 ? 7 : 9, S = 16384 / 2 ** z;
  for (let X = Math.floor(v.x0 / S); X * S <= v.x1; X++) for (let Y = Math.floor(v.y0 / S); Y * S <= v.y1; Y++) { const t = await K.getTile(z, X, Y); if (!t || t.meta.virtual) continue;
    for (const l of t.lines) if (l.kind === 1 && l.attr <= (z === 7 ? 1 : 2) && !(l.flags & 2)) for (let i = 0; i + 3 < l.xy.length; i += 2) { const f = (k) => (k % 2 ? Y : X) * S + (l.xy[k] * S) / 65535, x0 = f(i), y0 = f(i + 1), x1 = f(i + 2), y1 = f(i + 3), L = Math.hypot(x1 - x0, y1 - y0); if (L * c.scale < 12) continue; const n = Math.min(12, Math.ceil((L * c.scale) / 60)); for (let k = 0; k < n; k++) { const u = (k + 0.5) / n, x = x0 + (x1 - x0) * u, y = y0 + (y1 - y0) * u, [sx, sy] = c.toScreen(x, y); if (sx > 260 && sx < c.w - 60 && sy > 110 && sy < c.h - 60) out.push([sx, sy, (x1 - x0) / L, (y1 - y0) / L]); } } }
  return out; }"""
STATE = "() => ({ names: __app.mapLabels() + (__app.streetNames?.() || 0), tiles: __app.atlas25d?.stats.drawn || 0, mode: __app.atlas25d?.stats.alpha || 0, wet: (__app.w.adrift?.() || [[], []]).map((q) => q.length) })"
CAM = "([x, y, s]) => { const k = __app.cam; k.stop?.(); k.scale = s; k.centerOn(x, y); __app.requestDraw(); }"
QUIET = "(s) => { const a = __app.atlas25d?.stats; return __app.mapCurrent?.() !== false && (s <= 40 || (a && a.alpha > 0.95 && !a.queued)); }"


def look(img, roads):
    """(share of blocks without detail, mean RGB, share of the road samples that show a line across them)"""
    a = np.asarray(img, dtype=np.float32)[60:880, 230:1400]
    h, w = a.shape[0] // 24 * 24, a.shape[1] // 24 * 24
    lum = a @ np.array([0.3, 0.59, 0.11], dtype=np.float32)
    b = lum[:h, :w].reshape(h // 24, 24, w // 24, 24).transpose(0, 2, 1, 3).reshape(-1, 576)
    full = np.asarray(img, dtype=np.float32) @ np.array([0.3, 0.59, 0.11], dtype=np.float32)
    ok = 0
    for x, y, dx, dy in roads:  # a line across the road: some step within 14 px of its middle
        p = [full[min(899, max(0, round(y + dx * t))), min(1439, max(0, round(x - dy * t)))] for t in range(-14, 15)]
        ok += max(abs(p[i + 3] - p[i]) for i in range(len(p) - 3)) > ROAD
    return float((b.std(axis=1) < 2.2).mean()), a.reshape(-1, 3).mean(axis=0), ok / len(roads) if roads else None


def main():
    from playwright.sync_api import sync_playwright
    q = argparse.ArgumentParser()
    q.add_argument("out"); q.add_argument("--base", default="http://127.0.0.1:8765/"); q.add_argument("--places", default="")
    q.add_argument("--levels", default="0.8,3,13,28,60,140"); q.add_argument("--times", default="1000,1910"); q.add_argument("--part", default="1/1"); q.add_argument("--full", action="store_true", help="every view at full size too")
    a = q.parse_args()
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    want = {w.split(":")[0]: (w.split(":") + [""])[1] for w in a.places.split(",") if w}
    k, n = map(int, a.part.split("/"))
    todo = [(p, v) for i, (p, v) in enumerate(places().items()) if (p in want if want else i % n == k - 1)]
    levels, faults, slow, wet = [float(x) for x in a.levels.split(",")], [], [], []
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--use-angle=metal"])
        for prov, kinds in todo:
            c = b.new_context(viewport={"width": 1440, "height": 900}, bypass_csp=True); pg = c.new_page(); pg.route("**/vnciv-weather/**", lambda r: r.abort())  # (no live weather: every sheet under one clear sky)  # (a province a page: the caches start small)
            pg.goto(a.base); pg.wait_for_function("window.__app?.cam", timeout=90000); pg.wait_for_timeout(3000)
            kinds = {kd: v for kd, v in kinds.items() if not want.get(prov) or kd in want[prov].split("+")}
            W, H, rows = 480, 300, []
            for kd, (name, x, y) in kinds.items():
                x, y = pg.evaluate(CENTRE if kd == "centre" else SETTLE, [x, y])
                shots = {t: {} for t in a.times.split(",")}
                prev = {}
                for s in levels:
                    for t in shots:  # (day and night from one camera stop: the tiles load once)
                        pg.evaluate("async (t) => { const c = await import(new URL('js/core/clock.js', document.baseURI)); c.setNow(Date.parse(`2026-12-24T${t.slice(0, 2)}:${t.slice(2)}:00+07:00`)); __app.emit?.('clock'); }", t)
                        pg.evaluate(CAM, [x, y, s]); pg.wait_for_timeout(900)
                        try: pg.wait_for_function(QUIET, arg=s, timeout=20000)
                        except Exception: pass
                        pg.evaluate(CAM, [x, y, s]); pg.wait_for_timeout(1000)  # (past 40 the zoom opens once the 2.5D world is in)
                        img, was, waited = None, None, 0
                        while True:  # (the picture stands still: a view's tiles come in over seconds; figures move less than this)
                            img = Image.open(io.BytesIO(pg.screenshot(type="jpeg", quality=88))).convert("RGB")
                            small = np.asarray(img.resize((96, 60), Image.BOX), dtype=np.float32)
                            if (was is not None and np.abs(small - was).mean() < STILL) or waited >= 20: break
                            was = small; waited += 1; pg.wait_for_timeout(1200)
                        slow.append((waited, f"{prov} {kd} {t} {s:g}"))
                        st, roads = pg.evaluate(STATE), pg.evaluate(ROADS) if s >= 3 else []
                        flat, mean, road = look(img, roads)
                        at = dict(place=f"{prov} {kd} {name}", x=round(x, 1), y=round(y, 1), s=s, time=t, tiles=st["tiles"])
                        if flat > EMPTY: faults.append({**at, "fault": "empty", "v": round(flat, 2)})
                        if road is not None and len(roads) >= 5 and road < 0.6: faults.append({**at, "fault": "noroad" if t < "1700" else "lights", "v": round(road, 2)})
                        if st["wet"][0]: faults.append({**at, "fault": "adrift", "v": st["wet"][0]})  # (houses drawn on the water)
                        if t == a.times.split(",")[0]: wet.append((st["wet"][1], f"{prov} {kd} {name} {s:g}"))
                        if s >= 3 and not st["names"]: faults.append({**at, "fault": "noname"})
                        if s > 28 and t in prev and (j := float(np.linalg.norm(mean - prev[t]))) > JUMP: faults.append({**at, "fault": "jump", "v": round(j)})
                        if s >= 28: prev[t] = mean
                        if a.full: img.save(out / f"{prov}-{kd}-{t}-{s:g}.jpg", quality=88)
                        shots[t][s] = img.resize((W, H), Image.LANCZOS)
                rows += [(f"{prov} {kd}: {name} {t}", v) for t, v in shots.items()]
            S = Image.new("RGB", (W * len(levels), (H + 16) * len(rows)), "#222"); d = ImageDraw.Draw(S)
            for r, (label, shots) in enumerate(rows):
                d.text((6, r * (H + 16) + 2), unicodedata.normalize("NFD", label.replace("Đ", "D").replace("đ", "d")).encode("ascii", "ignore").decode(), fill="white")
                for i, s in enumerate(levels): S.paste(shots[s], (i * W, r * (H + 16) + 16))
            S.save(out / f"{prov}.jpg", quality=84)
            c.close()
            print(prov, dict(Counter(f["fault"] for f in faults if f["place"].startswith(prov + " "))), flush=True)
            (out / f"faults{'' if n == 1 else k}.json").write_text(json.dumps(faults, ensure_ascii=False, indent=1))
        b.close()
    print("looks until still: median", sorted(slow)[len(slow) // 2][0], "slowest", sorted(slow)[-6:])
    print("houses taken off the water: views", sum(v > 0 for v, _ in wet), "of", len(wet), "most", sorted(wet)[-5:])
    print("faults:", dict(Counter(f["fault"] for f in faults)))


if __name__ == "__main__":
    main()
