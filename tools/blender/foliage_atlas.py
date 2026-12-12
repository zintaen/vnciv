"""The foliage atlas layout (web/assets/game/tex/foliage-<size>.webp, painted by tools/foliage_tex.py), shared by the
painter and the models that map leaf cards onto it (vnkit_c_foliage.py). Pure data, no imports.

Cells are pixel rects (x, y, w, h) on the 1024 px master, y down from the top: glTF's UV convention (v = 0 at the top
row; the game loads the texture with flipY false). "white" is opaque white: a model's non-leaf parts (trunks, poles)
point their UVs at its centre, so the map leaves their vertex colours as they are. Cluster cells (broad_*, feathery,
pine, bamboo, rice*, grass, reed, weed) grow from the bottom centre (s 0.5, t 1) upward; "frond" grows from the left
edge to the right along its middle line (t 0.5), leaflets above and below; "banana" likewise (blade along the middle)."""
SIZE = 2048
# Cells (x, y, w, h) on the 2048x2048 botanical foliage atlas (same fractional layout as 1024x1024).
CELLS = {
    "white": (0, 0, 128, 384),
    "frond": (128, 0, 1920, 384),       # coconut / areca / royal palm frond: rachis + pinnate leaflets
    "banana": (0, 384, 1024, 512),     # chuối: oblong blade, midrib, torn margins
    "bamboo": (1024, 384, 512, 512),   # tre: a twig with narrow lanceolate leaves
    "pine": (1536, 384, 512, 512),     # thông ba lá: needle tufts in threes on a twig
    "broad_large": (0, 896, 512, 512),   # bàng, dầu, cao su: large obovate leaves in whorls
    "broad_glossy": (512, 896, 512, 512),  # đa, cà phê, hồ tiêu: elliptic glossy leaves, paired
    "broad_small": (1024, 896, 512, 512),  # chè, keo (phyllodes), weeds: small dense leaves
    "feathery": (1536, 896, 512, 512),     # phượng: bipinnate, fine leaflets
    "rice": (0, 1408, 512, 512),         # lúa: a hill of upright blades
    "rice_ripe": (512, 1408, 512, 512),  # lúa chín: blades + drooping grain panicles
    "grass": (1024, 1408, 512, 512),     # cỏ: a tuft of fine blades
    "reed": (1536, 1408, 512, 512),      # lau sậy / cói: tall blades with plumes
    "stubble": (0, 1920, 512, 128),      # rạ: cut straw stalks
    "weed": (512, 1920, 512, 128),       # a low broadleaf rosette (wide, short)
}


def uv(cell, s, t):
    """(u, v) of a point in a cell: s 0..1 left to right, t 0..1 top to bottom (half a texel kept off the edges)."""
    x, y, w, h = CELLS[cell]
    return ((x + 1 + s * (w - 2)) / SIZE, (y + 1 + t * (h - 2)) / SIZE)


# Solid white opaque sub-UVs inside CELLS["white"] so impostor.py stays pure white*vertexColor while
# plantMat shaders decode bark PBR material ID (1..4) with zero extra GLB bytes or varyings.
WHITE_UV = uv("white", 0.18, 0.12)
BARK_IDS = {"smooth": 1, "fissured": 2, "palm": 3, "bamboo": 4}
BARK_UV = {
    "smooth": uv("white", 0.80, 0.20),
    "fissured": uv("white", 0.80, 0.43),
    "palm": uv("white", 0.80, 0.66),
    "bamboo": uv("white", 0.80, 0.88),
}
