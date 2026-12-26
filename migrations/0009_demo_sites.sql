-- Websites and systems we built, with demo logins to share with clients (Zenthoz → Websites / Systems).
CREATE TABLE IF NOT EXISTS demo_sites (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                                -- website | system
  name TEXT NOT NULL,
  niche TEXT,
  url TEXT,
  notes TEXT,                                        -- for us only, never copied to clients
  logins TEXT NOT NULL DEFAULT '[]',                 -- [{id,label,url,username,common,password}], password encrypted
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
