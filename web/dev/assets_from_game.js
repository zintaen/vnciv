// The bar over the asset manager after a thing was picked in the running game (web/dev/inspect.js): what it was, a
// measured thing's data to read, and the way back to the same spot.
import { HIT } from "./inspect.js";

export const fromGame = () => new URLSearchParams(location.search).get("from") === "game";
const last = () => { try { return JSON.parse(localStorage.getItem(HIT)); } catch { return null; } };
/** The archetype a picked model belongs to: names in the order inspect.js gives them, over the catalog's rows. */
export function archetypeOfModel(names, rows) {
  for (const n of names) { const a = rows.find((r) => [r.visual?.model, r.visual?.lod_far].flat().includes(n)); if (a) return a.id; }
  return null;
}
/** Back to the game: its tab as it was left; where that is closed, the game anew, which starts where the player last stood. */
function back(city) {
  if (window.opener && !window.opener.closed) window.open("", "vnciv-game");
  else location.href = `../travel#game=${encodeURIComponent(city || "")}`;
}
/** found: the page was opened on something (else the bar says that the thing has no page). */
export function showPicked(found) {
  const p = last(); if (!p) return;
  const el = document.getElementById("from-game") || Object.assign(document.createElement("section"), { id: "from-game", className: "from-game" });
  // (in the view that is shown: over the plain page, or at the top of the technical one)
  if (document.documentElement.hasAttribute("data-tech")) document.getElementById("studio-main").prepend(el); else document.getElementById("plain").before(el);
  el.setAttribute("aria-label", "Vật vừa chọn trong trò chơi"); el.replaceChildren();
  const btn = Object.assign(document.createElement("button"), { type: "button", className: "cs-button", textContent: "← Về lại trò chơi", onclick: () => back(p.back?.city) });
  btn.dataset.variant = "solid"; btn.dataset.size = "sm";
  const say = found ? (p.near ? `Vật này (${p.text || p.names[0]}) có hình riêng do mã vẽ; đây là trang gần nhất với nó.` : "Đây là vật vừa chọn trong trò chơi.")
    : `Vật vừa chọn${p.names.length ? ` (${p.names[0]})` : ""} chưa có trang riêng trong kho: nó do mã vẽ hoặc là mảnh ghép của nhà.`;
  const dl = document.createElement("dl");
  for (const [k, v] of [...(p.measured || []), ...p.info]) dl.append(Object.assign(document.createElement("dt"), { textContent: k }), Object.assign(document.createElement("dd"), { textContent: v }));
  const note = p.measured ? [Object.assign(document.createElement("p"), { className: "cs-caption", textContent: "Số đo ngoài thực tế chỉ để xem, không sửa ở đây." })] : [];
  el.append(btn, Object.assign(document.createElement("p"), { textContent: say }), dl, ...note);
}
