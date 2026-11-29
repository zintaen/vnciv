# --- Bảo tàng Cách mạng Việt Nam (the former Hôtel des Douanes / Sở Thương chính, 1917; now part of the National Museum
# of History) -------------------------------------------------------------------------------------------------------
# Measured: the OpenStreetMap outlines in landmarks.json (way 37933258 site; the main building ≈ 85 × 74 m and a
# 6 × 26 m annex on the south-west): placed and turned by them, the front taken on Tông Đản (WSW, 253.3°, square to
# the outline's long sides). Drawn, not measured (OSM gives no heights or courtyard; Wikimedia Commons as reference,
# commons.wikimedia.org/wiki/Category:Vietnam_Museum_of_Revolution): the perimeter block of 13 m deep wings round a
# courtyard, two storeys to an 11 m cornice under tiled hip roofs, the arched window rhythm, the central entrance
# pavilion with its pediment and columns, the colours (yellow walls, white trim, brown-red tiles as photographed).
from mathutils import Vector  # noqa: E402


@landmark("lma_baotangcachmang", "hn", "Q5370340", note="Museum of the Revolution (old customs house): yellow "
          "two-storey perimeter block, hip roofs, pedimented entrance", ao_r=3.0, night="flood")
def lma_baotangcachmang(A, L):
    wall = mat_add("btcm_wall", "#f0d488", 0.85, 0.0)  # yellow, lightened for the game's textures and AO
    tile = mat_add("btcm_roof_tile", "#9a4f33", 0.75, 0.0)
    tile_d = mat_add("btcm_roof_tile_old", "#844430", 0.8, 0.0)  # a second, older tone on the side wings
    trim = mat_add("btcm_trim", "#f9f5ea", 0.7, 0.0)
    glass = mat_add("btcm_glass", "#46626a", 0.15, 0.1)
    stain = mat_add("btcm_wall_stain", "#d4bb7c", 0.9, 0.0)
    plinth = mat_add("btcm_plinth_stone", "#a39b8b", 0.9, 0.0)
    F0 = frame(radians(253.3))  # local +z = the Tông Đản front (z 43)
    A.front = radians(253.3)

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

    def rect(x0, y0, x1, y1, d):
        return [(x0, y0, d), (x1, y0, d), (x1, y1, d), (x0, y1, d)]

    def arched(w, y0, h, d, n=4):
        r = w / 2
        return [(-r, y0, d), (r, y0, d)] + [(r * cos(pi * k / n), y0 + h - r + r * sin(pi * k / n), d) for k in range(n + 1)]

    def window(T, y0, w, h, f=0.25):
        plate(arched(w + 2 * f, y0 - f, h + 2 * f, 0.03), trim, T)
        plate(arched(w, y0, h, 0.06), glass, T)
        plate(rect(-w / 2 - f - 0.1, y0 - f - 0.22, w / 2 + f + 0.1, y0 - f, 0.08), trim, T)

    RY = {"z1": 0.0, "z0": pi, "x1": pi / 2, "x0": -pi / 2}

    def wing(x0, x1, z0, z1, out, h=11.0, tl=tile):
        """A two-storey wing under a hip roof; framed arched windows per bay and storey on its street faces `out`
        (the courtyard faces stay plain: seldom seen, and the pack's budget), a plinth band, weathering."""
        along_x = (x1 - x0) >= (z1 - z0)
        blk(x0, x1, z0, z1, 0.0, h, wall)
        blk(x0 - 0.4, x1 + 0.4, z0 - 0.4, z1 + 0.4, h, h + 0.7, trim)
        w, l = (z1 - z0, x1 - x0) if along_x else (x1 - x0, z1 - z0)
        add(hip(w + 0.8, l + 0.8, 4.2, h + 0.7), tl, M((x0 + x1) / 2, 0, (z0 + z1) / 2, 0, pi / 2 if along_x else 0, 0),
            flat=True)
        for f in out:  # "z0" / "z1" / "x0" / "x1"
            ax = f[0] == "z"
            v = {"z0": z0, "z1": z1, "x0": x0, "x1": x1}[f]
            a0, a1 = (x0, x1) if ax else (z0, z1)
            n = int((a1 - a0) / 3.6)
            for k in range(n):
                u = a0 + (a1 - a0) * (k + 0.5) / n
                T = M(u, 0, v, 0, RY[f], 0) if ax else M(v, 0, u, 0, RY[f], 0)
                window(T, 1.4, 1.5, 3.0)
                window(T, 6.5, 1.5, 2.9)
            c = (a0 + a1) / 2
            T = M(c, 0, v, 0, RY[f], 0) if ax else M(v, 0, c, 0, RY[f], 0)
            L2 = (a1 - a0) / 2
            plate(rect(-L2, 0.0, L2, 0.8, 0.02), plinth, T)
            plate(rect(-L2, 5.4, L2, 5.8, 0.05), trim, T)  # the string course
            plate(rect(-L2, h - 0.9, L2, h - 0.02, 0.02), stain, T)

    wing(-42.3, 40.8, 30.0, 43.0, ("z1", "x0", "x1"))  # the front (Tông Đản)
    wing(-37.0, 44.0, -31.0, -18.0, ("z0", "x0", "x1"))  # the back
    wing(-40.3, -27.3, -18.0, 30.0, ("x0",), tl=tile_d)
    wing(31.0, 44.0, -18.0, 30.0, ("x1",), tl=tile_d)
    wing(-41.7, -36.1, -51.4, -24.9, (), 6.0)  # the annex (OSM part)
    # the entrance pavilion on the front: taller, with four columns and a pediment
    blk(-7.0, 7.0, 42.0, 45.0, 0.0, 13.0, wall)
    blk(-7.4, 7.4, 41.6, 45.4, 13.0, 13.8, trim)
    for x in (-5.0, -1.8, 1.8, 5.0):
        add(cyl(0.45, 0.5, 10.0, 8), trim, M(x, 5.6, 46.0))
    blk(-6.0, 6.0, 45.0, 46.8, 0.0, 0.6, plinth)
    blk(-6.2, 6.2, 45.0, 46.6, 10.6, 11.4, trim)
    plate(arched(3.4, 0.6, 5.2, 0.03), trim, M(0, 0, 45.0))  # the door, framed
    plate(arched(2.9, 0.6, 4.9, 0.06), glass, M(0, 0, 45.0))
    add(loft([[(-7.4, 13.8, 45.4), (7.4, 13.8, 45.4), (0.0, 16.4, 45.4)],
              [(-7.4, 13.8, 44.6), (7.4, 13.8, 44.6), (0.0, 16.4, 44.6)]]), trim)  # the pediment
    add(gable(14.8, 4.4, 2.6, 0.0, 13.8), tile, M(0, 0, 43.4), flat=True)
    add(cyl(0.03, 0.03, 5.0, 4), "white", M(0, 18.9, 44.6))
    add(box(1.8, 1.2, 0.04), "flag_red", M(0.95, 20.7, 44.6))
