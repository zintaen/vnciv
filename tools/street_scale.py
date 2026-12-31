"""True size: measures the BUILT street in the running game, not its data (docs/STREET_RULES.md section 4).

  uv run --no-project --with playwright==1.66.0 --with numpy --with pillow --with scipy python tools/street_scale.py STREET.json CITY.json URL OUT [--built] [--pictures]
--built: is everything of the file in the scene, and nothing else? Every kind is looked for by its shape, both ways -> OUT/built.json, OUT/city.json (the city as the game holds it, for `street place --scene`).

Looks straight down and square on to both sides without perspective and reads the depth, so that whatever is drawn is
measured, instanced and merged things as well. Writes OUT/scale.json, OUT/scale.txt and elevations with a metre grid.
Limits: pipeline/street/limits.json."""
import base64
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from pipeline.street.dated import seal  # noqa: E402
from pipeline.street.measure.metres import scale  # noqa: E402

LIM = json.loads((ROOT / "pipeline/street/limits.json").read_text())
KEEP = "import('/js/vendor/three/three.core.js').then((T)=>{T.BufferAttribute.prototype.onUpload=function(){return this};window.__T=T});"
HOLD = "(()=>{const r=requestAnimationFrame.bind(window);let q=[];window.__hold=false;window.requestAnimationFrame=cb=>{if(window.__hold){q.push(cb);return 0}return r(cb)};window.__resume=()=>{window.__hold=false;const z=q;q=[];z.forEach(cb=>r(cb))}})();"
# {eye:[x,north,up], look:[x,north,up], up:[..], w, h, far, res, only: RegExp or null, colour} -> depth in metres from the eye (0 = nothing), rows from the top
SHOT = """(o) => { const G = __game, W = G.world, R = W.renderer, T = __T, S = W.scene, V = (p) => new T.Vector3(p[0], p[2], -p[1]);
  const nx = Math.round(o.w * o.res), ny = Math.round(o.h * o.res), cam = new T.OrthographicCamera(-o.w / 2, o.w / 2, o.h / 2, -o.h / 2, 0, o.far);
  cam.up.copy(V(o.up)); cam.position.copy(V(o.eye)); cam.lookAt(V(o.look)); cam.updateMatrixWorld(true); cam.updateProjectionMatrix(); if (o.shear) { cam.projectionMatrix.multiply(new T.Matrix4().set(1, 0, o.shear, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)); cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); }
  const re = o.only && new RegExp(o.only), off = [], bg = S.background, fog = S.fog, om = S.overrideMaterial, tgt = R.getRenderTarget(), cc = new T.Color(); R.getClearColor(cc); const ca = R.getClearAlpha();
  const bad = (m) => m.isSprite || m.isPoints || m.isLine || m.isLineSegments || (m.material && [].concat(m.material).every((k) => k.transparent && k.depthWrite === false)) || m.renderOrder > 1;
  S.traverse((m) => { const L = m.name === 'street-trees' && m.userData.list; if (!L) return; L.forEach((q, i) => m.instanceMatrix.array.set(q[2], 16 * i)); m.count = L.length; m.visible = L.length > 0; m.instanceMatrix.needsUpdate = true; m.userData.seen = null; }); // (the game lists only the crowns its own camera sees)
  if (!o.colour) S.traverse((m) => { if ((m.isMesh || m.isSprite || m.isPoints || m.isLine) && m.visible && (bad(m) || (re && !re.test(m.name)))) { m.visible = false; off.push(m); } });
  const rt = new T.WebGLRenderTarget(nx, ny, { depthBuffer: true }), shadow = R.shadowMap.autoUpdate; R.shadowMap.autoUpdate = false;
  if (!o.colour) { S.overrideMaterial = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking, side: T.DoubleSide }); S.background = null; S.fog = null; }
  R.setRenderTarget(rt); R.setClearColor(0xffffff, 1); R.clear(); R.render(S, cam); const px = new Uint8Array(nx * ny * 4); R.readRenderTargetPixels(rt, 0, 0, nx, ny, px);
  R.setRenderTarget(tgt); R.setClearColor(cc, ca); S.overrideMaterial = om; S.background = bg; S.fog = fog; R.shadowMap.autoUpdate = shadow; off.forEach((m) => { m.visible = true; }); rt.dispose();
  let s = ''; for (let i = 0; i < px.length; i += 32768) s += String.fromCharCode.apply(null, px.subarray(i, i + 32768)); return [nx, ny, btoa(s)]; }"""


class Street:
    """(a, o) of the file -> metres of the scene. In the running game its own function answers (it rounds the corners of the axis)."""

    page = None

    def __init__(self, D, C, k=None):
        kx, ky = k or scale(C["lat"])
        self.P = np.array([((x - C["lon"]) * kx, (y - C["lat"]) * ky) for x, y in D["axis"]])
        self.id = D["id"]
        d = np.diff(self.P, axis=0)
        self.L = np.hypot(*d.T)
        self.U = d / self.L[:, None]
        self.C = np.r_[0, np.cumsum(self.L)]

    def at(self, a, o=0.):
        if self.page:
            q = np.array(self.page.evaluate("([i, a, o]) => { const f = (__game.C || __game.scene || __game.world.C || __game.world.city).measured.streets.find((s) => s.doc.id === i || s.id === i).f; return [f.at(a, o), f.at(a - .5, o), f.at(a + .5, o)].map((p) => [p[0], p[1]]) }", [self.id, float(a), float(o)]))
            return q[0], (q[2] - q[1]) / np.hypot(*(q[2] - q[1]))
        i = int(np.clip(np.searchsorted(self.C, a, "right") - 1, 0, len(self.L) - 1))
        u = self.U[i]
        return self.P[i] + u * (a - self.C[i]) + np.array([-u[1], u[0]]) * o, u


class Game:
    def __init__(self, page):
        self.pg = page

    def shot(self, eye, look, up, w, h, far, res=20, only=None, colour=False, shear=0):
        nx, ny, b = self.pg.evaluate(SHOT, dict(eye=list(map(float, eye)), look=list(map(float, look)), up=list(map(float, up)), w=w, h=h, far=far, res=res, only=only, colour=colour, shear=shear))
        A = np.frombuffer(base64.b64decode(b), np.uint8).reshape(ny, nx, 4)[::-1].astype(float)
        if colour:
            return A[..., :3].astype(np.uint8)
        z = A[..., 0] / 256 + A[..., 1] / 256 ** 2 + A[..., 2] / 256 ** 3  # (three: packDepthToRGBA, highest byte first)
        return np.where(z > .995, 0, z * far)


def open_game(p, url, city, xy):
    b = p.chromium.launch(channel="chromium", args=["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"])
    pg = b.new_page(viewport={"width": 1000, "height": 700})
    pg.add_init_script(KEEP)
    pg.add_init_script(HOLD + "localStorage.setItem('vnciv-game', JSON.stringify({v:1,char:{name:'T',home:'HCM',look:'021050'},stamps:{},city:'%s',pos:{city:'%s',x:%f,y:%f,yaw:1}}));" % (city, city, *xy))
    pg.goto(f"{url}#game={city}", wait_until="domcontentloaded")
    for _ in range(480):  # (the page's own rules forbid wait_for_function)
        if pg.evaluate("!!(window.__game && __game.world && document.querySelector('.gm-loading')?.hidden)"):
            break
        pg.wait_for_timeout(500)
    pg.wait_for_timeout(12000)
    pg.evaluate("__game.setHour(10)")
    pg.wait_for_timeout(4000)
    return b, pg


# sizes of vehicles in their own directions, posed people, plates of traffic signs, places of the crowd's far figures
THINGS = """() => { const G = __game, S = G.world.scene, T = __T, out = { vehicles: [], people: [], far: [], plates: [] }, V = new T.Vector3(), M = new T.Matrix4(); S.updateMatrixWorld(true);
  const shown = (q) => { for (; q; q = q.parent) if (!q.visible) return false; return true; }, veh = /^(car|moto|honda|trike|yamaha|suzuki|veh|bus|truck|vespa|piaggio|sym)_[a-z0-9_]+$/;
  S.traverse((q) => {
    if (q.name && veh.test(q.name) && q.children.length && !veh.test(q.parent?.name || '') && shown(q)) { const inv = new T.Matrix4().copy(q.matrixWorld).invert(), box = new T.Box3();
      q.traverse((m) => { if (m.isMesh && !m.isSkinnedMesh && m.name.startsWith(q.name) && m.geometry.attributes.position.array) { m.geometry.boundingBox || m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox.clone().applyMatrix4(M.multiplyMatrices(inv, m.matrixWorld))); } });
      const k = V.setFromMatrixScale(q.matrixWorld).x; if (!box.isEmpty()) out.vehicles.push([q.name, (box.max.z - box.min.z) * k, (box.max.x - box.min.x) * k, (box.max.y - box.min.y) * k]); }
    if (q.isSkinnedMesh && /_mesh$|_lod1$/.test(q.name) && shown(q)) { q.computeBoundingBox(); const b = q.boundingBox.clone().applyMatrix4(q.matrixWorld); out.people.push([q.name, b.max.y - b.min.y]); }
    if (q.isInstancedMesh && q.instanceMatrix.array && shown(q)) { const b = q.geometry.boundingBox, h = b ? b.max.y - b.min.y : 0; if (h > 1.85 && h < 1.97 && b.max.x - b.min.x < .7) for (let i = 0; i < q.count; i++) { q.getMatrixAt(i, M); M.premultiply(q.matrixWorld); V.setFromMatrixPosition(M); out.far.push([V.x, -V.z, V.y]); } }
    if (q.name === 'street-plates' && shown(q)) { const p = q.geometry.attributes.position, ix = q.geometry.index, n = ix ? ix.count : p.count; for (let i = 0; i + 5 < n; i += 6) { const c = []; for (let j = 0; j < 6; j++) { V.fromBufferAttribute(p, ix ? ix.getX(i + j) : i + j).applyMatrix4(q.matrixWorld); c.push([V.x, -V.z, V.y]); } out.plates.push(c); } }
  }); return out; }"""


def height(g, s, z0, a, o, only="street-(road|foot|stone)"):
    """Of the ground at (a, o)"""
    p, u = s.at(a, o)
    Z = g.shot([*p, z0 + 6], [*p, z0], [0, 1, 0], .15, .15, 8, 40, only)
    return z0 + 6 - float(np.median(Z[Z > 0])) if (Z > 0).any() else math.nan


def line(L, a):
    return float(np.interp(a, [p[0] for p in L], [p[1] for p in L]))


def edge(g, s, z0, a, o):
    """The kerb near o: where the ground jumps most across 10 cm -> (o, height of the face)"""
    p, u = s.at(a, o)
    n = np.array([-u[1], u[0]])
    Z = g.shot([*p, z0 + 6], [*p, z0], [*n, 0], .1, 2, 8, 50, "street-(road|foot|stone)")
    z = np.array([np.median(r[r > 0]) if (r > 0).any() else np.nan for r in Z])
    d = np.abs(z[5:] - z[:-5])
    if not np.isfinite(d).any():
        return math.nan, math.nan
    i = int(np.nanargmax(d))
    lo, hi = np.nanmedian(z[max(0, i - 25):i + 1]), np.nanmedian(z[i + 5:i + 30])
    return o + 1 - (i + 2.5) / 50, abs(lo - hi)


def built(g, s, D, go, out):
    """What the file has and the scene has not (missing), what stands in the corridor and is not in the file (extra)."""
    from scipy import ndimage
    miss, extra, seen, kinds = [], [], {}, {}
    ao = lambda t: (t["a"], t["o"])
    STAND = [(k, *ao(t), t.get("sp") or t.get("code") or t.get("kind") or t.get("t") or "") for k in ("trees", "lamps", "signs", "lights", "furniture") for t in D.get(k, []) if "a" in t and "o" in t and t.get("on") not in ("wall", "door")]
    W = lambda side, a: min((abs(f["o"]) for f in D["fronts"] if f["side"] == side and f["a0"] - 1 < a < f["a1"] + 1), default=9)
    blobs, dots = [], []
    for a in range(10, int(D["length"]) + 9, 20):
        z0 = go(min(a, D["length"] - 1))
        q, u = s.at(a)
        n = np.array([-u[1], u[0]])
        def cut(only=None):
            Z = g.shot([*q, z0 + 2.7], [*q, z0], [*n, 0], 22, 32, .5, 25, only, shear=.6)
            M = np.zeros((640, 440), bool)
            y, x = np.nonzero(Z)
            M[(y * .8).astype(int), np.clip(((x / 25 + .6 * Z[y, x]) * 20).astype(int), 0, 439)] = True
            return ndimage.binary_closing(M, iterations=2)
        y, x = np.nonzero(cut())
        dots.append(q + np.outer(x / 20 - 11, u) + np.outer(16 - y / 20, n))  # (a tree is there where anything of it is: the leaves of a weeping one, a leaning trunk)
        M = cut("^(?!street-trees)")  # what stands between 2.2 and 2.7 m: over heads, under crowns; leaning, else upright walls of poles have no face
        L, k = ndimage.label(M)
        for i, b in enumerate(ndimage.find_objects(L), 1):
            h, w = (b[0].stop - b[0].start) / 20, (b[1].stop - b[1].start) / 20
            y, x = ndimage.center_of_mass(L == i)
            blobs.append((a + x / 20 - 11, 16 - y / 20, w, h, *(q + u * (x / 20 - 11) + n * (16 - y / 20))))
    dots = np.concatenate(dots)
    low = {ao(t): t["h"] for t in D.get("trees", []) if t.get("h", 9) < 3}
    at = [s.at(a, o)[0] for _, a, o, _ in STAND]  # (compared as places in the scene: the axis has corners)
    for (k, a, o, t), c in zip(STAND, at):
        if not 1 < a < D["length"] - 1 or abs(o) > 15 or (k == "furniture" and not (min((x.get("h", 1) for x in D["furniture"] if x.get("a") == a and x.get("o") == o), default=1) > 2.4)):
            continue
        kinds.setdefault(k, [0, 0])[0] += 1
        if k == "trees" and (a, o) in low:  # (a clipped shrub, a young palm: anything higher than a quarter of it)
            z0, h = go(a), low[a, o]
            near = bool((g.shot([*c, z0 + h + .5], [*c, z0], [0, 1, 0], 1, 1, .75 * h + .5, 25) > 0).any())
        elif k == "trees":
            near = bool((np.hypot(*(dots - c).T) < 1.2).any())
        else:
            near = any(math.dist(b[4:6], c) < max(b[2:4]) / 2 + .6 for b in blobs)
        if near:
            kinds[k][1] += 1
        else:
            miss.append(f"{k} {t} at {a:.1f}, {o:.1f}")
    for a, o, w, h, *c in blobs:
        side = "left" if o > 0 else "right"
        if 3 < a < D["length"] - 3 and .12 < max(w, h) < 1.2 and abs(o) < W(side, a) - .8 and not line(D["kerb_line"]["right"], a) + .4 < o < line(D["kerb_line"]["left"], a) - .4 and all(math.dist(c, x) > 1.3 for x in at):
            extra.append((round(float(a), 1), round(float(o), 1), round(w, 2), round(h, 2)))
    extra = [e for i, e in enumerate(extra) if not any(abs(e[0] - f[0]) < .6 and abs(e[1] - f[1]) < .6 for f in extra[:i])]
    # what hangs on the fronts: something must stand before the wall in its box
    by = {}
    for f in D["fronts"]:
        P = [(p, p["t"]) for p in f.get("parts") or [] if p.get("out", 0) >= .08 and p["y1"] - p["y0"] > .15 and p["a1"] - p["a0"] > .15 and p["t"] not in ("recess", "hole")] + [({**x["sign"], "a0": x["sign"].get("a0", x["a0"]), "a1": x["sign"].get("a1", x["a1"])}, "sign") for x in f.get("shops") or [] if x.get("sign")] + [({"a0": x["blade"]["a"] - .1, "a1": x["blade"]["a"] + .1, "y0": x["blade"]["y0"], "y1": x["blade"]["y1"], "out": .4}, "blade of a shop") for x in f.get("shops") or [] if x.get("blade")]
        P = [({**p, "out": p.get("out") or .12}, t) for p, t in P]  # (a board of which nobody read how far it stands out: against the wall)
        sg = 1 if f["side"] == "left" else -1
        for a in range(int(f["a0"]) // 16, int(f["a1"]) // 16 + 1):
            Q = [(p, t) for p, t in P if a * 16 <= (p["a0"] + p["a1"]) / 2 < a * 16 + 16]
            if not Q:
                continue
            c = a * 16 + 8
            z0 = go(min(max(c, 1), D["length"] - 1))
            q, u = s.at(c)
            n = np.array([-u[1], u[0]]) * sg
            wall = abs(f["o"]) + f.get("set", 0)
            far = 1 + max(2, *(p["out"] for p, _ in Q))  # (the eye stands before the thing that stands out most)
            e = q + n * (abs(f["o"]) - far)
            F = g.shot([*e, z0 + 12], [*(e + n), z0 + 12], [0, 0, 1], 20, 24, far + 3 + f.get("set", 0), 25, "^street-(?!trees|parked|road|foot|stone)|^$")
            def hit(p, dz):
                m = (p["a0"] + p["a1"]) / 2
                v = s.at(m, line(f["line"], m) if f.get("line") else f["o"])[0] - q  # (the axis has corners, a wall need not run beside it)
                x, y = float(v @ u) * sg * 25 + 250, (24 - .2 - (p["y0"] + p["y1"]) / 2 - dz) * 25
                w, h = max(1, (p["a1"] - p["a0"]) * 6), max(1, (p["y1"] - p["y0"]) * 6)
                B = F[max(0, int(y - h)):int(y + h) + 1, max(0, int(x - w)):int(x + w) + 1]
                want = far + float(v @ n) - abs(f["o"]) + f.get("set", 0) - p["out"]
                if p.get("hangs"):  # (a sign across the footpath shows its edge only)
                    return bool(B.size and ((B > want - .3) & (B < want + p["out"] - .1)).mean() > .02), 98.
                return bool(B.size and (np.abs(np.where(B > 0, B, 99) - want) < .3 + .3 * p["out"]).mean() > .15), float(np.median(np.where(B > 0, B, 99)) - want) if B.size else 99.
            # a front may stand too high or too low as a whole: said once, and its parts are looked for there
            G = np.arange(-25, 26) / 10
            S = [sum(hit(p, dz)[0] for p, _ in Q) for dz in G]
            dz = float(min(G[np.array(S) == max(S)], key=abs)) if len(Q) > 3 and max(S) > S[25] + 1 else 0.
            if abs(dz) > .3:
                miss.append(f"front {f['side']} {max(f['a0'], a * 16):.0f}-{min(f['a1'], a * 16 + 16):.0f} stands {abs(dz):.1f} m too {'low' if dz < 0 else 'high'} against the ground before it ({max(S)} of {len(Q)} parts fit there, {S[25]} at the right height)")
            for p, t in Q:
                ok, d = hit(p, dz)
                by.setdefault(t, [0, 0])[0] += 1
                if ok:
                    by[t][1] += 1
                else:
                    miss.append(f"{t} {p.get('text') or ''} {f['side']} {(p['a0'] + p['a1']) / 2:.1f}, {p['y0']:.1f} m up: " + ("something stands %.1f m before it" % -d if d < -.3 else "what is there stands %.1f m out, not %.1f" % (p["out"] - d, p["out"]) if d < 20 else "nothing there"))
    kinds.update(by)
    # one entry a street, to be put into the area's built.json: a reason may be written behind what is hidden on purpose
    (out / "built.json").write_text(json.dumps({D["id"]: dict(sha=D["sha"], kinds=kinds, missing={m: "" for m in miss}, extra={f"{a}, {o}: {w} x {h} m": "" for a, o, w, h in extra})}, ensure_ascii=False, indent=0))
    print(f"{'kind':24}in the file  found in the scene")
    for k, (n, m) in sorted(kinds.items(), key=lambda t: t[1][1] / t[1][0]):
        print(f"{k:24}{n:6}{m:14}" + ("   NOT DRAWN" if not m else ""))
    print("stands in the street, not in the file:", extra)
    return miss, extra


def main(argv):
    from PIL import Image, ImageDraw
    from playwright.sync_api import sync_playwright
    D, C = json.loads(Path(argv[0]).read_text()) | {"sha": seal(Path(argv[0]).read_text())}, json.loads(Path(argv[1]).read_text())
    town, C = C.get("id", "hcm"), C["origin"]
    out = Path(argv[3])
    out.mkdir(parents=True, exist_ok=True)
    s = Street(D, C, (111194.93 * math.cos(math.radians(C["lat"])), 111194.93) if "--sphere" in argv else None)
    with sync_playwright() as p:
        b, pg = open_game(p, argv[2], town, s.at(D["length"] / 2)[0])
        for _ in range(180):  # (a street of the street tiles is there once its tile and all its fronts are)
            if pg.evaluate("(i) => __game.C.measured?.streets.some((s) => s.doc.id === i && (s.done || !s.root))", D["id"]):
                break
            pg.wait_for_timeout(500)
        else:
            print("the street is not in the game: `python3 -m pipeline street game AREA STREET` first; what the page says of it is in its console")
            return 2
        g, R = Game(pg), []
        s.page = pg
        say = lambda what, a, got, want, ok, note="": R.append(dict(what=what, a=a, built=got, wanted=want, ok=bool(ok), note=note))
        inside = lambda v, k: LIM[k][0] - .02 <= v <= LIM[k][1] + .02  # (the depth is read to 2 cm)
        Z = lambda q: pg.evaluate("(q) => __game.world.surface(q[0], q[1])", [float(q[0]), float(q[1])])

        def go(a):
            q, _ = s.at(a)
            pg.evaluate("(q) => { __resume(); __game.px = q[0]; __game.py = q[1]; __game.world.view(q[0], q[1], __game.world.surface(q[0], q[1])); }", [float(q[0]), float(q[1])])
            pg.wait_for_timeout(700)
            pg.evaluate("__hold = true")
            return Z(q)
        if "--built" in argv:
            m, x = built(g, s, D, go, out)
            (out / "city.json").write_text(pg.evaluate("(() => { const C = __game.C || __game.scene || __game.world.C || __game.world.city; return JSON.stringify({ origin: C.origin, half_m: C.half_m, roads: C.roads, buildings: C.buildings, buildings_ms: C.buildings_ms }) })()"))
            b.close()
            return 1 if m or x else 0
        K, mouths, seen = D["kerb_line"], [(m["a0"], m["a1"], m["side"]) for m in D.get("ramps", []) + D.get("side_streets", []) if "a0" in m], {}
        for a in range(18, int(D["length"]) - 12, 8):
            z0 = go(a)
            t = pg.evaluate(THINGS)
            for n, *d in t["vehicles"]:
                seen[n] = d
            for n, h in t["people"]:
                seen.setdefault("person " + n, h)
            for x, y, z in t["far"][:30]:
                c = g.shot([x, y, z + 2.6], [x, y, z], [0, 1, 0], .5, .5, 2.6, 60, "^$")
                if (c > 0).any() and len([k for k in seen if k.startswith("far")]) < 25:
                    seen[f"far {x:.0f} {y:.0f}"] = 2.6 - float(c[c > 0].min())
            e = {}
            for side in ("left", "right"):
                if any(m[0] - 2 < a < m[1] + 2 and m[2] == side for m in mouths) or not K[side][0][0] < a < K[side][-1][0]:
                    continue
                want = line(K[side], a)
                e[side], h = edge(g, s, z0, a, want)
                say(f"kerb line {side}", a, round(e[side], 2), round(want, 2), abs(e[side] - want) <= LIM["across_m"])
                say(f"kerb height {side}", a, round(h, 3), LIM["kerb_height_m"], inside(h, "kerb_height_m"))
            if len(e) == 2:
                w = line(K["left"], a) - line(K["right"], a)
                say("carriageway width", a, round(e["left"] - e["right"], 2), round(w, 2), abs(e["left"] - e["right"] - w) <= LIM["across_m"])
        for k, v in sorted(seen.items()):
            if isinstance(v, list):
                bike = v[1] < 1.2 and v[0] < 2.6 and not k.startswith("trike")
                say(("motorbike length" if bike else "vehicle length"), k, round(v[0], 2), LIM["motorbike_m"] if bike else "its own model", inside(v[0], "motorbike_m") if bike else True, f"{v[1]:.2f} wide with mirrors, {v[2]:.2f} high")
            elif v > 1.2:  # (lower ones are riders, counted from the seat)
                say("height of a figure", k, round(v, 2), LIM["adult_m"], inside(v, "adult_m"))
        for c in pg.evaluate(THINGS)["plates"]:
            w, h = max(math.dist(p[:2], q[:2]) for p in c for q in c), max(p[2] for p in c) - min(p[2] for p in c)
            if abs(w - h) < .01 and w > .4:
                say("round sign", None, round(w, 2), LIM["sign_disc_m"], inside(w, "sign_disc_m"))
        for f in D["fronts"]:
            if f.get("top") and f["a1"] - f["a0"] > 1.5:
                a, sg = (f["a0"] + f["a1"]) / 2, 1 if f["side"] == "left" else -1
                z0 = go(a)
                q, u = s.at(a)
                n = np.array([-u[1], u[0]]) * sg
                e = q + n * (abs(f.get("o", 8)) - 2.5)
                H = f["top"] + 6
                F = g.shot([*e, z0 + H / 2], [*(e + n), z0 + H / 2], [0, 0, 1], min(3, f["a1"] - f["a0"] - 1), H, 30 if f.get("kind") == "tower" else 3.3, 20, "street-(fronts|fine|panes|rooms|glass|boards)|^$" if f["storeys"] else "^street-(?!trees|plants|things)")
                r = np.where((F > 0).mean(axis=1) > .5)[0]
                top = H - r[0] / 20 if len(r) else math.nan
                err = (f.get("height") or {}).get("err", 1.0)
                say("height of a front", f"{f['side']} {f['a0']:.0f}-{f['a1']:.0f}", round(top, 2), f["top"], abs(top - f["top"]) <= err, f"error of the source {err} m")
                if f["storeys"]:
                    say("mean storey", f"{f['side']} {f['a0']:.0f}-{f['a1']:.0f}", round(top / f["storeys"], 2), LIM["storey_m"], inside(top / f["storeys"], "storey_m"))
        for side, sg in (("left", 1), ("right", -1)):
            for a in range(10, int(D["length"]), 20) if "--pictures" in argv else ():
                z0 = go(a)
                q, u = s.at(a)
                n = np.array([-u[1], u[0]]) * sg
                e = q + n * 4.4
                I = Image.fromarray(g.shot([*e, z0 + 12], [*(e + n), z0 + 12], [0, 0, 1], 20, 26, 25, 60, None, True))
                d = ImageDraw.Draw(I)
                for y in range(-1, 25):
                    d.line([(0, (25 - y) * 60), (I.width, (25 - y) * 60)], fill=(255, 0, 0) if y % 5 == 0 else (120, 120, 120), width=1)
                    d.text((2, (25 - y) * 60 - 12), str(y), fill="red")
                for x in range(0, 20):
                    d.line([(x * 60, 0), (x * 60, I.height)], fill=(120, 120, 120), width=1)
                    d.text((x * 60 + 2, 2), f"{a + (x - 10) * sg}", fill="red")
                I.save(out / f"{side}_{a:03d}.jpg", quality=85)
        b.close()
    (out / "scale.json").write_text(json.dumps(R, indent=0, ensure_ascii=False))
    print(f"{'what':22}{'measured':>9}{'right':>7}  off")
    for w in dict.fromkeys(r["what"] for r in R):
        V = [r for r in R if r["what"] == w]
        bad = [f"{r['a']}: {r['built']} for {r['wanted']}" for r in V if not r["ok"]]
        print(f"{w:22}{len(V):9}{len(V) - len(bad):7}  " + "; ".join(bad[:12]))
    return 1 if any(not r["ok"] for r in R) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
