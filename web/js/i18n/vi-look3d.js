// Vietnamese translations (role-play look and feel: camera, settings, HUD; web/js/ext/game/mode.js and its features).
// Loaded with the game, not at startup: mode.js imports this first, so the strings are merged (i18n.js addDict)
// before its modules run.
import { addDict } from "../i18n.js";

const D = {
  "Open the map": "Mở bản đồ",
  "Minimap north-up": "Bản đồ nhỏ hướng bắc lên trên",
  "Minimap: north up": "Bản đồ nhỏ: hướng bắc lên trên",
  "Minimap: turns with you": "Bản đồ nhỏ: xoay theo hướng đi",
  "Rain": "Mưa",
  "Overcast": "Nhiều mây",
  "Partly cloudy": "Có mây",
  "Clear sky": "Trời quang",
  "Map of {city}": "Bản đồ {city}",
  "North is up. The map shows where you are; walk, ride or travel to get anywhere.": "Hướng bắc ở trên. Bản đồ cho biết bạn đang ở đâu; muốn tới nơi nào thì đi bộ, đi xe hoặc đi tiếp.",
  "World": "Thế giới",
  "Vehicle": "Xe",
  "Camera": "Góc nhìn",
  "Forward": "Tiến",
  "Backward": "Lùi",
  "Left": "Sang trái",
  "Right": "Sang phải",
  "Run": "Chạy",
  "Use / talk / get on": "Dùng / trò chuyện / lên xe",
  "Horn": "Còi",
  "Fast-forward a trip": "Tua nhanh chuyến đi",
  "Turn the view left": "Xoay góc nhìn sang trái",
  "Turn the view right": "Xoay góc nhìn sang phải",
  "View behind the player": "Nhìn từ sau lưng",
  "Show FPS": "Hiện FPS",
  "Cinematic": "Điện ảnh",
  "Postcard": "Bưu thiếp",
  "Wide screen": "Màn rộng",
  "Change the key for {a}": "Đổi phím cho {a}",
  "The arrow keys always walk as well. Press a key button, then the new key (Esc cancels); a key already in use swaps over.": "Các phím mũi tên luôn dùng để đi. Bấm vào ô phím rồi nhấn phím mới (Esc để hủy); phím đã dùng cho việc khác sẽ đổi chỗ cho nhau.",
  "Reset keys": "Đặt lại phím",
  "Press a key…": "Nhấn một phím…",
  "Frame cap": "Giới hạn khung hình",
  "60 fps (smoother, uses more power)": "60 khung hình/giây (mượt hơn, tốn điện hơn)",
  "Automatic: 60 fps while you move, 30 when idle": "Tự động: 60 khung hình/giây khi bạn di chuyển, 30 khi đứng yên",
  "Online": "Trực tuyến",
  "{n} players nearby": "{n} người chơi ở gần",
  "Show other players": "Hiện người chơi khác",
  "Menu and settings (Esc closes)": "Menu và cài đặt (Esc để đóng)",
  "Menu and settings": "Menu và cài đặt",
};
addDict("vi-look3d", D);
export default D;
