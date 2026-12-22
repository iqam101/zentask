-- The one Google Drive account Zen Task is connected to. The refresh token is encrypted (see worker/drive.ts).
-- Kept out of `settings`, because GET /api/settings returns every row of that table to the browser.
CREATE TABLE IF NOT EXISTS drive_connection (
  id TEXT PRIMARY KEY CHECK (id = 'main'),
  email TEXT NOT NULL,
  refresh_token TEXT NOT NULL,
  connected_by TEXT,
  connected_at TEXT NOT NULL
);
