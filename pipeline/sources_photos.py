"""Sources of the place photos (web/data/photos.json, pipeline/build/ext_photos.py, stream B6): the image of each place
is the one Wikidata names (property P18, else the lead image of its Wikipedia article), and only a Wikimedia Commons file
whose own licence metadata says CC0, public domain, CC BY or CC BY-SA is kept. The pictures are not downloaded or copied:
the browser shows Commons' own thumbnails. API answers are cached in data/raw/photos/ with the date they were fetched."""
SOURCES = [
    dict(id="wikimedia_commons_photos", title="Wikimedia Commons: photographs of places (free licences only)",
         publisher="Wikimedia Commons contributors (each photo's author is shown with it)",
         homepage="https://commons.wikimedia.org/", license="CC0, public domain, CC BY 2.0-4.0 or CC BY-SA 2.0-4.0, per file",
         description="One photograph per place where Wikidata (P18) or the place's Wikipedia article gives one and Commons' "
         "licence data for the file allows reuse including commercial use and derivatives (no NC, ND, non-free, or files with "
         "a personality-rights or other restriction template). Author, licence and file page are stored with every photo and "
         "shown under it. Images are hot-linked from upload.wikimedia.org, not rehosted.",
         used_for=["Photos on the cards of wonders, relics, regional life, wildlife, provinces, peaks, passes, lakes and "
                   "role-play cities"], files=[]),
]
