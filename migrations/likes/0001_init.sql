-- Hearts ("likes") on articles. Lives in the D1 database "kakrat-comments"
-- (binding COMMENTS_DB). functions/api/likes creates these on first use too.
-- Shown count = seed + clicks; seed is the one-off starting number set at launch.
CREATE TABLE IF NOT EXISTS likes (
  slug TEXT PRIMARY KEY,
  seed INTEGER NOT NULL DEFAULT 0,
  clicks INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS like_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_like_events_ip_created ON like_events(ip_hash, created_at);
