// Vietnamese for the fault report's window (app/reportpanel.js, loaded with it). Keys are the exact English strings.
import { addDict } from "../i18n.js";

const D = {
  "Send the picture": "Gửi kèm ảnh",
  "Drag over the picture to black out a part.": "Rê trên ảnh để bôi đen chỗ muốn che.",
  "Remove the black": "Bỏ phần bôi đen",
  "No picture could be taken here. Your words are enough.": "Chỗ này không chụp được ảnh. Chỉ cần lời kể của bạn là đủ.",
  "What went wrong?": "Bạn gặp lỗi gì?",
  "For example: I walked to the bridge and fell through the road.": "Ví dụ: tôi đi tới cầu thì rơi xuyên qua mặt đường.",
  "Your words and the picture become public on GitHub at once, for everybody to see: put nothing private in them.": "Lời kể và ảnh của bạn hiện công khai trên GitHub ngay khi gửi, ai cũng xem được: đừng để thông tin riêng tư trong đó.",
  "What goes along": "Thông tin gửi kèm",
  "Where": "Đang ở",
  "Link to the place": "Đường dẫn tới chỗ đó",
  "Version": "Phiên bản",
  "Build mark": "Mã bản dựng",
  "Position": "Vị trí",
  "Time there": "Giờ lúc đó",
  "Weather there": "Thời tiết lúc đó",
  "Browser": "Trình duyệt",
  "System": "Hệ điều hành",
  "Screen": "Màn hình",
  "Last errors of the page": "Lỗi gần nhất của trang",
  "The picture taken when you pressed": "Ảnh chụp lúc bạn bấm nút",
  "Send": "Gửi",
  "Try again": "Thử lại",
  "Sent. Thank you!": "Đã gửi. Cảm ơn bạn!",
  "See report no. {n}": "Xem báo lỗi số {n}",
  "The picture could not go along.": "Ảnh không gửi kèm được.",
  "It could not be sent. Your words and the picture are still here.": "Chưa gửi được. Lời kể và ảnh vẫn còn ở đây.",
  "Send it with GitHub's own form": "Gửi bằng mẫu của GitHub",
  "Save the picture": "Lưu ảnh về máy",
  "Too many reports from here in the last hour. Try again later.": "Một giờ qua đã có quá nhiều báo lỗi từ mạng này. Bạn thử lại sau nhé.",
  "Today's limit of reports is reached. Try again tomorrow.": "Hôm nay đã nhận đủ số báo lỗi. Bạn thử lại vào ngày mai nhé.",
  "Please write between 10 and 2,000 characters.": "Bạn hãy viết từ 10 tới 2.000 ký tự.",
  "That was very quick: please press Send once more.": "Bạn gửi nhanh quá: hãy bấm Gửi thêm lần nữa.",
};

addDict("vi-report", D);
export default D;
