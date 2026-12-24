-- Newsletter tables (D1 database kakrat-comments). Created automatically on first use by
-- functions/api/newsletter/shared.ts; tests/newsletter-functions.test.ts keeps the two in step.
CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  first_name TEXT,
  page TEXT,
  source TEXT NOT NULL DEFAULT 'site',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','unsubscribed','bounced','complained')),
  token TEXT,
  confirm_sends INTEGER NOT NULL DEFAULT 0,
  confirm_sent_at TEXT,
  soft_bounces INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT,
  requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  confirmed_at TEXT,
  left_at TEXT,
  synced_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_newsletter_status ON newsletter_subscribers(status, confirmed_at);

CREATE UNIQUE INDEX IF NOT EXISTS idx_newsletter_token ON newsletter_subscribers(token);

CREATE TABLE IF NOT EXISTS newsletter_issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL,
  preview TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  html TEXT NOT NULL,
  tested_html_hash TEXT,
  sending_since TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS newsletter_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_id INTEGER NOT NULL,
  campaign_id INTEGER,
  recipients INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing','sent','unknown','failed')),
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS newsletter_recipients (
  issue_id INTEGER NOT NULL,
  subscriber_id INTEGER NOT NULL,
  batch_id INTEGER NOT NULL,
  PRIMARY KEY (issue_id, subscriber_id)
);

CREATE TABLE IF NOT EXISTS newsletter_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

