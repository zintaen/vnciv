How the faces of QCVN 41:2024's signs were taken from the gazette. Needed again only for a new edition; the published faces are web/data/signs.

Work folder (copy this one outside the repository, the gazette's pages are not kept here):
  pages/rNNN.png  the gazette's 425 pages at 300 dpi      pic/CODE.png  the figure of each code cut from the page named in pics.json, grid lines removed
  font/qcvn41-gt1.ttf, -gt2.ttf   from: python mkfont.py ktab.json FOLDER-OF-DINISH OUT
  list.json  codes, names, pages     zsize.json  plate sizes in z     size2, low, boxfix  where each drawing stands on its page (appendix M)
  texts.json  text rows read from the drawings     b1, b2  areas of variable text to clear

  python build.py [CODE ...]                                   faces.json (vec.py: greys to flat layers and outlines; faces.py: text rows, borders)
  python ie.py                                                 the expressway signs, from the measures printed in appendix P
  python ../table.py list.json faces.json zsize.json            web/data/signs
  python ../check.py PAGES URL                                  every face against the drawing -> checked.json (then tests/test_signs.py)

Needs numpy, scipy, opencv-python-headless, pillow, potracer, pymupdf, fonttools.
