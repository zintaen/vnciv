// Vietnamese translations (role-play mode: fun mode, web/js/ext/game/fun.js). Keys are the exact English strings passed to t().
// Loaded with the mode, not at startup: mode.js imports this first, so the strings are merged (i18n.js addDict) before
// any of its modules runs; the few the atlas shows without the mode are in vi-gameatlas.js.
import { addDict } from "../i18n.js";

const D = {
  "Fun mode": "Chế độ vui",
  "Jump": "Nhảy",
  "Traversal toys, each with its own switch": "Những trò di chuyển vui, mỗi trò một công tắc riêng",
  "Space": "Phím cách",
  "Key for {what}": "Phím cho {what}",
  "Press a key…": "Nhấn một phím…",
  "Double jump": "Nhảy hai lần",
  "Jump again in the air": "Nhảy thêm một lần khi đang ở trên không",
  "Charge jump": "Nhảy tích lực",
  "Hold on the ground, release to launch (up to 17 m)": "Giữ phím khi đứng trên mặt đất, thả ra để bật lên (cao tới 17 m)",
  "Glider": "Tàu lượn",
  "Press in the air to open or stow it": "Nhấn khi đang ở trên không để mở hoặc cất",
  "Ledge grab": "Bám mép",
  "Catch edges on your own; jump climbs up, the charge key lets go": "Tự bám vào mép tường; nhảy để trèo lên, phím nhảy tích lực để buông",
  "Web swing": "Đu dây",
  "Hold to shoot a web where you aim and zip there": "Giữ phím để bắn dây tới chỗ đang ngắm và lao tới đó",
  "Wall run": "Chạy trên tường",
  "L Shift": "Shift trái",
  "Hold the run key beside a wall in the air; jump to kick off": "Giữ phím chạy khi ở trên không cạnh một bức tường; nhảy để bật ra",
};
addDict("vi-fun", D);
export default D;
