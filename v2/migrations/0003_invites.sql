ALTER TABLE creation_attempts ADD COLUMN invite TEXT;
CREATE UNIQUE INDEX room_invite ON creation_attempts(invite);
UPDATE OR IGNORE creation_attempts SET invite = upper(substr(room_id, 1, 7));
UPDATE creation_attempts SET invite = upper(substr(hex(randomblob(4)), 1, 7)) WHERE invite IS NULL;
