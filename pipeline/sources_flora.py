"""Sources of the flora & seasons data (web/data/flora*.json, pipeline/build/ext_flora.py, phase N1).

Mangroves (Global Mangrove Watch v3), seasonal greenness (MODIS NDVI monthly through NASA GIBS), main crops (MapSPAM
2010 grid; NSO yearbook national perennial areas), official forest status by province (NSO yearbook 2025 appendix,
already registered as nso_yearbooks_2019_2024), flower & fruit seasons quoted from Vietnamese Wikipedia, street and
landmark trees (OpenStreetMap), and plants recorded per province (GBIF, CC0 / CC BY only) with the plants endemic to
Vietnam (Kew's World Checklist of Vascular Plants)."""
from urllib.parse import quote

from .sources import overpass

ZEN = "https://zenodo.org/records/6894273/files/"
DV = "https://dataverse.harvard.edu/api/access/datafile/"

# NDVI: MODIS Terra L3 monthly NDVI rendered by NASA GIBS (WMS, EPSG:4326, colour-mapped PNG; the GIBS colormap XML
# gives each colour's NDVI bin, so the PNG inverts exactly). Window and years of the climatology:
NDVI_BBOX = (8.0, 102.0, 24.0, 110.0)  # lat0, lon0, lat1, lon1 (mainland and coastal islands)
NDVI_RES = 0.05  # degrees per pixel
NDVI_YEARS = range(2015, 2025)
GIBS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0" \
       "&LAYERS=MODIS_Terra_L3_NDVI_Monthly&CRS=EPSG:4326&FORMAT=image/png"


def _ndvi_files():
    la0, lo0, la1, lo1 = NDVI_BBOX
    w, h = round((lo1 - lo0) / NDVI_RES), round((la1 - la0) / NDVI_RES)
    q = f"{GIBS}&BBOX={la0},{lo0},{la1},{lo1}&WIDTH={w}&HEIGHT={h}"
    return [(f"{q}&TIME={y}-{m:02d}-01", f"ndvi_{y}_{m:02d}.png") for y in NDVI_YEARS for m in range(1, 13)]


# GBIF: plant (kingdomKey 6) records with coordinates inside each GADM 4.1 province of Viet Nam (the 63 former
# provinces, VNM.1_1 … VNM.63_1), CC0 and CC BY datasets only; facet = species keys (no records or coordinates kept).
GBIF_Q = ("https://api.gbif.org/v1/occurrence/search?country=VN&kingdomKey=6&license=CC0_1_0&license=CC_BY_4_0"
          "&occurrenceStatus=PRESENT&hasGeospatialIssue=false&limit=0")


def _gbif_files():
    out = [("https://api.gbif.org/v1/geocode/gadm/VNM/subdivisions", "gadm_vnm_subdivisions.json"),
           (GBIF_Q + "&facet=gadmLevel1Gid&facetLimit=300", "plants_by_gadm1.json")]
    out += [(f"{GBIF_Q}&gadmLevel1Gid=VNM.{i}_1&facet=speciesKey&facetLimit=30000", f"species_VNM.{i}_1.json")
            for i in range(1, 64)]
    return out


_WP = "https://vi.wikipedia.org/w/api.php?action=query&format=json&redirects=1&"


def wp_file(title):
    return "".join(c if c.isalnum() else "_" for c in title.lower()).strip("_")[:60] + ".json"


# Vietnamese Wikipedia articles quoted for flower and fruit seasons (pipeline/build/ext_flora.py SIGHTS)
WIKI_VI = ["Phượng vĩ", "Hải Phòng", "Vải (thực vật)", "Thanh Hà (huyện)", "Lục Ngạn (huyện)"]

OSM = dict(publisher="OpenStreetMap contributors (via Overpass API)", homepage="https://www.openstreetmap.org/",
           license="ODbL 1.0 (© OpenStreetMap contributors)")

SOURCES = [
    dict(id="gmw_v3", title="Global Mangrove Watch (1996–2020) version 3.0", publisher="Bunting et al. 2022, Aberystwyth "
         "University / soloEO / JAXA / Wetlands International / The Nature Conservancy (Zenodo record 6894273)",
         homepage="https://zenodo.org/records/6894273", license="CC BY 4.0",
         description="Global mangrove extent maps for 1996 and 2020 (1°×1° GeoTIFF tiles, 0.8 arc-second ≈ 25 m pixels; "
         "1 = mangrove), and the per-country area statistics. Read into mangrove hectares per map hex for 1996 and 2020.",
         used_for=["Flora: mangrove forests per hex (1996 and 2020)"],
         files=[(ZEN + "gmw_v3_2020_gtiff.zip?download=1", "gmw_v3_2020_gtiff.zip"),
                (ZEN + "gmw_v3_1996_gtiff.zip?download=1", "gmw_v3_1996_gtiff.zip"),
                (ZEN + "gmw_v3_country_statistics_ha.xlsx?download=1", "gmw_v3_country_statistics_ha.xlsx"),
                (ZEN + "README.txt?download=1", "README.txt")]),
    dict(id="gibs_modis_ndvi", nature="modelled", nature_note="index computed from satellite reflectance, composited over each month; not a ground measurement of vegetation", title="MODIS Terra L3 NDVI monthly (MOD13C2), via NASA GIBS", publisher="NASA LP DAAC / "
         "NASA Global Imagery Browse Services (GIBS)", homepage="https://www.earthdata.nasa.gov/data/tools/gibs",
         license="Public domain (NASA data, no restrictions; cite NASA GIBS and the MODIS NDVI product)",
         description=f"Monthly NDVI images for {NDVI_YEARS[0]}–{NDVI_YEARS[-1]} over {NDVI_BBOX[1]:g}–{NDVI_BBOX[3]:g}°E, "
         f"{NDVI_BBOX[0]:g}–{NDVI_BBOX[2]:g}°N at {NDVI_RES:g}° (WMS GetMap, colour-mapped PNG) and the GIBS colormap "
         "that turns each colour back into its NDVI bin (0.005 wide). Averaged into a monthly climatology per hex.",
         used_for=["Flora: seasonal greenness per hex and month"],
         files=_ndvi_files() + [("https://gibs.earthdata.nasa.gov/colormaps/v1.3/MODIS_L3_NDVI.xml", "MODIS_L3_NDVI.xml")]),
    dict(id="mapspam_2010", title="Spatial Production Allocation Model (SPAM) 2010 v2.0, global physical area",
         publisher="IFPRI (International Food Policy Research Institute), Harvard Dataverse doi:10.7910/DVN/PRFF8V",
         homepage="https://doi.org/10.7910/DVN/PRFF8V", license="CC BY 4.0 (IFPRI terms of use)",
         description="Physical crop area (land under the crop, each field counted once however many seasons) per crop on a 5 arc-minute grid (≈ 9 km), all technologies, year 2010 (the newest "
         "SPAM that downloads without a guestbook form). Read for rice, coffee (arabica + robusta), tea, sugarcane, "
         "cassava, maize, coconut, banana, tropical fruit and vegetables. IFPRI asks adaptations to say: \"This data was provided by the "
         "International Food Policy Research Institute (IFPRI). IFPRI bears no responsibility for the analyses or "
         "interpretations of the data presented here.\"",
         used_for=["Flora: main crops per hex"],
         files=[(DV + "3985010", "spam2010v2r0_global_phys_area.geotiff.zip"), (DV + "3984174", "ReadMe_v2r0_Global.txt")]),
    dict(id="gbif_flora", title="GBIF occurrence search API: plant records per province of Viet Nam (CC0 and CC BY only)",
         publisher="GBIF.org (Global Biodiversity Information Facility) and the publishing institutions",
         homepage="https://www.gbif.org/occurrence/search?country=VN&taxon_key=6&license=CC0_1_0&license=CC_BY_4_0",
         license="CC0 1.0 / CC BY 4.0 (per dataset; CC BY-NC records are excluded by the query)",
         description="Plant (kingdom Plantae) occurrence records in Viet Nam without geospatial issues, counted per GADM "
         "4.1 province (the 63 former provinces) and the species recorded in each (facet speciesKey). No coordinates or "
         "records are kept. Cite as: GBIF.org, occurrence search, accessed on the date in data/raw/gbif_flora/manifest.json.",
         used_for=["Flora: plant species recorded per province, endemic plants recorded"], files=_gbif_files()),
    dict(id="wcvp", title="World Checklist of Vascular Plants (WCVP), names and distributions",
         publisher="Royal Botanic Gardens, Kew (Govaerts et al. 2021, Scientific Data 8:215)",
         homepage="https://sftp.kew.org/pub/data-repositories/WCVP/", license="CC BY 4.0",
         description="Accepted vascular plant species and their native / introduced areas in the World Geographical "
         "Scheme for Recording Plant Distributions (WGSRPD level 3; Vietnam = VIE). A species counts as endemic to Vietnam "
         "when its only native area is VIE. Matched by scientific name to the GBIF backbone (species/match API).",
         used_for=["Flora: plants endemic to Vietnam, and which of them GBIF records place in each province"],
         files=[("https://sftp.kew.org/pub/data-repositories/WCVP/wcvp.zip", "wcvp.zip")]),
    dict(id="wikipedia_vi_flora", title="Vietnamese Wikipedia: flower and fruit seasons",
         publisher="Wikipedia tiếng Việt", homepage="https://vi.wikipedia.org/", license="CC BY-SA 4.0",
         description="Month ranges of flowering and fruiting, each quoted word for word from the article (the build checks "
         "that the quote is in the downloaded text): Phượng vĩ (Hải Phòng's flame-tree festival in May), Vải (thực vật) "
         "(litchi flowers in March, ripe mid-June to mid-July, at Lục Ngạn and Thanh Hà); the coordinates of the "
         "articles Hải Phòng, Thanh Hà (huyện) and Lục Ngạn (huyện) place them.",
         used_for=["Flora: flower and fruit seasons"],
         files=[(_WP + "prop=extracts|pageprops|coordinates&explaintext=1&titles=" + quote(t), wp_file(t)) for t in WIKI_VI]),
    dict(id="osm_trees", title="OpenStreetMap trees of Vietnam (single trees, tree rows, natural monuments)", **OSM,
         description="Every single tree mapped as natural=tree (position and tags: species, genus, species:vi, name, "
         "leaf_type, denotation), the centres of tree rows (natural=tree_row) and features tagged "
         "denotation=natural_monument (landmark trees). Coverage depends on mappers: a few city districts are mapped tree "
         "by tree, most of the country is not, and very few trees carry a species.",
         used_for=["Flora: street trees per city, landmark trees"],
         files=[(overpass('node["natural"="tree"](area.vn);out qt;', 600), "trees.json"),
                (overpass('way["natural"="tree_row"](area.vn);out center tags qt;', 600), "tree_rows.json"),
                (overpass('nwr["denotation"="natural_monument"](area.vn);out center tags qt;', 300), "natural_monuments.json")]),
]
