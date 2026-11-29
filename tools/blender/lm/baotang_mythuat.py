# Bảo tàng Mỹ thuật TP. Hồ Chí Minh (Fine Arts Museum: the Hui Bon Hoa mansions, 1929–1934), 97A Phó Đức Chính.
# Facts: vi.wikipedia "Bảo tàng Mỹ thuật Thành phố Hồ Chí Minh" (read 2026-11-30): three-storey buildings; the museum
# opened in 1991. OSM way 802157425 (the grounds) and its five building:parts give the plan (heights 9.6 / 6.4 m, i.e.
# three and two levels). Drawn from the Commons photo "Bảo tàng Mỹ thuật Thành phố Hồ Chí Minh.jpg" (visual reference
# only), estimated: storeys of 4.4 m (14 m and 10 m blocks; 8 m for the parts without a height), the yellow render with
# white trim, arched top-floor windows and red tiled hipped roofs.
@landmark("lma_baotang_mythuat", "hcm", "Q2756351", ao_r=3.0, night="flood",
          note="Fine Arts Museum: yellow colonial mansions with white trim and red tiled roofs, from the OSM parts")
def lma_baotang_mythuat(A, L):
    b = radians(139.3 + 180.0)  # the main building's front toward Phó Đức Chính (north-west)
    A.front = b
    B = frame(b)
    wall = mat_add("mt_wall", "#e9c766", 0.85, 0.0)
    white = mat_add("mt_trim", "#f5efdd", 0.75, 0.0)
    for h, _mh, _r, _rh, _c, _rc, poly in parts(L):
        hh = {9.6: 14.0, 6.4: 10.0}.get(h, 8.0)
        p = local(L, b, poly)
        colonial(A, B, p, hh, wall, white, "tile_red", floors=round(hh / 4.4), pitch=4.4, rise=2.4, inset=2.4)
