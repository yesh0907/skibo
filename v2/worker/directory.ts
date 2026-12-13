import type { Identity } from "../shared/room";

export async function handleFor(db: D1Database, player: Identity) {
  const base =
    player.displayName
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "player";
  for (let i = 0; i < 4; i++) {
    const handle =
      i === 0 ? base : base + "-" + crypto.randomUUID().slice(0, 5);
    const [, rows] = await db.batch<{ handle: string }>([
      db
        .prepare(
          "UPDATE OR IGNORE players SET handle = ? WHERE id = ? AND handle IS NULL",
        )
        .bind(handle, player.id),
      db.prepare("SELECT handle FROM players WHERE id = ?").bind(player.id),
    ]);
    const name = rows?.results[0]?.handle;
    if (typeof name === "string") return name;
  }
  throw new Error("Could not assign username");
}

export async function seat(db: D1Database, id: string) {
  return db
    .prepare(
      `SELECT m.room_id AS roomId, c.completed, c.attempt_id AS attemptId,
    c.player_id AS owner, c.host_id AS hostId, coalesce('@'||p.handle,c.invite) AS invite
    FROM memberships m JOIN creation_attempts c USING(room_id)
    LEFT JOIN players p ON p.id=c.host_id WHERE m.player_id=?`,
    )
    .bind(id)
    .first<{
      roomId: string;
      completed: number;
      attemptId: string;
      owner: string;
      hostId: string | null;
      invite: string;
    }>();
}

export function release(db: D1Database, id: string, roomId: string) {
  return db
    .prepare("DELETE FROM memberships WHERE player_id=? AND room_id=?")
    .bind(id, roomId);
}
