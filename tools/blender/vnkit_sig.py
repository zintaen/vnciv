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


@asset("traffic_light", PACK, wear=0.2, note="đèn tín hiệu giao thông: a three-aspect head (red over yellow over green) on a galvanized post with concrete plinth, "  # noqa: F821
       "target backplate, black housings & curved hooded visors, ~3.3 m; lights = the lens centres the run time lights by phase")
def traffic_light(A):
    cyy(A, 0.14, 0.16, 0.07, 0, 0.0, 0, "concrete", 12)  # noqa: F821
    cyy(A, 0.11, 0.11, 0.03, 0, 0.07, 0, "steel_dark", 10)  # noqa: F821
    cyy(A, 0.055, 0.07, 3.30, 0, 0.0, 0, "galv", 12)  # noqa: F821
    bxy(A, 0.06, 0.24, 0.025, 0, 0.90, 0.065, "steel_dark")  # noqa: F821 (handhole)
    cyy(A, 0.07, 0.07, 0.04, 0, 3.28, 0, "steel_dark", 12)  # noqa: F821
    # Mounting brackets from post to signal head
    for y in (2.32, 3.10):
        bxy(A, 0.09, 0.05, 0.14, 0, y, 0.06, "galv")  # noqa: F821
    # Target backplate with thin reflective white border
    bxy(A, 0.52, 1.14, 0.02, 0, 2.15, 0.06, "sign_white")  # noqa: F821
    bxy(A, 0.49, 1.11, 0.03, 0, 2.15, 0.07, "plastic_black")  # noqa: F821
    # Signal head housing + individual aspect bezels & curved hooded visors
    A.add(box(0.32, 0.98, 0.20), "steel_dark", M(0, 2.72, 0.18), bev=0.015)  # noqa: F821
    for y, col in zip(LENS_Y, ("#4a1d1a", "#4a3a14", "#173b22")):
        A.add(cyl(LENS_R + 0.025, LENS_R + 0.025, 0.025, 16), "plastic_black", M(0, y, FACE_Z + 0.025, pi / 2, 0, 0))  # noqa: F821
        A.add(cyl(LENS_R, LENS_R, 0.02, 16), col, M(0, y, FACE_Z + 0.04, pi / 2, 0, 0))  # noqa: F821
        # Curved hooded visor over the top 200 deg of each lens (closed quad strip, zero non-convex caps)
        pts_a = [pi * (-0.12 + 1.24 * k / 8) for k in range(9)]
        r0, r1 = LENS_R + 0.015, LENS_R + 0.030
        V, F = [], []
        for a in pts_a:
            ca, sa = cos(a), sin(a)
            V.extend([
                (r0 * ca, y + r0 * sa, FACE_Z + 0.025),
                (r1 * ca, y + r1 * sa, FACE_Z + 0.025),
                (r1 * ca, y + r1 * sa - 0.02, FACE_Z + 0.185),
                (r0 * ca, y + r0 * sa - 0.02, FACE_Z + 0.185),
            ])
        for k in range(8):
            b0, b1 = k * 4, (k + 1) * 4
            for j in range(4):
                jn = (j + 1) % 4
                F.append((b0 + j, b1 + j, b1 + jn, b0 + jn))
        F.append((0, 3, 2, 1))
        F.append((32, 33, 34, 35))
        A.add((V, F), "plastic_black")  # noqa: F821
    LIGHTS["traffic_light"] = {k: [[0, y, round(FACE_Z + 0.055, 3)]] for k, y in zip(("red", "yellow", "green"), LENS_Y)} | {"r": LENS_R}  # noqa: F821


build()  # noqa: F821
