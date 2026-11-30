// Vietnamese translations of the N1–N4 map layers (wave n14: ext/flora, ext/sacred, ext/livelihood, ext/nature).
// Keys are the exact English strings passed to t() (and the natureNote of their switches, translated by app/provenance.js).
// Keys translated elsewhere are not repeated here. The strings only the layers draw (once a switch is on) are in
// vi-n14-layers.js, which the layers load with themselves (i18n.js addDict).
export default {
  // --- flora (ext/flora: greenness, crops, mangroves, blooms, trees)
  "Seasonal greenness": "Độ xanh theo mùa",
  "How green the land is in the map's month: MODIS satellite NDVI, the mean of each calendar month over 2015–2024 (NASA). Brown = dry or bare, deep green = dense vegetation.": "Mặt đất xanh đến đâu trong tháng đang xem trên bản đồ: chỉ số NDVI từ vệ tinh MODIS, trung bình của từng tháng trong giai đoạn 2015–2024 (NASA). Màu nâu là đất khô hoặc trống, màu xanh đậm là thảm thực vật dày.",
  "Crops, mangroves and blooms": "Cây trồng, rừng ngập mặn và mùa hoa",
  "From the region view: the largest crop of each hex (MapSPAM 2010), rice in its season's colour, mangroves (Global Mangrove Watch 2020); flower and fruit seasons only in their quoted months; heritage and landmark trees close in (OpenStreetMap).": "Từ góc nhìn vùng: cây trồng chiếm nhiều diện tích nhất ở mỗi ô (MapSPAM 2010), lúa mang màu của mùa vụ, rừng ngập mặn (Global Mangrove Watch 2020); mùa hoa, mùa quả chỉ hiện đúng những tháng được nguồn dẫn nêu; cây di sản và cây cổ thụ có tên khi phóng to (OpenStreetMap).",
  "Crop areas from MapSPAM 2010 (a model); mangroves from Global Mangrove Watch (satellite); how many plants are drawn and where inside a hex is illustrative": "Diện tích cây trồng lấy từ MapSPAM 2010 (một mô hình); rừng ngập mặn từ Global Mangrove Watch (vệ tinh); số cây được vẽ và vị trí của chúng trong mỗi ô chỉ mang tính minh hoạ",
  "Coconut": "Dừa",
  // --- sacred (ext/sacred: lighthouses, waterfalls, waterways, worship days, heritage)
  "Lighthouse": "Hải đăng",
  "Waterfall": "Thác nước",
  "{n} ha": "{n} ha",
  "Ferry": "Bến đò",
  "Flag tower": "Cột cờ",
  "Old house": "Nhà cổ",
  "Lighthouses": "Hải đăng",
  "Lighthouses mapped in OpenStreetMap (seamark tags). At night each flashes its own light character (flash pattern, colour, period) when Effects are on.": "Các ngọn hải đăng có trên OpenStreetMap (thẻ seamark). Về đêm, khi bật Hiệu ứng, mỗi ngọn chớp đúng đặc tính ánh sáng của mình (kiểu chớp, màu, chu kỳ).",
  "Places, colours, periods and flash groups are mapped; the timing inside a period is illustrative unless the light has a mapped sequence.": "Vị trí, màu, chu kỳ và nhóm chớp lấy từ dữ liệu bản đồ; nhịp chớp bên trong mỗi chu kỳ là minh hoạ, trừ khi đèn có trình tự chớp được ghi lại.",
  "Ferry crossings": "Bến đò, bến phà",
  "Ferry and boat crossings mapped in OpenStreetMap, from river ferries (đò, phà) to island boats. With Effects on a boat crosses each route.": "Các tuyến đò, phà và tàu khách có trên OpenStreetMap, từ đò ngang qua sông đến tàu ra đảo. Khi bật Hiệu ứng, mỗi tuyến có một con thuyền qua lại.",
  "The routes are mapped; the boats, their kind and timing are illustrative.": "Tuyến lấy từ dữ liệu bản đồ; con thuyền, loại thuyền và giờ chạy là minh hoạ.",
  "Waterfalls": "Thác nước",
  "Waterfalls mapped in OpenStreetMap.": "Các thác nước có trên OpenStreetMap.",
  "Canals and streams": "Kênh rạch và suối",
  "Canals (closer in) and streams (closest) mapped in OpenStreetMap, under the main rivers.": "Kênh rạch (khi phóng to) và suối (khi phóng to hơn nữa) có trên OpenStreetMap, nằm dưới các sông chính.",
  "Worship days": "Ngày lễ ở nơi thờ tự",
  "Crowds at places of worship on the days their sources name: mùng 1 and rằm, Tết, Buddha's birthday, Vu Lan, Sunday Mass, Christmas, Katê and Khmer New Year. Nothing shows on other days.": "Cảnh đông người ở chùa, đền, đình, nhà thờ… vào những ngày nguồn dẫn nêu: mùng 1 và rằm, Tết, Phật Đản, Vu Lan, thánh lễ Chúa nhật, Giáng sinh, lễ Katê và Tết Chôl Chnăm Thmây. Những ngày khác không hiện gì.",
  "The days are quoted; the crowds are illustrative.": "Ngày lễ có trích dẫn nguồn; cảnh đông người là minh hoạ.",
  "Memorials and heritage": "Di tích và tưởng niệm",
  "Martyrs' cemeteries, royal tombs, Cham towers, flag towers, old houses and old wells (OpenStreetMap) and the listed national relics placed from Wikipedia (the special national relics have their own switch).": "Nghĩa trang liệt sĩ, lăng mộ, tháp Chăm, cột cờ, nhà cổ và giếng cổ (OpenStreetMap) cùng các di tích quốc gia được xếp hạng, đặt theo Wikipedia (di tích quốc gia đặc biệt có công tắc riêng).",
  // --- livelihood (ext/livelihood: market days, fishing effort, crafts at work)
  "Market days": "Chợ phiên",
  "Markets that meet on given weekdays (highland chợ phiên, a love market, a weekend night market), their days quoted from Vietnamese Wikipedia and OpenStreetMap opening hours. People gather only on the market's morning, and walk in the afternoon before; crowds and hours without a source are illustrative.": "Những chợ họp vào ngày cố định trong tuần (chợ phiên vùng cao, chợ tình, chợ đêm cuối tuần), ngày họp trích từ Wikipedia tiếng Việt và giờ mở cửa trên OpenStreetMap. Người đi chợ chỉ đông vào buổi sáng ngày phiên, và lục tục kéo về từ chiều hôm trước; đám đông và giờ họp không có nguồn là minh hoạ.",
  "Market days and places are quoted from their sources; the crowds are illustrative.": "Ngày họp và vị trí chợ lấy theo nguồn; đám đông là minh hoạ.",
  "Fishing effort": "Cường độ đánh bắt cá",
  "Apparent fishing hours of AIS-equipped vessels in 2024 (Global Fishing Watch, CC BY-NC 4.0: non-commercial use only). Far out the map's month, closer in the whole year at 0.1°. Most small Vietnamese boats carry no AIS. Boats drawn close in are illustrative.": "Số giờ đánh bắt ước tính của tàu có lắp AIS năm 2024 (Global Fishing Watch, CC BY-NC 4.0: chỉ dùng phi thương mại). Nhìn xa: theo tháng đang xem trên bản đồ; lại gần: cả năm, ô 0,1°. Phần lớn tàu cá nhỏ của Việt Nam không lắp AIS. Thuyền vẽ khi phóng gần là minh hoạ.",
  "Global Fishing Watch's machine-learning model on AIS tracks; CC BY-NC 4.0: non-commercial use only.": "Mô hình học máy của Global Fishing Watch dựa trên hải trình AIS; CC BY-NC 4.0: chỉ dùng phi thương mại.",
  // --- nature (ext/nature: fires, night lights, PM2.5, earthquakes, reefs)
  "Fires seen from space (7 days)": "Đám cháy nhìn từ vệ tinh (7 ngày)",
  "Active-fire detections of the VIIRS satellites (NASA FIRMS, 375 m pixels) in the last 7 days of the snapshot, coloured by age. A detection is a hot pixel: field and forest burning, but also flares and factories; clouds hide fires.": "Các điểm cháy do vệ tinh VIIRS phát hiện (NASA FIRMS, điểm ảnh 375 m) trong 7 ngày gần nhất của bản chụp dữ liệu, tô màu theo độ mới. Mỗi điểm là một điểm ảnh nóng: đốt đồng, cháy rừng, nhưng cũng có thể là đuốc khí hay nhà máy; mây che thì không thấy cháy.",
  "Satellite night lights 2014 / 2024": "Ánh đèn đêm từ vệ tinh 2014 / 2024",
  "Mean VIIRS night-light radiance per hex in 2024 (Earth Observation Group VNL V2.1); the tooltip compares it with 2014. Light seen from space, not population or electricity use.": "Độ sáng ban đêm trung bình VIIRS của từng ô năm 2024 (Earth Observation Group, VNL V2.1); chú thích khi rê chuột so sánh với năm 2014. Đây là ánh sáng nhìn từ không gian, không phải dân số hay lượng điện tiêu thụ.",
  "Fine dust PM2.5 by month (2024)": "Bụi mịn PM2.5 theo tháng (2024)",
  "Satellite-derived monthly means (2024), indicative only": "Trung bình tháng ước tính từ vệ tinh (2024), chỉ mang tính tham khảo",
  "Monthly mean PM2.5 of 2024 on a 0.25° grid, estimated from satellite aerosol data and a chemical transport model (SatPM V6.GL.03), for the map's month. Coloured by the US EPA bands, which are meant for 24-hour means: indicative only.": "PM2.5 trung bình tháng năm 2024 trên lưới 0,25°, ước tính từ dữ liệu sol khí vệ tinh và mô hình vận chuyển hoá học (SatPM V6.GL.03), theo tháng đang chọn trên bản đồ. Tô màu theo các ngưỡng của US EPA, vốn dành cho trung bình 24 giờ: chỉ mang tính tham khảo.",
  "Earthquakes of magnitude 4.5 or more since 1917 in and around Vietnam (USGS ComCat); with a history year picked, only those up to that year.": "Các trận động đất từ 4,5 độ trở lên ở Việt Nam và vùng lân cận từ năm 1917 (USGS ComCat); khi chọn một năm lịch sử, chỉ hiện những trận tới năm đó.",
  "Satellite classification (Allen Coral Atlas), shallow water only": "Phân loại từ ảnh vệ tinh (Allen Coral Atlas), chỉ vùng nước nông",
  "Coral reef and seagrass area per 0.05° cell, mapped from satellite imagery by the Allen Coral Atlas (shallow, clear water only). From a regional zoom.": "Diện tích rạn san hô và thảm cỏ biển trong từng ô 0,05°, do Allen Coral Atlas lập từ ảnh vệ tinh (chỉ vùng nước nông, trong). Hiện từ mức phóng to cấp vùng.",
};
