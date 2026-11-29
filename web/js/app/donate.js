// "☕ Support the author": a ⋯ menu item (main.js) and a small dialog: who made the atlas (CyberSkill, with a link) and
// the author's MoMo / VietQR code (in Vietnam) and Buy Me a Coffee (abroad). The site is free and ad-free; this is the only ask, never shown as a pop-up.
import { t, lang } from "../i18n.js";
import { cyberskillUrl, REPO_URL, GITHUB_SVG } from "./brand.js";
import { contactHtml, wireContact } from "./contact.js";

export function initDonate() {
  if (document.querySelector(".coffee-modal")) return null;
  // The opener is the ⋯ menu's "Support the author" item (main.js, id btn-coffee); focus goes back to it on close
  // (its focus() lands on the ⋯ button while the menu is shut).
  const opener = () => document.getElementById("btn-coffee");

  const modal = document.createElement("div");
  modal.className = "modal coffee-modal";
  modal.hidden = true;
  modal.innerHTML = `
    <div class="coffee-card panel" tabindex="-1" role="dialog" aria-modal="true" aria-labelledby="coffee-title">
      <button class="icon-btn coffee-close" type="button" aria-label="${t("Close")}">✕</button>
      <h2 id="coffee-title">${t("Author")}</h2>
      <div class="coffee-maker">
        <img src="img/brand/cyberskill-logo-primary.svg" width="52" height="52" alt="CyberSkill">
        <p>${t("This atlas is made by CyberSkill, a software studio in Ho Chi Minh City that builds web apps, mobile apps and internal systems.")}</p>
      </div>
      <a class="coffee-cta" href="${cyberskillUrl("author", lang === "vi" ? "vi" : "en")}" target="_blank" rel="noopener">${t("Start a project")} <span aria-hidden="true">↗</span></a>
      <a class="coffee-gh" href="${REPO_URL}" target="_blank" rel="noopener">${GITHUB_SVG} ${t("Source on GitHub")}</a>
      ${contactHtml()}
      <hr class="coffee-sep">
      <div class="coffee-steam" aria-hidden="true"><i></i><i></i><i></i></div>
      <div class="coffee-mug" aria-hidden="true">☕</div>
      <h3 class="coffee-sub">${t("Buy the author a coffee")}</h3>
      <p class="coffee-lead">${t("This map is free, ad-free and open source, made with love for Vietnam. If you enjoyed it, a cup of coffee keeps the next update coming.")}</p>
      <img class="coffee-qr" data-src="assets/donate-momo.png" width="300" height="575" alt="${t("MoMo / VietQR code to send a coffee to the author")}">
      <p class="coffee-how">${t("Scan with MoMo or any banking app (VietQR · Napas 247).")}</p>
      <a class="coffee-cta coffee-bmc" href="https://buymeacoffee.com/cyberskill" target="_blank" rel="noopener">${t("Outside Vietnam? Buy me a coffee")} <span aria-hidden="true">↗</span></a>
      <p class="coffee-thanks">${t("Thank you so much!")} <span aria-hidden="true">💛🇻🇳</span></p>
    </div>`;
  document.body.appendChild(modal);
  const contact = wireContact(modal);
  const close = () => { modal.hidden = true; opener()?.setAttribute("aria-expanded", "false"); opener()?.focus(); };
  const open = () => {
    const qr = modal.querySelector(".coffee-qr");
    if (!qr.src) qr.src = qr.dataset.src; // fetched on first open only
    modal.hidden = false;
    contact.opened();
    opener()?.setAttribute("aria-expanded", "true");
    modal.querySelector(".coffee-close").focus();
  };
  modal.addEventListener("click", (e) => { if (e.target === modal || e.target.closest(".coffee-close")) close(); });
  modal.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    if (e.key !== "Tab") return; // keep Tab inside the dialog: the close button, the links and the contact form
    const f = [...modal.querySelectorAll("button, a[href], input, textarea")].filter((x) => x.tabIndex >= 0 && !x.disabled && x.getClientRects().length);
    const k = f.indexOf(document.activeElement);
    e.preventDefault();
    f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
  });
  return { open, close, toggle: () => (modal.hidden ? open() : close()), get isOpen() { return !modal.hidden; } };
}
