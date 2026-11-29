// "Hỏi thêm" (ask more) on a local's card in the role-play mode (phase G4b), loaded by mode.js (its "G4b hook" line)
// when a local's card opens. Behind a flag that is OFF: the Worker's /api/ask answers 503 "chưa bật" until a provider
// and a budget are chosen, and the button shows only when the Worker says it is on (or with ?ask=1, to see the off
// state). The player picks a topic (no free text); the answer comes only from the atlas's facts, with their sources.
import { t, lang } from "../../i18n.js";
import { esc } from "../../format.js";
import * as net from "./net.js";

const TOPICS = () => [["population", t("Population")], ["income", t("Income")], ["roads", t("Expressways")], ["history", t("History")]];
let on = null; // the Worker's answer to GET /api/ask: true / false (asked once per page)

async function enabled() {
  if (/[?&]ask=1\b/.test(location.search)) return true;
  if (on != null) return on;
  try { on = (await fetch(net.apiUrl("ask"), { credentials: "same-origin" })).status === 200; } catch { on = false; }
  return on;
}
const link = (f) => (/^https:\/\//.test(f.url || "") ? ` <span class="gm-src">— <a href="${esc(f.url)}" target="_blank" rel="noopener">${esc(f.label || "")}</a></span>` : "");

/** Add the "Hỏi thêm" row to the card that just opened (s.$(".gm-card")) for the scene the player is in. */
export async function offer(s) {
  const card = s.$(".gm-card"), scene = s.cityId;
  if (!s.online || !card || card.hidden || !(await enabled()) || s.cityId !== scene || card.hidden) return;
  const box = document.createElement("div");
  box.className = "gm-ask";
  box.innerHTML = `<p class="gm-kind">💬 ${esc(t("Ask more (answers only from the atlas's data)"))}</p><div class="gm-row">${TOPICS().map(([k, l]) => `<button type="button" class="gm-btn" data-ask="${k}">${esc(l)}</button>`).join("")}</div><div class="gm-ans" aria-live="polite"></div>`;
  card.appendChild(box);
  const out = box.querySelector(".gm-ans");
  box.querySelectorAll("[data-ask]").forEach((b) => b.addEventListener("click", async () => {
    out.textContent = t("Loading…");
    let r = null, body = null;
    try {
      r = await fetch(net.apiUrl("ask"), { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scene, topic: b.dataset.ask, lang }) });
      body = (r.headers.get("Content-Type") || "").includes("application/json") ? await r.json() : null;
    } catch { /* offline */ }
    if (!out.isConnected) return;
    if (r?.status === 503) out.innerHTML = `<p>${esc(t("“Ask more” is not switched on yet (chưa bật)."))}</p>`;
    else if (r?.status === 429) out.innerHTML = `<p>${esc(t("Too many questions. Try again in a few minutes."))}</p>`;
    else if (!r?.ok || !body?.ok) out.innerHTML = `<p>${esc(t("No connection to the server. Try again."))}</p>`;
    else out.innerHTML = `${body.answer ? `<p>${esc(body.answer)}</p>` : ""}${body.facts?.length ? `<ul>${body.facts.map((f) => `<li>${esc(f.text)}${link(f)}</li>`).join("")}</ul>` : `<p>${esc(t("The atlas has no facts on this here."))}</p>`}`;
  }));
}
