"""Sources of the travel network (web/data/game/travel.json, pipeline/build/game_travel.py).

The builder also reads the OpenStreetMap extract "h3_osm_vietnam" (pipeline/sources_h3.py), air_routes.json
("wikipedia_air_routes", "wikidata") and infrastructure.json (airport positions). Download:

    uv run python -c "from pipeline import fetch, sources; s=sources.BY_ID['game_wd_rail_lines']; \
[fetch.download(s['id'], u, n) for u, n in s['files']]"
"""
from .sources import sparql

Q_RAIL_LINES = """SELECT ?s ?sLabel ?enLabel ?len ?unitLabel ?osm WHERE {
  ?s wdt:P31/wdt:P279* wd:Q728937; wdt:P17 wd:Q881.
  OPTIONAL { ?s p:P2043/psv:P2043 [wikibase:quantityAmount ?len; wikibase:quantityUnit ?unit]. }
  OPTIONAL { ?s wdt:P402 ?osm. }
  OPTIONAL { ?s rdfs:label ?enLabel. FILTER(LANG(?enLabel) = "en") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "vi,en". }
}"""

SOURCES = [
    dict(id="game_wd_rail_lines", title="Wikidata: railway lines in Vietnam with their length (P2043)",
         publisher="Wikidata (Wikimedia Foundation)", homepage="https://query.wikidata.org/", license="CC0 1.0",
         description="SPARQL query for items that are an instance of (a subclass of) railway line (Q728937) with "
         "country Vietnam (Q881): label, English label, length (P2043, normalised amount and unit) and OpenStreetMap "
         "relation id (P402) where set. The game's travel network shows the Wikidata length next to the length "
         "measured on the OpenStreetMap track.",
         used_for=["Role-play travel: railway line names and official lengths"],
         files=[(sparql(Q_RAIL_LINES), "rail_lines.json")]),
]
