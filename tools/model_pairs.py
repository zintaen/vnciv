"""Before and after of a model built anew: the model in the game beside the new one, for the person who decides which of the two is kept.

    uv run --with playwright==1.65.2 --with pillow python tools/model_pairs.py KEY NEW.glb OUT

KEY and NEW.glb as in pipeline/model_compare.py (what that says goes above the pictures if its figures.json lies beside NEW.glb). Both are drawn by the asset manager's
viewer, from the file as it is, with one camera and one light: five sides near by day, two by night, one far off, there each with its coarsest far copy, and the parked copy near by from its four corners, if the game has one.
Left the old one, right the new one. Then both outlines on top of each other, from the side and from the front, with the difference in centimetres; and the links to the real
photos their files name (`ref`), since old and new can be equally wrong. OUT/index.html shows all."""
import base64
import gzip
import html
import io
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
from pipeline import model_compare, rights  # noqa: E402
from pipeline import model_standard as ms  # noqa: E402
from regress import own_base  # noqa: E402
from street_pictures import pair  # noqa: E402

PI = 3.14159
# name: (turn, how much of the picture it takes, light)
VIEWS = {"front corner": (.62, .95, "day"), "side": (PI / 2, .95, "day"), "front": (0, .8, "day"), "back corner": (PI + .62, .95, "day"), "other side": (-PI / 2, .95, "day"),
         "front corner, night": (.62, .95, "night"), "back corner, night": (PI + .62, .95, "night"), "far": (.62, .3, "day"),
         **{f"parked, {k}": (t, .95, "day") for k, t in (("front left", .62), ("front right", -.62), ("back left", PI - .62), ("back right", PI + .62))}}
OPEN = """async () => { const { createViewer } = await import('/dev/assets_viewer.js'), V = window.V = createViewer(); V.cv3.style.cssText = 'width:960px;height:640px;display:block'; document.body.append(V.cv3); V.plainGround(true);
  window.M = {}; window.load = async (k, b64, node) => { const b = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), s = await V.parseUploadedGlb(new File([b], k + '.glb'));
    if (node) { let n = null; s.scene.traverse((o) => { if (!n && (o.name === node || o.userData?.name === node)) n = o; }); if (!n) throw new Error(`${k}: no ${node} in the file`); s.scene = n; }
    M[k] = s; };
  const T = await import('/js/vendor/three/three.module.js'), box = window.box = new T.Box3();
  window.meet = (k) => { const { size, min } = V.showStagedUpload(M[k], {}, 0, false), m = new T.Vector3(...min); box.union(new T.Box3(m, m.clone().add(new T.Vector3(...size)))); };
  window.see = async (k, [yaw, fill, light]) => { V.showStagedUpload(M[k], {}, 0, false); V.setOption('showRuler', false); V.setOption('bgMode', 'light'); V.setOption('light', light); V.fit(box, fill, 1.5, yaw);
    for (let i = 0; i < 6; i++) await new Promise((ok) => requestAnimationFrame(ok)); };
  let R = null; window.black = (k, front, px) => { // its outline without perspective, px points a metre
    V.showStagedUpload(M[k], {}, 0, false); const o = M[k].scene, home = o.parent, S = new T.Scene(), c = box.getCenter(new T.Vector3()), s = box.getSize(new T.Vector3()), w = (front ? s.x : s.z) * 1.06, h = s.y * 1.06, far = s.length() + 1;
    S.background = new T.Color('#fff'); S.overrideMaterial = new T.MeshBasicMaterial({ color: '#000', side: T.DoubleSide }); R ||= new T.WebGLRenderer({ antialias: false }); R.setPixelRatio(1); R.setSize(Math.round(w * px), Math.round(h * px), false);
    const C = new T.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0, far * 2); C.position.copy(c); C.position[front ? 'z' : 'x'] += far; C.lookAt(c); S.add(o); R.render(S, C); const u = R.domElement.toDataURL('image/png'); home.add(o); return u; }; }"""


def outlines(a, b, px, f):
    """Both outlines in one picture -> (width and height of each, cm), how far the new one lies outside the old, and the old outside the new, cm"""
    from PIL import Image, ImageChops, ImageFilter
    A, B = (Image.open(io.BytesIO(x)).convert("L").point(lambda v: 255 if v < 128 else 0) for x in (a, b))
    O = Image.new("RGB", A.size, "white")
    for mask, colour in ((ImageChops.lighter(A, B), "#c9ccd1"), (ImageChops.subtract(A, B), "#c8102e"), (ImageChops.subtract(B, A), "#0b5cad")):
        O.paste(colour, (0, 0), mask)
    O.save(f)

    def out(x, y):  # how far y reaches out of x: x grows by a point until it holds all of y
        n = 0
        while x.getbbox() and ImageChops.subtract(y, x).getbbox():
            x, n = x.filter(ImageFilter.MaxFilter(3)), n + 1
        return n * 100 / px
    size = lambda m: tuple((q[i + 2] - q[i]) * 100 / px for i in (0, 1)) if (q := m.getbbox()) else (0, 0)  # noqa: E731
    return size(A), size(B), out(A, B), out(B, A)


def photos(f, node):
    """[(link or name, what is said of it)] of the real photos a model's file names"""
    top = next((n.get("extras") or {} for n, _ in ms.tree(ms.head(f), node)), {})
    R = [r for r in top.get("ref") or [] if isinstance(r, dict) and r.get("photo") and not ms.CLOSED.search(str(r["photo"]))] if isinstance(top.get("ref"), list) else []
    return [(str(r["photo"]), ", ".join(str(r[k]) for k in ("gen", "date") if r.get(k)) + (", " if r.get("gen") or r.get("date") else "") + "giấy phép: " + str(r.get("licence") or "chưa ghi")) for r in R]


def page(name, said, refs, L, R):
    E = lambda t: html.escape(rights.clean(t))  # noqa: E731
    link = lambda u: f'<a href="{html.escape(u)}" rel="noreferrer">{E(u)}</a>' if re.match(r"https://[^\s\"'<>]+$", u) else E(u)  # noqa: E731
    li = lambda x: "<ul>" + "".join(f"<li>{t}</li>" for t in x) + "</ul>"  # noqa: E731
    return ('<!doctype html><html lang="vi"><meta charset="utf-8"><title>Mẫu cũ và mẫu mới</title><style>body{font:16px sans-serif;margin:16px}img{width:100%}img.o{width:auto;max-width:100%}</style>'
            f"<h1>{E(name)}</h1><p>Trái: mẫu đang dùng. Phải: mẫu mới.</p>" + li(E(t) if ok else f"<b>{E(t)}</b>" for ok, t in sorted(said, key=lambda x: x[0]))
            + "<h2>Ảnh thật</h2>" + (li(f"{link(u)} ({E(t)}; {w})" for u, t, w in refs) if refs else "<p><b>Chưa có ảnh thật nào trong hồ sơ của cả hai mẫu.</b> Hình dưới chỉ nói mẫu mới khác mẫu cũ ở đâu, không nói mẫu nào giống ngoài đời.</p>")
            + "<h2>Đường viền chồng lên nhau</h2><p>Đỏ: chỉ mẫu cũ có. Xanh: chỉ mẫu mới có. Xám: cả hai.</p>" + "".join(f"<h3>{E(t)}</h3><img class=o src='{n}'>" for t, n in L)
            + "".join(f"<h2>{v}: {c:.0%}</h2><img loading=lazy src='{n}'>" for v, n, c in R))


def main(a):
    from playwright.sync_api import sync_playwright
    if len(a) != 3:
        print(__doc__)
        return 2
    key, f, out = a[0], Path(a[1]), Path(a[2])
    old = ms.models().get(key)
    if not old or not old["file"] or not old["file"].exists():
        print(f"{key}: not a model whose file is on this computer (python3 tools/store.py pull --web)")
        return 2
    raw = lambda p: base64.b64encode(gzip.decompress(b) if (b := Path(p).read_bytes())[:2] == b"\x1f\x8b" else b).decode()  # noqa: E731
    A, B = model_compare.copies(old), model_compare.copies(old, f)
    files = {"old": (old["file"], old["node"] if any(n.get("name") == old["node"] for n in ms.head(old["file"]).get("nodes", [])) else None), "new": (f, None)}  # and the coarsest copy of each (one level of a file: all at once would be two bodies in one place), and the parked one as near as one comes
    files |= {"old far": [files["old"], *A.values()][-1], "new far": [files["new"], *B.values()][-1]}
    if "parked-0" in A and "parked-0" in B:
        files |= {"old parked": A["parked-0"], "new parked": B["parked-0"]}
    F = f.with_name("figures.json")
    said = model_compare.compare(old, model_compare.new_one(old, f, F := json.loads(F.read_text(encoding="utf-8"))), F) if F.exists() else []
    out.mkdir(parents=True, exist_ok=True)
    base, L, R, bad = own_base("http://127.0.0.1:0/"), [], [], []
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--use-angle=metal"] if sys.platform == "darwin" else [])
        pg = b.new_page(viewport={"width": 960, "height": 640})
        pg.on("pageerror", lambda e: bad.append(str(e)))
        pg.route(f"{base}dev/pair.html", lambda r: r.fulfill(content_type="text/html", body='<!doctype html><html data-theme="light"><body style="margin:0">'))
        pg.goto(base + "dev/pair.html")
        pg.evaluate(OPEN)
        for k, (q, n) in files.items():
            pg.evaluate("([k, b, n]) => load(k, b, n)", [k, raw(q), n])
        pg.evaluate("() => { meet('old'); meet('new'); }")
        px = 900 / max(pg.evaluate("() => box.getSize(box.min.clone()).toArray()"))
        for v, front in (("side", False), ("front", True)):
            (w, h), (w1, h1), more, less = outlines(*(base64.b64decode(pg.evaluate("([k, f, p]) => black(k, f, p)", [k, front, px]).split(",")[1]) for k in ("old", "new")), px, out / f"outline-{v}.png")
            c = lambda v: f"{v:.1f}".replace(".", ",")  # noqa: E731
            t = (f"{'Từ phía trước: rộng' if front else 'Từ bên hông: dài'} {c(w)} thành {c(w1)} cm, cao {c(h)} thành {c(h1)} cm. Mẫu mới nhô ra ngoài mẫu cũ nhiều nhất {c(more)} cm, "
                 f"mẫu cũ nhô ra ngoài mẫu mới nhiều nhất {c(less)} cm (đo tới {c(100 / px)} cm).")
            L.append((t, f"outline-{v}.png"))
            print("  " + t, flush=True)
        for v, how in VIEWS.items():
            w = v.partition(",")[0]
            if w == "parked" and "old parked" not in files:
                continue
            A, B = ((pg.evaluate("([k, h]) => see(k, h)", [k, how]), pg.locator("#view3d").screenshot())[1] for k in ((f"old {w}", f"new {w}") if w in ("far", "parked") else ("old", "new")))
            n = v.replace(", ", "-").replace(" ", "-") + ".jpg"
            R.append((v, n, pair(A, B, out / n)))
            print(f"  {v:20} {R[-1][2]:.1%} changed", flush=True)
        b.close()
    refs = [(u, t, w) for w, k in (("mẫu cũ", "old"), ("mẫu mới", "new")) for u, t in photos(*files[k])]
    (out / "index.html").write_text(page(old["name"], said, refs, L, R), encoding="utf-8")
    print("\n".join("  NO   " + rights.clean(x) for x in bad) or f"{len(R)} pairs")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
