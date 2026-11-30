"""Stream culture3d: the role-play kit's iconic objects and small structures, made close to the real thing.

Not run on its own: vnkit.py executes this file in its namespace just before main() (so every helper there - box, cyl,
lathe, sweep, M, wheel, rider, hull, ... - is in scope), and vnkit_v.py / vnkit_n.py run vnkit.py's text, so they get it
too. Two things happen here:

* replace(id, pack, ...) swaps the model of an existing id (same id, same pack, same paints: world.js, ride.js and
  vehicles_v.js keep working). The function is also bound to its global name, so models that call it (veh_cargo calls
  veh_underbone) get the new one.
* @asset(id, CPACK + "-street" | "-village" | "-home" | "-water" | "-rail") adds new models to the culture-* packs
  (loaded by need, not in kit.json "core": city streets, villages, homes and festivals, waterside, rail).

The models are split by group: vnkit_c_road.py (vehicles, trains, cable cars), vnkit_c_boat.py (boats),
vnkit_c_street.py (street culture, village, Tết, signs), vnkit_c_foliage.py (trees, palms, bamboo and crops on leaf cards;
the lazy "cover" pack). Order and the rule that ranks them: tools/culture3d_rank.py.

Conventions as vnkit.py (metres, +z forward, origin on the ground, COLOR_0 = colour x baked AO, alpha = tint / 2), plus:
materials by name from vnkit_lib.MAT (colour, roughness, metalness -> GLB _RM), and Asset(wear=...) baked grime.
Proportions come from published measurements; each group file cites its sources next to the numbers.

Preview without writing any pack:  blender -b --factory-startup -P tools/blender/vnkit_c_sheet.py -- OUT_DIR [id ...]
"""
from vnkit_lib import MAT  # noqa: F401,E402  (re-exported for the group files)

CPACK = "culture"
OVR = {}  # id -> (fn, kw): models replaced here
_asset0 = asset  # noqa: F821 (vnkit.py)


def asset(name, pack, **kw):  # noqa: F811 - later registrations (vnkit_v.py, vnkit_n.py) of a replaced id get ours
    if name in OVR:
        fn, kw2 = OVR[name]

        def deco(orig):
            _asset0(name, pack, **kw2)(fn)
            return orig
        return deco
    return _asset0(name, pack, **kw)


def replace(name, pack, **kw):
    """Decorator: this model replaces id `name` (kept in `pack`)."""
    def deco(fn):
        OVR[name] = (fn, kw)
        for i, (f, n, p, k) in enumerate(REG):  # noqa: F821 already registered (vnkit.py's own models)
            if n == name:
                if p != pack:
                    raise SystemExit(f"vnkit_c: {name} is in pack {p}, not {pack}")
                REG[i] = (fn, n, p, kw)  # noqa: F821
        globals()[name] = fn
        return fn
    return deco


_HERE_C = os.path.dirname(os.path.abspath(__file__))  # noqa: F821
# VNKIT_C_PARTS=road,boat limits the parts loaded (previews while another part is being edited); builds load all
for _part in [f"vnkit_c_{p}.py" for p in os.environ.get("VNKIT_C_PARTS", "road,boat,street,foliage").split(",")]:  # noqa: F821
    _pp = os.path.join(_HERE_C, _part)  # noqa: F821
    if os.path.exists(_pp):  # noqa: F821
        exec(compile(open(_pp).read(), _part, "exec"))  # noqa: S102
