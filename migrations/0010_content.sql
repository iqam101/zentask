-- Social posts waiting for approval (Ads tab). They come from the Google Sheet; once approved, this copy is what is posted.
CREATE TABLE IF NOT EXISTS content_posts (
  id TEXT PRIMARY KEY,                               -- the ID column of the sheet, e.g. 2027-W01-1
  kind TEXT NOT NULL,                                -- image | motion | video
  title TEXT NOT NULL,
  caption TEXT NOT NULL,
  media TEXT NOT NULL,                               -- Google Drive file id
  platforms TEXT NOT NULL DEFAULT 'facebook,instagram',
  post_at TEXT NOT NULL,                             -- UTC
  status TEXT NOT NULL DEFAULT 'waiting',            -- waiting | approved | posting | posted | failed | missed
  approved_by TEXT,
  approved_at TEXT,
  fb_id TEXT,
  ig_container TEXT,
  ig_id TEXT,
  error TEXT,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_content_posts_status ON content_posts(status, post_at);
CREATE INDEX IF NOT EXISTS idx_content_posts_at ON content_posts(post_at);
