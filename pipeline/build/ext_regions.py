"""regions.json: the regional-diversity layer of the 2D map (web/js/ext/regions): landscapes, architecture, markets,
activities, dishes and weather of Vietnam's regions. Every item's kind, months, weekday and hours are quoted word for
word from a downloaded Vietnamese Wikipedia article (the build asserts each quote is in the article's text) and the item
is placed at the coordinates of a Wikipedia article or a Wikidata item (P625). Nothing is typed from memory; what could
not be sourced is listed in rules.left_out."""
from __future__ import annotations

import json
from typing import Any

from ..fetch import RAW
from ..sources_regions import slug
from ..store import load_web, write_web
from .common import World

WP = "https://vi.wikipedia.org/wiki/"
WP_EN = "https://en.wikipedia.org/wiki/"
SRC = {"land": "wikipedia_vi_regions_land", "arch": "wikipedia_vi_regions_arch", "market": "wikipedia_vi_regions_market",
       "act": "wikipedia_vi_regions_activity", "food": "wikipedia_vi_regions_food",
       "weather": "wikipedia_vi_regions_weather", "en": "wikipedia_en_regions"}
CATS = ("landscape", "architecture", "market", "activity", "food")
KINDS = {"landscape": {"terrace", "buckwheat", "karst", "dunes", "lagoon", "salt", "basalt", "coffee", "floating_season",
                       "orchard", "mangrove", "canal"},
         "architecture": {"stilt", "rong", "ruong", "oldtown", "khmer", "cham"},
         "market": {"highland", "floating"},
         "activity": {"thung", "xichlo", "horse", "ghe", "coffee_pick"},
         "food": {"dish"}}

# Item specs: (id, cat, kind, vi, en, (source key, article title), quote, place, extra fields).
# place: ("art",) = the article's own coordinates; ("art", src, title) = another article's; ("wd", Qid) = Wikidata P625;
# ("town", title) = the towns coordinates files of the food source.
def _i(sid, cat, kind, vi, en, src, title, quote, place=("art",), **extra):
    return (sid, cat, kind, vi, en, (src, title), quote, place, extra)


def _ref(sid, ref, vi, en, stage):  # a terraced-field sight of seasons.json (its quote, months and place)
    return (sid, "landscape", "terrace", vi, en, (None, None), None, None, {"ref": ref, "stage": stage})


ITEMS = [
    # --- landscapes -----------------------------------------------------------------------------------------------------
    _ref("mcc_water", "mcc_water", "Ruộng bậc thang Mù Cang Chải mùa đổ nước", "Mù Cang Chải terraces, flooding season", "water"),
    _ref("mcc_ripe", "mcc_ripe", "Ruộng bậc thang Mù Cang Chải mùa lúa chín", "Mù Cang Chải terraces, ripening rice", "ripe"),
    _ref("hsp_plant", "hsp_plant", "Ruộng bậc thang Hoàng Su Phì mùa gieo cấy", "Hoàng Su Phì terraces, planting season", "plant"),
    _ref("hsp_ripe", "hsp_ripe", "Ruộng bậc thang Hoàng Su Phì mùa lúa chín", "Hoàng Su Phì terraces, ripening rice", "ripe"),
    _i("cb_buckwheat", "landscape", "buckwheat", "Hoa tam giác mạch Cao Bằng", "Buckwheat flowers of Cao Bằng", "en",
       "Cao Bằng province", "November and December are months for viewing wild sunflowers and buckwheat flowers",
       months=[11, 12]),
    _i("halong", "landscape", "karst", "Vịnh Hạ Long", "Hạ Long Bay", "land", "Vịnh Hạ Long",
       "bao gồm 1.969 hòn đảo lớn nhỏ, phần lớn là đảo đá vôi"),
    _i("trang_an", "landscape", "karst", "Tràng An", "Tràng An", "land", "Quần thể danh thắng Tràng An",
       "hệ sinh thái rừng đặc dụng Hoa Lư trên núi đá vôi"),
    _i("dong_van_plateau", "landscape", "karst", "Cao nguyên đá Đồng Văn", "Đồng Văn Karst Plateau", "land",
       "Cao nguyên đá Đồng Văn", "Cao nguyên có nhiều khu vực núi đá vôi nằm sát chí tuyến Bắc"),
    _i("phong_nha", "landscape", "karst", "Phong Nha – Kẻ Bàng", "Phong Nha – Kẻ Bàng", "land",
       "Vườn quốc gia Phong Nha – Kẻ Bàng", "Phong Nha-Kẻ Bàng nằm ở một khu vực núi đá vôi rộng khoảng 201.000 ha"),
    _i("mui_ne", "landscape", "dunes", "Đồi cát Mũi Né", "Mũi Né dunes", "land", "Mũi Né",
       "Từ một dải bờ biển hoang vu với các đồi cát đỏ như sa mạc"),
    _i("bau_trang", "landscape", "dunes", "Bàu Trắng", "Bàu Trắng", "land", "Bàu Trắng",
       "sau người dân đắp đập cát chạy vắt ngang hồ để đi qua", ("wd", "Q10742166")),
    _i("tam_giang", "landscape", "lagoon", "Phá Tam Giang", "Tam Giang lagoon", "land", "Phá Tam Giang",
       "Phá Tam Giang là một phá nằm trong hệ đầm phá Tam Giang - Cầu Hai."),
    _i("cau_hai", "landscape", "lagoon", "Đầm Cầu Hai", "Cầu Hai lagoon", "land", "Đầm Cầu Hai",
       "Đầm Cầu Hai là khu đầm lớn nhất thuộc hệ đầm phá Tam Giang – Cầu Hai"),
    _i("lap_an", "landscape", "lagoon", "Đầm Lập An", "Lập An lagoon", "land", "Đầm Lập An",
       "là một đầm nước lợ nằm cạnh đèo Phú Gia, bên bờ vịnh Lăng Cô"),
    _i("thi_nai", "landscape", "lagoon", "Đầm Thị Nại", "Thị Nại lagoon", "land", "Đầm Thị Nại",
       "Đầm Thị Nại là một đầm nước mặn", ("wd", "Q93120500")),
    _i("o_loan", "landscape", "lagoon", "Đầm Ô Loan", "Ô Loan lagoon", "land", "Đầm Ô Loan",
       "đây là một thắng cảnh cấp quốc gia của Việt Nam"),
    _i("sa_huynh", "landscape", "salt", "Ruộng muối Sa Huỳnh", "Sa Huỳnh salt fields", "land", "Sa Huỳnh",
       "Sa Huỳnh cũng là một trong những vùng sản xuất muối nổi tiếng tại Việt Nam"),
    _i("hon_khoi", "landscape", "salt", "Cánh đồng muối Hòn Khói", "Hòn Khói salt fields", "land", "Hòn Khói",
       "Hòn Khói là một trong những cánh đồng muối lớn nhất miền Trung Việt Nam.", ("town", "Ninh Hòa (thị xã)")),
    _i("bac_lieu_salt", "landscape", "salt", "Đồng muối Bạc Liêu", "Bạc Liêu salt fields", "land", "Bạc Liêu (thành phố)",
       "tạo thuận lợi cho việc dẫn nước mặn vào các khu vực nuôi tôm, làm muối"),
    _i("dak_lak_basalt", "landscape", "basalt", "Cao nguyên Đắk Lắk", "Đắk Lắk plateau", "land", "Cao nguyên Đắk Lắk",
       "Phần lớn diện tích cao nguyên này là đất đỏ bazan màu mỡ"),
    _i("bmt_coffee_bloom", "landscape", "coffee", "Mùa hoa cà phê Buôn Ma Thuột", "Coffee blossom, Buôn Ma Thuột",
       "land", "Chi Cà phê", "Thời kì ra hoa kết quả kéo dài từ tháng 2 đến tháng 9.",
       ("art", "land", "Buôn Ma Thuột (thành phố)"), months=[2, 3], stage="bloom"),
    _i("bmt_coffee_harvest", "landscape", "coffee", "Mùa thu hoạch cà phê Tây Nguyên", "Coffee harvest, Central Highlands",
       "land", "Chi Cà phê", "Thời gian thu hoạch tại các tỉnh Tây Nguyên (là nơi sản xuất khoảng 80% tổng sản lượng "
       "của Việt Nam) thường kéo dài trong 4 tháng, tính từ cuối tháng 10 đến hết tháng 1.",
       ("art", "land", "Cao nguyên Đắk Lắk"), months=[10, 11, 12, 1], stage="harvest"),
    _i("pleiku_coffee", "landscape", "coffee", "Cà phê Gia Lai", "Coffee of Gia Lai", "land", "Chi Cà phê",
       "Thời gian thu hoạch tại các tỉnh Tây Nguyên", ("en", "Pleiku"), months=[10, 11, 12, 1], stage="harvest"),
    _i("flood_tram_chim", "landscape", "floating_season", "Mùa nước nổi Tràm Chim", "Flood season, Tràm Chim", "land",
       "Mùa nước nổi", "thường bắt đầu từ tháng 7 âm lịch đến tháng 10 âm lịch (khoảng tháng 8 đến tháng 11 dương lịch)",
       ("wd", "Q586985"), months=[8, 9, 10, 11]),
    _i("flood_tra_su", "landscape", "floating_season", "Mùa nước nổi Trà Sư", "Flood season, Trà Sư", "land",
       "Mùa nước nổi", "thường bắt đầu từ tháng 7 âm lịch đến tháng 10 âm lịch (khoảng tháng 8 đến tháng 11 dương lịch)",
       ("wd", "Q16480259"), months=[8, 9, 10, 11]),
    _i("cai_mon", "landscape", "orchard", "Cái Mơn", "Cái Mơn orchards", "land", "Cái Mơn",
       "Ở Vĩnh Thành có địa danh Cái Mơn"),
    _i("cho_lach", "landscape", "orchard", "Miệt vườn Chợ Lách", "Chợ Lách orchards", "land", "Chợ Lách (huyện)",
       "Các sản phẩm trái cây đặc sản của huyện được người tiêu dùng trong và ngoài nước biết đến: sầu riêng, măng cụt, chôm chôm"),
    _i("lai_thieu", "landscape", "orchard", "Vườn trái cây Lái Thiêu", "Lái Thiêu orchards", "land", "Lái Thiêu (phường)",
       "nổi tiếng với làng nghề gốm sứ và vườn trái cây trù phú"),
    _i("an_binh", "landscape", "orchard", "Cù lao An Bình", "An Bình islet", "land", "Cù lao An Bình",
       "vườn cây ăn trái đa dạng và phù sa sông Tiền bồi đắp hằng năm"),
    _i("can_gio", "landscape", "mangrove", "Rừng ngập mặn Cần Giờ", "Cần Giờ mangroves", "land",
       "Rừng ngập mặn Cần Giờ", "hệ động thực vật đa dạng độc đáo điển hình của vùng ngập mặn"),
    _i("mui_ca_mau", "landscape", "mangrove", "Rừng ngập mặn Mũi Cà Mau", "Cà Mau Cape mangroves", "land",
       "Vườn quốc gia Mũi Cà Mau", "sử dụng bền vững tài nguyên rừng ngập mặn", ("wd", "Q125333")),
    _i("xuan_thuy", "landscape", "mangrove", "Rừng ngập mặn Xuân Thủy", "Xuân Thủy mangroves", "land",
       "Vườn quốc gia Xuân Thủy", "hệ thống rừng ngập mặn rộng hàng ngàn ha", ("wd", "Q1583627")),
    _i("vinh_te", "landscape", "canal", "Kênh Vĩnh Tế", "Vĩnh Tế canal", "land", "Kênh Vĩnh Tế",
       "Kênh Vĩnh Tế cùng với kênh Nhà Lê là những kênh đào lớn nhất trong lịch sử Việt Nam thời quân chủ.",
       ("wd", "Q7945033")),
    _i("xa_no", "landscape", "canal", "Kênh Xáng Xà No", "Xà No canal", "land", "Kênh Xà No",
       "Kênh Xáng Xà No là một con kênh đổ ra Sông Cần Thơ.", ("wd", "Q10783062")),
    # --- architecture ---------------------------------------------------------------------------------------------------
    _i("mai_chau", "architecture", "stilt", "Nhà sàn Mai Châu (bản Lác)", "Stilt houses of Mai Châu (Lác village)",
       "arch", "Mai Châu (huyện)", "nơi đây có kiến trúc nhà sàn độc đáo"),
    _i("rong_kon_tum", "architecture", "rong", "Nhà rông Kon Tum", "Rông houses of Kon Tum", "arch", "Nhà rông",
       "ở phía Bắc Tây Nguyên, đặc biệt ở hai tỉnh Gia Lai và Quảng Ngãi.", ("en", "Kon Tum")),
    _i("rong_pleiku", "architecture", "rong", "Nhà rông Gia Lai", "Rông houses of Gia Lai", "arch", "Nhà rông",
       "Nhà Rông được xây dựng chủ yếu bằng các vật liệu của chính núi rừng Tây Nguyên", ("en", "Pleiku")),
    _i("phuoc_tich", "architecture", "ruong", "Làng cổ Phước Tích", "Phước Tích old village", "arch", "Làng cổ Phước Tích",
       "Đó là kiểu kiến trúc nhà vườn - nhà rường cổ đặc trưng ở miền Trung.", ("wd", "Q7188371")),
    _i("hue_garden", "architecture", "ruong", "Nhà vườn Huế", "Huế garden houses", "arch", "Nhà vườn Huế",
       "thường là nhà rường Huế", ("town", "Huế")),
    _i("hoi_an", "architecture", "oldtown", "Phố cổ Hội An", "Hội An Ancient Town", "arch", "Phố cổ Hội An",
       "UNESCO) đã công nhận đô thị cổ Hội An là một di sản văn hóa thế giới"),
    _i("ha_noi_old", "architecture", "oldtown", "Khu phố cổ Hà Nội", "Hà Nội Old Quarter", "arch", "Phố cổ Hà Nội",
       "Khu phố cổ Hà Nội là tên gọi thông thường của một khu vực đô thị có từ lâu đời của Hà Nội",
       ("town", "Hà Nội")),
    _i("dong_van_old", "architecture", "oldtown", "Phố cổ Đồng Văn", "Đồng Văn old quarter", "arch", "Phố cổ Đồng Văn",
       "Khu phố cổ vẻn vẹn 40 nóc nhà nằm xếp vào nhau dưới núi đá."),
    _i("duong_lam", "architecture", "oldtown", "Làng cổ Đường Lâm", "Đường Lâm old village", "arch", "Làng cổ Đường Lâm",
       "ở Đường Lâm có 956 ngôi nhà truyền thống", ("wd", "Q10840980")),
    _i("chua_doi", "architecture", "khmer", "Chùa Dơi", "Bat Pagoda (Chùa Dơi)", "arch", "Chùa Dơi",
       "Chùa Dơi là một ngôi chùa có kiến trúc hòa trộn giữa hai nền văn hóa Việt – Khmer", ("wd", "Q10748406")),
    _i("chua_khleang", "architecture", "khmer", "Chùa Khléang", "Khléang Pagoda", "arch", "Chùa Khleang",
       "là một ngôi chùa cổ trong hệ thống chùa Khmer ở Nam Bộ", ("wd", "Q11839840")),
    _i("chua_ang", "architecture", "khmer", "Chùa Âng", "Âng Pagoda", "arch", "Chùa Âng",
       "là một ngôi chùa cổ trong hệ thống chùa Khmer của tỉnh Vĩnh Long", ("town", "Trà Vinh (thành phố)")),
    _i("chua_vam_ray", "architecture", "khmer", "Chùa Vàm Ray", "Vàm Ray Pagoda", "arch", "Chùa Vàm Ray",
       "là ngôi chùa Khmer lớn nhất Việt Nam"),
    _i("chua_xiem_can", "architecture", "khmer", "Chùa Xiêm Cán", "Xiêm Cán Pagoda", "arch", "Chùa Xiêm Cán",
       "là công trình kiến trúc nổi bật và là nơi tổ chức các lễ hội hàng năm của người Khmer",
       ("art", "land", "Bạc Liêu (thành phố)")),
    _i("my_son", "architecture", "cham", "Thánh địa Mỹ Sơn", "Mỹ Sơn Sanctuary", "arch", "Thánh địa Mỹ Sơn",
       "là một quần thể di tích kiến trúc đền tháp Chăm Pa"),
    _i("po_nagar", "architecture", "cham", "Tháp Bà Po Nagar", "Po Nagar towers", "arch", "Tháp Po Nagar",
       "là ngôi đền Chăm Pa nằm trên đỉnh một ngọn đồi nhỏ"),
    _i("po_klong_garai", "architecture", "cham", "Tháp Po Klong Garai", "Po Klong Garai towers", "arch",
       "Tháp Po Klong Garai", "là tên gọi chung cho một cụm tháp Chăm hùng vĩ và đẹp nhất còn lại ở Việt Nam"),
    _i("thap_nhan", "architecture", "cham", "Tháp Nhạn", "Nhạn Tower", "arch", "Tháp Nhạn",
       "là một tháp Chăm nằm trên núi Nhạn"),
    _i("po_sah_inu", "architecture", "cham", "Tháp Po Sah Inư", "Po Sah Inư towers", "arch", "Tháp Po Sah Inư",
       "là một nhóm di tích đền thờ Ấn Độ Giáo hay còn gọi là tháp Chăm", ("wd", "Q10825853")),
    _i("banh_it", "architecture", "cham", "Tháp Bánh Ít", "Bánh Ít towers", "arch", "Tháp Bánh Ít",
       "là một cụm các tháp cổ Chăm Pa", ("wd", "Q10825825")),
    _i("duong_long", "architecture", "cham", "Tháp Dương Long", "Dương Long towers", "arch", "Tháp Dương Long",
       "là cụm di tích gồm ba tháp Chăm thẳng hàng trên một gò cao", ("wd", "Q10825838")),
    _i("hoa_lai", "architecture", "cham", "Tháp Hòa Lai", "Hòa Lai towers", "arch", "Tháp Hòa Lai",
       "là một trong những cụm tháp cổ Chăm Pa", ("wd", "Q10825842")),
    _i("po_dam", "architecture", "cham", "Tháp Po Dam", "Po Dam towers", "arch", "Tháp Po Dam",
       "là một nhóm tháp Chăm ở làng Lạc Trị", ("wd", "Q10825852")),
    _i("canh_tien", "architecture", "cham", "Tháp Cánh Tiên", "Cánh Tiên Tower", "arch", "Tháp Cánh Tiên",
       "tháp Cánh Tiên không chỉ là một trong những kiến trúc còn khá nguyên vẹn", ("wd", "Q10825837")),
    _i("thap_doi", "architecture", "cham", "Tháp Đôi", "Twin Towers (Tháp Đôi)", "arch", "Tháp Đôi",
       "là khu tháp của Chăm Pa gồm có hai tháp", ("wd", "Q10825860")),
    # --- markets (weekday 0 = Sunday) -----------------------------------------------------------------------------------
    _i("bac_ha_market", "market", "highland", "Chợ phiên Bắc Hà", "Bắc Hà Sunday market", "market", "Chợ Bắc Hà",
       "chợ Bắc Hà bao giờ cũng chỉ họp mỗi tuần một phiên vào ngày Chủ nhật", ("art", "act", "Bắc Hà (huyện)"),
       weekday=0),
    _i("can_cau_market", "market", "highland", "Chợ phiên Cán Cấu", "Cán Cấu Saturday market", "market",
       "Chợ phiên Cán Cấu", "Chợ thường họp vào các ngày: thứ Bảy hàng tuần", ("art", "market", "Si Ma Cai (xã)"),
       weekday=6),
    _i("dong_van_market", "market", "highland", "Chợ phiên Đồng Văn", "Đồng Văn Sunday market", "market",
       "Đồng Văn (huyện)", "Chợ huyện Đồng Văn, họp vào Chủ nhật hàng tuần", ("art", "arch", "Phố cổ Đồng Văn"),
       weekday=0),
    _i("meo_vac_market", "market", "highland", "Chợ phiên Mèo Vạc", "Mèo Vạc Sunday market", "market",
       "Mèo Vạc (huyện)", "Chợ chủ nhật", weekday=0),
    _i("sa_pa_market", "market", "highland", "Chợ phiên Sa Pa", "Sa Pa Sunday market", "market", "Sa Pa (thị xã)",
       "Chợ phiên của Sa Pa họp vào ngày chủ nhật tại thị lỵ.", weekday=0),
    _i("khau_vai", "market", "highland", "Chợ Khau Vai", "Khau Vai market", "market", "Chợ Khau Vai",
       "Hàng năm chợ chỉ họp một lần vào ngày 27 tháng 3 âm lịch.", ("art", "market", "Khâu Vai"), lunar=[3, 27]),
    _i("cai_rang", "market", "floating", "Chợ nổi Cái Răng", "Cái Răng floating market", "market", "Chợ nổi Cái Răng",
       "Chợ nhóm từ 2 - 3 giờ sáng, nhộn nhịp nhất vào khoảng 4 - 6 giờ sáng", ("town", "Cần Thơ"),
       hours=[3, 6]),
    _i("phong_dien", "market", "floating", "Chợ nổi Phong Điền", "Phong Điền floating market", "market",
       "Chợ nổi Phong Điền", "Chợ thường nhóm vào khoảng 4-5 giờ sáng khi mặt trời vừa chớm mọc và đến 7-8 giờ là lúc "
       "mặt trời lên cao thì chợ cũng tan dần.", ("art", "market", "Phong Điền (xã)"), hours=[4.5, 7.5]),
    _i("cai_be_market", "market", "floating", "Chợ nổi Cái Bè", "Cái Bè floating market", "market", "Chợ nổi Cái Bè",
       "Chợ nổi Cái Bè là một chợ nổi thuộc xã Cái Bè", ("art", "land", "Cái Bè (huyện)")),
    _i("nga_bay", "market", "floating", "Chợ nổi Ngã Bảy", "Ngã Bảy floating market", "market", "Chợ nổi Ngã Bảy",
       "là một chợ nổi thuộc phường Ngã Bảy", ("art", "market", "Ngã Bảy (thành phố)")),
    _i("nga_nam", "market", "floating", "Chợ nổi Ngã Năm", "Ngã Năm floating market", "market", "Chợ nổi Ngã Năm",
       "Chợ nổi Ngã Năm là chợ nổi ở phường Ngã Năm", ("art", "market", "Ngã Năm (thị xã)")),
    _i("tra_on", "market", "floating", "Chợ nổi Trà Ôn", "Trà Ôn floating market", "market", "Chợ nổi Trà Ôn",
       "Chợ nổi Trà Ôn là một chợ nổi ở xã Trà Ôn", ("art", "market", "Trà Ôn (huyện)")),
    # --- activities ------------------------------------------------------------------------------------------------------
    _i("thung_bay_mau", "activity", "thung", "Thuyền thúng rừng dừa Bảy Mẫu", "Basket boats, Bảy Mẫu coconut forest",
       "act", "Rừng dừa Bảy Mẫu", "Khu vực thường được khai thác du lịch bằng hoạt động tham quan trên thuyền thúng",
       ("art", "act", "Cẩm Thanh")),
    _i("thung_cua_lo", "activity", "thung", "Thuyền thúng Cửa Lò", "Basket boats of Cửa Lò", "act", "Thuyền thúng",
       "di chuyển gần bờ như câu mực nhảy ở Cửa Lò", ("town", "Cửa Lò")),
    _i("thung_o_loan", "activity", "thung", "Thuyền thúng đầm Ô Loan", "Basket boats on Ô Loan lagoon", "act",
       "Thuyền thúng", "Lễ hội đầm Ô Loan", ("art", "land", "Đầm Ô Loan")),
    _i("thung_quy_nhon", "activity", "thung", "Thuyền thúng Kỳ Co, Quy Nhơn", "Basket boats of Kỳ Co, Quy Nhơn", "act",
       "Thuyền thúng", "Kỳ Co Quy Nhơn", ("en", "Quy Nhơn")),
    _i("xichlo_ha_noi", "activity", "xichlo", "Xích lô phố cổ Hà Nội", "Cyclos of Hà Nội", "act", "Xích lô",
       "tại Hà Nội còn khoảng 300 xe xích lô thuộc 4 doanh nghiệp được cấp phép để phục vụ du lịch",
       ("town", "Hà Nội")),
    _i("horse_bac_ha", "activity", "horse", "Ngựa thồ Bắc Hà", "Pack horses of Bắc Hà", "act", "Ngựa Bắc Hà",
       "dùng để làm ngựa thồ là phương tiện chuyên chở chính ở các vùng đồi núi, rẻo cao",
       ("art", "act", "Bắc Hà (huyện)")),
    _i("ghe_cai_be", "activity", "ghe", "Ghe xuồng Cái Bè", "Boats of Cái Bè", "act", "Ghe",
       "Ở các vùng có mạng lưới sông ngòi, kênh rạch dày đặc, ghe (cùng với xuồng) được ghi nhận là phương tiện gắn "
       "với hoạt động đi lại và trao đổi hàng hóa của cư dân địa phương.", ("art", "land", "Cái Bè (huyện)")),
    _i("ghe_an_binh", "activity", "ghe", "Ghe xuồng cù lao An Bình", "Boats of An Bình islet", "act", "Ghe",
       "Ghe tam bản: được nhắc đến như một loại ghe phổ biến trong bối cảnh sông nước Nam Bộ.",
       ("art", "land", "Cù lao An Bình")),
    _i("coffee_pick_bmt", "activity", "coffee_pick", "Hái cà phê Buôn Ma Thuột", "Coffee picking, Buôn Ma Thuột",
       "land", "Chi Cà phê", "tính từ cuối tháng 10 đến hết tháng 1", ("art", "land", "Buôn Ma Thuột (thành phố)"),
       months=[10, 11, 12, 1]),
    _i("coffee_pick_di_linh", "activity", "coffee_pick", "Hái cà phê Di Linh", "Coffee picking, Di Linh", "land",
       "Chi Cà phê", "tính từ cuối tháng 10 đến hết tháng 1", ("art", "land", "Cao nguyên Di Linh"),
       months=[10, 11, 12, 1]),
    # --- food ------------------------------------------------------------------------------------------------------------
    _i("pho_ha_noi", "food", "dish", "Phở Hà Nội", "Phở of Hà Nội", "food", "Phở",
       "Phở thông thường được dùng để làm món điểm tâm buổi sáng", ("town", "Hà Nội"), meal="breakfast"),
    _i("pho_trang_kim", "food", "dish", "Phở Tráng Kìm", "Tráng Kìm phở", "food", "Phở",
       "là một món điểm tâm sáng quen thuộc của những người đi chợ phiên", ("town", "Hà Giang"), meal="breakfast"),
    _i("banh_cuon", "food", "dish", "Bánh cuốn Thanh Trì", "Thanh Trì rice rolls", "food", "Bánh cuốn Thanh Trì",
       "Đây là món ăn nhẹ nhàng, phổ biến trong bữa sáng hoặc bữa ăn nhẹ.", ("en", "Thanh Trì district"),
       meal="breakfast"),
    _i("banh_da_cua", "food", "dish", "Bánh đa cua Hải Phòng", "Hải Phòng crab noodle soup", "food", "Bánh đa cua",
       "là một trong những món ăn phổ biến và đặc trưng trong ẩm thực Hải Phòng", ("town", "Hải Phòng")),
    _i("cha_ca", "food", "dish", "Chả cá Lã Vọng", "Lã Vọng grilled fish", "food", "Chả cá Lã Vọng",
       "Chả cá Lã Vọng là tên của món chả cá đặc sản Hà Nội.", ("town", "Hà Nội")),
    _i("bun_bo_hue", "food", "dish", "Bún bò Huế", "Bún bò Huế", "food", "Bún bò Huế",
       "Bún bò Huế là một trong những đặc sản của thành phố Huế", ("town", "Huế")),
    _i("mi_quang", "food", "dish", "Mì Quảng", "Mì Quảng", "food", "Mì Quảng",
       "là một món ăn có nguồn gốc xuất xứ và cũng là đặc sản của Quảng Nam", ("en", "Tam Kỳ")),
    _i("cao_lau", "food", "dish", "Cao lầu Hội An", "Hội An cao lầu", "food", "Cao lầu",
       "Đây được xem là món ăn đặc sản của Hội An.", ("town", "Phố cổ Hội An")),
    _i("banh_can", "food", "dish", "Bánh căn", "Bánh căn", "food", "Bánh căn",
       "Bánh căn là một loại bánh phổ biến ở vùng Nam Trung Bộ", ("town", "Phan Rang – Tháp Chàm")),
    _i("banh_it_la_gai", "food", "dish", "Bánh ít lá gai Bình Định", "Bình Định ramie-leaf cake", "food",
       "Bánh ít lá gai", "đặc sản của tỉnh Bình Định cũ", ("en", "Bình Định province")),
    _i("banh_gai", "food", "dish", "Bánh gai Ninh Giang", "Ninh Giang ramie-leaf cake", "food", "Bánh gai",
       "bắt nguồn khu vực Đồng bằng Bắc Bộ, cụ thể là Ninh Giang, Hải Dương (cũ)", ("en", "Ninh Giang district")),
    _i("com_chay", "food", "dish", "Cơm cháy Ninh Bình", "Ninh Bình crispy rice", "food", "Cơm cháy Ninh Bình",
       "Đặc sản cơm cháy Ninh Bình nổi tiếng với quy trình lấy lớp cháy đáy nồi phơi khô rồi mới chiên giòn",
       ("town", "Ninh Bình")),
    _i("thang_co", "food", "dish", "Thắng cố Bắc Hà", "Thắng cố of Bắc Hà", "food", "Thắng cố",
       "ở xã Bản Phố, huyện Bắc Hà, tỉnh Lào Cai", ("en", "Bắc Hà district")),
    _i("banh_khot", "food", "dish", "Bánh khọt Vũng Tàu", "Vũng Tàu bánh khọt", "food", "Bánh khọt",
       "tại Vũng Tàu nói riêng, người ta coi thức quà vặt ấy như \"ẩm thực quốc dân\" vậy", ("en", "Vũng Tàu")),
    _i("com_tam", "food", "dish", "Cơm tấm Sài Gòn", "Sài Gòn broken rice", "food", "Cơm tấm",
       "Cơm tấm trước đây chủ yếu chỉ dùng cho bữa sáng", ("town", "Thành phố Hồ Chí Minh"), meal="breakfast"),
    _i("banh_trang_phoi_suong", "food", "dish", "Bánh tráng phơi sương Trảng Bàng", "Trảng Bàng dew-dried rice paper",
       "food", "Bánh tráng phơi sương", "là loại bánh tráng đặc sản ở phường Trảng Bàng", ("en", "Trảng Bàng")),
    _i("hu_tieu_my_tho", "food", "dish", "Hủ tiếu Mỹ Tho", "Mỹ Tho hủ tiếu", "food", "Hủ tiếu Mỹ Tho",
       "Hủ tiếu Mỹ Tho là loại hủ tiếu do người Mỹ Tho chế biến", ("town", "Mỹ Tho (thành phố)")),
    _i("bun_mam", "food", "dish", "Bún mắm miền Tây", "Mekong bún mắm", "food", "Bún mắm",
       "đặc biệt là các tỉnh thành Vĩnh Long và Cần Thơ", ("town", "Vĩnh Long (thành phố)")),
    _i("bun_nuoc_leo", "food", "dish", "Bún nước lèo Sóc Trăng", "Sóc Trăng bún nước lèo", "food", "Bún nước lèo",
       "đặc biệt nổi tiếng tại Sóc Trăng (nay là Cần Thơ)", ("town", "Sóc Trăng (thành phố)")),
    _i("banh_tam_bi", "food", "dish", "Bánh tằm bì Cà Mau", "Cà Mau bánh tằm bì", "food", "Bánh tằm bì",
       "phổ biến ở tỉnh miền nam như Đồng Tháp, Cà Mau", ("town", "Cà Mau (thành phố)")),
]

WEATHER: list[dict[str, Any]] = [
    dict(id="drizzle_north", kind="drizzle", vi="Mưa phùn cuối đông", en="Late-winter drizzle", months=[2, 3],
         title="Khí hậu Việt Nam",
         quote="ở miền Bắc, mưa phùn chiếm ưu thế dẫn đến nhiệt độ tăng nhẹ vào tháng 2 và tháng 3",
         region=[("Bắc Bộ", "Đó là Cao Bằng, Lạng Sơn, Bắc Giang, Bắc Kạn, Lào Cai, Yên Bái, Lai Châu, Điện Biên, Sơn La, "
                  "Hòa Bình, Phú Thọ, Hà Giang, Tuyên Quang, Thái Nguyên"),
                 ("Đồng bằng sông Hồng", "Hà Nội, Hải Phòng, Bắc Ninh, Quảng Ninh, Hưng Yên và Ninh Bình")],
         provinces=["Cao Bằng", "Lạng Sơn", "Bắc Giang", "Bắc Kạn", "Lào Cai", "Yên Bái", "Lai Châu", "Điện Biên",
                    "Sơn La", "Hòa Bình", "Phú Thọ", "Hà Giang", "Tuyên Quang", "Thái Nguyên", "Hà Nội", "Hải Phòng",
                    "Bắc Ninh", "Quảng Ninh", "Hưng Yên", "Ninh Bình"],
         note="The northern provinces named in the two quoted lists (the 14 midland and mountain provinces of 2008 and "
              "the Red River Delta's 2025 names, matched to the former provinces of the same name)."),
    dict(id="gio_lao", kind="giolao", vi="Gió Lào", en="The Lào wind (hot dry foehn)", months=[4, 5, 6, 7, 8, 9],
         title="Gió Lào",
         quote="Gió thường xuất hiện từ đầu tháng Tư đến giữa tháng Chín, thường bắt đầu thổi từ 8-9 giờ sáng cho đến "
               "chiều tối",
         region=[("Bắc Trung Bộ", "Thuận Hóa (thuộc thành phố Huế trực thuộc trung ương), Hạc Thành (thuộc tỉnh Thanh "
                  "Hóa), Trường Vinh (thuộc tỉnh Nghệ An), Thành Sen (thuộc tỉnh Hà Tĩnh) và Đồng Hới (thuộc tỉnh "
                  "Quảng Trị)")],
         provinces=["Thanh Hóa", "Nghệ An", "Hà Tĩnh", "Quảng Bình", "Quảng Trị", "Thừa Thiên Huế"],
         note="The North Central provinces of the quoted list of administrative centres (Đồng Hới: former Quảng Bình)."),
]

LEFT_OUT = [
    "Hà Giang buckwheat flowers: the downloaded articles name the Buckwheat Flower Festival but give no months; Cao Bằng's "
    "buckwheat months are quoted instead.",
    "Nồm (humid spring weather): the article was not found in Vietnamese Wikipedia.",
    "Cyclos in Huế and Hội An: no downloaded article places them there; Hà Nội's are quoted.",
    "Places whose article and Wikidata item have no coordinates (Chùa Hang, Chùa Sà Lôn, Chùa Xà Tón, Chùa Som Rong, "
    "Kênh Chợ Gạo, Tháp Bằng An, Tháp Chiên Đàn, Tháp Khương Mỹ) are left out; a few are placed at the coordinates of "
    "the article on their town (place_source says which).",
]

RULES = {
    "months": "Quoted from the source. Coffee blossom: the first two months of the quoted flowering and fruiting period "
              "(February–September) are drawn as the blossom.",
    "hours": "Quoted where the source gives them (Cái Răng, Phong Điền); otherwise typical hours, shown as typical.",
    "lunar": "A lunar date is converted to its solar date for each year of seasons.json's lunar calendar.",
    "spread": "Items at the same place are drawn on a ring of 0.7 hex radius around it (x, y); lon / lat are the "
              "source's.",
    "people": "Figures are illustrative and wear ordinary clothes; no person is labelled with an ethnic group.",
}


def _pages(src, title):
    f = RAW / SRC[src] / (("en_" if src == "en" else "") + slug(title) + ".json")
    return list(json.loads(f.read_text(encoding="utf-8"))["query"]["pages"].values())


def _page(src, title):
    p = _pages(src, title)[0]
    assert "missing" not in p, f"{title}: article missing"
    return p


def _towns():
    out = {}
    for f in sorted((RAW / SRC["food"]).glob("towns_*.json")):
        q = json.loads(f.read_text(encoding="utf-8"))["query"]
        alias = {r["to"]: r["from"] for r in q.get("redirects", []) + q.get("normalized", [])}
        for p in q["pages"].values():
            if p.get("coordinates"):
                c = p["coordinates"][0]
                for t in {p["title"], alias.get(p["title"], p["title"])}:
                    out[t] = (c["lon"], c["lat"], WP + p["title"].replace(" ", "_"))
    return out


def _wd(qid):
    for f in sorted((RAW / "wikidata_regions").glob("items_*.json")):
        e = json.loads(f.read_text(encoding="utf-8"))["entities"]
        if qid in e:
            v = e[qid]["claims"]["P625"][0]["mainsnak"]["datavalue"]["value"]
            return v["longitude"], v["latitude"], f"https://www.wikidata.org/wiki/{qid}"
    raise KeyError(qid)


def _en_town(name):
    """A town's Wikidata P625 found through its English Wikipedia article (towns_en.json, a SPARQL answer)."""
    from urllib.parse import unquote
    for b in json.loads((RAW / "wikidata_regions" / "towns_en.json").read_text(encoding="utf-8"))["results"]["bindings"]:
        if unquote(b["a"]["value"].rsplit("/", 1)[1]).replace("_", " ") == name:
            lon, lat = map(float, b["c"]["value"][6:-1].split())
            return lon, lat, b["s"]["value"].replace("http://www.wikidata.org/entity/", "https://www.wikidata.org/wiki/")
    raise KeyError(name)


def _place(spec, src, title, towns):
    if spec[0] == "wd":
        return _wd(spec[1])
    if spec[0] == "town":
        return towns[spec[1]]
    if spec[0] == "en":
        return _en_town(spec[1])
    if len(spec) == 3:
        src, title = spec[1], spec[2]
    p = _page(src, title)
    c = p["coordinates"][0]
    return c["lon"], c["lat"], WP + p["title"].replace(" ", "_")


def _cell_ok(W, cell):
    """A Vietnamese land hex, or a water hex next to one (floating markets, lagoons and bays sit on water)."""
    if cell < 0 or W.owner[cell] == -2:
        return False
    return W.owner[cell] >= 0 or any(W.owner[j] >= 0 for j in W.grid.neighbours(cell))


def _state(W, cell):
    if W.owner[cell] >= 0:
        return W.owner[cell]
    from collections import Counter
    return Counter(W.owner[j] for j in W.grid.neighbours(cell) if W.owner[j] >= 0).most_common(1)[0][0]


def _check_item(it, ncounties=None):
    assert it["cat"] in CATS and it["kind"] in KINDS[it["cat"]], it["id"]
    for k in ("source", "quote", "place_source", "license"):
        assert it.get(k), (it["id"], k)
    assert it["months"] is None or (it["months"] and set(it["months"]) <= set(range(1, 13))), it["id"]
    assert it["weekday"] is None or it["weekday"] in range(7), it["id"]
    h = it["hours"]
    assert h is None or (0 <= h[0] < h[1] <= 24), it["id"]
    assert 102 <= it["lon"] <= 110 and 8 <= it["lat"] <= 23.5, it["id"]


def _spread(items, R):
    """Items sharing a place (a town's dishes, its market and its horses) are drawn on a small ring around it so each
    stays visible and clickable; lon / lat keep the source's coordinates."""
    import math
    groups = {}
    for it in items:
        groups.setdefault((round(it["x"] / R), round(it["y"] / R)), []).append(it)
    for g in groups.values():
        for j, it in enumerate(g if len(g) > 1 else []):
            a = 2 * math.pi * j / len(g)
            it["x"], it["y"] = round(it["x"] + 0.7 * R * math.cos(a), 1), round(it["y"] + 0.7 * R * math.sin(a), 1)


def build():
    W = World()
    towns = _towns()
    seasons = load_web("seasons.json")
    assert seasons, "build ext_seasons first"
    sights = {s["id"]: s for s in seasons["sights"]}
    items, used = [], {}
    for spec in ITEMS:
        sid, cat, kind, vi, en, (src, title), quote, place, extra = spec
        extra = dict(extra)
        if "ref" in extra:  # a seasons.json sight: its fields, its quote checked against the seasons download
            s = sights[extra["ref"]]
            raw = (RAW / "wikipedia_vi_seasons").glob("*.json")
            assert any(s["quote"] in p.get("extract", "") for f in raw if f.name != "manifest.json"
                       for p in json.loads(f.read_text(encoding="utf-8"))["query"]["pages"].values()), s["id"]
            lon, lat, purl = s["lon"], s["lat"], s["place_source"]
            quote, src_url, src_title, months = s["quote"], s["source"], s["source_title"], s["months"]
        else:
            p = _page(src, title)
            assert quote in p["extract"], f"{sid}: quote not in {title}: {quote}"
            lon, lat, purl = _place(place, src, title, towns)
            src_url, src_title = (WP_EN if src == "en" else WP) + p["title"].replace(" ", "_"), p["title"]
            months = extra.pop("months", None)
        x, y = W.proj(lon, lat)
        cell = W.grid.cell_at(x, y)
        assert _cell_ok(W, cell), f"{sid}: ({lon}, {lat}) is not on or next to Vietnamese land"
        it = {"id": sid, "cat": cat, "kind": kind, "vi": vi, "en": en, "x": round(x, 1), "y": round(y, 1),
              "lon": round(lon, 5), "lat": round(lat, 5), "p": _state(W, cell), "months": months,
              "weekday": extra.pop("weekday", None), "hours": extra.pop("hours", None), "quote": quote,
              "source": src_url, "source_title": src_title, "license": "CC BY-SA 4.0", "place_source": purl}
        if "lunar" in extra:
            from .ext_seasons import lunar_to_solar, year_codes
            codes = year_codes()
            it["lunar"] = extra.pop("lunar")
            it["solar"] = {str(y): lunar_to_solar(y, *it["lunar"], codes).isoformat() for y in seasons["lunar_years"]}
        it.update(extra)
        used.setdefault(cat, set()).add("wikipedia_vi_seasons" if src is None else SRC[src])
        _check_item(it)
        items.append(it)
    ids = [i["id"] for i in items]
    assert len(ids) == len(set(ids)), "duplicate ids"
    _spread(items, W.grid.radius)

    weather, world = [], load_web("world.json")
    assert world, "build world first"
    for w in WEATHER:
        p = _page("weather", w["title"])
        assert w["quote"] in p["extract"], f"{w['id']}: quote not in {w['title']}"
        for t, q in w["region"]:  # the region's provinces, each named in the quoted list of a downloaded article
            assert q in _page("weather", t)["extract"], f"{w['id']}: region list not in {t}"
        names = {c["name"]: k for k, c in enumerate(world["counties"])}
        counties = sorted(names[n] for n in w["provinces"])
        weather.append({"id": w["id"], "kind": w["kind"], "vi": w["vi"], "en": w["en"], "months": w["months"],
                        "counties": counties, "quote": w["quote"], "source": WP + p["title"].replace(" ", "_"),
                        "source_title": p["title"], "license": "CC BY-SA 4.0", "note": w["note"]})

    doc = {"version": 1,
           "sources": {c: sorted(s) for c, s in used.items()} | {"weather": [SRC["weather"]]},
           "rules": RULES | {"left_out": LEFT_OUT}, "items": items, "weather": weather}
    from collections import Counter
    print("    " + ", ".join(f"{k} {n}" for k, n in sorted(Counter(f"{i['cat']}/{i['kind']}" for i in items).items()))
          + f"; weather {len(weather)}")
    write_web("regions.json", doc)


def check(web_dir):
    p = web_dir / "regions.json"
    if not p.exists():
        return [("NOTE", "regions.json missing")]
    d = json.loads(p.read_text())
    out = []
    for k in ("version", "sources", "rules", "items", "weather"):
        if k not in d:
            return [("FAIL", f"regions.json has no {k}")]
    w = web_dir / "world.json"
    nc = len(json.loads(w.read_text())["counties"]) if w.exists() else None
    bad = []
    for it in d["items"]:
        try:
            _check_item(it)
        except AssertionError as e:
            bad.append(str(e))
    for wx in d["weather"]:
        if nc is not None and not all(0 <= c < nc for c in wx["counties"]):
            bad.append(wx["id"])
    ids = [i["id"] for i in d["items"]]
    if len(ids) != len(set(ids)):
        bad.append("duplicate ids")
    out.append(("FAIL" if bad else "PASS", f"{len(ids)} items, {len(d['weather'])} weather entries"
                + (f"; bad: {bad[:5]}" if bad else "")))
    return out
