import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { RoomRepository } from "../application/set-stock-size";
import { startGame } from "../application/start-game";
import type { GameStartRequest, RoomSnapshot, StockSize } from "../shared/room";

function fixture(playerCount: number, stockSize: StockSize = 30) {
  const creator = { id: crypto.randomUUID(), displayName: "Alice" };
  const participants = Array.from({ length: playerCount }, (_, index) =>
    index === 0
      ? creator
      : {
          id: crypto.randomUUID(),
          displayName: `Player ${index + 1}`,
        },
  );
  const initialRoom: RoomSnapshot = {
    roomId: "room",
    creationAttemptId: "create-room",
    creatorId: creator.id,
    revision: 2,
    phase: "lobby",
    stockSize,
    participants,
    receipts: {},
    gameState: null,
  };
  const request: GameStartRequest = {
    actionId: "start-game",
    expectedRevision: initialRoom.revision,
  };

  let saved = initialRoom;
  const writes: RoomSnapshot[] = [];
  const repository = {
    read: () => saved,
    save: (next: RoomSnapshot) => {
      writes.push(next);
      saved = next;
    },
  };

  // Reuse the original request by default, including its revision, to test a retry.
  const run = (input = request, playerId = creator.id) =>
    Effect.runSync(
      startGame(playerId, input).pipe(
        Effect.provideService(RoomRepository, repository),
        Effect.match({
          onFailure: (error) => ({ ok: false as const, code: error._tag }),
          onSuccess: (value) => ({ ok: true as const, value }),
        }),
      ),
    );

  return { run, request, initialRoom, writes, room: () => saved };
}

describe("startGame", () => {
  test("starts a two-player game with 30 stock cards and saves once", () => {
    const f = fixture(2);
    const result = f.run();
    expect(result.ok).toBe(true);
    expect(f.room().phase).toBe("playing");
    expect(f.room().revision).toBe(3);
    expect(f.room().gameState).not.toBeNull();
    expect(f.writes).toHaveLength(1);
  });
  test("replays the original start request without saving another deal", () => {
    const f = fixture(2);
    expect(f.run().ok).toBe(true);
    const started = structuredClone(f.room());

    expect(f.run()).toMatchObject({
      ok: true,
      value: { replayed: true, appliedRevision: started.revision },
    });
    expect(f.room()).toEqual(started);
    expect(f.writes).toHaveLength(1);
  });
  test("rejects five players with 30 stock cards and saves nothing", () => {
    const f = fixture(5);
    const before = structuredClone(f.room());

    expect(f.run()).toEqual({ ok: false, code: "InsufficientCards" });
    expect(f.room()).toEqual(before);
    expect(f.writes).toHaveLength(0);
  });
});
