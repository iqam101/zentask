-- Why a post or an ad was turned down, so the next ones are better. Mirrored to a file in the marketing folder that Claude reads.
CREATE TABLE IF NOT EXISTS content_feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL,                                 -- the post ID, or the ad's title
  title TEXT NOT NULL,
  kind TEXT NOT NULL,                                -- image | motion | video | ad
  tags TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL,
  media TEXT,                                        -- the Drive file that was turned down
  by_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_content_feedback_ref ON content_feedback(ref, id);
