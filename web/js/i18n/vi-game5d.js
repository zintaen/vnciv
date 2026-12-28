// Vietnamese translations (role-play mode, phase G5d: the seamless world, driving, the travel journal;
// web/js/ext/game/mode.js, live.js, journal.js). Keys are the exact English strings passed to t().
// Loaded with the mode, not at startup: mode.js imports this first, so the strings are merged (i18n.js addDict) before
// any of its modules runs; the few the atlas shows without the mode are in vi-gameatlas.js.
import { addDict } from "../i18n.js";

const D = {
  "Travel journal": "Nhật ký du lịch",
  "Kept in this browser only. Photos you take with 📸, what locals told you about and you chose to note, the people you met (fictional locals) and your passport stamps.": "Chỉ lưu trong trình duyệt này. Ảnh bạn chụp bằng 📸, những điều người dân kể mà bạn chọn ghi lại, những người bạn đã gặp (người dân hư cấu) và các con dấu hộ chiếu.",
  "Photos": "Ảnh",
  "No photos yet: press 📸 (or C) to frame a view.": "Chưa có ảnh: bấm 📸 (hoặc C) để chọn khung hình.",
  "Tried and seen": "Đã thưởng thức và tham quan",
  "Ask a local about food, crafts, festivals or the scenery, then note what they tell you.": "Hỏi người dân về món ăn, làng nghề, lễ hội hay cảnh đẹp, rồi ghi lại điều họ kể.",
  "People met": "Những người đã gặp",
  "Fictional locals of the game, drawn from each province's statistics; not real people.": "Người dân hư cấu của trò chơi, dựng theo số liệu thống kê của từng tỉnh; không phải người thật.",
  "Walk up to a local and press E to talk.": "Đi tới gần một người dân và bấm E để trò chuyện.",
  "Travel journal (J)": "Nhật ký du lịch (J)",
  "Journal": "Nhật ký",
  "Take a photo ({k})": "Chụp ảnh ({k})",
  "Take a photo": "Chụp ảnh",
  "Fast-forward on": "Đã bật tua nhanh",
  "Fast-forward off: real speed": "Đã tắt tua nhanh: tốc độ thật",
  "Ride the motorbike": "Đi xe máy",
  "Drive the car": "Lái ô tô",
  "Get on the cyclo": "Lên xe xích lô",
  "Get on the cargo trike": "Lên xe ba gác",
  "Board the sampan": "Lên xuồng",
  "Board the motorboat": "Lên thuyền máy",
  "Get on the motorbike": "Lên xe máy",
  "Get in the car": "Lên ô tô",
  "Get in the ambulance": "Lên xe cứu thương",
  "Ambulance": "Xe cứu thương",
  "Press {key} for the siren.": "Nhấn {key} để bật hoặc tắt còi hụ.",
  "Board the bus": "Lên xe buýt",
  "Get on the vehicle": "Lên xe",
  "Step ashore (stop first)": "Lên bờ (dừng hẳn trước)",
  "Get off (stop first)": "Xuống xe (dừng hẳn trước)",
  "Stop first ({b} or ↓), then press {k} to get off.": "Hãy dừng xe trước ({b} hoặc ↓), rồi bấm {k} để xuống.",
  "W or ↑ to go, S or ↓ to brake, A / D to steer, H to honk; E to get off.": "W hoặc ↑ để đi, S hoặc ↓ để phanh, A / D để lái, H để bấm còi; E để xuống xe.",
  "The vehicles could not load. Check the connection and try again.": "Không tải được xe. Kiểm tra kết nối rồi thử lại.",
  "limit {n}": "giới hạn {n}",
  "Motorbikes may not use expressways": "Xe máy không được đi trên đường cao tốc",
  "Drive there yourself": "Tự lái xe đến đó",
  "Riding or driving: on a road route you can drive there yourself, with ⏩ fast-forward (F) on the long stretches. Motorbikes may not use expressways (Law 36/2024/QH15 on road traffic order and safety, Article 25(3)).": "Đang đi xe: trên tuyến đường bộ bạn có thể tự lái đến nơi, bật ⏩ tua nhanh (F) trên các đoạn dài. Xe máy không được đi trên đường cao tốc (Luật Trật tự, an toàn giao thông đường bộ số 36/2024/QH15, khoản 3 Điều 25).",
  "F: fast-forward on / off": "F: bật / tắt tua nhanh",
  "{n} nearby": "{n} người quanh đây",
  "Routes to the neighbouring cities: railways along OpenStreetMap track, the domestic air routes listed in Wikipedia's airport articles, main roads and ferries from OpenStreetMap. Distances are estimates. You ride the whole way in the world, time compressed to about a minute. Walking, vehicles and these trips are the only ways to move (no teleport).": "Các tuyến tới những thành phố lân cận: đường sắt theo tuyến trên OpenStreetMap, các đường bay nội địa liệt kê trong các bài về sân bay trên Wikipedia, các đường chính và phà từ OpenStreetMap. Khoảng cách là ước tính. Bạn đi trọn chặng ngay trong thế giới trò chơi, thời gian rút gọn còn khoảng một phút. Đi bộ, đi xe và các chuyến này là cách duy nhất để di chuyển (không dịch chuyển tức thời).",
};
addDict("vi-game5d", D);
export default D;
