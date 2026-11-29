# --- Bắc Bộ Phủ (Résidence supérieure du Tonkin, Auguste Henri Vildieu, 1918–1919; seized 19 August 1945; now the
# Government guest house, 12 Ngô Quyền) ----------------------------------------------------------------------------------
# Measured: the OpenStreetMap outline (way 704153616, 2 levels, building:colour #DFC86D, roof #718984) and its three
# building:parts in landmarks.json: the central pavilion (10 m wide, mansard), the two wings, the 16 × 8 m projection at
# the back. Orientation: the main facade faces Ngô Quyền, east-south-east (107°): a Commons photo with a camera GPS
# position (commons.wikimedia.org/wiki/File:Hanoi,_Vietnam_(12036416576).jpg, 21.026611 N 105.855616 E: 35 m east of
# the building, on Ngô Quyền) shows the long flat front with the pediment, the mansard and the glazed marquise over the
# gate; the outline's flat east side is that front, the projection on the west is the back.
# Drawn from that photo and File:Tonkin_Palace_in_2026,_Hanoi,_Vietnam_-_55186427825.jpg (scaled by the outline's
# 48.4 m width): the cornice at 11 m with a balustraded parapet and a flat roof behind it, the pediment's apex at 13.4 m
# and the mansard to 15.2 m, the eleven window bays (arched on the ground floor, square-headed above, green frames in
# white surrounds), the pilasters, oval cartouches, end bays, the marquise. Estimated: the back and side windows, the
# rear projection's height, the colours (brightened a little for the game's detail textures).
from mathutils import Vector  # noqa: E402


@landmark("lma_bacbophu", "hn", "Q10743330", note="Tonkin Palace: long yellow facade on Ngô Quyền, green windows, "
          "pediment, mansard, balustraded parapet, glazed marquise", ao_r=3.0, night="flood")
def lma_bacbophu(A, L):
    wall = mat_add("bbp_wall", "#f2d27a", 0.85, 0.0)  # yellow (OSM #DFC86D, as photographed in sun)
    base = mat_add("bbp_base_wall", "#e2c06a", 0.85, 0.0)
    stain = mat_add("bbp_wall_stain", "#cdb067", 0.9, 0.0)
    trim = mat_add("bbp_trim", "#f8f4e9", 0.7, 0.0)
    green = mat_add("bbp_shutter_green", "#3b7352", 0.6, 0.0)  # window frames and shutters
    glass = mat_add("bbp_glass", "#3e5c5a", 0.15, 0.1)
    roof = mat_add("bbp_roof_slate", "#718984", 0.6, 0.2)  # OSM roof:colour (the mansard)
    terr = mat_add("bbp_roof_terrace", "#a9a79e", 0.9, 0.0)
    iron = mat_add("bbp_marquise_iron", "#2f3a35", 0.5, 0.6)
    plinth = mat_add("bbp_plinth_stone", "#9b9587", 0.9, 0.0)
    F0 = frame(radians(107.0))  # local +z = the Ngô Quyền front (z 9.0), x along the facade (-24.4…24.0)
    A.front = radians(107.0)
    # the garden between the facade and Ngô Quyền: Microsoft's machine-detected footprints there (14 m blocks at about
    # x 321–326, y −301…−286 in the scene) are not buildings (trees, the marquise); drop them
    A.hide = [[(15.0, -33.0), (42.0, -33.0), (42.0, 27.0), (15.0, 27.0)]]

    def add(part, c, m=None, **kw):
        A.add(part, c, F0 @ (m if m is not None else M()), **kw)

    def blk(x0, x1, z0, z1, y0, y1, c, **kw):
        add(box(x1 - x0, y1 - y0, z1 - z0), c, M((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), **kw)

    def plate(pts, c, T):
        """One flat face (points counter-clockwise seen from +z) on a wall facing +z after T (local)."""
        USED.setdefault(A.name, set()).add(c)
        h = MAT[c][0]
        o = len(A.V)
        W = F0 @ T
        A.V.extend(tuple(W @ Vector(p)) for p in pts)
        A.F.append(tuple(range(o, o + len(pts))))
        A.fc.append(tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))); A.ft.append(0); A.ff.append(True)

    def face(x, z, ry=0.0):
        return M(x, 0, z, 0, ry, 0)

    def rect(x0, y0, x1, y1, d):
        return [(x0, y0, d), (x1, y0, d), (x1, y1, d), (x0, y1, d)]

    def arched(w, y0, h, d, n=4):
        r = w / 2
        return [(-r, y0, d), (r, y0, d)] + [(r * cos(pi * k / n), y0 + h - r + r * sin(pi * k / n), d) for k in range(n + 1)]

    def window(T, y0, w, h, round_top, s=0.3, f=0.14):
        """White surround, green frame, glass; arched or square-headed with a small cornice; a sill."""
        if round_top:
            plate(arched(w + 2 * (s + f), y0 - s - f, h + 2 * (s + f), 0.02), trim, T)
            plate(arched(w + 2 * f, y0 - f, h + 2 * f, 0.04), green, T)
            plate(arched(w, y0, h, 0.06), glass, T)
        else:
            plate(rect(-w / 2 - s - f, y0 - s - f, w / 2 + s + f, y0 + h + s + f, 0.02), trim, T)
            plate(rect(-w / 2 - f, y0 - f, w / 2 + f, y0 + h + f, 0.04), green, T)
            plate(rect(-w / 2, y0, w / 2, y0 + h, 0.06), glass, T)
            plate(rect(-w / 2 - s - 0.35, y0 + h + s + f, w / 2 + s + 0.35, y0 + h + s + f + 0.35, 0.08), trim, T)
        plate(rect(-w / 2 - s, y0 - s - f - 0.3, w / 2 + s, y0 - s - f, 0.09), trim, T)

    def parapet(T, u0, u1, y):
        plate(rect(u0, y, u1, y + 0.9, 0.0), stain, T)
        k = int((u1 - u0) / 0.5)
        for i in range(k):
            u = u0 + (i + 0.5) * (u1 - u0) / k
            plate(rect(u - 0.13, y + 0.12, u + 0.13, y + 0.72, 0.04), trim, T)
        plate(rect(u0, y + 0.72, u1, y + 0.95, 0.06), trim, T)

    def oval(T, x, y, rx, ry_, c):
        plate([(x + rx * cos(2 * pi * k / 10), y + ry_ * sin(2 * pi * k / 10), 0.05) for k in range(10)], c, T)

    # --- plinth, main block (two storeys to the 11 m cornice), the back projection
    add(prism([(-24.8, -5.9), (24.4, -5.9), (24.4, 9.6), (-24.8, 9.6)], 0.8), plinth)
    blk(-24.4, 24.0, -5.5, 9.0, 0.8, 5.4, base, bev=0.05)
    blk(-24.35, 23.95, -5.45, 8.95, 5.4, 11.0, wall)
    blk(-7.6, 8.6, -13.5, -5.4, 0.8, 11.0, wall)
    blk(-24.8, 24.4, -5.9, 9.4, 11.0, 11.6, trim)  # the cornice
    blk(-8.0, 9.0, -13.9, -5.4, 11.0, 11.6, trim)
    blk(-24.3, 23.9, -5.4, 8.9, 11.6, 11.7, terr)  # the flat roof behind the parapet
    blk(-7.5, 8.5, -13.4, -5.4, 11.6, 11.7, terr)

    # --- the front (z 9.0): eleven bays, the centre pavilion, the end bays
    Tf = face(0, 9.0)
    plate(rect(-24.4, 5.3, 24.0, 5.7, 0.05), trim, Tf)  # the floor band
    plate(rect(-24.4, 10.2, 24.0, 10.98, 0.02), stain, Tf)  # weathering under the cornice
    for x in (-19.4, -16.3, -12.85, -9.55, -6.2, 6.2, 9.55, 12.85, 16.3, 19.4):
        T = face(x, 9.0)
        window(T, 1.6, 1.6, 2.9, True)
        window(T, 6.4, 1.5, 2.5, False)
        plate(rect(-0.9, 5.85, 0.9, 6.0, 0.05), trim, T)
        for sx in (-1, 1):  # the green louvred shutters of the upper window, two leaves with a gap
            plate(rect(sx * 0.05 if sx > 0 else -0.72, 6.45, 0.72 if sx > 0 else -0.05, 8.85, 0.08), green, T)
    for x in (-17.85, -7.9, 7.9, 17.85):  # oval cartouches between bays
        oval(face(x, 9.0), 0, 8.0, 0.45, 0.6, trim)
    for x in (-24.0, -21.0, 21.0, 23.6):  # pilasters of the end bays
        plate(rect(-0.45, 0.8, 0.45, 11.0, 0.1), trim, face(x, 9.0))
    for x in (-22.5, 22.3):  # the end bays' cartouche panels
        oval(face(x, 9.0), 0, 8.0, 0.6, 0.8, trim)
        plate(rect(-0.8, 2.0, 0.8, 4.0, 0.06), trim, face(x, 9.0))
    parapet(face(0, 9.4), -24.8, 24.4, 11.6)
    parapet(face(0, -5.9, pi), -24.4, 24.8, 11.6)
    parapet(face(24.4, 1.75, pi / 2), -7.65, 7.65, 11.6)
    parapet(face(-24.8, 1.75, -pi / 2), -7.65, 7.65, 11.6)

    # --- the centre pavilion (x -4.7…5.4): projecting, a great window over the gate, pediment, mansard, flag
    cx = 0.35
    blk(-4.7, 5.4, 9.0, 9.6, 0.8, 11.0, wall)
    blk(-5.1, 5.8, 9.0, 10.0, 11.0, 11.6, trim)
    Tc = face(cx, 9.6)
    for x in (-4.6, 4.6):  # the pavilion's pilasters
        plate(rect(x - 0.45, 0.8, x + 0.45, 11.0, 0.08), trim, Tc)
    window(Tc, 6.2, 2.8, 3.0, False)
    plate(arched(2.6, 0.8, 3.8, 0.04), green, Tc)  # the gate
    plate(arched(2.2, 0.8, 3.5, 0.06), glass, Tc)
    oval(Tc, -3.0, 8.0, 0.45, 0.6, trim)
    oval(Tc, 3.0, 8.0, 0.45, 0.6, trim)
    add(loft([[(cx - 5.4, 11.6, 9.4), (cx + 5.4, 11.6, 9.4), (cx, 13.4, 9.4)],
              [(cx - 5.4, 11.6, 10.1), (cx + 5.4, 11.6, 10.1), (cx, 13.4, 10.1)]]), trim)  # the pediment
    plate([(-4.4, 11.75, 0.0), (4.4, 11.75, 0.0), (0, 13.1, 0.0)], wall, face(cx, 10.12))
    oval(face(cx, 10.12), 0, 12.25, 0.75, 0.5, trim)
    add(loft([[(-4.4, 11.7, -8.0), (5.1, 11.7, -8.0), (5.1, 11.7, 8.6), (-4.4, 11.7, 8.6)],
              [(-3.3, 14.6, -6.9), (4.0, 14.6, -6.9), (4.0, 14.6, 7.5), (-3.3, 14.6, 7.5)]]), roof, flat=True)
    blk(-3.3, 4.0, -6.9, 7.5, 14.6, 14.75, "zinc")
    for z in (-6.9, 7.5):
        for i in range(10):  # the cresting
            add(box(0.06, 0.45, 0.06), iron, M(-3.3 + 7.3 * i / 9, 14.97, z))
    for z in (-2.5, 2.5):  # dormers on the mansard's sides
        for sx in (-1, 1):
            add(box(0.9, 1.3, 1.0), trim, M(cx + sx * 4.35, 13.0, z))
    add(cyl(0.05, 0.07, 6.0, 6), "white", M(cx, 17.75, 6.0))  # the flagstaff
    add(box(2.4, 1.6, 0.04), "flag_red", M(cx, 19.8, 6.0, 0, pi / 2, 0) @ M(-1.25, 0, 0))

    # --- the glazed marquise over the gate: iron frame, glass, two posts, a curved brow
    add(box(5.2, 0.12, 3.2), "glass_blue", M(cx, 4.55, 11.2, 0.12, 0, 0))
    blk(cx - 2.7, cx + 2.7, 9.6, 12.9, 4.15, 4.3, iron)
    add(cyl(0.45, 0.45, 5.6, 8), iron, M(cx, 4.15, 12.9, 0, 0, pi / 2, 0.6, 1, 1))  # the brow (half under the deck)
    for sx in (-1, 1):
        add(cyl(0.08, 0.1, 3.4, 6), iron, M(cx + sx * 2.4, 2.5, 12.6))
    for k in range(3):  # steps up to the gate
        blk(cx - 2.0, cx + 2.0, 9.6, 10.6 + 0.5 * (2 - k), 0, 0.27 * (k + 1), "stone_light")

    # --- the forecourt: a paved walk to the gate between two lawns (the garden on Ngô Quyền)
    lawn = mat_add("bbp_lawn", "#6f9a4d", 0.95, 0.0)
    walk = mat_add("bbp_walk_paving", "#c8c0ad", 0.9, 0.0)
    for x0, x1, c in ((-24.0, cx - 2.2, lawn), (cx - 2.2, cx + 2.2, walk), (cx + 2.2, 24.0, lawn)):
        add(([(x0, 0.03, 9.6), (x1, 0.03, 9.6), (x1, 0.03, 18.5), (x0, 0.03, 18.5)], [(3, 2, 1, 0)]), c)

    # --- the back and the ends: plainer windows
    for x in (-19.4, -14.5, -10.5, 11.5, 15.5, 19.4):
        T = face(x, -5.5, pi)
        window(T, 1.6, 1.5, 2.8, True, 0.2)
        window(T, 6.4, 1.4, 2.4, False, 0.2)
    for x in (-4.0, 0.5, 5.0):
        T = face(x, -13.5, pi)
        window(T, 1.6, 1.6, 3.0, True, 0.2)
        window(T, 6.4, 1.5, 2.6, False, 0.2)
    for sx, xe in ((1, 24.0), (-1, -24.4)):
        for z in (-1.5, 5.0):
            T = face(xe, z, sx * pi / 2)
            window(T, 1.6, 1.5, 2.8, True, 0.2)
            window(T, 6.4, 1.4, 2.4, False, 0.2)
