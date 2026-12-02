-- Cloud save (worker/save.js): one row per signed-in player who turned it on. `data` is the GameState sealed on the
-- device (AES-GCM, key from the player's PIN; ext/game/cloud.js): the server cannot read it. Stored next to it only
-- what the device needs to open and order it: the key-derivation salt, the format version, a revision number (the
-- version check) and the server time of the last write. "Delete my account" removes the row; a PIN reset too (a new
-- PIN cannot open it).
CREATE TABLE IF NOT EXISTS vnciv_save (
  player_id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  salt TEXT NOT NULL,
  v INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  at INTEGER NOT NULL
);
