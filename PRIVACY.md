# Privacy

What https://atlasvn.online stores about visitors and players, and where in this repository each statement is
implemented. The site shows a short version under **Số liệu › Nguồn** (Data › Sources, the atlas) and in the role-play **Account** dialog
("Privacy: what is kept and how to delete it"). If code and this file disagree, the code is what runs; please open an
issue.

## The atlas (no account)

- **No cookies, no stored ID.** Preferences (theme groups, recent themes, display settings) and anything personal you
  make stay in your browser's local storage. The service worker caches the site's files for offline use.
- **Anonymous error reports and usage counts** (`web/js/app/telemetry.js` →
  `supabase/functions/vnciv-telemetry`, tables in `supabase/migrations/20261128130000_telemetry.sql`):
  - errors: message, script path, line/column, stack (origin, query and hash removed), page path, language, viewport
    class (phone/tablet/desktop), site version, browser family; at most 5 per page view;
  - events: an allow-list of names with fixed fields (page view, theme chosen, layer toggled, story opened, tour
    started, search used *by kind of result, never the text*, advisor opened, share, contact sent, embed host); at most
    60 per page view;
  - no IP address and no user agent is stored (only the browser family). For rate limiting, requests are counted per
    salted hash of the IP and the day; those rows are deleted after 2 days. Error and event rows are kept.
  - nothing is sent when the browser has **Do Not Track** or **Global Privacy Control** on, or on localhost.
- **Performance telemetry** (`web/js/app/perf.js` → `worker/perf.js`, `worker/migrations/0003_perf.sql`): anonymized coarse performance buckets (`POST /api/perf`) sent at session end; no personal identifiers.
- **Contact form** (Author dialog; `web/js/app/contact.js` → `supabase/functions/vnciv-contact`,
  `supabase/migrations/20261128120000_contact.sql`): stores the name (optional), email and message you send, the
  language, the page URL, your browser's user agent and a salted hash of your IP (never the raw IP), and e-mails the
  message to CyberSkill through Resend. At most 5 messages per hour per IP hash. No automatic deletion is set up.
- **Other requests from your browser**: map tiles from `tiles.atlasvn.online`, live weather files and the endpoints above
  on Supabase, and photos and facts from Wikimedia Commons and Wikidata. These services receive your IP address as part
  of the request, under their own policies; the site sends them no identifier.

## Nhập vai (role-play)

Guests can play without an account; then nothing about them is stored on the server.

**Account** (optional; `worker/auth.js`, tables in `worker/migrations/0001_players.sql`), stored in Cloudflare D1:

- your email, lower-cased, used only to send a PIN reset code (through Resend);
- a salted PBKDF2-SHA256 hash with a server-side pepper of a value derived from your PIN. The PIN itself never leaves
  your device: the page sends only PBKDF2-SHA256(PIN, 600,000 rounds, salt = SHA-256 of your email) (`net.js pinKey`),
  and the PIN rules (6 digits, no run or repeat) are checked in the page;
- your display name, home province and avatar look code; when the account was created; failed sign-in count and lock time;
- sessions: a random token in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`vnciv_s`, path `/api`, 90 days); the
  database keeps only its SHA-256;
- reset codes: an HMAC of the code, valid 10 minutes;
- rate limits: counters keyed by an HMAC of the IP or email (never the raw value), purged daily once their window has passed.

**Never stored on the server in a readable form:** age, gender, former home province or anything else picked in the
character dialog: those stay in your browser (and, only if you turn on the cloud save, inside its encrypted copy). (The optional "generation" field went with the generation journey on 30 November
2026; a value saved before is deleted from your browser the next time the role-play opens.) Sign-up asks for consent (Decree 13/2023/NĐ-CP).

**Progress and leaderboard** (`worker/progress.js`, `worker/migrations/0002_progress.sql`): for signed-in players, the
scene last arrived in and its time, and one row per scored item per week with the home province at that moment. Rows
older than 12 weeks are deleted daily. The weekly board (`/api/game/board`) is public and shows display name, home
province and points of the top 20.

- **Online presence** (`worker/presence.js`, Cloudflare Durable Objects): while you are connected, other players in your area see your display name, home province, avatar, movements, vehicle/combat/living-world state, and signed-in player chat (`worker/chat.js`, room-wide or `/` within 30 m). The connection holds your IP address in memory to cap connections per address; nothing is kept after you leave. The public count (`/api/presence/count`) is numbers per room and per home province only.

**Co-op parties** (`worker/party.js`): members see each other's name, home province, avatar and scene while the party
exists; nothing is stored. (The page no longer offers parties since 8 December 2026.)

**Game save** (`web/js/core/gamestate.js`): your character, scene and spot, passport stamps, quests done, trips and
what the locals remember of you, as one versioned object in this browser (localStorage `vnciv-save`; older pages kept
it in three keys, `vnciv-game`, `vnciv-game-play` and `vnciv-game-npc`, which are moved into it and removed).

**Cloud save** (`worker/save.js`, `worker/migrations/0004_save.sql`; the page no longer offers it since 8 December
2026, and a copy written before stays encrypted on the server until the account is deleted): the game save is encrypted on your device before it is sent, with AES-GCM and a key
derived from your PIN (PBKDF2-SHA256, 600,000 rounds, a random salt per account, and a per-account value from the
server so that a copy of the database alone is not enough to guess PINs). The key stays on your device (IndexedDB,
not exportable) until you sign out. The server stores only the encrypted copy, its salt, a format version, a revision
number and the time of the last write; it cannot read your save. When two devices write, the copy written last wins
and the device whose copy was replaced keeps it as a local backup (`vnciv-save-backup`), which Account can put back.
Account → Delete the cloud copy removes it at once; a PIN reset removes it (the new PIN cannot open it); deleting the
account removes it. If you forget your PIN, the cloud copy cannot be opened by anyone. The box is off until you tick it (explicit
consent, Decree 13/2023/NĐ-CP); the save key is a separate derivation from the sign-in value above.

**Known limit of a 6-digit PIN.** A 6-digit PIN has only 10^6 values. The slow key derivations and the pepper make
guessing expensive and stop anyone who has only a copy of the database, but someone who held both the database and the
server's pepper (or the server itself) could try every PIN offline and open the account and its cloud save. Use a PIN
you use nowhere else.

**Journal, photos and stamps** (`web/js/ext/game/journal.js`): kept in this browser only; nothing is uploaded unless
you share a card yourself. A photo keeps where in the scene and when it was taken and the live weather there then
(for the notebook's postcards). The role-play no longer adds to them since 8 December 2026; what was kept stays in the
notebook.

## 📔 Sổ tay của tôi (My notebook)

`web/js/ext/notebook/` (⋯ › Sổ tay của tôi in the atlas). Everything in it stays on this device:

- **localStorage `vnciv-notebook`**: the places you add (kind, years, the commune's old and 2025 codes and name, an
  optional address you type, its map position), the dishes you tick, your postcard notes, the planner's last choice
  and the "show my places" switch.
- **IndexedDB `vnciv-notebook`**: your own photos. The position and time are read from the file's EXIF in the browser;
  the notebook keeps a smaller re-encoded copy without the file's metadata. Nothing is uploaded.
- **Postcard links** (`#pc=…`) carry only what you put on the card: the place name, its map position, the time, the
  weather then and your note (no photo, no name, no account). Whoever opens one sees a read-only card; nothing is
  written to their device's notebook or game.
- **Export** downloads one JSON file of the notebook, the role-play journal and your photos; **Import** merges such a
  file back (every field is checked). **Delete all** removes the notebook, your photos and the role-play journal from
  this browser; the character and passport stamps (the game save) stay, see Account below.

**"Hỏi thêm" AI guide** (`worker/ask.js`): switched off; it answers "not enabled" and receives no free text.

**Delete my account** (Account → Delete my account, confirmed with your email and PIN) removes your player row, sessions, reset
code, progress, scores and cloud save at once (`worker/auth.js`). Expired sessions and codes are purged daily.

On failures the Worker logs the request path and an error name (for a failed reset email, the mail service's error
message with addresses masked); never emails, PINs, codes or tokens.

## Contact

Questions or requests about your data: the contact form in the Author dialog of the site, or a GitHub issue (do not
post personal data in it).
