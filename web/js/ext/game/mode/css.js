// Role-play mode styles (split from mode.js).
export function injectCss() {
  if (document.getElementById("gm-css")) return;
  const s = document.createElement("style");
  s.id = "gm-css";
  s.textContent = CSS;
  document.head.appendChild(s);
}
// Notes on the rules below (kept out of the CSS string, which ships as written):
// - .gm:has(.gm-set…): the open ⚙️ panel runs to the bottom on a phone: the joystick and 💬 step out of its way
// - .gm-chatbtn: (the chat: ../chat.js; Enter)
// - .gm-jumpbtn: a touch screen's jump (features/fun.js; Space on a keyboard), above the chat and first person's 👁
// - .gm-funbtn: fun mode's touch buttons (features/fun.js), left of the jump (64 px on a touch screen, 8 px apart): the glider level with it, the web swing under it
// - .gm-tabs: (wraps: a phone cut the last tab's name)
// - .gm-setfoot: ⚙️'s foot (owner 2026-12-08): the reference's pills (Character, Sign in, Main menu, Reset keys, Resume)
// - .gm-note: the view's one credit line, bottom right, plain text (as the reference's); Hoàng Sa's sovereignty note leads it
// - .gm-form > .gm-row:last-child: the form's buttons stay in view when the dialog scrolls (phone landscape)
// - @media (max-height: 500px) and (orientation: landscape): a phone on its side: one top row (icon-only actions), the card under it ends above the joystick (≤ 174 px from the bottom), the prompt sits low between the joystick and the chat button
const CSS = `
.gm { position: fixed; inset: 0; z-index: 2000; background: #10161d; color: var(--ink, #efe4c6); font: 13px var(--sans, system-ui); overflow: hidden; touch-action: none; }
.gm-c { transition: opacity .35s; } .gm.gm-xfade .gm-c { opacity: 0; transition: opacity .15s; } html.no-motion .gm-c { transition: none; }
.gm-c { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: none; }
.gm-btn { font: inherit; color: inherit; background: rgba(16,25,35,.86); border: 1px solid var(--line, #c9a45c88); border-radius: 8px; padding: 7px 10px; cursor: pointer; min-height: 36px; }
.gm-btn:hover, .gm-btn:focus-visible { border-color: var(--gold-bright, #ecd08e); outline: none; box-shadow: 0 0 0 2px #ecd08e55; }
.gm-primary { background: #6b4f16; border-color: #ecd08e; }
.gm { --glass: rgba(8,12,22,.42); --glass-line: rgba(246,238,242,.18); --hud-ink: #f6eef2; }
:is(.gm-gear, .gm-chatbtn, .gm-jumpbtn, .gm-funbtn, .gm-set) { background: var(--glass); border: 1px solid var(--glass-line); color: var(--hud-ink); -webkit-backdrop-filter: blur(18px) saturate(1.15); backdrop-filter: blur(18px) saturate(1.15); }
:is(.gm-gear, .gm-chatbtn, .gm-jumpbtn) { width: 44px; height: 44px; min-height: 0; padding: 0; border-radius: 50%; display: grid; place-items: center; }
.gm-touch .gm-chatbtn { width: 48px; height: 48px; } .gm-touch .gm-jumpbtn { width: 64px; height: 64px; font-size: 26px; }
.gm-warn { background: #6e2318; }
.gm-top { position: absolute; top: 8px; left: 8px; right: 8px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; pointer-events: none; }
.gm-top > * { pointer-events: auto; }
.gm-title { background: rgba(16,25,35,.8); border-radius: 8px; padding: 7px 10px; white-space: nowrap; }
.gm-tag { background: #ecd08e; color: #1a1408; border-radius: 4px; padding: 1px 5px; font-size: 11px; font-weight: 600; text-transform: uppercase; }
.gm-prompt { position: absolute; left: 50%; bottom: 120px; transform: translateX(-50%); font-weight: 600; max-width: calc(100% - 32px); }
.gm-prompt kbd { background: #ecd08e; color: #1a1408; border-radius: 4px; padding: 0 5px; margin-right: 4px; }
.gm-prompt { background: none; border: 0; color: var(--hud-ink); font-weight: 400; font-size: 13px; letter-spacing: .24em; text-transform: uppercase; text-shadow: 0 0 2px #000, 0 1px 3px #000c, 0 0 12px #000a; }
.gm-prompt:hover, .gm-prompt:focus-visible { box-shadow: none; text-decoration: underline; text-underline-offset: 4px; }
.gm-prompt kbd { display: inline-grid; place-items: center; min-width: 26px; height: 26px; margin-right: 12px; padding: 0 6px; background: none; color: inherit; border: 1px solid rgba(246,238,242,.7); border-radius: 7px; font: 400 11px var(--sans, system-ui); letter-spacing: 0; text-shadow: none; }
.gm-sub, .gm-muted { color: var(--ink-dim, #b9ab88); margin: 2px 0 6px; }
.gm-x { position: absolute; top: 6px; right: 6px; background: none; border: 0; color: inherit; font-size: 16px; cursor: pointer; padding: 6px; }
.gm-chatbtn { position: absolute; right: 8px; bottom: 34px; }
.gm-jumpbtn { position: absolute; right: 8px; bottom: 134px; font-size: 22px; min-width: 52px; min-height: 52px; touch-action: none; }
.gm:has(.gm-set:not([hidden])) .gm-jumpbtn { visibility: hidden; }
.gm-funbtn { position: absolute; right: 80px; bottom: 134px; width: 52px; height: 52px; padding: 0; border-radius: 50%; display: grid; place-items: center; touch-action: none; }
.gm-funbtn[hidden] { display: none; } .gm-fun-swing { bottom: 74px; } .gm:has(.gm-set:not([hidden])) .gm-funbtn { visibility: hidden; }
.gm-chatbtn.gm-new::after { content: ""; position: absolute; top: 3px; right: 3px; width: 8px; height: 8px; border-radius: 50%; background: #e74c3c; }
.gm-gear { margin-left: auto; font-size: 18px; padding: 6px 9px; }
.gm-set { position: absolute; top: max(52px, var(--gm-top, 52px)); right: 8px; width: min(380px, calc(100% - 16px)); max-height: calc(100% - var(--gm-top, 52px) - 40px); overflow: auto; background: rgba(16,25,35,.94); border: 1px solid var(--line, #c9a45c88); border-radius: 12px; padding: 10px 12px; }
.gm-set[hidden] { display: none; }
.gm-set { background: var(--glass); border-color: var(--glass-line); color: var(--hud-ink); border-radius: 14px; padding: 18px 20px; transition: opacity .2s, transform .3s cubic-bezier(.2,.8,.2,1); }
.gm-set .gm-muted, .gm-set small { color: var(--hud-ink); opacity: .62; }
@starting-style { .gm-set { opacity: 0; transform: translateY(-6px); } }
html.no-motion .gm-set { transition: none; }
@media (max-width: 700px) { .gm:has(.gm-set:not([hidden])) :is(.gm-hud, .gm-prompt, .gm-toast, .gm-note) { visibility: hidden; } } /* (a phone: the glass panel over the view, the HUD under it out of the way) */
.gm-set input[type=checkbox] { appearance: none; -webkit-appearance: none; flex: none; width: 40px; height: 22px; margin: 0 8px 0 0; padding: 0; border-radius: 11px; background: rgba(246,238,242,.08); border: 1px solid rgba(246,238,242,.22); position: relative; cursor: pointer; vertical-align: middle; transition: background .2s; }
.gm-set input[type=checkbox]::before { content: ""; position: absolute; left: 3px; top: 3px; width: 14px; height: 14px; border-radius: 50%; background: rgba(246,238,242,.55); transition: transform .2s, background .2s; }
.gm-set input[type=checkbox]:checked { background: rgba(246,238,242,.32); } .gm-set input[type=checkbox]:checked::before { transform: translateX(18px); background: #fff; }
.gm-set input[type=checkbox]:focus-visible { outline: 2px solid #ecd08e; outline-offset: 2px; }
html.no-motion .gm-set input[type=checkbox], html.no-motion .gm-set input[type=checkbox]::before { transition: none; }
.gm-tabs { display: flex; flex-wrap: wrap; gap: 2px; border-bottom: 1px solid #c9a45c55; margin-bottom: 8px; }
.gm-tab { font: inherit; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-dim, #b9ab88); background: none; border: 0; border-bottom: 2px solid transparent; padding: 6px 8px; cursor: pointer; white-space: nowrap; }
.gm-tab[aria-selected="true"] { color: var(--gold-bright, #ecd08e); border-bottom-color: var(--gold-bright, #ecd08e); }
.gm-tabs { border-bottom-color: rgba(246,238,242,.14); } .gm-tab { font-size: 11px; letter-spacing: .2em; color: var(--hud-ink); opacity: .55; padding: 6px 10px 6px 0; margin-right: 6px; }
.gm-set .gm-tabs .gm-tab[aria-selected="true"] { color: var(--hud-ink); opacity: 1; background: none; border-color: transparent; border-bottom-color: var(--hud-ink); }
.gm-tabbody h4 { color: var(--hud-ink); opacity: .62; font-weight: 400; letter-spacing: .26em; font-size: 10px; }
.gm-set :is(.gm-kcap, .gm-fun-key) { background: rgba(246,238,242,.06); border-color: rgba(246,238,242,.18); border-radius: 8px; letter-spacing: .06em; font-size: 12px; min-width: 92px; }
.gm-tabbody h4 { margin: 10px 0 4px; font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--ink-dim, #b9ab88); }
.gm-krow, .gm-srow { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 4px 0; }
.gm-kcap { min-width: 84px; min-height: 30px; padding: 3px 8px; text-align: center; }
.gm-kcap.gm-wait { border-color: var(--gold-bright, #ecd08e); }
.gm-srow select, .gm-srow input[type=range] { max-width: 58%; }
.gm-fps { position: absolute; left: 8px; bottom: 40px; font: 12px ui-monospace, monospace; color: #9f9; background: #000a; padding: 2px 6px; border-radius: 4px; pointer-events: none; }
.gm-stick { display: none; position: absolute; left: 20px; bottom: 50px; width: 120px; height: 120px; border-radius: 50%; background: rgba(16,25,35,.45); border: 2px solid #ecd08e66; touch-action: none; }
.gm-touch .gm-stick { display: block; }
.gm:has(.gm-set:not([hidden])) :is(.gm-stick, .gm-chatbtn) { visibility: hidden; }
.gm-knob { position: absolute; left: 35px; top: 35px; width: 50px; height: 50px; border-radius: 50%; background: #ecd08ecc; }
.gm-toast { position: absolute; top: max(56px, var(--gm-top, 56px)); left: 50%; max-width: calc(100% - 32px); text-align: center; transform: translateX(-50%); display: flex; flex-direction: column; gap: 4px; align-items: center; pointer-events: none; }
.gm-stick { background: var(--glass); border: 1px solid var(--glass-line); -webkit-backdrop-filter: blur(18px) saturate(1.15); backdrop-filter: blur(18px) saturate(1.15); } .gm-knob { background: rgba(246,238,242,.55); }
.gm-toast > div { background: var(--glass); border: 1px solid var(--glass-line); color: var(--hud-ink); -webkit-backdrop-filter: blur(18px) saturate(1.15); backdrop-filter: blur(18px) saturate(1.15); border-radius: 14px; padding: 7px 14px; font-size: 13px; letter-spacing: .03em; }
.gm-setfoot { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 14px; padding-top: 12px; border-top: 1px solid rgba(246,238,242,.14); }
.gm-setfoot .gm-btn[hidden] { display: none; }
.gm-note { position: absolute; right: 8px; bottom: calc(2px + env(safe-area-inset-bottom, 0px)); max-width: calc(100% - 16px); margin: 0; font: 400 10px var(--sans, system-ui); color: var(--hud-ink); opacity: .55; text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: auto; }
.gm-note a { color: inherit; }
.gm-notesrc { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-decoration: underline; text-underline-offset: 2px; }
.gm-srclist { position: absolute; right: 8px; bottom: 22px; z-index: 5; width: min(340px, calc(100% - 16px)); max-height: 50%; overflow: auto; padding: 12px 14px; border-radius: 12px; background: var(--glass); border: 1px solid var(--glass-line); color: var(--hud-ink); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); font: 300 12px var(--sans, system-ui); }
.gm-srclist[hidden] { display: none; }
.gm-srclist h3 { margin: 0 0 6px; font: 400 10px var(--sans, system-ui); letter-spacing: .26em; text-transform: uppercase; opacity: .72; }
.gm-srclist ul { margin: 0; padding: 0 0 0 14px; } .gm-srclist li { margin: 2px 0; overflow-wrap: anywhere; } .gm-srclist a { color: inherit; }
.gm-note:has(b) { white-space: normal; } /* (Hoàng Sa: the sovereignty note whole, never cut) */
.gm-setfoot .gm-btn { background: none; border-color: rgba(246,238,242,.22); border-radius: 999px; padding: 6px 12px; font-size: 12px; letter-spacing: .06em; min-height: 32px; }
.gm-dialog { position: absolute; inset: 0; background: rgba(8,12,16,.55); display: flex; align-items: center; justify-content: center; padding: 12px; }
.gm-dialog[hidden], .gm-prompt[hidden], .gm-loading[hidden], .gm-former[hidden] { display: none; }
.gm-dbox { background: var(--panel, #101923f8); border: 1px solid var(--line, #c9a45c88); border-radius: 12px; padding: 14px 16px; width: min(460px, 100%); max-height: 100%; overflow: auto; }
.gm-intro { background: radial-gradient(ellipse at 50% 35%, #f4e2b8 0%, #d9b98a 38%, #5c4a36 100%); }
.gm-dbox:has(.gm-char) { width: min(700px, 100%); }
.gm-char { display: grid; grid-template-columns: 220px 1fr; gap: 14px; align-items: start; }
.gm-prev { margin: 0; position: sticky; top: 0; text-align: center; }
.gm-prev[hidden] { display: none; }
.gm-pv { width: 100%; height: 280px; display: block; border-radius: 12px; background: radial-gradient(ellipse at 50% 30%, #fbf1d8, #e4cfa3 70%, #b99a6c); }
.gm-prev figcaption { font-size: 11px; margin-top: 4px; }
.gm-dbox h2 { margin: 0 0 6px; font: 600 18px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.gm-form { display: flex; flex-direction: column; gap: 8px; }
.gm-form label { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ink-dim, #b9ab88); }
.gm-form input, .gm-form select { font: 14px var(--sans, system-ui); padding: 7px 8px; border-radius: 6px; border: 1px solid #c9a45c88; background: #0b1118; color: var(--ink, #efe4c6); min-height: 36px; }
.gm-form fieldset { border: 1px solid #c9a45c55; border-radius: 8px; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 6px; padding: 6px 8px 8px; }
.gm-check { flex-direction: row !important; align-items: flex-start; gap: 8px !important; color: var(--ink, #efe4c6) !important; }
.gm-check input { min-height: 0; margin-top: 2px; }
.gm-err { color: #ffb4a0; min-height: 1em; margin: 0; }
.gm-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
.gm-form > .gm-row:last-child { position: sticky; bottom: -14px; z-index: 1; margin: 4px -16px -14px; padding: 8px 16px 12px; background: var(--panel, #101923f8); border-top: 1px solid var(--line, #c9a45c44); }
.gm-tabs { display: flex; gap: 4px; margin: 6px 0 10px; } .gm-tabs [aria-selected=true] { border-color: #ecd08e; background: #3a2c10; }
.gm-danger { margin-top: 14px; border-top: 1px solid #c9a45c55; padding-top: 8px; } .gm-danger h3 { margin: 0; font-size: 14px; }
.gm-privacy { margin-top: 12px; font-size: 12px; color: var(--ink-dim, #b9ab88); } .gm-privacy summary { cursor: pointer; color: var(--ink, #efe4c6); }
.gm-loading { position: absolute; inset: 0; display: grid; place-items: center; font: 600 16px var(--serif, Georgia); background: #10161d; }
@media (max-width: 700px) {
  .gm-toast { top: calc(var(--gm-top, 140px) + 4px); max-width: calc(100% - 150px); }
  .gm-char { grid-template-columns: 1fr; gap: 6px; }
  .gm-prev { position: static; }
  .gm-pv { height: 170px; }
  .gm-title { font-size: 12px; } .gm-title b { display: none; }
  .gm-prompt { bottom: 184px; }
  .gm:has(.gm-funbtn:not([hidden])) .gm-prompt { bottom: 236px; } /* (fun mode's buttons up beside the jump: the prompt above their row, a narrow phone's spaced text reached the glider's) */
  .gm-chatbtn { bottom: 64px; }
  .gm-jumpbtn { bottom: 164px; } .gm-funbtn { bottom: 164px; } .gm-fun-swing { bottom: 104px; }
  .gm-stick { bottom: 64px; width: 110px; height: 110px; } .gm-knob { left: 30px; top: 30px; }
}
@media (max-height: 500px) and (orientation: landscape) {
  .gm-prompt { bottom: 60px; }
}
.gm-touch .gm-prompt kbd { display: none; }
.gm-aim { position: absolute; inset: 0; pointer-events: none; } .gm-aim[hidden] { display: none; }
.gm-aimzone { position: absolute; left: 33%; top: 35%; width: 34%; height: 30%; }
.gm-aimzone::before, .gm-aimzone::after { content: ""; position: absolute; top: 0; bottom: 0; width: 16px; border: 1.5px solid rgba(246,238,242,.55); }
.gm-aimzone::before { left: 0; border-right: 0; } .gm-aimzone::after { right: 0; border-left: 0; }
.gm-aimring { position: absolute; width: 14px; height: 14px; margin: -8.5px 0 0 -8.5px; border: 1.5px solid rgba(246,238,242,.85); border-radius: 50%; box-shadow: 0 0 2px rgba(0,0,0,.35); }
@media (max-width: 700px) { .gm-aimzone { left: 27%; width: 46%; } }
/* --- the reference's HUD (owner 2026-12-08): its places, sizes and type; our glass ---------------------------------------- */
.gm-set { z-index: 3; top: 66px; right: 12px; width: min(380px, calc(100% - 24px)); max-height: calc(100% - 78px); padding: 22px 20px 16px; font-weight: 300;
  transition: opacity .2s, transform .3s cubic-bezier(.2,.8,.2,1), display .3s allow-discrete, overlay .3s allow-discrete; }
.gm-set[hidden] { display: none; opacity: 0; transform: translateY(-8px) scale(.98); }
@starting-style { .gm-set { opacity: 0; transform: translateY(-8px) scale(.98); } }
.gm-settitle { margin: 0 0 14px; font: 400 12px var(--sans, system-ui); letter-spacing: .34em; text-transform: uppercase; color: var(--hud-ink); opacity: .72; }
.gm-set .gm-tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; gap: 0; margin: 0 0 12px; border: 0; border-bottom: 1px solid rgba(246,238,242,.14); }
.gm-set .gm-tabs .gm-tab { flex: none; font-size: 11px; font-weight: 400; letter-spacing: .22em; padding: 6px 0 9px; margin-right: 18px; border-radius: 0; background: none; border: 0; border-bottom: 1px solid transparent; }
html:lang(vi) .gm-set .gm-tabs { justify-content: space-between; } html:lang(vi) .gm-set .gm-tabs .gm-tab { letter-spacing: .1em; margin-right: 0; } /* (the longer vi names: the four tabs on one line) */
.gm-set { scrollbar-width: none; } /* (the reference's panel scrolls with no bar beside the tabs) */
.gm-set .gm-tabbody h4 { margin: 14px 0 6px; font-size: 10px; font-weight: 400; letter-spacing: .26em; opacity: .62; color: var(--hud-ink); }
.gm-set .gm-krow > span, .gm-set .gm-srow { font-size: 14px; font-weight: 300; }
.gm-set :is(.gm-kcap, .gm-fun-key) { min-width: 92px; min-height: 30px; padding: 3px 8px; font-size: 12px; font-weight: 400; letter-spacing: .04em; text-transform: none; }
.gm-fun-master { border: 1px solid rgba(246,238,242,.22); border-radius: 12px; padding: 14px 16px; margin-bottom: 6px; }
.gm-fun-master .gm-check > span { font-size: 15px; letter-spacing: .3em; text-transform: uppercase; font-weight: 400; }
.gm-fun-master .gm-check small { letter-spacing: 0; text-transform: none; font-style: italic; }
.gm-set .gm-fun-row .gm-check { display: flex; align-items: center; gap: 14px !important; } .gm-set .gm-fun-row .gm-check input { margin: 0; } /* (the reference's: the switch, then the name over its hint) */
.gm-fun-master .gm-check input { order: 2; margin-left: auto; } /* (its master switch on the right) */
.gm-fun-toys .gm-fun-row { padding: 8px 0; border-top: 1px solid rgba(246,238,242,.1); }
.gm-fun-toys small { font-style: italic; }
.gm-fun-toys.gm-off { opacity: .45; transition: opacity .2s; }
.gm-setfoot { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 16px; padding-top: 14px; }
.gm-setfoot .gm-btn { min-height: 38px; padding: 8px 10px; border-radius: 999px; font-size: 11px; font-weight: 400; letter-spacing: .26em; text-transform: uppercase; background: none; }
.gm-setfoot .gm-resume { grid-column: 1 / -1; background: rgba(246,238,242,.08); }
.gm-chatbtn { left: 18px; right: auto; bottom: 18px; width: auto; height: 32px; padding: 0 8px 0 12px; border-radius: 999px; display: flex; gap: 10px; align-items: center; font-size: 11px; letter-spacing: .22em; text-transform: uppercase; }
.gm-chatbtn kbd { font: 400 10px var(--sans, system-ui); letter-spacing: 0; text-transform: none; padding: 1px 5px; border: 1px solid rgba(246,238,242,.45); border-radius: 4px; }
.gm:has(.gm-chat:not([hidden])) .gm-chatbtn { visibility: hidden; }
.gm:not(.gm-touch):has(.gm-set:not([hidden])):not(:has(.gm-chat:not([hidden]))) .gm-chatbtn { visibility: visible; } /* (a desktop: the pill stays beside the open settings, as the reference's) */
.gm-touch .gm-chatbtn { left: auto; right: 12px; bottom: auto; top: 64px; width: auto; height: 32px; padding: 0 14px; }
.gm-touch .gm-chatbtn kbd { display: none; }
.gm-touch:has(.gm-chat:not([hidden])) .gm-chatbtn { visibility: visible; }
.gm-prompt { bottom: 62px; }
.gm-prompt kbd { border: 0; min-width: 0; height: auto; padding: 0; margin-right: 14px; font-size: 13px; letter-spacing: .24em; }
.gm-touch .gm-prompt { bottom: 192px; white-space: nowrap; max-width: calc(100% - 168px); overflow: hidden; text-overflow: ellipsis; padding: 10px 20px 10px 12px; border-radius: 999px; background: var(--glass); border: 1px solid var(--glass-line); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); letter-spacing: .06em; text-transform: none; font-size: 14px; }
.gm-touch .gm-prompt kbd { display: inline-grid; min-width: 26px; height: 26px; margin-right: 12px; border: 1px solid rgba(246,238,242,.7); border-radius: 7px; letter-spacing: 0; }
.gm-touch .gm-jumpbtn { width: 76px; height: 76px; right: 18px; bottom: calc(28px + env(safe-area-inset-bottom, 0px)); }
:is(.gm-bikebtn, .gm-bubblebtn) { position: absolute; padding: 0; min-height: 0; border-radius: 50%; display: grid; place-items: center; background: var(--glass); border: 1px solid var(--glass-line); color: var(--hud-ink); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); }
.gm-bikebtn { width: 56px; height: 56px; right: 28px; bottom: calc(118px + env(safe-area-inset-bottom, 0px)); }
.gm-bubblebtn { width: 48px; height: 48px; right: 32px; bottom: calc(186px + env(safe-area-inset-bottom, 0px)); }
.gm:has(.gm-set:not([hidden])) :is(.gm-bikebtn, .gm-bubblebtn) { visibility: hidden; }
.gm-touch .gm-funbtn { right: 106px; bottom: calc(40px + env(safe-area-inset-bottom, 0px)); } .gm-touch .gm-fun-swing { bottom: calc(102px + env(safe-area-inset-bottom, 0px)); }
.gm-touch .gm-stick { display: block; left: 0; top: 30%; bottom: 0; width: 55%; height: auto; border: 0; border-radius: 0; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.gm-stick .gm-knob { left: 0; top: 0; width: 0; height: 0; background: none; }
.gm-toast > div { animation: gm-tin .25s ease-out both; } .gm-toast > div.gm-out { animation: gm-tout .3s ease-in both; }
@keyframes gm-tin { from { opacity: 0; transform: translateY(-6px); } } @keyframes gm-tout { to { opacity: 0; transform: translateY(-6px); } }
html.no-motion :is(.gm-set, .gm-toast > div) { transition: none; animation: none; }
@media (max-width: 700px) {
  .gm:has(.gm-set:not([hidden])) .gm-hud { visibility: visible; } /* (the reference's: the minimap and the clock stay over the open panel's top) */
  .gm-set { top: 66px; right: 12px; left: 12px; width: auto; max-height: calc(100% - 78px); }
}
`;
