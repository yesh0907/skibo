ALTER TABLE creation_attempts ADD COLUMN checked_at INTEGER NOT NULL DEFAULT 0;
CREATE INDEX rooms_to_check ON creation_attempts(checked_at);
CREATE INDEX room_members ON memberships(room_id);
