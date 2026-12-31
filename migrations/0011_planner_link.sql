-- Link the marketing planner sheet and its folder, unless someone already set them in Ads > Connections.
INSERT OR IGNORE INTO settings (key, value) VALUES ('marketing', '{"sheet":"11ZnG6h_z_uAF-d9f_DmwJWEuismyWzH0s5LvEyNbVuw","folder":"https://drive.google.com/drive/folders/1VPO9NqoyCS3e7WvWBqAiaN8_BzJgRFsB"}');
CREATE INDEX IF NOT EXISTS idx_tasks_open_due ON tasks(due_date) WHERE is_completed = 0;
