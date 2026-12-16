// Photo Mode, Tethered Aerial Drone & Landmark Passport Album: ../photo.js, loaded lazily on P (.gm-photobar / .gm-dialog).
import { t } from "../../../i18n.js";
import { register } from "../registry.js";
import { addKey } from "../keys.js";
import { current } from "../mode.js";

function load(S) {
  return (S.photoP ||= import("../photo.js").then((m) => {
    if (!current(S)) return null;
    if (!S._photoCss && S.el) {
      const st = document.createElement("style");
      st.textContent = m.CSS;
      S.el.appendChild(st);
      S._photoCss = st;
    }
    return (S.photo = m.createPhotoMode(S));
  }).catch((err) => { console.warn("game: photo.js", err); S.photoP = null; return null; }));
}

function togglePhoto(S) {
  if (!S.world) return;
  if (S.photo) S.photo.toggle();
  else load(S).then((p) => { if (p && current(S)) p.toggle(true); });
}

addKey({ action: "photomode", default: "p", order: 36, group: () => t("Camera"), label: () => t("Photo Mode"), run: togglePhoto });

register("feature", {
  id: "photo",
  order: 38,
  near: (S, best) => (S.photo?.isActive?.() ? null : best),
  hidden: (S) => { S.keys?.delete?.("du"); S.keys?.delete?.("dd"); },
  back: (S) => (S.photo?.isActive?.() ? (S.photo.close(), true) : undefined),
  exit: (S) => { S.photo?.dispose(); S.photo = null; S.photoP = null; S._photoCss?.remove(); S._photoCss = null; },
});
