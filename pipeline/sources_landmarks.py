"""Sources of the landmark registry (web/data/game/landmarks.json, pipeline/build/game_landmarks.py) and the tier-A
landmark models (tools/blender/vnkit_lm.py, lm_<scene>.py). The builder also reads the OpenStreetMap extract
"h3_osm_vietnam" (pipeline/sources_h3.py) and the atlas's own lists (wonders, relics, sacred, regions, culture,
passport)."""

SOURCES = [
    dict(id="game_landmarks_wd", title="Wikidata and Vietnamese Wikipedia: sitelinks, measured facts and article ids of "
         "Vietnam's landmarks", publisher="Wikimedia Foundation", homepage="https://www.wikidata.org/",
         license="CC0 1.0 (Wikidata); CC BY-SA 4.0 (Wikipedia page metadata)",
         description="For every landmark candidate: the Wikidata item (wbgetentities: sitelinks, Vietnamese and English "
         "labels, height P2048, width P2049, length P2043, area P2046, inception P571, heritage designation P1435, "
         "architectural style P149, architect P84, coordinate P625), and for list items and OSM features without a "
         "Wikidata tag the item of the vi.wikipedia article of that title (action=query&prop=pageprops). Cached in "
         "data/raw/game_landmarks_wd/{entities,vi_titles}.json with the date read. Fame = sitelinks + list bonuses; "
         "the measured facts feed the tier-A models.",
         used_for=["Role-play landmarks: fame score, Wikidata ids, measured dimensions"],
         files=[]),
]
