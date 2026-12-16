// Contextual Vietnamese street chatter lines across 3 regions (north / central / south) for comedic liveliness.
// Clean, lighthearted everyday street expressions. Pure JS.

export const CHATTER = Object.freeze({
  bumped_mild: {
    north: ["Ối giời ơi, đi đứng kiểu gì thế?!", "Mắt để sau gáy à bác ơi?", "Úi chà, suýt bay đôi dép!"],
    central: ["Răng đi đứng kỳ cục rứa!", "Trời ơi suýt đụng trúng tui rồi!", "Đi chậm chút mô mà vội dữ!"],
    south: ["Trời đất ơi né ra giùm cái!", "Đi đứng kiểu gì kỳ vậy cha nội?!", "Ủa alo, thắng xe giùm con cái!"],
  },
  hit_angry: {
    north: ["Này thì giở thói côn đồ này!", "Đứng lại! Ai cho mày đánh người?!", "Tới công chuyện luôn bây giờ!"],
    central: ["Tới số mi rồi đó nghe!", "Chộ ôi, dám đụng vô người ta hả!", "Đứng lại nói chuyện phải quấy coi!"],
    south: ["Ngon nhào vô đây!", "Chơi kiểu gì kỳ cục vậy bạn?!", "Tới bến luôn nè bạn ơi!"],
  },
  flee_scared: {
    north: ["Ối làng nước ơi cứu tôi với!", "Chạy thôi bà con ơi!", "Khiếp quá, né gấp né gấp!"],
    central: ["Chạy mau bà con ơi!", "Mô Phật, dữ quá chạy lẹ!", "Ối cha mẹ ơi cứu tui với!"],
    south: ["Chạy lẹ bà con ơi!", "Cứu tui với trời ơi!", "Né lẹ không vạ lây bây giờ!"],
  },
  gawk_curious: {
    north: ["Úi chà, chuyện gì căng thế kia?", "Đứng xem tí xem ai đúng ai sai!", "Quay clip lại mới được!"],
    central: ["Chuyện chi mà ồn ào rứa?", "Lại coi thử có ai sao không!", "Chộ ôi đông vui dữ ta!"],
    south: ["Ủa vụ gì mà xôm tụ vậy bà con?", "Đứng né ra coi trực tiếp mới đã!", "Tới công chuyện nữa rồi kìa!"],
  },
  carjack_scared: {
    north: ["Cướp xe kìa bà con ơi!", "Trả xe cho tôi còn chạy grab!", "Ối giời ơi xe mới trả góp!"],
    central: ["Cướp xe rồi bà con ơi!", "Giữ hắn lại giùm tui với!", "Trả chiếc xe lại cho tui đi làm ăn!"],
    south: ["Cướp xe kìa bà con cô bác ơi!", "Xe còn trả góp mà lấy luôn hả trời!", "Gọi công an giùm tui đi!"],
  },
  carjack_angry: {
    north: ["Xuống xe ngay thằng kia!", "Dám cướp xe của ông à?!", "Đứng lại lôi cổ xuống giờ!"],
    central: ["Xuống xe mau lên!", "Mi dám lấy xe của tui hả?!", "Đứng lại đó không yên với tui mô!"],
    south: ["Bước xuống xe liền cho tui!", "Gan to thiệt, dám giật xe luôn hả!", "Đuổi theo kéo xuống liền!"],
  },
  traffic_jam_honk: {
    north: ["Bim bim! Gọn vào cho bà con đi với!", "Sao lại dừng giữa đường thế kia?!", "Kẹt cứng cả ngã tư rồi các bác ơi!"],
    central: ["Né sang bên giùm đi mô!", "Đứng giữa đường chi mà kẹt rứa!", "Cho qua chút coi anh ơi!"],
    south: ["Bim bim! Tấp vô lề nói chuyện đi hai ơi!", "Kẹt nguyên dây rồi nè trời!", "Đi lẹ lẹ giùm đi bà con ơi!"],
  },
  fire_panic: {
    north: ["Cháy xe rồi, chạy mau nổ bây giờ!!", "Tránh xa ra, bình xăng sắp nổ!!", "Gọi cứu hỏa mau lên!!"],
    central: ["Xe cháy rồi chạy xa ra mau!!", "Nổ bây giờ đó bà con ơi!!", "Tránh ra lẹ lẹ lên!!"],
    south: ["Xe bốc lửa rồi chạy lẹ bà con ơi!!", "Né xa ra không nổ banh xác bây giờ!!", "Cháy lớn rồi chạy mau!!"],
  },
  explosion_shock: {
    north: ["Uỳnh! Rụng rời chân tay!", "Mặt mũi đen thui như bao công rồi!", "Nổ to như pháo Giao thừa!"],
    central: ["Trời đất ơi nổ rung cả xóm!", "Khét lẹt cả tóc tai rồi nè!", "Hết hồn chim én!"],
    south: ["Trời ơi muốn rớt tim ra ngoài!", "Đen thui hết trơn rồi nè trời!", "Ủa phim hành động đang quay hả?!"],
  },
  police_shout: {
    north: ["Đứng yên! Yêu cầu chấp hành ngay!", "Gọi tăng cường hỗ trợ khu vực!", "Đừng hòng chạy thoát vào hẻm!"],
    central: ["Đứng lại kiểm tra hành chính ngay!", "Yêu cầu hợp tác, không được bỏ chạy!", "Gọi tổ tuần tra chặn ngã tư!"],
    south: ["Đứng yên! Lực lượng chức năng đây!", "Tấp vô lề ngay lập tức!", "Tổ tuần tra đang tới rồi đó!"],
  },
  busted_joke: {
    north: ["Mời về phường uống nước chè!", "Lên phường giải trình nhẹ nhàng nha!"],
    central: ["Mời về trụ sở uống trà tâm sự!", "Lần sau đi đứng đàng hoàng nghe!"],
    south: ["Mời về phường uống trà đá giải nhiệt!", "Nghỉ mệt chút trên phường rồi về nha!"],
  },
  horn_startle: {
    north: ["Bấm còi giật hết cả mình!", "Từ từ thôi bác ơi, để em tránh!"],
    central: ["Ui chao bấm chi mà to rứa!", "Từ từ chút mô, em nép vô liền!"],
    south: ["Bấm còi hết hồn luôn trời ơi!", "Đi từ từ thôi bác tài ơi, em né nè!"],
  },
  rain_react: {
    north: ["Mưa bất chợt quá, bung ô thôi!", "Trú tạm mái hiên đã bà con ơi!"],
    central: ["Mưa rào tới rồi, kiếm chỗ núp thôi!", "Ướt hết cả áo dài rồi nè!"],
    south: ["Mưa Sài Gòn tới bất ngờ ghê!", "Tấp vô hiên trú mưa chút đã!"],
  },
  greet_friendly: {
    north: ["Chào bác, nay đi đâu sớm thế!", "Chúc một ngày tốt lành nhé!"],
    central: ["Chào bạn, đi dạo mát hả?", "Ngày mới vui vẻ nghe!"],
    south: ["Chào người đẹp, nay đi đâu chơi vậy!", "Cà phê sáng chưa bạn ơi!"],
  },
  vendor_invite: {
    north: ["Trà đá hướng dương đây, ngồi nghỉ chân nào!", "Phở bò nóng hổi đây bác ơi!"],
    central: ["Bánh mì nóng giòn, ghé ăn lấy sức đi!", "Nước mía mát lạnh đây cô bác ơi!"],
    south: ["Cà phê sữa đá vỉa hè không bạn ơi!", "Bánh mì thịt chả nóng hổi đây!"],
  },
  food_heal: {
    north: ["Làm cốc trà đá tỉnh cả người!", "Bát phở nóng khỏe re như mới!"],
    central: ["Ổ bánh mì ngon bá cháy, đầy năng lượng!", "Uống ngụm nước mát khỏe liền!"],
    south: ["Ly trà đá giải khát đã gì đâu!", "Ăn xong hồi máu 100% liền luôn!"],
  },
  hospital_revive: {
    north: ["ĐI CẤP CỨU 115! Nghỉ tí lại khỏe ngay ấy mà!"],
    central: ["ĐI CẤP CỨU 115! Bác sĩ bảo giữ gìn sức khỏe nghe!"],
    south: ["ĐI CẤP CỨU 115! Vào trạm y tế nghỉ mệt 3 giây là khỏe re!"],
  },
  eat_stall: {
    north: ["Bát phở nóng hổi, ăn xong khỏe re nha!", "Làm thêm cốc trà đá mát ruột nào bác!"],
    central: ["Tô bún nóng nghi ngút, ăn vô lấy sức liền!", "Ngồi nhâm nhi ly trà đá cho đỡ mệt nghe!"],
    south: ["Tô phở tái nạm nóng hổi đây, ăn khỏe liền!", "Ly trà đá miễn phí mời bạn giải khát nè!"],
  },
  rain_shelter: {
    north: ["Trời đổ mưa rồi, vô hiên trú tạm đi bác!", "Mưa rào bất chợt quá, đứng nép vào mái hiên nhé!"],
    central: ["Mưa rồi bà con ơi, vô mái hiên núp chút cho khô!", "Trời trở mưa, chạy vô hiên đứng chung cho vui!"],
    south: ["Mưa Sài Gòn tới rồi, tấp vô hiên trú chung nha!", "Đứng nép dưới mái hiên chút là tạnh liền à!"],
  },
  friendly_ride: {
    north: ["Lên xe chú chở đi dạo một vòng nha!", "Bác đi đâu em chở miễn phí một cuốc cho vui!"],
    central: ["Lên xe anh chở dạo phố hóng gió nghe!", "Ngồi chắc vô rồi mình vi vu quanh phường nè!"],
    south: ["Lên xe chú chở đi hóng mát một vòng nè con!", "Đi đâu để anh tài xế thân thiện chở cho nha!"],
  },
  clinic_heal: {
    north: ["Nghỉ chút uống cốc nước đường là khỏe liền nha!", "Bác sĩ đo huyết áp ổn rồi, đi đứng cẩn thận nhé!"],
    central: ["Nằm nghỉ một lát cho lại sức rồi đi tiếp nghe!", "Trạm y tế luôn mở cửa đón bà con nghỉ chân!"],
    south: ["Nghỉ xíu uống ly nước đường là hồi máu đầy bình nha!", "Bác sĩ dặn nhớ đội nón bảo hiểm cho an toàn nghe!"],
  },
  station_apology: {
    north: ["Biết lỗi thế là tốt, làm chén trà đá rồi về nha!", "Lần sau chấp hành tốt nhé công dân gương mẫu!"],
    central: ["Nhận lỗi đàng hoàng là đáng khen, uống trà rồi về đi!", "Rút kinh nghiệm lần sau đi đứng nhẹ nhàng nghe bạn!"],
    south: ["Biết sửa sai là ngon lành, uống ly trà đá rồi về nha!", "Giải hòa vui vẻ, chúc bạn dạo phố an toàn!"],
  },
  morning_exercise: {
    north: ["Một hai ba bốn! Tập thể dục sáng cho dẻo dai nào!", "Không khí buổi sớm trong lành quá bà con ơi!"],
    central: ["Vươn vai hít thở sâu, sáng sớm khỏe khoắn quá!", "Một hai ba bốn, tập đều tay cho gân cốt dẻo dai!"],
    south: ["Sáng sớm tập vài động tác cho sung sức cả ngày!", "Vươn vai hít thở, sáng nay trời đẹp quá chừng!"],
  },
  morning_jogger: {
    north: ["Chạy đủ năm vòng hồ rồi đi làm bát phở nóng nào!", "Sáng sớm chạy bộ quanh phố thích thật đấy!"],
    central: ["Chạy bộ dọc bờ sông đón gió sớm mát rười rượi!", "Giữ nhịp thở đều, sáng ni chạy thêm hai cây số nữa!"],
    south: ["Chạy bộ buổi sáng xong làm ly cà phê sữa đá là hết bài!", "Tập chạy cho khỏe người, mai mốt đi phượt xuyên Việt!"],
  },
  sanitation_work: {
    north: ["Quét dọn sớm cho đường phố sạch đẹp nào bà con ơi!", "Thu gom gọn gàng, mọi người bỏ rác đúng nơi quy định nhé!"],
    central: ["Quét sạch tuyến phố trước giờ cao điểm cho thoáng đãng!", "Giữ vệ sinh chung để xóm phố mình luôn xanh sạch đẹp nghe!"],
    south: ["Dọn sạch đường sá từ tinh mơ cho bà con đi làm mát mẻ!", "Thu gom xong xe rác là phố phường sạch bóng liền nè!"],
  },
  coffee_barista: {
    north: ["Cà phê trứng, nâu đá phin truyền thống mới pha đây ạ!", "Mời bác ghé quán làm ly bạc xỉu thơm lừng buổi sáng!"],
    central: ["Cà phê muối đậm đà mới ra lò đây cô bác ơi!", "Mời bạn ngồi ghế gỗ nhâm nhi ly cà phê sáng nghe!"],
    south: ["Cà phê sữa đá Sài Gòn đậm vị, mang đi hay ngồi lại ạ?", "Trà đào cam sả mát lạnh mới pha xong luôn nè bạn ơi!"],
  },
  office_commute: {
    north: ["Sắp tới giờ chấm công rồi, đi nhanh kẻo lỡ họp đầu tuần!", "Tranh thủ mua hộp xôi rồi lên văn phòng đúng giờ nào!"],
    central: ["Hôm nay lịch họp kín mít, phải tới công ty sớm chút mới kịp!", "Đi làm sớm xíu cho đỡ kẹt xe ngã tư nè!"],
    south: ["Mua ly cà phê mang theo rồi vô văn phòng chạy báo cáo liền!", "Sáng nay họp giao ban sớm, tranh thủ đi nhanh thôi bạn ơi!"],
  },
  tech_engineer: {
    north: ["Lên công trường kiểm tra tiến độ sớm cho đỡ nắng!", "Code chạy thông rồi, ra làm cốc trà đá thư giãn tí thôi!"],
    central: ["Đo đạc xong bản vẽ kỹ thuật rồi mình ghé quán ăn trưa nghe!", "Sửa xong lỗi hệ thống là nhẹ cả người luôn anh em ơi!"],
    south: ["Đội mũ bảo hộ vô công trình kiểm tra an toàn kỹ thuật nha!", "Xong bản thiết kế với deploy mượt mà rồi, đi ăn trưa thôi!"],
  },
  student_teacher: {
    north: ["Các em nhớ qua đường đúng vạch kẻ và đội mũ bảo hiểm nhé!", "Sắp vào tiết đầu rồi, tớ chạy nhanh sang giảng đường đây!"],
    central: ["Thầy cô và học trò chúc nhau một ngày dạy tốt học tốt nghe!", "Tan tiết rồi, tụi mình ghé tiệm sách trước khi về đi!"],
    south: ["Đi học đúng giờ nha các bạn ơi, sắp đánh trống vô lớp rồi!", "Cô giáo dặn ôn kỹ bài kiểm tra cuối tuần đó nghe!"],
  },
  traffic_police: {
    north: ["Đội mũ bảo hiểm cài quai đúng quy định, đi đúng làn nhé bà con!", "Chú ý giảm tốc độ khi qua nút giao có đèn tín hiệu!"],
    central: ["Bà con đi đúng phần đường làn đường để tránh ùn tắc nghe!", "Chấp hành tín hiệu giao thông vì an toàn của chính mình!"],
    south: ["Tấp gọn vô lề khi dừng đèn đỏ, không vượt ẩu nha cô bác!", "Nhường đường cho người đi bộ qua vạch sơn trắng nhé mọi người!"],
  },
  firefighter_duty: {
    north: ["Kiểm tra bình chữa cháy và lối thoát hiểm thường xuyên nhé bà con!", "Xe trực 114 luôn sẵn sàng ứng cứu 24/7!"],
    central: ["Cẩn thận nguồn điện, bếp gas khi ra khỏi nhà nghe mọi người!", "Tổ phòng cháy chữa cháy đi kiểm tra an toàn khu dân cư đây!"],
    south: ["Giữ hẻm thông thoáng để xe cứu hỏa dễ dàng tiếp cận khi cần nha!", "Chúc bà con một ngày bình an, phòng cháy hơn chữa cháy!"],
  },
  nurse_medical: {
    north: ["Trời nắng nóng nhớ uống đủ nước và giữ gìn sức khỏe nhé bác!", "Phòng khám 115 luôn trực cấp cứu và tư vấn sức khỏe cho bà con!"],
    central: ["Đo huyết áp định kỳ và giữ ấm khi trời trở gió nghe cô bác!", "Đội y tế lưu động sẵn sàng hỗ trợ bà con mọi lúc!"],
    south: ["Bác sĩ y tá dặn nhớ ăn uống điều độ, đừng bỏ bữa sáng nha!", "Có dấu hiệu mệt mỏi cứ ghé trạm y tế 115 kiểm tra liền nhé!"],
  },
  chef_kitchen: {
    north: ["Nồi nước dùng ninh xương từ năm giờ sáng thơm nức cả phố!", "Bếp mới ra mẻ bánh nóng giòn rụm mời thực khách ạ!"],
    central: ["Mẻ bún bò mới nấu thơm lừng sả ruốc, mời cô bác thưởng thức!", "Đầu bếp chuẩn bị nguyên liệu tươi rói cho bữa trưa nay rồi!"],
    south: ["Lửa bếp đỏ rực, món ngon nóng hổi sắp dọn ra bàn liền đây!", "Nước lèo ngọt thanh hầm từ xương ống, ăn một tô là ghiền liền!"],
  },
  tour_guide_walk: {
    north: ["Mời cả đoàn mình đi chậm ngắm kiến trúc khu phố cổ ngàn năm!", "Phía trước là di tích lịch sử nổi tiếng, mọi người chuẩn bị chụp ảnh nhé!"],
    central: ["Giới thiệu với quý khách nét đẹp cố đô trầm mặc bên dòng sông thơ mộng!", "Đoàn mình dừng chân nghe thuyết minh về ẩm thực địa phương nhé!"],
    south: ["Chào mừng quý khách tham quan nhịp sống sôi động phương Nam!", "Chú ý giữ tư trang khi đi qua khu chợ sầm uất nha cả nhà ơi!"],
  },
  shipper_delivery: {
    north: ["Alo anh ơi em giao đơn hỏa tốc tới trước cổng rồi ạ!", "Chạy nốt mấy đơn chiều rồi nghỉ tay uống cốc trà đá!"],
    central: ["Đơn hàng giao nhanh tới liền đây chị ơi, nhận giúp em nghe!", "Tranh thủ giao xong trước giờ kẹt xe cho kịp đánh giá năm sao!"],
    south: ["Shiper tới giao hàng nóng hổi đây ạ, mở cửa giùm em nha!", "Chạy giao hàng khắp phường mà thuộc từng con hẻm luôn rồi!"],
  },
});

const ROLE_CHATTER_MAP = Object.freeze({
  van_dong_vien: "morning_jogger",
  lao_cong: "sanitation_work",
  pha_che: "coffee_barista",
  van_phong: "office_commute",
  tai_chinh: "office_commute",
  ky_su: "tech_engineer",
  cong_nghe: "tech_engineer",
  tho_dien: "tech_engineer",
  hoc_sinh: "student_teacher",
  sinh_vien: "student_teacher",
  giao_vien: "student_teacher",
  csgt: "traffic_police",
  cong_an: "traffic_police",
  linh_cuu_hoa: "firefighter_duty",
  y_te: "nurse_medical",
  dau_bep: "chef_kitchen",
  huong_dan_vien: "tour_guide_walk",
  du_khach: "tour_guide_walk",
  shipper: "shipper_delivery",
  tra_da: "vendor_invite",
  hang_rong: "vendor_invite",
});

/** Return the authentic CHATTER key for a social role, falling back to `"greet_friendly"`. */
export function roleChatterKey(role) {
  return ROLE_CHATTER_MAP[role] || "greet_friendly";
}

/** Pick a fitting Vietnamese chatter string by situation key, profile region, and seed integer. */
export function pickChatter(kind, profile = {}, seed = 0) {
  const resolvedKind = kind === "ambient_role" ? roleChatterKey(profile?.role) : kind;
  const bucket = CHATTER[resolvedKind] || CHATTER[kind];
  if (!bucket) return "";
  const reg = profile?.region && bucket[profile.region] ? profile.region : "north";
  const lines = bucket[reg];
  const idx = Math.abs(seed | 0) % lines.length;
  return lines[idx];
}
