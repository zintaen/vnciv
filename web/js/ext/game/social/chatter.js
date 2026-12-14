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
});

/** Pick a fitting Vietnamese chatter string by situation key, profile region, and seed integer. */
export function pickChatter(kind, profile = {}, seed = 0) {
  const bucket = CHATTER[kind];
  if (!bucket) return "";
  const reg = profile?.region && bucket[profile.region] ? profile.region : "north";
  const lines = bucket[reg];
  const idx = Math.abs(seed | 0) % lines.length;
  return lines[idx];
}
