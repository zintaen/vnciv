"""Sources of the role-play's interiors and seasonal activities (web/data/game/life.json, pipeline/build/ext_playlife.py).

The builder also reads files of the atlas that cite their own sources: game/culture.json (the architecture articles of
"culture_wikipedia_vi": Đình, Nhà vườn Huế, Nhà sàn; craft villages), regions.json (Nhà vườn Huế, Nhà sàn Mai Châu
positions), livelihood.json (placed craft villages) and living.json (the rice crop calendar, read at run time through
core/clock.js). Each fact is checked against a short phrase of its article, so a rewritten article is noticed."""
import urllib.parse

WIKI_VI = "https://vi.wikipedia.org/w/index.php?action=raw&title="
API_VI = "https://vi.wikipedia.org/w/api.php?"


def raw_vi(title: str) -> str:
    return WIKI_VI + urllib.parse.quote(title.replace(" ", "_"))


# articles read for the activities and the pagoda / market interiors
ARTICLES = ["Tết Trung thu", "Bánh chưng", "Thuyền thúng", "Bát Tràng", "Chùa", "Chợ"]

SOURCES = [
    dict(id="playlife_wikipedia_vi", title="Vietnamese Wikipedia: Tết Trung thu, Bánh chưng, Thuyền thúng, Bát Tràng, "
         "Chùa, Chợ", publisher="Wikipedia (Vietnamese)", homepage="https://vi.wikipedia.org/", license="CC BY-SA 4.0",
         description="The articles behind the role-play's seasonal activities (carrying lanterns at Trung thu, "
         "wrapping bánh chưng before Tết, rowing a basket boat, throwing a pot at Bát Tràng) and the pagoda and "
         "market interiors. A short phrase of each article is quoted word for word as the activity's source line; "
         "what the player does is written in our own words and links the article. The position of Bát Tràng, and of the "
         "places the Thuyền thúng article names for basket-boat outings that have a coordinate (Hội An, Đầm Ô Loan), is "
         "each article's primary GeoData coordinate (from the API answers).",
         used_for=["Role-play: seasonal activities and interiors (life.json)"],
         files=[(raw_vi(t), t.replace(" ", "_") + ".wiki") for t in ARTICLES] +
               [(API_VI + urllib.parse.urlencode(dict(action="query", format="json", formatversion="2", redirects="1",
                 prop="coordinates|pageprops", coprimary="primary", ppprop="wikibase_item", titles="Bát Tràng")),
                 "bat_trang_geo.json"),
                (API_VI + urllib.parse.urlencode(dict(action="query", format="json", formatversion="2", redirects="1",
                 prop="coordinates", coprimary="primary", titles="Bãi Kỳ Co|Hội An|Đầm Ô Loan|Rừng dừa Bảy Mẫu")),
                 "thung_places_geo.json")]),
]
