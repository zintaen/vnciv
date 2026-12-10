# Bảo tàng Phụ nữ Việt Nam (Vietnamese Women's Museum, 36 Lý Thường Kiệt; building of 1995, renovated 2010)
# (executed by vnkit_lm.py). A modern building: massing only.
#
# Measured: the OpenStreetMap building (way 704147279) inside the museum's site (way 704147278), read in its own frame
# (long axis bearing 16.6°): the front block toward Phố Lý Thường Kiệt (u -19.1..-3 along the axis, w -22.3..-9.2), the
# strip running back from it (to u 34.6, w -17.8..-6.2) and the rear block (u 12.9..34.6, w -9.2..15.9); the forecourt
# (u -31..-19) is the site's, not built.
# Drawn, not measured (OSM has no height or levels): five storeys of 3.8 m for the front block and strip (19 m), four
# for the rear block (15.2 m), the glazed double-height entrance, the white vertical fins over the front's glass, the
# window ribbons and the roof plant boxes; the colours (white and light grey render, dark glass). Commons Category:
# Vietnamese Women's Museum as visual reference. The statue in the hall is not visible outside and is not drawn.
@landmark("lma_baotangphunu", "hn", "Q10743287", note="Vietnamese Women's Museum: five-storey white block with a glazed "
          "entrance and fins, lower rear block (massing)", ao_r=3.0, night="flood")
def lma_baotangphunu(A, L):
    render = mat_add("btpn_render", "#ebe8e1", 0.8, 0.0)
    grey = mat_add("btpn_band_render", "#b9b6ae", 0.8, 0.0, "plaster")
    a = radians(16.6)
    A.front = radians(196.6)
    R = M(0, 0, 0, 0, -a, 0)  # local x = w (ESE), local -z = u (NNE, away from Lý Thường Kiệt)

    def blk(u0, u1, w0, w1, y0, y1, col, trim_band=None, **kw):
        m = R @ M((w0 + w1) / 2, (y0 + y1) / 2, -(u0 + u1) / 2)
        g = box(w1 - w0, y1 - y0, u1 - u0)
        if trim_band:
            A.add_trim(g, col, trim_band, m, **kw)
        else:
            A.add(g, col, m, **kw)

    def storey_shell(u0, u1, w0, w1, floors, skip=()):
        """Structural massing with true recessed ribbon window pockets: spandrel bands + corner piers at full size,
        window glazing & vertical mullions inset 0.28 m behind the wall plane."""
        pw = 1.2  # corner pier width
        for f in range(floors):
            yb = f * 3.8
            yt = (f + 1) * 3.8
            if f == 0:
                blk(u0, u1, w0, w1, 0.0, 3.8, render, "plaster")
                blk(u0 - 0.05, u1 + 0.05, w0 - 0.05, w1 + 0.05, 0.0, 0.65, grey, "stone_plinth")
                continue
            # spandrel wall band (floor slab + sill wall)
            blk(u0, u1, w0, w1, yb, yb + 0.95, render, "plaster")
            # projecting horizontal architectural trim band at slab level
            blk(u0 - 0.08, u1 + 0.08, w0 - 0.08, w1 + 0.08, yb - 0.14, yb + 0.14, grey, "stone_cornice")
            # upper lintel spandrel
            blk(u0, u1, w0, w1, yt - 0.85, yt, render, "plaster")
            wy0, wy1 = yb + 0.95, yt - 0.85
            # inset core behind ribbon windows
            iu0 = u0 + (0.0 if "s" in skip else 0.28)
            iu1 = u1 - (0.0 if "n" in skip else 0.28)
            iw0 = w0 + (0.0 if "w" in skip else 0.28)
            iw1 = w1 - (0.0 if "e" in skip else 0.28)
            blk(iu0, iu1, iw0, iw1, wy0, wy1, "glass_lit")
            # solid corner piers at full outer footprint
            for cu0, cu1 in ((u0, u0 + pw), (u1 - pw, u1)):
                for cw0, cw1 in ((w0, w0 + pw), (w1 - pw, w1)):
                    blk(cu0, cu1, cw0, cw1, wy0, wy1, render, "plaster")
            # solid flush walls on skipped faces + vertical aluminum mullions on glazed faces
            for face in ("s", "n", "w", "e"):
                if face in skip:
                    if face in "sn":
                        uu0, uu1 = (u0, u0 + 0.30) if face == "s" else (u1 - 0.30, u1)
                        blk(uu0, uu1, w0 + pw, w1 - pw, wy0, wy1, render, "plaster")
                    else:
                        ww0, ww1 = (w0, w0 + 0.30) if face == "w" else (w1 - 0.30, w1)
                        blk(u0 + pw, u1 - pw, ww0, ww1, wy0, wy1, render, "plaster")
                elif face in "sn":
                    uu = u0 + 0.14 if face == "s" else u1 - 0.14
                    span = (w1 - w0) - 2 * pw
                    nm = max(2, round(span / 2.6))
                    for k in range(1, nm):
                        ww = w0 + pw + span * k / nm
                        blk(uu - 0.08, uu + 0.08, ww - 0.05, ww + 0.05, wy0, wy1, "steel")
                else:
                    ww = w0 + 0.14 if face == "w" else w1 - 0.14
                    span = (u1 - u0) - 2 * pw
                    nm = max(2, round(span / 2.6))
                    for k in range(1, nm):
                        uu = u0 + pw + span * k / nm
                        blk(uu - 0.05, uu + 0.05, ww - 0.08, ww + 0.08, wy0, wy1, "steel")

    def roof(u0, u1, w0, w1, y):
        blk(u0 - 0.06, u1 + 0.06, w0 - 0.06, w1 + 0.06, y - 0.12, y + 0.14, grey, "stone_cornice")
        blk(u0, u1, w0, w1, y + 0.14, y + 0.9, render, "plaster")  # parapet
        blk(u0 + 0.3, u1 - 0.3, w0 + 0.3, w1 - 0.3, y + 0.9, y + 0.95, "concrete")

    H5, H4 = 19.0, 15.2
    storey_shell(-19.1, -3.0, -22.3, -9.2, 5, skip=("s",))
    storey_shell(-3.0, 34.6, -17.8, -6.2, 5, skip=("s",))
    storey_shell(12.9, 34.6, -6.2, 15.9, 4, skip=("w",))
    roof(-19.1, -3.0, -22.3, -9.2, H5)
    roof(-3.0, 34.6, -17.8, -6.2, H5)
    roof(12.9, 34.6, -6.2, 15.9, H4)
    blk(0.0, 8.0, -15.5, -9.0, H5 + 0.9, H5 + 3.0, grey, "plaster")  # roof plant box
    # the front to Lý Thường Kiệt: recessed double-height entrance lobby + mullions + upper recessed curtain wall behind fins
    blk(-19.1, -18.6, -22.3, -20.8, 0.65, H5, render, "plaster")  # flanking south-front return piers
    blk(-19.1, -18.6, -10.7, -9.2, 0.65, H5, render, "plaster")
    blk(-18.72, -18.52, -20.8, -10.7, 0.65, 7.2, "glass_blue")  # recessed entrance glass
    blk(-18.68, -18.50, -17.3, -14.2, 0.65, 3.2, "glass_dark")  # central revolving/double entrance doors
    blk(-21.1, -19.0, -21.8, -9.7, 7.2, 7.62, render, "plaster")  # projecting entrance canopy
    blk(-21.15, -19.0, -21.85, -9.65, 7.2, 7.36, grey, "stone_cornice")
    for k in range(5):
        ww = -20.8 + k * (10.1 / 4)
        blk(-19.12, -18.70, ww - 0.10, ww + 0.10, 0.65, 7.2, "steel")
    blk(-18.75, -18.52, -21.0, -10.5, 7.62, H5 - 0.4, "glass_lit")  # upper curtain glass recessed behind fins
    for y in (11.4, 15.2):
        blk(-19.12, -18.70, -20.9, -10.6, y - 0.14, y + 0.14, grey, "stone_cornice")
    for k in range(13):
        w = -21.7 + k * (12.4 / 12)
        blk(-19.9, -18.70, w - 0.12, w + 0.12, 7.6, H5, render, "plaster")
