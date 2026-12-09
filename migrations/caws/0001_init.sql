-- Created automatically by functions/api/caws/index.ts (ensureCawsTable)
-- on first use, in the D1 database "kakrat-comments" (binding COMMENTS_DB).
-- Kept here as a record of the schema; running it by hand is harmless.
CREATE TABLE IF NOT EXISTS caws (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  about TEXT NOT NULL,
  body TEXT NOT NULL,
  profile_url TEXT,
  photo TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  approved_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_caws_status_created ON caws(status, created_at);
