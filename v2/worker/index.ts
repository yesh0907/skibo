import { invitePath } from "../shared/invite";
import { handleFor, seat, release } from "./directory";
import { getAgentByName, routeAgentRequest } from "agents";
import { Effect, Schedule } from "effect";
import { z } from "zod";
import type {
  Departure,
  Identity,
  Reply,
  RoomView,
  SeatConflict,
} from "../shared/room";
import { getIdentity, hashCredential, identityCookie } from "./identity";
export { GameRoom } from "./game-room";

const DisplayName = z.string().trim().min(1).max(32);
const Profile = z.object({ displayName: DisplayName });
const Create = z.object({ attemptId: z.uuid() });
const RoomId = z.uuid();
function inviteCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from(
    crypto.getRandomValues(new Uint8Array(7)),
    (n) => alphabet[n % 32],
  ).join("");
}
const failure = (
  code: string,
  message: string,
  status: number,
  retryable = false,
  details?: SeatConflict,
) =>
  Response.json(
    { ok: false, error: { code, message, retryable, details } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
const success = (value: unknown, headers?: HeadersInit) =>
  Response.json(
    { ok: true, value },
    { headers: { "Cache-Control": "no-store", ...headers } },
  );

// Retry only recognized transient infrastructure failures, with a bounded budget.
async function storageOperation<T>(operation: () => Promise<T>): Promise<T> {
  return Effect.runPromise(
    Effect.tryPromise({ try: operation, catch: (cause) => cause }).pipe(
      Effect.retry({
        schedule: Schedule.exponential("50 millis"),
        times: 2,
        while: (cause) =>
          /overload|temporar|network|SQLITE_BUSY|reset|retry/i.test(
            String(cause),
          ),
      }),
    ),
  );
}

const SwitchRequest = z.object({
  leave: z
    .object({
      roomId: RoomId,
      revision: z.int().nonnegative(),
      gameId: z.uuid().optional(),
    })
    .optional(),
});

async function leaveRoom(
  env: SkiboV2Env,
  identity: Identity,
  { roomId, revision, gameId }: Departure,
) {
  const room = await getAgentByName(env.GameRoom, roomId);
  const departure = await room.leave(identity.id, revision, gameId);
  if (!departure.ok) return false;
  await env.DB.batch([
    release(env.DB, identity.id, roomId),
    env.DB.prepare(
      "UPDATE creation_attempts SET host_id=? WHERE room_id=? AND host_id=?",
    ).bind(departure.hostId, roomId, identity.id),
  ]);
  return true;
}

// Join a table by key. A player seated elsewhere must name that seat in `leave`;
// the target is checked before the seat is released, so a failed switch keeps them.
async function joinRoom(
  env: SkiboV2Env,
  identity: Identity,
  key: string,
  leave?: Departure,
): Promise<Response> {
  const record = await env.DB.prepare(
    `SELECT c.room_id, c.host_id, p.handle,
    EXISTS(SELECT 1 FROM memberships m WHERE m.player_id=? AND m.room_id=c.room_id) AS seated
    FROM creation_attempts c
    LEFT JOIN players p ON p.id=c.host_id
    WHERE (c.room_id=? OR c.invite=? OR ('@'||p.handle)=?) AND c.completed=1`,
  )
    .bind(identity.id, key, key.toUpperCase(), key.toLowerCase())
    .first<{
      room_id: string;
      host_id: string | null;
      handle: string | null;
      seated: number;
    }>();
  if (!record)
    return failure("RoomNotFound", "No open room for that name or code.", 404);
  const roomId = record.room_id;
  const target = await getAgentByName(env.GameRoom, roomId);
  let departed: SeatConflict["current"] | undefined;
  if (!record.seated) {
    const current = await seat(env.DB, identity.id);
    if (current && current.roomId !== roomId) {
      if (!current.completed)
        return failure(
          "AlreadySeated",
          "Leave your current table before joining another.",
          409,
        );
      const open = await target.preview(identity.id);
      if (!open.ok) return Response.json(open, { status: 409 });
      const view = await (
        await getAgentByName(env.GameRoom, current.roomId)
      ).resume(identity.id);
      // The room is authoritative: a seat it no longer holds is a stale D1 row.
      if (!view) await release(env.DB, identity.id, current.roomId).run();
      else {
        const summary = {
          roomId: view.roomId,
          invite: current.invite,
          creatorId: view.creatorId,
          phase: view.phase,
          participants: view.participants,
          revision: view.revision,
          gameId: view.board?.gameId,
        };
        if (leave?.roomId !== current.roomId)
          return failure(
            "AlreadySeated",
            "Leave your current table before joining another.",
            409,
            false,
            {
              viewerId: identity.id,
              current: summary,
              target: {
                ...open.value,
                invite: record.handle ? "@" + record.handle : key,
              },
            },
          );
        if (!(await leaveRoom(env, identity, leave)))
          return failure(
            "SeatChanged",
            "Your table just changed. Take a look and try again.",
            409,
          );
        departed = summary;
      }
    }
  }
  if (!record.seated) {
    const reservation = await env.DB.prepare(
      "INSERT OR IGNORE INTO memberships(player_id,room_id) VALUES (?,?)",
    )
      .bind(identity.id, roomId)
      .run();
    if (
      !reservation.meta.changes &&
      (await seat(env.DB, identity.id))?.roomId !== roomId
    )
      return failure(
        "AlreadySeated",
        "Leave your current table before joining another.",
        409,
      );
  }
  const joined = await storageOperation<Reply<RoomView>>(() =>
    target.join(identity),
  );
  if (!joined.ok) {
    await release(env.DB, identity.id, roomId).run();
    // The table filled or started after the preview: take back a lobby seat.
    if (departed?.phase === "lobby")
      await joinRoom(env, identity, departed.roomId).catch(() => undefined);
    return Response.json(joined, { status: 409 });
  }
  const host = joined.value.participants[0]!;
  const handle =
    record.host_id === host.id && record.handle
      ? record.handle
      : await handleFor(env.DB, host);
  if (!record.seated && host.id !== identity.id)
    await handleFor(env.DB, identity);
  if (record.host_id !== host.id)
    await env.DB.prepare(
      "UPDATE creation_attempts SET host_id=? WHERE room_id=? AND host_id IS NOT ?",
    )
      .bind(host.id, roomId, host.id)
      .run();
  return success({ ...joined.value, invite: "@" + handle });
}

export default {
  async scheduled(_event, env) {
    // Recheck a bounded batch hourly. Old rows come first, including pre-upgrade rooms.
    const now = Date.now();
    const rows = await env.DB.prepare(
      "SELECT room_id FROM creation_attempts WHERE checked_at < ? ORDER BY checked_at LIMIT 20",
    )
      .bind(now - 86400000)
      .all<{ room_id: string }>();
    for (const { room_id: id } of rows.results) {
      const room = await getAgentByName(env.GameRoom, id);
      const members = await room.directory();
      if (!members) {
        await env.DB.batch([
          env.DB.prepare("DELETE FROM memberships WHERE room_id = ?").bind(id),
          env.DB.prepare(
            "DELETE FROM creation_attempts WHERE room_id = ?",
          ).bind(id),
        ]);
        continue;
      }
      await env.DB.batch([
        env.DB.prepare(
          "UPDATE creation_attempts SET checked_at = ?, completed = 1, host_id = ? WHERE room_id = ?",
        ).bind(now, members[0] ?? null, id),
        env.DB.prepare("DELETE FROM memberships WHERE room_id = ?").bind(id),
        ...members.map((player) =>
          env.DB.prepare(
            "INSERT OR IGNORE INTO memberships (player_id, room_id) VALUES (?, ?)",
          ).bind(player, id),
        ),
      ]);
    }
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    const isAgent = url.pathname.startsWith("/agents/");
    if (!isAgent && !url.pathname.startsWith("/api/"))
      return env.ASSETS.fetch(request);
    // Browser writes and WebSocket upgrades must originate on this application.
    if (
      (request.method !== "GET" || isAgent) &&
      request.headers.get("origin") !== url.origin
    ) {
      return failure("ForbiddenOrigin", "Open this action from the game.", 403);
    }
    if (Number(request.headers.get("content-length") ?? 0) > 8192)
      return failure("TooLarge", "Request too large.", 413);
    try {
      const identity = await storageOperation(() =>
        getIdentity(request, env.DB),
      );
      if (url.pathname === "/api/home" && request.method === "GET") {
        const current = identity && (await seat(env.DB, identity.id));
        if (!identity || !current?.completed)
          return success({ identity, room: null });
        const agent = await getAgentByName(env.GameRoom, current.roomId);
        const view = await agent.resume(identity.id);
        if (!view) return success({ identity, room: null });
        const invite =
          current.hostId === view.creatorId && current.invite.startsWith("@")
            ? current.invite
            : "@" + (await handleFor(env.DB, view.participants[0]!));
        return success({ identity, room: { ...view, invite } });
      }
      if (url.pathname === "/api/me" && request.method === "GET")
        return success(identity);
      if (url.pathname === "/api/identity" && request.method === "POST") {
        if (identity) return success(identity);
        const input = Profile.parse(await request.json());
        const credential = crypto.randomUUID();
        const player = {
          id: crypto.randomUUID(),
          displayName: input.displayName,
        };
        await storageOperation(async () => {
          await env.DB.prepare(
            "INSERT INTO players (id, credential_hash, display_name, created_at) VALUES (?, ?, ?, ?)",
          )
            .bind(
              player.id,
              await hashCredential(credential),
              player.displayName,
              Date.now(),
            )
            .run();
        });
        return success(player, {
          "Set-Cookie": identityCookie(credential, url),
        });
      }
      if (!identity)
        return failure(
          "Unauthenticated",
          "Enter your display name first.",
          401,
        );

      if (url.pathname === "/api/identity/name" && request.method === "POST") {
        const { displayName } = Profile.parse(await request.json());
        await storageOperation(() =>
          env.DB.prepare("UPDATE players SET display_name = ? WHERE id = ?")
            .bind(displayName, identity.id)
            .run(),
        );
        return success({ ...identity, displayName });
      }
      if (url.pathname === "/api/rooms" && request.method === "GET") {
        const current = await seat(env.DB, identity.id);
        return success(
          current?.completed
            ? [{ roomId: current.roomId, invite: current.invite }]
            : [],
        );
      }
      if (url.pathname === "/api/rooms" && request.method === "POST") {
        const input = Create.parse(await request.json());
        await handleFor(env.DB, identity);
        let current = await seat(env.DB, identity.id);
        for (let tries = 0; !current && tries < 4; tries++) {
          const id = crypto.randomUUID();
          // Reserve the seat and create its directory entry in the same D1 transaction.
          await env.DB.batch([
            env.DB.prepare(
              `INSERT OR IGNORE INTO creation_attempts
              (player_id, attempt_id, room_id, checked_at, invite, host_id)
              SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM memberships WHERE player_id=?)`,
            ).bind(
              identity.id,
              input.attemptId,
              id,
              Date.now(),
              inviteCode(),
              identity.id,
              identity.id,
            ),
            env.DB.prepare(
              "INSERT OR IGNORE INTO memberships SELECT player_id, room_id FROM creation_attempts WHERE room_id=?",
            ).bind(id),
          ]);
          current = await seat(env.DB, identity.id);
        }
        if (!current)
          return failure("ExpiredAttempt", "Start a new room request.", 409);
        const { roomId, completed, owner, attemptId, invite } = current;
        if (!completed) {
          if (owner !== identity.id)
            return failure(
              "AlreadySeated",
              "Return to your current table.",
              409,
            );
          await storageOperation(async () => {
            const room = await getAgentByName(env.GameRoom, roomId);
            await room.initialize(roomId, identity, attemptId);
          });
          await env.DB.prepare(
            "UPDATE creation_attempts SET completed=1 WHERE room_id=?",
          )
            .bind(roomId)
            .run();
        }
        return success({ roomId, inviteLink: url.origin + invitePath(invite) });
      }
      const leave = url.pathname.match(/^\/api\/rooms\/([^/]+)\/leave$/);
      if (leave && request.method === "POST") {
        const id = RoomId.parse(leave[1]);
        const { revision, gameId } = z
          .object({
            revision: z.int().nonnegative(),
            gameId: z.uuid().optional(),
          })
          .parse(await request.json());
        if (!(await leaveRoom(env, identity, { roomId: id, revision, gameId })))
          return failure(
            "CannotLeave",
            "The table changed. Please try leaving again.",
            409,
          );
        return success(true);
      }
      const join = url.pathname.match(/^\/api\/rooms\/([^/]+)\/join$/);
      if (join && request.method === "POST") {
        const key = z
          .union([
            RoomId,
            z.string().regex(/^(?:@[a-z0-9_-]{1,38}|[a-z0-9]{7})$/i),
          ])
          .parse(join[1]);
        const { leave } = SwitchRequest.parse(await request.json());
        return await joinRoom(env, identity, key, leave);
      }
      const agent = url.pathname.match(/^\/agents\/game-room\/([^/]+)$/);
      if (isAgent) {
        if (
          !agent ||
          request.method !== "GET" ||
          request.headers.get("upgrade")?.toLowerCase() !== "websocket"
        ) {
          return failure("NotFound", "Unknown room endpoint.", 404);
        }
        const roomId = RoomId.parse(agent[1]);
        const membership = await env.DB.prepare(
          "SELECT 1 FROM memberships WHERE player_id = ? AND room_id = ?",
        )
          .bind(identity.id, roomId)
          .first();
        if (!membership)
          return failure("NotParticipant", "Join this room first.", 403);
        const headers = new Headers(request.headers);
        headers.set("x-skibo-player-id", identity.id);
        return (
          (await routeAgentRequest(new Request(request, { headers }), env)) ??
          failure("NotFound", "Unknown room.", 404)
        );
      }
      return failure("NotFound", "Unknown endpoint.", 404);
    } catch (error) {
      if (error instanceof z.ZodError || error instanceof SyntaxError)
        return failure("InvalidInput", "Check the submitted values.", 400);
      console.error(
        JSON.stringify({ event: "request_failed", path: url.pathname }),
      );
      return failure(
        "Unavailable",
        "Could not finish. Please retry.",
        503,
        true,
      );
    }
  },
} satisfies ExportedHandler<SkiboV2Env>;
