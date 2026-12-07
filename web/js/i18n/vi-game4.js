// Vietnamese translations (role-play mode, phase G4b: co-op parties, the generation journey, "Hỏi thêm";
// web/js/ext/game/party.js, journey.js, ask.js). Keys are the exact English strings passed to t().
// Loaded with the mode, not at startup: mode.js imports this first, so the strings are merged (i18n.js addDict) before
// any of its modules runs; the few the atlas shows without the mode are in vi-gameatlas.js.
import { addDict } from "../i18n.js";

const D = {
  "Party: play with up to 3 friends": "Nhóm: chơi cùng tối đa 3 bạn",
  "Party": "Nhóm",
  "Could not join: check the code (the party may be full or over), or try again in a few minutes.": "Không vào được: kiểm tra lại mã (nhóm có thể đã đủ người hoặc đã giải tán), hoặc thử lại sau vài phút.",
  "You left the party.": "Bạn đã rời nhóm.",
  "Party {code}: share the code with up to 3 friends.": "Nhóm {code}: gửi mã này cho tối đa 3 bạn.",
  "{name} is travelling from {from} to {to}. You are in {here}.": "{name} đang đi từ {from} đến {to}. Bạn đang ở {here}.",
  "{name} is leaving for {to}. Join the trip?": "{name} sắp đi {to}. Đi cùng không?",
  "Join the trip": "Đi cùng",
  "Stay here": "Ở lại",
  "This trip could not start. Try again.": "Chuyến này không bắt đầu được. Hãy thử lại.",
  "This trip could not start. Try Travel.": "Chuyến này không bắt đầu được. Hãy dùng Đi tiếp.",
  "Parties are only on atlasvn.online, where online play runs.": "Nhóm chỉ có trên atlasvn.online, nơi có chơi trực tuyến.",
  "Play together with up to 3 friends: you see each other's city on a mini map and take trips together. The party ends when everyone leaves.": "Chơi cùng tối đa 3 bạn: thấy nhau đang ở thành phố nào trên bản đồ nhỏ và cùng đi các chuyến. Nhóm giải tán khi mọi người rời đi.",
  "Create a party": "Lập nhóm",
  "Or join with a code": "Hoặc vào nhóm bằng mã",
  "Join": "Vào nhóm",
  "A party code is 6 letters and digits, like ABC234.": "Mã nhóm gồm 6 chữ và số, ví dụ ABC234.",
  "Copy": "Chép",
  "You lead: when you start a trip, members in the same city are asked to join it.": "Bạn là trưởng nhóm: khi bạn bắt đầu một chuyến, các thành viên cùng thành phố được mời đi cùng.",
  "When the leader starts a trip from your city, you are asked to join it.": "Khi trưởng nhóm bắt đầu một chuyến từ thành phố bạn đang ở, bạn sẽ được mời đi cùng.",
  "you": "bạn",
  "leader": "trưởng nhóm",
  "in {city}": "ở {city}",
  "room {n}": "phòng {n}",
  "Leave the party": "Rời nhóm",
  "Copied.": "Đã chép.",
  "Party {code}": "Nhóm {code}",
  "across the country": "cả nước",
  "Ask more (answers only from the atlas's data)": "Hỏi thêm (chỉ trả lời từ dữ liệu của bản đồ)",
  "“Ask more” is not switched on yet (chưa bật).": "“Hỏi thêm” chưa bật.",
  "Too many questions. Try again in a few minutes.": "Bạn hỏi nhiều quá. Thử lại sau vài phút.",
  "The atlas has no facts on this here.": "Bản đồ chưa có dữ kiện về điều này ở đây.",
  "Next stop for the group: {place}": "Điểm dừng tiếp theo của nhóm: {place}",
  "{name} (guide) set the next stop in {city}.": "{name} (hướng dẫn viên) đã chọn điểm dừng tiếp theo ở {city}.",
  "{name} (guide): next stop {place}. Follow the golden beam.": "{name} (hướng dẫn viên): điểm dừng tiếp theo là {place}. Đi theo cột sáng vàng.",
  "You reached the group's stop: {place}": "Bạn đã đến điểm dừng của nhóm: {place}",
  "Guide the group: each landmark you look at (E) becomes the next stop, shown to the others as a golden beam.":
    "Dẫn đoàn: mỗi địa danh bạn xem (E) thành điểm dừng tiếp theo, các bạn khác thấy một cột sáng vàng.",
};
addDict("vi-game4", D);
export default D;
