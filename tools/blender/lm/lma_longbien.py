# Cầu Long Biên (Pont Paul-Doumer, Daydé & Pillé, 1898–1902): the part of the bridge inside the Hà Nội scene square.
# Executed by vnkit_lm.py (frame and materials in its docstring).
#
# Measured:
# - Axis and width: OpenStreetMap way/874082896 (man_made=bridge, bridge:structure=truss, the deck outline) from the
#   Long Biên station end (s = 0 at the row's x, y, the start of way/1576542464) at bearing 67.2°; the deck is 12.1 m
#   wide and its middle (the single metre-gauge track, rail way/28366870) lies 3.45 m left (north-west) of that line.
# - Spans: 19 steel spans on 20 piers (vi.wikipedia "Cầu Long Biên", read 2026-11-30), 1,682 m of steel
#   (fr.wikipedia "Pont Long Biên"): two end spans of 78.70 m, nine of 75 m and eight of 106.20 m (vietbao.vn /
#   cafef.vn, "Cầu Long Biên ở Hà Nội còn có tên gọi nào khác?"): 2 × 78.7 + 9 × 75 + 8 × 106.2 = 1,682 m. Order
#   78.7, 75, 106.2, 75, … : with the first pier 1.7 m from the outline's start this puts piers exactly where the OSM
#   deck outline widens (s 319–354 around pier 5 at 336.6, 480–518 ending at pier 7 at 517.8, 682–717 around pier 9 at
#   699.0, 879–917 from pier 10 at 880.2), so the order and the start are taken as measured.
# - Truss height 13.5 m (fr.wikipedia "hauteur 13,5 m"; Wikidata P2048 13.5), taken as the trusses' height over the
#   piers. Road lanes 2.6 m and walkways 0.4 m each side outside the trusses, the track in the middle (vi.wikipedia).
# - Crossings: the two primary roads (Trần Nhật Duật / Yên Phụ) cross under the first span at s 19.8 and 61.4.
# Drawn, not measured: the rail level (8 m above the ground: the station is on the approach viaduct), the trusses'
# low height mid-span (7 m) and the curve of the top chord between, the first span's flat 7.5 m truss (from photos:
# the span over Trần Nhật Duật street has a flat top chord), panel length (~7.5 m), member sizes, the piers' thickness
# (5 m) and the railings. Inside the square only: the steel ends at the square's edge (s 711,
# mid-span 10); the rest of the 1,682 m runs on outside the scene.
# Reference (visual only): commons.wikimedia.org/wiki/File:Cầu_Long_Biên.jpg, File:Cầu_Long_Biên_28-2-2016.JPG,
# File:Hanoi_-_Trần_Nhật_Duật_Street_and_Long_Bien_Bridge_at_dusk_-_1.jpg, Category:Long Bien Bridge.
@landmark("lma_longbien", "hn", "Q2670019", note="Long Biên Bridge: humped steel cantilever trusses on stone piers, "
          "track in the middle, motorbike lanes outside (the part in the scene)", ao_r=3.0, night="flood")
def lma_longbien(A, L):
    iron = mat_add("longbien_iron", "#6b4434", 0.65, 0.5)  # rust-brown over old grey paint
    iron_d = mat_add("longbien_iron_dark", "#4f362b", 0.7, 0.5)
    lane = mat_add("longbien_lane_concrete", "#8e8a82", 0.9, 0.0)  # the concrete road decks (OSM surface=concrete)
    B = radians(67.2173)  # the axis bearing (OSM)
    S_MAX = 711.0  # the square's north edge (y 1500) at the deck's outer corner
    G = M(0, 0, 0, 0, pi / 2 - B, 0) @ M(0, 0, -3.45)  # local: x along the axis, z to its right, centred on the track
    A.front = B + pi / 2  # (a side view: the truss profile)
    spans = [78.7, 75.0, 106.2, 75.0, 106.2, 75.0, 106.2, 75.0, 106.2, 75.0]
    piers = [1.7]
    for s in spans:
        piers.append(piers[-1] + s)
    DECK = 8.0  # rail level
    HB, TW = 1.6, 3.05  # bottom chord depth, the trusses' half spacing

    def rod(ln, w, d):
        """A thin member along x with a triangular section and no end caps (12 export vertices, 6 triangles)."""
        sec = [(w / 2, 0.0), (-w / 2, d / 2), (-w / 2, -d / 2)]
        return loft([[(-ln / 2, y, z) for y, z in sec], [(ln / 2, y, z) for y, z in sec]], caps=False)

    def clip(u0, y0, u1, y1):
        if u1 > S_MAX:
            y1 = y0 + (y1 - y0) * (S_MAX - u0) / (u1 - u0)
            u1 = S_MAX
        return u0, y0, u1, y1

    def bar(u0, y0, u1, y1, z, w=0.45, d=0.45, col=iron):
        """A member in a truss plane (z) from (u0, y0) to (u1, y1)."""
        if u0 > S_MAX and u1 > S_MAX:
            return
        u0, y0, u1, y1 = clip(u0, y0, u1, y1)
        ln = hypot(u1 - u0, y1 - y0)
        A.add(rod(ln + w * 0.5, w, d), col, G @ M((u0 + u1) / 2, (y0 + y1) / 2, z, 0, 0, atan2(y1 - y0, u1 - u0)))

    def chord(pts, z, w, d, col=iron):
        """A chord through the panel points [(u, y)…] in one open loft (smooth along it, so it shares vertices)."""
        q = []
        for (u0, y0), (u1, y1) in zip(pts, pts[1:]):
            if u0 >= S_MAX:
                break
            a, b, c, e = clip(u0, y0, u1, y1)
            if not q:
                q.append((a, b))
            q.append((c, e))
        if len(q) < 2:
            return
        sec = [(-w / 2, -d / 2), (w / 2, -d / 2), (w / 2, d / 2), (-w / 2, d / 2)]
        A.add(loft([[(u, y + dy, z + dz) for dy, dz in sec] for u, y in q], caps=False), col, G)

    def cross(u, y, w=0.35, h=0.45, col=iron):  # a member across the bridge between the two trusses
        if u <= S_MAX:
            A.add(rod(2 * TW, h, w), col, G @ M(u, y, 0, 0, pi / 2, 0))

    for k, (p0, p1) in enumerate(zip(piers, piers[1:])):
        if p0 >= S_MAX:
            break
        Ls = p1 - p0
        n = max(6, round(Ls / 7.5))
        if k == 0:
            top = lambda t: 7.5  # noqa: E731  (the flat end span over Trần Nhật Duật)
        else:
            top = lambda t: 7.0 + (13.5 - 7.0) * abs(2 * t - 1) ** 1.6  # noqa: E731  (high over the piers)
        us = [p0 + Ls * i / n for i in range(n + 1)]
        hs = [top(i / n) for i in range(n + 1)]
        yb = DECK - 0.2
        for z in (-TW, TW):
            chord([(us[0], yb), (us[-1], yb)], z, 0.9, 0.55)  # bottom chord
            chord([(u, yb + h) for u, h in zip(us, hs)], z, 0.8, 0.6)  # top chord
            for i in range(n):
                u0, u1 = us[i], us[i + 1]
                bar(u0, yb, u1, yb + hs[i + 1], z, 0.32, 0.3)  # the lattice: an X in every panel
                bar(u0, yb + hs[i], u1, yb, z, 0.32, 0.3)
            for i in range(n + 1):
                bar(us[i], yb, us[i], yb + hs[i], z, 0.42 if 0 < i < n else 0.8, 0.5)  # verticals (posts at the piers)
        for i in range(n + 1):
            cross(us[i], yb + hs[i] - 0.3)  # top struts (the floor beams under the deck are left out: unseen)
        for i in range(n):  # top bracing: one diagonal a panel, alternating
            u0, u1 = us[i], us[i + 1]
            if u1 <= S_MAX:
                y = yb + (hs[i] + hs[i + 1]) / 2 - 0.3
                ln = hypot(u1 - u0, 2 * TW)
                a = atan2(2 * TW, u1 - u0) * (1 if i % 2 else -1)
                A.add(rod(ln, 0.2, 0.25), iron_d, G @ M((u0 + u1) / 2, y, 0, 0, a, 0))
        for i in (0, n):  # the portal frame's knee braces at each pier
            u = us[i]
            if u <= S_MAX:
                for z in (-TW, TW):
                    A.add(rod(2.2, 0.3, 0.3), iron, G @ M(u, yb + hs[i] - 1.6, z * 0.75, 0.6 if z > 0 else -0.6, pi / 2, 0))
    # decks: the track floor between the trusses, the two concrete road lanes and walkways outside, their railings
    u0, u1 = piers[0] - 0.5, S_MAX
    ul, uc = u1 - u0, (u0 + u1) / 2
    A.add(box(ul, 0.5, 2 * TW - 0.6), iron_d, G @ M(uc, DECK - 0.35, 0))
    for z in (-0.5, 0.5):  # rails (metre gauge)
        A.add(rod(ul, 0.18, 0.08), "steel", G @ M(uc, DECK + 0.0, z))
    for sd in (-1, 1):
        A.add(box(ul, 0.35, 3.0), lane, G @ M(uc, DECK - 0.25, sd * (TW + 1.7)))
        A.add(box(ul, 0.9, 0.25), iron_d, G @ M(uc, DECK - 0.75, sd * (TW + 1.7)))  # the lane's stringer
        zr = sd * (TW + 3.15)
        A.add(rod(ul, 0.1, 0.08), iron, G @ M(uc, DECK + 1.1, zr))  # hand rail
        A.add(rod(ul, 0.06, 0.05), iron, G @ M(uc, DECK + 0.55, zr))
        u = u0 + 1.0
        while u < u1:  # posts (every 10 m: the mesh panels between them are left out)
            A.add(rod(1.15, 0.1, 0.1), iron, G @ M(u, DECK + 0.5, zr, 0, 0, pi / 2))
            u += 10.0
        u = u0 + 20.0
        while u < u1:  # lamp posts on the lanes' outer rail, every 50 m, staggered (estimated spacing)
            A.add(rod(5.0, 0.14, 0.14), iron_d, G @ M(u + sd * 12, DECK + 2.5, zr, 0, 0, pi / 2))
            A.add(rod(0.6, 0.35, 0.35), "white", G @ M(u + sd * 12, DECK + 5.2, zr, 0, 0, pi / 2))  # the lantern
            u += 50.0
    # stone piers with cutwaters (pointed up- and downstream, across the bridge) up to the bottom chord
    pier_s = mat_add("longbien_pier_stone", "#9d978a", 0.9, 0.0)  # grey ashlar
    pier_d = mat_add("longbien_pier_stone_dark", "#6f695f", 0.95, 0.0)
    pier_c = mat_add("longbien_pier_stone_cap", "#c2bcae", 0.85, 0.0)
    py = DECK - 1.2
    for p in piers:
        if p > S_MAX:
            break
        # OSM's outline: 15.3 m across at the river piers (s > 300), cutwaters and all; at the land piers no wider than
        # the deck: OSM way/701347287, a service lane, runs beside them, its edge 6 m from the track
        h, w = 2.5, 5.2 if p > 300 else 3.4
        plan = [(-h, -w), (-h * 0.2, -w - 2.4), (h * 0.2, -w - 2.4), (h, -w), (h, w), (h * 0.2, w + 2.4), (-h * 0.2, w + 2.4), (-h, w)]
        A.add_trim(prism(plan, py + 1.0, -1.0), pier_s, "stone", G @ M(p, 0, 0))
        base = [(x * 1.06, z * 1.02) for x, z in plan]
        A.add_trim(prism(base, 2.6, -1.0), pier_d, "stone_plinth", G @ M(p, 0, 0))  # the darker, water-stained foot course
        A.add_trim(prism(base, 0.25, py * 0.55), pier_d, "stone", G @ M(p, 0, 0))  # a string course
        top = [(x * 1.12, z * 1.04) for x, z in plan]
        A.add_trim(prism(top, 0.6, py), pier_c, "stone_cornice", G @ M(p, 0, 0))  # the cap stone
    A.site = ("OSM way/874082896 (deck outline), way/28366870 (track)", S_MAX)
    x0, y0 = -cos(B) * 3.45, sin(B) * 3.45  # the track (map frame, from the row's x, y): trains and rails ride the deck
    A.rail = (DECK, [(x0, y0), (x0 + sin(B) * S_MAX, y0 + cos(B) * S_MAX)])
