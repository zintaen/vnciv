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
    grey = mat_add("btpn_band_render", "#b9b6ae", 0.8, 0.0)
    a = radians(16.6)
    A.front = radians(196.6)
    R = M(0, 0, 0, 0, -a, 0)  # local x = w (ESE), local -z = u (NNE, away from Lý Thường Kiệt)

    def blk(u0, u1, w0, w1, y0, y1, col, **kw):
        A.add(box(w1 - w0, y1 - y0, u1 - u0), col, R @ M((w0 + w1) / 2, (y0 + y1) / 2, -(u0 + u1) / 2), **kw)

    def ribbons(u0, u1, w0, w1, floors, skip=()):  # window ribbons on the four faces, a band per storey
        for f in range(1, floors):
            y = f * 3.8
            blk(u0 - 0.06, u1 + 0.06, w0 - 0.06, w1 + 0.06, y - 0.15, y + 0.15, grey)
            for face in ("s", "n", "w", "e"):
                if face in skip:
                    continue
                if face in "sn":
                    u = u0 if face == "s" else u1
                    blk(u - 0.04, u + 0.04, w0 + 1.0, w1 - 1.0, y + 0.9, y + 2.9, "glass_lit")
                else:
                    w = w0 if face == "w" else w1
                    blk(u0 + 1.0, u1 - 1.0, w - 0.04, w + 0.04, y + 0.9, y + 2.9, "glass_lit")

    def roof(u0, u1, w0, w1, y):
        blk(u0, u1, w0, w1, y, y + 0.9, render)  # parapet (the inside is filled: a flat roof)
        blk(u0 + 0.3, u1 - 0.3, w0 + 0.3, w1 - 0.3, y + 0.9, y + 0.95, "concrete")

    H5, H4 = 19.0, 15.2
    blk(-19.1, -3.0, -22.3, -9.2, 0, H5, render)  # the front block
    blk(-3.0, 34.6, -17.8, -6.2, 0, H5, render)  # the strip back from it
    blk(12.9, 34.6, -6.2, 15.9, 0, H4, render)  # the rear block
    blk(-19.15, -3.0, -22.35, -9.15, 0, 0.6, grey)
    ribbons(-19.1, -3.0, -22.3, -9.2, 5, skip=("s",))
    ribbons(-3.0, 34.6, -17.8, -6.2, 5, skip=("s",))
    ribbons(12.9, 34.6, -6.2, 15.9, 4, skip=("w",))
    roof(-19.1, -3.0, -22.3, -9.2, H5)
    roof(-3.0, 34.6, -17.8, -6.2, H5)
    roof(12.9, 34.6, -6.2, 15.9, H4)
    blk(0.0, 8.0, -15.5, -9.0, H5 + 0.9, H5 + 3.0, grey)  # roof plant box
    # the front to Lý Thường Kiệt: a glazed double-height entrance under a canopy, white fins over glass above
    blk(-19.2, -19.1, -20.8, -10.7, 0.6, 7.2, "glass_blue")
    blk(-21.0, -19.1, -21.8, -9.7, 7.2, 7.6, render)  # canopy
    for k in range(4):
        blk(-19.25, -19.1, -20.8 + k * 3.37 - 0.12, -20.8 + k * 3.37 + 0.12, 0.6, 7.2, "steel")
    blk(-19.18, -19.1, -21.6, -9.9, 8.0, H5 - 0.6, "glass_lit")
    for k in range(13):
        w = -21.7 + k * (12.4 / 12)
        blk(-19.9, -19.1, w - 0.12, w + 0.12, 7.6, H5, render)
