-- Role-play mode accounts (phase G0). Stored: the email (lower case, only for PIN reset codes), the PIN as a
-- PBKDF2-SHA256 hash with its own salt (and a pepper kept as a Worker secret), the display name, home province and
-- avatar look. Never age, gender or anything else. "Delete my account" removes the player's rows from all tables.
CREATE TABLE IF NOT EXISTS vnciv_players (
  id TEXT PRIMARY KEY,
  email_lc TEXT NOT NULL UNIQUE,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  created INTEGER NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  display_name TEXT NOT NULL,
  home TEXT NOT NULL,
  look TEXT NOT NULL
);
-- sessions: only the SHA-256 of the cookie's token
CREATE TABLE IF NOT EXISTS vnciv_sessions (
  id_hash TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS vnciv_sessions_player ON vnciv_sessions (player_id);
-- PIN reset codes: an HMAC of the code, 10 minutes, 5 tries
CREATE TABLE IF NOT EXISTS vnciv_resets (
  player_id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires INTEGER NOT NULL,
  tries INTEGER NOT NULL DEFAULT 0
);
-- rate limits: fixed windows keyed by an HMAC of the IP or email (never the raw value)
CREATE TABLE IF NOT EXISTS vnciv_rate (
  key TEXT PRIMARY KEY,
  win INTEGER NOT NULL,
  n INTEGER NOT NULL
);
