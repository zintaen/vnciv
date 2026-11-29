"""Sources of the role-play culture and landscapes file (web/data/game/culture.json, pipeline/build/game_culture.py,
phase G5e). The builder also reads files of the atlas that cite their own sources: geo.json (OSM craft villages,
Vietnamese Wikipedia festivals), seasons.json (festival dates, seasonal sights), wonders.json, relics.json, poi.json
(OSM marketplaces) and the NSO PX-Web table V02.09 (data/stats/px, "nso_yearbook": the order of provinces under the six
socio-economic regions).

Wikipedia API answers that need continuation (more than 500 linked pages) are fetched by the builder as
`<name>_<n>.json` under the same source id; every download is recorded in data/raw/<id>/manifest.json (URL, date,
sha256)."""
import urllib.parse


def sparql(q: str) -> str:  # as pipeline.sources.sparql (not imported: sources.py imports this module)
    return "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q)


WIKI_VI = "https://vi.wikipedia.org/w/index.php?action=raw&title="
API_VI = "https://vi.wikipedia.org/w/api.php?"


def raw_vi(title: str) -> str:
    return WIKI_VI + urllib.parse.quote(title.replace(" ", "_"))


def api_vi(**params) -> str:
    """A vi.wikipedia API query; pages come with Wikidata id, short description (Wikidata's, CC0, when
    descriptionsource = central) and GeoData coordinates (the primary point)."""
    base = dict(action="query", format="json", formatversion="2", redirects="1",
                prop="coordinates|pageprops|description", coprimary="primary", colimit="max", ppprop="wikibase_item")
    return API_VI + urllib.parse.urlencode({**base, **params})


# Vietnamese Wikipedia articles read for the architecture types (each type's description is written in our own words
# from its article; a short phrase of the article is checked by the build so a renamed or rewritten article is noticed)
ARCH_ARTICLES = ["Nhà rông", "Nhà dài Ê Đê", "Nhà sàn", "Nhà vườn Huế", "Đình",
                 "Đình làng Nam Bộ", "Tháp Chăm", "Khu phố cổ Hà Nội", "Phố cổ Hội An", "Chùa Vàm Ray"]
# UNESCO elements whose official summary names no Vietnamese province: the lead of their Vietnamese Wikipedia article
# is read instead (see the builder's rules)
ICH_ARTICLES = ["Không gian văn hóa Cồng chiêng Tây Nguyên", "Nhã nhạc cung đình Huế", "Ca trù", "Hát then",
                "Tín ngưỡng thờ Mẫu Việt Nam", "Kéo co", "Xòe Thái", "Bài Chòi", "Đờn ca tài tử Nam Bộ",
                "Nghệ thuật làm gốm của người Chăm"]
# Festivals of ethnic minorities (not in the Kinh festival list of geo.json): their Vietnamese Wikipedia articles (the
# dates), the list of national intangible heritage (the provinces where the Ministry inscribed each) and the article on
# the Khmer in Viet Nam (where they live, for the Khmer New Year, which that list does not carry)
FEST_ARTICLES = ["Lễ hội Katé", "Lễ hội Ok om bok", "Lễ hội Chol Chnam Thmay", "Lễ hội gầu tào", "Lễ hội Lồng tồng",
                 "Danh sách Di sản văn hóa phi vật thể quốc gia (Việt Nam)", "Người Khmer (Việt Nam)"]

# UNESCO Intangible Cultural Heritage: the state page and one page per element of Viet Nam (the element ids are those
# the state page lists; a new inscription shows up as an element the builder does not know and fails the build)
ICH_ELEMENTS = [
    "RL/nha-nhac-vietnamese-court-music-00074", "RL/space-of-gong-culture-00120", "RL/quan-h-bc-ninh-folk-songs-00183",
    "USL/ca-tru-singing-00309", "RL/giong-festival-of-phu-djong-and-soc-temples-00443",
    "RL/xoan-singing-of-phu-th-province-viet-nam-01260", "RL/worship-of-hung-kings-in-phu-th-00735",
    "RL/art-of-n-ca-tai-t-music-and-song-in-southern-viet-nam-00733", "RL/vi-and-gim-folk-songs-of-ngh-tnh-01008",
    "RL/tugging-rituals-and-games-01080",
    "RL/practices-related-to-the-viet-beliefs-in-the-mother-goddesses-of-three-realms-01064",
    "RL/the-art-of-bai-choi-in-central-viet-nam-01222",
    "RL/practices-of-then-by-tay-nung-and-thai-ethnic-groups-in-viet-nam-01379",
    "RL/art-of-xoe-dance-of-the-tai-people-in-viet-nam-01575", "USL/art-of-pottery-making-of-chm-people-01574",
    "RL/festival-of-ba-chua-x-goddess-at-sam-mountain-01999",
    "USL/craft-of-making-ong-h-folk-woodblock-printings-01737",
]

# Natural landscapes in Wikidata: bays, bights, beaches, caves, waterfalls, mountain passes / gaps, lagoons, located in
# Viet Nam with a coordinate (labels, descriptions and the Vietnamese Wikipedia title)
LANDSCAPE_CLASSES = {"Q39594": "bay", "Q17018380": "bay", "Q40080": "beach", "Q35509": "cave", "Q34038": "waterfall",
                     "Q133056": "pass", "Q16887036": "pass", "Q187223": "lagoon"}
Q_LANDSCAPES = """SELECT ?s ?k ?c ?sl ?vi ?en ?dvi ?den ?viT WHERE {
  VALUES ?k { %s }
  ?s wdt:P31 ?k; wdt:P17 wd:Q881; wdt:P625 ?c; wikibase:sitelinks ?sl.
  OPTIONAL { ?s rdfs:label ?vi FILTER(lang(?vi) = "vi") }
  OPTIONAL { ?s rdfs:label ?en FILTER(lang(?en) = "en") }
  OPTIONAL { ?s schema:description ?dvi FILTER(lang(?dvi) = "vi") }
  OPTIONAL { ?s schema:description ?den FILTER(lang(?den) = "en") }
  OPTIONAL { ?a schema:about ?s; schema:isPartOf <https://vi.wikipedia.org/>; schema:name ?viT } }""" % " ".join(
    f"wd:{k}" for k in LANDSCAPE_CLASSES)
# Examples of building types in Wikidata: Vietnamese communal houses (đình), old towns, Catholic cathedrals
Q_ARCH = """SELECT ?s ?k ?c ?sl ?vi ?en ?viT WHERE {
  VALUES ?k { wd:Q4161959 wd:Q676050 wd:Q56242215 wd:Q2977 }
  ?s wdt:P31 ?k; wdt:P17 wd:Q881; wdt:P625 ?c; wikibase:sitelinks ?sl.
  OPTIONAL { ?s rdfs:label ?vi FILTER(lang(?vi) = "vi") }
  OPTIONAL { ?s rdfs:label ?en FILTER(lang(?en) = "en") }
  OPTIONAL { ?a schema:about ?s; schema:isPartOf <https://vi.wikipedia.org/>; schema:name ?viT } }"""

SOURCES = [
    dict(id="culture_unesco_ich", title="UNESCO Intangible Cultural Heritage: Viet Nam (state page and element pages)",
         publisher="UNESCO, Intangible Cultural Heritage section", homepage="https://ich.unesco.org/en/state/viet-nam-VN",
         license="© UNESCO; facts only (element names, list, year of inscription, provinces named) are used and cited, "
                 "no text is copied",
         description="The elements of Viet Nam on the Representative List and the List in Need of Urgent "
         "Safeguarding, with the year and list of inscription read from each element's page and the provinces its "
         "official summary names.",
         used_for=["Role-play culture: intangible heritage (UNESCO) per province"],
         files=[("https://ich.unesco.org/en/state/viet-nam-VN", "state_viet-nam.html")] +
               [(f"https://ich.unesco.org/en/{e}", e.replace("/", "_") + ".html") for e in ICH_ELEMENTS]),
    dict(id="culture_wikipedia_vi", title="Vietnamese Wikipedia: dishes, craft villages, dialects, architecture, "
         "UNESCO heritage articles, minority festivals", publisher="Wikipedia (Vietnamese)", homepage="https://vi.wikipedia.org/",
         license="CC BY-SA 4.0",
         description="Danh sách món ăn Việt Nam (the dish tables: name, place, kind), Làng nghề Việt Nam (the craft "
         "villages listed under each province heading), Phương ngữ tiếng Việt (the pronoun and demonstrative table, "
         "after Hoàng Thị Châu 1989), the articles on building types and UNESCO elements, and the articles on five "
         "minority festivals with the list of national intangible heritage (Danh sách Di sản văn hóa phi vật thể quốc "
         "gia) and Người Khmer (Việt Nam). Facts (names, places, "
         "categories) are taken; any description is written in our own words and links the article.",
         used_for=["Role-play culture: dishes, craft villages, regional words, architecture types, minority festivals"],
         files=[(raw_vi("Danh sách món ăn Việt Nam"), "danh_sach_mon_an.wiki"),
                (raw_vi("Làng nghề Việt Nam"), "lang_nghe.wiki"),
                (raw_vi("Phương ngữ tiếng Việt"), "phuong_ngu.wiki")] +
               [(raw_vi(t), "arch_" + t.replace(" ", "_") + ".wiki") for t in ARCH_ARTICLES] +
               [(raw_vi(t), "ich_" + t.replace(" ", "_") + ".wiki") for t in ICH_ARTICLES] +
               [(raw_vi(t), "fest_" + t.replace(" ", "_") + ".wiki") for t in FEST_ARTICLES]),
    dict(id="culture_wikipedia_vi_api", title="Vietnamese Wikipedia API: linked pages with Wikidata ids, short "
         "descriptions and coordinates", publisher="Wikipedia (Vietnamese) / Wikidata",
         homepage="https://vi.wikipedia.org/w/api.php", license="CC BY-SA 4.0 (Wikipedia); CC0 (Wikidata descriptions)",
         description="The pages linked from Danh sách món ăn Việt Nam (dish articles and the places named with them), "
         "the members of Thể loại:Tháp Chăm and Thể loại:Chợ nổi Việt Nam, and the pages linked from Bản mẫu:Chùa "
         "Khmer ở Nam Bộ, each with its Wikidata id, short description and primary GeoData coordinate.",
         used_for=["Role-play culture: places of dishes, Cham towers, Khmer pagodas, floating markets"],
         files=[(api_vi(generator="links", titles="Danh sách món ăn Việt Nam", gplnamespace="0", gpllimit="max"),
                 "dish_links.json"),
                (api_vi(generator="categorymembers", gcmtitle="Thể loại:Tháp Chăm", gcmnamespace="0", gcmlimit="max"),
                 "cat_thap_cham.json"),
                (api_vi(generator="categorymembers", gcmtitle="Thể loại:Chợ nổi Việt Nam", gcmnamespace="0",
                        gcmlimit="max"), "cat_cho_noi.json"),
                (api_vi(generator="links", titles="Bản mẫu:Chùa Khmer ở Nam Bộ", gplnamespace="0", gpllimit="max"),
                 "tpl_chua_khmer.json")]),
    dict(id="culture_wikidata", title="Wikidata: natural landscapes and building examples in Viet Nam",
         publisher="Wikidata", homepage="https://www.wikidata.org/", license="CC0 1.0",
         description="Items located in Viet Nam (P17) with a coordinate (P625) that are instances of bay, bight, "
         "beach, cave, waterfall, mountain pass, gap or lagoon (landscapes), or of Vietnamese communal house, old "
         "town or Catholic cathedral (building examples); with Vietnamese and English labels and descriptions.",
         used_for=["Role-play culture: landscapes and viewpoints, building examples"],
         files=[(sparql(Q_LANDSCAPES), "landscapes.json"), (sparql(Q_ARCH), "arch_examples.json")]),
]
