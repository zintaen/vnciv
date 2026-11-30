// Vietnamese strings for ext/explore (place-card photos, the province panel's "Đi từ đây", fly-along routes, season calendar).
export default {
  "Close (Esc)": "Đóng (Esc)",
  "Schools": "Trường học", // (ext/h3's kinds)

  // photos
  "Photos of {name}": "Ảnh {name}",
  "Photos near here": "Ảnh quanh đây",
  "Loading photos…": "Đang tải ảnh…",
  "Photos need an internet connection.": "Cần kết nối mạng để xem ảnh.",
  "No freely licensed photos found near here.": "Không tìm thấy ảnh có giấy phép tự do quanh đây.",
  "Photos could not be loaded (offline or Wikimedia Commons is unreachable).": "Không tải được ảnh (mất mạng hoặc không kết nối được Wikimedia Commons).",
  "Unknown author": "Không rõ tác giả",
  "Photos: Wikimedia Commons (free licences); not checked by the atlas.": "Ảnh: Wikimedia Commons (giấy phép tự do); atlas không kiểm duyệt.",

  // the province panel's travel section (phase J)
  "Getting there (estimate)": "Đi từ đây (ước tính)",
  "To {place}": "Tới {place}",
  "direct flight": "bay thẳng", // ("by train", "by road": vi-game.js)
  "≈ {h} h at {v} km/h": "≈ {h} giờ nếu chạy {v} km/h",
  "Distances along the role-play travel network: OpenStreetMap rail (Vietnam Railways' timetable km where one train runs the whole way) and main roads, direct domestic flights (great-circle). Driving time: non-stop at the legal maximum on national roads (Circular 38/2024), so real trips take longer. Not a timetable.":
    "Quãng đường theo mạng lưới đi lại của chế độ Nhập vai: đường sắt (theo số km trong lịch chạy tàu của Đường sắt Việt Nam khi có tàu chạy suốt) và đường bộ chính trên OpenStreetMap, chuyến bay thẳng nội địa (theo vòng tròn lớn). Thời gian lái xe: chạy liền ở tốc độ tối đa cho phép trên quốc lộ (Thông tư 38/2024), nên thực tế lâu hơn. Không phải lịch chạy.",

  // fly-along journeys
  "Fly along the route": "Bay dọc tuyến",
  "Reunification Express: Hà Nội → Sài Gòn": "Tàu Thống Nhất Hà Nội → Sài Gòn",
  "Along the North–South railway": "Dọc tuyến đường sắt Bắc – Nam",
  "The line through the main-line rail hexes (OpenStreetMap, 2026), smoothed: not the exact track. The map's data has no stations, so the caption names the province and the nearest provincial seat.":
    "Đường đi qua các ô có tuyến đường sắt chính (OpenStreetMap, 2026), đã làm mượt: không phải đúng từng mét đường ray. Dữ liệu của bản đồ không có nhà ga, nên chú thích ghi tên tỉnh và tỉnh lỵ gần nhất.",
  "Down the Mekong River": "Xuôi dòng Mê Kông",
  "From Laos to the delta": "Từ Lào về đồng bằng",
  "The river's longest mapped course (OpenStreetMap in Vietnam, Natural Earth outside), smoothed; outside Vietnam the caption says so.":
    "Dòng chảy dài nhất của con sông trên bản đồ (OpenStreetMap trong lãnh thổ Việt Nam, Natural Earth ở ngoài), đã làm mượt; khi ra ngoài lãnh thổ Việt Nam, chú thích sẽ ghi rõ.",
  "Down the Red River (sông Hồng)": "Xuôi dòng sông Hồng",
  "From Yunnan (China) to the sea": "Từ Vân Nam (Trung Quốc) ra biển",
  "The river's longest mapped course (OpenStreetMap in Vietnam, Natural Earth outside), smoothed.":
    "Dòng chảy dài nhất của con sông trên bản đồ (OpenStreetMap trong lãnh thổ Việt Nam, Natural Earth ở ngoài), đã làm mượt.",
  "Beyond Vietnam's borders": "Ngoài lãnh thổ Việt Nam",
  "Over water": "Trên mặt nước",
  "{province} · near {city}": "{province} · gần {city}",
  "Previous waypoint": "Điểm dừng trước",
  "Next waypoint": "Điểm dừng sau",
  "Speed": "Tốc độ",
  "This journey's line is not available.": "Chưa có dữ liệu đường đi của hành trình này.",

  // season calendar
  "Season calendar": "Lịch mùa",
  "Month by month: rice stages, the Mekong flood season, storms, festivals (lunar calendar) and flower seasons, each from a cited source. Click an item to fly there.":
    "Từng tháng: mùa lúa, mùa nước nổi Mê Kông, bão, lễ hội (âm lịch) và mùa hoa, mỗi mục đều có nguồn. Bấm vào một mục để bay tới nơi đó.",
  "{season}: planting": "{season}: gieo cấy",
  "{season}: harvest": "{season}: thu hoạch",
  "Between seasons": "Giữa hai vụ",
  "Winter–spring (Đông Xuân)": "Vụ Đông Xuân",
  "Main season (vụ Mùa)": "Vụ Mùa",
  "Summer–autumn (Hè Thu)": "Vụ Hè Thu",
  "Late summer–autumn / autumn–winter (Thu Đông)": "Vụ Thu Đông",
  "Mekong flood season (mùa nước nổi)": "Mùa nước nổi Mê Kông",
  "The peak of the season": "Đỉnh mùa nước",
  "Water level {p}% of the peak (illustrative)": "Mực nước bằng {p}% lúc đỉnh (minh họa)",
  "Tropical storms": "Bão nhiệt đới",
  "{n} storms came near Vietnam in this month {a}–{b} ({p} a year on average, {s} of typhoon strength)":
    "{n} cơn bão đến gần Việt Nam vào tháng này trong giai đoạn {a}–{b} (trung bình {p} cơn mỗi năm, {s} cơn đạt cấp bão mạnh)",
  "most often: {list}": "thường gặp nhất: {list}",
  "Storm season": "Mùa bão",
  "Storms are rare this month": "Tháng này hiếm có bão",
  "Floods": "Mùa nước",
  "Festivals (lunar calendar)": "Lễ hội (âm lịch)",
  "No listed festival starts this month.": "Không có lễ hội nào trong danh sách bắt đầu vào tháng này.",
  "Solar dates computed for {a}–{b} only.": "Chỉ tính ngày dương lịch cho các năm {a}–{b}.",
  "day {d} of lunar month {m}": "ngày {d} tháng {m} âm lịch",
  "Flowers and fields": "Mùa hoa và ruộng bậc thang",
  "Source: Wikipedia “{title}”": "Nguồn: Wikipedia “{title}”",
  "Rice: USDA FAS crop calendar (North and South rows). Flood season: illustrative months from the Mekong Delta literature. Storms: IBTrACS tracks within 100 km of Vietnam's land, by the month they first came near (“storm season”: at least one storm every four years on average). Festivals: the placed festivals of the Vietnamese Wikipedia list; solar dates from Hồ Ngọc Đức's lunar calendar. Flowers and fields: only those whose months a Vietnamese Wikipedia article states (linked). Typical seasons, not forecasts.":
    "Lúa: lịch thời vụ của USDA FAS (hàng miền Bắc và miền Nam). Mùa nước nổi: các tháng minh họa theo tài liệu về Đồng bằng sông Cửu Long. Bão: quỹ đạo IBTrACS đi trong vòng 100 km quanh đất liền Việt Nam, xếp theo tháng bão bắt đầu đến gần (“mùa bão”: trung bình ít nhất một cơn mỗi bốn năm). Lễ hội: các lễ hội đã định vị trong danh sách của Wikipedia tiếng Việt; ngày dương lịch theo lịch âm của Hồ Ngọc Đức. Mùa hoa và ruộng bậc thang: chỉ những mục có bài Wikipedia tiếng Việt nêu rõ tháng (có liên kết). Là mùa thường lệ, không phải dự báo.",
};
