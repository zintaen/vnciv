"""The role-play kit's "signals" pack: the traffic light (catalog prop.street.traffic_light), one model for the scenes and
the street tiles (world/heads.js places one per approach of a signalled junction; systems/signals.js lights the lens of
the phase core/graph.js lightAt gives).

    blender -b --factory-startup -P tools/blender/vnkit_sig.py      # → web/assets/game/signals.glb.gz + kit.json
    python3 tools/kitpacks.py explode

vnkit_n.py's helpers and build() are executed here without its assets (its registry is emptied); kit.json gets only
the "signals" pack entry. Conventions as vnkit.py: metres, facing +z, origin on the ground. The lenses are drawn dark;
kit.json assets.traffic_light.lights = {red, yellow, green: [[x, y, z]]} (model metres, the lens centres just in front
of the face) and lights.r (the lens radius): the run time draws the lit lens there. Red over yellow over green, a
three-aspect head on a side post as Vietnamese junctions have them; original work made in code."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
_n = open(os.path.join(HERE, "vnkit_n.py")).read().rstrip()
if not _n.endswith("build()"):
    raise SystemExit("vnkit_sig.py: vnkit_n.py no longer ends with build()")
exec(compile(_n[: -len("build()")], "vnkit_n.py", "exec"))  # noqa: S102 (our own file)
REG.clear()  # noqa: F821
PLATES.clear()  # noqa: F821
LIGHTS.clear()  # noqa: F821
PACK = "signals"
LENS_Y, LENS_R, FACE_Z = (3.02, 2.72, 2.42), 0.105, 0.235


@asset("traffic_light", PACK, note="đèn tín hiệu giao thông: a three-aspect head (red over yellow over green) on a grey side post, "  # noqa: F821
       "black housing with visors, ~3.3 m; lights = the lens centres the run time lights by phase")
def traffic_light(A):
    cyy(A, 0.055, 0.07, 3.3, 0, 0, 0, "#7d8186", 8)  # noqa: F821 (the post)
    cyy(A, 0.13, 0.15, 0.06, 0, 0, 0, "#62666b", 8)  # noqa: F821 (its foot)
    bxy(A, 0.5, 1.12, 0.03, 0, 2.16, 0.07, "#1b1d20")  # noqa: F821 (the back plate)
    bxy(A, 0.32, 0.98, 0.2, 0, 2.23, 0.18, "#25282c")  # noqa: F821 (the housing)
    for y, col in zip(LENS_Y, ("#4a1d1a", "#4a3a14", "#173b22")):
        A.add(cyl(LENS_R, LENS_R, 0.02, 14), col, M(0, y, FACE_Z + 0.04, pi / 2, 0, 0))  # noqa: F821 (a dark lens)
        A.add(box(0.27, 0.025, 0.13), "#25282c", M(0, y + LENS_R + 0.02, FACE_Z + 0.1, -0.25, 0, 0))  # noqa: F821 (its visor)
    LIGHTS["traffic_light"] = {k: [[0, y, round(FACE_Z + 0.055, 3)]] for k, y in zip(("red", "yellow", "green"), LENS_Y)} | {"r": LENS_R}  # noqa: F821


build()  # noqa: F821
