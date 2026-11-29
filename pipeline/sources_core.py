"""Sources of the world core (web/data/core/*, pipeline/build/core_*.py). The road graph reads the OpenStreetMap extract
"h3_osm_vietnam" (pipeline/sources_h3.py) and cites Law 36/2024/QH15 "law36_2024" (pipeline/sources_depth.py)."""

QCVN41 = "https://hethongphapluat.com/quy-chuan-ky-thuat-quoc-gia-qcvn-41-2024-bgtvt-ve-bao-hieu-duong-bo/dieu-{n}"

SOURCES = [
    dict(id="core_qcvn41_2024", title="QCVN 41:2024/BGTVT, National technical regulation on road signs and signals "
         "(issued with Circular 51/2024/TT-BGTVT, in force 1 Jan 2025)",
         publisher="Ministry of Transport of Viet Nam (Bộ Giao thông vận tải); article pages as published by "
         "hethongphapluat.com", homepage="https://hethongphapluat.com/quy-chuan-ky-thuat-quoc-gia-qcvn-41-2024-bgtvt-ve-bao-hieu-duong-bo",
         license="Legal normative document: not protected by copyright (Law on Intellectual Property, Art. 15); the "
         "pages are the publisher's, used only to read the regulation's text",
         description="Quy chuẩn kỹ thuật quốc gia về báo hiệu đường bộ: Art. 11 (the five sign groups), Art. 12 (sizes; "
         "red rims of round and triangular signs), Art. 22 (prohibition sign codes P.xxx and names, e.g. P.102 Cấm đi "
         "ngược chiều, P.104 Cấm xe máy, P.123a/b Cấm rẽ trái/phải, P.124a Cấm quay đầu xe, P.127 Tốc độ tối đa cho "
         "phép), Art. 29 (warning signs: equilateral triangles), Art. 33 (mandatory signs: round or rectangular, blue "
         "with white figures), Art. 38 (guide signs: square or rectangular, blue with white figures and text). The "
         "road graph's sign codes and the placeholder sign shapes follow these articles; the art is drawn by vnciv.",
         used_for=["World core roads: traffic sign codes and placeholder shapes, street-name plates"],
         files=[(QCVN41.format(n=n), f"dieu-{n}.html") for n in (11, 12, 22, 29, 33, 38)]),
]
