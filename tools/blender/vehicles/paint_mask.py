"""Where a photographed vehicle's body paint lies, so that one model can stand in the street in several colours: a grey
picture (512 px) over its albedo's coordinates, the paint found there, and the colours the model was sold in
(web/js/ext/game/veh_paint.js wears them, tools/compose/fleet.py the far copies). Vehicles of one livery (buses, the rubbish
truck, the green taxis, the ambulance), white lorries (they stay white on the road) and those whose own colour is grey or
black have none.

    python tools/blender/vehicles/paint_mask.py [vehicle id …]   (needs numpy, pillow; → web/assets/game/vehicles/paint/)

The colours: paint_sources.json where a page was read that lists them (its address goes along); else the catalogue's own
list (oem_paints.py), which nobody has checked: "inferred"."""
from __future__ import annotations

import colorsys
import io
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT), str(ROOT / "tools/blender"), str(ROOT / "tools/compose")]
from fleet import L2S, body_mask  # noqa: E402
from vehicles.fit import Model  # noqa: E402

GAME = ROOT / "web/assets/game/vehicles"
SIZE = 512


def linear(s):
    return np.where(s <= 0.04045, s / 12.92, ((s + 0.055) / 1.055) ** 2.4)


def mask(m, spec):
    """(paint 0..1 per texel of the albedo, the paint's linear colour, its share of the texels the model wears). Lamps, the
    cabin and the wheels are no paint."""
    rgb, pale = linear(m.img.astype(np.float64)), white(spec)
    a = body_mask(rgb, spec["colors"][0])[0]
    h, w = a.shape
    off, worn = Image.new("L", (w, h)), Image.new("L", (w, h))
    d, e, low = ImageDraw.Draw(off), ImageDraw.Draw(worn), []
    # (on a coloured body only tail lamps can look like paint, a red one; on a white one the glass of a head lamp does: what of its frame faces ahead, for bonnet lies in it too)
    lamps = [(*q, pale) for k, q in (spec.get("lamps") or {}).items() if q and len(q) == 5 and k.startswith("head" if pale else "tail")]
    knee = 0.42 * spec["actual_size"][1] if spec["category"] == "moto" else 0
    for name, tri, _, uv in m.parts:
        if uv is None:
            continue
        c = tri.mean(1)
        out = np.full(len(tri), bool(re.search(r"_interior|_wheel|_steering|_glass", name)))
        no = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        up = np.abs(no[:, 1]) > 0.7 * np.linalg.norm(no, axis=1)
        for x, y, z, lw, lh, ahead in lamps:  # (both sides: the model is measured on one)
            out |= (np.abs(np.abs(c[:, 0]) - abs(x)) < lw * 0.55) & (np.abs(c[:, 1] - y) < lh * 0.55) & (np.abs(c[:, 2] - z) < 0.35) & ~(up & ahead)
        for t, no in zip(uv, out):
            (d if no else e).polygon([(u * w, v * h) for u, v in t], 255)
        k = ~out & (c[:, 1] < knee)
        low.append((c[k], np.linalg.norm(np.cross(tri[k, 1] - tri[k, 0], tri[k, 2] - tri[k, 0]), axis=1), uv[k]))
    worn = np.asarray(worn) > 0  # (the rest is filled with the catalogue's colour, not a photo's)
    q = L2S(rgb)
    hue = np.arctan2(np.sqrt(3) * (q[..., 1] - q[..., 2]), 2 * q[..., 0] - q[..., 1] - q[..., 2])
    away = lambda x, c: np.abs((x - c + np.pi) % (2 * np.pi) - np.pi)  # noqa: E731
    if not pale and a[worn].mean() < (0.45 if spec["category"] == "car" else 0.15):
        # a muted paint (a Cub's old green, a forest green): paler than fleet.py looks for, and its hue in the photo is not
        # quite the catalogue's: the commonest one near it
        mx, sat = q.max(-1), (q.max(-1) - q.min(-1)) / np.maximum(q.max(-1), 1e-3)
        c = [int(spec["colors"][0][i:i + 2], 16) / 255 for i in (1, 3, 5)]
        own = np.arctan2(np.sqrt(3) * (c[1] - c[2]), 2 * c[0] - c[1] - c[2])
        k = worn & (sat > 0.1) & (mx > 0.12) & (away(hue, own) < 1.2)
        if k.any():
            n, e = np.histogram((hue[k] - own + np.pi) % (2 * np.pi) - np.pi, 48, (-1.2, 1.2))
            n = np.convolve(n, [1, 2, 3, 2, 1], "same")
            own += (e[n.argmax()] + e[n.argmax() + 1]) / 2
        a = np.maximum(a, np.clip((0.7 - away(hue, own)) / 0.2, 0, 1) * np.clip((sat - 0.08) / 0.05, 0, 1) * np.clip((mx - 0.1) / 0.08, 0, 1))
    if not pale and a.any() and abs(float(np.median(hue[a > 0.8]))) < 0.15:  # a red paint: an orange turn signal is none of it
        a = a * np.clip((0.32 - hue) / 0.08, 0, 1)
    a = np.where(np.asarray(off) > 0, 0, a)
    a = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)), np.float64) / 255  # (specks)
    if knee and low and not pale:  # round a motorbike's engine paint lies in panels: where most of the metal near by is bare, it is a reflection
        c, area, uv = (np.concatenate(q) for q in zip(*low))
        t = np.minimum((uv.mean(1) % 1 * [w, h]).astype(int), [w - 1, h - 1])
        cell, sums = np.round((c - c.min(0)) / 0.04).astype(int) + 1, []
        for q in (area, area * a[t[:, 1], t[:, 0]]):
            g = np.zeros(cell.max(0) + 2)
            np.add.at(g, tuple(cell.T), q)
            sums.append(sum(np.roll(g, (i, j, k), (0, 1, 2)) for i in (-1, 0, 1) for j in (-1, 0, 1) for k in (-1, 0, 1))[tuple(cell.T)])
        bare = Image.new("L", (w, h))
        f = ImageDraw.Draw(bare)
        for q in uv[sums[1] < 0.5 * sums[0]]:
            f.polygon([(u * w, v * h) for u, v in q], 255)
        a = np.where(np.asarray(bare) > 0, 0, a)
    k = (a > 0.8) & worn
    base = np.percentile(rgb[k], 75, 0) if k.any() else None  # (a lit panel's: a new paint is as bright there, and white does not burn out)
    return a, base, float((a[worn] > 0.5).mean())


def webp(im, **k):
    f = io.BytesIO()
    im.save(f, "WEBP", method=6, **k)
    return f.getvalue()


LIVERY = {"truck_hino_garbage", "truck_sinotruk_mixer", "truck_hyundai_crane", "car_vinfast_limo_green", "car_vinfast_minio_green", "car_ford_transit_ambulance"}
UNSURE = {"car_uaz_hunter", "car_peugeot_407"}  # by eye: its canvas top would be painted too; a grey that breaks up into patches
HEX = {"trắng": "#f4f3ee", "đen": "#1d2026", "bạc": "#c2c8cf", "xám": "#4b515c", "đỏ": "#b82424", "cam": "#d86828", "vàng": "#e8c42a", "nâu": "#5c4a3e",
       "xanh dương": "#26589c", "xanh lá": "#2d6a4e", "hồng": "#e39ca6", "tím": "#584c72", "kem": "#e8dfc6"}


def rgb(h):
    return [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]


def word(h):
    """The Vietnamese colour word of a hex colour."""
    t, s, v = colorsys.rgb_to_hsv(*rgb(h))
    t *= 360
    if v < 0.24:
        return "đen"
    if s < 0.13:
        return "trắng" if v > 0.88 else "bạc" if v > 0.6 else "xám"
    if s < 0.3 and v < 0.5 or s < 0.2 and v < 0.88:
        return "xám"
    if s < 0.3 and 25 < t < 75:
        return "kem"
    if t < 12 or t >= 340:
        return "hồng" if s < 0.5 and v > 0.7 else "đỏ"
    if t < 75:
        return "nâu" if v < 0.55 else "cam" if t < 36 else "vàng"
    return "xanh lá" if t < 168 else "xanh dương" if t < 255 else "tím"


def white(spec):
    """Whether it was photographed in white: told from its trim by being bright and grey (the glass, the lamps and the wheels are parts of their own)."""
    return word(spec["colors"][0]) == "trắng"


def coloured(spec):
    """Whether the model's own paint is clearly a colour (grey and black cannot be told from its trim)."""
    r = [x ** 2.2 for x in rgb(spec["colors"][0])]
    s = (max(r) - min(r)) / max(max(r), 0.001)
    return s >= 0.2 and not (max(r) < 0.08 and s < 0.6)


def colours(spec, source):
    """(the model's own colour first, then the others it was sold in; the page that says so or "inferred")."""
    own, listed = spec["colors"][0].lower(), [p["hex"].lower() for p in spec["paints"]]
    if source:
        said = {next((w for w in HEX if x.startswith(w)), "") for x in source["colours"]} - {""}
        blue = {"xanh dương", "xanh lá"} if "xanh" in source["colours"] else set()  # (the page does not say which)
        listed = [h for h in listed if word(h) in said | blue]
        listed += [HEX[w] for w in HEX if w in said and w not in {word(h) for h in [own, *listed]}]
    return [own, *(h for h in dict.fromkeys(listed) if h != own)], source["url"] if source else "inferred"


def main():
    out, ids = GAME / "paint", sys.argv[1:]
    out.mkdir(parents=True, exist_ok=True)
    man, sources = json.loads((GAME / "manifest.json").read_text())["vehicles"], json.loads((Path(__file__).parent / "paint_sources.json").read_text())
    f = out / "paint.json"
    rows = json.loads(f.read_text()) if ids and f.exists() else {}
    for v in ids or [k for k, s in man.items() if (coloured(s) or white(s) and s["category"] != "truck") and s["category"] != "bus" and k not in LIVERY | UNSURE]:
        m, (c, src) = Model(GAME / f"veh-{v}.glb.gz"), colours(man[v], sources.get(v))
        row = {"colours": c, "source": src}
        if m.img is not None:  # (else built in one colour: the game paints its vertices, no picture to mask)
            a, base, share = mask(m, man[v])
            if base is None or share < (0.2 if man[v]["category"] == "car" else 0.1):  # (nearly grey: left as it is)
                print(v, "no paint found")
                continue
            g = Image.fromarray((a * 255 + 0.5).astype(np.uint8))
            (out / f"{v}.webp").write_bytes(webp(g.resize((SIZE, SIZE), Image.BOX), quality=70))
            row |= {"base": [round(float(x), 4) for x in base], "share": round(share, 3)}
        rows[v] = row
        print(v, row, flush=True)
    f.write_text("{\n" + ",\n".join(f' "{k}": ' + json.dumps(r) for k, r in sorted(rows.items())) + "\n}\n")


if __name__ == "__main__":
    main()
