// Vietnamese translations (motion: ambient map motion and chart entrances). Keys are the exact English strings passed to t().
export default {
  // motion-core (main.js Effects switch)
  "Effects": "Hiệu ứng",
  "Display": "Hiển thị",
  "Animations and map effects. When off the map stays still and shows the same information. Off at first when the system asks for reduced motion; turning it on brings them back.":
    "Hoạt ảnh và hiệu ứng bản đồ. Khi tắt, bản đồ đứng yên và vẫn hiện đủ thông tin. Mặc định tắt nếu máy bật chế độ giảm chuyển động; bật lên thì hiệu ứng chạy lại.",
  // motion-ambient
  "Living map": "Bản đồ sống động",
  "Sea shimmer, surf, flowing rivers and drifting cloud shadows. Illustrative only: not weather, currents or real-time data. Off with Effects off or reduced motion.":
    "Mặt biển lấp lánh, sóng vỗ bờ, sông chảy và bóng mây trôi. Chỉ để minh họa: không phải thời tiết, dòng chảy hay dữ liệu thời gian thực. Tắt khi tắt Hiệu ứng hoặc khi bật giảm chuyển động.",
  // motion-history (ext/timeline/replay.js: storm, merger and forest-loss replays)
  "Play": "Phát",
  "Vietnam time (UTC+7)": "giờ Việt Nam (UTC+7)",
  "Forest loss {a}–{b}": "Mất rừng {a}–{b}",
  // forest_loss.json note (shown in the forest replay; that file is not scanned by tools/i18n/gen.py)
  // motion-traffic (ext/traffic: planes, ships and trains)
  "Moving traffic": "Giao thông chuyển động",
  "Planes on the air routes, ships at the seaports and trains on the railways. Illustrative, not a flight schedule; air routes from Wikipedia's airport articles (2026). Ship and train frequency are illustrative too. Off with Effects off or reduced motion.":
    "Máy bay trên các tuyến bay, tàu thuyền ở các cảng biển và tàu hỏa trên đường sắt. Minh họa, không phải lịch bay; tuyến bay theo các bài Wikipedia về sân bay (2026). Tần suất tàu thuyền và tàu hỏa cũng chỉ để minh họa. Tắt khi tắt Hiệu ứng hoặc khi bật giảm chuyển động.",
  "Illustrative, not a flight schedule; air routes from Wikipedia's airport articles (2026)": "Minh họa, không phải lịch bay; tuyến bay theo các bài Wikipedia về sân bay (2026)",
  "Illustrative ship movement, not real shipping lanes or traffic": "Tàu thuyền minh họa, không phải luồng hàng hải hay lượt tàu thật",
  "Illustrative train frequency, not a timetable": "Tần suất tàu minh họa, không phải lịch chạy tàu",
  "North–South railway": "Đường sắt Bắc – Nam",
  "Railway {a} – {b}": "Đường sắt {a} – {b}",
  // motion-tour (ext/daynight: day–night shading and city lights; ext/tour: "Bay qua Việt Nam")
  "Day–night": "Ngày – đêm",
  "Shades the map by the real position of the sun right now, with a Vietnam-time clock. The night lights are derived from population density (WorldPop), not satellite data.":
    "Tô sáng tối bản đồ theo vị trí thật của Mặt Trời lúc này, kèm đồng hồ giờ Việt Nam. Ánh đèn ban đêm được ước tính từ mật độ dân số (WorldPop), không phải ảnh vệ tinh.",
  "Lights derived from population, not satellite data": "Ánh đèn ước tính từ dân số, không phải ảnh vệ tinh",
  "Clock details": "Chi tiết đồng hồ",
  "▶ 24 h": "▶ 24 giờ",
  "Play one day in about 20 seconds": "Xem trọn một ngày trong khoảng 20 giây",
  "Back to now": "Về hiện tại",
  "Fly over Vietnam": "Bay qua Việt Nam",
  "Facts from this map's data: see the Almanac for sources": "Số liệu lấy từ dữ liệu của bản đồ; nguồn xem trong Niên giám",
  "Previous stop (←)": "Điểm trước (←)",
  "Next stop (→)": "Điểm tiếp theo (→)",
  "{n} of {m}": "{n}/{m}",
  "End of the flight": "Kết thúc chuyến bay",
  "Sea, rivers & clouds": "Sóng biển, dòng sông & mây",
  "↺ Start again": "↺ Xem lại từ đầu",
  "{lat}° N, {lon}° E": "Vĩ độ {lat}° Bắc, kinh độ {lon}° Đông",
  "Population of {name}: {pop} ({year})": "Dân số {name}: {pop} người ({year})",
  "Part of {name} since the 2025 merger": "Thuộc {name} từ đợt sáp nhập năm 2025",
  "{site}: Vietnam's first UNESCO World Heritage site, inscribed in {year}": "{site}: Di sản Thế giới UNESCO đầu tiên của Việt Nam, được công nhận năm {year}",
  "{site}: UNESCO World Heritage site since {year}": "{site}: Di sản Thế giới UNESCO từ năm {year}",
  "{park} covers {area} km²": "{park} rộng {area} km²",
  "Among them: {list}": "Trong đó có {list}",
  "{n} islands and reefs on the map, part of {owner}": "{n} đảo, đá được đánh dấu trên bản đồ, thuộc {owner}",
  "Highest hex of Vietnam on the map: {m} m (ETOPO1)": "Ô cao nhất của Việt Nam trên bản đồ: {m} m (ETOPO1)",
  "Sa Pa and the Hoàng Liên Sơn range": "Sa Pa và dãy Hoàng Liên Sơn",
  "Hà Nội, the capital": "Thủ đô Hà Nội",
  "Đà Nẵng and Hội An": "Đà Nẵng và Hội An",
  "Average height of its hex: {m} m above sea level": "Độ cao trung bình của ô: {m} m so với mực nước biển",
  "Mean temperature {v} °C ({year} average)": "Nhiệt độ trung bình {v} °C (giai đoạn {year})",
  "Ho Chi Minh City": "TP. Hồ Chí Minh",
  "{d} people per km², the densest of the 63 former provinces": "{d} người/km², mật độ cao nhất trong 63 tỉnh cũ",
  "{d} people per km²": "{d} người/km²",
  "The Mekong Delta: Cần Thơ": "Đồng bằng sông Cửu Long: Cần Thơ",
  "Rice harvest: {v} tonnes per km² of the province ({year})": "Sản lượng lúa: {v} tấn trên mỗi km² diện tích tỉnh ({year})",
  "Cape Cà Mau": "Mũi Cà Mau",
};
