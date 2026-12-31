# vnkit_d_drain.py: executed inside vnkit_d.py. Pack "drains": the heads of culverts under streets, in parts that
# web/js/ext/game/world/culvert_parts.js puts together (cells side by side, wall above, wings, floor, screen).
# Every part of a head: x along the wall, y up from the culvert's own floor, +z out along the water; the wall's outer face is z = 0.
#
# Sizes: "[9116]" TCVN 9116:2012, table 1: boxes 1.6, 2.0, 2.5, 3.0 m square, walls 160, 200, 250, 300 mm, pieces 1.2 m long,
# also in pairs; "[41]" QCVN 41:2024, 57.2 and 58.3: a wall at a culvert's end 0.2-0.3 m thick, at least 0.5 m over the shoulder,
# painted or with reflectors; "[UTC]" Transport and Communications Science Journal 73/2 (2022), figures 1-2: the wings follow the
# bank at 1 : 1.5. Without a source, chosen: pipes' walls (a tenth of the width), slabs and their stone sides, stones, screens.
import math
import random

CV_T = {1.6: 0.16, 2.0: 0.2, 2.5: 0.25, 3.0: 0.3}
CV_CONC, CV_WET, CV_CUT = "#a19d94", "#6f6b5c", "#57544c"
CV_ROCK = ("#8d8a80", "#7c7a73", "#9a948a", "#86857f", "#8f8674")
CV_DARK = "#33322e"
CV_NOTE = "TCVN 9116:2012, QCVN 41:2024"


def cv_rubble(A, x0, x1, y0, y1, z=0.0, hole=None, seed=1, top=None, m=None, both=0.0, size=0.27):
    """A face of rough stones in mortar over the rectangle, outer face about z (+z): each stone a low pillow of its own shade.
    hole(x, y) → the nearest point outside an opening; top(x): the wall's upper edge there; both: the wall's thickness, stones behind too."""
    rnd = random.Random(seed)
    rows = max(1, round((y1 - y0) / (size * 0.72)))
    n = max(1, round((x1 - x0) / size))
    for side in ((1, -1) if both else (1,)):
        shade = {c: ([], []) for c in CV_ROCK}
        jit = [[rnd.uniform(-0.22, 0.22) for _ in range(n + 2)] for _ in range(rows + 1)]
        lift = [[rnd.uniform(-0.2, 0.2) for _ in range(n + 2)] for _ in range(rows + 1)]
        for j in range(rows):
            off = 0.5 if j % 2 else 0.0
            for i in range(n + (1 if off else 0)):
                P = []
                for a, b in ((0, 0), (1, 0), (1, 1), (0, 1)):
                    u = max(0.0, min(n, i + a - off + (jit[j + b][min(n + 1, i + a)] if 0 < i + a - off < n else 0)))
                    v = j + b + (lift[j + b][min(n + 1, i + a)] if 0 < j + b < rows else 0)
                    x, y = x0 + (x1 - x0) * u / n, y0 + (y1 - y0) * v / rows
                    if top:
                        y = min(y, top(x) - 0.004)
                    P.append((x, y))
                if hole:
                    Q = [hole(*p) for p in P]
                    if sum(q != p for q, p in zip(Q, P)) == 4:
                        continue
                    P = Q
                area = abs(sum(P[k][0] * P[(k + 1) % 4][1] - P[(k + 1) % 4][0] * P[k][1] for k in range(4))) / 2
                if area < 0.004:
                    continue
                cx, cy = sum(p[0] for p in P) / 4, sum(p[1] for p in P) / 4
                h, V, F = rnd.uniform(0.012, 0.032), *shade[rnd.choice(CV_ROCK)]
                o = len(V)
                zz = (lambda d: z + d) if side > 0 else (lambda d: z - both - d)
                for k, d in ((0.93, -0.01), (0.86, h * 0.75)):  # (a mortar joint of about 2 cm stays between two stones)
                    V += [(cx + (x - cx) * k, cy + (y - cy) * k, zz(d)) for x, y in P]
                V += [(cx, cy, zz(h)), (cx, cy, zz(-0.01))]
                S = [f for k in range(4) for f in ((o + k, o + (k + 1) % 4, o + 4 + (k + 1) % 4, o + 4 + k), (o + 4 + k, o + 4 + (k + 1) % 4, o + 8), (o + (k + 1) % 4, o + k, o + 9))]
                F += S if side > 0 else [tuple(reversed(f)) for f in S]
        for c, (V, F) in shade.items():
            if F:
                A.add((V, F), c, m, flat=True, rough=0.92)


def cv_wall(A, x0, x1, y0, y1, d=0.3, col=None, m=None):
    """A concrete (or mortar) wall behind its outer face, its foot darker where the water stands."""
    wet = y0 + 0.75 if y0 < 0 else y0
    k = m if m is not None else M()
    if wet > y0:
        A.add(panel(x1 - x0, min(wet, y1) - y0, d), CV_WET, k @ M((x0 + x1) / 2, (y0 + min(wet, y1)) / 2, -d / 2), rough=0.9)
    if y1 > wet:
        A.add(panel(x1 - x0, y1 - wet, d), col or CV_CONC, k @ M((x0 + x1) / 2, (wet + y1) / 2, -d / 2), rough=0.93)


def cv_ring(A, D, t, z0, z1, col, wet=True):
    """A pipe's wall from z0 to z1, its floor darker than its roof."""
    r, R, n = D / 2, D / 2 + t, 28
    for part, c in (((0.0, 1.0), CV_WET), ((1.0, 2.0), col)) if wet else (((0.0, 2.0), col),):
        a = [pi + part[0] * pi + (part[1] - part[0]) * pi * i / (n // 2 if wet else n) for i in range((n // 2 if wet else n) + 1)]
        a = [q - 0.0 for q in a]
        sec = lambda z: [(R * cos(q), r + R * sin(q), z) for q in a] + [(r * cos(q), r + r * sin(q), z) for q in reversed(a)]  # noqa: E731
        A.add(loft([sec(z0), sec(z1)]), c, rough=0.9)


for _D in (0.6, 1.0, 1.5):
    for _s in (False, True):
        @asset(f"cv_pipe_{round(_D * 10):02d}{'_s' if _s else ''}", "drains", wear=0.6, note=f"cống tròn D{round(_D * 1000)}, mặt {'đá xây' if _s else 'bê tông'}: The mouth of a round concrete culvert, {_D:g} m wide inside, in a wall of {'stones in mortar' if _s else 'concrete'}, {_D + 0.7:g} m of wall; pipe wall chosen as a tenth of the width; {CV_NOTE}")
        def cv(A, D=_D, stone=_s):
            t, w, top = D / 10, D / 2 + 0.35, D + 0.25
            R = D / 2 + t
            out = lambda x, y: (x, y) if math.hypot(x, y - D / 2) >= R + 0.004 else (x * (R + 0.005) / max(1e-6, math.hypot(x, y - D / 2)), D / 2 + (y - D / 2) * (R + 0.005) / max(1e-6, math.hypot(x, y - D / 2)))  # noqa: E731
            n = 32  # the wall round the ring: quads from the circle to the rectangle
            ang = sorted({2 * pi * i / n for i in range(n)} | {math.atan2(b - D / 2, a) % (2 * pi) for a in (-w, w) for b in (-0.5, top)})
            for lo, hi, c in ((-0.5, 0.25, CV_WET), (0.25, top, "#8c887e" if stone else CV_CONC)):
                V, F = [], []
                for q in ang:
                    c0, s0 = cos(q), sin(q)
                    k = min((w / abs(c0)) if abs(c0) > 1e-9 else 1e9, ((top - D / 2) / s0) if s0 > 1e-9 else 1e9, ((-0.5 - D / 2) / s0) if s0 < -1e-9 else 1e9)
                    a, b = (R * c0, D / 2 + R * s0), (k * c0, D / 2 + k * s0)
                    V += [(*a, 0.0), (*b, 0.0), (*b, -0.3), (*a, -0.3)]
                N = len(ang)
                mine = [lo <= sum(V[4 * e + f][1] for e in (i, (i + 1) % N) for f in (0, 1)) / 4 < hi for i in range(N)]
                for i in (i for i in range(N) if mine[i]):
                    j = (i + 1) % N
                    F += [(4 * i + f, 4 * i + (f + 1) % 4, 4 * j + (f + 1) % 4, 4 * j + f) for f in range(4)]
                    if not mine[i - 1]:
                        F.append((4 * i, 4 * i + 3, 4 * i + 2, 4 * i + 1))
                    if not mine[j]:
                        F.append((4 * j, 4 * j + 1, 4 * j + 2, 4 * j + 3))
                A.add((V, F), c, rough=0.93)
            if stone:
                cv_rubble(A, -w, w, -0.5, top, 0.0, out, seed=round(D * 10))
            cv_ring(A, D, t, -0.35, 0.06, CV_CONC)
            cv_ring(A, D * 1.0, t * 0.5, 0.06, 0.075, CV_CONC, wet=False)

    @asset(f"cv_pipe_{round(_D * 10):02d}_run", "drains", wear=0.6, ground=False, note=f"lòng cống tròn D{round(_D * 1000)}, một đốt: One piece of a round culvert behind its mouth, {_D:g} m wide, 1.2 m long from z = -0.3; {CV_NOTE}")
    def cv(A, D=_D):
        cv_ring(A, D, D / 10, -1.485, -0.3, CV_DARK, wet=False)
        cv_ring(A, D * 1.02, D * 0.09, -1.5, -1.485, "#1d1c1a", wet=False)


for _W, _t in CV_T.items():
    @asset(f"cv_box_{round(_W * 10)}", "drains", wear=0.6, note=f"cống hộp {_W:g} x {_W:g} m: The mouth of a concrete box culvert {_W:g} m square with walls of {round(_t * 1000)} mm, haunches in its corners; {_W + 2 * _t:g} m of wall; {CV_NOTE}")
    def cv(A, W=_W, t=_t):
        w = W / 2 + t
        for s in (-1, 1):
            cv_wall(A, s * w if s < 0 else W / 2, -W / 2 if s < 0 else w, -0.5, W + t, 0.3)
            for y, c in ((0.0, CV_WET), (W, CV_CONC)):  # haunches of 0.15 m
                q = 1 if y == 0 else -1
                A.add(loft([[(s * W / 2, y, z), (s * (W / 2 - 0.15), y, z), (s * W / 2, y + q * 0.15, z)] for z in (-0.3, 0.0)]), c, rough=0.92)
        cv_wall(A, -W / 2, W / 2, W, W + t, 0.3)
        A.add(panel(W, 0.5, 0.3), CV_WET, M(0, -0.25, -0.15), rough=0.9)
        A.add(box(2 * w, 0.05, 0.02), CV_CONC, M(0, W + t - 0.025, 0.01), rough=0.93)  # the mark of the formwork's last board
        for i in range(1, round(2 * w / 0.9)):  # its joints
            x = -w + i * 2 * w / round(2 * w / 0.9)
            A.add(box(0.012, t - 0.06, 0.006), "#8d897f", M(x, W + t / 2 - 0.03, 0.001), rough=0.95)

    @asset(f"cv_box_{round(_W * 10)}_run", "drains", wear=0.6, ground=False, note=f"lòng cống hộp {_W:g} m, một đốt: One piece of the box culvert behind its mouth, {_W:g} m square, 1.2 m long from z = -0.3, with its joint; {CV_NOTE}")
    def cv(A, W=_W, t=_t):
        for z0, z1, g, c in ((-1.485, -0.3, 0.0, CV_DARK), (-1.5, -1.485, 0.015, "#1d1c1a")):
            r = W / 2 + g
            P = [(-r, -g), (r, -g), (r, W + g), (-r, W + g)]
            Q = [(-r - t, -t), (r + t, -t), (r + t, W + t), (-r - t, W + t)]
            for i in range(4):
                j = (i + 1) % 4
                A.add(loft([[(*P[i], z), (*P[j], z), (*Q[j], z), (*Q[i], z)] for z in (z0, z1)]), c, rough=0.9)
        for sx in (-1, 1):
            for y, q in ((0, 1), (W, -1)):
                A.add(loft([[(sx * W / 2, y, z), (sx * (W / 2 - 0.15), y, z), (sx * W / 2, y + q * 0.15, z)] for z in (-1.485, -0.3)]), CV_DARK, rough=0.9)


for _W, _t in ((1.5, 0.2), (2.0, 0.24), (3.0, 0.3), (4.0, 0.36)):
    @asset(f"cv_slab_{round(_W * 10)}", "drains", wear=0.6, note=f"cống bản {_W:g} m, vách đá xây: The mouth of a slab culvert {_W:g} m wide and 1.5 m high: two walls of stones in mortar, 0.4 m thick, a concrete slab of {round(_t * 1000)} mm on them; {_W + 0.8:g} m of wall; its sizes are chosen, no source found")
    def cv(A, W=_W, t=_t):
        H = 1.5
        for s in (-1, 1):
            a, b = sorted((s * W / 2, s * (W / 2 + 0.4)))
            cv_wall(A, a, b, -0.5, H, 0.3, "#8c887e")
            cv_rubble(A, a, b, -0.5, H, 0.0, seed=round(W * 7) + s)
            cv_rubble(A, 0.0, 0.3, -0.5, H, 0.0, seed=round(W * 9) + s, m=M(s * W / 2, 0, 0, ry=-s * pi / 2) @ M(-0.3 if s > 0 else 0.0))
            A.add(box(0.46, 0.12, 0.34), CV_CONC, M(s * (W / 2 + 0.2), H - 0.06, -0.14), bev=0.008, rough=0.93)  # the sill the slab lies on
        A.add(panel(W + 0.8, t, 0.36), CV_CONC, M(0, H + t / 2, -0.12), rough=0.93)
        A.add(box(W + 0.8, 0.03, 0.02), CV_CUT, M(0, H + 0.02, 0.055), rough=0.95)  # (rust and wet under the drip edge)
        A.add(panel(W, 0.3, 0.3), CV_WET, M(0, -0.15, -0.15), rough=0.9)

    @asset(f"cv_slab_{round(_W * 10)}_run", "drains", wear=0.6, ground=False, note=f"lòng cống bản {_W:g} m, một đoạn: 1.2 m of the slab culvert behind its mouth, {_W:g} m wide, from z = -0.3: stone sides, slab, floor; sizes chosen, no source found")
    def cv(A, W=_W, t=_t):
        for s in (-1, 1):
            A.add(panel(0.4, 1.5, 1.2), CV_DARK, M(s * (W / 2 + 0.2), 0.75, -0.9), rough=0.95)
        A.add(panel(W + 0.8, t, 1.2), CV_DARK, M(0, 1.5 + t / 2, -0.9), rough=0.93)
        A.add(panel(W, 0.2, 1.2), CV_DARK, M(0, -0.1, -0.9), rough=0.93)


for _s in (False, True):
    _e, _v = ("_s", "đá xây") if _s else ("", "bê tông")
    _w = "stones in mortar" if _s else "concrete"

    @asset(f"cv_wall{_e}", "drains", wear=0.6, ground=False, note=f"tường đầu cống {_v}, một mét: 1 m of the head's wall of {_w}, 0.5 m high (stretched up to a quarter), 0.3 m thick; {CV_NOTE}")
    def cv(A, stone=_s):
        A.add(panel(1.0, 0.5, 0.3), "#8c887e" if stone else CV_CONC, M(0.5, 0.25, -0.15), rough=0.93)
        if stone:
            cv_rubble(A, 0.0, 1.0, 0.0, 0.5, seed=5)
        else:
            A.add(box(0.012, 0.5, 0.004), "#8d897f", M(0.5, 0.25, 0.001), rough=0.95)

    for _L in (1, 2):
        @asset(f"cv_wing{_L}{_e}", "drains", wear=0.6, note=f"tường cánh cống {_v}, dài {_L} m: A wing of the head, {_w}, {_L} m along x, 1.5 m high at the head and 0.3 m at its end (stretched to fit), 0.3 m thick, both sides alike; {CV_NOTE}, and the wings' slope from Transport and Communications Science Journal 73/2")
        def cv(A, stone=_s, L=_L):
            top = lambda x: 1.5 - 1.2 * x / L  # noqa: E731
            n = 3 * L
            for lo, hi, c in ((-0.5, 0.25, CV_WET), (0.25, None, "#8c887e" if stone else CV_CONC)):
                A.add(loft([[(L * i / n, lo, 0.0), (L * i / n, lo, -0.3), (L * i / n, hi if hi is not None else top(L * i / n), -0.3), (L * i / n, hi if hi is not None else top(L * i / n), 0.0)] for i in range(n + 1)]), c, rough=0.93)
            if stone:
                cv_rubble(A, 0.0, L, -0.5, 1.5, seed=11 + L, top=top, both=0.3)
            A.add(loft([[(x, top(x) - 0.01, z) for z in (0.04, -0.34)] + [(x, top(x) + 0.07, z) for z in (-0.34, 0.04)] for x in (0.0, L + 0.03)]), CV_CONC, bev=0.008, rough=0.92)  # its coping
            for x in (0.45,) if L == 1 else (0.5, 1.2):  # weep pipes
                for z, a in ((0.02, 1), (-0.32, -1)):
                    A.add(cyl(0.03, 0.03, 0.05, 10), "#c9c6bb", M(x, 0.42, z, rx=pi / 2), rough=0.6)
                    A.add(cyl(0.022, 0.022, 0.052, 8), "#1d1c1a", M(x, 0.42, z + a * 0.001, rx=pi / 2))

    @asset(f"cv_floor{_e}", "drains", wear=0.6, note=f"sân cống {_v}, một mét vuông: 1 m2 of the paved floor before the mouth, {_w}, its top at 0.0, z from 0 to 1; laid side by side")
    def cv(A, stone=_s):
        A.add(panel(1.0, 0.2, 1.0), CV_WET, M(0.5, -0.1, 0.5), rough=0.9)
        if stone:
            cv_rubble(A, 0.0, 1.0, 0.0, 1.0, 0.0, seed=23, m=M(0, 0, 1.0, rx=-pi / 2), size=0.3)
        else:
            A.add(box(1.0, 0.004, 0.012), CV_CUT, M(0.5, 0.001, 0.98))


@asset("cv_coping", "drains", wear=0.6, ground=False, note=f"mũ tường đầu cống, một mét: 1 m of the concrete coping on the head's wall, 0.38 x 0.1 m; {CV_NOTE}")
def cv(A):
    A.add(loft([[(x, 0.0, 0.04), (x, 0.0, -0.34), (x, 0.08, -0.34), (x, 0.1, -0.32), (x, 0.1, 0.02), (x, 0.08, 0.04)] for x in (0.0, 0.5, 1.0)]), CV_CONC, rough=0.92)


@asset("cv_guard", "drains", wear=0.6, ground=False, note=f"tường hộ lan đầu cống, một mét: 1 m of the low wall over the head on the road's edge, 0.25 m thick, 0.5 m over the shoulder, whitewashed; {CV_NOTE}")
def cv(A):
    A.add(panel(1.0, 0.44, 0.25), "#dedcd2", M(0.5, 0.22, -0.15), rough=0.85)
    A.add(panel(1.0, 0.07, 0.31), "#e6e4da", M(0.5, 0.475, -0.15), rough=0.85)
    for z in (-0.0245, -0.2755):  # (road dirt at its foot)
        A.add(box(1.0, 0.09, 0.002), "#b3ab99", M(0.5, 0.045, z), rough=0.95)


@asset("cv_guard_end", "drains", ground=False, note=f"đầu tường hộ lan cống, sơn đỏ, tiêu phản quang: The end of the low wall, 0.4 m along x, rounded, with its red band and two reflectors toward the traffic (+x); {CV_NOTE}")
def cv(A):
    prof = [(0.0, 0.0), (0.4, 0.0), (0.4, 0.36), (0.36, 0.46), (0.28, 0.51), (0.0, 0.51)]
    A.add(loft([[(x, y, z) for x, y in prof] for z in (-0.305, 0.005)]), "#dedcd2", bev=0.01, rough=0.85)
    A.add(box(0.1, 0.38, 0.316), "#b3322c", M(0.17, 0.2, -0.15), rough=0.6)
    for y in (0.15, 0.27):
        A.add(box(0.008, 0.07, 0.1), "alu", M(0.403, y, -0.15), rough=0.4)
        A.add(box(0.004, 0.055, 0.085), "lens_red", M(0.408, y, -0.15), lamp=0)


@asset("cv_grate", "drains", ground=False, note="lưới chắn rác miệng cống, nửa mét: Half a metre of the screen before a mouth in town: flat bars 0.1 m apart on two rails, 1 m high (stretched to fit), leaning back; sizes chosen, no source found")
def cv(A):
    k = M(0, 0, 0.42, rx=-0.32)
    for i in range(5):
        A.add(box(0.012, 1.0, 0.045), "rust", k @ M(0.05 + i * 0.1, 0.5, 0))
    for y in (0.08, 0.92):
        A.add(box(0.5, 0.05, 0.012), "rust", k @ M(0.25, y, -0.028))
    A.add(box(0.5, 0.05, 0.05), "steel_dark", k @ M(0.25, 0.985, 0))


def _cv_shapes(n):
    """What of it is in the way (docs/MODEL_STANDARD.md): boxes [x0, y0, z0, x1, y1, z1]; a wing falls in steps of half a metre."""
    k = n.split("_")
    if k[1] in ("pipe", "box", "slab"):
        w = int(k[2]) / 10
        h, t, foot = (w, w / 10, 0.25) if k[1] == "pipe" else (w, CV_T[w], CV_T[w]) if k[1] == "box" else (1.5, 0.4, {1.5: 0.2, 2.0: 0.24, 3.0: 0.3, 4.0: 0.36}[w])
        if k[-1] == "run":
            return [[-w / 2 - t, 0, -1.5, -w / 2, h, -0.3], [w / 2, 0, -1.5, w / 2 + t, h, -0.3], [-w / 2 - t, h, -1.5, w / 2 + t, h + t, -0.3], [-w / 2 - t, -t, -1.5, w / 2 + t, 0, -0.3]]
        W = w / 2 + (0.35 if k[1] == "pipe" else t)
        return [[-W, -0.5, -0.3, -w / 2, h, 0.02], [w / 2, -0.5, -0.3, W, h, 0.02], [-W, h, -0.3, W, h + foot, 0.06], [-w / 2, -0.5, -0.3, w / 2, 0, 0]]
    if k[1].startswith("wing"):
        L = int(k[1][4:])
        return [[i / 2, -0.5, -0.34, i / 2 + 0.5, 1.57 - 1.2 * (i + 0.5) / 2 / L, 0.04] for i in range(2 * L)]
    return [{"wall": [0, 0, -0.3, 1, 0.5, 0.02], "floor": [0, -0.2, 0, 1, 0, 1], "coping": [0, 0, -0.34, 1, 0.1, 0.04], "grate": [0, 0, 0.05, 0.5, 1, 0.46],
             "guard": [0, 0, -0.305, 0.4, 0.51, 0.005] if k[-1] == "end" else [0, 0, -0.305, 1, 0.51, 0.005]}[k[1]]]


PIECES.update({
    "cv_guard": [("cap", lambda x, y, z: y > 0.44), ("wall", lambda *p: True)],
    "cv_guard_end": [("reflectors", lambda x, y, z: x > 0.38), ("wall", lambda *p: True)],
    "cv_grate": [("bars_l", lambda x, y, z: x < 0.2), ("bars_r", lambda x, y, z: x > 0.3), ("rails", lambda *p: True)],
})
for _n in [n for _, n, p, _ in REG if p == "drains"]:
    LIFE[_n] = {"cls": "prop", "regions": None, "where": ["city", "town", "village"], "months": None, "hours": None, "weather": None, "group": [1, 1], "share": 0}  # (stands by rule, never drawn by lot)
    PROOF[_n] = {"part": _n[3:], "shapes": [{"collide": "box", "half": [(b[i + 3] - b[i]) / 2 for i in range(3)], "at": [(b[i + 3] + b[i]) / 2 for i in range(3)]} for b in _cv_shapes(_n)]}
    if _n in PIECES:
        PROOF[_n]["pieces"] = f"pieces/{_n}.glb.gz"
