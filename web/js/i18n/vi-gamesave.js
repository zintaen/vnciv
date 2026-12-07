// Vietnamese translations (role-play mode: the GameState and the end-to-end encrypted cloud save; web/js/ext/game/cloud.js,
// mode.js). Keys are the exact English strings passed to t().
// Loaded with the mode, not at startup: mode.js imports this first, so the strings are merged (i18n.js addDict) before
// any of its modules runs; the few the atlas shows without the mode are in vi-gameatlas.js.
import { addDict } from "../i18n.js";

const D = {
  "Loaded your cloud save.": "Đã tải bản lưu trên mây của bạn.",
  "Sign in again to sync your cloud save.": "Hãy đăng nhập lại để đồng bộ bản lưu trên mây.",
  "Your cloud save comes from a newer version of this page. Reload the page to use it.": "Bản lưu trên mây được tạo bởi phiên bản mới hơn của trang. Hãy tải lại trang để dùng.",
  "The cloud save could not be reached. Try again later.": "Không kết nối được bản lưu trên mây. Hãy thử lại sau.",
  "Saved to the cloud.": "Đã lưu lên mây.",
  "Cloud save": "Lưu trên mây",
  "On: your game is kept encrypted on the server and only your PIN opens it. Last synced {time}.": "Đang bật: trò chơi của bạn được lưu mã hóa trên máy chủ và chỉ mã PIN của bạn mở được. Đồng bộ lần cuối {time}.",
  "Off on this device. To turn it on, sign out and sign in again with the cloud save box ticked. Your character, passport, quests and the locals you met are then kept encrypted on the server, so you can go on from another device. Only your PIN opens it: if you forget the PIN, the cloud copy is lost.": "Đang tắt trên thiết bị này. Để bật, hãy đăng xuất rồi đăng nhập lại và đánh dấu ô lưu trên mây. Khi đó nhân vật, hộ chiếu, nhiệm vụ và những người dân bạn đã gặp được lưu mã hóa trên máy chủ, để bạn chơi tiếp trên thiết bị khác. Chỉ mã PIN của bạn mở được: nếu quên PIN, bản trên mây sẽ mất.",
  "Save to the cloud now": "Lưu lên mây ngay",
  "Delete the cloud copy": "Xoá bản trên mây",
  "Put back the copy replaced on {time}": "Khôi phục bản đã bị thay lúc {time}",
  "The cloud copy was deleted.": "Đã xoá bản trên mây.",
  "The earlier copy is back.": "Đã khôi phục bản trước đó.",
  "Keep an encrypted copy of my game on the server, so I can go on from another device (only my PIN opens it).": "Lưu một bản mã hóa của trò chơi trên máy chủ để tôi chơi tiếp trên thiết bị khác (chỉ mã PIN của tôi mở được).",
  "Cloud save (a box when you sign in): your game (character, passport, quests, the locals you met) is encrypted on your device with a key made from your PIN before it is sent; the server keeps only that encrypted copy and cannot read it. If you forget the PIN, it cannot be opened.": "Lưu trên mây (một ô khi bạn đăng nhập): trò chơi của bạn (nhân vật, hộ chiếu, nhiệm vụ, những người dân bạn đã gặp) được mã hóa ngay trên thiết bị bằng khóa tạo từ mã PIN trước khi gửi đi; máy chủ chỉ giữ bản đã mã hóa đó và không đọc được. Nếu quên PIN, bản này không mở được nữa.",
  "Removes your email, PIN hash, name, home province, look and cloud save from the server at once. Your character stays in this browser.": "Xoá ngay email, bản băm PIN, tên, tỉnh quê, ngoại hình và bản lưu trên mây của bạn khỏi máy chủ. Nhân vật của bạn vẫn ở lại trong trình duyệt này.",
  "If you create an account we keep: your email (only to send a PIN reset code), a salted hash of your PIN, your display name, home province and avatar look. The PIN itself never leaves your device: the page sends only a slow, salted derivation of it, which the server hashes again with its own secret.": "Nếu bạn tạo tài khoản, chúng tôi giữ: email (chỉ để gửi mã đặt lại PIN), bản băm có muối của mã PIN, tên hiển thị, tỉnh quê và ngoại hình nhân vật. Bản thân mã PIN không bao giờ rời thiết bị của bạn: trang chỉ gửi đi một giá trị dẫn xuất chậm, có muối từ PIN, và máy chủ băm lại giá trị đó với khóa bí mật riêng.",
  "Known limit: a 6-digit PIN has only a million values. Someone who held both our database and the server's secret could try them all and open your account and your cloud save. Use a PIN you use nowhere else.": "Giới hạn đã biết: mã PIN 6 chữ số chỉ có một triệu giá trị. Ai nắm được cả cơ sở dữ liệu lẫn khóa bí mật của máy chủ thì có thể thử hết và mở được tài khoản cùng bản lưu trên mây của bạn. Hãy dùng một mã PIN bạn không dùng ở nơi nào khác.",
  "Sign in to restore your character": "Đăng nhập để lấy lại nhân vật",
  "Sign-in failed. Check the email and PIN, try again in 15 minutes, or use Forgot PIN.": "Đăng nhập không thành công. Hãy kiểm tra email và mã PIN, thử lại sau 15 phút, hoặc dùng mục Quên PIN.",
};
addDict("vi-gamesave", D);
export default D;
