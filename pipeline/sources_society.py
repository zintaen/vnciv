"""Sources of the society stream (ethnic groups, crops, history)."""

CENSUS_URL = "https://www.nso.gov.vn/wp-content/uploads/2019/12/Ket-qua-toan-bo-Tong-dieu-tra-dan-so-va-nha-o-2019.pdf"

SOURCES = [
    dict(id="nso_census2019", title="Completed results of the 2019 Population and Housing Census",
         publisher="National Statistics Office of Vietnam (NSO, formerly GSO)",
         homepage="https://www.nso.gov.vn/du-lieu-va-so-lieu-thong-ke/2020/11/ket-qua-toan-bo-tong-dieu-tra-dan-so-va-nha-o-nam-2019/",
         license="No licence stated; official statistics, reused with attribution",
         description="Kết quả toàn bộ Tổng điều tra dân số và nhà ở năm 2019 (census day 1 April 2019), Table 2: "
         "population by ethnic group (54 groups, plus foreigners and not stated) for the nation, the 6 regions and the "
         "63 provinces of the time. Parsed by pipeline/nso/census2019.py into data/stats/census2019/; every province's "
         "groups add up to its total and every group's provinces add up to the national row.",
         used_for=["Largest ethnic group lens", "Ethnic minority share lens", "Ethnic groups in the province panels"],
         files=[(CENSUS_URL, "Ket-qua-toan-bo-Tong-dieu-tra-dan-so-va-nha-o-2019.pdf")]),
]
