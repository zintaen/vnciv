"""Sources for the communestats stream, part 2: ethnic-minority and mountain area classification of each commune
(2026–2030).

The Ministry of Ethnic and Religious Affairs (Bộ Dân tộc và Tôn giáo) publishes, under Decree 272/2025/NĐ-CP, the
national list of communes in ethnic-minority and mountain areas with their region (khu vực I, II, III) for 2026–2030:
Decisions 60/QĐ-BDTTG (29 Jan 2026, 26 provinces) and 104/QĐ-BDTTG (27 Feb 2026, 6 more), amended by
255/QĐ-BDTTG (8 May 2026, 19 provinces). Each province's list is a signed PDF with a text layer, linked from the
ministry's notice page. Decisions 803 and 871/QĐ-BDTTG (Sept/Oct 2026) list villages (thôn) only and are not used.
"""
NOTICE = ("http://www.cema.gov.vn/thong-bao/danh-sach-thon-xa-vung-dtts-mn-xa-khu-vuc-i-ii-iii-giai-doan-2026-"
          "2030.htm")

DTTS_FILES = [
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/11192078_60-Q%C4%90-BDTTG_02022026_26-02-05.pdf', 'qd60.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/11223327_1.%20Tuy%C3%AAn%20Quang%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_TQU.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/11241719_2.%20Th%C3%A1i%20Nguy%C3%AAn%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_TNG.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/11245173_3.%20L%C3%A0o%20Cai%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_LCA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/11252411_4.%20Ph%C3%BA%20Th%E1%BB%8D%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_PTH.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14310039_5.%20%20Lai%20Ch%C3%A2u%202%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_LCH.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14310045_6.%20%C4%90i%E1%BB%87n%20Bi%C3%AAn%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_DBI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14310095_7.%20S%C6%A1n%20La%202%20%28x%C3%A3%29%20.signed_26-02-05.pdf', 'qd60_SLA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14332782_8.%20Cao%20B%C4%83ng%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_CBA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14335946_9.%20Bac%20Ninh%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_BNI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14351456_10.%20Quang%20Ninh%202%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_QNI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14355719_11.%20Hai%20Ph%C3%B2ng%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_HPH.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14364364_12.%20Ninh%20Binh%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_NBI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14372640_13.%20Thanh%20Ho%C3%A1%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_THO.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14381168_14.%20Ngh%E1%BB%87%20An%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_NAN.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14385262_15.%20H%C3%A0%20T%C4%A9nh%202%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_HTI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14392928_16.%20Hu%E1%BA%BF%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_HUE.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14400788_17.%20TP%20%C4%90%C3%A0%20N%E1%BA%B5ng%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_DNA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14404448_18.%20Qu%E1%BA%A3ng%20Ng%C3%A3i%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_QNG.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14412452_19.%20Gia%20Lai%202%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_GLA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14415695_20.%20Khanh%20Ho%C3%A0%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_KHO.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14430024_21.%20L%C3%A2m%20%C4%90%E1%BB%93ng%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_LDO.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14433621_22.%20%C4%90%E1%BA%AFk%20L%E1%BA%AFk%202%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_DLA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14440685_23.%20An%20Giang%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_AGI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14444678_24.%20C%C3%A0%20Mau%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_CMA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14451770_25.%20C%E1%BA%A7n%20Th%C6%A1%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_CTH.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/02/05/14455220_26.%20V%C4%A9nh%20Long%202%20%28x%C3%A3%29.signed_26-02-05.pdf', 'qd60_VLO.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/03/09/10581034_104-Q%C4%90-BDTTG_27022026_26-03-09.pdf', 'qd104.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/03/09/10581066_1.%20L%E1%BA%A1ng%20S%C6%A1n%20%28x%C3%A3%29.signed_26-03-09.pdf', 'qd104_LSO.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/03/09/11023890_2.%20H%C3%A0%20N%E1%BB%99i%20%28x%C3%A3%29.signed_26-03-09.pdf', 'qd104_HN.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/03/09/11063396_3.%20%C4%90%E1%BB%93ng%20Nai%20%28x%C3%A3%29.signed_26-03-09.pdf', 'qd104_DNI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/03/09/11023839_4.%20Qu%E1%BA%A3ng%20Tr%E1%BB%8B%20%28x%C3%A3%29.signed_26-03-09.pdf', 'qd104_QTR.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/03/09/11024010_5.%20T%C3%A2y%20Ninh%28x%C3%A3%29.signed_26-03-09.pdf', 'qd104_TNI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/03/09/11023946_6.%20TP%20H%E1%BB%93%20Ch%C3%AD%20Minh%20%28X%C3%A3%29.signed_26-03-09.pdf', 'qd104_HCM.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16324241_211-Q%C4%90-BDTTG_10042026_26-07-23.pdf', 'qd211.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16363464_255-Q%C4%90-BDTTG_08052026_26-07-23.pdf', 'qd255.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16404427_1.%20T%E1%BB%88NH%20TUYEN%20QUANG.signed_26-07-23.pdf', 'qd255_TQU.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16404338_2.%20T%E1%BB%88NH%20TH%C3%81I%20NGUY%C3%8AN.signed_26-07-23.pdf', 'qd255_TNG.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16404429_3.%20T%E1%BB%88NH%20L%C3%80O%20CAI.signed_26-07-23.pdf', 'qd255_LCA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16402244_4.%20T%E1%BB%88NH%20PH%C3%9A%20TH%E1%BB%8C.signed_26-07-23.pdf', 'qd255_PTH.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16402244_5.%20T%E1%BB%88NH%20LAI%20CH%C3%82U.signed_26-07-23.pdf', 'qd255_LCH.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16402291_6.%20T%E1%BB%88NH%20S%C6%A0N%20LA.signed_26-07-23.pdf', 'qd255_SLA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16402220_7.%20T%E1%BB%88NH%20CAO%20B%E1%BA%B0NG.signed_26-07-23.pdf', 'qd255_CBA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16402274_8.%20T%E1%BB%88NH%20QU%E1%BA%A2NG%20NINH.signed_26-07-23.pdf', 'qd255_QNI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16400139_9.%20T%E1%BB%88NH%20NGH%E1%BB%86%20AN%202%20%28x%C3%A3%29.signed_26-07-23.pdf', 'qd255_NAN.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16400196_10.%20TH%C3%80NH%20PH%E1%BB%90%20HU%E1%BA%BE.signed_26-07-23.pdf', 'qd255_HUE.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16400124_11.%20TH%C3%80NH%20PH%E1%BB%90%20%C4%90%C3%80%20N%E1%BA%B4NG.signed_26-07-23.pdf', 'qd255_DNA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16400161_12.%20T%E1%BB%88NH%20GIA%20LAI.signed_26-07-23.pdf', 'qd255_GLA.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16400147_13.%20T%E1%BB%88NH%20KH%C3%81NH%20HO%C3%80%202%20%28x%C3%A3%29.signed_26-07-23.pdf', 'qd255_KHO.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16394083_14.%20T%E1%BB%88NH%20L%E1%BA%A0NG%20S%C6%A0N.signed_26-07-23.pdf', 'qd255_LSO.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16394026_15.%20TH%C3%80NH%20PH%E1%BB%90%20H%C3%80%20N%E1%BB%98I.signed_26-07-23.pdf', 'qd255_HN.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16394026_16.%20T%E1%BB%88NH%20%C4%90%E1%BB%92NG%20NAI.signed_26-07-23.pdf', 'qd255_DNI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16551463_17.%20T%E1%BB%88NH%20T%C3%82Y%20NINH.signed_26-07-23.pdf', 'qd255_TNI.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16551477_18.%20TH%C3%80NH%20PH%E1%BB%90%20HCM.signed_26-07-23.pdf', 'qd255_HCM.pdf'),
    ('http://files.ubdt.gov.vn/files/ecm/source_files/2026/07/23/16551477_19.%20TP.%20C%E1%BA%A6N%20TH%C6%A0.signed_26-07-23.pdf', 'qd255_CTH.pdf'),
]

SOURCES = [
    dict(id="bdttg_dtts_2026",
         title="Danh sách xã vùng đồng bào dân tộc thiểu số và miền núi, xã khu vực I, II, III giai đoạn 2026–2030",
         publisher="Ministry of Ethnic and Religious Affairs of Vietnam (Bộ Dân tộc và Tôn giáo)",
         homepage=NOTICE,
         license="Official administrative documents of the State, not protected by copyright (Law on Intellectual "
                 "Property, Article 15); used with attribution",
         description="For each commune-level unit in an ethnic-minority or mountain area: its region (khu vực I, II "
                     "or III; khu vực III are the especially disadvantaged communes) and whether it is in the ethnic-"
                     "minority area, the mountain area or both, as listed for 2026–2030 by Decisions 60/QĐ-BDTTG "
                     "(29 January 2026) and 104/QĐ-BDTTG (27 February 2026), with the amendments of 255/QĐ-BDTTG "
                     "(8 May 2026); and Decision 211/QĐ-BDTTG (10 April 2026), the list of provinces. Units not "
                     "listed are outside these areas.",
         used_for=["Communes & wards layer", "Ethnic-minority and mountain communes"],
         files=DTTS_FILES),
]
