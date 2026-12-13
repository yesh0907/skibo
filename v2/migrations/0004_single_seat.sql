CREATE UNIQUE INDEX one_seat ON memberships(player_id);
ALTER TABLE players ADD COLUMN handle TEXT COLLATE NOCASE;
CREATE UNIQUE INDEX unique_handle ON players(handle);
-- Give existing simple usernames priority, oldest profile first.
UPDATE players SET handle = lower(display_name)
WHERE display_name NOT GLOB '*[^A-Za-z0-9_-]*'
AND rowid IN (SELECT min(rowid) FROM players GROUP BY lower(display_name));
ALTER TABLE creation_attempts ADD COLUMN host_id TEXT;
UPDATE creation_attempts SET host_id = player_id
WHERE EXISTS (SELECT 1 FROM memberships m WHERE m.player_id = creation_attempts.player_id AND m.room_id = creation_attempts.room_id);
CREATE INDEX hosted_room ON creation_attempts(host_id);
