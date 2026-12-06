-- Chat's age check (owner default 2026-12-06, worker/chat.js): when the account confirmed "I am 13 or older" (CHAT_AGE) (ms since
-- 1970), asked once per account at its first chat. NULL: not yet; chat stays off for the account until it is set. The
-- row goes with the account ("Delete my account").
ALTER TABLE vnciv_players ADD COLUMN chat_age_at INTEGER;
