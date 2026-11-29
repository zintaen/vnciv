"""Sources of the diversity work (web/js/ext/street/mix.js, pipeline/build/ext_diversity.py): OpenStreetMap parks
(where older people exercise at dawn)."""
from .sources import overpass

OSM = dict(publisher="OpenStreetMap contributors (via Overpass API)", homepage="https://www.openstreetmap.org/",
           license="ODbL 1.0 (© OpenStreetMap contributors)")

SOURCES = [
    dict(id="osm_city_parks", title="OpenStreetMap named parks of Vietnam", **OSM,
         description="Features mapped in Vietnam as leisure=park with a name, with their centres. Coverage depends on "
         "mappers (cities are mapped far better than the countryside).",
         used_for=["Morning exercise at dawn (where the older people gather)"],
         files=[(overpass('nwr["leisure"="park"]["name"](area.vn);out center tags;', 300), "parks.json")]),
]

SOURCES += [
    dict(id="vn_vehicle_registrations", title="Registered cars and motorbikes in Vietnam (Traffic Police Department, June 2026)",
         publisher="Cục Cảnh sát giao thông (Bộ Công an), reported by Diễn đàn Doanh nghiệp (9 July 2026)",
         homepage="https://diendandoanhnghiep.vn/print/10181618.html", license="Press report of official figures (quoted, not redistributed)",
         description="Cars and motorbikes registered and in circulation at the end of June 2026: 7,134,939 cars and 84,003,180 "
         "motorbikes (and 112,163 special-purpose machines).",
         used_for=["Street life: the share of cars among motor vehicles today"],
         files=[("https://diendandoanhnghiep.vn/print/10181618.html", "diendandoanhnghiep_2026_xe-dang-ky.html")]),
    dict(id="nso_vhlss_durables", title="Vietnam Household Living Standards Survey: durable goods per 100 households",
         publisher="National Statistics Office (NSO, formerly GSO)", homepage="https://www.nso.gov.vn/",
         license="Official statistics (cited)",
         description="Cars and motorbikes per 100 households, whole country, 2004–2022 (VHLSS 2022 book table 7.3 for "
         "2010–2022; the earlier GSO table for 2004–2010).",
         used_for=["Street life: fewer cars in earlier years (the timeline's year)"],
         files=[("https://www.nso.gov.vn/wp-content/uploads/2024/04/Sach-Khao-sat-Muc-song-dan-cu_compressed.pdf", "nso_vhlss2022_book.pdf"),
                ("https://www.nso.gov.vn/wp-content/uploads/2019/03/Muc07_ddlb-1.pdf", "gso_vhlss_muc07_do-dung-lau-ben_2004-2010.pdf")]),
    dict(id="icct_2w_vietnam", title="Two-wheelers in Vietnam: baseline analysis 2019 and 2020 (ICCT working paper 2022-08)",
         publisher="International Council on Clean Transportation (ICCT)", homepage="https://theicct.org/",
         license="© ICCT 2022 (cited)",
         description="Two-wheeler sales shares by type in 2020: manual motorcycles (mostly underbones) 45.1%, automatic "
         "(mostly scooters) 45.9%, electric mopeds and motorcycles 8.3%.",
         used_for=["Street life: scooters vs underbone motorbikes"],
         files=[("https://theicct.org/wp-content/uploads/2022/02/2w-vietnam-baseline-analysis-2019-and-2020.pdf",
                 "icct_2022_2w-vietnam-baseline-2019-2020.pdf")]),
    dict(id="icct_e2w_vietnam", title="Electric two-wheeler market growth in Vietnam (ICCT, November 2022)",
         publisher="International Council on Clean Transportation (ICCT)", homepage="https://theicct.org/",
         license="© ICCT 2022 (cited)",
         description="Electric two-wheelers' share of two-wheeler sales: 2.9% (2018), 5.4% (2019), 8.5% (2020), 10% (2021).",
         used_for=["Street life: electric scooters by year"],
         files=[("https://theicct.org/wp-content/uploads/2022/10/asia-pacific-lvs-NDC-TIA-E2W-mkt-growth-Vietnam-nov22.pdf",
                 "icct_2022_e2w-market-growth-vietnam.pdf")]),
    dict(id="e2w_share_press", title="Electric two-wheelers' share of sales in Vietnam, 2024–2026 (press)",
         publisher="Znews (29 April 2026, citing Nikkei) and VOV (29 August 2026, citing MotorcyclesData)",
         homepage="https://vov.vn/o-to-xe-may/xe-may-dien-chiem-gan-28-doanh-so-thi-truong-viet-phan-chia-lai-thi-phan-post1327209.vov",
         license="Press reports (cited)",
         description="Electric share of two-wheeler sales: 10% (2024) and 22% (2025) per Znews/Nikkei; 27.7% in January–July "
         "2026 per VOV/MotorcyclesData.",
         used_for=["Street life: electric scooters by year"],
         files=[("https://znews.vn/honda-dang-tut-hau-o-viet-nam-post1647464.html", "znews_honda-tut-hau_ev-share.html"),
                ("https://vov.vn/o-to-xe-may/xe-may-dien-chiem-gan-28-doanh-so-thi-truong-viet-phan-chia-lai-thi-phan-post1327209.vov",
                 "vov_xe-may-dien-28pct.html")]),
    dict(id="jetro_vn_car_bodytypes", title="New car sales in Vietnam by body type, 2019–2024 (JETRO from VAMA data)",
         publisher="JETRO Hanoi (23 June 2025), from Vietnam Automobile Manufacturers' Association (VAMA) data",
         homepage="https://www.jetro.go.jp/biz/areareports/2025/20b72454c10b9a38.html", license="JETRO terms of use (cited)",
         description="VAMA members' 2024 sales by body type: SUV 83,002, MPV 52,723, sedan 47,521, crossover 28,923, pickup "
         "23,163 (excludes non-members such as Hyundai Thành Công and VinFast; hatchbacks are not split out).",
         used_for=["Street life: the mix of car body types"],
         files=[("https://www.jetro.go.jp/biz/areareports/2025/20b72454c10b9a38.html", "jetro_2025_vn-auto-2024-bodytype.html")]),
    dict(id="hcmc_school_hours", title="School hours in Ho Chi Minh City, school year 2025–2026",
         publisher="Sở GD&ĐT TP.HCM, reported by VOH (12 September 2025)",
         homepage="https://voh.com.vn/giao-duc/tphcm-chinh-thuc-quyet-dinh-khong-tan-hoc-truoc-16-gio-618116.html",
         license="Press report of an official decision (cited)",
         description="Gates open at 6:30; the morning starts between 7:00 and 8:00 and ends no earlier than 10:30; the "
         "afternoon ends between 16:00 and 17:00 (never before 16:00).",
         used_for=["Tiny people: school children on the way at school times"],
         files=[("https://voh.com.vn/giao-duc/tphcm-chinh-thuc-quyet-dinh-khong-tan-hoc-truoc-16-gio-618116.html",
                 "voh_hcmc-khong-tan-hoc-truoc-16h.html")]),
]
