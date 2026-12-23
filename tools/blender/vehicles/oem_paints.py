"""Authentic Vietnamese-market OEM automotive, motorcycle, heavy-vehicle, and bicycle paint codes.

Covers all 462 vehicles across 94 brands in `catalog.py` (plus reference palettes for Lexus, Volvo,
Wuling, Dongfeng, Kamaz, Asama, and Martin 107), plus Luật Trật tự, an toàn giao thông đường bộ
2024 (Luật 36/2024/QH15) classification helpers.

Each paint swatch uses:
  {
    "name": "<Tên màu VN & hãng>",
    "code": "<Mã sơn OEM>",
    "hex": "#rrggbb",
    "finish": "metallic" | "pearl" | "solid" | "matte",
  }
The first paint entry (`paints[0]`) preserves the vehicle's default hero body color (`colors[0]`).
"""
from __future__ import annotations

import colorsys

VALID_FINISHES = ("metallic", "pearl", "solid", "matte")

VN_LAW_CLASSES = (
    "xe_tho_so",
    "xe_gan_may_moto",
    "oto_con",
    "oto_cho_nguoi",
    "oto_tai",
    "xe_chuyen_dung",
)


def _p(code, name, hx, finish="metallic"):
    return {"name": name, "code": code, "hex": hx.lower(), "finish": finish}


# ---------------------------------------------------------------------------
# Vietnamese Market OEM Palettes by Brand / Segment
# ---------------------------------------------------------------------------

_TOYOTA = [
    _p("070", "Trắng Ngọc Trai (White Pearl Crystal Shine)", "#f5f4ef", "pearl"),
    _p("040", "Trắng Sứ (Super White II)", "#f4f3ed", "solid"),
    _p("1D4", "Bạc Ánh Kim (Silver Metallic)", "#c4cbd3", "metallic"),
    _p("1G3", "Xám Bạc (Gray Metallic)", "#5a6068", "metallic"),
    _p("218", "Đen Attitude (Attitude Black Mica)", "#1d2026", "metallic"),
    _p("3R3", "Đỏ Đô (Red Mica Metallic)", "#9a2428", "metallic"),
    _p("3T3", "Đỏ Cá Tính (Emotional Red II)", "#c82e28", "metallic"),
    _p("4X7", "Nâu Đồng (Phantom Brown / Bronze)", "#5c5348", "metallic"),
    _p("8W7", "Xanh Dương (Dark Blue Mica)", "#1e4a7a", "metallic"),
    _p("8X8", "Xanh Đen (Slate Blue Metallic)", "#2d3c52", "metallic"),
    _p("4R0", "Vàng Cát (Beige Metallic)", "#d4a848", "metallic"),
    _p("4W9", "Cam Nhiệt Huyết (Orange Metallic)", "#c45a28", "metallic"),
    _p("5B9", "Vàng Năng Động (Citrus Yellow)", "#e8c428", "solid"),
]

_MAZDA = [
    _p("46V", "Đỏ Pha Lê (Soul Red Crystal)", "#9e1820", "metallic"),
    _p("25D", "Trắng Tuyết (Snowflake White Pearl)", "#f4f3ee", "pearl"),
    _p("46G", "Xám Titan (Machine Grey Metallic)", "#4b515c", "metallic"),
    _p("42M", "Xanh Đen (Deep Crystal Blue)", "#234a7c", "metallic"),
    _p("42A", "Xanh Thiên Thanh (Blue Reflex Mica)", "#2c384a", "metallic"),
    _p("41W", "Đen Bóng (Jet Black Mica)", "#1c1f26", "metallic"),
    _p("45P", "Bạc Ánh Kim (Sonic Silver)", "#c2c8cf", "metallic"),
    _p("47C", "Xám Xanh (Polymetal Grey)", "#5c6874", "metallic"),
]

_HONDA_CAR = [
    _p("NH-883P", "Trắng Ngà Ngọc Trai (Platinum White Pearl)", "#f4f3ee", "pearl"),
    _p("NH-731P", "Đen Ánh Độc Tôn (Crystal Black Pearl)", "#1d2026", "pearl"),
    _p("NH-830M", "Bạc Thời Trang (Lunar Silver Metallic)", "#c4cbd3", "metallic"),
    _p("NH-797M", "Xám Phong Cách (Modern Steel Metallic)", "#4b515c", "metallic"),
    _p("R-569M", "Đỏ Cá Tính (Ignite Red Metallic)", "#b82424", "metallic"),
    _p("R-543P", "Đỏ Mận (Carnelian Red Pearl)", "#9a1e24", "pearl"),
    _p("B-618M", "Xanh Lịch Lãm (Cosmic Blue Metallic)", "#234a84", "metallic"),
    _p("Y-75", "Vàng Năng Động (Attract Yellow Pearl)", "#e8c82e", "pearl"),
    _p("YR-607M", "Cam Thể Thao (Phoenix Orange Pearl)", "#d86828", "pearl"),
]

_HONDA_MOTO = [
    _p("NH-A76P", "Trắng Ngọc Trai (Pearl Fadeless White)", "#f2efe8", "pearl"),
    _p("NH-1", "Đen Bóng (Ross Black)", "#1e2128", "solid"),
    _p("NH-B25M", "Đen Nhám (Matte Gunpowder Black)", "#22262e", "matte"),
    _p("R-353P", "Đỏ Đô (Pearl Sienna Red)", "#9a2228", "pearl"),
    _p("R-258", "Đỏ Tươi (Winning Red)", "#c82424", "solid"),
    _p("PB-407", "Xanh Đen (Matte Cosmic Blue)", "#1f3a60", "matte"),
    _p("PB-396", "Xanh Dương (Pearl Spencer Blue)", "#205498", "pearl"),
    _p("YR-366M", "Nâu Đồng / Vàng Cát (Matte Axis Bronze)", "#7a6648", "matte"),
    _p("NH-A95M", "Xám Bạc Nhám (Matte Silver Metallic)", "#565c62", "matte"),
    _p("NH-124", "Nâu Nho Dream II (Super Burgundy)", "#4a2322", "metallic"),
    _p("BG-133", "Xanh Cửu Long Cổ (Classic Cub Blue-Green)", "#2b5d52", "solid"),
    _p("NH-138", "Trắng Ngà Cổ (Shasta White)", "#ece8dc", "solid"),
    _p("R-134", "Đỏ Cờ Honda DD (Fighting Red)", "#b82424", "solid"),
    _p("PB-215C", "Xanh Nước Biển Cub (Candy Blue)", "#4e7c96", "metallic"),
    _p("Y-163P", "Vàng Kem (Pearl Vanilla)", "#e8dfc8", "pearl"),
    _p("Y-124P", "Vàng Nghệ (Pearl Shining Yellow)", "#d4a628", "pearl"),
    _p("YR-250", "Cam Đậm (Repsol Vivid Orange)", "#e87828", "solid"),
    _p("PB-415", "Xanh Dương Nhạt (Coastal Slate Blue)", "#7ea8c4", "solid"),
    _p("R-380", "Hồng San Hô (Coral Rose)", "#c85848", "solid"),
]

_YAMAHA = [
    _p("DPBMC", "Xanh GP Racing (Deep Purplish Blue Metallic C)", "#1e4ca3", "metallic"),
    _p("SMX", "Đen Kim Loại (Black Metallic X)", "#1d2026", "metallic"),
    _p("VRC1", "Đỏ Rực (Vivid Red Cocktail 1)", "#c42b2b", "metallic"),
    _p("BWC1", "Trắng Ngọc Trai (Bluish White Cocktail 1)", "#f0efe8", "pearl"),
    _p("MDNM6", "Xám Nhám (Matte Dark Gray Metallic 6)", "#565c62", "matte"),
    _p("DRMK", "Đỏ Đô (Dark Red Metallic K)", "#9a1d24", "metallic"),
    _p("WNM1", "Trắng Ngà (Pearl Ivory White)", "#f4f2ea", "pearl"),
    _p("YB-M1", "Vàng Đen Racing (Yamaha Racing Yellow)", "#e8c830", "solid"),
    _p("PBMJ", "Xanh Bạc (Pastel Blue Metallic)", "#4e7c96", "metallic"),
    _p("S8", "Bạc Sáng (Silver 8)", "#d9d8d2", "metallic"),
    _p("CMX", "Kem Cát (Champagne Gold Metallic)", "#c8b89a", "metallic"),
    _p("VOM2", "Cam Đậm (Vivid Orange Metallic 2)", "#e8682a", "metallic"),
    _p("RM5", "Hồng Đậm (Deep Magenta)", "#c84672", "metallic"),
    _p("LBM4", "Xanh Lam Cổ (Light Blue Metallic 4)", "#7aa6b8", "metallic"),
]

_VINFAST = [
    _p("VF-W01", "Trắng Ngọc Trai (Brahminy White)", "#f4f2ec", "pearl"),
    _p("VF-R02", "Đỏ Thẫm (Crimson Red)", "#961e26", "metallic"),
    _p("VF-B03", "Xanh Dương (VinFast Blue)", "#23426c", "metallic"),
    _p("VF-G04", "Xanh Lục Sâu (Deep Ocean)", "#46585c", "metallic"),
    _p("VF-Y05", "Vàng Hè (Summer Yellow)", "#e6bf32", "solid"),
    _p("VF-K06", "Đen Bóng (Jet Black)", "#1d222a", "metallic"),
    _p("VF-S07", "Bạc Ánh Kim (Desat Silver)", "#d8d6ce", "metallic"),
    _p("VF-O08", "Cam Hoàng Hôn (Sunset Orange)", "#d86828", "metallic"),
    _p("VF-T09", "Xanh Ngọc GSM (VinFast Cyan Green)", "#00a89c", "solid"),
    _p("VF-P10", "Hồng Phấn (Rose Pink)", "#e39ca6", "solid"),
    _p("VF-V13", "Tím Hoàng Gia (Luxury Purple)", "#58346e", "metallic"),
    _p("VF-D14", "Vàng Đồng (Gold Metallic)", "#b8963e", "metallic"),
    _p("VF-E12", "Xanh VinBus (Eco Transit Green)", "#2d8e46", "solid"),
    _p("VF-C15", "Xanh Rêu Đậm (Urban Forest Green)", "#2b5c42", "metallic"),
]

_HYUNDAI = [
    _p("SAW", "Trắng Bóng (Atlas White)", "#f2f2ee", "solid"),
    _p("A2B", "Đen Pha Lê (Abyss Black Pearl)", "#1d2026", "pearl"),
    _p("R2T", "Bạc Ánh Kim (Typhoon Silver)", "#c6cbd2", "metallic"),
    _p("M6T", "Xám Titan (Titan Gray Metallic)", "#4b515c", "metallic"),
    _p("C5G", "Xám Bóng (Cyber Gray Metallic)", "#d8dcd8", "metallic"),
    _p("Y2R", "Đỏ Tươi (Dragon Red Pearl)", "#b82c2c", "pearl"),
    _p("N4G", "Xanh Dương (Moonlight Blue Metallic)", "#265699", "metallic"),
    _p("NY9", "Xanh Sâu (Stormy Sea Metallic)", "#2d4e78", "metallic"),
    _p("W6H", "Xanh Lục Bảo (Emerald Green)", "#2b5c48", "metallic"),
    _p("GS6", "Xanh Rêu (Pine Green Metallic)", "#3a4c3c", "metallic"),
    _p("SG5", "Xanh Bạc Hà Xám (Digital Teal)", "#587278", "metallic"),
    _p("T2X", "Cam Năng Động (Fiery Orange)", "#d86828", "metallic"),
    _p("Y3H", "Vàng Chanh (Acid Yellow)", "#e8c42a", "solid"),
    _p("BR7", "Nâu Đồng (Magnetic Copper)", "#8e4a28", "metallic"),
]

_KIA = [
    _p("SWP", "Trắng Ngọc Trai (Snow White Pearl)", "#f2f2ee", "pearl"),
    _p("ABP", "Đen Bóng (Aurora Black Pearl)", "#1d2026", "pearl"),
    _p("CR5", "Đỏ Đô (Runway Red)", "#b82424", "metallic"),
    _p("KLG", "Xám Thép (Steel Gray Metallic)", "#464c54", "metallic"),
    _p("D9B", "Xanh Sâu (Deep Chroma Blue)", "#234e8c", "metallic"),
    _p("B2Y", "Xanh Đại Dương (Ocean / Iceberg Blue)", "#2b5e7a", "metallic"),
    _p("G4E", "Xanh Rêu (Jungle Green)", "#2b5c48", "metallic"),
    _p("C4G", "Xanh Đô Thị (Cityscape Green)", "#2d7e52", "metallic"),
    _p("M4B", "Vàng Chanh (Honeybee Yellow)", "#e8b82e", "solid"),
    _p("EAB", "Cam Đậm (Orange Delight)", "#e87828", "metallic"),
    _p("C4S", "Bạc (Silky Silver)", "#c6cbd2", "metallic"),
]

_FORD = [
    _p("YZ", "Trắng Băng (Oxford White)", "#f4f3ed", "solid"),
    _p("G1", "Đen Huyền (Agate Black Metallic)", "#1d2026", "metallic"),
    _p("J7", "Xám Khoáng (Carbonized Gray)", "#464c54", "metallic"),
    _p("JS", "Bạc Ánh Kim (Iconic Silver)", "#c6cbd2", "metallic"),
    _p("E4", "Xanh Ánh Kim (Lightning Blue)", "#26589c", "metallic"),
    _p("PQ", "Đỏ Đua (Race Red)", "#c82424", "solid"),
    _p("CYB", "Cam Sabre (Sedona / Sabre Orange)", "#d46624", "metallic"),
    _p("H4", "Vàng Cyber (Cyber Yellow)", "#e8b828", "metallic"),
    _p("BR2", "Nâu Đỏ (Bronze Fire)", "#c87e58", "metallic"),
]

_AMBULANCE_WHITES = [
    _p("YZ", "Trắng Băng (Oxford White)", "#f4f3ed", "solid"),
    _p("YZ-K", "Trắng Kem (Cream White)", "#f3efe2", "solid"),
    _p("YZ-S", "Trắng Sáng (Bright White)", "#fbfaf4", "solid"),
]

_MITSUBISHI = [
    _p("W32", "Trắng Ngọc Trai (Quartz White Pearl)", "#f4f3ed", "pearl"),
    _p("X42", "Đen Ánh Kim (Diamond Black Pearl)", "#1d2026", "pearl"),
    _p("U25", "Bạc Ánh Kim (Sterling Silver)", "#c6cbd2", "metallic"),
    _p("U17", "Xám Titan (Titanium Gray Metallic)", "#464c54", "metallic"),
    _p("P26", "Đỏ Đậm (Red Metallic)", "#9a1e24", "metallic"),
    _p("M08", "Cam Ánh Kim (Sunflare Orange Pearl)", "#e87828", "pearl"),
    _p("C06", "Nâu (Quartz Brown Metallic)", "#5f4c42", "metallic"),
    _p("D06", "Xanh Dương (Deep Blue Metallic)", "#1f4e8c", "metallic"),
    _p("F27", "Xanh Rêu (Deep Green Mica)", "#2b5240", "metallic"),
]

_SUZUKI = [
    _p("26U", "Trắng Ngọc Trai (Pearl Pure White)", "#f4f3ed", "pearl"),
    _p("ZJ3", "Đen Ánh Kim (Bluish Black Pearl)", "#1d2026", "pearl"),
    _p("ZCE", "Đỏ Đô (Cosmic Red Metallic)", "#9a2428", "metallic"),
    _p("ZFT2", "Đỏ Tươi (Burning Red Pearl)", "#c82d2d", "metallic"),
    _p("ZQM", "Bạc Mờ (Silky Silver Metallic)", "#c2c8cf", "metallic"),
    _p("ZWG", "Xanh Dương (Speedy Blue Metallic)", "#1f58a8", "metallic"),
    _p("YSF", "Xanh GP Suzuki (Triton Blue Metallic)", "#26588c", "metallic"),
    _p("ZNC", "Xám Titan (Premium Silver)", "#4b515c", "metallic"),
    _p("Z2S", "Cam Thể Thao (Canyon Orange)", "#e87828", "metallic"),
    _p("ZFT", "Xanh Ngọc (Atlantis Turquoise)", "#2b8a9c", "pearl"),
    _p("ZVR", "Xanh Lục Rừng (Forest Green Mica)", "#2d6a4e", "metallic"),
    _p("ZLV", "Xanh Bạc Hà (Leaf Mint Green)", "#5a9a7a", "solid"),
    _p("ZKT", "Hồng Phấn (Blooming Pink Metallic)", "#d85868", "metallic"),
    _p("YWW", "Trắng Ngà (Pearl Glacier White)", "#eae6de", "pearl"),
    _p("YUH", "Vàng Chanh (Champion Yellow)", "#e8c42a", "solid"),
]

_ISUZU_CAR = [
    _p("527", "Trắng Ngọc Trai (Silky White Pearl)", "#f4f3ed", "pearl"),
    _p("531", "Trắng Băng (Splash White)", "#f2f3f0", "solid"),
    _p("544", "Đen Sapphire (Obsidian Black Mica)", "#1d2026", "metallic"),
    _p("548", "Cam Hoang Mạc (Valencia Orange Metallic)", "#e87828", "metallic"),
    _p("543", "Đỏ Địa Trung Hải (Spinel Red Mica)", "#9a2428", "metallic"),
    _p("549", "Xanh Biển Sâu (Islay Blue Metallic)", "#1f4b8c", "metallic"),
    _p("529", "Bạc Titan (Titanium Silver Metallic)", "#c6cbd2", "metallic"),
    _p("542", "Nâu Đồng (Galena Brown Metallic)", "#5c4a3e", "metallic"),
    _p("546", "Xám Bùn (Mercury Grey Metallic)", "#4b515c", "metallic"),
]

_CHEVROLET = [
    _p("GAZ", "Trắng Tuyết (Summit White)", "#f4f3ed", "solid"),
    _p("G1W", "Trắng Ngọc Trai (Abalone White Tricoat)", "#eae6dc", "pearl"),
    _p("GB8", "Đen Bóng (Mosaic Black Metallic)", "#1d2026", "metallic"),
    _p("GAN", "Bạc Ánh Kim (Switchblade Silver)", "#c6cbd2", "metallic"),
    _p("G7Q", "Xám Khoáng (Watkins Glen Gray)", "#4b515c", "metallic"),
    _p("G7C", "Đỏ Đua (Pull Me Over Red)", "#c82d2d", "solid"),
    _p("G1E", "Đỏ Đô (Cajun Red Tintcoat)", "#8e2428", "metallic"),
    _p("GCN", "Cam Cháy (Crush / Tangelo Orange)", "#d86828", "metallic"),
    _p("GD1", "Xanh Dương (Kinetic Blue Metallic)", "#26589c", "metallic"),
    _p("G0Y", "Xanh Bạc Hà (Jalapeno Green)", "#2e8e5a", "metallic"),
    _p("GCW", "Vàng Bumblebee (Rally Yellow)", "#e8b824", "solid"),
]

_NISSAN = [
    _p("QAB", "Trắng Ngọc Trai (Pearl White)", "#f4f3ee", "pearl"),
    _p("KH3", "Đen Bóng (Super Black)", "#1d2026", "solid"),
    _p("K23", "Bạc Ánh Kim (Brilliant Silver)", "#c6cbd2", "metallic"),
    _p("KAD", "Xám Súng (Gun Metallic)", "#4b515c", "metallic"),
    _p("NAB", "Đỏ Rực (Radiant Red)", "#b82424", "metallic"),
    _p("EBB", "Cam Nắng (Monarch Orange)", "#d46624", "metallic"),
    _p("RAY", "Xanh Dương (Deep Blue Pearl)", "#234e8c", "pearl"),
    _p("E4L", "Xanh Rừng (Deep Jungle Green)", "#2b6e58", "metallic"),
    _p("CAT", "Nâu Đồng (Mocha Bronze)", "#5c4a3e", "metallic"),
]

_SUBARU = [
    _p("K1X", "Trắng Ngọc Trai (Crystal White Pearl)", "#f4f3ee", "pearl"),
    _p("D4S", "Đen Pha Lê (Crystal Black Silica)", "#1d2026", "metallic"),
    _p("K7X", "Xanh WR Rally (WR Blue Pearl)", "#1f54a8", "pearl"),
    _p("K3X", "Xanh Đêm (Lapis Blue Pearl)", "#234a7c", "pearl"),
    _p("E2X", "Xanh Biển (Horizon Blue Pearl)", "#3a6ea8", "pearl"),
    _p("61K", "Xám Titan (Dark Gray Metallic)", "#4b515c", "metallic"),
    _p("G1U", "Bạc Băng (Ice Silver Metallic)", "#c6cbd2", "metallic"),
    _p("H4Q", "Xanh Rêu (Autumn Green Metallic)", "#2b5e42", "metallic"),
    _p("M7Y", "Đỏ Đô (Pure Red)", "#b82424", "solid"),
    _p("M2Y", "Cam Nắng (Sunshine Orange)", "#d86828", "solid"),
]

_DAEWOO = [
    _p("11U", "Trắng Sứ (Casablanca White)", "#f2f2ee", "solid"),
    _p("92U", "Bạc Ánh Kim (Poly Silver Metallic)", "#c6cbd2", "metallic"),
    _p("87U", "Đen Ngọc Trai (Pearl Black)", "#1d2026", "metallic"),
    _p("25U", "Xanh Dương (Imperial Blue)", "#26589c", "metallic"),
    _p("73L", "Đỏ Đô (Super Red)", "#b82424", "solid"),
    _p("42U", "Xanh Lục Bích (Mint / Sherwood Green)", "#3a8c58", "metallic"),
    _p("48U", "Xanh Rêu (Dark Olive Green)", "#2d6a4e", "metallic"),
    _p("54U", "Vàng Chanh (Bright Yellow)", "#e8c42a", "solid"),
]

_SSANGYONG = [
    _p("WAA", "Trắng Sứ (Grand White)", "#f4f3ee", "solid"),
    _p("LAK", "Đen Không Gian (Space Black)", "#1d2026", "metallic"),
    _p("ACM", "Xám Khoáng (Techno Grey)", "#4b515c", "metallic"),
    _p("SAF", "Bạc Ánh Kim (Fine Silver)", "#c6cbd2", "metallic"),
    _p("GAN", "Xanh Rêu (Forest / Khaki Green)", "#2b5240", "metallic"),
    _p("RAA", "Đỏ Lửa (Flaming Red)", "#b82424", "metallic"),
    _p("BAF", "Xanh Đại Dương (Atlantic Blue)", "#26589c", "metallic"),
]

_DAIHATSU = [
    _p("W09", "Trắng Sứ (White)", "#eae6dc", "solid"),
    _p("G37", "Xanh Rêu (British Green Mica)", "#2b6e58", "metallic"),
    _p("R40", "Đỏ Tươi (Shining Red)", "#b82424", "solid"),
    _p("B42", "Xanh Dương (Deep Blue Metallic)", "#2c4c7a", "metallic"),
    _p("S28", "Bạc Ánh Kim (Bright Silver)", "#c6cbd2", "metallic"),
]

_PIAGGIO_VESPA = [
    _p("544", "Trắng Innocenza (Bianco Innocenza)", "#e8e6de", "solid"),
    _p("MV-15014", "Trắng Kem ACMA (Bianco Pastello)", "#dce2d6", "solid"),
    _p("222/A", "Xanh Bạc Hà (Verde Pastello / Menta)", "#78a6a0", "solid"),
    _p("742/B", "Vàng Soleil (Giallo Soleil)", "#e6a82e", "solid"),
    _p("894", "Đỏ Dragon (Rosso Dragon)", "#c8322a", "solid"),
    _p("94", "Đen Vulcano (Nero Vulcano)", "#1d222a", "metallic"),
    _p("318/A", "Xám Titanio (Grigio Titanio)", "#4b525c", "matte"),
    _p("123", "Xanh Cửu Long (Blu Energia)", "#264e82", "metallic"),
    _p("906", "Xanh Rêu Cổ (Verde Bosco)", "#3f7a72", "metallic"),
    _p("794", "Cam Ánh Kim (Arancio Taormina)", "#d45a28", "metallic"),
]

_MERCEDES = [
    _p("197", "Đen Obsidian (Obsidian Black Metallic)", "#1d2026", "metallic"),
    _p("149", "Trắng Polar (Polar White)", "#f4f3ee", "solid"),
    _p("775", "Bạc Iridium (Iridium Silver Metallic)", "#c6cbd2", "metallic"),
    _p("992", "Xám Selenite (Selenite Grey Metallic)", "#464c54", "metallic"),
    _p("890", "Xanh Cavansite (Cavansite Blue)", "#203a60", "metallic"),
    _p("996", "Đỏ Hyacinth (Hyacinth Red Metallic)", "#8e1f24", "metallic"),
    _p("662", "Xanh Rêu G63 (Olive Green Magno)", "#2f5240", "matte"),
    _p("914", "Vàng Solarbeam (AMG Solarbeam)", "#d4a628", "metallic"),
    _p("799", "Trắng Ngọc Trai (Diamond White Bright)", "#eae6dc", "pearl"),
]

_BMW = [
    _p("300", "Trắng Alpine (Alpine White)", "#f4f3ee", "solid"),
    _p("475", "Đen Sapphire (Sapphire Black Metallic)", "#1d2026", "metallic"),
    _p("C31", "Xanh Portimao (Portimao Blue Metallic)", "#234a84", "metallic"),
    _p("C4W", "Xám Skyscraper (Skyscraper Grey)", "#4b515c", "metallic"),
    _p("C1D", "Đỏ Melbourne (Melbourne Red Metallic)", "#9a2228", "metallic"),
    _p("C4E", "Đỏ San Francisco (San Francisco Red)", "#b82424", "metallic"),
    _p("C4G", "Xanh Đảo Man (Isle of Man Green)", "#2b6e44", "metallic"),
    _p("C4P", "Vàng Sao Paulo (Sao Paulo Yellow)", "#e8c428", "solid"),
    _p("C1X", "Cam Sunset (Sunset Orange Metallic)", "#e87828", "metallic"),
    _p("B22", "Xanh Anh Quốc MINI (British Racing Green IV)", "#2b6e44", "metallic"),
]

_AUDI = [
    _p("T9", "Trắng Ibis (Ibis White)", "#f4f3ee", "solid"),
    _p("0E", "Đen Mythos (Mythos Black Metallic)", "#1d2026", "metallic"),
    _p("6Y", "Xám Daytona (Daytona Gray Pearl)", "#4b515c", "pearl"),
    _p("Z7", "Xanh Navarra (Navarra Blue Metallic)", "#234a84", "metallic"),
    _p("Y1", "Đỏ Tango (Tango Red Metallic)", "#9a2228", "metallic"),
    _p("2T", "Vàng Vegas (Vegas Yellow)", "#e8c42a", "solid"),
    _p("9W", "Xanh Turbo (Turbo Blue)", "#2b6e9e", "solid"),
    _p("3V", "Cam Pulse (Pulse Orange)", "#d86828", "solid"),
]

_PORSCHE = [
    _p("0Q", "Trắng Carrara (White)", "#f4f3ee", "solid"),
    _p("2T", "Đen Jet (Jet Black Metallic)", "#1d2026", "metallic"),
    _p("G1", "Đỏ Guards (Guards Red)", "#d4332a", "solid"),
    _p("M3C", "Đỏ Carmine (Carmine Red)", "#9a2228", "solid"),
    _p("1A", "Vàng Racing (Racing Yellow)", "#e8c42a", "solid"),
    _p("J5", "Xanh Gentian (Gentian Blue Metallic)", "#26589c", "metallic"),
    _p("2H", "Xám Núi Lửa (Volcano Grey Metallic)", "#4b515c", "metallic"),
    _p("3H", "Xám Phấn (Chalk / Crayon)", "#eae8e2", "solid"),
    _p("2D", "Xanh Băng (Frozen Blue Metallic)", "#82a8c4", "metallic"),
    _p("N1", "Cam Lava (Lava Orange)", "#e87828", "solid"),
]

_EXOTICS = {
    "Lamborghini": [
        _p("0102", "Vàng Giallo Inti (Giallo Inti Pearl)", "#e8b824", "pearl"),
        _p("0083", "Cam Arancio Borealis (Arancio Borealis)", "#e86820", "pearl"),
        _p("0119", "Xanh Verde Mantis (Verde Mantis Pearl)", "#32a644", "pearl"),
        _p("0014", "Trắng Bianco Monocerus (Bianco Monocerus)", "#f4f3ee", "solid"),
        _p("0096", "Đen Nero Noctis (Nero Noctis)", "#1d2026", "metallic"),
    ],
    "Ferrari": [
        _p("322", "Đỏ Rosso Corsa (Rosso Corsa)", "#d41c1c", "solid"),
        _p("102", "Vàng Giallo Modena (Giallo Modena)", "#e8c428", "solid"),
        _p("101", "Trắng Bianco Avus (Bianco Avus)", "#f4f3ee", "solid"),
        _p("1250", "Đen Nero Daytona (Nero Daytona)", "#1d2026", "metallic"),
    ],
    "Rolls-Royce": [
        _p("R02", "Đen Kim Cương (Black Diamond Metallic)", "#1d2026", "metallic"),
        _p("R04", "Trắng Anh Quốc (English White)", "#eae6dc", "solid"),
        _p("R51", "Đỏ Bohemia (Bohemian Red)", "#5a2428", "metallic"),
        _p("R40", "Xanh Đêm (Midnight Sapphire)", "#203454", "metallic"),
    ],
    "Bentley": [
        _p("B9A", "Đen Onyx (Onyx Metallic)", "#1d2026", "metallic"),
        _p("B5G", "Xanh Anh Quốc (British Racing Green)", "#234a3c", "metallic"),
        _p("B2W", "Trắng Băng (Glacier White)", "#f4f3ee", "solid"),
        _p("B4B", "Xanh Đêm Sapphire (Dark Sapphire)", "#2e4868", "metallic"),
    ],
    "Aston Martin": [
        _p("AM-G01", "Xanh Aston Racing (Aston Martin Racing Green)", "#2b5c48", "metallic"),
        _p("AM-S02", "Bạc Xenon (Xenon Silver)", "#c6cbd2", "metallic"),
        _p("AM-K03", "Đen Jet (Jet Black)", "#1d2026", "metallic"),
        _p("AM-B04", "Xanh Cobalt (Cobalt Blue)", "#234a84", "metallic"),
    ],
    "Maserati": [
        _p("MS-210", "Xanh Blu Emozione (Blu Emozione)", "#203a68", "metallic"),
        _p("MS-100", "Trắng Bianco (Bianco Eldorado)", "#f4f3ee", "solid"),
        _p("MS-900", "Đen Nero Ribelle (Nero Ribelle)", "#1d2026", "metallic"),
        _p("MS-300", "Đỏ Rosso Folgore (Rosso Potenza)", "#9a2228", "metallic"),
    ],
}

_PEUGEOT_CAR = [
    _p("WP0", "Trắng Ngọc Trai (Pearl White)", "#f4f3ee", "pearl"),
    _p("KCA", "Xám Bạch Kim (Artense / Platinum Grey)", "#4b515c", "metallic"),
    _p("KTV", "Đen Ngọc Trai (Perla Nera Black)", "#1d2026", "metallic"),
    _p("EVL", "Cam Nhiệt Đới (Orange Fusion)", "#d85828", "metallic"),
    _p("KWE", "Xanh Đậm (Vertigo / Obsession Blue)", "#2d7488", "metallic"),
    _p("PY0", "Đỏ Elixir (Elixir Red)", "#9a2228", "metallic"),
    _p("KQM", "Xanh Rêu (Olivine Green)", "#2b6e58", "metallic"),
    _p("KZH", "Bạc Ánh Kim (Aluminium Silver)", "#c6cbd2", "metallic"),
    _p("EWP", "Vàng Chanh (Faro Yellow)", "#e8c42a", "metallic"),
]

_CITROEN = [
    _p("EWP", "Trắng Banquise (Blanc Banquise)", "#f4f3ee", "solid"),
    _p("EXY", "Đen Ngọc Trai (Noir Perla Nera)", "#1d2026", "metallic"),
    _p("EZR", "Bạc Nhôm (Gris Aluminium)", "#c6cbd2", "metallic"),
    _p("KTH", "Xám Bạch Kim (Gris Platinium)", "#4b515c", "metallic"),
    _p("KJA", "Đỏ Ruby (Rouge Rubi)", "#9a2228", "metallic"),
    _p("EHB", "Vàng Nắng (Jaune Pégase)", "#e8c42a", "solid"),
    _p("KWE", "Xanh Sông Seine (Bleu Bourrasque)", "#3a72a8", "metallic"),
    _p("KKP", "Xanh Lam Sáng (Spring Blue)", "#58a8c2", "solid"),
]

_RENAULT = [
    _p("369", "Trắng Băng (Blanc Glacier)", "#f4f3ee", "solid"),
    _p("GNE", "Đen Ánh Sao (Noir Étoilé)", "#1d2026", "metallic"),
    _p("KNG", "Xám Khoáng (Gris Cassiopée)", "#4b515c", "metallic"),
    _p("KNH", "Bạc Ánh Kim (Gris Platine)", "#c6cbd2", "metallic"),
    _p("NNP", "Đỏ Ngọn Lửa (Rouge Flamme)", "#b82424", "metallic"),
    _p("RQH", "Xanh Sắt (Bleu Iron)", "#26589c", "metallic"),
    _p("EQB", "Cam Sa Mạc (Orange Atacama)", "#d85828", "metallic"),
    _p("EAK", "Vàng Sirius (Jaune Sirius)", "#e8c42a", "metallic"),
    _p("CNP", "Tím Thạch Anh (Violet Améthyste)", "#584c72", "metallic"),
]

_SKODA = [
    _p("9P9P", "Trắng Candy (Candy White)", "#f4f3ee", "solid"),
    _p("1Z1Z", "Đen Pha Lê (Magic Black Pearl)", "#1d2026", "pearl"),
    _p("F7Y", "Xám Đá (Graphite Grey Metallic)", "#4b515c", "metallic"),
    _p("8E8E", "Bạc Băng (Brilliant Silver)", "#c6cbd2", "metallic"),
    _p("0F0F", "Xanh Ngọc Lam (Lava Blue Metallic)", "#2b7a98", "metallic"),
    _p("8X8X", "Xanh Đường Đua (Race Blue Metallic)", "#204e8c", "metallic"),
    _p("K1K1", "Đỏ Nhung (Velvet Red Metallic)", "#9a2228", "metallic"),
    _p("0N0N", "Cam Phượng Hoàng (Phoenix Orange)", "#d86828", "metallic"),
]

_FIAT = [
    _p("249", "Trắng Bossa Nova (Bianco Bossa Nova)", "#f4f3ee", "solid"),
    _p("676", "Đen Đêm (Nero Cinema)", "#1d2026", "metallic"),
    _p("612", "Bạc Ý (Grigio Argento)", "#c6cbd2", "metallic"),
    _p("111", "Đỏ Đam Mê (Rosso Passione)", "#b82424", "solid"),
    _p("599", "Vàng Nhiệt Đới (Giallo Tropicalia)", "#e8c42a", "solid"),
    _p("724", "Xanh Bạc Hà Cổ (Verde Lattementa)", "#9cd2d0", "solid"),
    _p("475", "Xanh Địa Trung Hải (Blu Dipinto di Blu)", "#26589c", "metallic"),
    _p("502", "Cam Sicilia (Arancio Sicilia)", "#d86828", "solid"),
    _p("343", "Xanh Lục Toscana (Verde Toscana)", "#2d6a4e", "metallic"),
]

_VOLKSWAGEN = [
    _p("0Q", "Trắng Pure (Pure White)", "#f4f3ee", "solid"),
    _p("2T", "Đen Ánh Ngọc (Deep Black Pearl)", "#1d2026", "pearl"),
    _p("8E", "Bạc Phản Quang (Reflex Silver)", "#c6cbd2", "metallic"),
    _p("0P", "Xám Indium (Indium Grey Metallic)", "#4b515c", "metallic"),
    _p("G2", "Đỏ Lốc Xoáy (Tornado Red)", "#b82424", "solid"),
    _p("2B", "Đỏ Hoàng Gia (Kings Red Metallic)", "#8e2428", "metallic"),
    _p("8Z", "Xanh Đại Tây Dương (Atlantic Blue)", "#234a7c", "metallic"),
    _p("K2", "Xanh Lapiz (Lapiz Blue Metallic)", "#26589c", "metallic"),
]

_UAZ = [
    _p("UAZ-303", "Xanh Quân Đội (Khaki Olive 303)", "#4e5b3c", "matte"),
    _p("UAZ-312", "Xanh Rừng Taiga (Taiga Green)", "#6a7456", "solid"),
    _p("UAZ-446", "Xám Rêu Đậm (Stone Olive)", "#3d4638", "matte"),
    _p("UAZ-240", "Trắng Bạch Dương (White 240)", "#f4f3ee", "solid"),
    _p("UAZ-236", "Đen Obsidian (Black 236)", "#1d2026", "metallic"),
    _p("UAZ-690", "Bạc Tuyết (Silver 690)", "#c6cbd2", "metallic"),
    _p("UAZ-447", "Nâu Đất (Earth Bronze)", "#5c4a3e", "matte"),
]

_BAW = [
    _p("BAW-412", "Xanh Lục Quân (Army Green)", "#4b5838", "matte"),
    _p("BAW-418", "Xanh Rêu Đậm (Deep Forest Olive)", "#3e4c32", "matte"),
    _p("BAW-105", "Vàng Cát Sa Mạc (Desert Sand)", "#c8b88a", "solid"),
    _p("BAW-306", "Nâu Đất (Military Brown)", "#5c4a3e", "matte"),
]

_MG = [
    _p("MG-Y01", "Vàng Nuclear (Nuclear Yellow)", "#e8c42a", "solid"),
    _p("MG-R02", "Đỏ Diamond (Diamond Red Metallic)", "#b82424", "metallic"),
    _p("MG-W03", "Trắng Dover (Dover White)", "#f4f3ee", "solid"),
    _p("MG-K04", "Đen Pebble (Pebble Black)", "#1d2026", "metallic"),
    _p("MG-B05", "Xanh Brighton (Brighton Blue)", "#234a84", "metallic"),
]

_BYD = [
    _p("BYD-B01", "Xanh Lướt Sóng (Surf Blue)", "#26589c", "metallic"),
    _p("BYD-G02", "Xanh Bắc Cực (Ice Blue)", "#6ea8c2", "metallic"),
    _p("BYD-W03", "Trắng Ski (Ski White)", "#f4f3ee", "solid"),
    _p("BYD-K04", "Đen Cosmos (Cosmos Black)", "#1d2026", "metallic"),
    _p("BYD-R05", "Đỏ Parkour (Parkour Red)", "#9a2228", "metallic"),
    _p("BYD-E06", "Xanh Rừng (Forest Green)", "#2d8e58", "metallic"),
    _p("BYD-S07", "Xám Atlantis (Atlantis Grey)", "#4b515c", "metallic"),
]

_HAVAL = [
    _p("HV-B01", "Xanh Ngân Hà (Ayers Galaxy Blue)", "#26589c", "metallic"),
    _p("HV-W02", "Trắng Hamilton (Hamilton White)", "#f4f3ee", "solid"),
    _p("HV-K03", "Đen Đá (Coal Black)", "#1d2026", "metallic"),
    _p("HV-G04", "Xám Bạch Kim (Ayers Grey)", "#4b515c", "metallic"),
]

_OMODA = [
    _p("OM-W01", "Trắng Khaki (Khaki White)", "#f4f3ee", "pearl"),
    _p("OM-K02", "Đen Phantom (Phantom Black)", "#1d2026", "metallic"),
    _p("OM-R03", "Đỏ Lửa (Crimson Red)", "#b82424", "metallic"),
    _p("OM-G04", "Xám Titan (Titan Grey)", "#4b515c", "metallic"),
]

_JETOUR = [
    _p("JT-G01", "Xám Ánh Trăng (Moonlight Grey)", "#4b515c", "metallic"),
    _p("JT-W02", "Trắng Băng (Glacier White)", "#f4f3ee", "solid"),
    _p("JT-K03", "Đen Dạ (Starry Black)", "#1d2026", "metallic"),
    _p("JT-B04", "Xanh Sương (Frost Blue)", "#2e5c7a", "metallic"),
]

_VN_HIST_CARS = {
    "Chiến Thắng": [
        _p("CT-G01", "Xanh Bộ Đội (Thủ Đô Military Green)", "#4b6b5c", "solid"),
        _p("CT-B02", "Xanh Thủy Thủ (Hải Phòng Navy)", "#384b68", "solid"),
        _p("CT-K03", "Đen Sơn Mài (Jet Lacquer)", "#1d2026", "solid"),
        _p("CT-C04", "Trắng Ngà (Ivory 1958)", "#c9c0a8", "solid"),
    ],
    "La Dalat (Citroën VN)": [
        _p("LD-G01", "Xanh Đồi Thông (Đà Lạt Pine Olive)", "#6d7e58", "solid"),
        _p("LD-Y02", "Vàng Cát Cao Nguyên (Highland Ochre)", "#d4b66a", "solid"),
        _p("LD-B03", "Xanh Lam Bảo Lộc (Highland Blue)", "#26589c", "solid"),
        _p("LD-W04", "Trắng Kem Sài Gòn (Saigon Cream)", "#eae6dc", "solid"),
    ],
    "Vinaxuki": [
        _p("VXK-B01", "Xanh Dương Tải (Vinaxuki Fleet Blue)", "#2b5c9e", "solid"),
        _p("VXK-W02", "Trắng Ngà (Vinaxuki Ivory)", "#eae6dc", "solid"),
        _p("VXK-G03", "Xanh Lục Bảo (Vinaxuki Green)", "#2d6a4e", "solid"),
    ],
}

_MOTO_BRANDS = {
    "Kawasaki": [
        _p("777", "Xanh Kawasaki (Lime Green)", "#32a644", "solid"),
        _p("15T", "Xanh Ngọc Lục (Emerald Blazed Green)", "#2c7844", "metallic"),
        _p("660", "Đen Bóng (Metallic Spark Black)", "#1d2026", "metallic"),
        _p("25Y", "Trắng Ngọc Trai (Pearl Stardust White)", "#f4f3ee", "pearl"),
        _p("17K", "Xám Titan (Matte Carbon Gray)", "#4b515c", "matte"),
        _p("234", "Đỏ Đô (Firecracker Red)", "#b82424", "solid"),
    ],
    "SYM": [
        _p("SYM-W01", "Trắng Ngọc Trai (Pearl White)", "#f2efe6", "pearl"),
        _p("SYM-K01", "Đen Bóng (Jet Black)", "#1e2128", "solid"),
        _p("SYM-R01", "Đỏ Đô (Ruby Red)", "#b42828", "metallic"),
        _p("SYM-B01", "Xanh Dương (Ocean Blue)", "#26589c", "metallic"),
        _p("SYM-P01", "Hồng Phấn Angela (Pastel Pink)", "#e8a8b8", "solid"),
        _p("SYM-C01", "Kem Sữa (Cappuccino Cream)", "#d4b48a", "pearl"),
        _p("SYM-G01", "Xanh Rêu (Forest Green)", "#2d6a4e", "metallic"),
        _p("SYM-O01", "Cam Thể Thao (Lava Orange)", "#d86828", "metallic"),
        _p("SYM-S01", "Xám Bạc (Titanium Silver)", "#4b515c", "metallic"),
        _p("SYM-T01", "Xanh Lơ Cổ (Pastel Sky)", "#4f7fa8", "metallic"),
    ],
    "Lambretta (Innocenti)": [
        _p("LAM-8038", "Trắng Sữa (Bianco Spino)", "#d8e2dc", "solid"),
        _p("LAM-8049", "Xanh Ngọc Lam (Verde Mela / Teal)", "#2d746b", "solid"),
        _p("LAM-8065", "Cam Đỏ (Arancio / Rosso)", "#d86828", "solid"),
        _p("LAM-8032", "Xanh Lam Cổ (Blu Lido)", "#26589c", "metallic"),
        _p("LAM-8029", "Kem Cát (Beige Sabbia)", "#c9b88c", "solid"),
        _p("LAM-8052", "Vàng Đồng (Oro Chiaro)", "#c89e48", "metallic"),
        _p("LAM-8014", "Đỏ Tươi (Rosso Corsa)", "#b82424", "solid"),
        _p("LAM-8060", "Xanh Rêu (Verde Bosco)", "#2d6a4e", "solid"),
    ],
    "Aprilia": [
        _p("APR-K01", "Đen Đua (Nero Competition)", "#1d2026", "matte"),
        _p("APR-R02", "Đỏ Racing (Rosso Racing)", "#b82424", "solid"),
        _p("APR-G03", "Xám Titan (Grigio Titanio)", "#4b515c", "metallic"),
    ],
    "Moto Guzzi": [
        _p("MGZ-K01", "Đen Nhám (Nero Ruvido)", "#22262e", "matte"),
        _p("MGZ-B02", "Xanh Hoàng Gia (Blu Formale)", "#26589c", "metallic"),
        _p("MGZ-R03", "Đỏ Ý (Rosso Corsa)", "#b82424", "metallic"),
    ],
    "Daelim": [
        _p("DLM-R01", "Đỏ Đô Citi (Crimson Red)", "#8e2428", "solid"),
        _p("DLM-B02", "Xanh Cửu Long (Royal Navy)", "#233c68", "metallic"),
        _p("DLM-W03", "Trắng Ngà (Ivory White)", "#e8e4da", "solid"),
        _p("DLM-S04", "Bạc Ánh Kim (Silver Metallic)", "#c6cbd2", "metallic"),
        _p("DLM-K05", "Đen Bóng (Jet Black)", "#1d2026", "solid"),
    ],
    "Minsk": [
        _p("MSK-G01", "Xanh Lính Minsk (Military Green)", "#2a5c3c", "solid"),
        _p("MSK-B02", "Xanh Dương Liên Xô (Soviet Blue)", "#1e3a6d", "solid"),
        _p("MSK-R03", "Đỏ Cờ (Banner Red)", "#8e2428", "solid"),
    ],
    "Simson": [
        _p("SIM-O01", "Cam Lửa (Flammenrot / Orange)", "#b85228", "solid"),
        _p("SIM-G02", "Xanh Rừng (Saftgrün)", "#2d6a4e", "solid"),
        _p("SIM-Y03", "Vàng Mù Tạt (Rapsgelb)", "#d8a428", "solid"),
    ],
    "Babetta (Jawa)": [
        _p("JAW-O01", "Cam Tiệp (Jawa Orange)", "#d86828", "solid"),
        _p("JAW-Y02", "Vàng Tiệp (Jawa Yellow)", "#e8c42a", "solid"),
        _p("JAW-R03", "Đỏ Jawa (Jawa Red)", "#b82a2a", "solid"),
        _p("JAW-B04", "Xanh Dương (Czechoslovak Blue)", "#26589c", "solid"),
        _p("JAW-W05", "Trắng Ngà (Ivory Cream)", "#eae6dc", "solid"),
    ],
    "Motobécane": [
        _p("MBK-G01", "Xám Thép (Gris Acier)", "#4b4e54", "solid"),
        _p("MBK-B02", "Xanh Lơ (Bleu Avion)", "#6ea2b4", "solid"),
        _p("MBK-O03", "Cam Cá Đỏ (Chaudron Orange)", "#b85828", "metallic"),
        _p("MBK-Y04", "Vàng Cát (Sable Doré)", "#e6c67a", "solid"),
        _p("MBK-W05", "Trắng Kem (Blanc Crème)", "#eae6dc", "solid"),
        _p("MBK-N06", "Nâu Đất (Brun Terre)", "#5c4a3e", "solid"),
        _p("MBK-R07", "Đỏ Bordeaux (Rouge Bordeaux)", "#8e2428", "solid"),
        _p("MBK-K08", "Đen Bóng (Noir)", "#1d2026", "solid"),
    ],
    "VéloSolex": [
        _p("VSX-K01", "Đen Sơn Tĩnh Điện (Noir Solex)", "#1c1e22", "solid"),
        _p("VSX-R02", "Đỏ Solex (Rouge Corail)", "#8e2428", "solid"),
        _p("VSX-B03", "Xanh Lam (Bleu Solex)", "#26589c", "solid"),
        _p("VSX-Y04", "Vàng Nghệ (Jaune Moutarde)", "#d4a628", "solid"),
        _p("VSX-W05", "Trắng Kem (Blanc Crème)", "#eae6dc", "solid"),
        _p("VSX-G06", "Xám Thép (Gris Acier)", "#34383e", "solid"),
    ],
    "Bridgestone": [
        _p("BSG-R01", "Đỏ Đô Nhật (Bridgestone Crimson)", "#c83228", "solid"),
        _p("BSG-W02", "Trắng Ngà (Ivory Pearl)", "#eae6dc", "solid"),
        _p("BSG-K03", "Đen Bóng (Jet Black)", "#1d2026", "solid"),
    ],
    "Puch": [
        _p("PUC-O01", "Cam Áo (Puch Orange)", "#e89a2a", "solid"),
        _p("PUC-W02", "Trắng Ngà (Alpinweiß)", "#eae6dc", "solid"),
        _p("PUC-B03", "Xanh Lam (Alpenblau)", "#26589c", "solid"),
    ],
    "Sachs": [
        _p("SAC-B01", "Xanh Thép Đức (Petrol Blue)", "#2e4e6e", "solid"),
        _p("SAC-R02", "Đỏ Đô (Karmesinrot)", "#8e2428", "solid"),
        _p("SAC-K03", "Đen Sơn Tĩnh Điện (Schwarz)", "#1d2026", "solid"),
    ],
}

_HEAVY_VN = {
    "Hino": [
        _p("HN-058", "Trắng Sứ Hino (Hino Pure White)", "#f2f3f0", "solid"),
        _p("HN-8S6", "Xanh Dương Hino (Hino Cobalt Blue)", "#22559c", "solid"),
        _p("HN-1D4", "Bạc Công Nghiệp (Hino Metallic Silver)", "#d6dce2", "metallic"),
        _p("HN-6T3", "Xanh Môi Trường (Eco Green)", "#2d8e46", "solid"),
        _p("HN-4R8", "Cam Đô Thị (Municipal Amber)", "#d88a2a", "solid"),
        _p("HN-3S1", "Vàng Buýt (City Yellow)", "#e8c42a", "solid"),
    ],
    "Isuzu": [
        _p("IS-729", "Trắng Arc (Isuzu Arc White)", "#f2f3f0", "solid"),
        _p("IS-852", "Bạc Sterling (Sterling Silver)", "#d6dce2", "metallic"),
        _p("IS-910", "Xanh Dương Isuzu (Isuzu Fleet Blue)", "#22559c", "solid"),
        _p("IS-501", "Xanh Ngọc Samco (Samco Teal)", "#2f7f8f", "solid"),
        _p("IS-310", "Đỏ Cờ (Signal Red)", "#b92b27", "solid"),
    ],
    "Mitsubishi Fuso": [
        _p("FS-W01", "Trắng Tự Nhiên (Fuso Natural White)", "#f2f3f0", "solid"),
        _p("FS-B02", "Xanh Dương Fuso (Fuso Corporate Blue)", "#22559c", "solid"),
        _p("FS-R03", "Đỏ Công Nghiệp (Fuso Crimson)", "#b82424", "solid"),
    ],
    "Howo / Sinotruk": [
        _p("HW-G01", "Xanh Công Trình Howo (Howo Quarry Green)", "#2d7846", "solid"),
        _p("HW-O02", "Cam Khoáng Sản (Sinotruk Mining Orange)", "#d46624", "solid"),
        _p("HW-R03", "Đỏ Sitrak (Sitrak Flame Red)", "#c8302a", "metallic"),
        _p("HW-B04", "Xanh Dương Howo (Howo Fleet Blue)", "#26589c", "metallic"),
        _p("HW-W05", "Trắng Ngà Bồn Bê Tông (Mixer Ivory)", "#e8e4da", "solid"),
    ],
    "Sinotruk / Howo": [
        _p("HW-W05", "Trắng Sứ Bồn Trộn (Sinotruk Mixer White)", "#f2f3f0", "solid"),
        _p("HW-O02", "Cam Khoáng Sản (Sinotruk Mining Orange)", "#d46624", "solid"),
        _p("HW-B04", "Xanh Dương Sinotruk (Sinotruk Blue)", "#22559c", "metallic"),
        _p("HW-R03", "Đỏ Công Trường (Sinotruk Red)", "#c82d2d", "solid"),
    ],
    "Thaco Bus": [
        _p("TH-B02", "Xanh Dương Thaco (Thaco Cobalt Blue)", "#1b4f8a", "metallic"),
        _p("TH-R03", "Đỏ Mobihome (Thaco Carmine Red)", "#c82d2d", "metallic"),
        _p("TH-G04", "Xanh Lá Đô Thị (Thaco Eco Green)", "#2d8e46", "solid"),
        _p("TH-T05", "Xanh Ngọc Buýt (Thaco Teal)", "#2f7f8f", "solid"),
        _p("TH-W01", "Trắng Ngọc Thaco (Thaco Pearl White)", "#f4f3ee", "pearl"),
    ],
    "Thaco Truck": [
        _p("TH-B02", "Xanh Dương Ollin (Thaco Fleet Blue)", "#22559c", "solid"),
        _p("TH-W01", "Trắng Sứ Ollin (Thaco Pure White)", "#f2f3f0", "solid"),
        _p("TH-G04", "Xanh Rêu Thaco (Thaco Olive Green)", "#2d6a46", "solid"),
    ],
    "FAW": [
        _p("FW-B01", "Xanh Dương FAW (FAW Fleet Blue)", "#26589c", "solid"),
        _p("FW-W02", "Trắng FAW (FAW Industrial White)", "#f2f3f0", "solid"),
        _p("FW-R03", "Đỏ Đô FAW (FAW Crimson)", "#8e2428", "solid"),
    ],
    "Foton": [
        _p("FT-R01", "Đỏ Auman (Foton Auman Red)", "#c82d2d", "metallic"),
        _p("FT-B02", "Xanh Dương Foton (Foton Blue)", "#22559c", "metallic"),
        _p("FT-W03", "Trắng Ngà Foton (Foton White)", "#f2f3f0", "solid"),
    ],
    "Iveco": [
        _p("IV-W01", "Trắng Băng Iveco (Bianco Polare)", "#f4f3ee", "solid"),
        _p("IV-B02", "Xanh Dương Iveco (Blu Imperiale)", "#1d4a84", "metallic"),
        _p("IV-G03", "Xám Đá Iveco (Grigio Grafite)", "#4b515c", "metallic"),
    ],
    "Hyundai / Hino": [
        _p("HN-Y01", "Vàng Công Trình (Crane Safety Yellow)", "#e8b824", "solid"),
        _p("HN-058", "Trắng Sứ (Commercial White)", "#f2f3f0", "solid"),
        _p("HN-8S6", "Xanh Dương (Fleet Blue)", "#22559c", "solid"),
    ],
}

_BIKE_BRANDS = {
    "Thống Nhất": [
        _p("TN-GRN", "Xanh Rêu Cổ Điển (Thống Nhất Heritage Green)", "#1e5e46", "solid"),
        _p("TN-BLU", "Xanh Hòa Bình (Thống Nhất Sky Blue)", "#253e6b", "solid"),
        _p("TN-RED", "Đỏ Son (Thống Nhất Crimson)", "#9e2b2b", "solid"),
        _p("TN-IVR", "Trắng Ngà (Thống Nhất Ivory)", "#e8e4da", "solid"),
        _p("TN-MIL", "Xanh Bộ Đội Trường Sơn (Thống Nhất Olive)", "#384c32", "matte"),
        _p("TN-GRY", "Xám Đậm MTB (Thống Nhất Graphite)", "#2f3640", "matte"),
        _p("TN-ORG", "Cam Thể Thao (Thống Nhất Orange)", "#d45a28", "metallic"),
    ],
    "Peugeot": [
        _p("PG-GLD", "Vàng Cá Vàng (Or Métallisé)", "#d49a28", "metallic"),
        _p("PG-GRN", "Xanh Lục Pháp (Vert Normandie)", "#1e5e46", "solid"),
        _p("PG-IVR", "Trắng Kem Pháp (Blanc Crème)", "#e8e2d0", "solid"),
        _p("PG-BLU", "Xanh Dương Pháp (Bleu France)", "#253e6b", "metallic"),
        _p("PG-RED", "Đỏ Bordeaux (Rouge Bordeaux)", "#9e2b2b", "solid"),
        _p("PG-ORN", "Cam Peugeot 103 (Orange Andalou)", "#e89c30", "solid"),
        _p("PG-GRY", "Xám Titan (Gris Anthracite)", "#3d4650", "matte"),
    ],
    "Giant": [
        _p("GN-BLU", "Xanh Cobalt Gloss (Giant Cobalt Blue)", "#1f6fb2", "metallic"),
        _p("GN-RED", "Đỏ Team Giant (Giant Team Red)", "#c8382c", "solid"),
        _p("GN-BLK", "Đen Carbon Matte (Matte Charcoal)", "#2f3640", "matte"),
        _p("GN-WHT", "Trắng Sứ (Giant Glacier White)", "#e8ebe6", "pearl"),
        _p("GN-ORG", "Cam Đậm (Giant Terracotta)", "#d45a28", "metallic"),
        _p("GN-GRN", "Xanh Rừng (Giant Pine Green)", "#2d6e4e", "matte"),
    ],
    "Trek": [
        _p("TK-RED", "Đỏ Crimson (Trek Rage Red)", "#b82a2a", "metallic"),
        _p("TK-BLK", "Đen Matte Trek (Matte Onyx)", "#1e232a", "matte"),
        _p("TK-BLU", "Xanh Alpine (Alpine Blue)", "#265fa8", "metallic"),
        _p("TK-WHT", "Trắng Crystal (Crystal White)", "#e8e8e2", "pearl"),
    ],
    "Bianchi": [
        _p("BN-CEL", "Xanh Ngọc Celeste (Bianchi CK16 Celeste)", "#64c8b6", "solid"),
        _p("BN-BLK", "Đen Carbon (Nero Carbonio)", "#1e2228", "matte"),
        _p("BN-WHT", "Trắng Ngà (Bianco Perla)", "#f0efe8", "pearl"),
    ],
    "Specialized": [
        _p("SPZ-RED", "Đỏ Team (Tarmac Red)", "#d4332a", "metallic"),
        _p("SPZ-BLK", "Đen Satin (Satin Carbon Black)", "#1d2026", "matte"),
        _p("SPZ-WHT", "Trắng Ngọc Trai (Gloss Dove White)", "#f4f3ee", "pearl"),
    ],
    "Cannondale": [
        _p("CND-GRN", "Xanh Lục Đội Đua (Team Mantis Green)", "#2b8e58", "metallic"),
        _p("CND-BLK", "Đen Bóng (Jet Black)", "#1d2026", "metallic"),
        _p("CND-WHT", "Trắng Sứ (Glacier White)", "#eae6dc", "solid"),
    ],
    "Scott": [
        _p("SCT-YLW", "Vàng Team Scott (Sulfur Yellow)", "#d89a28", "solid"),
        _p("SCT-BLK", "Đen Carbon (Raw Carbon Black)", "#1d2026", "matte"),
        _p("SCT-WHT", "Trắng Bạc (Alpine White)", "#eae6dc", "pearl"),
    ],
    "Cervélo": [
        _p("CRV-BLK", "Đen Carbon (Five Black)", "#1f2328", "matte"),
        _p("CRV-RED", "Đỏ R5 (Crimson Red)", "#b82424", "metallic"),
        _p("CRV-WHT", "Trắng Sứ (Glacier White)", "#f4f3ee", "solid"),
    ],
    "Rockrider": [
        _p("RRD-GRY", "Xám Chì (Matte Slate Grey)", "#2b333a", "matte"),
        _p("RRD-ORN", "Cam Đất (Terracotta Orange)", "#c8462c", "solid"),
        _p("RRD-BLU", "Xanh Dương (Abyss Blue)", "#26589c", "metallic"),
        _p("RRD-YLW", "Vàng Mù Tạt (Ochre Yellow)", "#d4a628", "solid"),
        _p("RRD-GRN", "Xanh Rừng (Pine Green)", "#2d6a4e", "matte"),
    ],
    "BTWIN": [
        _p("BTW-BLU", "Xanh Đô Thị (Urban Petrol Blue)", "#2c729e", "solid"),
        _p("BTW-WHT", "Trắng Kem (Crème White)", "#eae6dc", "solid"),
        _p("BTW-GRY", "Xám Chì (Slate Grey)", "#4b515c", "matte"),
        _p("BTW-BLK", "Đen Nhám (Matte Black)", "#1d2026", "matte"),
    ],
    "Trinx": [
        _p("TRX-BLK", "Đen Nhám (Matte Black)", "#232730", "matte"),
        _p("TRX-BLU", "Xanh Dương (Cobalt Blue)", "#26589c", "metallic"),
        _p("TRX-RED", "Đỏ Đô (Racing Red)", "#b82424", "solid"),
    ],
    "DTFly": [
        _p("DTF-BLK", "Đen Carbon (Charcoal Black)", "#1f242c", "matte"),
        _p("DTF-ORN", "Cam Thể Thao (Sport Orange)", "#d86828", "solid"),
        _p("DTF-WHT", "Trắng Sứ (Pearl White)", "#f4f3ee", "solid"),
    ],
    "Califa": [
        _p("CLF-BLU", "Xanh Dương (Ocean Blue)", "#26689c", "metallic"),
        _p("CLF-RED", "Đỏ San Hô (Coral Red)", "#d64836", "solid"),
        _p("CLF-WHT", "Trắng Ngà (Ivory White)", "#eae6dc", "solid"),
    ],
    "Favorit": [
        _p("FAV-RED", "Đỏ Tiệp Khắc (Bohemian Red)", "#c8382c", "solid"),
        _p("FAV-BLU", "Xanh Dương Tiệp (Prague Blue)", "#2e6fb8", "metallic"),
        _p("FAV-WHT", "Trắng Ngà (Ivory White)", "#eae6dc", "solid"),
    ],
    "Maruishi": [
        _p("MRS-TAN", "Kem Cát Nhật (Champagne Beige)", "#d8c2a6", "solid"),
        _p("MRS-RED", "Đỏ Mận (Ruby Red)", "#c43b42", "metallic"),
        _p("MRS-BLU", "Xanh Dương (Sky Navy)", "#26589c", "metallic"),
        _p("MRS-WHT", "Trắng Sứ (Pure White)", "#eae6dc", "solid"),
    ],
    "Aviac": [
        _p("AVC-SLV", "Bạc Nhôm Hàng Không (Polished Alloy)", "#c8ced4", "metallic"),
        _p("AVC-GRY", "Xám Nhôm (Brushed Alloy)", "#a8b2ba", "metallic"),
        _p("AVC-SLD", "Xám Chì (Gunmetal Grey)", "#4b515c", "metallic"),
    ],
    "Follis": [
        _p("FLL-BLU", "Xanh Lyon (Bleu Lyon)", "#234d6a", "metallic"),
        _p("FLL-RED", "Đỏ Bordeaux (Rouge Grenat)", "#8e2428", "solid"),
        _p("FLL-SLV", "Bạc Cổ Điển (Argent Métal)", "#c6cbd2", "metallic"),
    ],
    "GR": [
        _p("GR-GRN", "Xanh Lục Cổ (Vert Empire)", "#243b2e", "solid"),
        _p("GR-BLK", "Đen Than (Noir Charbon)", "#2d2f34", "solid"),
        _p("GR-RED", "Đỏ Nâu (Bordeaux)", "#8e2428", "solid"),
    ],
    "Phượng Hoàng (Phoenix)": [
        _p("PHX-BLK", "Đen Sơn Bóng (Phoenix Jet Black)", "#1c2321", "solid"),
        _p("PHX-GRN", "Xanh Rừng (Phoenix Pine Green)", "#1e4b3a", "solid"),
        _p("PHX-RED", "Đỏ Son (Phoenix Crimson)", "#8e2428", "solid"),
    ],
    "Vĩnh Cửu": [
        _p("YJG-GRN", "Xanh Đen Lục (Yongjiu Dark Olive)", "#2b332c", "solid"),
        _p("YJG-FOR", "Xanh Rừng (Yongjiu Forest)", "#2d4c3b", "solid"),
        _p("YJG-BLK", "Đen Bóng (Yongjiu Black)", "#1e2024", "solid"),
    ],
    "Kharkov / Liên Xô": [
        _p("KHV-BLU", "Xanh Lam Liên Xô (Kharkov Blue)", "#2b5d88", "solid"),
        _p("KHV-RED", "Đỏ Đô (Kharkov Red)", "#8e2428", "solid"),
        _p("KHV-GRN", "Xanh Rừng (Kharkov Emerald)", "#2d6a4e", "solid"),
    ],
    "Việt Nam": [
        _p("VNC-GRN", "Xanh Xích Lô Hà Nội (Cyclo Heritage Green)", "#265c42", "solid"),
        _p("VNC-RED", "Đỏ Đô Sài Gòn (Cyclo Maroon)", "#8e2428", "solid"),
        _p("VNC-BLU", "Xanh Dương (Cyclo Cobalt)", "#2d4c7a", "solid"),
        _p("VNC-AZR", "Xanh Lam (Cyclo Sky Blue)", "#2d5e8c", "solid"),
    ],
    "Cơ khí VN": [
        _p("BG-BLU", "Xanh Ba Gác (Workshop Blue)", "#1e5fa8", "solid"),
        _p("BG-RED", "Đỏ Công Nghiệp (Industrial Red)", "#b82424", "solid"),
        _p("BG-GRN", "Xanh Rêu (Forest Green)", "#2d6a4e", "solid"),
    ],
    "Bajaj / EV": [
        _p("TUK-YLW", "Vàng Du Lịch (Tuk-Tuk Gold Yellow)", "#e8b82e", "solid"),
        _p("TUK-GRN", "Xanh Môi Trường (Eco Green)", "#2d8e46", "solid"),
        _p("TUK-BLU", "Xanh Dương (Tourist Blue)", "#26589c", "solid"),
        _p("TUK-WHT", "Trắng Ngà (Ivory White)", "#eae6dc", "solid"),
    ],
}

# Extra Vietnam-market reference palettes requested for completeness
EXTRA_BRAND_PALETTES = {
    "Lexus": [
        _p("085", "Trắng Ngọc Trai (Sonic Quartz)", "#f5f4ef", "pearl"),
        _p("1J7", "Bạc Sonic Titanium (Sonic Titanium)", "#b8bec6", "metallic"),
        _p("223", "Đen Caviar (Graphite Black Glass Flake)", "#1c1f26", "metallic"),
        _p("3R1", "Đỏ Pha Lê (Sonic Red)", "#a31e24", "metallic"),
        _p("4Y1", "Vàng Đồng (Blazing Carnelian)", "#c86e28", "metallic"),
        _p("6X4", "Xanh Rêu Terrane (Terrane Khaki)", "#4b5a48", "metallic"),
    ],
    "Volvo": [
        _p("707", "Trắng Ngọc Trai (Crystal White Pearl)", "#f4f3ee", "pearl"),
        _p("717", "Đen Onyx (Onyx Black Metallic)", "#1d2026", "metallic"),
        _p("723", "Xanh Denim (Denim Blue Metallic)", "#2c4866", "metallic"),
        _p("736", "Xám Bạc Bright Dusk (Bright Dusk)", "#c6c0b8", "metallic"),
        _p("740", "Xám Vapour (Vapour Grey)", "#8a9096", "solid"),
    ],
    "Wuling": [
        _p("WL-Y01", "Vàng Chanh (Lemon Yellow)", "#e8d258", "solid"),
        _p("WL-P02", "Hồng Đào (Peach Pink)", "#e8a8b4", "solid"),
        _p("WL-B03", "Xanh Bơ / Bạc Hà (Avocado Mint)", "#9cd2c6", "solid"),
        _p("WL-W04", "Trắng Sữa (Milk White)", "#f2f0e8", "solid"),
    ],
    "Dongfeng": [
        _p("DF-W01", "Trắng Công Nghiệp (Dongfeng White)", "#f2f3f0", "solid"),
        _p("DF-R02", "Đỏ Đô (Dongfeng Red)", "#b82424", "solid"),
        _p("DF-B03", "Xanh Dương (Dongfeng Fleet Blue)", "#22559c", "solid"),
        _p("DF-Y04", "Vàng Công Trình (Dongfeng Yellow)", "#e6b828", "solid"),
    ],
    "Kamaz": [
        _p("KM-O01", "Cam Công Trường (Kamaz Dakar Orange)", "#d86820", "solid"),
        _p("KM-G02", "Xanh Quân Sự (Kamaz Military Green)", "#4a5838", "matte"),
        _p("KM-B03", "Xanh Dương (Kamaz Classic Blue)", "#245494", "solid"),
        _p("KM-W04", "Trắng Cabin (Kamaz Ivory White)", "#eae6da", "solid"),
    ],
    "Asama": [
        _p("AS-W01", "Trắng Sứ Asama (Asama Pearl White)", "#f2f0e8", "pearl"),
        _p("AS-R02", "Đỏ Đô Asama (Asama Crimson)", "#a82428", "metallic"),
        _p("AS-B03", "Xanh Dương Asama (Asama Ocean Blue)", "#245694", "metallic"),
        _p("AS-K04", "Đen Nhám Asama (Asama Matte Black)", "#22262e", "matte"),
    ],
    "Martin 107": [
        _p("M107-IVR", "Trắng Kem Inox (Martin Cream)", "#eae4d2", "solid"),
        _p("M107-BLU", "Xanh Dương Martin (Martin Sapphire)", "#265a8e", "metallic"),
        _p("M107-RED", "Đỏ Son Martin (Martin Ruby)", "#b42c2c", "metallic"),
        _p("M107-PNK", "Hồng Phấn (Martin Rose)", "#d88a9a", "solid"),
    ],
}

# Hue-accurate descriptive table used ONLY when an unmapped hex is outside every brand swatch's color family
_HUE_FALLBACK_TABLE = [
    ("#f4f3ee", "Trắng Sứ", "W01", "solid"),
    ("#eae6dc", "Trắng Ngà", "W02", "solid"),
    ("#c6cbd2", "Bạc Ánh Kim", "S01", "metallic"),
    ("#4b515c", "Xám Titan", "G01", "metallic"),
    ("#1d2026", "Đen Bóng", "K01", "metallic"),
    ("#b82424", "Đỏ Tươi", "R01", "solid"),
    ("#8e2428", "Đỏ Đô", "R02", "metallic"),
    ("#e89aa8", "Hồng Phấn", "P01", "solid"),
    ("#58346e", "Tím Đậm", "V01", "metallic"),
    ("#26589c", "Xanh Dương", "B01", "metallic"),
    ("#78a6a0", "Xanh Ngọc Bích", "T01", "solid"),
    ("#2d6a4e", "Xanh Rêu", "E01", "solid"),
    ("#4e5b3c", "Xanh Ô-liu", "M01", "matte"),
    ("#d86828", "Cam Đậm", "O01", "metallic"),
    ("#e8c42a", "Vàng Nắng", "Y01", "solid"),
    ("#d4b66a", "Kem Cát", "C01", "solid"),
    ("#5c4a3e", "Nâu Đồng", "N01", "metallic"),
]


def _hex_rgb(hx):
    h = hx.lstrip("#")
    return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)


def _hex_hsv(hx):
    r, g, b = (c / 255.0 for c in _hex_rgb(hx))
    h, s, v = colorsys.rgb_to_hsv(r, g, b)
    return h * 360.0, s, v


def _hue_diff_deg(h1, h2):
    d = abs(h1 - h2)
    return min(d, 360.0 - d)


def _dist2(h1, h2):
    r1, g1, b1 = _hex_rgb(h1)
    r2, g2, b2 = _hex_rgb(h2)
    return (r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2


def _color_dist(hx1, hx2):
    """Perceptual RGB + HSV hue/chroma distance preventing cross-hue or neutral/chromatic mismatches."""
    rgb2 = _dist2(hx1, hx2)
    h1, s1, v1 = _hex_hsv(hx1)
    h2, s2, v2 = _hex_hsv(hx2)
    c1 = s1 * v1
    c2 = s2 * v2
    penalty = 0.0
    # Penalize matching chromatic colors with achromatic neutrals (white/silver/grey/black)
    if (c1 > 0.16 and c2 < 0.08) or (c2 > 0.16 and c1 < 0.08):
        penalty += 60000.0
    # Penalize cross-hue matching when both swatches are visibly chromatic
    if c1 > 0.14 and c2 > 0.14:
        dh = _hue_diff_deg(h1, h2)
        if dh > 28.0:
            penalty += (dh - 20.0) ** 2 * 18.0
    # Penalize bright-white vs dark-black swaps on neutrals
    if abs(v1 - v2) > 0.35:
        penalty += ((v1 - v2) * 180.0) ** 2
    return rgb2 + penalty


def _same_color_family(hx1, hx2):
    """Return True if two hexes share the same perceptual color family (e.g. pink!=orange, black!=blue)."""
    if hx1 == hx2:
        return True
    h1, s1, v1 = _hex_hsv(hx1)
    h2, s2, v2 = _hex_hsv(hx2)
    c1, c2 = s1 * v1, s2 * v2
    if (c1 > 0.18 and c2 < 0.08) or (c2 > 0.18 and c1 < 0.08):
        return False
    if c1 > 0.14 and c2 > 0.14:
        if _hue_diff_deg(h1, h2) > 36.0:
            return False
    if (v1 > 0.72 and v2 < 0.42) or (v2 > 0.72 and v1 < 0.42):
        return False
    if (v1 < 0.25 and v2 > 0.55) or (v2 < 0.25 and v1 > 0.55):
        return False
    return True


def _brand_prefix(brand):
    clean = "".join(ch for ch in brand.upper() if ch.isalnum())
    return (clean[:3] or "VN").ljust(2, "X")


def _palette_for_spec(sp):
    if (sp.get("style") or {}).get("livery") == "ambulance":
        return _AMBULANCE_WHITES
    brand = sp.get("brand", "")
    cat = sp.get("category", "")
    era = sp.get("era", "")

    if brand == "Toyota":
        return _TOYOTA
    if brand == "Mazda":
        return _MAZDA
    if brand == "Honda":
        return _HONDA_CAR if cat == "car" else _HONDA_MOTO
    if brand == "Yamaha":
        return _YAMAHA
    if brand == "VinFast":
        return _VINFAST
    if brand == "Hyundai":
        return _HYUNDAI
    if brand == "Kia":
        return _KIA
    if brand == "Ford":
        return _FORD
    if brand == "Mitsubishi":
        return _MITSUBISHI
    if brand == "Suzuki":
        return _SUZUKI
    if brand == "Isuzu":
        return _ISUZU_CAR if cat == "car" else _HEAVY_VN["Isuzu"]
    if brand == "Chevrolet":
        return _CHEVROLET
    if brand == "Nissan":
        return _NISSAN
    if brand == "Subaru":
        return _SUBARU
    if brand == "Daewoo":
        return _DAEWOO
    if brand == "SsangYong":
        return _SSANGYONG
    if brand == "Daihatsu":
        return _DAIHATSU
    if brand in ("Piaggio", "Vespa (Piaggio)"):
        return _PIAGGIO_VESPA
    if brand == "Mercedes-Benz":
        return _MERCEDES
    if brand in ("BMW", "MINI (BMW)"):
        return _BMW
    if brand == "Audi":
        return _AUDI
    if brand == "Porsche":
        return _PORSCHE
    if brand in _EXOTICS:
        return _EXOTICS[brand]
    if brand == "Peugeot":
        if cat == "car":
            return _PEUGEOT_CAR
        return _BIKE_BRANDS["Peugeot"]
    if brand == "Citroën":
        return _CITROEN
    if brand == "Renault":
        return _RENAULT
    if brand == "Škoda":
        return _SKODA
    if brand == "Fiat":
        return _FIAT
    if brand == "Volkswagen":
        return _VOLKSWAGEN
    if brand == "UAZ":
        return _UAZ
    if brand == "BAW / Bắc Kinh":
        return _BAW
    if brand == "MG (SAIC)":
        return _MG
    if brand == "BYD":
        return _BYD
    if brand == "Haval":
        return _HAVAL
    if brand == "Omoda (Chery)":
        return _OMODA
    if brand == "Jetour":
        return _JETOUR
    if brand in _VN_HIST_CARS:
        return _VN_HIST_CARS[brand]
    if brand == "Foton":
        return _HEAVY_VN["Foton"]
    if brand in _HEAVY_VN:
        return _HEAVY_VN[brand]
    if brand in _MOTO_BRANDS:
        return _MOTO_BRANDS[brand]
    if brand in _BIKE_BRANDS:
        return _BIKE_BRANDS[brand]
    if brand == "Lambretta (Innocenti)":
        return _MOTO_BRANDS["Lambretta (Innocenti)"]
    if brand in EXTRA_BRAND_PALETTES:
        return EXTRA_BRAND_PALETTES[brand]

    # Any unforeseen future brand uses hue-accurate descriptors with brand prefix
    pfx = _brand_prefix(brand)
    default_fin = "solid" if ("1975" in era or "Bao cấp" in era or cat in ("bicycle", "ebike", "trike")) else "metallic"
    return [
        _p(f"{pfx}-{code}", f"{label} ({brand})", hx, default_fin if fin == "metallic" else fin)
        for hx, label, code, fin in _HUE_FALLBACK_TABLE
    ]


def paints_for(sp: dict) -> list[dict]:
    """Return 3–6 Vietnamese-market OEM paint objects for `sp`, keeping `paints[0]['hex']` aligned with default body color."""
    palette = _palette_for_spec(sp)
    brand = sp.get("brand", "OEM")
    cat = sp.get("category", "")
    era = sp.get("era", "")
    raw_colors = [c.lower() for c in (sp.get("colors") or []) if isinstance(c, str) and len(c) == 7 and c.startswith("#")]
    if not raw_colors:
        raw_colors = [palette[0]["hex"]]

    used_codes = set()
    used_hex = set()
    out = []

    def _pick_entry_for_hex(hx):
        # 1. Exact hex match in brand palette not yet used
        for ent in palette:
            if ent["hex"] == hx and ent["code"] not in used_codes:
                return dict(ent)
        # 2. Closest perceptual color in brand palette within the same hue/luminance family
        avail = [ent for ent in palette if ent["code"] not in used_codes]
        if avail:
            best = min(avail, key=lambda ent: _color_dist(ent["hex"], hx))
            if _same_color_family(best["hex"], hx):
                item = dict(best)
                item["hex"] = hx
                return item
        # 3. Hue-accurate descriptive fallback (never mislabels e.g. pink as orange/silver)
        pfx = _brand_prefix(brand)
        best_g = min(_HUE_FALLBACK_TABLE, key=lambda row: _color_dist(row[0], hx))
        code = f"{pfx}-{best_g[2]}"
        while code in used_codes:
            code = f"{code}A"
        fin = "solid" if ("1975" in era or "Bao cấp" in era or cat in ("bicycle", "ebike", "trike")) else best_g[3]
        return _p(code, f"{best_g[1]} ({brand})", hx, fin)

    for hx in raw_colors[:6]:
        if hx in used_hex:
            continue
        ent = _pick_entry_for_hex(hx)
        used_codes.add(ent["code"])
        used_hex.add(ent["hex"])
        out.append(ent)

    # Guarantee 3–6 paint options per model
    for ent in palette:
        if len(out) >= 3:
            break
        if ent["code"] in used_codes or ent["hex"] in used_hex:
            continue
        used_codes.add(ent["code"])
        used_hex.add(ent["hex"])
        out.append(dict(ent))

    for hx, label, code, fin in _HUE_FALLBACK_TABLE:
        if len(out) >= 3:
            break
        if hx in used_hex:
            continue
        full_code = f"{_brand_prefix(brand)}-{code}"
        if full_code in used_codes:
            continue
        used_codes.add(full_code)
        used_hex.add(hx)
        out.append(_p(full_code, f"{label} ({brand})", hx, fin))

    return out[:6]


# ---------------------------------------------------------------------------
# Luật Trật tự, an toàn giao thông đường bộ 2024 (Luật 36/2024/QH15)
# ---------------------------------------------------------------------------

_EBIKE_50CC_IDS = frozenset({
    "moto_honda_dame_c50",
    "moto_honda_cl50",
    "moto_honda_pc50",
    "moto_honda_z50",
    "moto_cub_78",
    "moto_cub_79",
    "moto_cub_81",
    "moto_suzuki_dame",
    "moto_suzuki_as50",
    "moto_suzuki_cady",
    "moto_suzuki_m31",
    "moto_yamaha_dame",
    "moto_yamaha_moped50",
    "moto_kawasaki_moped",
    "moto_bridgestone_moped",
    "moto_simson_s51",
    "moto_babetta_50",
    "moto_sym_angela",
    "moto_vinfast_klara_s",
    "moto_vinfast_feliz_s",
    "moto_vinfast_evo200",
    "moto_vinfast_theon_s",
    "honda_icon_e",
    "honda_cuv_e",
    "honda_uc3",
})

_SPECIAL_TRUCK_SUBS = {
    "truck_sinotruk_mixer": ("xe_chuyen_dung", "Xe bồn trộn bê tông"),
    "truck_hyundai_crane": ("xe_chuyen_dung", "Xe cẩu tự hành"),
    "truck_hino_garbage": ("xe_chuyen_dung", "Xe ép rác môi trường"),
}

_CARGO_CAR_SUBS = {
    "car_vinfast_ec_van": ("oto_tai", "Xe tải Van"),
    "car_suzuki_super_carry": ("oto_tai", "Xe tải nhẹ (<1.5 tấn)"),
    "truck_vinaxuki": ("oto_tai", "Xe tải nhẹ"),
    "truck_mitsu_canter_31": ("oto_tai", "Xe tải trung"),
}

_MINIBUS_CAR_IDS = frozenset({
    "car_ford_transit",
    "car_toyota_hiace",
})


def vn_law_for(sp: dict) -> tuple[str, str]:
    """Classify a catalog vehicle under Luật TTATGTĐB 2024 (Luật 36/2024/QH15)."""
    vid = sp.get("id", "")
    cat = sp.get("category", "")
    builder = sp.get("builder", "")
    st = sp.get("style", {})
    body = st.get("body", "")

    if vid in _SPECIAL_TRUCK_SUBS:
        return _SPECIAL_TRUCK_SUBS[vid]
    if vid in _CARGO_CAR_SUBS:
        return _CARGO_CAR_SUBS[vid]
    if vid == "car_ford_transit_ambulance":
        return ("xe_chuyen_dung", "Xe cứu thương")
    if vid in _MINIBUS_CAR_IDS:
        return ("oto_cho_nguoi", "Minibus 15–16 chỗ")

    if vid.startswith("ebike_") or cat == "ebike":
        return ("xe_tho_so", "Xe đạp điện")
    if cat == "bicycle":
        if vid.endswith("_tho"):
            return ("xe_tho_so", "Xe đạp thồ")
        return ("xe_tho_so", "Xe đạp")
    if cat == "trike":
        if vid == "trike_xichlo":
            return ("xe_tho_so", "Xích lô đạp")
        if vid == "trike_triporteur_peugeot":
            return ("xe_tho_so", "Xe đạp thồ 3 bánh")
        return ("xe_gan_may_moto", "Mô tô 3 bánh")
    if cat == "moto":
        if builder == "moped_vintage" or vid in _EBIKE_50CC_IDS:
            return ("xe_gan_may_moto", "Xe máy điện / ≤50cc")
        return ("xe_gan_may_moto", "Mô tô 2 bánh")
    if cat == "bus":
        if builder == "bus_coach":
            return ("oto_cho_nguoi", "Xe khách / Giường nằm")
        if vid == "van_iveco_daily":
            return ("oto_cho_nguoi", "Minibus 16–19 chỗ")
        return ("oto_cho_nguoi", "Xe buýt đô thị")
    if cat == "truck":
        if vid == "truck_howo_container40":
            return ("oto_tai", "Xe đầu kéo Container")
        if vid == "truck_howo_dump":
            return ("oto_tai", "Xe tải ben")
        if vid == "truck_isuzu_f_reefer":
            return ("oto_tai", "Xe tải đông lạnh")
        return ("oto_tai", "Xe tải thùng / Mui bạt")

    # Passenger cars (<= 8 seats)
    if body == "sedan":
        return ("oto_con", "Sedan")
    if body == "hatch":
        return ("oto_con", "Hatchback")
    if body == "wagon":
        return ("oto_con", "Wagon")
    if body == "pickup":
        return ("oto_con", "Bán tải")
    if body == "mpv":
        return ("oto_con", "MPV (Đa dụng)")
    if body == "van":
        return ("oto_con", "Van gia đình / Công vụ")
    if body == "jeep_open":
        return ("oto_con", "Xe địa hình / Mui bạt")
    if body == "coupe":
        return ("oto_con", "Coupe")
    if body == "roadster":
        return ("oto_con", "Roadster mui trần")
    if body == "supercar":
        return ("oto_con", "Siêu xe")
    return ("oto_con", "CUV / SUV")
