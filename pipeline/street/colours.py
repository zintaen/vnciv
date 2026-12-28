"""One way from a photo's pixels to surface colours, and the ranges they must lie in (docs/STREET_COLOURS.md). Standard library only.
The street's data keeps every colour as read; `colours.photos` holds a gain per photo; `balanced(D)` multiplies. python3 -m pipeline.street.colours"""
import copy
import json
import math
import re
from pathlib import Path
from statistics import median

T = json.loads((Path(__file__).parent / "colours.json").read_text())
WAY = "balanced-1"
HEX = re.compile(r"#[0-9a-f]{6}")
FLAT = {"paving", "marks", "centre", "covers", "ramps", "patches", "earth", "zebra", "tactile", "road_col", "foot_col", "kerb_col"}  # what lies like the grey thing it was balanced by; all else stands
GROUND = {"asphalt": "asphalt", "setts": "setts", "cobbles": "setts", "concrete": "concrete"}  # `paving` by its kind; every other kind is blocks or tiles


def lin(rgb):
    return [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in (x / 255 for x in rgb)]


def rgb(h):
    return [int(h[i:i + 2], 16) for i in (1, 3, 5)]


def lch(h):
    """-> (L, C): CIE lightness and strength of colour."""
    r, g, b = lin(rgb(h))
    x, y, z = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505, 0.2126 * r + 0.7152 * g + 0.0722 * b, (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089
    x, y, z = (t ** (1 / 3) if t > 0.008856 else 7.787 * t + 16 / 116 for t in (x, y, z))
    return 116 * y - 16, math.hypot(500 * (x - y), 200 * (y - z))


def gain(known):
    """known = [("asphalt" | "marking" | "concrete", (r, g, b)), ...]: median pixels of grey things in ONE photo, in the same light (sun or shade)
    as the surfaces read from it. ("overcast", rgb), a closed sky, gives the colour cast only. -> [r, g, b] on linear light; ValueError when it cannot be right."""
    seen = [(k, lin(c)) for k, c in known]
    if not seen or min(min(c) for _, c in seen) <= 0:
        raise ValueError("no usable grey thing")
    lum = lambda c: 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    cast = [math.exp(sum(math.log(lum(c) / c[i]) for _, c in seen) / len(seen)) for i in range(3)]
    if max(cast) / min(cast) > T["cast_max"]:
        raise ValueError("the grey thing is not grey (cast %.2f)" % (max(cast) / min(cast)))
    sized = [math.log(T["known"][k] / lum(c)) for k, c in seen if k != "overcast"]
    if not sized:
        raise ValueError("a sky alone does not tell how bright the photo is")
    k = math.exp(sum(sized) / len(sized))
    if not T["gain"][0] <= k <= T["gain"][1]:
        raise ValueError("the photo would have to be made %.2f times as bright" % k)
    return [round(k * c, 3) for c in cast]


def balance(c, g):
    """(r, g, b) or "#rrggbb" as read, a photo's gain -> the surface's "#rrggbb" (no wall sends back more than 83 %)."""
    q = [min(T["white"], v * k) for v, k in zip(lin(rgb(c) if isinstance(c, str) else c), g)]
    return "#%02x%02x%02x" % tuple(round(255 * (v * 12.92 if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055)) for v in q)


def material(path, o):
    """The range a colour belongs to: what its thing says it is made of, else what the field is for."""
    key = path[-1]
    if key in ("ink", "ink2") or "art" in path or "lines" in path or "tags" in path or "boards" in path:
        return "print"
    if "paving" in path:
        return GROUND.get(o.get("t"), "blocks")
    if key == "road_col":
        return "asphalt"
    if "marks" in path or "centre" in path:
        return "marking"
    if "plant" in path or "trees" in path:
        return "leaf"
    if "sign" in path or "blade" in path or "signs" in path:
        return "print"
    if o.get("mat") in T["ranges"] and key in ("col", "wall", "base"):  # (a brick front's frames are not brick)
        return o["mat"]
    if key == "wall":
        return "render"
    return "plastic"  # paint, plastic and cloth of any colour


def colours(D):
    """Every colour that is not a light: (holder, key, path, the thing it belongs to, its photo or None)."""
    def walk(v, path, o, photo):
        items = v.items() if isinstance(v, dict) else enumerate(v)
        if isinstance(v, dict):
            r = v.get("sized") or v  # (seen again on a newer photo: its colour is still the older one's)
            photo = r["photo"] if isinstance(r.get("photo"), str) else photo
            if v.get("src") == "inferred" and "photo" not in v:
                return
            o = v if "t" in v or "mat" in v or "src" in v else o
        for k, x in items:
            p = path if isinstance(k, int) else (*path, k)
            if isinstance(k, str) and (k.startswith("light") or k == "colours"):
                continue
            if isinstance(x, str) and HEX.fullmatch(x):
                yield v, k, p, o, photo
            elif isinstance(x, (dict, list)):
                yield from walk(x, p, o, photo)
    yield from walk(D, (), {}, None)


def balanced(D):
    """A copy of the street with every colour multiplied by its photo's gain (`photos["all"]` where a colour names no photo), upright things also by
    what a wall gets less of the light than the road. Never twice."""
    D = copy.deepcopy(D)
    c = D.get("colours") or {}
    if not c.get("done"):
        P = c.get("photos") or {}
        for v, k, path, _, photo in list(colours(D)):
            g = P.get(photo or "all")
            if g:
                v[k] = balance(v[k], [x * (1 if FLAT & set(path) else T["upright"]) for x in g["gain"]])
        D["colours"] = {"way": c.get("way"), "done": True}
    return D


def check(D):
    """One sentence for each fault, empty = passes."""
    c, out = D.get("colours") or {}, []
    if c.get("way") != WAY:
        return ["colours are not balanced yet (docs/STREET_COLOURS.md)"]
    if not c.get("done"):
        P = c.get("photos") or {}
        for name, p in P.items():
            g = p.get("gain") if isinstance(p, dict) else None
            ok = isinstance(g, list) and len(g) == 3 and all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and x > 0 for x in g)
            if not ok or max(g) / min(g) > T["cast_max"] or not T["gain"][0] / 1.5 <= g[1] <= T["gain"][1] * 1.5:
                return [f"photo {name}: its gain {g} is not possible"]
            if not p.get("by"):
                out.append(f"photo {name}: nothing says what it was balanced by")
        out += [f"photo {x}: colours were read from it, but it has no gain" for x in sorted({q or "(none named)" for *_, q in colours(D) if (q or "all") not in P})]
    B = balanced(D)
    for v, k, path, o, _ in colours(B):
        m = material(path, o)
        lo, hi, most = T["ranges"][m]
        L, C = lch(v[k])
        if not lo - 0.5 <= L <= hi + 0.5 or C > most + 0.5:
            at = f" at {o['a0'] if 'a0' in o else o.get('a')} m" if "a0" in o or "a" in o else ""
            out.append(f"{'.'.join(path)}{at}: {v[k]} is outside {m} (lightness {L:.0f} of {lo}-{hi}, colour {C:.0f} of at most {most})")
    out += [f"{'.'.join(p)}: a street gives no strength of light; the game does" for p in strengths(D)]
    return out


def strengths(D, path=()):
    for k, x in D.items() if isinstance(D, dict) else enumerate(D):
        p = path if isinstance(k, int) else (*path, k)
        if k in ("lm", "cd", "lux", "nits", "glow", "exposure", "emissive", "fog", "gain") and path[:1] != ("colours",):
            yield p
        elif k == "kelvin" and not T["lamp_k"][0] <= x <= T["lamp_k"][1]:
            yield p
        elif isinstance(x, (dict, list)):
            yield from strengths(x, p)


def tones(D):
    """The street's middle road and wall: {"asphalt": (L, C), "wall": (L, C)}."""
    B, got = balanced(D), {"asphalt": [], "wall": []}
    for v, k, path, o, _ in colours(B):
        m = material(path, o)
        if m == "asphalt":
            got["asphalt"].append(lch(v[k]))
        elif path[-2:] == ("col", "wall"):
            got["wall"].append(lch(v[k]))
    return {k: (median(x[0] for x in v), median(x[1] for x in v)) for k, v in got.items() if v}


def metres(p, q):
    return math.hypot((p[0] - q[0]) * 111320 * math.cos(math.radians(p[1])), (p[1] - q[1]) * 110570)


def seams(streets, near=40):
    """Streets that touch must not jump in tone where they meet."""
    out, S = [], sorted(streets.items())
    for i, (a, A) in enumerate(S):
        for b, B in S[i + 1:]:
            if min((metres(p, q) for p in A["axis"] for q in (B["axis"][0], B["axis"][-1])), default=1e9) > near and min((metres(p, q) for p in B["axis"] for q in (A["axis"][0], A["axis"][-1])), default=1e9) > near:
                continue
            s, t = tones(A), tones(B)
            for k, (dl, dc) in T["seam"].items():
                if k in s and k in t and (abs(s[k][0] - t[k][0]) > dl or abs(s[k][1] - t[k][1]) > dc):
                    out.append(f"{a} and {b}: {k} jumps where they meet (lightness {s[k][0]:.0f} to {t[k][0]:.0f}, colour {s[k][1]:.0f} to {t[k][1]:.0f})")
    return out


def demo():
    road = balance((255 * 0.3835,) * 3, [1, 1, 1])  # 0.12 on linear light
    assert abs(lch(road)[0] - 41.2) < 1, lch(road)
    # one wall seen by two cameras, one of them warm and too bright: the same surface colour comes out
    wall, seen = (0.5, 0.42, 0.3), []
    for g in ((1.0, 1.0, 1.0), (1.7, 1.4, 1.1)):
        px = lambda c: tuple(rgb(balance((255,) * 3, [min(1, a * b) for a, b in zip(c, g)])))
        seen.append(rgb(balance(px(wall), gain([("asphalt", px((0.12,) * 3))]))))
    assert max(abs(a - b) for a, b in zip(*seen)) <= 6, seen
    D = {"axis": [[106.7, 10.77], [106.702, 10.77]], "colours": {"way": WAY, "photos": {"1": {"gain": [2, 2, 2], "by": ["asphalt"]}}},
         "paving": [{"t": "asphalt", "photo": "1", "col": "#454545"}], "fronts": [{"photo": "1", "a0": 3, "col": {"wall": "#6a6458"}}]}
    assert check(D) == [] and D["paving"][0]["col"] == "#454545" and balanced(balanced(D)) == balanced(D), check(D)
    for bad in ({"colours": {}}, {"paving": [{"t": "asphalt", "photo": "1", "col": "#a0a0a0"}]}, {"fronts": [{"photo": "2", "col": {"wall": "#8a8478"}}]}, {"fronts": [{"photo": "1", "lm": 900}]}):
        assert len(check({**D, **bad})) == 1, (bad, check({**D, **bad}))
    E_ = {**D, "paving": [{"t": "asphalt", "photo": "1", "col": "#303030"}]}
    assert seams({"a": D, "b": D}) == [] and len(seams({"a": D, "b": E_})) == 1
    for bad in ([("overcast", (200, 200, 200))], [("asphalt", (90, 160, 60))], []):
        try:
            gain(bad)
        except ValueError:
            continue
        raise AssertionError(bad)


if __name__ == "__main__":
    demo()
    print("colours ok")
