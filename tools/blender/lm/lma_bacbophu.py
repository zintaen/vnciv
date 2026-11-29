# --- Bắc Bộ Phủ (Résidence supérieure du Tonkin, 1918; seized 19 August 1945; now the Government guest house) ----------
# Measured: the OpenStreetMap outline (way 704153616, 2 levels, building:colour #DFC86D, roof #718984) and its three
# building:parts in landmarks.json: the central pavilion (10 × 19 m, mansard, 8 m), two gabled wings (16 × 8 m, 6.4 m);
# the outline's extra width around the wings reads as their verandas, the 8 × 8 m bay on the west as the porch.
# Orientation: the long axis 17° (OSM); the porch side (WNW, 287°) taken as the front. Drawn, not measured (Wikimedia
# Commons reference: commons.wikimedia.org/wiki/Category:Bắc_Bộ_Phủ): the storey heights (OSM's 8 m and 6.4 m read
# as eaves, the mansard 5 m over them), the arcades' 3 m bays, dormers, balustrades, the porch's three arches and
# terrace, the hipped wing roofs.
@landmark("lma_bacbophu", "hn", "Q10743330", note="Tonkin Palace: mansard central pavilion, arcaded two-storey wings, "
          "porch with terrace", ao_r=3.0, night="flood")
def lma_bacbophu(A, L):
    wall = mat_add("bbp_wall", "#dfc86d", 0.85, 0.0)  # OSM building:colour
    roof = mat_add("bbp_roof", "#718984", 0.6, 0.2)  # OSM roof:colour of the parts (zinc-grey slate)
    trim = "stucco_trim"
    dark = "dark_opening"
    F0 = frame(radians(287.0))  # local +z = the porch front; x along the long axis
    A.front = radians(287.0)

    def add(part, c, m=None, **kw):
        A.add(part, c, F0 @ (m if m is not None else M()), **kw)

    def blk(x0, x1, z0, z1, y0, y1, c, **kw):
        add(box(x1 - x0, y1 - y0, z1 - z0), c, M((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), **kw)

    def arch(x, y, w, h, z, ry=0.0, c=dark, d=0.3):
        add(box(w, h - w / 2, d), c, M(x, y + (h - w / 2) / 2, z, 0, ry, 0))
        add(cyl(w / 2, w / 2, d, 10), c, M(x, y + h - w / 2, z, 0, ry, 0) @ M(0, 0, 0, pi / 2, 0, 0))

    def arcade(x0, x1, z, y0, h, n, ry=0.0):
        """A wall face with n arches between x0 and x1 at z (or along z when ry turns it)."""
        bay = (x1 - x0) / n
        for k in range(n):
            u = x0 + bay * (k + 0.5)
            if ry:
                arch(z, y0, bay * 0.62, h, u, ry)
            else:
                arch(u, y0, bay * 0.62, h, z)

    add(prism([(-24.6, -9.6), (24.9, -9.6), (24.9, 6.2), (-24.6, 6.2)], 0.6), "stone_light")  # the plinth
    # --- the wings: veranda'd two-storey blocks (x ±5…±24, z -9…5.6), arcades on both storeys, hipped roofs
    for s in (1, -1):
        xa, xb = (5.0, 24.3) if s > 0 else (-24.0, -5.0)
        blk(xa, xb, -9.0, 5.5, 0.6, 7.6, wall)
        for zf in (5.52, -9.02):
            arcade(xa + 0.4, xb - 0.4, zf, 0.9, 3.0, 6)
            arcade(xa + 0.4, xb - 0.4, zf, 4.4, 2.8, 6)
            blk(xa, xb, zf - 0.3, zf + 0.3, 3.9, 4.2, trim)  # floor band
        xe = xb if s > 0 else xa
        arcade(-8.6, 5.2, xe + 0.02 * s, 0.9, 3.0, 4, pi / 2)
        arcade(-8.6, 5.2, xe + 0.02 * s, 4.4, 2.8, 4, pi / 2)
        blk(xa - 0.4 * (s < 0), xb + 0.4 * (s > 0), -9.4, 5.9, 7.6, 8.1, trim)  # cornice
        add(hip(15.3, abs(xb - xa) + 0.8, 3.4, 8.1), roof, M((xa + xb) / 2, 0, -1.75, 0, pi / 2, 0), flat=True)
        for q in (0.3, 0.7):  # two chimneys a wing
            add(box(0.8, 2.0, 0.8), wall, M(xa + (xb - xa) * q, 10.6, -3.0))
    # --- the central pavilion: three storeys of openings under a tall mansard with dormers (OSM: 8 m, mansard)
    blk(-5.5, 4.7, -9.1, 9.9, 0.6, 9.0, wall)
    for z in (9.92, -9.12):
        for x in (-2.8, 0.0, 2.8):
            arch(x, 1.0, 1.6, 3.2, z)
            arch(x, 4.8, 1.5, 3.0, z)
        blk(-5.8, 5.0, z - 0.3, z + 0.3, 4.3, 4.6, trim)
    for x in (-5.5, 4.7):  # quoins
        for z in (-9.1, 9.9):
            blk(x - 0.3, x + 0.3, z - 0.3, z + 0.3, 0.6, 9.0, trim)
    blk(-5.9, 5.1, -9.5, 10.3, 9.0, 9.6, trim)
    add(loft([[(-5.9, 9.6, -9.5), (5.1, 9.6, -9.5), (5.1, 9.6, 10.3), (-5.9, 9.6, 10.3)],
              [(-4.6, 13.2, -8.2), (3.8, 13.2, -8.2), (3.8, 13.2, 9.0), (-4.6, 13.2, 9.0)],
              [(-3.2, 14.8, -6.8), (2.4, 14.8, -6.8), (2.4, 14.8, 7.6), (-3.2, 14.8, 7.6)]]), roof, flat=True)
    blk(-3.4, 2.6, -7.0, 7.8, 14.8, 15.1, "zinc")  # the cresting rail on the flat top
    for z, ry in ((9.6, 0.0), (-9.4, pi)):  # dormers on the mansard's long faces (front and back)
        for x in (-2.6, 0.0, 2.6):
            add(box(1.2, 1.8, 1.2), trim, M(x, 11.3, z - 0.8 * (1 if ry == 0 else -1)))
            add(box(0.7, 1.2, 0.2), dark, M(x, 11.2, z - 0.15 * (1 if ry == 0 else -1)))
            add(cyl(0.7, 0.7, 1.3, 10), trim, M(x, 12.2, z - 0.8 * (1 if ry == 0 else -1), pi / 2, 0, 0, 1, 1, 1))
    # --- the porch (x -8.6…7.6, z 9.9…13.5): three arches, a balustraded terrace over it, steps
    blk(-8.6, 7.6, 9.9, 13.5, 0.6, 4.6, wall)
    arcade(-8.2, 7.2, 13.52, 0.6, 3.6, 3)
    arcade(10.0, 13.3, -8.62, 0.6, 3.0, 1, pi / 2)
    arcade(10.0, 13.3, 7.62, 0.6, 3.0, 1, pi / 2)
    blk(-8.9, 7.9, 9.9, 13.8, 4.6, 5.0, trim)
    for x in [-8.5 + k * 0.42 for k in range(39)]:
        add(cyl(0.09, 0.09, 0.7, 6), trim, M(x, 5.35, 13.6))
    blk(-8.9, 7.9, 13.45, 13.75, 5.7, 5.9, trim)
    for k in range(3):
        blk(-4.0, 3.0, 13.5, 14.4 + 0.5 * (2 - k), 0, 0.2 * (k + 1), "stone_light")
    add(cyl(0.03, 0.03, 5.0, 4), "white", M(-0.4, 17.6, 0.3))  # the flagstaff on the pavilion
    add(box(1.8, 1.2, 0.04), "flag_red", M(0.55, 19.4, 0.3))
