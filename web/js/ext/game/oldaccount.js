// "Delete an old account": the one thing left of the accounts while playing together is off (online.js). Loaded, and the
// server asked, only once the button in About this map › Privacy (ui/pedia.js) is pressed and the form sent.
import "../../i18n/vi-game.js";
import { t } from "../../i18n.js";
import { esc } from "../../format.js";
import { auth, errText, pinKey } from "./net.js";

/** The form in the button's place. */
export function open(button) {
  const f = document.createElement("form");
  f.className = "old-account"; f.noValidate = true;
  f.innerHTML = `<p>${esc(t("Removes your email, PIN hash, name, home province, look and cloud save from the server at once. Your character stays in this browser."))}</p>
    <p><label>${esc(t("Email"))} <input name="email" type="email" autocomplete="email" maxlength="254"></label></p>
    <p><label>${esc(t("Your PIN, to confirm"))} <input name="pin" type="password" inputmode="numeric" maxlength="6" autocomplete="current-password"></label></p>
    <p role="alert"></p><button type="submit" class="btn">${esc(t("Delete my account"))}</button>`;
  button.replaceWith(f); f.email.focus();
  const say = (m) => { f.querySelector("[role=alert]").textContent = m; };
  f.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = f.email.value.trim(), send = f.querySelector("button");
    if (!f.email.checkValidity() || !email || !/^\d{6}$/.test(f.pin.value)) return say(t("Check the email (name@example.com) and the PIN (6 digits)."));
    send.disabled = true; say("");
    try {
      const key = await pinKey(email, f.pin.value); // (the PIN itself never leaves the device)
      let r = await auth("login", { email, key }); // (the Worker deletes the account that is signed in)
      if (r.ok) { r = await auth("delete", { key }); if (!r.ok) await auth("logout", {}); }
      if (!r.ok) return say(errText(r));
      const p = document.createElement("p"); p.setAttribute("role", "status"); p.textContent = t("Your account was deleted."); f.replaceWith(p);
    } finally { send.disabled = false; }
  });
}
