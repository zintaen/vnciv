#!/usr/bin/env python3
"""Every road sign's face against the drawing of appendix M of QCVN 41:2024/BGTVT (data/signs/qcvn41.json, faces-*.json.gz).

    uv run --no-project --with playwright==1.66.0 --with opencv-python-headless --with numpy \\
        python tools/signs41/check.py PAGES http://127.0.0.1:8765

PAGES: r001.png … r425.png, the gazette's pages at 300 dpi, and ocr.tsv (page x0 y0 x1 y1 text). For each code: the heading printed over
the drawing (a swap of two sheets or two faces shows), how much of the plate differs from the drawing (outline tolerance 1/6 z, greys as this
sheet prints them), and whether another face fits the drawing better. Writes checked.json; tests/test_signs.py holds it against the faces."""
import base64, difflib, gzip, hashlib, json, re, sys
from pathlib import Path

HERE = Path(__file__).parent
DATA = HERE.parents[1] / "web/data/signs"
K = 30  # px a z
INK = {"white": (255, 255, 255), "black": (17, 17, 17), "red": (46, 16, 200), "blue": (165, 82, 0), "yellow": (0, 210, 255), "orange": (29, 138, 240), "dark": (91, 43, 11), "green": (75, 154, 26)}  # BGR


def load():
    signs = json.loads((DATA / "qcvn41.json").read_text())["signs"]
    faces = {}
    for f in sorted(DATA.glob("faces-*.json.gz")):
        faces.update(json.loads(gzip.decompress(f.read_bytes())))
    return signs, faces


def stamp(sign, face):
    """What the check has seen: a changed face or size has to be checked again."""
    return hashlib.sha1(json.dumps([sign["shape"], sign["w"], sign["h"], face], sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:12]


def heading(text, code):
    """Does the printed heading (read by machine: I. comes out as 1., l, L) name this code?"""
    plain = lambda s: re.sub(r"[\s:.,]", "", s).replace("I", "1").replace("l", "1").replace("L", "1").lower()
    m = re.search(r"s.{1,2}\s*((?:[A-Z1Il]{1,2}\s*[.,]?\s*)?[A-Z]?,?\s*\d[\w.,]*)", text)
    if not m:
        return None
    a, b = plain(m[1]), plain(code)
    return a == b or difflib.SequenceMatcher(None, a, b).ratio() > 0.85 and re.sub(r"\D", "", a) == re.sub(r"\D", "", b) and a[-1:] == b[-1:]


def render(url, codes):
    import cv2
    import numpy as np
    from playwright.sync_api import sync_playwright
    out = {}
    with sync_playwright() as p:
        b = p.chromium.launch()
        t = b.new_context(bypass_csp=True).new_page()
        t.goto(url + "/data/signs/counts.json")
        t.evaluate("async c=>{const T=window.T=await import('/js/core/signs.js');T.configure({base:location.origin+'/'});await T.loadSigns();await T.loadFaces(c)}", codes)
        for c in codes:
            u = t.evaluate("([c,k])=>{const s=T.signOf(c);return T.signCanvas(c,Math.round(k*Math.max(s.w,s.h)))?.toDataURL()}", [c, K])
            out[c] = cv2.imdecode(np.frombuffer(base64.b64decode(u.split(",")[1]), np.uint8), -1)
        b.close()
    return out


def main(pages, url):
    import cv2
    import numpy as np
    pages, (signs, faces) = Path(pages), load()
    sheets, ocr = json.loads((HERE / "sheets.json").read_text()), {}  # (a face without a sheet: composed from printed measures, compared by eye)
    for line in (pages / "ocr.tsv").read_text().splitlines():
        n, x0, y0, x1, y1, t = line.split("\t")
        ocr.setdefault(int(n[1:4]), []).append((int(x0), int(y0), int(x1), int(y1), t))
    pics, P, names = render(url, [c for c in faces if c in sheets]), np.array(list(INK.values())), list(INK)
    sq = lambda n: np.ones((n, n), np.uint8)
    disc = lambda r: cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))

    def sheet(c):
        page, (x, y, w, h), (a, b, k, l), _ = sheets[c]
        g = cv2.imread(str(pages / f"r{page:03}.png"), 0)
        x, y, w, h = [int(round(v)) for v in (x + a * w, y + b * h, w * (1 + k), h * (1 + l))]
        s = signs[c]
        return cv2.resize(g[y:y + h, x:x + w], (int(round(s["w"] * K)), int(round(s["h"] * K))), interpolation=cv2.INTER_AREA)

    seen = {}

    def ink(c, shape, er):
        if (c, shape, er) not in seen:
            a = cv2.resize(pics[c][..., :3], shape[::-1], interpolation=cv2.INTER_AREA).astype(int)
            al = cv2.erode((cv2.resize((pics[c][..., 3] > 128).astype(np.uint8), shape[::-1]) > 0).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3)), iterations=er, borderValue=0) > 0
            seen[c, shape, er] = ((a[:, :, None] - P) ** 2).sum(-1).argmin(-1).astype(np.uint8), al
        return seen[c, shape, er]

    def greys(m, k, al):
        out = {}
        for i in np.unique(k[al]):
            s = al & (k == i)
            t = cv2.erode(s.astype(np.uint8), sq(3)) > 0
            if s.sum() > 30:
                out[i] = np.median(m[t] if t.sum() > 30 else m[s])
        return out

    def differ(m, c, o, er, tol, own):
        k, al = ink(c, m.shape, er)
        m = cv2.medianBlur(m, 7 if o > 3 else 3)
        pal, e = greys(m, *ink(own, m.shape, er)), np.full(m.shape, 255, np.uint8)
        for i in np.unique(k[al]):
            s = al & (k == i)
            e[s] = pal[i] if i in pal else 20 if names[i] == "black" else np.median(m[s])
        off = lambda x, y: (x.astype(int) < cv2.erode(y, disc(tol)).astype(int) - 45) | (x.astype(int) > cv2.dilate(y, disc(tol)).astype(int) + 45)
        d = cv2.morphologyEx(((off(e, m) | off(m, e)) & al).astype(np.uint8), cv2.MORPH_OPEN, sq(o))
        return round(float(100 * d.sum() / max(al.sum(), 1)), 2)

    out = {}
    for c in faces:
        if c not in sheets:
            out[c] = {"face": stamp(signs[c], faces[c]), "sheet": None}
            continue
        page, box = sheets[c][:2]
        over = [o for o in ocr[page] if re.search(r"Bi.{1,3}\s*s.{1,2}\b", o[4]) and o[1] < box[1] + box[3] * 0.3]
        text = max(over, key=lambda o: o[1])[4] if over else ""
        m = sheet(c)
        small = cv2.resize(m, None, fx=1 / 3, fy=1 / 3, interpolation=cv2.INTER_AREA)
        s = signs[c]
        like = [q for q in pics if signs[q]["shape"] == s["shape"] and abs(signs[q]["w"] / signs[q]["h"] / (s["w"] / s["h"]) - 1) < 0.06]
        fit = {q: differ(small, q, 2, 2, 2, c) for q in like}
        out[c] = {"face": stamp(s, faces[c]), "sheet": page, "heading": heading(text, c), "read": text[:60], "off": differ(m, c, 7, 12, 5, c), "closer": sorted((q for q in fit if q != c and fit[q] <= fit[c]), key=fit.get)[:6]}
    (HERE / "checked.json").write_text("{\n" + ",\n".join(f"{json.dumps(c)}: {json.dumps(v, ensure_ascii=False)}" for c, v in out.items()) + "\n}\n")
    print(len(out), "faces;", "heading not read as the code:", [c for c, v in out.items() if v.get("heading") is False], "none read:", [c for c, v in out.items() if v["sheet"] and v["heading"] is None])
    print("another fits as well:", {c: v["closer"] for c, v in out.items() if v.get("closer")})
    print("most off:", sorted(((v["off"], c) for c, v in out.items() if v["sheet"]), reverse=True)[:25])


if __name__ == "__main__":
    main(*sys.argv[1:3])
