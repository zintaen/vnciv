// Call your bike (owner 2026-12-06): B parks the player's own xe đạp beside them (live.js callBike; the drivable
// "bicycle" of chars.json, drive/vehicle.js KINDS.bicycle: 9.5 m/s pedalling, 12.7 with Shift), then "E Lên xe đạp";
// the minimap shows where it stands (hud.js S.myBike). While walking with no bike near, the prompt offers B.
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";

function callBike(S) {
  if (!S.world || S.cruise || S.inside || S.busy?.()) return;
  if (S.live.car) { S.toast(t("You are on a vehicle already.")); return; }
  const p = S.live.callBike(S.px, S.py, S.ph);
  if (!p) { S.toast(t("No room for the bicycle here: step into the open and try again.")); return; }
  S.near = null; S.checkNear(0);
}
addKey({ action: "bike", default: "b", order: 22, group: () => t("Vehicle"), label: () => t("Call your bicycle"), run: callBike });

register("feature", {
  id: "bike", order: 90,
  live: (S) => { S.myBike = () => S.live?.myBike(); },
  offer: (S) => {
    if (S.live?.car || S.cruise || S.inside) return undefined;
    const b = S.live?.myBike();
    if (b && Math.hypot(b.x - S.px, b.y - S.py) < 40) return undefined;
    return { kind: "callbike", key: "bike", prompt: t("Call your bicycle"), use: () => callBike(S) };
  },
});
