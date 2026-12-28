"""Proof picture out of the data alone: the street from above and both rows of houses, solid = seen on photos, dashed = guessed. No photo in it."""
from html import escape

COL = dict(trees="#3f7a4f", lamps="#d9a030", signs="#b0282c", covers="#555", furniture="#6a4c93")


def plan(D, px=8):
    L = D["length"]
    K = sorted(D["kerbs"], key=lambda k: k["a0"])
    x = lambda a: round(20 + a * px, 1)
    top = 40 + 18 * px
    y = lambda o: round(top - o * px, 1)
    S = []
    line = lambda x0, y0, x1, y1, c, w=1, g=False: S.append(f'<line x1="{x0}" y1="{y0}" x2="{x1}" y2="{y1}" stroke="{c}" stroke-width="{w}"' + (' stroke-dasharray="4 3"' if g else "") + "/>")
    text = lambda x0, y0, t, s=10: S.append(f'<text x="{x0}" y="{y0}" font-size="{s}" font-family="sans-serif">{escape(str(t)[:60])}</text>')
    for k in K:
        for s in ("left", "right"):
            line(x(k["a0"]), y(k[s]), x(k["a1"]), y(k[s]), "#333", 2)
    for b in D.get("bays", []):
        line(x(b["a"]), y(b["o0"]), x(b["a"]), y(b["o1"]), "#888", 1, b.get("src") == "inferred" or b.get("infer"))
    for f in D["fronts"]:
        s = 1 if f["side"] == "left" else -1
        o = f.get("o", 0)
        y0 = min(y(o), y(o + s * 5))
        S.append(f'<rect x="{x(f["a0"])}" y="{y0}" width="{round(max(0, f["a1"] - f["a0"]) * px, 1)}" height="{5 * px}" fill="#e9e2d3" stroke="#333"' + (' stroke-dasharray="4 3"' if f.get("src") == "inferred" else "") + "/>")
        text(x(f["a0"]) + 2, y0 + 12, f"{f.get('top') or 0:.0f} m", 9)
    for k, c in COL.items():
        for t in D.get(k, []):
            if "a" in t and "o" in t:
                S.append(f'<circle cx="{x(t["a"])}" cy="{y(t["o"])}" r="{4 if k == "trees" else 3}" fill="{"none" if t.get("src") == "inferred" else c}" stroke="{c}"/>')
    base = top + 18 * px + 40
    for s in ("left", "right"):  # the rows of houses, 1 m = 3 px upwards, at most 40 m
        base += 130
        line(x(0), base, x(L), base, "#333", 2)
        text(x(0), base + 14, f"{s} side, heights in metres")
        for f in D["fronts"]:
            if f["side"] == s:
                h = min(40, f.get("top") or 4) * 3
                S.append(f'<rect x="{x(f["a0"])}" y="{round(base - h, 1)}" width="{round(max(0, f["a1"] - f["a0"]) * px, 1)}" height="{round(h, 1)}" fill="#f4f1ea" stroke="#333"/>')
                for i, q in enumerate(f.get("shops", [])[:3]):
                    text(x(f["a0"]) + 2, round(base - h + 11 + i * 10, 1), (q.get("sign") or {}).get("text", ""), 8)
    for i, (k, c) in enumerate(COL.items()):
        S.append(f'<circle cx="{30 + i * 90}" cy="14" r="4" fill="{c}"/>')
        text(38 + i * 90, 18, k)
    text(30 + len(COL) * 90, 18, f"{D['name']}, {L:.0f} m, guessed share {D.get('inferred', 0):.0%}")
    W, H = round(40 + L * px), base + 30
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {max(W, 760)} {H}">' + "\n".join(S) + "</svg>\n"
