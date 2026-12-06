-- Free-text chat (owner 2026-12-06, worker/chat.js). Chat lines are relayed, never stored, except:
-- vnciv_chat_reports: a line another player reported (its text, sender, reporter, room and times), kept 72 hours for
-- review, then removed (the daily purge and every new report). "Delete my account" removes the rows where the account
-- is the sender or the reporter.
CREATE TABLE IF NOT EXISTS vnciv_chat_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  msg TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  reporter_id TEXT NOT NULL,
  room TEXT NOT NULL,
  text TEXT NOT NULL,
  sent INTEGER NOT NULL,
  at INTEGER NOT NULL,
  UNIQUE (msg, reporter_id)
);
CREATE INDEX IF NOT EXISTS vnciv_chat_reports_at ON vnciv_chat_reports (at);
CREATE INDEX IF NOT EXISTS vnciv_chat_reports_sender ON vnciv_chat_reports (sender_id);
CREATE INDEX IF NOT EXISTS vnciv_chat_reports_reporter ON vnciv_chat_reports (reporter_id);
-- vnciv_chat_bans: an account that may not chat until `until` (ms since 1970), with a reason code. Added by the owner
-- with SQL (docs/ARCHITECTURE.md "Privacy"); expired rows go in the daily purge. Kept when the account is deleted
-- (an owner decision pending: see the chat PR).
CREATE TABLE IF NOT EXISTS vnciv_chat_bans (
  player_id TEXT PRIMARY KEY,
  until INTEGER NOT NULL,
  reason TEXT NOT NULL CHECK (reason IN ('abuse', 'spam', 'sexual', 'hate', 'threat', 'minor', 'other')),
  at INTEGER NOT NULL
);
