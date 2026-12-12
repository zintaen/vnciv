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
# The scene is flat (the river at street level): the deck rises from the street at both ends (z −305 / +390 m from the
# main span's centre, inside the OSM outline's ramps) to 7.5 m over the arch spans (estimated from the 7 m clearance),
# and the scene's streets and walkers follow it (set_deck → kit.json landmark.deck).
# Visual reference (not copied): https://commons.wikimedia.org/wiki/File:Dragon_Bridge,_Da_Nang,_Vietnam.jpg
@landmark("lma_caurong", "dn", "Q5305270", note="Dragon Bridge: golden dragon arches 128+200+128 m over the 37.5 m deck, head to the sea",
          ao_r=6.0, night="flood")
def lma_caurong(A, L):
    gold = mat_add("caurong_gold", "#d8981a", 0.32, 0.75, "gilt")  # painted metallic steel dragon arches
    fin = mat_add("caurong_fin", "#b8760e", 0.38, 0.65, "gilt")
    belly = mat_add("caurong_belly", "#a5650c", 0.42, 0.60, "gilt")
    deck = mat_add("caurong_deck", "#55585a", 0.9, 0.0, "paving")  # asphalt
    walk = mat_add("caurong_walk", "#b7aa95", 0.85, 0.0, "paving")
    pier_trim = mat_add("caurong_pier_trim", "#c9c5bc", 0.78, 0.0, "stone")
    granite_trim = mat_add("caurong_granite_trim", "#c6c0b6", 0.28, 0.05, "paving")
    inox_trim = mat_add("caurong_inox_trim", "#d0d4d8", 0.22, 0.92, "metal")
    rail_trim = mat_add("caurong_rail_trim", "#d6dade", 0.45, 0.85, "metal")
    BEAR = radians(88.0)  # the OSM outline's long side
    F = frame(BEAR, -74.8 + 0.0, -1.25 - 1.3)  # main span centre: scene (0, -1.25), the row at (74.8, 1.3)
    A.front = BEAR
    TOP = 0.13
    z0, z1 = -305.0, 390.0
    # the deck's profile: street level at both ends, 7.5 m up over the three arch spans (7 m navigation clearance);
    # the street and the walkers follow it (kit.json landmark.deck → landmarks.js deckLift)
    PROF = [(z0, 0.0), (-175.0, 7.5), (175.0, 7.5), (z1, 0.0)]
    set_deck(A, -74.8, -2.55, BEAR, 18.75, PROF)

    def D(z):
        return TOP + deck_h(PROF, z)

    ST = [z0 + (z1 - z0) * k / 90 for k in range(91)]

    def strip(x0, x1, y0, y1, col, trim=None, sheet=None):  # a band of the deck's cross-section, following the profile
        part = loft([[(x0, D(z) + y0, z), (x1, D(z) + y0, z), (x1, D(z) + y1, z), (x0, D(z) + y1, z)] for z in ST])
        if trim:
            A.add_trim(part, col, trim, F, sheet=sheet)
        else:
            A.add(part, col, F)
    # deck: girder, carriageway, median, walkways with kerbs and railings, lamp posts
    strip(-18.75, 18.75, -2.2, -0.02, pier_trim, "son_ngoai_that", "modern")
    strip(-18.5, 18.5, -0.02, 0.0, deck)
    strip(-3.0, 3.0, 0.0, 0.35, granite_trim, "gach_op_granite", "modern")
    for s in (1, -1):
        strip(s * 13.75, s * 18.75, 0.0, 0.25, granite_trim, "gach_op_granite", "modern")
        strip(s * 18.45, s * 18.75, 0.25, 0.7, granite_trim, "gach_op_granite", "modern")
        # cutout wrought/steel balustrade screen + brushed inox top handrail
        rx = s * 18.6
        rv = [(rx, D(z) + 0.70, z) for z in ST] + [(rx, D(z) + 1.22, z) for z in ST]
        ns = len(ST)
        rf = [(k, k + 1, ns + k + 1, ns + k) if s > 0 else (ns + k, ns + k + 1, k + 1, k) for k in range(ns - 1)]
        A.add_trim((rv, rf), rail_trim, "lan_can_sat", F, sheet="indochine")
        strip(s * 18.54, s * 18.66, 1.2, 1.3, inox_trim, "inox", "modern")
        for zz in range(int(z0) + 10, int(z1), 12):
            A.add_trim(box(0.08, 0.55, 0.08), inox_trim, "inox", F @ M(s * 18.6, D(zz) + 0.97, zz), sheet="modern")
        for zz in range(int(z0) + 10, int(z1), 25):
            A.add_trim(cyl(0.1, 0.14, 9.0, 16), inox_trim, "inox", F @ M(s * 14.0, D(zz) + 4.6, zz), sheet="modern")
            A.add_trim(box(1.4, 0.2, 0.4), inox_trim, "inox", F @ M(s * 13.4, D(zz) + 9.0, zz), sheet="modern")
    for zp in (-292.0, -228.0, -100.0, 100.0, 228.0, 300.0):  # piers from the river bed to the girder
        h = D(zp) - 2.2 + 6.0
        A.add_trim(box(30.0, h, 5.0), pier_trim, "son_ngoai_that", F @ M(0, D(zp) - 2.2 - h / 2, zp), sheet="modern")
        A.add_trim(box(30.6, 0.9, 5.6), granite_trim, "gach_op_granite", F @ M(0, D(zp) - 2.65, zp), sheet="modern")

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
    P = [(0.0, D(z) + y, z) for z, y in pts2]
    A.add(sweep(P, rad, 16), gold, F)
    # the belly: a darker band along the underside, and the scale rings every ~3 m (the steel box's segments)
    A.add(sweep([(0.0, y - r * 0.3, z) for (_, y, z), r in zip(P, rad)], [r * 0.82 for r in rad], 16), belly, F)
    for i in range(2, n - 6):
        (za, ya), (zb, yb) = pts2[i - 1], pts2[i + 1]
        if (i % 2) or pts2[i][1] < -1.0:
            continue
        a = atan2(yb - ya, zb - za)
        A.add(cyl(rad[i] * 1.05, rad[i] * 1.05, 0.35, 16), fin, F @ M(0, D(pts2[i][0]) + pts2[i][1], pts2[i][0], pi / 2 - a, 0, 0))
    # dorsal fins along the top, every ~5 m (none where the body is under the deck)
    for i in range(1, n - 3, 2):
        (za, ya), (zb, yb) = pts2[i - 1], pts2[i + 1]
        z, y = pts2[i]
        if y < 0.5:
            continue
        a = atan2(yb - ya, zb - za)
        h = 1.0 + 1.4 * rad[i] / R0
        A.add(cone(0.8 * rad[i] / R0 + 0.15, h, 4), fin, F @ M(0, D(z) + y + rad[i] * 0.8 + h * 0.35, z, -a - 0.5, 0, 0, 0.3, 1, 1))
    # hangers from the arches to the median (8 m pitch where the body clears the deck by 3 m)
    bz = pts2[i_tail:]
    for zz in range(-224, 228, 8):
        y = next((ya + (yb - ya) * (zz - za) / (zb - za) for (za, ya), (zb, yb) in zip(bz, bz[1:]) if za <= zz < zb), None)
        if y is not None and y > 3.5:
            A.add(cyl(0.12, 0.12, y - 0.4, 16), "steel", F @ M(0, D(zz) + 0.35 + (y - 0.4) / 2, zz))
    # the head (Lý-dynasty dragon, read from photos): a long skull, the open jaws, the trunk-like curl of the upper
    # lip, fangs, eyes under heavy brows, two long horns and the flame mane swept back along the neck, the beard
    zh, yh = pts2[-1]
    H = F @ M(0, D(zh) + yh + 0.4, zh + 1.0, 0.1, 0, 0)  # head frame: +z forward (east), slightly down

    def sec(z, w, h, y):
        return [(w / 2 * cos(k * pi / 4 + pi / 8) * 1.08, y + h / 2 * sin(k * pi / 4 + pi / 8) * 1.08, z) for k in range(8)]
    A.add(sphere(2.3, 18, 12), gold, H @ M(0, 0.3, -0.4, 0, 0, 0, 1.05, 0.95, 1.5))  # skull
    up = H @ M(0, 0.4, 1.4, -0.22, 0, 0)  # the upper jaw, raised (the mouth open)
    A.add(loft([sec(0, 3.0, 2.0, 0), sec(2.5, 2.5, 1.6, 0.1), sec(5.0, 2.0, 1.2, 0.2), sec(6.6, 1.6, 0.9, 0.35)]), gold, up)
    A.add(sweep([(0, 0.6, 6.4), (0, 1.6, 7.3), (0, 2.8, 7.0), (0, 3.1, 6.0)], [0.75, 0.6, 0.45, 0.25], 16), gold, up)  # lip curl
    lo = H @ M(0, -0.7, 1.2, 0.42, 0, 0)  # the lower jaw, dropped
    A.add(loft([sec(0, 2.6, 1.2, 0), sec(2.5, 2.1, 0.9, 0), sec(5.4, 1.4, 0.6, 0.1)]), fin, lo)
    A.add(box(1.7, 1.0, 4.2), "lacquer_red", H @ M(0, 0.0, 3.2, 0.12, 0, 0))  # the mouth
    for s in (1, -1):
        A.add(cone(0.22, 1.0, 16), "white", up @ M(s * 0.7, -0.75, 5.6, pi, 0, 0))  # fangs
        A.add(cone(0.2, 0.9, 16), "white", lo @ M(s * 0.55, 0.65, 4.6))
        A.add(sphere(0.48, 16, 10), "white", H @ M(s * 1.3, 1.3, 1.2))
        A.add(sphere(0.26, 16, 8), "black", H @ M(s * 1.5, 1.32, 1.45))
        A.add(capsule(0.35, 1.6, 16, 8), fin, H @ M(s * 1.2, 1.9, 1.0, pi / 2 - 0.3, 0, s * 0.2))  # brow
        A.add(sweep([(s * 0.9, 1.9, -0.6), (s * 1.6, 3.6, -2.4), (s * 2.0, 4.6, -4.8), (s * 2.0, 4.9, -6.8)],
                    [0.45, 0.35, 0.22, 0.06], 16), fin, H)  # horn
        A.add(sweep([(s * 1.0, 0.2, 6.6), (s * 2.6, 0.4, 7.4), (s * 4.4, 1.4, 6.6), (s * 5.2, 2.6, 5.2)],
                    [0.18, 0.14, 0.09, 0.03], 16), fin, H)  # whisker
        for k in range(5):  # the cheek flames
            A.add(cone(0.55, 2.6, 4), fin, H @ M(s * (1.9 + 0.1 * k), -0.2 - 0.35 * k, -0.8 - 1.0 * k, 0.9, 0, s * (1.0 + 0.1 * k), 0.5, 1, 1))
    for k in range(10):  # the flame mane along the top of the neck
        A.add(cone(0.85 - 0.05 * k, 3.6 - 0.2 * k, 4), fin, H @ M(0, 2.4 - 0.35 * k, -1.2 - 1.5 * k, -1.0 - 0.06 * k, 0, 0, 0.4, 1, 1))
    for k in range(4):  # the beard
        A.add(cone(0.45, 2.4, 4), fin, H @ M(0, -2.2 - 0.2 * k, 1.5 - 1.1 * k, pi - 0.6, 0, 0, 0.5, 1, 1))
    # the tail tip: a flame of three fins
    zt, yt = pts2[0]
    for a in (-0.6, 0.0, 0.6):
        A.add(cone(0.7, 3.6, 4), fin, F @ M(0, D(zt) + yt - 1.2, zt + 0.8, pi + a, 0, 0, 0.4, 1, 1))
