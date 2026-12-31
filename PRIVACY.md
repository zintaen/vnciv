# Privacy

What https://atlasvn.online stores about visitors and players, and where in this repository each statement is
implemented. The site shows a short version under **⋯ › Về bản đồ này › Quyền riêng tư** (About this map, Privacy). If
code and this file disagree, the code is what runs; please open an issue.

## Who is responsible, and your rights

CyberSkill, the studio that makes the atlas, decides what is kept and answers for it (the Law on Personal Data
Protection, 91/2025/QH15, and Decree 356/2025/NĐ-CP, both in force since 1 January 2026; they replaced Decree 13/2023).
Under that law you may ask what is held about you, have it corrected, copied, restricted or deleted, withdraw your
consent, object, complain, and sue. Write through the contact form (the Author dialog). The data that can be traced to
a person at all is the contact message you send and, from the time before 26 December 2026, an account; errors and
counts carry nothing we could find you by. The atlas asks nobody's age and is not made to collect data from children.

The services behind the site are run by companies abroad: Cloudflare (pages, map files, the Worker and its database),
Supabase (errors, counts, contact messages, live weather files), Resend (mail) and GitHub (fault reports, public). Sending the
contact form or a fault report sends your data to them.

## The atlas (no account)

- **No cookies, no stored ID.** (One exception, only while you delete an old account: the sign-in cookie below.) Preferences (theme groups, recent themes, display settings) and anything personal you
  make stay in your browser's local storage. The service worker caches the site's files for offline use.
- **Anonymous error reports and usage counts** (`web/js/app/telemetry.js` →
  `supabase/functions/vnciv-telemetry`, tables in `supabase/migrations/20261128130000_telemetry.sql`):
  - errors: message, script path, line/column, stack (origin, query and hash removed), page path, language, viewport
    class (phone/tablet/desktop), site version, browser family; at most 5 per page view;
  - events: an allow-list of names with fixed fields (page view with the page path, the language and the host name of the
    site you came from, theme chosen, layer toggled, story opened, tour
    started, search used *by kind of result, never the text*, advisor opened, share, contact sent, embed host); at most
    60 per page view;
  - no IP address and no user agent is stored (only the browser family). For rate limiting, requests are counted per
    salted hash of the IP and the day; those rows are deleted after 2 days. Error and event rows are kept.
  - nothing is sent when the browser has **Do Not Track** or **Global Privacy Control** on, or on localhost.
- **Performance classes** (`web/js/app/perf.js` → `worker/perf.js`, `worker/migrations/0003_perf.sql`): not sent while
  online play is off. When it is on: once per visit, coarse classes only (memory, processor, screen, frame rate), added to
  counts per day that are deleted after 180 days; no identifier.
- **Contact form** (Author dialog; `web/js/app/contact.js` → `supabase/functions/vnciv-contact`,
  `supabase/migrations/20261128120000_contact.sql`): stores the name (optional), email and message you send, the
  language, the page URL, your browser's user agent and a salted hash of your IP (never the raw IP), and e-mails the
  message to CyberSkill through Resend. At most 5 messages per hour per IP hash. It is used only to answer you and to stop abuse. It is
  deleted from the database after 12 months (`supabase/migrations/20261227000000_contact_retention.sql`); the copy in the
  mailbox stays until you ask for its deletion.
- **Fault reports** (the red bug, or U; `web/js/app/report.js`, `web/js/app/reportpanel.js` → `worker/report.js`): what you
  write and the picture **become public on GitHub at once**, for everybody to see; nobody looks at them first. Your words
  appear as you wrote them (a phone number or an e-mail address in them too), so put nothing private in. The words become an
  issue of `github.com/zintaen/vnciv`, written there by a bot; the picture is a file of `github.com/zintaen/vnciv-reports`.
  Nothing is sent before you press Send.
  - The picture holds the map or the 3D view as it stood when you pressed. You see it first, can black out parts (blacked out
    before it leaves your device) or leave it out.
  - By itself goes along, and is shown in the window before you send: the version, the language, a link to the place, the
    position on the map or in the game, the time and weather there, the graphics level, the browser's family and the system
    (no versions), the screen size and the page's last few error messages. Never your character's name, your saved game, an
    account or your IP address.
  - The Worker keeps no copy. It counts reports per keyed hash (HMAC) of the IP address, at most 5 an hour, and all reports per
    day, and keeps for up to a week a keyed hash of the words with the issue's number, so that a report sent twice becomes one;
    these rows go in the daily purge.
  - A picture is deleted for good at the latest about 7 months after it was sent, with its whole month, or sooner by a
    maintainer. The words stay as long as the issue does. To have either removed sooner, write through the contact form with the report's number.
  - GitHub (a company in the USA) stores both under its own policies; people may have copied what was public.
- **Other requests from your browser**: map tiles from `tiles.atlasvn.online`, live weather files and the endpoints above
  on Supabase, and photos and facts from Wikimedia Commons and Wikidata. These services receive your IP address as part
  of the request, under their own policies; the site sends them no identifier.

## Nhập vai (role-play)

**Playing together, chat and accounts are switched off** (since 26 December 2026; the switch: `web/js/ext/game/online.js`).
The page connects to no game or chat server and shows no sign-in; the character and the game stay in your browser (Game
save, below). If you made an account before and want it deleted: **About this map → Privacy → Delete an old account**,
with its email and PIN; it goes from the server at once. If that does not work, or the PIN is forgotten, write to us
through the contact form (Contact, below). The Worker answers none of these routes except what that deletion needs (sign
in, sign out, delete), and goes on purging what has expired. What follows about accounts, progress, presence, chat, parties and the cloud save says what is stored of that
time, and what applies if they are switched on again.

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
2026; a value saved before is deleted from your browser the next time the role-play opens.) Sign-up asks for consent (Law 91/2025/QH15).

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
consent, Law 91/2025/QH15); the save key is a separate derivation from the sign-in value above.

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

**Delete my account** (About this map → Privacy → Delete an old account, confirmed with your email and PIN) removes your player row, sessions, reset
code, progress, scores and cloud save at once (`worker/auth.js`). Expired sessions and codes are purged daily.

On failures the Worker logs the request path and an error name (for a failed reset email, the mail service's error
message with addresses masked); never emails, PINs, codes or tokens.

## Contact

Questions or requests about your data: the contact form in the Author dialog of the site, or a GitHub issue (do not
post personal data in it).
