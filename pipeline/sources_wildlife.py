"""Sources of the wildlife & migration layer (web/data/wildlife.json, pipeline/build/ext_wildlife.py, phase W).

Every species–place link, season and behaviour in the file is a sentence quoted from one of the articles or pages below
(the build checks that each quote is in the downloaded text, so a rewritten page is noticed); the GBIF occurrence counts
and month profiles are fetched by the builder (one cached API answer per query, data/raw/gbif_wildlife/, each recorded
in its manifest with the URL and date). No IUCN range polygons and no eBird data are used. The atlas files the builder
also reads cite their own sources: wonders.json (national parks at their Wikidata coordinates), poi.json (OpenStreetMap
protected areas: Tiền Hải) and living.json (the Mekong flood season months)."""
from urllib.parse import quote

_WP = {lang: f"https://{lang}.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1"
       "&prop=extracts|pageprops&explaintext=1&ppprop=wikibase_item&titles=" for lang in ("vi", "en")}


def _slug(title):
    return "".join(c if c.isalnum() else "_" for c in title.lower()).strip("_")[:60]


# Articles read for quotes (plain-text extracts, one request each). Keys: the language and the title as linked.
WIKI_VI = ["Vườn quốc gia Xuân Thủy", "Khu dự trữ sinh quyển rừng ngập mặn Cần Giờ", "Vườn quốc gia Tràm Chim",
           "Vườn quốc gia Côn Đảo", "Khu bảo tồn thiên nhiên đất ngập nước Vân Long", "Sơn Trà", "Vườn quốc gia Yok Đôn",
           "Vườn quốc gia Cát Tiên", "Vườn quốc gia Phong Nha – Kẻ Bàng", "Vườn quốc gia U Minh Hạ", "Vườn quốc gia Phú Quốc",
           "Sếu đầu đỏ", "Cá linh", "Sao la", "Voọc quần đùi trắng",
           "Khu bảo tồn thiên nhiên Tiền Hải", "Khu dự trữ sinh quyển châu thổ sông Hồng"]
WIKI_EN = ["Xuân Thủy National Park", "Cần Giờ Mangrove Forest", "Tràm Chim National Park", "Red-shanked douc",
           "Delacour's langur", "Cat Ba langur", "Siamese crocodile", "Gaur", "Cát Tiên National Park", "Dugong",
           "Tonkin snub-nosed monkey", "Hairy-nosed otter", "Green sea turtle", "Spoon-billed sandpiper",
           "East Asian–Australasian Flyway", "Sarus crane", "Black-faced spoonbill", "Asian elephant", "Siamese mud carp"]


def wiki_file(lang, title):
    return f"{lang}_{_slug(title)}.json"


# Wikidata items: the places (coordinates P625, area P2046, designations P1435) and the species (labels, P225, P846)
SITE_QIDS = ["Q1583627", "Q5029050", "Q586985", "Q1258339", "Q105723502", "Q7560606", "Q1537215", "Q286546", "Q1421202",
             "Q23513", "Q1749599", "Q3895714", "Q1536917", "Q125333"]
SPECIES_QIDS = ["Q28114126", "Q494544", "Q28065684", "Q372908", "Q180360", "Q199458", "Q203538", "Q129544", "Q3760710",
                "Q681546", "Q838944", "Q959360", "Q929055", "Q133006", "Q174296", "Q208277", "Q232768", "Q301676",
                "Q218792", "Q18818", "Q1206187", "Q751763", "Q153433"]
WD_API = "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels|sitelinks&languages=vi|en&sitefilter=viwiki|enwiki&ids="

# News pages read for two seasons (quotes of the park staff they interview; cited, not redistributed)
NEWS = {
    "vnexpress_condao_turtles": ("https://vnexpress.net/do-de-cho-rua-bien-o-con-dao-4489669.html", "condao_turtles.html"),
    "vnexpress_tramchim_sarus": ("https://vnexpress.net/seu-dau-do-khong-ve-tram-chim-4202936.html", "tramchim_sarus.html"),
}

SOURCES = [
    dict(id="gbif_wildlife", title="GBIF occurrence search API: wildlife records in Viet Nam (CC0 and CC BY datasets only)",
         publisher="GBIF.org (Global Biodiversity Information Facility) and the publishing institutions",
         homepage="https://www.gbif.org/occurrence/search?country=VN&license=CC0_1_0&license=CC_BY_4_0",
         license="CC0 1.0 / CC BY 4.0 (per dataset; CC BY-NC records are excluded by the query)",
         description="Occurrence counts (no coordinates are kept) inside a circle around each place for each non-sensitive "
         "species (country=VN, license=CC0_1_0 or CC_BY_4_0, occurrenceStatus=PRESENT), the month profile of shorebird "
         "records (families Scolopacidae and Charadriidae) at the flyway stopovers, and the contributing datasets with their "
         "licences and DOIs (wildlife.json gbif.datasets). Queried through the public API (no download DOI: a GBIF "
         "download needs an account; the query URLs and the date are in data/raw/gbif_wildlife/manifest.json). "
         "Cite as: GBIF.org, occurrence search, accessed on the date in the manifest, and the datasets listed.",
         used_for=["Wildlife layer: evidence of presence per place, shorebird months"], files=[]),
    dict(id="gbif_iucn", title="IUCN Red List category via the GBIF species API", publisher="IUCN (The IUCN Red List of "
         "Threatened Species), served by GBIF.org", homepage="https://api.gbif.org/v1/species/{key}/iucnRedListCategory",
         license="Category text cited (IUCN terms of use); no IUCN range polygons are used",
         description="The global Red List category of each species (code and name), from GBIF's copy of the IUCN Red List "
         "checklist; species that IUCN has not assessed (or GBIF does not match) show 'not evaluated'.",
         used_for=["Wildlife layer: conservation status on the species card", "Wildlife layer: sensitivity rule"], files=[]),
    dict(id="wikidata_wildlife", title="Wikidata: protected areas and species of the wildlife layer", publisher="Wikidata",
         homepage="https://www.wikidata.org/", license="CC0 1.0",
         description="Coordinates (P625), area (P2046) and heritage designations (P1435) of the places; Vietnamese and "
         "English labels, scientific names (P225) and GBIF taxon ids (P846) of the species.",
         used_for=["Wildlife layer: places and names"],
         files=[(WD_API + "|".join(SITE_QIDS), "sites.json"), (WD_API + "|".join(SPECIES_QIDS), "species.json")]),
    dict(id="wikipedia_wildlife", title="Wikipedia (Vietnamese and English): protected areas and species of Viet Nam",
         publisher="Wikipedia contributors", homepage="https://vi.wikipedia.org/", license="CC BY-SA 4.0",
         description="Sentences quoted word for word (with attribution) for each place–species link, season and behaviour "
         "of the wildlife layer: " + "; ".join(WIKI_VI + WIKI_EN) + ".",
         used_for=["Wildlife layer: species at places, seasons, behaviours"],
         files=[(_WP["vi"] + quote(t), wiki_file("vi", t)) for t in WIKI_VI] + [(_WP["en"] + quote(t), wiki_file("en", t)) for t in WIKI_EN]),
    dict(id="vnexpress_condao_turtles", title="'Đỡ đẻ' cho rùa biển ở Côn Đảo (VnExpress)", publisher="VnExpress",
         homepage=NEWS["vnexpress_condao_turtles"][0], license="© VnExpress (a short quote, cited)",
         description="'Mùa sinh sản của rùa biển là khoảng tháng 4 đến tháng 10, cao điểm là tháng 7 đến tháng 9 hằng năm' "
         "(Côn Đảo National Park): the nesting season of the sea turtles.",
         used_for=["Wildlife layer: sea-turtle nesting season at Côn Đảo"], files=[NEWS["vnexpress_condao_turtles"]]),
    dict(id="vnexpress_tramchim_sarus", title="Sếu đầu đỏ không về Tràm Chim (VnExpress)", publisher="VnExpress",
         homepage=NEWS["vnexpress_tramchim_sarus"][0], license="© VnExpress (a short quote, cited)",
         description="The sarus cranes breed in Cambodia from September to November–December and stay at Tràm Chim from "
         "December to April–May, leaving when the rains come; few or none have come in recent years.",
         used_for=["Wildlife layer: sarus crane season and route at Tràm Chim"], files=[NEWS["vnexpress_tramchim_sarus"]]),
]
