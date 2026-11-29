# Cầu Rồng (Dragon Bridge, Đà Nẵng, 2009–2013): tier-A model of the dn scene row Q5305270 (executed by vnkit_lm.py;
# it replaces the stylised kit pieces lm_caurong_seg / _head / _tail of vnkit.py, which world.js keeps only as a fallback).
#
# Measured (vi.wikipedia "Cầu Rồng", en.wikipedia "Dragon Bridge (Da Nang)", read 2026-11-30): 666 m long, 37.5 m wide,
# six lanes on a 24.5 m carriageway, 5 m walkways, a 6 m median; five spans: the tail span 64.15 m, 128 + 200 + 128 m
# half-through steel arches (structurae: "half-through arch") shaped as the dragon's body, the head span 72 m; 53 m high
# (infobox "Cao"); the head faces the sea (east, the Sơn Trà side), the tail on the Bạch Đằng (west) bank; it breathes
# fire and water on weekend nights and is lit by colour-changing LEDs. OpenStreetMap way 694831926 (outline 760 × 37.5 m
# with the ramps, bearing 88°) places it; the main span is centred on the river (the scene's water banks at x = ±283 m).
# Drawn, not measured: the arch rises (main crown 40 m above the deck, the side arches 21 m, springing 2 m below it),
# the body's radius (2.3 m, tapering to the tail), the dorsal fins, the head and tail (Lý-dynasty dragon read from photos),
# the hangers' 8 m pitch, the lamp posts' 25 m pitch, the girder depth (2.2 m).
# The role-play scene is flat (streets at ground level over the river), so the deck top sits at street level (y 0.13,
# under the road ribbons) instead of 7 m over the water; the arches keep their height above the deck.
# Visual reference (not copied): https://commons.wikimedia.org/wiki/File:Dragon_Bridge,_Da_Nang,_Vietnam.jpg
@landmark("lma_caurong", "dn", "Q5305270", note="Dragon Bridge: golden dragon arches 128+200+128 m over the 37.5 m deck, head to the sea",
          ao_r=6.0, night="flood")
def lma_caurong(A, L):
    gold = mat_add("caurong_gold", "#d8981a", 0.45, 0.35, "metal")  # the painted steel body
    fin = mat_add("caurong_fin", "#b8760e", 0.5, 0.35, "metal")
    deck = mat_add("caurong_deck", "#55585a", 0.9, 0.0, "paving")  # asphalt
    walk = mat_add("caurong_walk", "#b7aa95", 0.85, 0.0)
    BEAR = radians(88.0)  # the OSM outline's long side
    F = frame(BEAR, -74.8 + 0.0, -1.25 - 1.3)  # main span centre: scene (0, -1.25), the row at (74.8, 1.3)
    A.front = BEAR
    TOP = 0.13
    z0, z1 = -296.0, 304.0
    # deck: girder, carriageway, median, walkways with kerbs and railings, lamp posts
    A.add(box(37.5, 2.2, z1 - z0), "concrete", F @ M(0, TOP - 1.1 - 0.02, (z0 + z1) / 2))
    A.add(box(37.0, 0.04, z1 - z0), deck, F @ M(0, TOP, (z0 + z1) / 2))
    A.add(box(6.0, 0.35, z1 - z0), "concrete", F @ M(0, TOP + 0.17, (z0 + z1) / 2))
    for s in (1, -1):
        A.add(box(5.0, 0.25, z1 - z0), walk, F @ M(s * 16.25, TOP + 0.12, (z0 + z1) / 2))
        A.add(box(0.12, 0.1, z1 - z0), "iron_grey", F @ M(s * 18.6, TOP + 1.25, (z0 + z1) / 2))
        A.add(box(0.3, 0.5, z1 - z0), "concrete", F @ M(s * 18.6, TOP + 0.5, (z0 + z1) / 2))
        A.add(box(0.03, 0.7, z1 - z0), "iron_dark", F @ M(s * 18.6, TOP + 0.9, (z0 + z1) / 2))  # (the balusters as one panel)
        for zz in range(int(z0) + 10, int(z1), 25):
            A.add(cyl(0.1, 0.14, 9.0, 6), "iron_grey", F @ M(s * 14.0, TOP + 4.6, zz))
            A.add(box(1.4, 0.2, 0.4), "iron_grey", F @ M(s * 13.4, TOP + 9.0, zz))
    for zp in (-228.0, -100.0, 100.0, 228.0):  # river piers under the deck
        A.add(box(30.0, 6.0, 5.0), "concrete", F @ M(0, TOP - 2.2 - 3.0, zp))
    for ze in (z0 + 4, z1 - 4):  # abutments
        A.add(box(39.0, 5.0, 8.0), "concrete", F @ M(0, TOP - 2.6, ze))

    # the dragon's body: (z, y) along the median, deck-relative
    def arch(za, zb, rise, n):
        return [(za + (zb - za) * k / n, -2.0 + rise * sin(pi * k / n)) for k in range(n + 1)]
    body = []
    body += arch(-228, -100, 23.0, 32)[:-1]
    body += arch(-100, 100, 42.0, 50)[:-1]
    body += arch(100, 228, 23.0, 32)[:-1]
    # the neck rising over the head span to the head, which looks out to sea
    for k in range(13):
        t = k / 12
        body.append((228 + 40 * t, -2.0 + 19.0 * sin(pi / 2 * t) ** 1.3))
    # the tail: from the first pier back west, rising into a curl (built tip → pier, prepended)
    tail = [(-228 - 34 * k / 6, -2.0 + 4.0 * (k / 6) ** 0.7) for k in range(7)]  # pier → the loop's bottom
    for k in range(1, 22):  # the loop curling up, over and back east, tightening to the tip
        ph, r = 1.6 * pi * k / 21, 10.0 - 6.5 * k / 21
        tail.append((-262 - r * sin(ph), 12.0 - r * cos(ph)))
    tail.reverse()  # tip → pier
    pts2 = tail[:-1] + body
    n = len(pts2)
    i_tail = len(tail) - 1
    R0 = 2.3
    rad = [0.35 + (R0 - 0.35) * min(1, i / i_tail) ** 0.8 if i < i_tail else R0 for i in range(n)]
    rad[-4:] = [2.3, 2.3, 2.2, 2.1]
    P = [(0.0, TOP + y, z) for z, y in pts2]
    A.add(sweep(P, rad, 12), gold, F)
    # dorsal fins along the top, every ~5 m (none where the body is under the deck)
    for i in range(1, n - 3, 2):
        (za, ya), (zb, yb) = pts2[i - 1], pts2[i + 1]
        z, y = pts2[i]
        if y < 0.5:
            continue
        a = atan2(yb - ya, zb - za)
        h = 1.0 + 1.4 * rad[i] / R0
        A.add(cone(0.8 * rad[i] / R0 + 0.15, h, 4), fin, F @ M(0, TOP + y + rad[i] * 0.8 + h * 0.35, z, -a - 0.5, 0, 0, 0.3, 1, 1))
    # hangers from the arches to the median (8 m pitch where the body clears the deck by 3 m)
    bz = pts2[i_tail:]
    for zz in range(-224, 228, 8):
        y = next((ya + (yb - ya) * (zz - za) / (zb - za) for (za, ya), (zb, yb) in zip(bz, bz[1:]) if za <= zz < zb), None)
        if y is not None and y > 3.5:
            A.add(cyl(0.12, 0.12, y - 0.4, 5), "steel", F @ M(0, TOP + 0.35 + (y - 0.4) / 2, zz))
    # the head (Lý-dynasty dragon, read from photos): a long skull, the open jaws, the trunk-like curl of the upper
    # lip, fangs, eyes under heavy brows, two long horns and the flame mane swept back along the neck, the beard
    zh, yh = pts2[-1]
    H = F @ M(0, TOP + yh + 0.4, zh + 1.0, 0.1, 0, 0)  # head frame: +z forward (east), slightly down

    def sec(z, w, h, y):
        return [(w / 2 * cos(k * pi / 4 + pi / 8) * 1.08, y + h / 2 * sin(k * pi / 4 + pi / 8) * 1.08, z) for k in range(8)]
    A.add(sphere(2.3, 14, 10), gold, H @ M(0, 0.3, -0.4, 0, 0, 0, 1.05, 0.95, 1.5))  # skull
    up = H @ M(0, 0.4, 1.4, -0.22, 0, 0)  # the upper jaw, raised (the mouth open)
    A.add(loft([sec(0, 3.0, 2.0, 0), sec(2.5, 2.5, 1.6, 0.1), sec(5.0, 2.0, 1.2, 0.2), sec(6.6, 1.6, 0.9, 0.35)]), gold, up)
    A.add(sweep([(0, 0.6, 6.4), (0, 1.6, 7.3), (0, 2.8, 7.0), (0, 3.1, 6.0)], [0.75, 0.6, 0.45, 0.25], 8), gold, up)  # lip curl
    lo = H @ M(0, -0.7, 1.2, 0.42, 0, 0)  # the lower jaw, dropped
    A.add(loft([sec(0, 2.6, 1.2, 0), sec(2.5, 2.1, 0.9, 0), sec(5.4, 1.4, 0.6, 0.1)]), fin, lo)
    A.add(box(1.7, 1.0, 4.2), "lacquer_red", H @ M(0, 0.0, 3.2, 0.12, 0, 0))  # the mouth
    for s in (1, -1):
        A.add(cone(0.22, 1.0, 5), "white", up @ M(s * 0.7, -0.75, 5.6, pi, 0, 0))  # fangs
        A.add(cone(0.2, 0.9, 5), "white", lo @ M(s * 0.55, 0.65, 4.6))
        A.add(sphere(0.48, 8, 6), "white", H @ M(s * 1.3, 1.3, 1.2))
        A.add(sphere(0.26, 6, 4), "black", H @ M(s * 1.5, 1.32, 1.45))
        A.add(capsule(0.35, 1.6, 6, 4), fin, H @ M(s * 1.2, 1.9, 1.0, pi / 2 - 0.3, 0, s * 0.2))  # brow
        A.add(sweep([(s * 0.9, 1.9, -0.6), (s * 1.6, 3.6, -2.4), (s * 2.0, 4.6, -4.8), (s * 2.0, 4.9, -6.8)],
                    [0.45, 0.35, 0.22, 0.06], 6), fin, H)  # horn
        A.add(sweep([(s * 1.0, 0.2, 6.6), (s * 2.6, 0.4, 7.4), (s * 4.4, 1.4, 6.6), (s * 5.2, 2.6, 5.2)],
                    [0.18, 0.14, 0.09, 0.03], 5), fin, H)  # whisker
        for k in range(5):  # the cheek flames
            A.add(cone(0.55, 2.6, 4), fin, H @ M(s * (1.9 + 0.1 * k), -0.2 - 0.35 * k, -0.8 - 1.0 * k, 0.9, 0, s * (1.0 + 0.1 * k), 0.5, 1, 1))
    for k in range(10):  # the flame mane along the top of the neck
        A.add(cone(0.85 - 0.05 * k, 3.6 - 0.2 * k, 4), fin, H @ M(0, 2.4 - 0.35 * k, -1.2 - 1.5 * k, -1.0 - 0.06 * k, 0, 0, 0.4, 1, 1))
    for k in range(4):  # the beard
        A.add(cone(0.45, 2.4, 4), fin, H @ M(0, -2.2 - 0.2 * k, 1.5 - 1.1 * k, pi - 0.6, 0, 0, 0.5, 1, 1))
    # the tail tip: a flame of three fins
    zt, yt = pts2[0]
    for a in (-0.6, 0.0, 0.6):
        A.add(cone(0.7, 3.6, 4), fin, F @ M(0, TOP + yt - 1.2, zt + 0.8, pi + a, 0, 0, 0.4, 1, 1))
