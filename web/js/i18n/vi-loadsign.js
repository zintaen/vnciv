// Vietnamese for the loading sign (ext/loadsign.js) and the street's short loading screen (ext/game/mode.js).
import { addDict } from "../i18n.js";

const D = {
  "Loading": "Đang tải",
  "Loading {place}": "Đang tải {place}",
  "{left} left": "còn {left}",
  "1 block of streets and houses": "1 ô phố",
  "{n} blocks of streets and houses": "{n} ô phố",
  "1 near model": "1 công trình gần đây",
  "{n} near models": "{n} công trình gần đây",
  "The network is slow.": "Mạng đang chậm.",
  "No connection.": "Mất kết nối.",
  "Go on in what is loaded; the rest comes later.": "Cứ đi tiếp ở phần đã tải, phần còn lại sẽ hiện sau.",
  "the way down to the street": "đường xuống phố",
  "the 2.5D view": "góc nhìn 2.5D",
  "Opening the street…": "Đang mở đường phố…",
  "The network is slow: this takes longer than usual.": "Mạng đang chậm: sẽ lâu hơn thường lệ.",
  "The street could not load.": "Chưa tải được đường phố.",
  "Try again": "Thử lại",
};
addDict("vi-loadsign", D);
export default D;
