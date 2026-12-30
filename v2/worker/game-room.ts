import { depart } from "../application/leave";
import {
  Agent,
  callable,
  getCurrentAgent,
  type Connection,
  type ConnectionContext,
} from "agents";
import { startGame } from "../application/start-game";
import { gameAction } from "../application/game-action";
import { Effect } from "effect";
import { RoomRepository, setStockSize } from "../application/set-stock-size";
import {
  admission,
  projectRoom,
  isExpired,
  type Identity,
  type ActionMeta,
  type Reply,
  type RoomSnapshot,
  type RoomView,
  type StockSizeRequest,
  type TableSummary,
} from "../shared/room";

type ConnectionIdentity = { playerId: string };
type ActionResult = {
  view: RoomView;
  appliedRevision: number;
  replayed: boolean;
};

const messages: Record<string, string> = {
  NotCreator: "Only the room creator can do that.",
  NotEnoughParticipants: "Invite at least one other player.",
  InsufficientCards: "Choose a smaller stock for this many players.",
  IllegalMove: "Choose a highlighted destination.",
  NotYourTurn: "Wait for your turn.",
  NotParticipant: "Join this room first.",
  GameAlreadyStarted: "Settings can only change in the lobby.",
  InvalidStockSize: "Choose 5, 10, 15, 20, or 30 cards.",
  InvalidAction: "The action is malformed.",
  ActionConflict: "This action ID was already used for a different action.",
  StaleRevision: "The room changed. Review its latest settings and try again.",
  RoomNotFound: "This room does not exist.",
};

export class GameRoom extends Agent<SkiboV2Env, null> {
  // SDK state is public by default. Full snapshots live in our private SQL table.
  override initialState = null;

  override onStart() {
    this
      .sql`CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY CHECK (id = 1), snapshot TEXT NOT NULL)`;
  }

  private load(): RoomSnapshot | null {
    const rows = this.sql<{
      snapshot: string;
    }>`SELECT snapshot FROM room WHERE id = 1`;
    return rows[0] ? (JSON.parse(rows[0].snapshot) as RoomSnapshot) : null;
  }

  private read(): RoomSnapshot | null {
    const room = this.load();
    return room && !isExpired(room) ? room : null;
  }

  private save(room: RoomSnapshot) {
    room.lastActive = Date.now();
    // A retired receipt cannot cause a second write because revisions never reset.
    room.receipts = Object.fromEntries(
      Object.entries(room.receipts)
        .sort((a, b) => a[1].revision - b[1].revision)
        .slice(-256),
    );

    this.sql`INSERT INTO room (id, snapshot) VALUES (1, ${JSON.stringify(room)})
      ON CONFLICT(id) DO UPDATE SET snapshot = excluded.snapshot`;
  }

  // Worker-only DO RPC. These are deliberately NOT decorated with @callable.
  initialize(roomId: string, creator: Identity, attemptId: string): void {
    const existing = this.load();
    if (existing) {
      if (
        existing.creatorId !== creator.id ||
        existing.creationAttemptId !== attemptId
      ) {
        throw new Error("Conflicting room initialization");
      }
      return;
    }
    this.save({
      roomId,
      creationAttemptId: attemptId,
      creatorId: creator.id,
      revision: 0,
      phase: "lobby",
      stockSize: 10,
      participants: [creator],
      receipts: {},
      gameState: null,
    });
  }

  // Opening the home page must never reclaim a seat another tab just left.
  resume(playerId: string): RoomView | null {
    const room = this.read();
    if (!room?.participants.some((p) => p.id === playerId)) return null;
    return projectRoom(room, playerId);
  }

  // Check a seat is available before the Worker releases the player's current one.
  preview(playerId: string): Reply<Omit<TableSummary, "invite">> {
    const room = this.read();
    const problem = admission(room, playerId);
    if (problem) return { ok: false, error: problem };
    return {
      ok: true,
      value: {
        roomId: room!.roomId,
        creatorId: room!.creatorId,
        phase: room!.phase,
        participants: room!.participants.map((item) => ({ ...item })),
      },
    };
  }

  join(player: Identity): Reply<RoomView> {
    const room = this.read();
    const problem = admission(room, player.id);
    if (problem) return { ok: false, error: problem };
    if (room!.participants.some((item) => item.id === player.id)) {
      this.save(room!);
      return { ok: true, value: projectRoom(room!, player.id) };
    }
    const next = {
      ...room!,
      creatorId: room!.creatorId || player.id,
      participants: [...room!.participants, player],
      revision: room!.revision + 1,
    };
    this.save(next);
    this.sendViews(next);
    return { ok: true, value: projectRoom(next, player.id) };
  }

  leave(playerId: string, revision: number, gameId?: string) {
    const before = this.read();
    if (!before || !before.participants.some((p) => p.id === playerId))
      return { ok: true, hostId: before?.creatorId || null };
    if (before.gameId !== gameId || before.revision !== revision)
      return { ok: false, hostId: null };
    const room = depart(before, playerId);
    this.save(room);
    this.sendViews(room);
    for (const connection of this.getConnections<ConnectionIdentity>()) {
      if (connection.state?.playerId === playerId) {
        try {
          connection.send(JSON.stringify({ type: "left-room" }));
        } catch {
          /* already disconnected */
        }
        connection.close(1000, "Left room");
      }
    }
    return { ok: true, hostId: room.creatorId || null };
  }

  // Called only by the Worker. The room is authoritative after interrupted D1 writes.
  directory(): string[] | null {
    const room = this.load();
    if (!room) return null;
    if (isExpired(room)) {
      this.sql`DELETE FROM room`;
      for (const connection of this.getConnections())
        connection.close(4004, "Room expired");
      return null;
    }
    if (!room.lastActive) this.save(room);
    return room.participants.map((p) => p.id);
  }

  override validateStateChange(_next: null, source: Connection | "server") {
    if (source !== "server")
      throw new Error("Send room actions instead of replacing state");
  }

  override onConnect(
    connection: Connection<ConnectionIdentity>,
    context: ConnectionContext,
  ) {
    // Worker overwrites this header using the authenticated HttpOnly cookie.
    const playerId = context.request.headers.get("x-skibo-player-id");
    const room = this.read();
    if (
      !playerId ||
      !room?.participants.some((player) => player.id === playerId)
    ) {
      connection.close(4003, "Not a participant");
      return;
    }
    this.save(room);
    connection.setState({ playerId });
    connection.send(
      JSON.stringify({ type: "room-view", view: projectRoom(room, playerId) }),
    );
    this.sendPresence();
  }

  override onClose(connection: Connection) {
    this.sendPresence(connection.id);
  }

  // Presence is per seat, independent of game state and its revision.
  private sendPresence(closedId?: string) {
    const sockets = Array.from(
      this.getConnections<ConnectionIdentity>(),
    ).filter(
      (c) =>
        c.id !== closedId &&
        c.readyState === WebSocket.OPEN &&
        c.state?.playerId,
    );
    const ids = [...new Set(sockets.map((c) => c.state!.playerId))];
    const payload = JSON.stringify({ type: "presence", ids });
    for (const socket of sockets) {
      try {
        socket.send(payload);
      } catch {
        /* Closing sockets will drop out on close. */
      }
    }
  }

  private caller(): string {
    const { connection } = getCurrentAgent();
    const state = connection?.state as ConnectionIdentity | null;
    if (!state?.playerId) throw new Error("Authenticated connection required");
    return state.playerId;
  }

  @callable()
  getView(): RoomView {
    const playerId = this.caller();
    const room = this.read();
    if (!room) throw new Error("Room not found");
    return projectRoom(room, playerId);
  }

  @callable()
  setStockSize(input: StockSizeRequest): Reply<ActionResult> {
    return this.apply(setStockSize(this.caller(), input));
  }

  @callable()
  startGame(input: ActionMeta): Reply<ActionResult> {
    return this.apply(startGame(this.caller(), input));
  }

  @callable()
  gameAction(input: unknown): Reply<ActionResult> {
    return this.apply(gameAction(this.caller(), input));
  }

  private apply(
    program: Effect.Effect<
      {
        room: RoomSnapshot;
        appliedRevision: number;
        replayed: boolean;
      },
      { _tag: string },
      RoomRepository
    >,
  ): Reply<ActionResult> {
    const playerId = this.caller();
    // Effect.runSync is intentional: this entire operation uses synchronous DO SQL.
    // A future async dependency must not be inserted here without revisiting concurrency.
    const result = this.ctx.storage.transactionSync(() =>
      Effect.runSync(
        program.pipe(
          Effect.provideService(RoomRepository, {
            read: () => this.read(),
            save: (room) => this.save(room),
          }),
          Effect.match({
            onFailure: (error): Reply<ActionResult> => ({
              ok: false,
              error: {
                code: error._tag,
                message: messages[error._tag] ?? "Action rejected.",
                retryable: false,
              },
            }),
            onSuccess: ({
              room,
              appliedRevision,
              replayed,
            }): Reply<ActionResult> => ({
              ok: true,
              value: {
                view: projectRoom(room, playerId),
                appliedRevision,
                replayed,
              },
            }),
          }),
        ),
      ),
    );
    // Only notify after the transaction has committed, including on an action replay.
    if (result.ok) this.sendViews(this.read()!);
    return result;
  }

  private sendViews(room: RoomSnapshot) {
    for (const connection of this.getConnections<ConnectionIdentity>()) {
      const playerId = connection.state?.playerId;
      if (
        playerId &&
        room.participants.some((player) => player.id === playerId)
      ) {
        try {
          connection.send(
            JSON.stringify({
              type: "room-view",
              view: projectRoom(room, playerId),
            }),
          );
        } catch {
          // A departed connection must not turn a persisted mutation into a failure.
          connection.close(1011, "Reconnect to refresh room");
        }
      }
    }
  }
}
