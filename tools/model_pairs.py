"""Before and after of a model built anew: the model in the game beside the new one, for the person who decides which of the two is kept.

    uv run --with playwright==1.66.0 --with pillow python tools/model_pairs.py KEY NEW.glb OUT

KEY and NEW.glb as in pipeline/model_compare.py (what that says goes above the pictures if its figures.json lies beside NEW.glb). Both are drawn by the asset manager's
viewer, from the file as it is, with one camera and one light: five sides near by day, two by night, one far off, there each with its coarsest far copy, and the parked copy near by from its four corners, if the game has one.
A KEY the game does not have: the new one alone. OUT/pairs.json says the same for a program (pipeline/review.py).
Left the old one, right the new one. Then both outlines on top of each other, from the side and from the front, with the difference in centimetres; and the links to the real
photos their files name (`ref`), since old and new can be equally wrong. OUT/index.html shows all."""
import base64
import contextlib
import gzip
import html
import io
import json
import re
import sys
from importlib.metadata import version
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tools")]
from pipeline import model_compare, rights  # noqa: E402
from pipeline import model_standard as ms  # noqa: E402
from pipeline.say import say  # noqa: E402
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


VI = {"front corner": "góc trước", "side": "bên hông", "front": "mặt trước", "back corner": "góc sau", "other side": "bên kia", "front corner, night": "góc trước, ban đêm", "back corner, night": "góc sau, ban đêm", "far": "nhìn từ xa",
      "parked, front left": "đang đỗ, trước bên trái", "parked, front right": "đang đỗ, trước bên phải", "parked, back left": "đang đỗ, sau bên trái", "parked, back right": "đang đỗ, sau bên phải"}


def page(name, said, refs, L, R):
    E = lambda t: html.escape(rights.clean(t))  # noqa: E731
    link = lambda u: f'<a href="{html.escape(u)}" rel="noreferrer">{E(u)}</a>' if re.match(r"https://[^\s\"'<>]+$", u) else E(u)  # noqa: E731
    li = lambda x: "<ul>" + "".join(f"<li>{t}</li>" for t in x) + "</ul>"  # noqa: E731
    return ('<!doctype html><html lang="vi"><meta charset="utf-8"><title>' + ('Mẫu cũ và mẫu mới' if L else 'Mẫu mới') + '</title><style>body{font:16px sans-serif;margin:16px}img{width:100%}img.o{width:auto;max-width:100%}</style>'
            f"<h1>{E(name)}</h1><p>{'Trái: mẫu đang dùng. Phải: mẫu mới.' if L else 'Mẫu mới, game chưa có.'}</p>" + li(E(t) if ok else f"<b>{E(t)}</b>" for ok, t in sorted(said, key=lambda x: x[0]))
            + "<p>Bước không có ở trên thì máy không chấm. Bước 8, soi quanh, luôn cần mắt người: bạn nhìn trước khi gửi, người duyệt nhìn lại.</p>"
            + "<h2>Ảnh thật</h2>" + (li(f"{link(u)} ({E(t)}; {w})" for u, t, w in refs) if refs else "<p><b>Chưa có ảnh thật nào trong hồ sơ của mẫu.</b> Hình dưới không nói mẫu có giống ngoài đời hay không.</p>")
            + ("<h2>Đường viền chồng lên nhau</h2><p>Đỏ: chỉ mẫu cũ có. Xanh: chỉ mẫu mới có. Xám: cả hai.</p>" if L else "") + "".join(f"<h3>{E(t)}</h3><img class=o src='{n}'>" for t, n in L)
            + "".join(f"<h2>{say(VI.get(v, v), v)}{f': {c:.0%}' if L else str()}</h2><img loading=lazy src='{n}'>" for v, n, c in R))


def main(a):
    from PIL import Image
    from playwright.sync_api import sync_playwright
    if len(a) != 3:
        print(__doc__)
        return 2
    key, f, out = a[0], Path(a[1]), Path(a[2])
    old = ms.models().get(key)
    F = f.with_name("figures.json")
    F = json.loads(F.read_text(encoding="utf-8")) if F.exists() else None
    if old and (not old["file"] or not old["file"].exists()) or not old and (not F or F.get("replaces")):
        print(say(f"{key}: không có mẫu này, hoặc tệp của nó chưa có trên máy (python3 tools/store.py pull --web)", f"{key}: not a model whose file is on this computer (python3 tools/store.py pull --web)"))
        return 2
    raw = lambda p: base64.b64encode(gzip.decompress(b) if (b := Path(p).read_bytes())[:2] == b"\x1f\x8b" else b).decode()  # noqa: E731
    new = model_compare.new_one(old, f, F or {}) if old else model_compare.fresh(f, F)
    A, B = model_compare.copies(old) if old else {}, model_compare.copies(old or new, f)
    files = {} if not old else {"old": (old["file"], old["node"] if any(n.get("name") == old["node"] for n in ms.head(old["file"]).get("nodes", [])) else None)}
    files |= {"new": (f, None)}  # and the coarsest copy of each (one level of a file: all at once would be two bodies in one place), and the parked one as near as one comes
    files |= {**({"old far": [files["old"], *A.values()][-1]} if old else {}), "new far": [files["new"], *B.values()][-1]}
    if "parked-0" in B and ("parked-0" in A or not old):
        files |= {**({"old parked": A["parked-0"]} if old else {}), "new parked": B["parked-0"]}
    said = [] if not F else model_compare.compare(old, new, F) if old else model_compare.alone(new)
    out.mkdir(parents=True, exist_ok=True)
    with contextlib.redirect_stdout(io.StringIO()):  # (which port it is served on is nobody's concern here)
        base = own_base("http://127.0.0.1:0/")
    L, R, bad = [], [], []
    with sync_playwright() as p:
        if not Path(p.chromium.executable_path).exists():
            print(say("Cần một trình duyệt riêng để chụp, vài trăm MB. Hỏi người dùng, rồi gõ", "This needs a browser of its own, a few hundred MB. Ask the person, then") + f": uv run --with playwright=={version('playwright')} playwright install chromium")
            return 2
        b = p.chromium.launch(args=["--use-angle=metal"] if sys.platform == "darwin" else [])
        pg = b.new_page(viewport={"width": 960, "height": 640})
        pg.on("pageerror", lambda e: bad.append(str(e)))
        pg.route(f"{base}dev/pair.html", lambda r: r.fulfill(content_type="text/html", body='<!doctype html><html data-theme="light"><body style="margin:0">'))
        pg.goto(base + "dev/pair.html")
        pg.evaluate(OPEN)
        for k, (q, n) in files.items():
            pg.evaluate("([k, b, n]) => load(k, b, n)", [k, raw(q), n])
        pg.evaluate("(K) => K.forEach(meet)", [k for k in ("old", "new") if k in files])
        px = 900 / max(pg.evaluate("() => box.getSize(box.min.clone()).toArray()"))
        for v, front in (("side", False), ("front", True)) if old else ():
            (w, h), (w1, h1), more, less = outlines(*(base64.b64decode(pg.evaluate("([k, f, p]) => black(k, f, p)", [k, front, px]).split(",")[1]) for k in ("old", "new")), px, out / f"outline-{v}.png")
            c = lambda v: f"{v:.1f}".replace(".", ",")  # noqa: E731
            t = (f"{'Từ phía trước: rộng' if front else 'Từ bên hông: dài'} {c(w)} thành {c(w1)} cm, cao {c(h)} thành {c(h1)} cm. Mẫu mới nhô ra ngoài mẫu cũ nhiều nhất {c(more)} cm, "
                 f"mẫu cũ nhô ra ngoài mẫu mới nhiều nhất {c(less)} cm (đo tới {c(100 / px)} cm).")
            L.append((t, f"outline-{v}.png"))
            print("  " + t, flush=True)
        for v, how in VIEWS.items():
            w = v.partition(",")[0]
            if w == "parked" and "new parked" not in files:
                continue
            P = [(pg.evaluate("([k, h]) => see(k, h)", [k, how]), pg.locator("#view3d").screenshot())[1] for k in ((f"old {w}", f"new {w}") if w in ("far", "parked") else ("old", "new")) if k in files]
            n = v.replace(", ", "-").replace(" ", "-") + ".jpg"
            if old:
                R.append((v, n, pair(*P, out / n)))
            else:
                Image.open(io.BytesIO(P[0])).convert("RGB").save(out / n, quality=88)
                R.append((v, n, 1.0))
            print(f"  {say('hình', 'picture')} {len(R)} {n}" + (say(f": khác {R[-1][2]:.1%}", f": {R[-1][2]:.1%} changed") if old else ""), flush=True)
        b.close()
    refs = [(u, t, w) for w, k in (("mẫu cũ", "old"), ("mẫu mới", "new")) if k in files for u, t in photos(*files[k])]
    (out / "index.html").write_text(page((old or new)["name"], said, refs, L, R), encoding="utf-8")
    (out / "pairs.json").write_text(json.dumps(dict(said=said, pairs=[dict(view=v, file=n, changed=c) for v, n, c in R], outlines=[dict(view=t, file=n) for t, n in L], bad=bad), ensure_ascii=False, indent=1), encoding="utf-8")
    no = [rights.clean(x) for x in bad] + [x for ok, x in said if not ok]
    see = out / "index.html"
    print("".join(f"  NO   {x}\n" for x in no) + (say(f"Bước 3 trên 3 CHƯA đạt: đã chụp {len(R)} góc, còn {len(no)} dòng NO ở trên. Sửa công thức rồi làm lại từ bước 1. Hình: {see}", f"Step 3 of 3 NOT passed: {len(R)} views taken, {len(no)} lines NO above. Mend the recipe, then from step 1 again. Pictures: {see}") if no else
          say(f"Bước 3 trên 3 đạt: đã chụp {len(R)} góc. Mở {see} mà xem: đúng hình, đúng màu, đứng trên mặt đất chưa?\nƯng rồi thì gửi: git add tools/blender/recipes; git commit -s -m \"model: {key}\"; git push. Người dùng đồng ý cho duyệt thì: gh pr ready",
              f"Step 3 of 3 passed: {len(R)} views taken. Open {see} and look: right shape, right colours, does it stand on the ground?\nThen hand it in: git add tools/blender/recipes; git commit -s -m \"model: {key}\"; git push. When the person says it may be reviewed: gh pr ready")))
    return int(bool(no))


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
