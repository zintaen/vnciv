"""Sources of the depth stream: provincial exports and budget revenue lenses, travel-time map speeds."""

TT38_URL = ("https://luatvietnam.vn/giao-thong/thong-tu-38-2024-tt-bgtvt-toc-do-khoang-cach-an-toan-cua-xe-may-chuyen-dung-"
            "tham-gia-giao-thong-375831-d1.html")
LAW36_URL = "https://datafiles.chinhphu.vn/cpp/files/vbpq/2026/3/55-vbhn-vpqh.pdf"

SOURCES = [
    dict(id="tt38_2024", title="Circular 38/2024/TT-BGTVT on the speed and safe distance of motor vehicles on roads",
         publisher="Ministry of Transport of Viet Nam (Bộ Giao thông vận tải); text as published by LuatVietnam",
         homepage="https://vbpl.vn/", license="Legal normative document: not protected by copyright (Law on Intellectual "
         "Property, Art. 15); the page itself is LuatVietnam's, used only to read the circular's text",
         description="Thông tư 38/2024/TT-BGTVT (15/11/2024, in force 1/1/2025): Article 6 Table 1 (maximum speeds "
         "inside populated areas), Table 2 (outside populated areas, by vehicle type) and Article 9 (expressways: "
         "maximum 120 km/h). The legal maximum speeds the travel-time map uses.",
         used_for=["Travel-time map (How far can I go): speeds"],
         files=[(TT38_URL, "tt38_2024_luatvietnam.html")]),
    dict(id="law36_2024", title="Law on Road Traffic Order and Safety (No. 36/2024/QH15), consolidated text 55/VBHN-VPQH",
         publisher="National Assembly of Viet Nam; consolidated by the Office of the National Assembly (Government portal)",
         homepage="https://vanban.chinhphu.vn/", license="Legal normative document: not protected by copyright (Law on "
         "Intellectual Property, Art. 15)",
         description="Luật Trật tự, an toàn giao thông đường bộ, Article 25(3): motorcycles (xe mô tô), mopeds and "
         "similar vehicles may not use expressways. The travel-time map's motorbike mode therefore leaves "
         "expressways out.",
         used_for=["Travel-time map (How far can I go): no expressways by motorbike"],
         files=[(LAW36_URL, "55-vbhn-vpqh.pdf")]),
    dict(id="customs_province_trade", title="Exports and imports by province/city (form 019.T/BCB-TC), December 2024 and 2025",
         publisher="Viet Nam Customs (Cục Hải quan, Ministry of Finance), IT and Customs Statistics Department",
         homepage="https://www.customs.gov.vn/", license="No licence stated; official statistics, reused with attribution",
         description="Trị giá xuất, nhập khẩu chia theo tỉnh/thành phố, tháng 12 (preliminary, USD): exports and imports of "
         "the month and of the 12 months by the province of the trading enterprise. 2025 by the 34 provinces (they add up "
         "to NSO's national export total of $475.1 billion), 2024 by the 63 former provinces.",
         used_for=["Exports lens (2025)", "Timeline series of exports (2024, 2025)"],
         files=[("https://files.customs.gov.vn/CustomsCMS/TONG_CUC/2026/1/7/2025-t12-4(vn-sb).pdf", "2025-t12-4vn-sb.pdf"),
                ("https://files.customs.gov.vn/CustomsCMS/TONG_CUC/2025/1/10/2024-t12-4(vn-sb).pdf", "2024-t12-4vn-sb.pdf")]),
    dict(id="mof_budget_estimate", title="State budget estimate 2026: local budget revenue and spending by province "
         "(Decision 4035/QĐ-BTC, table 21/CK-NSNN)",
         publisher="Ministry of Finance of Viet Nam (Bộ Tài chính), published on the Government portal",
         homepage="https://chinhphu.vn/so-lieu-ngan-sach-nha-nuoc-nam-2026-70764",
         license="No licence stated; public budget disclosure required by the State Budget Law, reused with attribution",
         description="Quyết định 4035/QĐ-BTC (4/12/2025) công bố công khai dự toán NSNN năm 2026, Biểu 21/CK-NSNN (p.15): "
         "column 1 'Tổng thu NSNN trên địa bàn' (million VND) for the 34 provinces. A scanned PDF read by OCR; the 34 "
         "values plus the 12.5 trillion VND from foreign suppliers (footnote 1) equal the printed total exactly.",
         used_for=["Budget revenue lens (2026 estimate)"],
         files=[("https://datafiles.chinhphu.vn/cpp/files/vbpq/2025/12/4035-btc.signed.pdf", "qd4035_dt2026.pdf")]),
]
