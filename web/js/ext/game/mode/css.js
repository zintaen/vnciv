// Role-play mode styles (split from mode.js).
export function injectCss() {
  if (document.getElementById("gm-css")) return;
  const s = document.createElement("style");
  s.id = "gm-css";
  s.textContent = CSS;
  document.head.appendChild(s);
}
// Notes on the rules below (kept out of the CSS string, which ships as written):
// - .gm:has(.gm-set…): the open ⚙️ panel runs to the bottom on a phone: the joystick, 💬 and the sources step out of its way
// - .gm-chatbtn: (the chat: ../chat.js; Enter)
// - .gm-fpbtn: first person on a touch screen (I on a keyboard; L and O, the view presets and the shoulder, are desktop keys; the presets are in ⚙️ Display too)
// - .gm-jumpbtn: a touch screen's jump (features/fun.js; Space on a keyboard), above the chat and first person's 👁
// - .gm-funbtn: fun mode's touch buttons (features/fun.js), left of the jump: the glider level with it, the web swing under it
// - .gm-tabs: (wraps: a phone cut the last tab's name)
// - .gm-srcbtn: the sources (owner 2026-12-06, every screen): a one-line credit, the full note one click away (the licences ask for it to be reachable)
// - .gm-form > .gm-row:last-child: the form's buttons stay in view when the dialog scrolls (phone landscape)
// - .gm-actions: (G5d: 📔 and 📸 joined the row)
// - .gm-toast: (beside the speed chip, not over it)
// - @media (max-height: 500px) and (orientation: landscape): a phone on its side: one top row (icon-only actions), the card under it ends above the joystick (≤ 174 px from the bottom), the prompt sits low between the joystick and the chat button
const CSS = `
.gm { position: fixed; inset: 0; z-index: 2000; background: #10161d; color: var(--ink, #efe4c6); font: 13px var(--sans, system-ui); overflow: hidden; touch-action: none; }
.gm.gm-away { opacity: 0; pointer-events: none; transition: opacity .4s; }
.gm.gm-ride > :not(.gm-c) { visibility: hidden; } .gm.gm-ride { pointer-events: none; }
.gm-c { transition: opacity .35s; } .gm.gm-xfade .gm-c { opacity: 0; transition: opacity .15s; } html.no-motion .gm-c { transition: none; }
.gm-speed { position: absolute; right: 12px; bottom: 120px; background: rgba(16,25,35,.86); color: #efe4c6; border: 1px solid #ecd08e88; border-radius: 8px; padding: 6px 10px; font: 600 14px system-ui; font-variant-numeric: tabular-nums; pointer-events: none; }
.gm-cruise .gm-speed { pointer-events: auto; cursor: pointer; }
.gm-speed.gm-over { border-color: #e74c3c; color: #ffb3a8; } .gm-speed[hidden] { display: none; }
.gm-drive { margin-top: 4px; font-size: 13px; } .gm-drive[disabled] { opacity: .6; cursor: not-allowed; }
.gm-c { position: absolute; inset: 0; width: 100%; height: 100%; display: block; outline: none; }
.gm-btn { font: inherit; color: inherit; background: rgba(16,25,35,.86); border: 1px solid var(--line, #c9a45c88); border-radius: 8px; padding: 7px 10px; cursor: pointer; min-height: 36px; }
.gm-btn:hover, .gm-btn:focus-visible { border-color: var(--gold-bright, #ecd08e); outline: none; box-shadow: 0 0 0 2px #ecd08e55; }
.gm-primary { background: #6b4f16; border-color: #ecd08e; }
.gm-warn { background: #6e2318; }
.gm-top { position: absolute; top: 8px; left: 8px; right: 8px; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; pointer-events: none; }
.gm-top > * { pointer-events: auto; }
.gm-title { background: rgba(16,25,35,.8); border-radius: 8px; padding: 7px 10px; white-space: nowrap; }
.gm-tag { background: #ecd08e; color: #1a1408; border-radius: 4px; padding: 1px 5px; font-size: 11px; font-weight: 600; text-transform: uppercase; }
.gm-online { background: rgba(16,25,35,.7); border-radius: 8px; padding: 5px 8px; font-size: 12px; }
.gm-online:empty { display: none; }
.gm-actions { margin-left: auto; display: flex; gap: 6px; }
.gm-prompt { position: absolute; left: 50%; bottom: 120px; transform: translateX(-50%); font-weight: 600; max-width: calc(100% - 32px); }
.gm-prompt kbd { background: #ecd08e; color: #1a1408; border-radius: 4px; padding: 0 5px; margin-right: 4px; }
.gm-card { position: absolute; top: 60px; left: 8px; width: min(360px, calc(100% - 16px)); max-height: calc(100% - 200px); overflow: auto; background: var(--panel, #101923f5); border: 1px solid var(--line, #c9a45c88); border-radius: 10px; padding: 10px 12px; }
.gm-card h3 { margin: 0 24px 4px 0; font: 600 16px var(--serif, Georgia); color: var(--gold-bright, #ecd08e); }
.gm-card.gm-compact { padding: 6px 10px; min-height: 0 !important; } .gm-card summary { cursor: pointer; list-style: none; } .gm-card summary::-webkit-details-marker { display: none; }
.gm-card summary::after { content: "▾"; color: var(--gold-bright, #ecd08e); font-size: 12px; } .gm-card details[open] summary::after { content: "▴"; }
.gm-card.gm-compact h3 { font-size: 15px; margin-bottom: 0; } .gm-card.gm-compact .gm-sub { margin: 0; display: inline; }
.gm-card ul { margin: 6px 0 0; padding-left: 16px; } .gm-card li { margin: 4px 0; line-height: 1.4; }
.gm-sub, .gm-muted { color: var(--ink-dim, #b9ab88); margin: 2px 0 6px; }
.gm-src { color: var(--ink-dim, #b9ab88); font-size: 11px; } .gm a { color: #9fd3ff; }
.gm-x { position: absolute; top: 6px; right: 6px; background: none; border: 0; color: inherit; font-size: 16px; cursor: pointer; padding: 6px; }
.gm-card { position: absolute; }
.gm-chatbtn { position: absolute; right: 8px; bottom: 34px; }
.gm-fpbtn { display: none; position: absolute; right: 8px; bottom: 84px; } .gm-touch .gm-fpbtn { display: block; } .gm-fpbtn[aria-pressed="true"] { border-color: var(--gold-bright, #ecd08e); }
.gm-jumpbtn { position: absolute; right: 8px; bottom: 134px; font-size: 22px; min-width: 52px; min-height: 52px; touch-action: none; }
.gm:has(.gm-set:not([hidden])) .gm-jumpbtn { visibility: hidden; }
.gm-funbtn { position: absolute; right: 68px; bottom: 134px; width: 52px; height: 52px; padding: 0; border-radius: 50%; display: grid; place-items: center; touch-action: none; }
.gm-funbtn[hidden] { display: none; } .gm-fun-swing { bottom: 74px; } .gm:has(.gm-set:not([hidden])) .gm-funbtn { visibility: hidden; }
.gm-chatbtn.gm-new::after { content: ""; position: absolute; top: 3px; right: 3px; width: 8px; height: 8px; border-radius: 50%; background: #e74c3c; }
.gm-gear { margin-left: auto; font-size: 18px; padding: 6px 9px; }
.gm-set { position: absolute; top: max(52px, var(--gm-top, 52px)); right: 8px; width: min(380px, calc(100% - 16px)); max-height: calc(100% - var(--gm-top, 52px) - 40px); overflow: auto; background: rgba(16,25,35,.94); border: 1px solid var(--line, #c9a45c88); border-radius: 12px; padding: 10px 12px; }
.gm-set[hidden] { display: none; }
.gm-set .gm-actions { margin: 0 0 8px; flex-wrap: wrap; gap: 6px; }
.gm-tabs { display: flex; flex-wrap: wrap; gap: 2px; border-bottom: 1px solid #c9a45c55; margin-bottom: 8px; }
.gm-tab { font: inherit; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--ink-dim, #b9ab88); background: none; border: 0; border-bottom: 2px solid transparent; padding: 6px 8px; cursor: pointer; white-space: nowrap; }
.gm-tab[aria-selected="true"] { color: var(--gold-bright, #ecd08e); border-bottom-color: var(--gold-bright, #ecd08e); }
.gm-tabbody h4 { margin: 10px 0 4px; font-size: 11px; letter-spacing: .1em; text-transform: uppercase; color: var(--ink-dim, #b9ab88); }
.gm-krow, .gm-srow { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 4px 0; }
.gm-kcap { min-width: 84px; min-height: 30px; padding: 3px 8px; text-align: center; }
.gm-kcap.gm-wait { border-color: var(--gold-bright, #ecd08e); }
.gm-srow select, .gm-srow input[type=range] { max-width: 58%; }
.gm-fps { position: absolute; left: 8px; bottom: 40px; font: 12px ui-monospace, monospace; color: #9f9; background: #000a; padding: 2px 6px; border-radius: 4px; pointer-events: none; }
.gm-stick { display: none; position: absolute; left: 20px; bottom: 50px; width: 120px; height: 120px; border-radius: 50%; background: rgba(16,25,35,.45); border: 2px solid #ecd08e66; touch-action: none; }
.gm-touch .gm-stick { display: block; }
.gm:has(.gm-set:not([hidden])) :is(.gm-stick, .gm-chatbtn, .gm-fpbtn, .gm-srcbtn, .gm-note) { visibility: hidden; }
.gm-knob { position: absolute; left: 35px; top: 35px; width: 50px; height: 50px; border-radius: 50%; background: #ecd08ecc; }
.gm-toast { position: absolute; top: max(56px, var(--gm-top, 56px)); left: 50%; max-width: calc(100% - 32px); text-align: center; transform: translateX(-50%); display: flex; flex-direction: column; gap: 4px; align-items: center; pointer-events: none; }
.gm-toast > div { background: rgba(16,25,35,.92); border: 1px solid #ecd08e; border-radius: 8px; padding: 6px 10px; }
.gm-note { position: absolute; left: 8px; right: 8px; bottom: 4px; margin: 0; font-size: 10.5px; color: #f3ead2; text-shadow: 0 1px 2px #000; pointer-events: none; }
.gm-note a { pointer-events: auto; }
.gm-srcbtn { display: block; position: absolute; left: 8px; bottom: calc(6px + env(safe-area-inset-bottom, 0px)); padding: 2px 8px; font-size: 11px; }
.gm-note { display: none; } .gm-note.gm-open { display: block; bottom: calc(34px + env(safe-area-inset-bottom, 0px)); max-height: 45%; overflow: auto; pointer-events: auto; background: rgba(16,25,35,.94); border: 1px solid #c9a45c88; border-radius: 8px; padding: 6px 8px; z-index: 5; }
.gm-dialog { position: absolute; inset: 0; background: rgba(8,12,16,.55); display: flex; align-items: center; justify-content: center; padding: 12px; }
.gm-dialog[hidden], .gm-card[hidden], .gm-prompt[hidden], .gm-loading[hidden], .gm-former[hidden] { display: none; }
.gm-dbox { background: var(--panel, #101923f8); border: 1px solid var(--line, #c9a45c88); border-radius: 12px; padding: 14px 16px; width: min(460px, 100%); max-height: 100%; overflow: auto; }
.gm-intro { background: radial-gradient(ellipse at 50% 35%, #f4e2b8 0%, #d9b98a 38%, #5c4a36 100%); }
.gm-dbox:has(.gm-char) { width: min(700px, 100%); }
.gm-char { display: grid; grid-template-columns: 220px 1fr; gap: 14px; align-items: start; }
.gm-prev { margin: 0; position: sticky; top: 0; text-align: center; }
.gm-prev[hidden] { display: none; }
.gm-pv { width: 100%; height: 280px; display: block; border-radius: 12px; background: radial-gradient(ellipse at 50% 30%, #fbf1d8, #e4cfa3 70%, #b99a6c); }
.gm-prev figcaption { font-size: 11px; margin-top: 4px; }
.gm-kind { margin: 10px 0 4px; font-size: 13px; color: var(--gold-bright, #ecd08e); }
.gm-find { display: flex; flex-direction: column; gap: 3px; font-size: 12px; color: var(--ink-dim, #b9ab88); margin-bottom: 6px; }
.gm-find input { font: 14px var(--sans, system-ui); padding: 7px 8px; border-radius: 6px; border: 1px solid #c9a45c88; background: #0b1118; color: var(--ink, #efe4c6); min-height: 36px; }
.gm-trips li[hidden] { display: none; }
.gm-trip[aria-current=true] { border-color: #ecd08e; background: #3a2c10; }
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
.gm-pass { list-style: none; padding: 0; } .gm-pass li { margin: 8px 0; } .gm-stamp { display: inline-grid; place-items: center; width: 26px; height: 26px; border: 2px dashed #8a7a58; border-radius: 50%; margin-right: 8px; color: #8a7a58; }
.gm-got .gm-stamp { border: 2px solid #c0392b; color: #c0392b; background: #f5e9cf; transform: rotate(-12deg); }
.gm-lms { display: flex; flex-wrap: wrap; gap: 4px; margin: 4px 0 0 34px; } .gm-lms span { border: 1px solid #c0392b88; color: #f0b3a6; border-radius: 10px; padding: 1px 7px; font-size: 11px; }
.gm-trips { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 6px; } .gm-trip { width: 100%; text-align: left; }
.gm-loading { position: absolute; inset: 0; display: grid; place-items: center; font: 600 16px var(--serif, Georgia); background: #10161d; }
.gm-trip-note, .gm-alert { position: fixed; top: 60px; left: 50%; transform: translateX(-50%); z-index: 2100; background: rgba(16,25,35,.95); color: #efe4c6; border: 1px solid #ecd08e; border-radius: 8px; padding: 8px 14px; font: 600 14px system-ui; }
@media (max-width: 700px) {
  .gm-actions .gm-btn span { display: none; }
  .gm-actions { flex-wrap: wrap; justify-content: flex-end; gap: 4px; }
  .gm-speed { bottom: auto; top: calc(var(--gm-top, 140px) + 4px); right: 8px; font-size: 13px; }
  .gm-toast { top: calc(var(--gm-top, 140px) + 4px); max-width: calc(100% - 150px); }
  .gm-char { grid-template-columns: 1fr; gap: 6px; }
  .gm-prev { position: static; }
  .gm-pv { height: 170px; }
  .gm-title { font-size: 12px; } .gm-title b { display: none; }
  .gm-card { top: 150px; max-height: calc(100% - 420px); min-height: 120px; font-size: 12px; }
  .gm-card h3 { font-size: 15px; }
  .gm-prompt { bottom: 200px; }
  .gm-chatbtn { bottom: 64px; }
  .gm-fpbtn { bottom: 114px; }
  .gm-jumpbtn { bottom: 164px; } .gm-funbtn { bottom: 164px; } .gm-fun-swing { bottom: 104px; }
  .gm-stick { bottom: 64px; width: 110px; height: 110px; } .gm-knob { left: 30px; top: 30px; }
  .gm-note { font-size: 9.5px; }
}
@media (max-height: 500px) and (orientation: landscape) {
  .gm-actions .gm-btn span { display: none; }
  .gm-card { top: 52px; max-height: calc(100% - 236px); min-height: 0; }
  .gm-prompt { bottom: 60px; }
}
.gm-touch .gm-prompt kbd { display: none; }
.gm-aim { position: absolute; inset: 0; pointer-events: none; } .gm-aim[hidden] { display: none; }
.gm-aimzone { position: absolute; left: 33%; top: 35%; width: 34%; height: 30%; }
.gm-aimzone::before, .gm-aimzone::after { content: ""; position: absolute; top: 0; bottom: 0; width: 16px; border: 1.5px solid rgba(246,238,242,.55); }
.gm-aimzone::before { left: 0; border-right: 0; } .gm-aimzone::after { right: 0; border-left: 0; }
.gm-aimring { position: absolute; width: 14px; height: 14px; margin: -8.5px 0 0 -8.5px; border: 1.5px solid rgba(246,238,242,.85); border-radius: 50%; box-shadow: 0 0 2px rgba(0,0,0,.35); }
@media (max-width: 700px) { .gm-aimzone { left: 27%; width: 46%; } }
html.no-motion .gm.gm-away { transition: none; }
`;
