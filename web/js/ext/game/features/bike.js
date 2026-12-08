// Call your bike (owner 2026-12-06): B parks the player's own xe đạp beside them (live.js callBike; the drivable
// "bicycle" of chars.json, drive/vehicle.js KINDS.bicycle: 9.5 m/s pedalling, 12.7 with Shift), then "E Lên xe đạp";
// the minimap shows where it stands (hud.js S.myBike). While walking with no bike near, the prompt offers B.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";
import { ICON } from "../mode.js";

function callBike(S) {
  if (!S.world) return;
  if (S.live.car) { S.toast(t("You are on a vehicle already.")); return; }
  const p = S.live.callBike(S.px, S.py, S.ph);
  if (!p) { S.toast(t("No room for the bicycle here: step into the open and try again.")); return; }
  S.near = null; S.checkNear(0);
}
addKey({ action: "bike", default: "b", order: 22, group: () => t("Bike"), label: () => t("Call bike"), run: callBike });

register("feature", {
  id: "bike", order: 90,
  open: (S) => { // a touch screen's B: the round bike button above the jump (the reference's)
    if (!S.el.classList.contains("gm-touch")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "gm-btn gm-bikebtn"; b.title = b.ariaLabel = t("Call bike");
    b.innerHTML = ICON("M5.5 17.5a3 3 0 1 0 0-.01M18.5 17.5a3 3 0 1 0 0-.01M5.5 17.5 9 10h6l3.5 7.5M9 10l3 7.5h1.5M10 6.5h3M15 10l-1-3.5h2");
    b.addEventListener("click", () => callBike(S));
    S.el.appendChild(b);
  },
  live: (S) => { S.myBike = () => S.live?.myBike(); },
  offer: (S) => {
    if (S.live?.car) return undefined;
    const b = S.live?.myBike();
    if (b && Math.hypot(b.x - S.px, b.y - S.py) < 40) return undefined;
    return { kind: "callbike", key: "bike", prompt: t("Call your bicycle"), use: () => callBike(S) };
  },
});
