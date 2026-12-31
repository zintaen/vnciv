// "Report a fault" in the role-play: the red bug beside the gear and its key (app/report.js has the rest).
import { t } from "../../../i18n.js";
import { freshWeather } from "../../../core/clock.js";
import { BUG, openReport } from "../../../app/report.js";
import { register } from "../registry.js";
import { addKey, keyName, keyOf } from "../keys.js";
import { toMap } from "../logic.js";

function report(S) {
  if (!S.world || !S.C) return;
  const f = S.flight?.goal, wx = freshWeather(S.clock?.weather), look = S.look?.state(); // (over the city: the place looked at)
  S.render(); // (the picture is read in this same step: the drawing buffer is not kept)
  openReport({ mode: "play", root: S.el, at: toMap(S.C, f?.x ?? S.px, f?.y ?? S.py), hour: S.fixedHour(), hold: (on) => S.hold(on), say: (w) => S.toast(w),
    weather: wx ? `${Math.round(wx.t)}°C, ${wx.mm.toFixed(1)} mm/h, ${t("clouds {n}%", { n: Math.round(wx.cloud) })}` : "",
    graphics: look ? `${look.tier === "real" ? t("Realistic") : t("Light")} · ${look.level ?? 0}` : "" });
}
addKey({ action: "report", default: "u", order: 50, group: () => t("World"), label: () => t("Report a fault"), run: report });

register("feature", {
  id: "report", order: 95,
  open(S) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "gm-btn gm-bug"; b.dataset.act = "report"; b.dataset.opens = "game-report"; b.innerHTML = BUG;
    b.ariaLabel = t("Report a fault"); b.title = `${t("Report a fault")} (${keyName(keyOf("report"))})`;
    S.$(".gm-gear").before(b);
  },
  act: (S, a) => (a === "report" ? (report(S), true) : undefined),
});
