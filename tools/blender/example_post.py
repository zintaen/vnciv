"""A worked example for BUILD (docs/agents/BUILD.md "Entities"): one small thing from its figures to its check. No Blender, no download.

    python3 tools/blender/example_post.py            writes data/interim/example/: post.glb, pieces/post.glb, post.svg (to look at)
    uv run python -m pipeline.model_standard --file data/interim/example/post.glb thing

The thing is a road's guide post (cọc tiêu). It is a practice piece: the game draws its guide posts from the same table, so
nothing here goes into the game or into a pull request. --wrong makes it 10 % too tall, to see the check say no."""
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).parent))
from glb import read_glb, write_glb  # noqa: E402

OUT = ROOT / "data/interim/example"

# 1. Figures first, each with where it is from. None is typed from memory.
SIGNS = json.loads((ROOT / "web/data/signs/qcvn41.json").read_text(encoding="utf-8"))
CT = SIGNS["signs"]["CT"]
W, H = CT["w"] / 100, CT["h"] / 100  # m
RED = H * CT["head"][0]  # the red top
DENSITY = json.loads((ROOT / "web/data/game/physics.json").read_text(encoding="utf-8"))["materials"]["concrete"]["density"]["v"]
SRC = f"{SIGNS['source']['edition']}, trang {CT['page'][1]}: {CT['note']}"
WHITE, REDC, GREY = (.9, .9, .88, 1), (.72, .05, .05, 1), (.55, .54, .52, 1)


def block(name, y0, y1, colour, skip=()):
    """A block W by W from y0 to y1. skip: faces nobody can see. Every corner says its colour, and how rough and how metallic it is (_RM)."""
    h, loops, tris = W / 2, [], []
    faces = {"+x": ((h, y0, h), (h, y0, -h), (h, y1, -h), (h, y1, h)), "-x": ((-h, y0, -h), (-h, y0, h), (-h, y1, h), (-h, y1, -h)),
             "+z": ((-h, y0, h), (h, y0, h), (h, y1, h), (-h, y1, h)), "-z": ((h, y0, -h), (-h, y0, -h), (-h, y1, -h), (h, y1, -h)),
             "+y": ((-h, y1, h), (h, y1, h), (h, y1, -h), (-h, y1, -h)), "-y": ((-h, y0, -h), (h, y0, -h), (h, y0, h), (-h, y0, h))}
    for f, q in faces.items():
        if f not in skip:
            n = tuple((1 if f[0] == "+" else -1) * (f[1] == c) for c in "xyz")
            i = len(loops)
            loops += [(p, n, colour) for p in q]
            tris += [(i, i + 1, i + 2), (i, i + 2, i + 3)]
    return dict(name=name, loops=loops, tris=tris, rm=[(.85, 0)] * len(loops))


def save(path, records, extras, top=None, empty=()):
    """extras: one dict a record. top: what the whole model says about itself; empty: nodes without a shape (where it is solid)."""
    path.parent.mkdir(parents=True, exist_ok=True)
    j, body = read_glb(write_glb(records, path))
    for n, x in zip(j["nodes"], extras):
        n["extras"] = x
    if top is not None:
        j["nodes"] += [*empty, dict(name=path.stem, children=list(range(len(records) + len(empty))), extras=top)]
        j["scenes"][0]["nodes"] = [len(j["nodes"]) - 1]
    s = json.dumps(j, ensure_ascii=False, separators=(",", ":")).encode()
    s += b" " * (-len(s) % 4)
    path.write_bytes(struct.pack("<IIIII", 0x46546C67, 2, 28 + len(s) + len(body), len(s), 0x4E4F534A) + s + struct.pack("<II", len(body), 0x004E4942) + body)


def picture(path, records):
    """The model from the front and from above at a slant, drawn from its own triangles, 1 m = 400 dots."""
    L = []
    for x0, view in ((90, lambda p: (p[0], p[1], p[2])), (260, lambda p: (.8 * p[0] + .6 * p[2], .9 * p[1] - .3 * (.8 * p[2] - .6 * p[0]), .8 * p[2] - .6 * p[0] + .3 * p[1]))):
        T = []
        for r in records:
            for t in r["tris"]:
                P = [view(r["loops"][i][0]) for i in t]
                (ax, ay, _), (bx, by, _), (cx, cy, _) = P
                if (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 1e-9:  # (turned to the eye)
                    n, c = r["loops"][t[0]][1], r["loops"][t[0]][2]
                    T.append((sum(p[2] for p in P), P, tuple(round(255 * v * (.72 + .1 * n[0] + .18 * n[1] + .1 * n[2])) for v in c[:3])))
        for _, P, c in sorted(T, key=lambda t: t[0]):
            L.append(f'<polygon points="{" ".join(f"{x0 + 400 * p[0]:.1f},{340 - 400 * p[1]:.1f}" for p in P)}" fill="rgb{c}" stroke="rgb{c}"/>')
    top = max(l[0][1] for r in records for l in r["loops"])
    path.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" width="380" height="380"><rect width="380" height="380" fill="#cfd8dc"/><path d="M0 340H380" stroke="#555"/>{"".join(L)}'
                    f'<text x="20" y="365" font-family="sans-serif" font-size="13">{W * 100:.0f} x {W * 100:.0f} cm, {top * 100:.0f} cm</text></svg>\n', encoding="utf-8")


def main(a):
    k = 1.1 if "--wrong" in a else 1
    h, red = H * k, (H - RED) * k
    # 2. and 3. Structure and shape: every part has a name; it stands on 0; the faces between the two parts are left out.
    R = [block("body", 0, red, WHITE, ("+y", "-y")), block("head", red, h, REDC, ("-y",))]
    # 6. Weight from size and material; the shape it is bumped into; the pieces it breaks into, which weigh as much as the whole.
    kg = lambda y0, y1: round(W * W * (y1 - y0) * DENSITY, 2)  # noqa: E731
    cuts = [0, red * .45, red, h]
    P = [block(f"piece_{i}", y0, y1, REDC if i == 2 else WHITE) for i, (y0, y1) in enumerate(zip(cuts, cuts[1:]))]
    save(OUT / "pieces/post.glb", P, [dict(piece=i, part=("body", "body", "head")[i], kg=kg(y0, y1)) for i, (y0, y1) in enumerate(zip(cuts, cuts[1:]))])
    top = dict(ref=[dict(photo=f"{SIGNS['source']['edition']}, trang {CT['page'][2]} (hình vẽ)", date=SIGNS["source"]["in_force"])],
               measured=dict(size=[W, H, W], src=SRC), made=dict(by="recipe", licence="MIT", link="LICENSE"),
               kg=kg(0, h), d=W, material="concrete", note="Vật liệu bê tông là giả định: bảng không ghi.", pieces="pieces/post.glb")
    save(OUT / "post.glb", R, [dict(part="body"), dict(part="head")], top,
         [dict(name="solid", translation=[0, h / 2, 0], extras=dict(collide="box", half=[W / 2, h / 2, W / 2]))])
    picture(OUT / "post.svg", R)
    print(f"{SRC}\n{sum(len(r['tris']) for r in R)} tam giác, {top['kg']} kg\nMở {OUT}/post.svg mà xem, rồi gõ:\n  uv run python -m pipeline.model_standard --file data/interim/example/post.glb thing")


if __name__ == "__main__":
    main(sys.argv[1:])
