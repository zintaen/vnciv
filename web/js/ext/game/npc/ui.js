// The talk panel of a local (phase G5b): a small DOM component the world mounts (G5d). No three.js. Keys: 1–9 pick a
// choice, Esc closes. Every line shows its source; the header says the person is fictional.
//   const ui = mountTalk(hostEl, talk, {onAction(action), onClose()});  ui.close();
import { t } from "../../../i18n.js";
import { esc } from "../../../format.js";

export const JOB_LABEL = { pupil: "School pupil", student: "University student", homemaker: "Looks after the home", retired: "Retired",
  factory: "Factory worker", office: "Office worker", trader: "Family business", teacher: "Teacher", doctor: "Doctor", fisher: "Fisher",
  farmer: "Farmer", worker: "Odd jobs" };
export const TEMPER_LABEL = { cheerful: "cheerful", calm: "calm", talkative: "talkative", reserved: "reserved", witty: "witty", practical: "practical" };

const srcHtml = (s) => (s ? ` <span class="npc-src">— ${/^https?:\/\//.test(s.url || "") ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.label)}</a>` : esc(s.label)}</span>` : "");

/** Mount the panel for talk (dialogue.js createTalk) in host. Returns {el, close}. */
export function mountTalk(host, talk, { onAction, onClose } = {}) {
  injectCss();
  const p = talk.persona, el = document.createElement("section");
  el.className = "npc-talk"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", t("Talking with {name}", { name: p.name }));
  el.innerHTML = `<button type="button" class="npc-x" aria-label="${esc(t("Close"))}">✕</button>
    <header><div class="npc-face" aria-hidden="true">${esc(p.short.slice(0, 1))}</div><div><h3>${esc(p.name)}</h3>
    <p class="npc-who">${esc(t("{age} · {job} · from {home}", { age: p.age, job: t(JOB_LABEL[p.job]), home: p.hometown }))}</p>
    <p class="npc-tag">${esc(t("Fictional local, {temper}", { temper: t(TEMPER_LABEL[p.temperament]) }))}</p></div></header>
    <ul class="npc-lines" aria-live="polite"></ul><div class="npc-choices"></div>`;
  host.appendChild(el);
  const ul = el.querySelector(".npc-lines"), box = el.querySelector(".npc-choices");
  let choices = [], busy = false, closed = false;
  const close = () => { if (closed) return; closed = true; document.removeEventListener("keydown", key, true); el.remove(); onClose?.(); };
  function render(turn) {
    ul.innerHTML = turn.lines.map((l) => `<li>${esc(l.text)}${srcHtml(l.src)}</li>`).join("");
    choices = turn.choices || [];
    box.innerHTML = choices.map((c, i) => `<button type="button" class="npc-c${c.asked ? " npc-asked" : ""}" data-i="${i}"><kbd>${i + 1}</kbd> ${esc(c.icon || "")} ${esc(c.label)}</button>`).join("")
      || `<button type="button" class="npc-c" data-close="1">${esc(t("Close"))}</button>`;
    ul.scrollTop = 0;
    if (turn.action) onAction?.(turn.action);
    box.querySelector("button")?.focus({ preventScroll: true });
  }
  async function pick(i) {
    const c = choices[i];
    if (!c || busy) return;
    busy = true;
    try { const turn = await talk.choose(c.id); if (!closed) render(turn); } finally { busy = false; }
  }
  function key(e) {
    if (closed || e.target?.closest?.("input, textarea")) return;
    if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); }
    else if (/^[1-9]$/.test(e.key) && choices[+e.key - 1]) { e.stopPropagation(); e.preventDefault(); pick(+e.key - 1); }
  }
  el.addEventListener("click", (e) => {
    if (e.target.closest(".npc-x, [data-close]")) return close();
    const b = e.target.closest(".npc-c[data-i]"); if (b) pick(+b.dataset.i);
  });
  document.addEventListener("keydown", key, true);
  talk.start().then((turn) => { if (!closed) render(turn); });
  return { el, close };
}

function injectCss() {
  if (document.getElementById("npc-talk-css")) return;
  const s = document.createElement("style");
  s.id = "npc-talk-css";
  s.textContent = `
.npc-talk { position: absolute; left: 50%; bottom: 16px; transform: translateX(-50%); width: min(560px, calc(100% - 16px)); max-height: min(70%, 560px); display: flex; flex-direction: column;
  background: var(--panel, #101923f5); color: var(--ink, #efe4c6); border: 1px solid var(--line, #c9a45c88); border-radius: 12px; padding: 12px 14px; font: 13px var(--sans, system-ui); box-shadow: 0 6px 24px #0008; z-index: 5; }
.npc-talk header { display: flex; gap: 10px; align-items: center; margin-right: 26px; }
.npc-face { flex: none; width: 42px; height: 42px; border-radius: 50%; background: #ecd08e; color: #1a1408; display: grid; place-items: center; font: 600 20px var(--serif, Georgia); }
.npc-talk h3 { margin: 0; font: 600 16px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.npc-who { margin: 2px 0 0; } .npc-tag { margin: 1px 0 0; color: var(--ink-dim, #b9ab88); font-size: 11.5px; }
.npc-lines { list-style: none; margin: 10px 0 8px; padding: 0; overflow: auto; flex: 1 1 auto; min-height: 40px; }
.npc-lines li { margin: 0 0 7px; line-height: 1.45; padding-left: 10px; border-left: 2px solid #ecd08e66; }
.npc-src { color: var(--ink-dim, #b9ab88); font-size: 11px; } .npc-talk a { color: #9fd3ff; }
.npc-choices { display: flex; flex-wrap: wrap; gap: 6px; flex: none; }
.npc-c { font: inherit; color: inherit; background: rgba(16,25,35,.86); border: 1px solid var(--line, #c9a45c88); border-radius: 8px; padding: 7px 10px; cursor: pointer; min-height: 36px; text-align: left; }
.npc-c:hover, .npc-c:focus-visible { border-color: #ecd08e; outline: none; box-shadow: 0 0 0 2px #ecd08e55; }
.npc-c kbd { background: #ecd08e; color: #1a1408; border-radius: 4px; padding: 0 5px; font-size: 11px; margin-right: 2px; }
.npc-asked { opacity: .72; }
.npc-x { position: absolute; top: 6px; right: 6px; background: none; border: 0; color: inherit; font-size: 16px; cursor: pointer; padding: 6px; }
@media (max-width: 600px) { .npc-talk { bottom: 8px; max-height: 62%; font-size: 12.5px; padding: 10px 12px; } .npc-c { flex: 1 1 calc(50% - 6px); } .npc-c kbd { display: none; } }
`;
  document.head.appendChild(s);
}
