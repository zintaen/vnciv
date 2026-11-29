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
# columns, the railing (1.1 m, posts every ~1.6 m), the hands' size (palm 8 × 7 m, fingers rising 4 m over the deck)
# and place (side by side at the middle of the curve, forearms from the slope toward the valley, the deck on the
# palms), the moss.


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
    deck_c = mat_add("cv_deck", "#9a8f80", 0.85, 0.0)
    stone = mat_add("cv_hand_stone", "#857b6b", 0.95, 0.0)  # the hands: weathered grey stone look
    moss = mat_add("cv_hand_moss", "#5b6748", 0.95, 0.0)
    gold = mat_add("cv_gold", "#c48f1f", 0.35, 0.85)  # the gold-painted steel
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

    A.add(loft([[P3(k, -W / 2, H - 0.7), P3(k, W / 2, H - 0.7), P3(k, W / 2, H), P3(k, -W / 2, H)] for k in range(n)]),
          deck_c)
    for s in (-1, 1):  # the gold fascias, the railing's rails
        A.add(loft([[P3(k, s * (W / 2 + 0.02), H - 1.1), P3(k, s * (W / 2 + 0.12), H - 1.1),
                     P3(k, s * (W / 2 + 0.12), H + 0.1), P3(k, s * (W / 2 + 0.02), H + 0.1)] for k in range(n)]), gold)
        for yy, r in ((1.1, 0.07), (0.75, 0.035), (0.4, 0.035)):
            A.add(sweep([P3(k, s * (W / 2 - 0.05), H + yy) for k in range(n)], r, 6), gold)
    total = sum(hypot(Q[k + 1][0] - Q[k][0], Q[k + 1][1] - Q[k][1]) for k in range(n - 1))
    acc, nextp = 0.0, 0.0
    for k in range(n - 1):  # posts every ~1.6 m
        while acc >= nextp:
            for s in (-1, 1):
                x, y, z = P3(k, s * (W / 2 - 0.05), H + 0.55)
                A.add(box(0.07, 1.1, 0.07), gold, M(x, y, z))
            nextp += 1.6
        acc += hypot(Q[k + 1][0] - Q[k][0], Q[k + 1][1] - Q[k][1])
    hands = [round(n * 0.43), round(n * 0.57)]  # side by side at the middle of the curve (the postcard view)
    for j in range(1, 8):  # 8 spans: 7 supports of paired steel columns, a cross beam under the deck
        k = round(j * (n - 1) / 8)
        if any(abs(k - h) < 3 for h in hands):
            continue
        for s in (-1, 1):
            x, _, z = P3(k, s * 1.6, 0)
            A.add(cyl(0.28, 0.32, H + 13.3, 10), "iron_grey", M(x, (H - 0.7 - 14) / 2, z))
        x, _, z = P3(k, 0, 0)
        A.add(box(W, 0.6, 0.7), "iron_grey", M(x, H - 1.0, z, 0, atan2(outw[k][1], outw[k][0]), 0))
    # the two hands, rising from the slope below the outer edge: forearm, palm under the deck, four fingers curling up
    # around the valley-side edge and over the railing line, the thumb turned out (simple weathered forms, no likeness of anyone's hand)
    for hk in hands:
        (tx, ty), (nx, ny) = tang[hk], outw[hk]
        ox, oy = Q[hk]
        R = M(ox, 0, -oy, 0, atan2(ny, nx), 0) @ M(0, H, 0, 0, 0, 0, 1.4) @ M(0, -H, 0)  # +x outward, z along; ×1.4
        A.add(sweep([(16, -12, 0), (11, -4, 0), (6.5, 1.5, 0), (3.5, H - 2.6, 0)], [2.6, 2.4, 2.2, 2.0], 12), stone, R)
        A.add(sphere(1.0, 14, 8), stone, R @ M(0.4, H - 1.45, 0, 0, 0, 0, 3.2, 0.95, 3.4))  # the palm, the deck on it
        for f, (zf, ln) in enumerate(((-2.4, 5.0), (-0.8, 5.6), (0.8, 5.4), (2.4, 4.6))):
            u = ln / 5.0  # the finger's length factor: three joints, the tip curling in over the railing
            pts = [(2.2, H - 1.6, zf), (3.0, H - 0.9, zf * 1.03), (3.3, H + 0.6 * u, zf * 1.06),
                   (3.1, H + 1.9 * u, zf * 1.08), (2.4, H + 2.8 * u, zf * 1.1), (1.7, H + 3.0 * u, zf * 1.1)]
            A.add(sweep(pts, [0.78, 0.76, 0.72, 0.66, 0.56, 0.42], 10), stone, R)
            A.add(sphere(0.5, 8, 6), moss, R @ M(3.35, H + 0.6 * u, zf * 1.06, 0, 0, 0, 1, 0.5, 1))  # moss on a knuckle
        A.add(sweep([(1.0, H - 2.2, 2.6), (2.4, H - 1.7, 3.9), (3.3, H - 0.4, 4.4), (3.4, H + 1.2, 4.2), (2.8, H + 2.2, 3.7)],
                    [0.9, 0.85, 0.78, 0.66, 0.48], 10), stone, R)  # the thumb
        A.add(sphere(1.0, 10, 6), moss, R @ M(9.0, -2.5, 0, 0, 0, 0.6, 2.4, 0.5, 2.0))  # moss along the forearm
