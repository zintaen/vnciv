"""wildlife.json: the wildlife & migration layer (phase W, ext/wildlife: "Động vật hoang dã / Wildlife").

* places: protected areas (national parks, Ramsar sites, a biosphere reserve, nature reserves; marine parts included)
  at the atlas's own point for them (wonders.json: national parks at their Wikidata coordinates, or just inside their outline) or their Wikidata
  coordinates (P625), Tiền Hải at its OpenStreetMap outline's point (poi.json);
* species: flagship and regional species, named from Wikidata (CC0), with the global IUCN Red List category from the
  GBIF species API; each species–place link is a sentence quoted word for word from a Wikipedia article or a news page
  that interviews the park (the build checks the quote is in the downloaded text), or, for species that are not
  sensitive, GBIF occurrence records (CC0 / CC BY datasets only) inside the place's circle;
* seasons and migrations: months quoted from a source (Xuân Thủy's winter migrants, Tràm Chim's sarus cranes, Côn Đảo's
  nesting turtles), the Mekong flood months of living.json (cá linh), or, at the flyway stopovers without a quoted
  season, the months that hold most GBIF shorebird records there (rule text in the file);
* sensitive species (IUCN Critically Endangered or Endangered): never placed from GBIF records and never at a point
  finer than the protected area's reference point; the ones that are not on view at a public site (saola, Tonkin
  snub-nosed monkey) only at the level of the provinces their source names (GBIF's guidance on sensitive species data,
  Chapman 2020). No occurrence coordinate is written to the file at all.
"""
from __future__ import annotations

import datetime as dt
import html as htmllib
import json
import math
import re
import time
import urllib.parse

from ..fetch import RAW, download, manifest
from ..sources_wildlife import NEWS, wiki_file
from ..store import load_web, write_web
from .common import OUTSIDE_MAX_M, World

GB = "https://api.gbif.org/v1/"
LIC = "&license=CC0_1_0&license=CC_BY_4_0&occurrenceStatus=PRESENT"
SENSITIVE_IUCN = {"CR", "EN"}
GBIF_MIN = 3  # GBIF records inside the circle needed for a GBIF-only link
SHOREBIRDS = ["Scolopacidae", "Charadriidae"]
# eBird data are not used (licence): the eBird Observation Dataset's records are subtracted from every count and month
EXCLUDE_DATASETS = {"4fa7b334-ce0d-4e88-aaae-2e0c138d049e": "EOD – eBird Observation Dataset"}

# --- places -------------------------------------------------------------------------------------------------------------
# kind: national_park | ramsar | biosphere | nature_reserve | marine (the main reason it is on this map); habitat for the
# card. pos: "wonders" (the atlas's national-park point), "wd" (Wikidata P625, the first coordinate on land) or
# ("poi", name). r_km: the GBIF circle when Wikidata / wonders.json give no area (a rough reach of the place).
SITES = [
    dict(id="xuan_thuy", wd="Q1583627", vi="Vườn quốc gia Xuân Thủy", en="Xuân Thủy National Park", kind="ramsar", pos="wonders",
         habitat="estuary"),
    dict(id="tien_hai", wd=None, vi="Khu bảo tồn thiên nhiên đất ngập nước Tiền Hải", en="Tiền Hải Wetland Nature Reserve",
         kind="nature_reserve", pos=("poi", "Khu bảo tồn thiên nhiên đất ngập nước Tiền Hải"), habitat="estuary"),
    dict(id="can_gio", wd="Q5029050", vi="Khu dự trữ sinh quyển rừng ngập mặn Cần Giờ", en="Cần Giờ Mangrove Biosphere Reserve",
         kind="biosphere", pos="wd", r_km=14, habitat="mangrove"),
    dict(id="tram_chim", wd="Q586985", vi="Vườn quốc gia Tràm Chim", en="Tràm Chim National Park", kind="ramsar", pos="wonders",
         habitat="wetland"),
    dict(id="con_dao", wd="Q1258339", vi="Vườn quốc gia Côn Đảo", en="Côn Đảo National Park", kind="marine", pos="wonders",
         habitat="sea"),
    dict(id="van_long", wd="Q105723502", vi="Khu bảo tồn thiên nhiên đất ngập nước Vân Long", en="Vân Long Wetland Nature Reserve",
         kind="nature_reserve", pos="wd", r_km=4, habitat="karst"),
    dict(id="son_tra", wd="Q7560606", vi="Bán đảo Sơn Trà", en="Sơn Trà Peninsula", kind="nature_reserve", pos="wd", r_km=4,
         habitat="forest"),
    dict(id="cat_ba", wd="Q1537215", vi="Vườn quốc gia Cát Bà", en="Cát Bà National Park", kind="national_park", pos="wd",
         habitat="karst"),
    dict(id="yok_don", wd="Q286546", vi="Vườn quốc gia Yok Đôn", en="Yok Đôn National Park", kind="national_park", pos="wonders",
         habitat="dry_forest"),
    dict(id="cat_tien", wd="Q1421202", vi="Vườn quốc gia Cát Tiên", en="Cát Tiên National Park", kind="national_park", pos="wonders",
         habitat="forest"),
    dict(id="phong_nha", wd="Q23513", vi="Vườn quốc gia Phong Nha – Kẻ Bàng", en="Phong Nha – Kẻ Bàng National Park",
         kind="national_park", pos="wonders", wonder="wh-951", habitat="karst"),
    dict(id="phu_quoc", wd="Q1749599", vi="Vườn quốc gia Phú Quốc", en="Phú Quốc National Park", kind="national_park", pos="wonders",
         habitat="sea"),
    dict(id="u_minh_ha", wd="Q3895714", vi="Vườn quốc gia U Minh Hạ", en="U Minh Hạ National Park", kind="national_park",
         pos="wonders", habitat="peat_swamp"),
    dict(id="mui_ca_mau", wd="Q125333", vi="Vườn quốc gia Mũi Cà Mau", en="Mũi Cà Mau National Park", kind="ramsar", pos="wonders",
         habitat="mangrove"),
]

# Provinces (former, as cities.json province_old) a region-level species is generalised to: those its source names.
REGIONS = [
    dict(id="truong_son_north", vi="Trường Sơn (Nghệ An, Hà Tĩnh, Huế, Quảng Nam)", en="Annamite range (Nghệ An, Hà Tĩnh, Huế, Quảng Nam)",
         provinces=["Nghệ An", "Hà Tĩnh", "Thừa Thiên Huế", "Quảng Nam"]),
    dict(id="northeast_karst", vi="Núi đá vôi Đông Bắc (Tuyên Quang, Bắc Kạn, Hà Giang, Thái Nguyên)",
         en="North-eastern limestone hills (Tuyên Quang, Bắc Kạn, Hà Giang, Thái Nguyên)",
         provinces=["Tuyên Quang", "Bắc Kạn", "Hà Giang", "Thái Nguyên"]),
]

# --- species ----------------------------------------------------------------------------------------------------------
# sprite: (kind, variant) in sprites-w.json; act: the animation (walk, fly, flock, wade, crawl, rest, swim, school,
# canopy); group for the legend; generalise "region" = shown only at REGIONS (see the module docstring).
SPECIES = [
    dict(id="sarus_crane", wd="Q28114126", gbif_name="Grus antigone", vi="Sếu đầu đỏ", en="Sarus crane", group="bird", sprite=("crane", 0), act="walk"),
    dict(id="bf_spoonbill", wd="Q494544", vi="Cò thìa", en="Black-faced spoonbill", group="bird", sprite=("wader", 0), act="wade"),
    dict(id="sb_sandpiper", wd="Q28065684", vi="Rẽ mỏ thìa", en="Spoon-billed sandpiper", group="bird", sprite=("flock", 0), act="flock"),
    dict(id="nordmann", wd="Q372908", vi="Choắt lớn mỏ vàng", en="Nordmann's greenshank", group="bird", sprite=("flock", 0), act="flock"),
    dict(id="pelican", wd="Q180360", vi="Bồ nông chân xám", en="Spot-billed pelican", group="bird", sprite=("wader", 1), act="wade"),
    dict(id="hornbill", wd="Q232768", vi="Hồng hoàng", en="Great hornbill", group="bird", sprite=("hornbill", 0), act="fly"),
    dict(id="green_turtle", wd="Q199458", vi="Vích (rùa xanh)", en="Green sea turtle", group="reptile", sprite=("turtle", 0), act="crawl"),
    dict(id="hawksbill", wd="Q203538", vi="Đồi mồi", en="Hawksbill sea turtle", group="reptile", sprite=("turtle", 0), act="swim"),
    dict(id="siamese_croc", wd="Q208277", vi="Cá sấu Xiêm", en="Siamese crocodile", group="reptile", sprite=("croc", 0), act="rest"),
    dict(id="dugong", wd="Q129544", vi="Bò biển (cá cúi)", en="Dugong", group="mammal", sprite=("dugong", 0), act="swim"),
    dict(id="ca_linh", wd="Q3760710", vi="Cá linh", en="Siamese mud carp (cá linh)", group="fish", sprite=("fishes", 0), act="school"),
    dict(id="delacour_langur", wd="Q681546", vi="Voọc mông trắng (voọc quần đùi trắng)", en="Delacour's langur", group="mammal",
         sprite=("primate", 1), act="canopy"),
    dict(id="rs_douc", wd="Q838944", vi="Chà vá chân nâu (chà vá chân đỏ)", en="Red-shanked douc", group="mammal", sprite=("primate", 0), act="canopy"),
    dict(id="bs_douc", wd="Q959360", vi="Chà vá chân đen", en="Black-shanked douc", group="mammal", sprite=("primate", 0), act="canopy"),
    dict(id="catba_langur", wd="Q929055", vi="Voọc Cát Bà", en="Cat Ba langur", group="mammal", sprite=("primate", 2), act="canopy"),
    dict(id="hatinh_langur", wd="Q1206187", vi="Voọc Hà Tĩnh", en="Hatinh langur", group="mammal", sprite=("primate", 6), act="canopy"),
    dict(id="gibbon", wd="Q153433", vi="Vượn đen má vàng", en="Yellow-cheeked gibbon", group="mammal", sprite=("primate", 3), act="canopy"),
    dict(id="macaque", wd="Q301676", vi="Khỉ đuôi dài", en="Long-tailed macaque", group="mammal", sprite=("primate", 4), act="canopy"),
    dict(id="elephant", wd="Q133006", vi="Voi châu Á", en="Asian elephant", group="mammal", sprite=("elephant", 0), act="walk"),
    dict(id="gaur", wd="Q174296", vi="Bò tót", en="Gaur", group="mammal", sprite=("gaur", 0), act="walk"),
    dict(id="otter", wd="Q751763", vi="Rái cá lông mũi", en="Hairy-nosed otter", group="mammal", sprite=("otter", 0), act="swim"),
    dict(id="saola", wd="Q218792", vi="Sao la", en="Saola", group="mammal", sprite=("gaur", 0), act="walk", generalise="region"),
    dict(id="snub_monkey", wd="Q18818", vi="Voọc mũi hếch (cà đác)", en="Tonkin snub-nosed monkey", group="mammal",
         sprite=("primate", 5), act="canopy", generalise="region"),
]

# Wikipedia sources: (lang, title); news: an id of sources_wildlife.NEWS
VI, EN = "vi", "en"


def W_(lang, title):
    return ("wp", lang, title)


# Each link: species, place (a SITES id) or region (a REGIONS id), the quote that names them together, its source, and
# optionally the months (1–12) and peak months it gives for that place.
LINKS = [
    dict(sp="bf_spoonbill", site="xuan_thuy", src=W_(EN, "Xuân Thủy National Park"),
         q="black-faced spoonbill – who were chosen to be the symbol of Xuân Thủy National Park – are seen in the migratory season",
         months=[10, 11, 12, 1, 2, 3, 4], months_ref="xt_season"),
    dict(sp="bf_spoonbill", site="tien_hai", src=W_(VI, "Khu bảo tồn thiên nhiên Tiền Hải"),
         q="các nhà nghiên cứu đã ghi nhận được loài Cò thìa Platalea minor là loài chim đang bị đe dọa trên toàn cầu trong khu bảo tồn"),
    dict(sp="sb_sandpiper", site="xuan_thuy", src=W_(VI, "Vườn quốc gia Xuân Thủy"), q="rẽ mỏ thìa (Eurynorhynchus pygmeus)",
         months=[10, 11, 12, 1, 2, 3, 4], months_ref="xt_season"),
    dict(sp="nordmann", site="xuan_thuy", src=W_(VI, "Vườn quốc gia Xuân Thủy"), q="choắt lớn mỏ vàng (Tringa guttifer)",
         months=[10, 11, 12, 1, 2, 3, 4], months_ref="xt_season"),
    dict(sp="pelican", site="xuan_thuy", src=W_(VI, "Vườn quốc gia Xuân Thủy"), q="bồ nông chân xám (Pelecanus philippensis)",
         months=[10, 11, 12, 1, 2, 3, 4], months_ref="xt_season"),
    dict(sp="sarus_crane", site="tram_chim", src=("news", "vnexpress_tramchim_sarus"),
         q="Tại Tràm Chim, chúng xuất hiện từ tháng 12 đến tháng 4, tháng 5, khi có mưa nhiều, sếu bắt đầu bay đi.",
         months=[12, 1, 2, 3, 4, 5],
         note=("Ít hoặc không có sếu về trong những năm gần đây (VnExpress: “Tại Việt Nam, năm nay không thấy cá thể sếu nào bay về”).",
               "Few or none have come in recent years (VnExpress: none flew in that year).")),
    dict(sp="green_turtle", site="con_dao", src=("news", "vnexpress_condao_turtles"),
         q="Mùa sinh sản của rùa biển là khoảng tháng 4 đến tháng 10, cao điểm là tháng 7 đến tháng 9 hằng năm.",
         months=[4, 5, 6, 7, 8, 9, 10], peak=[7, 8, 9]),
    dict(sp="hawksbill", site="con_dao", src=W_(VI, "Vườn quốc gia Côn Đảo"), q="Rùa xanh (Chelonia mydas) và Đồi Mồi (Eretmochelys imbricata)"),
    dict(sp="dugong", site="con_dao", src=W_(EN, "Dugong"), q="Côn Đảo is now the only site in Vietnam where dugongs are regularly seen"),
    dict(sp="delacour_langur", site="van_long", src=W_(VI, "Khu bảo tồn thiên nhiên đất ngập nước Vân Long"),
         q="là hiện trường nghiên cứu loài voọc quần đùi trắng lớn nhất của Việt Nam vì có số lượng cá thể lớn, dễ quan sát nhất"),
    dict(sp="rs_douc", site="son_tra", src=W_(EN, "Red-shanked douc"),
         q="The Sơn Trà Nature Reserve on Sơn Trà Mountain in central Vietnam holds the greatest Vietnamese population"),
    dict(sp="catba_langur", site="cat_ba", src=W_(EN, "Cat Ba langur"), q="The Cat Ba langur, which lives on Cat Ba Island in Vietnam"),
    dict(sp="elephant", site="yok_don", src=W_(VI, "Vườn quốc gia Yok Đôn"), q="voi châu Á (Elephas maximus)"),
    dict(sp="bs_douc", site="yok_don", src=W_(VI, "Vườn quốc gia Yok Đôn"), q="chà vá chân đen (Pygathris nigripes)"),
    dict(sp="gaur", site="cat_tien", src=W_(EN, "Gaur"), q="Several herds persist in Cát Tiên National Park"),
    dict(sp="siamese_croc", site="cat_tien", src=W_(EN, "Siamese crocodile"), q="A breeding population has been successfully re-established in Cát Tiên National Park"),
    dict(sp="gibbon", site="cat_tien", src=W_(EN, "Cát Tiên National Park"), q="golden-cheeked gibbon, black-shanked douc, pygmy loris and silvered langur"),
    dict(sp="bs_douc", site="cat_tien", src=W_(EN, "Cát Tiên National Park"), q="golden-cheeked gibbon, black-shanked douc, pygmy loris and silvered langur"),
    dict(sp="elephant", site="cat_tien", src=W_(VI, "Vườn quốc gia Cát Tiên"), q="Động vật đặc trưng có: voi châu Á, bò tót"),
    dict(sp="hornbill", site="cat_tien", src=W_(VI, "Vườn quốc gia Cát Tiên"), q="chim mỏ sừng lớn"),
    dict(sp="hatinh_langur", site="phong_nha", src=W_(VI, "Vườn quốc gia Phong Nha – Kẻ Bàng"), q="đặc biệt là voọc Hà Tĩnh, sao la"),
    dict(sp="macaque", site="can_gio", src=W_(VI, "Khu dự trữ sinh quyển rừng ngập mặn Cần Giờ"),
         q="nổi bật là đàn khỉ đuôi dài (Macaca fascicularis) cùng nhiều loài chim, cò"),
    dict(sp="otter", site="u_minh_ha", src=W_(EN, "Hairy-nosed otter"), q="In 2008, it was also recorded in U Minh Ha National Park."),
    dict(sp="dugong", site="phu_quoc", src=W_(EN, "Dugong"), q="including Phú Quốc Island and Côn Đảo Island"),
    dict(sp="saola", region="truong_son_north", src=W_(VI, "Sao la"),
         q="Trường Sơn thuộc các tỉnh Nghệ An, Hà Tĩnh, Thừa Thiên-Huế, Quảng Nam"),
    dict(sp="snub_monkey", region="northeast_karst", src=W_(EN, "Tonkin snub-nosed monkey"),
         q="Today, its populations can be found in small areas within Tuyen Quang, Bac Kan, Ha Giang, and Thai Nguyen provinces."),
]

# Behaviours (own words; the quote is the source sentence they paraphrase)
BEHAVIOURS = {
    "sarus_crane": dict(vi="Kiếm ăn củ năng trên đồng cỏ ngập nước theo mùa vào mùa khô.", en="Feeds on spike-rush tubers in the seasonal grasslands in the dry season.",
                        src=("news", "vnexpress_tramchim_sarus"), q="mùa khô nhưng nền đất vẫn đủ độ ẩm cho củ năng phát triển, là món khoái khẩu của sếu"),
    "bf_spoonbill": dict(vi="Trú đông ở bãi bồi cửa sông, lội nước kiếm cá.", en="Winters on estuary mudflats, wading for fish.",
                         src=W_(EN, "Black-faced spoonbill"), q="The birds are incapable of catching large fish"),
    "green_turtle": dict(vi="Rùa mẹ bò lên bãi cát vào ban đêm, đào tổ và đẻ trứng.", en="Females crawl up the beach at night, dig a nest and lay their eggs.",
                         src=W_(EN, "Green sea turtle"), q="Females crawl out on beaches, dig nests, and lay eggs during the night."),
    "rs_douc": dict(vi="Ăn chồi và lá non trên tán rừng; đàn tách ra rồi nhập lại.", en="Eats buds and young leaves in the canopy; groups split and merge.",
                    src=W_(EN, "Red-shanked douc"), q="they consume 54.8% buds and young leaves"),
    "catba_langur": dict(vi="Sống theo đàn trên vách đá vôi dốc, hoạt động ban ngày.", en="Lives in groups on steep limestone cliffs, active by day.",
                         src=W_(EN, "Cat Ba langur"), q="They prefer the steep limestone cliffs that make up most of Cat Ba Island."),
    "saola": dict(vi="Sống trong rừng rậm gần suối; mùa đông xuống vùng thấp hơn tránh rét.", en="Lives in dense forest near streams; moves lower in winter.",
                  src=W_(VI, "Sao la"), q="vào mùa đông, sao la sẽ di cư xuống những vùng đất thấp hơn để tránh rét"),
    "ca_linh": dict(vi="Theo dòng lũ từ thượng nguồn và Biển Hồ xuôi về vùng ngập kiếm ăn.", en="Rides the flood from upstream and the Tonle Sap down to the floodplains to feed.",
                    src=W_(VI, "Cá linh"), q="khi đàn cá theo dòng lũ từ thượng nguồn và khu vực Biển Hồ (Campuchia) xuôi về các vùng ngập lũ kiếm ăn"),
    "sb_sandpiper": dict(vi="Di cư dọc bờ Thái Bình Dương xuống nơi trú đông ở Đông Nam Á.", en="Migrates down the Pacific coast to winter in South-East Asia.",
                         src=W_(EN, "Spoon-billed sandpiper"), q="It migrates down the Pacific coast through Japan, Korea and China, to its main wintering grounds in south and southeast Asia"),
    "elephant": dict(vi="Sống theo đàn voi cái và voi con; voi đực trưởng thành bị đuổi khỏi đàn.",
                     en="Lives in herds of females and young; grown males are driven out.",
                     src=W_(EN, "Asian elephant"), q="Females stay on with the herd, but mature males are chased away."),
}

# Migrations: animated by month. Paths are illustrative curves through the real places (the source names the places
# and months, not the birds' tracks).
MIGRATIONS = [
    dict(id="eaaf", vi="Đường bay Đông Á – Úc Châu: chim nước di cư", en="East Asian–Australasian Flyway: migratory waterbirds",
         species=["sb_sandpiper", "nordmann", "bf_spoonbill", "pelican"], sprite=("flock", 0),
         src=W_(EN, "East Asian–Australasian Flyway"),
         q="It is especially important for the millions of migratory waders or shorebirds that breed in northern Asia and Alaska and spend the non-breeding season in South-East Asia and Australasia.",
         entry=(109.2, 21.45), via=[(107.75, 17.6), (109.45, 13.6), (108.9, 11.0)], exit=(107.9, 6.2),
         stops=["tien_hai", "xuan_thuy", "can_gio"]),
    dict(id="sarus", vi="Sếu đầu đỏ: từ Campuchia về Tràm Chim mùa khô", en="Sarus cranes: from Cambodia to Tràm Chim in the dry season",
         species=["sarus_crane"], sprite=("crane_fly", 0), src=("news", "vnexpress_tramchim_sarus"),
         q="Theo ông Hải, sếu sinh sản tại Campuchia từ tháng 9 đến tháng 11, 12.",
         entry=(104.75, 11.75), via=[], exit=None, stops=["tram_chim"]),
    dict(id="turtles", vi="Rùa biển lên Côn Đảo đẻ trứng", en="Sea turtles nesting on Côn Đảo",
         species=["green_turtle"], sprite=("turtle", 0), src=("news", "vnexpress_condao_turtles"),
         q="Tùy theo con nước, thời gian rùa mẹ lên bờ đẻ trứng dao động vào nửa đêm đến rạng sáng.",
         entry=(107.35, 8.05), via=[], exit=None, stops=["con_dao"], hours=[0, 5]),
    dict(id="ca_linh", vi="Cá linh theo con nước nổi về đồng bằng sông Cửu Long", en="Cá linh ride the Mekong flood into the delta",
         species=["ca_linh"], sprite=("fishes", 0), src=W_(VI, "Cá linh"),
         q="Tại Việt Nam, cá linh tập trung nhiều ở vùng đầu nguồn Đồng bằng sông Cửu Long",
         river=True, stops=[]),
]

XT_SEASON = dict(src=W_(VI, "Vườn quốc gia Xuân Thủy"),
                 q="Hàng năm từ tháng 10, 11 đến tháng 3, 4 năm sau, hàng chục ngàn cá thể chim di cư tránh rét từ phương Bắc đã chọn Vườn quốc gia Xuân Thủy làm nơi dừng chân kiếm ăn")
TIEN_HAI_SHOREBIRDS = dict(src=W_(VI, "Khu bảo tồn thiên nhiên Tiền Hải"),
                          q="các bãi bồi ngập triều cũng là một sinh cảnh quan trọng, là nơi kiếm ăn của các loài chim ven bờ")
RED_RIVER_BR = dict(src=W_(VI, "Khu dự trữ sinh quyển châu thổ sông Hồng"),
                    q="có ý nghĩa cực kỳ quan trọng đối với các loài chim nước di cư đến và đi qua từ Đông Bắc Á và Xibêri đến châu Đại Dương")
CAN_GIO_SHOREBIRDS = dict(src=W_(EN, "Cần Giờ Mangrove Forest"),
                          q="The intertidal mudflats and sandbanks at the biosphere reserve are an important habitat for migratory shorebirds.")

IUCN_VI = {"LC": "Ít quan tâm", "NT": "Sắp bị đe dọa", "VU": "Sắp nguy cấp", "EN": "Nguy cấp", "CR": "Cực kỳ nguy cấp",
           "EW": "Tuyệt chủng trong tự nhiên", "EX": "Tuyệt chủng", "DD": "Thiếu dữ liệu", "NE": "Chưa đánh giá"}
IUCN_EN = {"LC": "Least Concern", "NT": "Near Threatened", "VU": "Vulnerable", "EN": "Endangered", "CR": "Critically Endangered",
           "EW": "Extinct in the Wild", "EX": "Extinct", "DD": "Data Deficient", "NE": "Not Evaluated"}


# --- text sources -------------------------------------------------------------------------------------------------------
def norm(s):
    return re.sub(r"\s+", " ", s.replace(" ", " ").replace("‘", "'").replace("’", "'")).strip()


_TEXT = {}


def source_text(src):
    if src in _TEXT:
        return _TEXT[src]
    if src[0] == "wp":
        d = json.loads((RAW / "wikipedia_wildlife" / wiki_file(src[1], src[2])).read_text())
        p = d["query"]["pages"][0]
        t = p.get("extract", "")
        meta = dict(title=p["title"], lang=src[1], url=f"https://{src[1]}.wikipedia.org/wiki/{urllib.parse.quote(p['title'].replace(' ', '_'))}",
                    source="wikipedia_wildlife", license="CC BY-SA 4.0")
    else:
        url, name = NEWS[src[1]]
        raw = (RAW / src[1] / name).read_text(encoding="utf-8", errors="ignore")
        raw = re.sub(r"<script.*?</script>|<style.*?</style>", " ", raw, flags=re.S)
        t = htmllib.unescape(re.sub(r"<[^>]+>", " ", raw))
        title = re.search(r"<title>(.*?)</title>", (RAW / src[1] / name).read_text(encoding="utf-8", errors="ignore"), re.S)
        meta = dict(title=norm(htmllib.unescape(title.group(1))) if title else src[1], lang="vi", url=url, source=src[1],
                    license="© VnExpress (short quote)")
    _TEXT[src] = (norm(t), meta)
    return _TEXT[src]


def cite(src, q):
    """The quote checked against the downloaded text → {q, lang, title, url, source, license}."""
    text, meta = source_text(src)
    if norm(q) not in text:
        raise ValueError(f"quote not found in {meta['title']}: {q!r}")
    return dict(q=q, **meta)


# --- GBIF -------------------------------------------------------------------------------------------------------------
def gbif(url, name):
    for k in range(4):
        try:
            p = download("gbif_wildlife", url, name)
            t = p.read_text().strip()
            return json.loads(t) if t else {}  # 204 No Content: nothing known
        except Exception as e:  # rate limits: back off
            if k == 3:
                raise
            print("  gbif retry", name, e)
            time.sleep(5 * (k + 1))


def circle_wkt(lon, lat, r_km, n=16):
    pts = []
    for i in range(n + 1):
        a = 2 * math.pi * (i % n) / n  # counter-clockwise
        pts.append(f"{lon + r_km / (111.32 * math.cos(math.radians(lat))) * math.cos(a):.4f} {lat + r_km / 110.57 * math.sin(a):.4f}")
    return "POLYGON((" + ",".join(pts) + "))"


def occ(taxon, wkt, name, facets=("datasetKey",)):
    url = (GB + "occurrence/search?country=VN&limit=0" + LIC + f"&taxonKey={taxon}&geometry={urllib.parse.quote(wkt)}"
           + "".join(f"&facet={f}" for f in facets) + "&facetLimit=60")
    return gbif(url, name)


def facet(d, field):
    for f in d.get("facets", []):
        if f["field"] == field:
            return {c["name"]: c["count"] for c in f["counts"]}
    return {}


def season_from_months(counts):
    """Months holding most records: the smallest set of months, taken from the busiest down, that holds ≥ 80% of the
    records (needs ≥ 30 records), sorted from the first month after the longest gap."""
    tot = sum(counts.values())
    if tot < 30:
        return None
    ms, acc = [], 0
    for m, c in sorted(counts.items(), key=lambda kv: -kv[1]):
        ms.append(int(m))
        acc += c
        if acc >= 0.8 * tot:
            break
    s = sorted(ms)
    # rotate so a winter season reads Oct → Apr
    gaps = [((s[(i + 1) % len(s)] - s[i]) % 12 or 12, i) for i in range(len(s))]
    _, i = max(gaps)
    return s[i + 1:] + s[:i + 1]


# --- build -----------------------------------------------------------------------------------------------------------
def build():
    W = World()
    wonders = {w["id"]: w for w in load_web("wonders.json")["wonders"]}
    poi = load_web("poi.json")
    cols = poi["cols"]["protected"]
    prot = [dict(zip(cols, r)) for r in poi["points"]["protected"]]
    wd_sites = json.loads((RAW / "wikidata_wildlife" / "sites.json").read_text())["entities"]
    wd_sp = json.loads((RAW / "wikidata_wildlife" / "species.json").read_text())["entities"]
    states = W.states
    datasets = {}

    def claims(e, p):
        out = []
        for c in e.get("claims", {}).get(p, []):
            v = c["mainsnak"].get("datavalue", {}).get("value")
            if v is not None and c.get("rank") != "deprecated":
                out.append(v)
        return out

    # places
    sites, site_by = [], {}
    for s in SITES:
        e = wd_sites.get(s["wd"]) if s["wd"] else None
        area = None
        if s["pos"] == "wonders":
            w = wonders[s.get("wonder") or f"np-{s['wd']}"]
            x, y = w["x"], w["y"]
            area = (w.get("metrics") or {}).get("area_km2")
            how = f"wonders.json (Wikidata coordinates, moved just inside the park's OpenStreetMap outline when more than {OUTSIDE_MAX_M / 1000:g} km outside it)"
        elif s["pos"] == "wd":
            pts = [(c["longitude"], c["latitude"]) for c in claims(e, "P625")]
            best = None
            for lon, lat in pts:  # the first coordinate that is on land (Cát Bà's first point is out at sea)
                cell, _ = W.place(lon, lat, rings=1)
                if cell is not None:
                    best = (lon, lat)
                    break
            lon, lat = best or pts[0]
            x, y = W.proj(lon, lat)
            how = f"Wikidata {s['wd']} P625"
        else:
            r = next(p for p in prot if p["name"] == s["pos"][1])
            x, y, area = r["x"], r["y"], r["area_km2"]
            how = "poi.json (OpenStreetMap protected area outline)"
        if e is not None and area is None:
            a = [float(v["amount"]) for v in claims(e, "P2046") if v.get("unit", "").endswith("Q712226")]
            area = a[0] if a else None
        r_km = s.get("r_km") or (max(3.0, min(25.0, math.sqrt(area / math.pi))) if area else 8.0)
        lon, lat = W.proj.inverse(x, y)
        des = [v["id"] for v in claims(e, "P1435")] if e else []
        o = dict(id=s["id"], vi=s["vi"], en=s["en"], kind=s["kind"], habitat=s["habitat"], x=round(x, 1), y=round(y, 1),
                 r_km=round(r_km, 1), wd=s["wd"], ramsar="Q19683138" in des or s["kind"] == "ramsar",
                 world_heritage="Q9259" in des, place=how)
        o["_lonlat"] = (lon, lat)
        sites.append(o)
        site_by[s["id"]] = o

    # regions: centroid of the named former provinces' land hexes, snapped to the nearest of those hexes
    cities = load_web("cities.json")
    regions, region_by = [], {}
    for r in REGIONS:
        codes = set()
        for name in r["provinces"]:
            c = next((c for c in cities if c.get("province_old") == name), None)
            if c is None:
                raise ValueError(f"region {r['id']}: no former province {name!r} in cities.json")
            codes.add(W.county[c["cell"]])
        cells = [i for i, k in enumerate(W.county) if k in codes and W.owner[i] >= 0]
        cx = sum(W.center(i)[0] for i in cells) / len(cells)
        cy = sum(W.center(i)[1] for i in cells) / len(cells)
        i0 = min(cells, key=lambda i: (W.center(i)[0] - cx) ** 2 + (W.center(i)[1] - cy) ** 2)
        x, y = W.center(i0)
        o = dict(id=r["id"], vi=r["vi"], en=r["en"], provinces=r["provinces"], x=round(x, 1), y=round(y, 1), cells=len(cells))
        regions.append(o)
        region_by[r["id"]] = o

    # species: names (Wikidata), GBIF key, IUCN category (GBIF species API)
    species, sp_by = [], {}
    for s in SPECIES:
        e = wd_sp[s["wd"]]
        sci = (claims(e, "P225") or [None])[0]
        key = (claims(e, "P846") or [None])[0]
        m = gbif(GB + "species/match?name=" + urllib.parse.quote(s.get("gbif_name") or sci), f"match_{s['id']}.json")
        acc = m.get("acceptedUsageKey") or m.get("usageKey")
        if not acc:
            raise ValueError(f"GBIF has no match for {sci}")
        iu = gbif(GB + f"species/{acc}/iucnRedListCategory", f"iucn_{s['id']}.json")
        if not iu.get("code") and key and str(key) != str(acc):  # the Wikidata GBIF id may carry the IUCN match instead
            iu = gbif(GB + f"species/{key}/iucnRedListCategory", f"iucn_{s['id']}_wd.json")
        code = iu.get("code") or "NE"
        o = dict(id=s["id"], vi=s["vi"], en=s["en"], sci=m.get("canonicalName") or sci, sci_wd=sci, wd=s["wd"], gbif=acc,
                 group=s["group"], sprite=list(s["sprite"]), act=s["act"],
                 iucn=dict(code=code, vi=IUCN_VI.get(code, code), en=IUCN_EN.get(code, code)),
                 sensitive=code in SENSITIVE_IUCN, generalise=s.get("generalise") or "site")
        b = BEHAVIOURS.get(s["id"])
        if b:
            o["behaviour"] = dict(vi=b["vi"], en=b["en"], cite=cite(b["src"], b["q"]) if b["src"] else None)
        species.append(o)
        sp_by[s["id"]] = o

    # links: quoted ones, plus GBIF evidence for every non-sensitive species at every place
    links = []
    for L in LINKS:
        sp = sp_by[L["sp"]]
        if L.get("site") and sp["generalise"] == "region":
            raise ValueError(f"{sp['id']} is generalised to a region; no site link allowed")
        o = dict(sp=L["sp"], site=L.get("site"), region=L.get("region"), how="quote", cite=cite(L["src"], L["q"]),
                 months=L.get("months"), peak=L.get("peak"))
        if L.get("months_ref") == "xt_season":
            o["season_cite"] = cite(XT_SEASON["src"], XT_SEASON["q"])
        if L.get("note"):
            o["note"] = dict(vi=L["note"][0], en=L["note"][1])
        links.append(o)
    have = {(l["sp"], l["site"]) for l in links}
    for sp in species:
        if sp["sensitive"] or sp["generalise"] != "site":
            continue
        for st in sites:
            lon, lat = st["_lonlat"]
            d = occ(sp["gbif"], circle_wkt(lon, lat, st["r_km"]), f"occ_{sp['id']}_{st['id']}.json")
            ds = {k: c for k, c in facet(d, "DATASET_KEY").items() if k not in EXCLUDE_DATASETS}
            n = d.get("count", 0) - sum(c for k, c in facet(d, "DATASET_KEY").items() if k in EXCLUDE_DATASETS)
            for k, c in ds.items():
                datasets[k] = datasets.get(k, 0) + c
            if (sp["id"], st["id"]) in have:
                for l in links:
                    if l["sp"] == sp["id"] and l["site"] == st["id"]:
                        l["gbif"] = n
            elif n >= GBIF_MIN:
                links.append(dict(sp=sp["id"], site=st["id"], region=None, how="gbif", gbif=n, months=None, peak=None,
                                  datasets=sorted(ds, key=lambda k: -ds[k])[:5]))

    # cá linh: the upper delta in the flood months of living.json
    living = load_web("living.json")
    flood = {int(m): v for m, v in living["flood"]["months"].items()}

    # shorebird months at the flyway stopovers (GBIF), and the stops' seasons
    fam = {}
    for f in SHOREBIRDS:
        m = gbif(GB + "species/match?rank=FAMILY&name=" + f, f"match_{f}.json")
        fam[f] = m["usageKey"]
    stop_season = {}
    for sid in MIGRATIONS[0]["stops"]:
        st = site_by[sid]
        lon, lat = st["_lonlat"]
        counts = {}
        for f, k in fam.items():
            wkt = circle_wkt(lon, lat, max(st["r_km"], 8))
            d = occ(k, wkt, f"shore_{f}_{sid}.json", facets=("month", "datasetKey"))
            for mo, c in facet(d, "MONTH").items():
                counts[mo] = counts.get(mo, 0) + c
            for k2, c in facet(d, "DATASET_KEY").items():
                if k2 in EXCLUDE_DATASETS:  # take its months back out
                    e = occ(f"{k}&datasetKey={k2}", wkt, f"shore_{f}_{sid}_x{k2[:8]}.json", facets=("month",))
                    for mo, c2 in facet(e, "MONTH").items():
                        counts[mo] -= c2
                else:
                    datasets[k2] = datasets.get(k2, 0) + c
        counts = {m: c for m, c in counts.items() if c > 0}
        stop_season[sid] = dict(gbif_months={int(k): v for k, v in sorted(counts.items(), key=lambda kv: int(kv[0]))},
                                months=season_from_months(counts))

    migrations = []
    for M in MIGRATIONS:
        o = dict(id=M["id"], vi=M["vi"], en=M["en"], species=M["species"], sprite=list(M["sprite"]), cite=cite(M["src"], M["q"]))
        if M.get("hours"):
            o["hours"] = M["hours"]
        if M["id"] == "eaaf":
            stops = []
            for sid in M["stops"]:
                ss = stop_season[sid]
                if sid == "xuan_thuy":
                    stops.append(dict(site=sid, months=[10, 11, 12, 1, 2, 3, 4], how="quote", cite=cite(XT_SEASON["src"], XT_SEASON["q"]),
                                      gbif_months=ss["gbif_months"]))
                elif ss["months"]:
                    st = dict(site=sid, months=ss["months"], how="gbif", gbif_months=ss["gbif_months"])
                    if sid == "can_gio":
                        st["cite"] = cite(CAN_GIO_SHOREBIRDS["src"], CAN_GIO_SHOREBIRDS["q"])
                    stops.append(st)
                elif sid == "tien_hai":  # across the Ba Lạt mouth from Xuân Thủy, in the same biosphere reserve: its months
                    stops.append(dict(site=sid, months=[10, 11, 12, 1, 2, 3, 4], how="neighbour", neighbour="xuan_thuy",
                                      cite=cite(TIEN_HAI_SHOREBIRDS["src"], TIEN_HAI_SHOREBIRDS["q"]),
                                      season_cite=cite(RED_RIVER_BR["src"], RED_RIVER_BR["q"]), gbif_months=ss["gbif_months"]))
                elif sid == "can_gio":  # a stopover by its source, without months: the flyway's quoted season, said so
                    stops.append(dict(site=sid, months=[10, 11, 12, 1, 2, 3, 4], how="flyway", cite=cite(CAN_GIO_SHOREBIRDS["src"], CAN_GIO_SHOREBIRDS["q"]),
                                      gbif_months=ss["gbif_months"]))
            o["stops"] = stops
            o["months"] = sorted({m for s in stops for m in s["months"]})
        elif M["id"] == "sarus":
            o["stops"] = [dict(site="tram_chim", months=[12, 1, 2, 3, 4, 5], how="quote",
                               cite=next(l["cite"] for l in links if l["sp"] == "sarus_crane" and l["site"] == "tram_chim"))]
            o["months"] = [12, 1, 2, 3, 4, 5]
            o["breeding"] = dict(months=[9, 10, 11, 12], where=dict(vi="Campuchia", en="Cambodia"))
        elif M["id"] == "turtles":
            o["stops"] = [dict(site="con_dao", months=[4, 5, 6, 7, 8, 9, 10], peak=[7, 8, 9], how="quote",
                               cite=next(l["cite"] for l in links if l["sp"] == "green_turtle"))]
            o["months"] = [4, 5, 6, 7, 8, 9, 10]
            o["peak"] = [7, 8, 9]
        elif M["id"] == "ca_linh":
            o["months"] = sorted(m for m, v in flood.items() if v > 0)
            o["level"] = {str(m): v for m, v in sorted(flood.items())}
            o["months_from"] = "living.json flood.months (Phạm Thị Huyền Trang & Trương Văn Tuấn 2016; FAO / MRC)"
        # the path (map units): entry → via → stops → exit, or the Mekong and the Bassac below Phnom Penh
        if M.get("river"):
            o["paths"] = river_paths(W)
            o["path_note"] = "The Mekong (Tiền) and Bassac (Hậu) channels of the base map below their split at Phnom Penh, down to the upper delta."
        else:
            pts = [W.proj(*M["entry"])] + [W.proj(*v) for v in M["via"]] + [(site_by[s]["x"], site_by[s]["y"]) for s in M["stops"]]
            if M["id"] == "eaaf":  # north → south: entry, the northern stops, the coast, the southern stops, exit
                north = [(site_by[s]["x"], site_by[s]["y"]) for s in ("tien_hai", "xuan_thuy")]
                south = [(site_by["can_gio"]["x"], site_by["can_gio"]["y"])]
                pts = [W.proj(*M["entry"])] + north + [W.proj(*v) for v in M["via"]] + south + [W.proj(*M["exit"])]
            o["paths"] = [[round(c, 1) for p in pts for c in p]]
            o["path_note"] = "Illustrative: a smooth line through the real places in order; the sources give places and months, not tracks."
        migrations.append(o)

    # cá linh link (a region of its own: the upper delta flood hexes)
    fl = living["flood"]
    deep = [c for c, sh in zip(fl["cells"], fl["share"]) if sh >= 60] or fl["cells"]
    cx = sum(W.center(c)[0] for c in deep) / len(deep)
    cy = sum(W.center(c)[1] for c in deep) / len(deep)
    c0 = min(deep, key=lambda c: (W.center(c)[0] - cx) ** 2 + (W.center(c)[1] - cy) ** 2)
    regions.append(dict(id="mekong_flood", vi="Vùng ngập lũ đầu nguồn đồng bằng sông Cửu Long", en="Upper Mekong Delta floodplain",
                        provinces=["An Giang", "Đồng Tháp"], x=round(W.center(c0)[0], 1), y=round(W.center(c0)[1], 1), cells=len(deep)))
    links.append(dict(sp="ca_linh", site=None, region="mekong_flood", how="quote",
                      cite=cite(W_(VI, "Cá linh"), "cá linh tập trung nhiều ở vùng đầu nguồn Đồng bằng sông Cửu Long (dọc theo nhánh sông Tiền và sông Hậu thuộc các tỉnh An Giang, Đồng Tháp) vào mùa nước nổi hằng năm"),
                      months=next(m["months"] for m in migrations if m["id"] == "ca_linh"), peak=[m for m, v in flood.items() if v >= 0.9]))

    # GBIF datasets cited (licence and DOI of each)
    ds_out = []
    for k, n in sorted(datasets.items(), key=lambda kv: -kv[1]):
        d = gbif(GB + f"dataset/{k}", f"dataset_{k}.json")
        lic = (d.get("license") or "").lower()
        # GBIF filters by each record's licence: a dataset licensed CC BY-NC as a whole (iNaturalist) still holds
        # CC0 / CC BY records, and only those were counted
        dlic = "CC0 1.0" if ("cc0" in lic or "publicdomain" in lic) else "CC BY-NC 4.0" if "by-nc" in lic else "CC BY 4.0" if "by/4.0" in lic else lic
        ds_out.append(dict(key=k, title=d.get("title"), publisher=(d.get("publishingOrganizationTitle") or d.get("publishingOrganizationKey")),
                           license=dlic, records_license="CC0 1.0 / CC BY 4.0 (record-level filter)", doi=d.get("doi"), records=n))
    man = manifest("gbif_wildlife")
    accessed = max((v["retrieved"] for v in man.values()), default=dt.date.today().isoformat())

    used = {l["site"] for l in links} | {st["site"] for m in migrations for st in m.get("stops", [])}
    sites = [s for s in sites if s["id"] in used]  # a place no source ties to a species is left out
    for s in sites:
        s.pop("_lonlat", None)
    out = dict(
        version=1, year=int(accessed[:4]),
        sources=["wikipedia_wildlife", "wikidata_wildlife", "gbif_wildlife", "gbif_iucn", "vnexpress_condao_turtles",
                 "vnexpress_tramchim_sarus", "hcmue_flood_2016", "fao_mrc_flood", "osm_poi"],
        rules=dict(
            places=f"Protected areas named by the sources of the species below: national parks at the atlas's point for them (wonders.json: Wikidata coordinates, moved just inside the park's OpenStreetMap outline when more than {OUTSIDE_MAX_M / 1000:g} km outside it), other places at their Wikidata coordinates (the first one on land), Tiền Hải at its OpenStreetMap outline's point (poi.json). r_km: the radius of a circle of the place's area (Wikidata P2046 or the listed area, 3–25 km), used for the GBIF queries.",
            ebird="eBird data are not used: the records of the eBird Observation Dataset (GBIF dataset 4fa7b334-ce0d-4e88-aaae-2e0c138d049e) are subtracted from every GBIF count and month profile.",
            links="A species is shown at a place when a sentence of a Wikipedia article or of a news page interviewing the park names it there (quoted word for word; the build checks it), or, for a species that is not sensitive, when GBIF has at least %d occurrence records of it inside the place's circle from CC0 or CC BY datasets (country VN, occurrence status present)." % GBIF_MIN,
            sensitive="Sensitive = IUCN Critically Endangered or Endangered (global category from the GBIF species API). A sensitive species is never placed from GBIF records, only where a published source names the protected area, and only at the protected area's reference point (never finer). The saola and the Tonkin snub-nosed monkey, not on view at any public site, are generalised to the provinces their source names (GBIF: Chapman 2020, Current Best Practices for Generalizing Sensitive Species Occurrence Data). No occurrence coordinates are kept in this file.",
            seasons="Months come from the quoted sentence (Xuân Thủy's winter migrants: October/November to March/April; Tràm Chim's sarus cranes: December to April/May; Côn Đảo's turtles: April to October, peak July–September), from living.json's Mekong flood months (cá linh: July–December, the level by month), or at the other flyway stopovers from GBIF: the busiest months that together hold 80% of the shorebird records (Scolopacidae and Charadriidae, CC0/CC BY, eBird excluded) inside the place's circle (at least 30 records). Where GBIF has fewer (Tiền Hải, Cần Giờ in this build), Tiền Hải takes the months of Xuân Thủy across the same river mouth (both in the Red River Delta biosphere reserve) and Cần Giờ, a stopover by its source without months, the flyway's quoted season (how = neighbour / flyway).",
            migrations="Routes are illustrative lines through the real places in order (the sources give the places and months, not tracks); the cá linh follow the Mekong and Bassac channels of the base map. Southward flights show in the first two months of a stopover season, northward in the last two; the birds stay at the stops in between.",
            iucn="Global IUCN Red List category as served by the GBIF species API (the IUCN Red List checklist); the Vietnam Red Book (Sách đỏ Việt Nam) may rank a species differently.",
        ),
        notes=dict(vi="Biểu tượng loài được vẽ lớn hơn thực tế nhiều lần (tượng trưng); chuyển động và đường bay là minh hoạ. Nơi chốn, tháng và tình trạng bảo tồn lấy từ nguồn dẫn.",
                   en="Species icons are drawn many times larger than life (symbolic); motion and flight lines are illustrative. Places, months and conservation status come from the cited sources."),
        sites=sites, regions=regions, species=species, links=links, migrations=migrations,
        gbif=dict(api=GB + "occurrence/search?country=VN" + LIC, accessed=accessed, datasets=ds_out,
                  citation=f"GBIF.org ({accessed}) GBIF occurrence search, country VN, CC0 and CC BY datasets; https://www.gbif.org/",
                  doi=None, doi_note="No download DOI: the counts come from the public occurrence search API (a GBIF download, which mints a DOI, needs an account). The query URLs and dates are in data/raw/gbif_wildlife/manifest.json; each dataset is listed with its licence and DOI."),
    )
    write_web("wildlife.json", out)
    n_gb = sum(1 for l in links if l["how"] == "gbif")
    print(f"wildlife.json: {len(sites)} places, {len(species)} species, {len(links)} links ({n_gb} from GBIF), "
          f"{len(migrations)} migrations, {len(ds_out)} GBIF datasets")


def river_paths(W):
    """The Mekong (Tiền) and the Bassac (Hậu) from their split below Phnom Penh, chained from world.json's river segments
    (each segment starts where the previous one ends), down to latitude ~10° N (the upper delta)."""
    rivers = W.raw.get("rivers") or load_web("world.json")["rivers"]
    segs = [r for r in rivers if r.get("name") in ("Sông Mê Kông", "Sông Hậu")]
    start = next(r["pts"][:2] for r in segs if r["name"] == "Sông Hậu")
    y_end = W.proj(105.9, 10.05)[1]
    out = []
    for name in ("Sông Mê Kông", "Sông Hậu"):
        cur, pts = start, list(start)
        while True:
            nxt = next((r for r in segs if r["name"] == name and math.hypot(r["pts"][0] - cur[0], r["pts"][1] - cur[1]) < 1.0
                        and len(r["pts"]) > 4), None)
            if nxt is None or cur[1] > y_end:
                break
            pts += nxt["pts"][2:]
            cur = nxt["pts"][-2:]
        out.append([round(v, 1) for v in pts])
    return out


if __name__ == "__main__":
    build()
