"""Sources of the livelihoods stream (web/data/livelihood.json, pipeline/build/ext_livelihood.py, phase N3).

Fishing effort: Global Fishing Watch's open Zenodo release (CC BY-NC 4.0, no account needed), aggregated grid only.
Weekly markets: days quoted word for word from Vietnamese Wikipedia (the build checks each quote is in the downloaded
text) and OpenStreetMap opening_hours (osm_poi markets.json, already downloaded by the poi stream). Craft villages come
from web/data/game/culture.json; salt fields, ponds, fishing harbours, ports and provincial fishery output are read
from the files that already carry them (land.json, flows.json, infrastructure.json, indicators.json) and are not copied."""
from urllib.parse import quote

GFW_REC = "https://zenodo.org/api/records/14982712/files/"
GFW_YEAR = 2024
_WP = ("https://vi.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&redirects=1"
       "&prop=extracts|pageprops&explaintext=1&ppprop=wikibase_item&titles=")
WIKI_VI = ["Chợ phiên Bắc Hà", "Chợ phiên Cán Cấu", "Chợ phiên Cốc Ly", "Sín Chéng", "Chợ Khau Vai", "Chợ tình Sa Pa",
           "Bắc Kạn (tỉnh)"]
WD_QIDS = ["Q10748777", "Q10748812"]  # Chợ Khau Vai, Chợ tình Sa Pa: no OpenStreetMap market of that name
WD_API = "https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=claims|labels&languages=vi|en&ids="


def wiki_file(title):
    return "".join(c if c.isalnum() else "_" for c in title.lower()).strip("_")[:60] + ".json"


SOURCES = [
    dict(id="gfw_fishing_effort", nature="modelled", nature_note="fishing hours inferred by a machine-learning model from AIS vessel tracks; only AIS-equipped vessels", title="Global Fishing Watch: Global AIS-based Apparent Fishing Effort Dataset, v3.0 "
         "(monthly, 0.1°, by flag and gear)", publisher="Global Fishing Watch (Zenodo, doi:10.5281/zenodo.14982712)",
         homepage="https://doi.org/10.5281/zenodo.14982712", license="CC BY-NC 4.0 (non-commercial use only)",
         description=f"Apparent fishing hours of AIS-equipped fishing vessels per 0.1° cell and month of {GFW_YEAR}, "
         "summed over flags and gears, cropped to the atlas's map box; no vessel, MMSI or flag data is kept. Most of "
         "Viet Nam's small boats carry no AIS, so the grid shows the AIS-equipped (larger, often offshore) fleets, not "
         "all fishing. Cite as: Global Fishing Watch. 2025. Global AIS-based Apparent Fishing Effort Dataset, Version 3.0.",
         used_for=["Livelihoods: fishing-effort grid (non-commercial)"],
         files=[(GFW_REC + f"fleet-monthly-csvs-10-v3-{GFW_YEAR}.zip/content", f"fleet-monthly-csvs-10-v3-{GFW_YEAR}.zip"),
                (GFW_REC + "README-fleet-v3.txt/content", "README-fleet-v3.txt"),
                (GFW_REC + "README-known-issues-v3.txt/content", "README-known-issues-v3.txt")]),
    dict(id="wikipedia_livelihood", title="Wikipedia (Vietnamese): highland market days", publisher="Wikipedia contributors",
         homepage="https://vi.wikipedia.org/", license="CC BY-SA 4.0",
         description="Sentences quoted word for word (with attribution) for the day each market meets: " + "; ".join(WIKI_VI) + ".",
         used_for=["Livelihoods: weekly market days"], files=[(_WP + quote(t), wiki_file(t)) for t in WIKI_VI]),
    dict(id="wikidata_livelihood", title="Wikidata: markets without an OpenStreetMap point", publisher="Wikidata",
         homepage="https://www.wikidata.org/", license="CC0 1.0",
         description="Coordinates (P625) and labels of Chợ Khau Vai and Chợ tình Sa Pa.",
         used_for=["Livelihoods: market positions"], files=[(WD_API + "|".join(WD_QIDS), "markets.json")]),
]
