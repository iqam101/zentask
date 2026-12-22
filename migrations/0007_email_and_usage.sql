-- Email through the two Hostinger mailboxes, automatic emails and the Cloudflare usage panel.

-- Encrypted keys (mailbox passwords, relay key, Cloudflare token). See worker/secrets.ts.
-- Kept out of `settings`, because GET /api/settings returns every row of that table to the browser.
CREATE TABLE IF NOT EXISTS app_secrets (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);

-- One row per automatic email reason already handled, so nothing is sent twice.
CREATE TABLE IF NOT EXISTS email_auto_log (
  key TEXT PRIMARY KEY,
  client_id TEXT,
  created_at TEXT NOT NULL
);

-- Which mailbox an email went out from.
ALTER TABLE message_log ADD COLUMN mailbox TEXT;
-- Leave a client out of automatic emails.
ALTER TABLE clients ADD COLUMN auto_emails INTEGER NOT NULL DEFAULT 1;
