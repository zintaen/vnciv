// The window of "Report a fault" (app/report.js opens it): the picture with a brush that blacks parts out, the words, and
// what goes along. It POSTs to the site's Worker (worker/report.js), which makes a public GitHub issue. What was typed and
// the picture stay until they are sent; when that fails there is "Try again" and GitHub's own form.
import "../i18n/vi-report.js";
import { t } from "../i18n.js";
import { esc, int } from "../format.js";
import { REPO_URL } from "./brand.js";

export const MIN = 10, MAX = 2000, MAX_BYTES = 400e3;
const chars = (s) => [...s.trim()].length;
const LABEL = { mode: "Where", place: "Link to the place", version: "Version", build: "Build mark", lang: "Language", pos: "Position", time: "Time there", weather: "Weather there",
  graphics: "Graphics", browser: "Browser", system: "System", screen: "Screen", errors: "Last errors of the page" };
const WHY = { slow: "Too many reports from here in the last hour. Try again later.", full: "Today's limit of reports is reached. Try again tomorrow.",
  words: "Please write between 10 and 2,000 characters.", fast: "That was very quick: please press Send once more." };

/** The picture as JPEG under MAX_BYTES: less quality first, then smaller. */
export async function jpeg(cv) {
  for (let w = cv.width; w > 200; w = Math.round(w * 0.75)) {
    let c = cv;
    if (w < cv.width) { c = document.createElement("canvas"); c.width = w; c.height = Math.round((cv.height * w) / cv.width); c.getContext("2d").drawImage(cv, 0, 0, c.width, c.height); }
    for (const q of [0.85, 0.7, 0.55]) { const b = await new Promise((ok) => c.toBlob(ok, "image/jpeg", q)); if (b && b.size <= MAX_BYTES) return b; }
  }
  return null;
}

/** GitHub's own form with everything filled in but the picture (an address there may be some 8,000 characters long). */
export function formUrl(message, meta) {
  const facts = Object.entries(meta).filter(([, v]) => v.length).map(([k, v]) => `${k}: ${v}`).join("\n");
  for (let n = message.length; ; n = Math.floor(n * 0.8)) {
    const u = `${REPO_URL}/issues/new?${new URLSearchParams({ title: `[Người chơi] ${message.slice(0, 60).replace(/\s+/g, " ")}`, body: `${message.slice(0, n)}\n\n\`\`\`\n${facts}\n\`\`\`` })}`;
    if (u.length < 7500 || n < 20) return u;
  }
}

let kept = null; // {message, born, shot, meta} of a report closed before it went; without shot and meta: only its words
/** Show the window → a Promise of its end. */
export function show({ shot, meta }) {
  if (kept?.meta) ({ shot, meta } = kept);
  const d = document.createElement("dialog"), born = kept?.born || Date.now();
  d.className = "rp";
  d.setAttribute("aria-labelledby", "rp-h");
  const val = (k, v) => (k === "mode" ? t(v === "play" ? "Role-play" : "Map") : k === "errors" ? v.join("\n") : v);
  d.innerHTML = `<style>${CSS}</style><form novalidate>
    <h2 id="rp-h">${esc(t("Report a fault"))}</h2>
    ${shot ? `<div class="rp-pic"></div>
    <div class="rp-row"><label><input type="checkbox" name="pic" checked> ${esc(t("Send the picture"))}</label><span class="rp-dim">${esc(t("Drag over the picture to black out a part."))}</span><button type="button" data-a="clear" disabled>${esc(t("Remove the black"))}</button></div>`
    : `<p class="rp-dim">${esc(t("No picture could be taken here. Your words are enough."))}</p>`}
    <label class="rp-l" for="rp-m">${esc(t("What went wrong?"))}</label>
    <textarea id="rp-m" name="message" rows="4" maxlength="4000" aria-describedby="rp-pub rp-n" placeholder="${esc(t("For example: I walked to the bridge and fell through the road."))}"></textarea>
    <input class="rp-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
    <div class="rp-row"><span id="rp-n" class="rp-dim"></span></div>
    <p id="rp-pub" class="rp-pub">${esc(t("Your words and the picture become public on GitHub at once, for everybody to see: put nothing private in them."))}</p>
    <details><summary>${esc(t("What goes along"))}</summary><dl>${Object.entries(meta).filter(([, v]) => v.length).map(([k, v]) => `<dt>${esc(t(LABEL[k]))}</dt><dd>${esc(val(k, v))}</dd>`).join("")}</dl></details>
    <p class="rp-say" role="status"></p>
    <div class="rp-row rp-end"><button type="button" data-a="close">${esc(t("Close"))}</button><button type="submit" class="rp-go">${esc(t("Send"))}</button></div></form>`;
  document.body.append(d);
  const $ = (s) => d.querySelector(s), f = $("form"), say = (h) => { $(".rp-say").innerHTML = h; };
  let failed = false, sent = false, busy = false, clean = null;
  f.message.value = kept?.message || "";
  const count = () => { $("#rp-n").textContent = `${int(chars(f.message.value))} / ${int(MAX)}`; };
  f.message.addEventListener("input", count); count();

  if (shot) { // the brush draws on the picture itself: what is black here is black in what is sent
    $(".rp-pic").append(shot);
    shot.setAttribute("role", "img"); shot.setAttribute("aria-label", t("The picture taken when you pressed"));
    const c = shot.getContext("2d");
    let at = null;
    const p = (e) => { const r = shot.getBoundingClientRect(), k = shot.width / r.width; return [(e.clientX - r.x) * k, (e.clientY - r.y) * k, 22 * k]; };
    const line = ([x, y, w]) => { c.strokeStyle = "#000"; c.lineCap = "round"; c.lineWidth = w; c.beginPath(); c.moveTo(at[0], at[1]); c.lineTo(x + 0.1, y); c.stroke(); at = [x, y]; };
    shot.onpointerdown = (e) => {
      if (e.button || busy || sent || !f.pic.checked) return;
      if (!clean) { clean = document.createElement("canvas"); clean.width = shot.width; clean.height = shot.height; clean.getContext("2d").drawImage(shot, 0, 0); }
      shot.setPointerCapture(e.pointerId); at = p(e); line(p(e)); $("[data-a=clear]").disabled = false;
    };
    shot.onpointermove = (e) => { if (at) line(p(e)); };
    shot.onpointerup = shot.onpointercancel = () => { at = null; };
    f.pic.onchange = () => { $(".rp-pic").classList.toggle("rp-off", !f.pic.checked); };
    $("[data-a=clear]").onclick = (e) => { c.drawImage(clean, 0, 0); clean = null; e.target.disabled = true; f.pic.focus(); };
  }

  const lost = async (why) => { // nothing is thrown away: the window stays as it is
    failed = true;
    const b = shot && f.pic.checked ? await jpeg(shot) : null;
    say(`<b>${esc(t(WHY[why] || "It could not be sent. Your words and the picture are still here."))}</b> <a target="_blank" rel="noopener" href="${esc(formUrl(f.message.value.trim(), meta))}">${esc(t("Send it with GitHub's own form"))}</a>${b ? ` · <a download="atlasvn.jpg" href="${URL.createObjectURL(b)}">${esc(t("Save the picture"))}</a>` : ""}`);
    $(".rp-go").textContent = t("Try again");
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (busy || sent) return;
    const message = f.message.value.trim(), n = chars(message);
    if (n < MIN || n > MAX) { say(esc(t(WHY.words))); f.message.setAttribute("aria-invalid", "true"); f.message.focus(); return; }
    f.message.removeAttribute("aria-invalid");
    busy = true; $(".rp-go").ariaDisabled = "true"; say(esc(t("Sending…")));
    try {
      const body = new FormData();
      body.append("report", JSON.stringify({ message, website: f.website.value, took: Date.now() - born, meta }));
      const pic = shot && f.pic.checked ? await jpeg(shot) : null;
      if (pic) body.append("picture", pic, "p.jpg");
      const res = await fetch(new URL("api/report", document.baseURI), { method: "POST", body, credentials: "omit", signal: AbortSignal.timeout?.(45000) });
      const out = await res.json().catch(() => null);
      if (!out?.ok) throw new Error(out?.error || "off");
      sent = true; kept = null;
      say(`<b>${esc(t("Sent. Thank you!"))}</b>${out.url ? ` <a target="_blank" rel="noopener" href="${esc(out.url)}">${esc(t("See report no. {n}", { n: out.issue }))}</a>` : ""}${pic && out.picture === false ? ` ${esc(t("The picture could not go along."))}` : ""}`);
      f.message.disabled = true; $(".rp-go").hidden = true; $("[data-a=close]").focus();
    } catch (err) { await lost(err?.message); }
    busy = false; $(".rp-go").ariaDisabled = null;
  };
  $("[data-a=close]").onclick = () => d.close();
  // (the keys of the map and the game stay out of it; Esc closes this window only, also when nothing in it has the focus)
  for (const ev of ["keydown", "keyup"]) d.addEventListener(ev, (e) => e.stopPropagation());
  const stray = (e) => { if (!d.contains(e.target)) { e.stopImmediatePropagation(); if (e.key === "Escape") { e.preventDefault(); d.close(); } } };
  addEventListener("keydown", stray, true);
  return new Promise((ok) => {
    d.addEventListener("close", () => {
      removeEventListener("keydown", stray, true);
      const message = f.message.value;
      if (!sent) kept = !message.trim() ? null : { message, born, ...(failed && { shot, meta }) };
      d.remove(); ok();
    });
    d.showModal();
    f.message.focus();
  });
}

const CSS = `
.rp { width: min(640px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); box-sizing: border-box; overflow: auto; padding: 18px 20px; border: 1px solid #c9a45c88; border-radius: 12px; background: #131e2a; color: #efe4c6; font: 14px/1.45 "Be Vietnam Pro", system-ui, sans-serif; }
.rp::backdrop { background: rgba(0,0,0,.6); }
.rp h2 { margin: 0 0 10px; font: 400 20px "AtlasVN Serif", Georgia, serif; color: #ecd08e; }
.rp-pic canvas { display: block; max-height: 38vh; max-width: 100%; margin: 0 auto; border-radius: 6px; cursor: crosshair; touch-action: none; }
@media (max-width: 600px) { .rp-pic canvas { max-height: 24vh; } }
.rp-off canvas { opacity: .2; cursor: default; }
.rp-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; margin: 8px 0; }
.rp-end { justify-content: flex-end; margin-bottom: 0; }
.rp-dim, .rp dt { color: #b9ab88; font-size: 13px; }
.rp-l { display: block; margin: 10px 0 4px; }
.rp textarea { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #c9a45c88; border-radius: 6px; background: #0c141d; color: inherit; font: inherit; font-size: 16px; resize: vertical; }
.rp textarea[aria-invalid] { border-color: #ff7a6b; }
.rp-hp { position: absolute; left: -9999px; }
.rp-pub { margin: 6px 0; padding: 8px 10px; border-left: 3px solid #e0301e; background: rgba(224,48,30,.12); }
.rp button { min-height: 36px; padding: 6px 14px; border: 1px solid #c9a45c88; border-radius: 6px; background: #1c2938; color: inherit; font: inherit; cursor: pointer; }
.rp button:is(:disabled, [aria-disabled]) { opacity: .45; cursor: default; }
.rp .rp-go { background: #6b4f16; border-color: #ecd08e; }
.rp :is(button, a, input, textarea, summary):focus-visible { outline: 2px solid #ecd08e; outline-offset: 2px; }
.rp a, .rp summary { color: #ecd08e; } .rp summary { cursor: pointer; }
.rp input[type=checkbox] { width: 18px; height: 18px; vertical-align: -4px; accent-color: #c9a45c; }
.rp dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 14px; margin: 8px 0; font-size: 13px; }
.rp dd { margin: 0; overflow-wrap: anywhere; white-space: pre-line; }
.rp-say { min-height: 1.4em; margin: 8px 0 0; }`;
