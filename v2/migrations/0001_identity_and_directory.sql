CREATE TABLE players (
  id TEXT PRIMARY KEY,
  credential_hash TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE creation_attempts (
  player_id TEXT NOT NULL REFERENCES players(id),
  attempt_id TEXT NOT NULL,
  room_id TEXT NOT NULL UNIQUE,
  completed INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (player_id, attempt_id)
);
CREATE TABLE memberships (
  player_id TEXT NOT NULL REFERENCES players(id),
  room_id TEXT NOT NULL,
  PRIMARY KEY (player_id, room_id)
);
