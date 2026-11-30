"""Phase V sources: published schedules, operating hours and headways for trains, metros, cable cars and island ferries,
domestic flight frequency figures, and the VHLSS regional vehicle ownership (pipeline/build/ext_transit.py →
web/data/transit.json, web/data/vehmix.json). Station, line and route geometry come from OpenStreetMap (h3_osm_vietnam,
already registered) and travel.json. None of these pages states an open licence: facts (times, counts) are cited, no
page is redistributed. Phu Quoc Express publishes its timetables as images: the *.txt next to each image is a hand
transcription checked against the image (2026-11-29)."""
from __future__ import annotations

PRESS = "Press report (cited; facts only, not redistributed)"
OPERATOR = "Operator's published page (cited; facts only, not redistributed)"
VT = "https://www.vietnamtourism.com/vi/transport/"
SPL = "https://sunparadiseland.com/"
PQE = "https://phuquocexpress.com/"

DSVN = "https://giotaugiave.dsvn.vn/"
# the North–South line's (maTuyen 1) trains: option 1 = Thống Nhất, 2 / 3 = local trains of the north / south;
# chieu 1 = southbound (odd train numbers), 0 = northbound. One sample day of the 17.8–30.12.2026
# timetable and one Tết 2027 day (the TN trains run only at Tết).
DSVN_LISTS = [(o, c, "2026-12-15") for o in (1, 2, 3) for c in (1, 0)] + [(1, c, "2027-02-01") for c in (1, 0)]
# paTau (the timetable's run id, from those lists) → day: every SE train, TN3–TN6 at Tết, one run of each local service
DSVN_RUNS = {p: "2026-12-15" for p in (9071, 9175, 9177, 9178, 9179, 9183, 9188, 9189, 9190, 9191, 9192, 9193, 9196, 9199,
                                       9200, 9207, 9208, 9213, 9214, 9294, 9300, 9301, 9309, 9311, 9312, 9315, 9316, 9334,
                                       9581)} | {p: "2027-02-01" for p in (9359, 9361, 9366, 9368)}

SOURCES = [
    dict(id="transit_dsvn", title="Vietnam Railways timetable (giotaugiave.dsvn.vn): North–South line, station by station",
         publisher="Đường sắt Việt Nam (Vietnam Railways), Trung tâm Công nghệ thông tin", homepage=DSVN, license=OPERATOR,
         description="The public timetable look-up's read-only JSON (the requests its own page makes): the trains of the "
         "Hà Nội – Sài Gòn line on 15 Dec 2026 and 1 Feb 2027 (api/mactaus) and each run's stations with their km from the "
         "train's origin, arrival and departure (api/giotaus). The site states \"© 2026 Đường sắt Việt Nam. All rights "
         "reserved.\" and no data licence: the times are cited as facts, the responses are not redistributed. Fetched "
         "with a few spaced requests and the pipeline's User-Agent; no login, booking or fare endpoints.",
         used_for=["transit.json rail: SE and TN trains' times and km at every station",
                   "travel.json: the role-play's direct train legs (Hà Nội – Đà Nẵng and the other through services)"],
         files=[(DSVN + f"api/mactaus?ngayDi={d}&maTuyen=1&chieu={c}&option={o}", f"mactaus_option{o}_chieu{c}_{d}.json")
                for o, c, d in DSVN_LISTS]
         + [(DSVN + f"api/giotaus?paTau={p}&fromKm=0&toKm=1726&ngayDi={d}", f"giotaus_{p}_{d}.json")
            for p, d in DSVN_RUNS.items()]),
    dict(id="transit_rail_timetable", title="North–South railway: SE train times, 17 Aug – 30 Dec 2026",
         publisher="Báo Văn hoá and SGGP (Vietnam Railways' departures and periods); vietnamtourism.com route pages (station "
         "times, stated to be from Vietnam Railways' giotaugiave.dsvn.vn timetable, checked 23 Nov 2026); seat61.com",
         homepage="https://giotaugiave.dsvn.vn/", license=PRESS,
         description="Terminal departures of SE1–SE10 for 17.8–30.12.2026 (Báo Văn hoá), the trains running at Tết 2027 "
         "(SGGP), and departure / arrival times of SE1–SE8 at Hà Nội, Ninh Bình, Đồng Hới, Huế, Đà Nẵng, Nha Trang and Sài "
         "Gòn with each station's route distance from Hà Nội (vietnamtourism.com, a private travel site citing the official "
         "timetable). seat61 is kept for its station list only (its times are an older timetable).",
         used_for=["transit.json rail: the timetable period, the trains running at Tết 2027 and a check of the terminal departures"],
         files=[("https://baovanhoa.vn/doi-song/mo-ban-ve-tau-giai-doan-sau-he-voi-nhieu-uu-dai-hap-dan-242898.html", "baovanhoa_242898.html"),
                ("https://www.sggp.org.vn/ga-sai-gon-mo-ban-300000-ve-tau-tet-dinh-mui-2027-post870259.html", "sggp_870259.html"),
                (VT + "hanoi-ho-chi-minh-city", "vietnamtourism_hn_hcm.html")]
         + [(VT + s, f"vietnamtourism_{s}.html") for s in ("hanoi-ninh-binh", "ninh-binh-da-nang", "hanoi-dong-hoi", "hanoi-hue",
                                                         "hanoi-da-nang", "hanoi-nha-trang", "da-nang-dong-hoi", "da-nang-hue",
                                                         "da-nang-nha-trang", "ho-chi-minh-city-da-nang", "ho-chi-minh-city-nha-trang")]
         + [("https://www.seat61.com/Vietnam.htm", "seat61_vietnam.html")]),
    dict(id="transit_metro_hn2a", title="Hanoi Metro timetable from 9 Feb 2026 (Line 2A Cát Linh – Hà Đông and Line 3.1)",
         publisher="Viet Nam News; Nhân Dân (announcement of Hanoi Metro)", homepage="https://vietnamnews.vn/", license=PRESS,
         description="Operating hours 5:30–22:00 daily; weekday headways 6 min (6:30–9:00, 16:30–19:30), 10 min (5:30–6:00, "
         "9:00–16:30), 15 min (19:30–22:00); weekends and holidays 10 min all day, on both Line 2A and Line 3.1.",
         used_for=["transit.json metro: Hanoi lines 2A and 3 hours and headways"],
         files=[("https://vietnamnews.vn/society/1765514/hanoi-metro-adjusts-peak-hours-train-schedules-on-two-urban-railway-lines.html", "vietnamnews_1765514.html"),
                ("https://nhandan.vn/ocop/ha-noi-metro-ap-dung-bieu-do-chay-tau-moi-trong-gio-cao-diem-post942069.html", "nhandan_942069.html")]),
    dict(id="transit_metro_hn3", title="Hanoi Line 3 Nhổn – Ga Hà Nội: open section and underground works (May 2026)",
         publisher="Tiền Phong", homepage="https://tienphong.vn/", license=PRESS,
         description="12.5 km, 8 elevated and 4 underground stations; the elevated Nhổn – Cầu Giấy section (8.5 km) in "
         "commercial service since 8 Aug 2024; the underground section planned for December 2027.",
         used_for=["transit.json metro: Line 3 status"],
         files=[("https://tienphong.vn/bi-thu-ha-noi-yeu-cau-tuyen-metro-ngam-dau-tien-cua-thu-do-hoan-thanh-cuoi-nam-2027-post1842009.tpo", "tienphong_1842009.html")]),
    dict(id="transit_metro_hcm1", title="Ho Chi Minh City Metro Line 1 timetable for 2026 (from 2 Jan 2026)",
         publisher="VOH (announcement of HURC1)", homepage="https://voh.com.vn/", license=PRESS,
         description="Mon–Thu 05:00–22:00, 246 trips a day, peak headway 6–8 min; Friday to 23:00, 254 trips; Sat–Sun "
         "05:00–23:00, 250 trips, peak 7–8 min, otherwise 10 min.",
         used_for=["transit.json metro: HCMC Line 1 hours and headways"],
         files=[("https://voh.com.vn/giao-thong/tphcm-mien-phi-cho-hanh-khach-di-metro-vao-ngay-tet-duong-lich-641965.html", "voh_641965.html")]),
    dict(id="transit_cable_fansipan", title="Fansipan cable car: 2026 operating hours, length and ride time",
         publisher="Sun World (sunworld.vn) and Sun Paradise Land (Sun Group's brand)", homepage="https://sunworld.vn/vi/fansipan",
         license=OPERATOR,
         description="Boarding up 08:00–14:30 Mon–Thu, 08:00–15:30 Fri, 07:30–15:30 Sat, 07:30–14:30 Sun; last return 16:00 "
         "or 17:00; about 6,292.5 m, about 15–20 minutes.",
         used_for=["transit.json cable: Fansipan"],
         files=[("https://sunworld.vn/vi/fansipan", "sunworld_fansipan.html"),
                (SPL + "SunParadiseLandSaPa/tin-tuc/gio-van-hanh-cap-treo-fansipan-2026-va-lich-tham-quan-1-ngay-25767", "spl_gio_van_hanh_2026.html"),
                (SPL + "SunParadiseLandSaPa/tin-tuc/cap-treo-fansipan-dai-bao-nhieu-tim-hieu-truoc-khi-chinh-phuc-28091", "spl_dai_bao_nhieu.html")]),
    dict(id="transit_cable_bana", title="Bà Nà Hills cable cars: 2026 summer festival schedule",
         publisher="Sun Paradise Land (Sun Group's brand)", homepage=SPL, license=OPERATOR,
         description="10 Apr – 31 Aug 2026: continuous service 08:00–17:00, extra runs up and down at 18:00, 19:00, 20:00 and "
         "21:00, last run down 22:00.", used_for=["transit.json cable: Bà Nà"],
         files=[(SPL + "SunParadiseLandDaNang/tin-tuc/cap-nhat-lich-cap-treo-buoi-toi-ba-na-2026-trai-nghiem-dinh-nui-chua-ve-dem-23206", "spl_lich_cap_treo_2026.html")]),
    dict(id="transit_cable_honthom", title="Hòn Thơm cable car (Phú Quốc): hours, length, cabin size, ride time",
         publisher="Sun World (sunworld.vn) and Sun Paradise Land (Sun Group's brand)", homepage="https://sunworld.vn/vi/hon-thom",
         license=OPERATOR,
         description="Official page on 29 Nov 2026: closes 17:00; Sun Paradise Land (Aug 2026): from about 09:30, last run "
         "about 17:30; 7,899.9 m; up to 30 passengers a cabin; about 15 minutes.",
         used_for=["transit.json cable: Hòn Thơm"],
         files=[("https://sunworld.vn/vi/hon-thom", "sunworld_honthom.html"),
                (SPL + "SunParadiseLandPhuQuoc/tin-tuc/cap-nhat-gio-mo-cua-sun-world-hon-thom-moi-nhat-du-khach-26997", "spl_gio_mo_cua.html"),
                (SPL + "SunParadiseLandPhuQuoc/tin-tuc/thoi-gian-di-chuyen-cap-treo-hon-thom-bao-lau-cap-nhat-moi-nhat-24415", "spl_thoi_gian_di_chuyen.html")]),
    dict(id="transit_ferry_phuquoc", title="Phu Quoc Express: Rạch Giá – Phú Quốc and Hà Tiên – Phú Quốc, November 2026",
         publisher="Phu Quoc Express (operator)", homepage=PQE, license=OPERATOR,
         description="Daily departures for November 2026 from the operator's timetable images (transcribed).",
         used_for=["transit.json ferry: Phú Quốc routes"],
         files=[(PQE + "lich-tau-tuyen-rach-gia-phu-quoc", "pqe_lich-tau-tuyen-rach-gia-phu-quoc.html"),
                (PQE + "lich-tau-tuyen-ha-tien-phu-quoc-2024", "pqe_lich-tau-tuyen-ha-tien-phu-quoc-2024.html"),
                (PQE + "wp-content/uploads/2026/10/lich-tau-tuyen-rach-gia-phu-quoc-thang-11-2026.png.webp", "pqe_img_rach-gia-phu-quoc_2026-11.webp"),
                (PQE + "wp-content/uploads/2026/10/lich-tau-tuyen-ha-tien-phu-quoc-thang-11-2026.png.webp", "pqe_img_ha-tien-phu-quoc_2026-11.webp")]),
    dict(id="transit_ferry_trande_condao", title="Phu Quoc Express: Trần Đề – Côn Đảo, November 2026",
         publisher="Phu Quoc Express (operator)", homepage=PQE, license=OPERATOR,
         description="Weekly sailings in November 2026 (Saturdays out, Sundays back) from the operator's image (transcribed); "
         "daily service announced from 7 Feb 2027.", used_for=["transit.json ferry: Trần Đề – Côn Đảo"],
         files=[(PQE + "lich-tau-tuyen-tran-de-con-dao", "pqe_lich-tau-tuyen-tran-de-con-dao.html"),
                (PQE + "wp-content/uploads/2026/10/lich-tau-tuyen-tran-de-con-dao-thang-11-2026.png.webp", "pqe_img_tran-de-con-dao_2026-11.webp")]),
    dict(id="transit_ferry_vungtau_condao", title="Vũng Tàu – Côn Đảo fast ferry from 13 Feb 2027 (notice 119/2026/TB-PQE)",
         publisher="Phu Quoc Express (operator); Tuổi Trẻ and Saigon Times (summer 2026)", homepage=PQE, license=OPERATOR,
         description="07:30 Vũng Tàu → Côn Đảo on Tue, Thu, Sat; 13:00 back on Wed, Fri, Sun (from 13 Feb 2027); the same "
         "times ran 15 Apr – 15 Jun 2026.", used_for=["transit.json ferry: Vũng Tàu – Côn Đảo"],
         files=[(PQE + "lich-tau-tuyen-vung-tau-con-dao-2024", "pqe_lich-tau-tuyen-vung-tau-con-dao-2024.html"),
                ("https://tuoitre.vn/tau-cao-toc-tuyen-vung-tau-con-dao-giam-gia-ve-tang-chuyen-len-gap-doi-20260317155219782.htm", "tuoitre_20260317.html"),
                ("https://thesaigontimes.vn/saigontimes/tau-cao-toc-vung-tau-con-dao-tang-gap-doi-so-chuyen/", "saigontimes.html")]),
    dict(id="transit_ferry_hcm_condao", title="TP.HCM – Côn Đảo fast ferry launch (March 2025)", publisher="VOV; Nhân Dân",
         homepage="https://vov.vn/", license=PRESS,
         description="One sailing a day from the Saigon port (District 4) at 07:00, back from Côn Đảo at 11:30, about 5 h 45 "
         "min, from 29 Mar 2025 (no later timetable found).", used_for=["transit.json ferry: TP.HCM – Côn Đảo (2025)"],
         files=[("https://vov.vn/xa-hoi/chinh-thuc-cong-bo-tuyen-tau-cao-toc-tphcm-con-dao-post1162800.vov", "vov.html"),
                ("https://nhandan.vn/thanh-pho-ho-chi-minh-di-con-dao-bang-tau-cao-toc-hon-4-gio-dong-ho-post809062.html", "nhandan.html")]),
    dict(id="transit_ferry_dongbai_caivieng", title="Đồng Bài – Cái Viềng vehicle ferry to Cát Bà (March 2024)", publisher="VOV",
         homepage="https://vov.vn/", license=PRESS,
         description="23 crossings each way a day, first 05:00, last 18:30, about 15 minutes.",
         used_for=["transit.json ferry: Cát Bà vehicle ferry"],
         files=[("https://vov.vn/xa-hoi/hai-phong-co-ben-pha-moi-ra-dao-cat-ba-ky-vong-giam-un-tac-vao-mua-du-lich-post1079997.vov", "vov.html")]),
    dict(id="transit_ferry_lyson", title="Sa Kỳ – Lý Sơn: Phu Quoc Express suspension; high-season trips (June 2026)",
         publisher="Phu Quoc Express (operator); Viet Nam News", homepage=PQE, license=OPERATOR,
         description="Phu Quoc Express's Sa Kỳ – Lý Sơn boat stopped for maintenance from 15 Sep 2026; 30 boat trips a day in "
         "the 2026 high season, 35–40 minutes on the new boat (Viet Nam News).", used_for=["transit.json ferry: Lý Sơn"],
         files=[(PQE + "lich-tau-tuyen-sa-ky-ly-son", "pqe_lich-tau-tuyen-sa-ky-ly-son.html"),
                ("https://vietnamnews.vn/life-style/1782501/ly-son-islands-add-more-boat-trips-in-high-tourism-season.html", "vns_more_trips.html")]),
    dict(id="transit_air_freq", title="Domestic flights: Hà Nội – TP.HCM holiday figures (Civil Aviation Authority via press)",
         publisher="Hà Tĩnh provincial portal (citing the Civil Aviation Authority of Vietnam); Doanh nghiệp Hội nhập (OAG, CAAV)",
         homepage="https://hatinh.gov.vn/", license=PRESS,
         description="More than 1,200 flights planned on Hà Nội – TP.HCM over 30 Apr – 4 May 2025 and an average of 685 domestic "
         "flights a day; 949,246 seats offered on the route in August 2024. No official everyday frequency was found.",
         used_for=["transit.json air: the only route frequency (a holiday peak)"],
         files=[("https://hatinh.gov.vn/vi/bai-viet/tp-hcm-la-diem-den-hang-khong-soi-dong-nhat-dip-304", "hatinh_gov_30_4.html"),
                ("https://doanhnghiephoinhap.vn/3-duong-bay-cua-viet-nam-thuoc-top-ban-ron-nhat-dong-nam-a-80734.html", "dnhn_top_dong_nam_a.html")]),
    dict(id="transit_vhlss", title="VHLSS 2022: cars and motorbikes per 100 households by urban/rural and region; provinces by region",
         publisher="National Statistics Office (NSO, formerly GSO)", homepage="https://www.nso.gov.vn/",
         license="Official statistics (cited)",
         description="Table 7.3 (book pages 481–485): cars and motorbikes per 100 households, 2010–2022, whole country, urban, "
         "rural and the six regions; table 1.10 (pages 105–108) lists the 63 former provinces under their region.",
         used_for=["vehmix.json: regional ownership figures and the province → region table"],
         files=[("https://www.nso.gov.vn/wp-content/uploads/2024/04/Sach-Khao-sat-Muc-song-dan-cu_compressed.pdf",
                 "vhlss2022_p105-108_regions_p481-485_durables.txt")]),
]
