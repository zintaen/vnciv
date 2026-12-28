"""Tier-A landmark models (web/data/game/landmarks.json): one pack per scene, lma-<scene>.glb.gz (lm-<scene> stays
vnkit.py's stylised pack), built from measured facts: the OpenStreetMap outline, parts, height and roof tags in landmarks.json shape and place each model, and the
dimensions its module cites (Wikipedia / official pages); Wikimedia Commons photos are visual reference only (no
texture is copied: the models carry their own materials).

    blender -b --factory-startup -P tools/blender/vnkit_lm.py                     # every lm_*.py + lm/*.py module → packs + kit.json
    blender -b --factory-startup -P tools/blender/vnkit_lm.py -- hcm hn           # only these scenes
    blender -b --factory-startup -P tools/blender/vnkit_lm.py -- --only lma_ubnd  # this model, into its own pack
    blender -b --factory-startup -P tools/blender/vnkit_lm.py -- --preview DIR hcm  # renders only (scenes, packs or asset names)
    blender -b --factory-startup -P tools/blender/vnkit_lm.py -- --preview DIR --only lma_a,lma_b  # these models only
    then per pack: uv run --with pillow python tools/lod.py web/assets/game/lma-<x>.glb.gz --pack lma-<x> --class landmark
    and last: python tools/kit_split.py   # one pack per model (lma-<scene>-<name>, LOD files too): streamed per place

Models live in tools/blender/lm_<scene>.py (one module per scene) or tools/blender/lm/<asset>.py (one per model),
executed here; each registers its assets with @landmark. A place outside the 65 scene squares (landmarks.json row with
scene null, id "vn:…") registers with scene "vn" and its own pack (lma-vn-<site>, not in kit.json "scenes": the
country layer places it); its frame comes from tools/blender/lm/sites.json (tools/blender/osm_sites.py: the OSM ways
around it) and anchor() records the OSM id and the lon/lat of the model's origin in kit.json (landmark.osm/lon/lat). Frame: three.js space, metres; the model's origin is the place's x, y in landmarks.json (the OSM outline's
area centroid) on the ground, x east, z SOUTH (map north is -z), so the scene places it with no rotation. Same vertex
format as the rest of the kit (COLOR_0 = colour × baked AO; alpha = the surface class code / 15, see SURF), so this is LOD0 for the quality-tier
pipeline; every colour is a named PBR material (MAT: base colour, roughness, metalness) recorded per asset in
kit.json ("materials"), and the .blend (tools/blender/vnkit_lm.blend, not in git: the artifact store keeps it) carries
them as Principled BSDF materials on the faces, for the texture / shader tiers to build on."""
import gzip
import json
import os
import sys
from math import pi, sin, cos, atan2, hypot, radians

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, "vnkit.py")).read()
if not _src.rstrip().endswith("main()"):
    raise SystemExit("vnkit_lm.py: vnkit.py no longer ends with main()")
exec(compile(_src.rstrip()[: -len("main()")], "vnkit.py", "exec"))  # noqa: S102 (our own file)
REG.clear()  # noqa: F821

LMJ = os.path.join(ROOT, "web", "data", "game", "landmarks.json")  # noqa: F821
_REG = json.load(open(LMJ))["landmarks"] if os.path.exists(LMJ) else []
LMREG = []  # (fn, name, scene, key, kw)
_SP = os.path.join(HERE, "lm", "sites.json")
SITES = json.load(open(_SP)) if os.path.exists(_SP) else {}

# --- named PBR materials: name → (sRGB hex, roughness, metalness). Hexes are unique (a face's colour names its
# material in the .blend); a landmark module may add its own with mat_add().
MAT = {
    "plaster_cream": ("#eadfc4", 0.85, 0.0), "plaster_ochre": ("#e4c27a", 0.85, 0.0), "plaster_white": ("#eeeae0", 0.8, 0.0),
    "plaster_yellow": ("#ecc75a", 0.85, 0.0), "plaster_pink": ("#e8b7a4", 0.85, 0.0), "plaster_grey": ("#c9c4b8", 0.85, 0.0),
    "stucco_trim": ("#f4efe2", 0.75, 0.0), "stone_grey": ("#a9a69c", 0.9, 0.0), "stone_light": ("#d4cdbd", 0.85, 0.0),
    "stone_dark": ("#6f6a60", 0.9, 0.0), "laterite": ("#9a5a3c", 0.95, 0.0), "brick_red": ("#b0563b", 0.9, 0.0),
    "brick_cham": ("#a8553a", 0.95, 0.0), "brick_dark": ("#7e3d2a", 0.95, 0.0), "granite": ("#8c8a86", 0.7, 0.0),
    "granite": ("#8c8a86", 0.7, 0.0), "marble": ("#e8e6e0", 0.22, 0.0), "concrete": ("#bcb8ae", 0.92, 0.0),
    "tile_red": ("#a54a2c", 0.7, 0.0), "tile_old": ("#7c4a36", 0.8, 0.0), "tile_yin": ("#8a3c2a", 0.75, 0.0),
    "tile_glazed_yellow": ("#d9a628", 0.20, 0.0), "tile_glazed_green": ("#3f7a4e", 0.20, 0.0), "slate": ("#4c565e", 0.58, 0.0),
    "zinc": ("#8d969b", 0.38, 0.80), "copper_green": ("#6f9c8a", 0.50, 0.55),
    "wood_red": ("#8e2c22", 0.52, 0.0), "lacquer_red": ("#a3221c", 0.22, 0.0), "wood_dark": ("#4e3322", 0.7, 0.0),
    "wood": ("#7a5434", 0.7, 0.0), "gold": ("#d4a637", 0.22, 0.95), "gilt": ("#c99a3a", 0.26, 0.90),
    "iron_dark": ("#2e3236", 0.48, 0.82), "iron_grey": ("#5d646a", 0.48, 0.82), "steel": ("#9aa2a8", 0.32, 0.92),
    "iron_green": ("#3e5b4c", 0.48, 0.75), "glass_dark": ("#1a2a36", 0.06, 0.0), "glass_blue": ("#3d5f78", 0.06, 0.2),
    "glass_stained": ("#4a5f8a", 0.2, 0.0), "clock_face": ("#f6f3e8", 0.4, 0.0), "dark_opening": ("#2b2622", 0.95, 0.0),
    "water": ("#4f7f86", 0.05, 0.0), "grass": ("#6f9a4c", 0.95, 0.0), "moss": ("#7f8a5e", 0.95, 0.0),
    "earth": ("#8b7656", 0.95, 0.0), "paving": ("#bdb29c", 0.9, 0.0), "flag_red": ("#d02a20", 0.7, 0.0),
    "flag_yellow": ("#f5d000", 0.7, 0.0), "white": ("#f7f7f2", 0.6, 0.0), "black": ("#1c1b1a", 0.6, 0.0),
    "leaf": ("#4f8a3c", 0.9, 0.0), "leaf_dark": ("#3c6e33", 0.9, 0.0), "bark": ("#5c4430", 0.95, 0.0),
    "glass_lit": ("#162433", 0.1, 0.0),  # (dark blue glass: the night-window rule lights it)
    "lamp_globe": ("#f4f0dc", 0.3, 0.0),
}
USED = {}  # asset → set of material names
# Surface classes: the one code table of the tier-A surface detail (assets.js lmMaterial lays tile code - 1 of the atlas
# web/assets/game/tex/lm_detail_*.webp, tools/lm_textures.py, world-space triplanar, with stains and a damp foot;
# roughness / metalness by class). Stored as the lma packs' COLOR_0 alpha = code / 15 (they carry no paint tints).
SURF = {"plain": 0, "plaster": 1, "tiles": 2, "yinyang": 3, "brick": 4, "stone": 5, "wood": 6, "paving": 7, "moss": 8,
        "metal": 9, "glass": 10, "lacquer": 11, "gilt": 12, "slate": 13, "trim": 14, "grass": 15}
# a material without an explicit class gets the first rule its name matches (else plain)
SURF_RULES = ((r"flag|opening|black|clock|water|lamp|white$|leaf|paint", "plain"), (r"glass", "glass"),
              (r"tile_yin|tile_glazed|yinyang|yin_yang", "yinyang"), (r"lacquer", "lacquer"), (r"gold|gilt", "gilt"),
              (r"slate|zinc|copper|spire|vault", "slate"), (r"iron|steel|bronze|metal|rail", "metal"),
              (r"trim|cornice|band", "trim"), (r"paving|step|cobble|floor", "paving"),
              (r"brick|laterite|cham|shaft", "brick"), (r"stone|granite|marble|plinth|concrete|rock|pier|base$", "stone"),
              (r"tile|roof|dome", "tiles"), (r"wood|timber|beam|teak|bark|deck|shutter|louvre|door", "wood"), (r"moss", "moss"),
              (r"grass|lawn|hedge|earth", "grass"),
              (r"plaster|wall|stucco|ochre|render|facade|lime|cream|yellow|pink|column|hall|lantern|stain|weather", "plaster"))


def surf_of(name):
    """The surface class of a material: its 4th field, else the first SURF_RULES pattern its name matches."""
    import re
    v = MAT[name]
    if len(v) > 3:
        return v[3]
    return next((c for pat, c in SURF_RULES if re.search(pat, name)), "plain")


def mat_add(name, hexc, rough, metal, surf=None):
    """A named PBR material; surf: one of SURF (else from the name, see surf_of). Modules share one namespace, and a
    name already taken by another colour is an error."""
    if surf and surf not in SURF:
        raise SystemExit(f"vnkit_lm: {name}: unknown surface {surf} (one of {', '.join(SURF)})")
    v = (hexc, rough, metal) + ((surf,) if surf else ())
    if name in MAT and MAT[name][0] != hexc:
        raise SystemExit(f"vnkit_lm: material {name} is already {MAT[name][0]}, not {hexc}")
    MAT[name] = v
    return name


from vnkit_lib import trim_glb_resources  # noqa: E402
from vnkit_trim import resolve_band  # noqa: E402
from mathutils import Vector  # noqa: E402


class LmAsset(Asset):  # noqa: F821
    """An Asset whose colours are material names (MAT); records which are used and stores each face's surface class
    in the vertex alpha (tint = 2 × code / 15, since Asset writes alpha = tint / 2); fm: [(first face, end, material name)]."""

    def add(self, part, col, m=None, tint=0, flat=False, bev=0.0, **kw):
        code, name = 0, col if col in MAT else "other"
        if col in MAT:
            USED.setdefault(self.name, set()).add(col)
            code = SURF[surf_of(col)]
            col = MAT[col][0]
        elif kw.get("trim") is not None:
            tr = kw["trim"]
            band = tr["band"] if isinstance(tr, dict) else tr
            sh = tr.get("sheet", kw.get("sheet")) if isinstance(tr, dict) else kw.get("sheet")
            _, _, binfo = resolve_band(band, sheet=sh)
            code = SURF.get(binfo["surf"], 0)
        n0 = len(self.F)
        super().add(part, col, m, 2 * code / 15, flat, bev, **kw)
        self.__dict__.setdefault("fm", []).append((n0, len(self.F), name))
        return self

    def add_trim(self, part, col, trim, m=None, flat=False, bev=0.0, mat=None, tile=None, sheet=None):
        """Add a part with Architectural Trim Sheet UVs (`trim` band from vnkit_trim, optional `sheet`) while preserving SURF."""
        return self.add(part, col, m=m, flat=flat, bev=bev, trim=trim, mat=mat, tile=tile, sheet=sheet)

    def plate(self, pts, col):
        """One flat face (three-space points in order, its front counter-clockwise) of material col, as it is."""
        USED.setdefault(self.name, set()).add(col)
        o = len(self.V)
        self.V.extend(tuple(p) for p in pts)
        self.F.append(tuple(range(o, o + len(pts))))
        self.fc.append(tuple(int(MAT[col][0][i:i + 2], 16) / 255 for i in (1, 3, 5)) + tuple(MAT[col][1:3]))
        self.ft.append(2 * SURF[surf_of(col)] / 15)
        self.ff.append(True)
        self.fuv.append(None)
        self.fmat.append(None)
        self.__dict__.setdefault("fm", []).append((len(self.F) - 1, len(self.F), col))

    def settle(self, step=0.02, passes=12):
        """Two parts with a face in one plane flicker against each other: the one added later (the detail on the wall) comes
        `step` m forward there, until none are left. Returns how many pairs there were at first and are left."""
        import numpy as np
        from mathutils.geometry import tessellate_polygon
        import surface_audit
        surface_audit.GAP = GAP = 0.008  # (twice the audit's: the pack rounds the corners by some mm)
        fights = surface_audit.fights
        up = list(range(len(self.V)))  # (a part here: faces that hang together, a loft of six steps is six)

        def top(x):
            while up[x] != x:
                up[x] = up[up[x]]
                x = up[x]
            return x
        for f in self.F:
            for i in f[1:]:
                up[top(i)] = top(f[0])
        order = {}
        whole = np.array([order.setdefault(top(f[0]), len(order)) for f in self.F])
        first = None
        for _ in range(passes):
            V = np.array(self.V, float)
            T, face = [], []
            for k, f in enumerate(self.F):
                tri = [(0, 1, 2)] if len(f) == 3 else tessellate_polygon([[self.V[i] for i in f]])
                n = np.array(sum((Vector(self.V[a]).cross(Vector(self.V[b])) for a, b in zip(f, f[1:] + f[:1])), Vector()))  # noqa: F821
                for t in tri:
                    t = [f[i] for i in t]
                    if np.dot(np.cross(V[t[1]] - V[t[0]], V[t[2]] - V[t[0]]), n) < 0:
                        t.reverse()
                    T.append(t)
                    face.append(k)
            P, face = V[np.array(T)], np.array(face)
            part = whole[face]
            N = np.cross(P[:, 1] - P[:, 0], P[:, 2] - P[:, 0])
            N /= np.maximum(np.linalg.norm(N, axis=1), 1e-12)[:, None]
            seen = fights(P, part.tolist())[0]
            first = len(seen) if first is None else first
            if not seen:
                break
            move = {}  # (vertex -> its ways: a corner goes with each of its faces; a part's plane once a pass, however many it meets there)
            for plane in {(int(part[max(i, j)]), *np.round(N[max(i, j)], 2), round(float(N[max(i, j)] @ P[max(i, j), 0]), 2)): max(i, j) for i, j, _, _ in seen}.values():
                n, d = N[plane], N[plane] @ P[plane, 0]
                for q in np.nonzero((part == part[plane]) & (N @ n > 0.9995) & (np.abs(P[:, 0] @ n - d) < GAP))[0]:
                    for i in T[q]:
                        move.setdefault(i, {})[tuple(np.round(n, 2))] = n
            for i, ways in move.items():
                self.V[i] = tuple(V[i] + sum(ways.values()) * step)
        return first, len(seen)

    def build(self, collection):
        print("  %s: %d pairs of faces in one plane, %d left" % (self.name, *self.settle()))
        r = super().build(collection)
        r["tint"] = []  # (no paint tints: the alpha is the surface class)
        # the body's footprint for the placement checks: the convex hull (map frame from the origin: x east, y north) of
        # the vertices above min(6 m, 0.4 × the height), so ground context (paving, steps, fences, lamps) is left out
        h = r["min"][1] + min(6.0, 0.4 * r["size"][1])
        r["foot"] = [[round(x, 1), round(y, 1)] for x, y in hull([(v[0], -v[2]) for v in self.V if v[1] > h])]
        return r


def hull(pts):
    """Convex hull of 2D points, counter-clockwise (monotone chain)."""
    pts = sorted(set(pts))
    if len(pts) < 3:
        return pts

    def half(ps):
        out = []
        for p in ps:
            while len(out) > 1 and (out[-1][0] - out[-2][0]) * (p[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (p[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(p)
        return out[:-1]
    return half(pts) + half(pts[::-1])


def landmark(name, scene, key, note="", ao_r=None, night=None, pack=None, at=None):
    """Register a model for the landmarks.json row of `scene` whose Wikidata id (or name when it has none) is key
    (scene "vn": a row outside the scenes; pack is then required). night: None (dark) or "flood" (lit at night: the
    scene floodlights it). at: (x, y) scene metres for a place with no registry row (a square, a fountain): kit.json
    then gives it "place" instead of "landmark" (world.js places it)."""
    if scene == "vn" and not pack:
        raise SystemExit(f"vnkit_lm: {name}: a place outside the scenes needs its own pack (lma-vn-<site>)")

    def deco(fn):
        LMREG.append((fn, name, scene, key, dict(note=note, ao_r=ao_r, night=night, pack=pack or f"lma-{scene}", at=at)))
        return fn
    return deco


def row(scene, key):
    for r in _REG:
        if (r["scene"] or "vn") == scene and (r["wd"] == key or r["name"] == key):
            return r
    raise SystemExit(f"vnkit_lm: no landmarks.json row for {scene}:{key} (rebuild pipeline.build.game_landmarks)")


# --- places outside the scenes: OSM ways of tools/blender/lm/sites.json (map frame, metres from the site's lon/lat) -----
def way(site, osm):
    """The points of OSM way `osm` in sites.json[site] (map frame, the closing point dropped)."""
    for w in SITES[site]["ways"]:
        if w["osm"] == osm:
            p = list(zip(w["pts"][0::2], w["pts"][1::2]))
            return p[:-1] if w["closed"] else p
    raise SystemExit(f"vnkit_lm: no {osm} in sites.json[{site}] (rerun tools/blender/osm_sites.py)")


def area_centroid(p):
    a = cx = cy = 0.0
    for i in range(len(p)):
        (x0, y0), (x1, y1) = p[i - 1], p[i]
        c = x0 * y1 - x1 * y0
        a += c
        cx += (x0 + x1) * c
        cy += (y0 + y1) * c
    return (cx / (3 * a), cy / (3 * a)) if abs(a) > 1e-9 else (sum(x for x, _ in p) / len(p), sum(y for _, y in p) / len(p))


def anchor(A, site, osm, at=None):
    """Put the model's origin at the area centroid of OSM way `osm` (or at=(x, y), site metres) and record it for the
    country layer (kit.json landmark.osm / lon / lat). Returns (cx, cy): subtract it from site points (rel())."""
    S = SITES[site]
    cx, cy = at if at else area_centroid(way(site, osm))
    ky = 6371008.8 * pi / 180
    kx = ky * cos(radians(S["lat"]))
    A.place = dict(osm=osm, lon=round(S["lon"] + cx / kx, 7), lat=round(S["lat"] + cy / ky, 7))
    return cx, cy


def rel(p, c):
    return [(x - c[0], y - c[1]) for x, y in p]


# --- bridge decks: a raised deck the scene's streets and walkers follow (kit.json landmark.deck; landmarks.js deckLift) -
def deck_h(prof, u):
    """Deck height at u (m along the bridge) of prof [[u, h]…] (u ascending): cosine-eased between points, 0 outside."""
    if u <= prof[0][0] or u >= prof[-1][0]:
        return prof[0][1] if u <= prof[0][0] else prof[-1][1]
    for (u0, h0), (u1, h1) in zip(prof, prof[1:]):
        if u0 <= u <= u1:
            return h0 + (h1 - h0) * (1 - cos(pi * (u - u0) / (u1 - u0))) / 2
    return 0.0


def set_deck(A, cx, cy, bearing, half_w, prof):
    """Record the deck: centre (cx, cy: map metres from the model's origin), bearing (radians) of +u, half width, the
    height profile along u (its ends at 0: they meet the street)."""
    A.deck = dict(cx=round(cx, 2), cy=round(cy, 2), bearing=round(bearing, 5), half_w=half_w,
                  prof=[[round(u, 2), round(h, 2)] for u, h in prof])


# --- footprint helpers: map frame (x east, y north) relative to the row's x, y → three (x, z = -y) --------------------
def pts(flat, L):
    return [(flat[i] - L["x"], flat[i + 1] - L["y"]) for i in range(0, len(flat) - 1, 2)]


def ring(L):
    return pts(L["ring"], L) if L.get("ring") else None


def parts(L):
    """[(h, min_h, roof, roof_h, colour, roof_colour, ring (map frame, relative))…]"""
    return [(p[0], p[1], p[2], p[3], p[4], p[5], pts(p[6:], L)) for p in L.get("parts", [])]


def to3(p):
    return [(x, -y) for x, y in p]


def extrude(A, poly, y0, h, col, **kw):
    """Prism of a map-frame polygon from y0 up by h (counter-clockwise or not: Asset.add fixes the winding)."""
    A.add(prism(to3(poly), h, y0), col, **kw)  # noqa: F821


def frame(bearing, cx=0.0, cy=0.0, y=0.0):
    """Matrix from a 'building frame' (front facing +z, x to its right... as built in the kit) to the model frame: the
    front faces compass bearing `bearing` (radians, 0 north, east positive), centre at map cx, cy."""
    return M(cx, y, -cy, 0, pi - bearing, 0)  # noqa: F821


def obb(poly):
    """Minimum-area rectangle of a map-frame polygon → (bearing of the long side, length, width, cx, cy)."""
    best = None
    n = len(poly)
    for i in range(n):
        (x0, y0), (x1, y1) = poly[i - 1], poly[i]
        a = atan2(x1 - x0, y1 - y0)
        ca, sa = cos(a), sin(a)
        us = [x * sa + y * ca for x, y in poly]
        vs = [x * ca - y * sa for x, y in poly]
        L, W = max(us) - min(us), max(vs) - min(vs)
        if best is None or L * W < best[0]:
            uc, vc = (max(us) + min(us)) / 2, (max(vs) + min(vs)) / 2
            cx, cy = uc * sa + vc * ca, uc * ca - vc * sa
            best = (L * W, a, L, W, cx, cy) if L >= W else (L * W, a + pi / 2, W, L, cx, cy)
    return best[1] % (2 * pi), best[2], best[3], best[4], best[5]


# --- material assignment in the .blend and the preview renders ---------------------------------------------------------
def srgb_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


_TEX = {}


def surf_image(surf):
    """The surface's detail texture (tools/lm_textures.py, drawn here with Blender's numpy) as a packed image."""
    import bpy
    import numpy as np
    if surf not in _TEX:
        sys.path.insert(0, os.path.join(ROOT, "tools"))  # noqa: F821
        import lm_textures as LT
        a = LT.maps(surf)[0]
        n = a.shape[0]
        im = bpy.data.images.new("lmtex_" + surf, n, n)
        rgba = np.concatenate([a[::-1], np.ones((n, n, 1))], -1)  # (Blender's rows start at the bottom)
        im.pixels.foreach_set(rgba.astype(np.float32).ravel())
        im.pack()
        _TEX[surf] = (im, LT.TILE_M[surf])
    return _TEX[surf]


def blend_materials(ob, A):
    """Principled BSDF materials on the object's faces: base colour = the vertex colours with their AO (as the game)
    × the surface's detail texture, box-projected in object space at its tile size (as the game's triplanar), with a
    bump from it."""
    import bpy
    by_hex = {v[0]: k for k, v in MAT.items()}  # (faces added other than by add / plate: named by their colour)
    names = [by_hex.get("#%02x%02x%02x" % tuple(round(x * 255) for x in c[:3]), "other") for c in A.fc]
    for i0, i1, nm in getattr(A, "fm", []):
        names[i0:i1] = [nm] * (i1 - i0)
    order = sorted(set(names))
    for nm in order:
        m = bpy.data.materials.get("lm_" + nm)
        if m is None:
            m = bpy.data.materials.new("lm_" + nm)
            nt = m.node_tree
            p = nt.nodes["Principled BSDF"]
            hexc, rough, metal = MAT.get(nm, ("#888888", 0.8, 0.0))[:3]
            p.inputs["Roughness"].default_value = rough
            p.inputs["Metallic"].default_value = metal
            a = nt.nodes.new("ShaderNodeVertexColor")
            a.layer_name = "Col"
            surf = surf_of(nm) if nm in MAT else "plain"
            if SURF[surf] >= 1:
                im, tile = surf_image(surf)
                tc = nt.nodes.new("ShaderNodeTexCoord")
                mp = nt.nodes.new("ShaderNodeMapping")
                mp.inputs["Scale"].default_value = (1 / tile,) * 3
                tx = nt.nodes.new("ShaderNodeTexImage")
                tx.image, tx.projection, tx.projection_blend = im, "BOX", 0.25
                mul = nt.nodes.new("ShaderNodeMix")
                mul.data_type, mul.blend_type = "RGBA", "MULTIPLY"
                mul.inputs["Factor"].default_value = 1.0
                gain = nt.nodes.new("ShaderNodeMix")
                gain.data_type, gain.blend_type = "RGBA", "MULTIPLY"
                gain.inputs["Factor"].default_value = 1.0
                gain.inputs[7].default_value = (1 / 0.925, 1 / 0.925, 1 / 0.925, 1)
                bump = nt.nodes.new("ShaderNodeBump")
                bump.inputs["Strength"].default_value = 0.35
                bump.inputs["Distance"].default_value = 0.02
                nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
                nt.links.new(mp.outputs["Vector"], tx.inputs["Vector"])
                nt.links.new(a.outputs["Color"], mul.inputs[6])
                nt.links.new(tx.outputs["Color"], mul.inputs[7])
                nt.links.new(mul.outputs[2], gain.inputs[6])
                nt.links.new(gain.outputs[2], p.inputs["Base Color"])
                nt.links.new(tx.outputs["Color"], bump.inputs["Height"])
                nt.links.new(bump.outputs["Normal"], p.inputs["Normal"])
            else:
                nt.links.new(a.outputs["Color"], p.inputs["Base Color"])
            m.diffuse_color = tuple(srgb_lin(int(hexc[i:i + 2], 16) / 255) for i in (1, 3, 5)) + (1,)
        ob.data.materials.append(m)
    idx = {nm: i for i, nm in enumerate(order)}
    ob.data.polygons.foreach_set("material_index", [idx[n] for n in names])


def preview(objs, out_dir, rows):
    """Renders of every model (EEVEE, sun + sky): 3/4 from its front side, from above-behind, and near its front →
    out_dir/<name>_<view>.png."""
    import bpy
    from mathutils import Vector
    S = bpy.context.scene
    S.render.engine = "BLENDER_EEVEE"
    S.render.resolution_x, S.render.resolution_y = 960, 640
    S.view_settings.view_transform = "Standard"  # (the game's plain sRGB output, closer than AgX's washed colours)
    w = bpy.data.worlds.new("sky")
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.55, 0.68, 0.85, 1)
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.45
    S.world = w
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = 35
    cam.data.clip_end = 5000
    S.collection.objects.link(cam)
    S.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 2.2
    sun.rotation_euler = (0.75, 0.25, -0.9)
    S.collection.objects.link(sun)
    g = bpy.data.meshes.new("ground")
    g.from_pydata([(-3000, -3000, 0), (3000, -3000, 0), (3000, 3000, 0), (-3000, 3000, 0)], [], [(0, 1, 2, 3)])
    gm = bpy.data.materials.new("ground")
    gm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.32, 0.30, 0.26, 1)
    g.materials.append(gm)
    go = bpy.data.objects.new("ground", g)
    S.collection.objects.link(go)
    os.makedirs(out_dir, exist_ok=True)
    for o in objs:
        for p in objs:
            p.hide_render = p is not o
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        ctr = sum(bb, Vector()) / 8
        size = max((max(v[i] for v in bb) - min(v[i] for v in bb)) for i in range(3))
        f = rows.get(o.name, {}).get("front", 0.0)  # bearing the front faces
        fx, fy = sin(f), cos(f)  # Blender: x east, y north
        for tag, (a, el, dist, fwd) in {"front": (0.55, 0.22, 1.9, 0), "aerial": (2.4, 0.75, 1.8, 0),
                                         "near": (0.35, 0.1, 0.75, 0.3)}.items():
            dx, dy = fx * cos(a) - fy * sin(a), fy * cos(a) + fx * sin(a)
            d = Vector((dx * cos(el), dy * cos(el), sin(el))).normalized()
            tgt = ctr + Vector((fx, fy, 0)) * size * fwd  # (near: toward the front)
            cam.location = tgt + d * size * dist
            cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
            S.render.filepath = os.path.join(out_dir, f"{o.name}_{tag}.png")
            bpy.ops.render.render(write_still=True)


# --- build ---------------------------------------------------------------------------------------------------------------
def build():
    import bpy
    args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    prev = args[args.index("--preview") + 1] if "--preview" in args else None
    only = args[args.index("--only") + 1].split(",") if "--only" in args else []  # asset names
    want = [a for a in args if a not in ("--preview", "--only", prev) and a.split(",") != only] + only  # scenes ("vn"), packs or assets
    mods = [os.path.join(HERE, f) for f in sorted(os.listdir(HERE)) if f.startswith("lm_") and f.endswith(".py")]
    if os.path.isdir(os.path.join(HERE, "lm")):
        mods += [os.path.join(HERE, "lm", f) for f in sorted(os.listdir(os.path.join(HERE, "lm"))) if f.endswith(".py")]
    for f in mods:
        exec(compile(open(f).read(), os.path.basename(f), "exec"), globals())  # noqa: S102
    if want:
        if only and not prev:  # (one model: into the pack of its own that tools/kit_split.py gave it)
            had = json.load(open(os.path.join(OUT, "kit.json")))["assets"]  # noqa: F821
            for r in LMREG:
                if r[1] in only:
                    r[4]["pack"] = had[r[1]]["pack"]
        elif any(r[1] in want for r in LMREG) and not prev:
            raise SystemExit("vnkit_lm: asset names need --only or --preview")
        LMREG[:] = [r for r in LMREG if r[2] in want or r[4]["pack"] in want or r[1] in want]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    by_scene, rows = {}, {}
    for fn, name, scene, key, kw in LMREG:
        L = {"x": kw["at"][0], "y": kw["at"][1], "id": None} if kw["at"] else row(scene, key)
        A = LmAsset(name, kw["pack"], ao_r=kw["ao_r"], note=kw["note"])
        A.front, A.place, A.deck = 0.0, None, None
        A.hide = []  # [[(x, y)…]…] map frame from the row's x, y: scene blocks whose middle lies inside are dropped
        A.rail = None  # (height m, [(x, y)…] map frame from the row's x, y): a rail deck the world lifts rails and trains onto
        A.site = None  # (OSM ref, width m) of the ground the model brings with it (an islet) when wider than the outline
        A.trees = []  # [(x, y, z, kit tree asset, height m)]: kit trees the game stands in the model (not in its mesh)
        fn(A, L)
        if scene == "vn" and not A.place:
            raise SystemExit(f"vnkit_lm: {name} is outside the scenes: call anchor() to record where it stands")
        rows[name] = dict(L=L, kw=kw, front=A.front, key=key, scene=scene, place=A.place, deck=A.deck, site=A.site, trees=A.trees)
        by_scene.setdefault(kw["pack"], []).append(A)
    kit_path = os.path.join(OUT, "kit.json")  # noqa: F821
    kit = json.load(open(kit_path))
    objs = []
    for pack, assets in sorted(by_scene.items()):
        col = bpy.data.collections.new(pack)
        bpy.context.scene.collection.children.link(col)
        recs = []
        for A in assets:
            r = A.build(col)
            if A.hide:  # (GLB node extras: the world reads them from the loaded asset)
                r["hide"] = [[round(v, 2) for p in ring for v in p] for ring in A.hide]
            if A.rail:
                r["rail"] = [A.rail[0]] + [round(v, 2) for p in A.rail[1] for v in p]
            ob = col.objects[A.name]
            blend_materials(ob, A)
            objs.append(ob)
            recs.append(r)
        if prev:
            continue
        by_hex = {v[0]: k for k, v in MAT.items()}
        for A, r in zip(assets, recs):
            has_mat_prim = any(pr.get("material") is not None for pr in r.get("primitives") or ()) or r.get("material") is not None
            if r.get("rm") or has_mat_prim or getattr(A, "pbr", False):
                names = [by_hex.get("#%02x%02x%02x" % tuple(round(x * 255) for x in c[:3]), "other") for c in A.fc]
                for i0, i1, nm in getattr(A, "fm", []):
                    names[i0:i1] = [nm] * (i1 - i0)
                ob = col.objects[A.name]
                existing_rm = r.get("rm")
                fuv = getattr(A, "fuv", ())
                rms = []
                idx = 0
                for p in ob.data.polygons:
                    pi = p.index
                    is_trim = pi < len(fuv) and fuv[pi] is not None
                    nm = names[pi] if pi < len(names) else "other"
                    for _ in p.loop_indices:
                        if is_trim and existing_rm and idx < len(existing_rm):
                            rms.append(existing_rm[idx])
                        elif nm in MAT:
                            rms.append(tuple(MAT[nm][1:3]))
                        elif existing_rm and idx < len(existing_rm):
                            rms.append(existing_rm[idx])
                        else:
                            rms.append((0.8, 0.0))
                        idx += 1
                if len(rms) != len(r.get("loops", ())):
                    rms = [(0.8, 0.0)] * len(r["loops"])
                r["rm"] = rms
                r.setdefault("attrs", {})["_RM"] = {"componentType": 5121, "normalized": True, "type": "VEC2", "values": rms}
        tmp = os.path.join(OUT, f"_{pack}.glb")  # noqa: F821
        raw = write_glb(recs, tmp, **trim_glb_resources(recs))  # noqa: F821
        os.remove(tmp)
        gz = gzip.compress(raw, 9, mtime=0)
        with open(os.path.join(OUT, f"{pack}.glb.gz"), "wb") as f:  # noqa: F821
            f.write(gz)
        kit["packs"][pack] = {"file": f"{pack}.glb.gz", "bytes": len(gz), "glb_bytes": len(raw),
                              "assets": [r["name"] for r in recs]}
        for k in [k for k, v in kit["assets"].items() if v["pack"] == pack]:
            del kit["assets"][k]
        for r in recs:
            m = rows[r["name"]]
            sc_ = None if m["scene"] == "vn" else m["scene"]
            where = ({"place": {"scene": sc_, "key": m["key"], "x": m["L"]["x"], "y": m["L"]["y"], "front": round(m["front"], 4)}}
                     if m["kw"]["at"] else
                     {"landmark": {"scene": sc_, "key": m["key"], "id": m["L"]["id"], "front": round(m["front"], 4),
                                   **(m["place"] or {}), **({"deck": m["deck"]} if m["deck"] else {}),
                                   **({"site": [m["site"][0], round(m["site"][1], 1)]} if m["site"] else {}),
                                   **({"trees": [[round(x, 2), round(y, 2), round(z, 2), k, round(h, 2)] for x, y, z, k, h in m["trees"]]}
                                      if m["trees"] else {})}})
            is_pbr = bool(r.get("rm")) or any(pr.get("material") is not None for pr in r.get("primitives") or ()) or r.get("material") is not None
            e = {"pack": pack, "size": r["size"], "min": r["min"], "foot": r["foot"], "verts": r["verts"], "tris": r["tri_count"],
                 "tint": r["tint"], "note": r["note"], "lod": 0, **({"pbr": True} if is_pbr else {}), **where,
                 "materials": {k: list(MAT[k][:3]) + [surf_of(k)] for k in sorted(USED.get(r["name"], ()))}}
            if m["kw"]["night"]:
                e["night"] = m["kw"]["night"]
            kit["assets"][r["name"]] = e
        scene = rows[recs[0]["name"]]["scene"]
        if scene != "vn":
            sc = kit["scenes"].setdefault(scene, [])
            if pack not in sc:
                sc.insert(0, pack)
        print(f"pack {pack}: {len(recs)} assets, glb {len(raw)} B, gz {len(gz)} B")
    if prev:
        preview(objs, prev, rows)
        return
    kit["packs"] = dict(sorted(kit["packs"].items()))
    kit["assets"] = dict(sorted(kit["assets"].items()))
    kit["scenes"] = dict(sorted(kit["scenes"].items()))
    kit["total_bytes"] = sum(p["bytes"] for p in kit["packs"].values())
    with open(kit_path, "w") as f:
        json.dump(kit, f, indent=1, ensure_ascii=False)
        f.write("\n")
    write_table(kit)  # noqa: F821
    if not want:
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "vnkit_lm.blend"), compress=True)


build()
