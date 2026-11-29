"""Sources for the communes stream: the 3,321 communes and wards of the two-tier local government (from 1 July 2025)."""

import re

VPD = "https://raw.githubusercontent.com/ThangLeQuoc/vietnamese-provinces-database/v5.2.0/json/"

SOURCES = [
    dict(id="vn_wards_gis", title="Vietnamese Provinces Database v5.2.0: wards GIS (GeoJSON)",
         publisher="Thang Le Quoc (GitHub), from the Vietnam Administrative Units Reference Map (sapnhap.bando.com.vn, "
                   "Vietnam Natural Resources, Environment and Cartography Publishing House) and the NSO/GSO unit codes",
         homepage="https://github.com/ThangLeQuoc/vietnamese-provinces-database", license="MIT (Copyright (c) 2021 Thang Le Quoc)",
         description="Boundaries, names, kinds and official codes of the 34 provinces and 3,321 communes, wards and "
                     "special zones of the two-tier local government that took effect on 1 July 2025, as updated to "
                     "Resolution 388/NQ-UBTVQH16 (September 2026: twelve Bắc Ninh communes became wards; the count of "
                     "units is unchanged). Geometry derived from the official reference map at sapnhap.bando.com.vn.",
         used_for=["Communes & wards layer", "Search"],
         files=[(VPD + "vn_provinces_wards_geojson.zip", "vn_provinces_wards_geojson.zip"),
                (VPD + "full_json_generated_data_vn_units.json", "full_json_generated_data_vn_units.json")]),
    dict(id="hdx_cod_ab_vnm", title="Viet Nam - Subnational Administrative Boundaries (COD-AB, v02)",
         publisher="OCHA / Humanitarian Data Exchange", homepage="https://data.humdata.org/dataset/cod-ab-vnm",
         license="CC BY-IGO",
         description="The 34 provinces of 2025 (admin level 1, valid from 2025-09-25), sourced from the Government "
                     "of Viet Nam: the map's province outlines, coast and land/water mask. It has no commune level.",
         used_for=["Land vs. water", "Province borders", "Province outline check"],
         files=[("https://data.humdata.org/dataset/3cb544a9-9d04-4f54-94e2-93230efd8ceb/resource/"
                 "cb274bdf-f332-48bd-bfcc-d6fe3a5e4334/download/vnm_admin_boundaries.shp.zip", "vnm_admin_boundaries.shp.zip")]),
    dict(id="vtc_communes_2025", title="Ủy ban Thường vụ Quốc hội quyết định cả nước còn 3.321 xã, phường, đặc khu",
         publisher="VTC News (16 June 2025), summarising the 34 resolutions of the National Assembly Standing Committee",
         homepage="https://vtcnews.vn/uy-ban-thuong-vu-quoc-hoi-quyet-dinh-ca-nuoc-con-3-321-xa-phuong-dac-khu-ar949200.html",
         license="© VTC News; only the published counts (facts) are used",
         description="The official number of communes, wards and special zones of each of the 34 provinces as decided "
                     "in June 2025 (3,321 = 2,621 communes + 687 wards + 13 special zones); used to check the boundary file.",
         used_for=["Commune count check"],
         files=[("https://vtcnews.vn/uy-ban-thuong-vu-quoc-hoi-quyet-dinh-ca-nuoc-con-3-321-xa-phuong-dac-khu-ar949200.html",
                 "vtc_3321.html")]),
]

# The 34 resolutions of 16 June 2025 (1654–1687/NQ-UBTVQH15), one per province, as published in full on the Government
# portal (the signed PDFs at vanban.chinhphu.vn are scans without text); and Resolution 202/2025/QH15 (provinces).
XDCS = "https://xaydungchinhsach.chinhphu.vn/"
NQ_2025 = [
    "toan-van-nghi-quyet-so-1654-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-an-giang-nam-2025-119250616191813652.htm",
    "toan-van-nghi-quyet-so-1655-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-ca-mau-nam-2025-11925061619471695.htm",
    "toan-van-nghi-quyet-so-1656-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-thanh-pho-ha-noi-nam-2025-119250616192433872.htm",
    "nghi-quyet-1657-nq-ubtvqh15-ve-viec-sap-xep-cac-don-vi-hanh-chinh-cap-xa-cua-tinh-cao-bang-nam-2025-119250616223837133.htm",
    "toan-van-nghi-quyet-so-1658-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-bac-ninh-nam-2025-119250616193651987.htm",
    "toan-van-nghi-quyet-so-1659-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-thanh-pho-da-nang-nam-2025-119250616202714604.htm",
    "toan-van-nghi-quyet-so-1660-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-dak-lak-nam-2025-119250616215112462.htm",
    "toan-van-nghi-quyet-so-1661-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-dien-bien-nam-2025-11925061622024061.htm",
    "toan-van-nghi-quyet-so-1662-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-dong-nai-nam-2025-119250616200044446.htm",
    "toan-van-nghi-quyet-so-1663-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-dong-thap-nam-2025-119250616203652359.htm",
    "toan-van-nghi-quyet-so-1664-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-gia-lai-nam-2025-119250616194200895.htm",
    "toan-van-nghi-quyet-so-1665-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-ha-tinh-nam-2025-119250616192817992.htm",
    "toan-van-nghi-quyet-so-1666-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-hung-yen-nam-2025-119250616195158879.htm",
    "toan-van-nghi-quyet-so-1667-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-khanh-hoa-nam-2025-119250616200424907.htm",
    "toan-van-nghi-quyet-so-1668-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-thanh-pho-can-tho-nam-2025-119250616191340674.htm",
    "toan-van-nghi-quyet-so-1669-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-thanh-pho-hai-phong-nam-2025-119250616193209667.htm",
    "toan-van-nghi-quyet-so-1670-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-lai-chau-nam-2025-119250616215807976.htm",
    "toan-van-nghi-quyet-so-1671-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-lam-dong-nam-2025-119250616201715664.htm",
    "toan-van-nghi-quyet-so-1672-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-lang-son-nam-2025-119250616214533435.htm",
    "toan-van-nghi-quyet-so-1673-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-lao-cai-nam-2025-119250616214156071.htm",
    "toan-van-nghi-quyet-so-1674-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-ninh-binh-nam-2025-119250616203223135.htm",
    "toan-van-nghi-quyet-so-1675-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-thanh-pho-hue-nam-2025-119250616195617897.htm",
    "toan-van-nghi-quyet-so-1676-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-phu-tho-nam-2025-119250616204317326.htm",
    "toan-van-nghi-quyet-so-1677-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-quang-ngai-nam-2025-119250616205046842.htm",
    "toan-van-nghi-quyet-so-1678-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-nghe-an-nam-2025-119250616202221533.htm",
    "toan-van-nghi-quyet-1679-nq-ubtvqh15-sap-xep-cac-don-vi-hanh-chinh-cap-xa-cua-tinh-quang-ninh-nam-2025-119250616230259772.htm",
    "toan-van-nghi-quyet-so-1680-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-quang-tri-nam-2025-119250616205443422.htm",
    "toan-van-nghi-quyet-so-1681-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-son-la-nam-2025-119250616213654219.htm",
    "toan-van-nghi-quyet-so-1682-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-tay-ninh-nam-2025-119250616210257367.htm",
    "toan-van-nghi-quyet-so-1683-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-thai-nguyen-nam-2025-119250616205855207.htm",
    "toan-van-nghi-quyet-so-1684-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-tuyen-quang-nam-2025-119250616211706973.htm",
    "toan-van-nghi-quyet-so-1685-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-thanh-pho-ho-chi-minh-nam-2025-119250616211341304.htm",
    "toan-van-nghi-quyet-so-1686-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-thanh-hoa-nam-2025-119250616210727025.htm",
    "toan-van-nghi-quyet-so-1687-nq-ubtvqh15-sap-xep-cac-dvhc-cap-xa-cua-tinh-vinh-long-nam-2025-11925061621323394.htm",
]

SOURCES.append(
    dict(id="nq_communes_2025", title="Resolutions 1654–1687/NQ-UBTVQH15 (communes, 2025) and 202/2025/QH15 (provinces): full texts",
         publisher="National Assembly Standing Committee and National Assembly; full texts as published by the Government "
                   "portal (xaydungchinhsach.chinhphu.vn)",
         homepage=XDCS + "toan-van-34-nghi-quyet-cua-ubtvqh-ve-sap-xep-cac-don-vi-hanh-chinh-cap-xa-119250616215143373.htm",
         license="Official state documents (not subject to copyright, Law on IP Art. 15); cited with attribution",
         description="Article 1 of each resolution forms every new commune, ward and special zone of a province 'from the "
                     "whole / part of the natural area and population of' named former units; Resolution 202/2025/QH15 "
                     "forms the 34 provinces. Used to check the names, types and former units of the 3,321 units "
                     "(pipeline/build/ext_former.py, web/data/former.json).",
         used_for=["Merger accuracy check"],
         files=[(XDCS + p, re.search(r"(\d{3,4})-(?:2025-qh15|nq)", p).group(1) + ".html") for p in NQ_2025]
               # the portal's 202/2025/QH15 page shows the text as an image; this page quotes its Article 1 clauses
               + [(XDCS + "chi-tiet-34-don-vi-hanh-chinh-cap-tinh-tu-12-6-2025-119250612141845533.htm", "202.html")]))
