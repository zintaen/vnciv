-- Field performance counts (worker/perf.js, from web/js/app/perf.js). Per UTC day, per field, per bucket: a count.
-- One row per field (never a combination of fields); no IP, user agent, id or time finer than the day. Rows older
-- than 180 days go in the daily purge.
CREATE TABLE IF NOT EXISTS vnciv_perf (
  day TEXT NOT NULL,
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (day, field, value)
);
