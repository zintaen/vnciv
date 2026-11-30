"""The foliage atlas layout (web/assets/game/tex/foliage-<size>.webp, painted by tools/foliage_tex.py), shared by the
painter and the models that map leaf cards onto it (vnkit_c_foliage.py). Pure data, no imports.

Cells are pixel rects (x, y, w, h) on the 1024 px master, y down from the top: glTF's UV convention (v = 0 at the top
row; the game loads the texture with flipY false). "white" is opaque white: a model's non-leaf parts (trunks, poles)
point their UVs at its centre, so the map leaves their vertex colours as they are. Cluster cells (broad_*, feathery,
pine, bamboo, rice*, grass, reed, weed) grow from the bottom centre (s 0.5, t 1) upward; "frond" grows from the left
edge to the right along its middle line (t 0.5), leaflets above and below; "banana" likewise (blade along the middle)."""
SIZE = 1024
CELLS = {
    "white": (0, 0, 64, 192),
    "frond": (64, 0, 960, 192),        # coconut / areca / royal palm frond: rachis + pinnate leaflets
    "banana": (0, 192, 512, 256),      # chuối: oblong blade, midrib, torn margins
    "bamboo": (512, 192, 256, 256),    # tre: a twig with narrow lanceolate leaves
    "pine": (768, 192, 256, 256),      # thông ba lá: needle tufts in threes on a twig
    "broad_large": (0, 448, 256, 256),   # bàng, dầu, cao su: large obovate leaves in whorls
    "broad_glossy": (256, 448, 256, 256),  # đa, cà phê, hồ tiêu: elliptic glossy leaves, paired
    "broad_small": (512, 448, 256, 256),   # chè, keo (phyllodes), weeds: small dense leaves
    "feathery": (768, 448, 256, 256),      # phượng: bipinnate, fine leaflets
    "rice": (0, 704, 256, 256),          # lúa: a hill of upright blades
    "rice_ripe": (256, 704, 256, 256),   # lúa chín: blades + drooping grain panicles
    "grass": (512, 704, 256, 256),       # cỏ: a tuft of fine blades
    "reed": (768, 704, 256, 256),        # lau sậy / cói: tall blades with plumes
    "stubble": (0, 960, 256, 64),        # rạ: cut straw stalks
    "weed": (256, 960, 256, 64),         # a low broadleaf rosette (wide, short)
}


def uv(cell, s, t):
    """(u, v) of a point in a cell: s 0..1 left to right, t 0..1 top to bottom (half a texel kept off the edges)."""
    x, y, w, h = CELLS[cell]
    return ((x + 1 + s * (w - 2)) / SIZE, (y + 1 + t * (h - 2)) / SIZE)


WHITE_UV = uv("white", 0.5, 0.5)
