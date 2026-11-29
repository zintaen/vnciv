-- Role-play province team competition (phase G3, worker/progress.js). Only signed-in players have rows. Stored: the
-- scene the server last saw the player arrive in and its server time (plausibility checks), the last progress event
-- number (replays), and one row per scored thing per ISO week with the player's home province at that moment (the
-- team). No email, no name here (the leaderboard joins vnciv_players for the display name). "Delete my account"
-- removes these rows too; the daily purge drops weeks older than 12 weeks.
CREATE TABLE IF NOT EXISTS vnciv_where (
  player_id TEXT PRIMARY KEY,
  city TEXT NOT NULL,
  at INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS vnciv_score (
  player_id TEXT NOT NULL,
  week TEXT NOT NULL,
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  pts INTEGER NOT NULL,
  home TEXT NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (player_id, week, key)
);
CREATE INDEX IF NOT EXISTS vnciv_score_week ON vnciv_score (week, home);
CREATE INDEX IF NOT EXISTS vnciv_score_at ON vnciv_score (at);
