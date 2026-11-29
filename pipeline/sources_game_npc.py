"""Sources of the role-play personas (web/data/game/npc.json, pipeline/build/game_npc.py, phase G5b). The builder also
reads the NSO yearbook appendix (data/stats/p34, "nso_yearbook"), the 2024 intercensal survey's age table
(data/stats/midcensus2024, "nso_midcensus2024"), PX-Web V02.42 and cities.json (the former provinces)."""

SOURCES = [
    dict(id="wikipedia_vi_surnames", title="Họ người Việt Nam (Vietnamese surnames)", publisher="Wikipedia (Vietnamese)",
         homepage="https://vi.wikipedia.org/wiki/H%E1%BB%8D_ng%C6%B0%E1%BB%9Di_Vi%E1%BB%87t_Nam", license="CC BY-SA 4.0",
         description="The table of the 16 most common Vietnamese surnames with their share of the population, from the "
         "book \"100 họ phổ biến ở Việt Nam\" (Nhà xuất bản Khoa học Xã hội, 2022) as cited on the page; Hoàng / Huỳnh and "
         "Vũ / Võ share one row (one Hán character, two regional spellings).",
         used_for=["Role-play: surnames of the generated (fictional) locals, weighted by the table"],
         files=[("https://vi.wikipedia.org/w/index.php?title=H%E1%BB%8D_ng%C6%B0%E1%BB%9Di_Vi%E1%BB%87t_Nam&action=raw",
                 "ho_nguoi_viet_nam.wiki")]),
]
