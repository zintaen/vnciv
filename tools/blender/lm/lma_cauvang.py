# Cầu Vàng (Golden Bridge, Bà Nà Hills, 2018; TA Landscape Architecture) — executed by vnkit_lm.py (see its
# docstring for the frame).
#
# Facts: en.wikipedia "Golden Bridge (Vietnam)" (read 2026-11-30): 150 m long, 5 m wide, steel painted gold, held by
# two giant hands of fibreglass and wire mesh made to look like weathered stone; opened June 2018. OpenStreetMap
# (sites.json "cauvang", extract 2026-11-27): bridge=yes way/683416736 (wikidata Q55954790), 9 points, the curve this
# model follows (≈140 m along the line). Commons (visual reference only):
# https://commons.wikimedia.org/wiki/File:Golden_Bridge_at_Ba_Na_Hills_20250718.jpg
# Measured: the curve (OSM), length, width. Estimated: the deck level (6 m over the model origin, level along the
# bridge; the slope is the country layer's terrain, the supports run 14 m down into it), 8 spans on slender paired
# columns, the truss under the deck, the lamp posts, the railing (1.1 m, posts every ~1.6 m), the hands' size (palm
# 8 × 10.8 m, fingers 2.2–2.5 m thick bending in three phalanges up 3–4.4 m over the deck and back in, the thumb
# 3.8 m thick) and place (side by side at the middle of the
# curve, forearms leaning out of rock masses on the slope, the deck across the open palms), the moss and seams.


def _cv_curve(P, sub=4):
    """Catmull-Rom points through P (map frame), sub per segment."""
    out = []
    for i in range(len(P) - 1):
        p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
        for k in range(sub):
            t = k / sub
            out.append(tuple(0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t
                                    + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t ** 3) for j in (0, 1)))
    out.append(P[-1])
    return out


@landmark("lma_cauvang", "vn", "Q55954790", note="Golden Bridge, Ba Na: 150 m gold walkway curving along the slope, "
          "held by two giant weathered stone hands", ao_r=4.0, night="flood", pack="lma-vn-bana")
def lma_cauvang(A, L):
    deck_c = mat_add("cv_deck", "#cbb89e", 0.68, 0.0, "wood")  # weathered timber plank deck (go_lim tint)
    stone = mat_add("cv_hand_stone", "#787368", 0.92, 0.0, "stone")  # giant hands: weathered stone (vua_voi_reu)
    crack = mat_add("cv_hand_crack", "#4e4a42", 0.95, 0.0, "stone")  # darker seams and stains
    moss = mat_add("cv_hand_moss", "#56623f", 0.95, 0.0, "moss")
    rock = mat_add("cv_rock", "#8c8478", 0.90, 0.0, "stone")  # sandstone/mountain rock (sa_thach_cham)
    gold = mat_add("cv_gold", "#c48f1f", 0.35, 0.85, "gilt")  # gold-painted steel rails
    gold_trim = mat_add("cv_gold_trim", "#e2ad32", 0.30, 0.88, "gilt")  # anodized gold-steel trim tint (inox)
    steel = mat_add("cv_steel", "#5d646a", 0.5, 0.7, "metal")
    steel_trim = mat_add("cv_steel_trim", "#8a9298", 0.38, 0.85, "metal")
    P = way("cauvang", "way/683416736")
    cum = [0.0]
    for (x0, y0), (x1, y1) in zip(P, P[1:]):
        cum.append(cum[-1] + hypot(x1 - x0, y1 - y0))
    half = cum[-1] / 2  # the origin: the middle of the line
    i = next(k for k in range(1, len(cum)) if cum[k] >= half)
    t = (half - cum[i - 1]) / (cum[i] - cum[i - 1])
    mid = (P[i - 1][0] + (P[i][0] - P[i - 1][0]) * t, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * t)
    c = anchor(A, "cauvang", "way/683416736", at=mid)
    Q = rel(_cv_curve(P), c)
    n = len(Q)
    H, W = 6.0, 5.0
    gx, gy = sum(x for x, _ in Q) / n, sum(y for _, y in Q) / n  # inside of the curve (the hill)
    tang, outw = [], []
    for k in range(n):
        (ax, ay), (bx, by) = Q[max(k - 1, 0)], Q[min(k + 1, n - 1)]
        ln = hypot(bx - ax, by - ay)
        tx, ty = (bx - ax) / ln, (by - ay) / ln
        nx, ny = ty, -tx
        if nx * (Q[k][0] - gx) + ny * (Q[k][1] - gy) < 0:
            nx, ny = -nx, -ny
        tang.append((tx, ty))
        outw.append((nx, ny))
    A.front = atan2(*outw[n // 2]) % (2 * pi)  # the view side (the valley)

    def P3(k, off, y):
        (x, yy), (nx, ny) = Q[k], outw[k]
        return (x + nx * off, y, -(yy + ny * off))

    A.add_trim(loft([[P3(k, -W / 2, H - 0.7), P3(k, W / 2, H - 0.7), P3(k, W / 2, H), P3(k, -W / 2, H)] for k in range(n)]),
               deck_c, "go_lim", sheet="heritage")
    for s in (-1, 1):  # the gold fascias, the railing's rails
        A.add_trim(loft([[P3(k, s * (W / 2 + 0.02), H - 1.1), P3(k, s * (W / 2 + 0.12), H - 1.1),
                          P3(k, s * (W / 2 + 0.12), H + 0.1), P3(k, s * (W / 2 + 0.02), H + 0.1)] for k in range(n)]),
                   gold_trim, "inox", sheet="modern")
        for yy, r in ((1.1, 0.07), (0.75, 0.035), (0.4, 0.035)):
            A.add(sweep([P3(k, s * (W / 2 - 0.05), H + yy) for k in range(n)], r, 16), gold)
    total = sum(hypot(Q[k + 1][0] - Q[k][0], Q[k + 1][1] - Q[k][1]) for k in range(n - 1))
    acc, nextp = 0.0, 0.0
    for k in range(n - 1):  # posts every ~1.6 m
        while acc >= nextp:
            for s in (-1, 1):
                x, y, z = P3(k, s * (W / 2 - 0.05), H + 0.55)
                A.add_trim(box(0.07, 1.1, 0.07), gold_trim, "inox", M(x, y, z), sheet="modern")
            nextp += 1.6
        acc += hypot(Q[k + 1][0] - Q[k][0], Q[k + 1][1] - Q[k][1])
    hands = [round(n * 0.43), round(n * 0.57)]  # side by side at the middle of the curve (the postcard view)
    for j in range(1, 8):  # 8 spans: 7 supports of paired steel columns, a cross beam under the deck
        k = round(j * (n - 1) / 8)
        if any(abs(k - h) < 3 for h in hands):
            continue
        for s in (-1, 1):
            x, _, z = P3(k, s * 1.6, 0)
            A.add_trim(cyl(0.28, 0.32, H + 13.3, 16), steel_trim, "inox", M(x, (H - 0.7 - 14) / 2, z), sheet="modern")
        x, _, z = P3(k, 0, 0)
        A.add_trim(box(W, 0.6, 0.7), steel_trim, "inox", M(x, H - 1.0, z, 0, atan2(outw[k][1], outw[k][0]), 0), sheet="modern")
    for s in (-1, 1):  # the truss under the deck: a bottom chord each side and diagonals (~3 m bays)
        A.add(sweep([P3(k, s * 1.6, H - 2.4) for k in range(n)], 0.12, 16), steel)
        for k in range(0, n - 1, 2):
            a, b = P3(k, s * 1.6, H - 2.4), P3(k + 1, s * 1.9, H - 0.75)
            A.add(sweep([a, b], 0.07, 12), steel)
    for k in range(3, n - 3, 9):  # low lamp posts on the hill-side railing
        x, y, z = P3(k, -(W / 2 - 0.05), H)
        A.add_trim(cyl(0.06, 0.08, 1.4, 16), gold_trim, "inox", M(x, y + 0.7, z), sheet="modern")
        A.add(sphere(0.16, 16, 10), "lamp_globe", M(x, y + 1.5, z))
    # the two hands (simple weathered forms, no likeness of anyone's hand): two giant cupped hands, each rising from a
    # rock mass on the slope: the forearm flowing into the wrist, a broad palm under the deck, four thick fingers side
    # by side (no gaps) bending in three phalanges up past the valley-side railing and curling back IN toward the
    # walkway, the thicker thumb apart at the outer end; moss on the upper surfaces, dark seams where it has cracked
    def curve(P, sub=4):
        out = []
        for i in range(len(P) - 1):
            p0, p1, p2, p3 = P[max(i - 1, 0)], P[i], P[i + 1], P[min(i + 2, len(P) - 1)]
            for k in range(sub):
                t = k / sub
                out.append(tuple(0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t
                                        + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t ** 3) for j in range(3)))
        out.append(P[-1])
        return out

    def limb(P, R0, sub=4):
        """A smooth limb through joints P with radii R0 (one per joint; knuckles bulge a little)."""
        pts = curve(P, sub)
        rad = []
        for i in range(len(P) - 1):
            for k in range(sub):
                t = k / sub
                rad.append(R0[i] + (R0[i + 1] - R0[i]) * t )
        rad.append(R0[-1] * 0.85)
        return pts, rad

    rnd = __import__("random").Random(55)
    for j, hk in enumerate(hands):
        (tx, ty), (nx, ny) = tang[hk], outw[hk]
        ox, oy = Q[hk]
        sz = 1 if j else -1  # the thumbs at the pair's outer ends
        R = M(ox, 0, -oy, 0, atan2(ny, nx), 0)  # +x outward (valley), z along the bridge, y up
        for k in range(10):  # the rocks the forearm comes out of
            rx, ry, rz = -5.5 + rnd.random() * 7, -2.5 + rnd.random() * 3.0, (rnd.random() - 0.5) * 11
            m_rock = R @ M(rx, ry, rz, rnd.random(), rnd.random() * 3, 0, 1.2, 0.75, 1.0)
            if k % 3:
                A.add_trim(sphere(2.4 + rnd.random() * 2.4, 16, 8), rock, "sa_thach_cham", m_rock, sheet="highland")
            else:
                A.add(sphere(2.4 + rnd.random() * 2.4, 16, 8), moss, m_rock)
        arm, ar = limb([(-3.2, -3.0, 0), (-2.2, 0.5, 0), (-1.0, 3.0, 0), (0.2, H - 2.6, 0)], [3.4, 3.1, 2.8, 2.9], 4)
        A.add_trim(sweep(arm, ar, 16), stone, "vua_voi_reu", R, sheet="heritage")  # forearm into wrist
        A.add(sweep([(p[0] - 0.4, p[1], 2.6) for p in arm[:9]], 0.22, 16), crack, R)  # a seam along it
        A.add_trim(sphere(1.0, 18, 10), stone, "vua_voi_reu", R @ M(1.4, H - 2.1, 0, 0, 0, -0.08, 4.0, 1.5, 5.4), sheet="heritage")  # broad palm
        A.add(sphere(1.0, 16, 8), moss, R @ M(-0.4, H - 1.0, -1.2 * sz, 0, 0, -0.08, 2.4, 0.3, 3.0))  # moss on its heel
        for zf, ln in ((-3.45, 0.86), (-1.15, 1.0), (1.15, 0.96), (3.45, 0.78)):
            zz = zf if sz > 0 else -zf
            J = [(3.6, H - 2.2, zz), (3.6 + 3.2 * ln, H - 1.7, zz), (4.0 + 4.6 * ln, H + 0.6 * ln, zz * 0.98),
                 (3.6 + 4.3 * ln, H + 3.0 * ln, zz * 0.96), (2.6 + 3.6 * ln, H + 4.4 * ln, zz * 0.95)]
            pts, rad = limb(J, [1.25, 1.2, 1.12, 1.0, 0.8], 3)
            A.add_trim(sweep(pts, rad, 16), stone, "vua_voi_reu", R, sheet="heritage")
            A.add_trim(sphere(rad[-1], 16, 10), stone, "vua_voi_reu", R @ M(*pts[-1]), sheet="heritage")  # rounded fingertip
            for q in (1, 2, 3):  # knuckle joints, moss on the top of the first
                A.add_trim(sphere([1.25, 1.2, 1.12, 1.0][q] * 1.04, 16, 8), stone, "vua_voi_reu", R @ M(*J[q]), sheet="heritage")
            A.add(sphere(0.7, 16, 8), moss, R @ M(J[2][0] + 0.5, J[2][1] + 0.6, J[2][2], 0, 0, -0.8, 1.2, 0.35, 0.9))
            A.add(sphere(0.3, 16, 8), crack, R @ M(J[1][0], J[1][1] - 1.0, J[1][2], 0, 0, 0, 1.2, 0.4, 0.6))
        T = [(0.4, H - 2.6, 5.0 * sz), (1.8, H - 1.6, 6.9 * sz), (3.4, H + 0.6, 7.4 * sz), (4.0, H + 2.8, 6.8 * sz),
             (3.4, H + 4.0, 5.9 * sz)]
        pts, rad = limb(T, [1.9, 1.6, 1.45, 1.25, 0.95], 3)
        A.add_trim(sweep(pts, rad, 16), stone, "vua_voi_reu", R, sheet="heritage")  # the thumb
        A.add_trim(sphere(rad[-1], 16, 10), stone, "vua_voi_reu", R @ M(*pts[-1]), sheet="heritage")
        A.add(sphere(0.8, 16, 8), moss, R @ M(T[2][0], T[2][1] + 1.1, T[2][2], 0, 0, 0, 1.2, 0.35, 1.0))
