"""Sources of the regional-diversity layer (web/js/ext/regions, pipeline/build/ext_regions.py): landscapes, architecture,
markets, activities, dishes and weather of Vietnam's regions, each quoted word for word from a Vietnamese Wikipedia
article (the build checks the quote is in the downloaded text) and placed at article or Wikidata coordinates."""
import unicodedata
from urllib.parse import quote

from .sources import sparql

_WP = "https://vi.wikipedia.org/w/api.php?action=query&format=json&redirects=1&"


def slug(title):
    s = unicodedata.normalize("NFD", title.replace("đ", "d").replace("Đ", "D"))
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return "_".join("".join(c if c.isalnum() else " " for c in s).split())


def _extract(title):
    return (_WP + "prop=extracts|pageprops|coordinates&explaintext=1&titles=" + quote(title), slug(title) + ".json")


def _extract_en(title):
    return (_WP.replace("vi.wikipedia", "en.wikipedia") + "prop=extracts|pageprops|coordinates&explaintext=1&titles="
            + quote(title), "en_" + slug(title) + ".json")


def _coords(titles, name):
    return (_WP + "prop=coordinates|pageprops&colimit=max&titles=" + quote("|".join(titles)), name)


def _wd_batch(qids, name):
    return (WD_API + "ids=" + "|".join(qids) + "&props=claims", name)


# Wikidata items (P625) of the chosen places whose Wikipedia article has no coordinates (its pageprops wikibase_item)
WD_IDS = ["Q10742166", "Q93120500", "Q10744314", "Q125333", "Q3895714", "Q1583627", "Q10783032", "Q7945033", "Q10783062",
          "Q586985", "Q16480259", "Q20025789", "Q7188371", "Q6764555", "Q10840980", "Q10748406", "Q10748600",
          "Q11839840", "Q109436556", "Q10748418", "Q10748530", "Q10748595", "Q10825853", "Q10825825", "Q10825838",
          "Q10825842", "Q10825831", "Q10825832", "Q10825844", "Q10825852", "Q10825837", "Q10825860", "Q6578259",
          "Q49055327", "Q10748802", "Q10748803", "Q10748805", "Q10748807", "Q10748808", "Q10748811", "Q138660353",
          "Q10779699"]
LANDSCAPE = ["Vịnh Hạ Long", "Quần thể danh thắng Tràng An", "Cao nguyên đá Đồng Văn", "Vườn quốc gia Phong Nha – Kẻ Bàng",
             "Vịnh Lan Hạ", "Vịnh Bái Tử Long", "Tam giác mạch", "Mũi Né", "Bàu Trắng", "Đồi cát Nam Cương",
             "Phá Tam Giang", "Đầm Thị Nại", "Đầm Ô Loan", "Đầm Lập An", "Đầm Cầu Hai", "Cà Ná", "Sa Huỳnh",
             "Hòn Khói", "Ninh Hòa", "Cao nguyên Pleiku", "Cao nguyên Đắk Lắk", "Cao nguyên Di Linh", "Bảo Lộc",
             "Tây Nguyên", "Cà phê Việt Nam", "Buôn Ma Thuột", "Đắk Lắk", "Lễ hội cà phê Buôn Ma Thuột", "Mùa nước nổi",
             "An Giang", "Đồng Tháp", "Chợ Lách", "Lái Thiêu", "Cái Bè", "Cù lao An Bình", "Rừng ngập mặn Cần Giờ",
             "Vườn quốc gia Mũi Cà Mau", "Vườn quốc gia U Minh Hạ", "Vườn quốc gia U Minh Thượng",
             "Vườn quốc gia Xuân Thủy", "Kênh Chợ Gạo", "Kênh Xà No", "Kênh Vĩnh Tế", "Bạc Liêu",
             "Đồng Tháp Mười", "Pleiku", "Cà phê tại Việt Nam", "Cà phê", "Cà phê Buôn Ma Thuột", "Cà phê vối",
             "Buôn Ma Thuột (thành phố)", "Cái Mơn", "Lái Thiêu (phường)", "Chợ Lách (huyện)", "Cái Bè (huyện)",
             "Vườn quốc gia Tràm Chim", "Rừng tràm Trà Sư", "Ruộng muối", "Muối Bạc Liêu", "Lũng Cú", "Đồi cát bay",
             "Bạc Liêu (thành phố)", "Gia Lai", "Lâm Đồng", "Chi Cà phê"]
ARCHITECTURE = ["Nhà sàn", "Mai Châu", "Bản Lác", "Cát Cát", "Tả Van", "Pác Ngòi", "Nhà rông", "Kon Klor", "Nhà rường",
                "Nhà vườn An Hiên", "Làng cổ Phước Tích", "Nhà vườn Huế", "Phố cổ Hội An", "Phố cổ Hà Nội",
                "Phố cổ Đồng Văn", "Phố Hiến", "Làng cổ Đường Lâm", "Chùa Dơi", "Chùa Âng", "Chùa Kh'leang",
                "Chùa Xiêm Cán", "Chùa Hang (Trà Vinh)", "Chùa Chén Kiểu", "Chùa Som Rong", "Chùa Vàm Ray", "Chùa Xà Tón",
                "Tháp Bà Po Nagar", "Thánh địa Mỹ Sơn", "Tháp Po Klong Garai", "Tháp Po Sah Inư", "Tháp Bánh Ít",
                "Tháp Dương Long", "Tháp Hòa Lai", "Tháp Bằng An", "Tháp Chiên Đàn", "Tháp Khương Mỹ", "Tháp Nhạn",
                "Tháp Po Dam", "Tháp Cánh Tiên", "Tháp Đôi", "Tháp Po Nagar",
                "Mai Châu (huyện)", "Bản Lác (Mai Châu)", "Chùa Khleang", "Bản Pác Ngòi", "Làng Kon Klor", "Nhà rông Kon Klor",
                "Nhà vườn An Hiên", "Hồ Ba Bể", "Lác (bản)"]
MARKET = ["Chợ phiên", "Chợ Bắc Hà", "Chợ Cán Cấu", "Chợ phiên Đồng Văn", "Chợ tình Khâu Vai", "Bắc Hà", "Sa Pa",
          "Mèo Vạc", "Đồng Văn", "Chợ nổi", "Chợ nổi Cái Răng", "Chợ nổi Cái Bè", "Chợ nổi Phong Điền",
          "Chợ nổi Ngã Bảy", "Chợ nổi Ngã Năm", "Chợ nổi Long Xuyên", "Chợ nổi Trà Ôn",
          "Chợ phiên Cán Cấu", "Lễ hội chợ tình Khâu Vai", "Mèo Vạc (huyện)", "Đồng Văn (huyện)",
          "Sa Pa (thị xã)", "Chợ nổi Châu Đốc", "Chợ tình Sa Pa", "Chợ phiên vùng cao", "Khâu Vai", "Chợ Khau Vai",
          "Si Ma Cai (xã)", "Ngã Năm (thị xã)", "Phong Điền (xã)", "Trà Ôn (huyện)", "Ngã Bảy (thành phố)"]
ACTIVITY = ["Thuyền thúng", "Rừng dừa Bảy Mẫu", "Xích lô", "Xuồng ba lá", "Ghe", "Ngựa bạch", "Bắc Hà (huyện)",
            "Cẩm Thanh", "Đua ngựa Bắc Hà", "Lễ hội đua ngựa Bắc Hà", "Ngựa Bắc Hà", "Ghe xuồng"]
FOOD = ["Phở", "Bún chả", "Bánh cuốn Thanh Trì", "Bánh đa cua", "Phở chua", "Thắng cố", "Bún bò Huế", "Mì Quảng",
        "Cao lầu", "Bánh căn", "Bánh xèo", "Cơm tấm", "Hủ tiếu Mỹ Tho", "Bún cá", "Bún mắm", "Bánh khọt", "Bánh pía",
        "Cơm hến", "Nem chua Thanh Hóa", "Bánh tráng Trảng Bàng", "Chả cá Lã Vọng", "Bê thui Cầu Mống", "Lẩu mắm",
        "Bánh bèo", "Cơm cháy Ninh Bình", "Nem nướng Ninh Hòa", "Bánh tằm bì", "Bún nước lèo", "Bánh mì", "Bánh canh",
        "Cá kho làng Vũ Đại", "Bánh hỏi", "Bánh tráng phơi sương", "Bánh đa nem", "Mắm Châu Đốc", "Hủ tiếu",
        "Nem chua", "Phở chua Lạng Sơn", "Vịt quay Lạng Sơn", "Cơm lam", "Bánh gai", "Cá kho Vũ Đại", "Lẩu mắm miền Tây",
        "Bún cá Châu Đốc", "Bê thui", "Nem lụi", "Bánh đa Kế", "Bún cá Hải Phòng", "Bánh ít lá gai", "Gỏi cá Nam Ô"]
EN = ["Coffee production in Vietnam", "Hà Giang province", "Đồng Văn Karst Plateau Geopark", "Buôn Ma Thuột", "Cao Bằng province"]
WEATHER = ["Nồm", "Mưa phùn", "Gió Lào", "Gió phơn Tây Nam", "Bắc Trung Bộ", "Bắc Bộ", "Khí hậu Việt Nam",
           "Đồng bằng sông Cửu Long",
           "Nồm ẩm", "Gió nồm", "Hiện tượng nồm", "Đồng bằng sông Hồng", "Trung Trung Bộ", "Trung du và miền núi phía Bắc"]
TOWNS = ["Hà Nội", "Nam Định", "Hải Phòng", "Lạng Sơn", "Huế", "Hội An", "Quảng Nam", "Thành phố Hồ Chí Minh", "Mỹ Tho",
         "Châu Đốc", "Vũng Tàu", "Phan Thiết", "Nha Trang", "Thanh Trì", "Thanh Hóa", "Trảng Bàng", "Ninh Bình",
         "Đà Nẵng", "Quy Nhơn", "Sóc Trăng", "Cần Thơ", "Bạc Liêu", "Trà Vinh", "Pleiku", "Đà Lạt", "Long Xuyên",
         "Sa Đéc", "Cao Lãnh", "Hà Giang", "Lào Cai", "Kon Tum", "Tam Kỳ", "Quảng Ngãi", "Phan Rang – Tháp Chàm",
         "Tuy Hòa", "Bến Tre", "Vĩnh Long", "Cà Mau", "Rạch Giá", "Thái Bình", "Bắc Ninh", "Vinh", "Đồng Hới",
         "Đông Hà", "Hải Dương", "Hưng Yên", "Phủ Lý", "Ninh Thuận", "Bình Định", "Khánh Hòa",
         "Hà Tĩnh", "Buôn Ma Thuột", "Lạng Sơn (thành phố)", "Nam Định (thành phố)", "Cẩm Thanh", "Sầm Sơn", "Cửa Lò",
         "Mỹ Tho (thành phố)", "Ninh Bình (thành phố)", "Sóc Trăng (thành phố)", "Trà Vinh (thành phố)",
         "Cà Mau (thành phố)", "Thanh Hóa (thành phố)", "Đông Hà (thành phố)", "Hội An (thành phố)", "Huế (thành phố)",
         "Vĩnh Long (thành phố)", "Quảng Ngãi (thành phố)", "Tuy Hòa (thành phố)", "Ninh Hòa (thị xã)"]

# Towns whose Vietnamese article lost its coordinates in the 2025 merger (now a disambiguation page): their Wikidata
# item (P625), found through the English Wikipedia article about the city
EN_TOWNS = ["Huế", "Haiphong", "Mỹ Tho", "Vũng Tàu", "Ninh Bình", "Hội An", "Sóc Trăng", "Trà Vinh", "Ninh Thuận province",
            "Bình Định province", "Trảng Bàng", "Cà Mau", "Thanh Hóa", "Vinh", "Đồng Hới", "Đông Hà", "Hải Dương",
            "Thanh Trì district", "Quy Nhơn", "Phan Rang–Tháp Chàm", "Châu Đốc", "Long Xuyên", "Sa Đéc", "Cao Lãnh",
            "Tam Kỳ", "Ninh Hòa", "Pleiku", "Kon Tum", "Phan Thiết", "Quảng Ngãi", "Vĩnh Long", "Bến Tre", "Rạch Giá",
            "Nha Trang", "Tuy Hòa", "Ninh Giang district", "Sầm Sơn", "Bắc Hà district", "Sa Pa"]


WD_API = "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&"


def _en_url(t):
    return "https://en.wikipedia.org/wiki/" + quote(t.replace(" ", "_"), safe="_()–,")


Q_TOWNS = ("SELECT ?a ?s ?c WHERE { VALUES ?a { " + " ".join(f"<{_en_url(t)}>" for t in EN_TOWNS)
           + " } ?a schema:about ?s. ?s wdt:P625 ?c. }")

_P = dict(publisher="Wikipedia tiếng Việt", homepage="https://vi.wikipedia.org/", license="CC BY-SA 4.0")
SOURCES = [
    dict(id="wikipedia_vi_regions_land", title="Vietnamese Wikipedia: landscapes of Vietnam's regions", **_P,
         description="Articles on karst bays and plateaus, dunes, lagoons, salt fields, basalt plateaus, coffee, the "
         "Mekong flood season, orchards, mangroves and canals; each item's kind and months are quoted from them.",
         used_for=["Regional diversity: landscapes"], files=[_extract(t) for t in LANDSCAPE]),
    dict(id="wikipedia_en_regions", title="English Wikipedia: coffee in Vietnam, Hà Giang", publisher="Wikipedia (English)",
         homepage="https://en.wikipedia.org/", license="CC BY-SA 4.0",
         description="Coffee harvest and blossom months in the Central Highlands and Hà Giang's buckwheat flowers, quoted "
                     "from the articles' text.",
         used_for=["Regional diversity: coffee seasons, buckwheat"], files=[_extract_en(t) for t in EN]),
    dict(id="wikipedia_vi_regions_arch", title="Vietnamese Wikipedia: regional architecture", **_P,
         description="Articles on stilt-house villages, communal houses (nhà rông), Huế garden houses, old towns, Khmer "
                     "pagodas and Cham towers.",
         used_for=["Regional diversity: architecture"], files=[_extract(t) for t in ARCHITECTURE]),
    dict(id="wikipedia_vi_regions_market", title="Vietnamese Wikipedia: highland and floating markets", **_P,
         description="Articles on periodic highland markets (their weekday) and Mekong floating markets (their hours).",
         used_for=["Regional diversity: markets"], files=[_extract(t) for t in MARKET]),
    dict(id="wikipedia_vi_regions_activity", title="Vietnamese Wikipedia: regional activities", **_P,
         description="Articles on basket boats, cyclos, Mekong boats and highland horses.",
         used_for=["Regional diversity: activities"], files=[_extract(t) for t in ACTIVITY]),
    dict(id="wikipedia_vi_regions_food", title="Vietnamese Wikipedia: regional dishes", **_P,
         description="Articles on dishes and where they come from; town coordinates for their places.",
         used_for=["Regional diversity: dishes"],
         files=[_extract(t) for t in FOOD] + [_coords(TOWNS[i:i + 50], f"towns_{i // 50}.json")
                                              for i in range(0, len(TOWNS), 50)]),
    dict(id="wikipedia_vi_regions_weather", title="Vietnamese Wikipedia: regional weather", **_P,
         description="Articles on nồm, drizzle, the Lào wind and the regions' provinces.",
         used_for=["Regional diversity: weather"], files=[_extract(t) for t in WEATHER]),
    dict(id="wikidata_regions", title="Wikidata: coordinates of the regional-diversity places", publisher="Wikidata",
         homepage="https://www.wikidata.org/", license="CC0 1.0",
         description="Coordinates (P625) of the places whose Wikipedia article has none: the Wikidata item of the article "
                     "(its pageprops wikibase_item) and of towns found through their English Wikipedia article.",
         used_for=["Regional diversity: places"],
         files=[(sparql(Q_TOWNS), "towns_en.json")] + [_wd_batch(WD_IDS[i:i + 50], f"items_{i // 50}.json")
                                                       for i in range(0, len(WD_IDS), 50)]),
]
