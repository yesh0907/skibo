import { describe, expect, test } from "bun:test";
import { Effect } from "effect";
import { RoomRepository, setStockSize } from "../application/set-stock-size";
import {
  projectRoom,
  type RoomSnapshot,
  type StockSizeRequest,
} from "../shared/room";

function fixture(overrides: Partial<RoomSnapshot> = {}) {
  let saved: RoomSnapshot | null = {
    roomId: "room",
    creationAttemptId: "attempt",
    creatorId: "alice",
    revision: 2,
    phase: "lobby",
    stockSize: 10,
    participants: [
      { id: "alice", displayName: "Alice" },
      { id: "bob", displayName: "Bob" },
    ],
    receipts: {},
    gameState: null,
    ...overrides,
  };
  let writes = 0;
  const repository = {
    read: () => saved,
    save: (room: RoomSnapshot) => {
      writes++;
      saved = room;
    },
  };
  const run = (playerId: string, input: StockSizeRequest) =>
    Effect.runSync(
      setStockSize(playerId, input).pipe(
        Effect.provideService(RoomRepository, repository),
        Effect.match({
          onFailure: (error) => ({ ok: false as const, code: error._tag }),
          onSuccess: (value) => ({ ok: true as const, value }),
        }),
      ),
    );
  return { run, repository, room: () => saved!, writes: () => writes };
}

const command = { actionId: "change-stock", expectedRevision: 2, size: 20 };

describe("worked example: setStockSize", () => {
  test.each([5, 10, 15, 20, 30])("creator can persist preset %i", (size) => {
    const f = fixture();
    const before = structuredClone(f.room());
    const result = f.run("alice", { ...command, size });
    expect(result.ok).toBe(true);
    expect(f.room().stockSize).toBe(size);
    expect(f.room().revision).toBe(3);
    expect(f.writes()).toBe(1);
    expect(before.stockSize).toBe(10);
    expect(before.receipts).toEqual({});
  });

  test.each([
    ["bob", {}, command, "NotCreator"],
    ["stranger", {}, command, "NotParticipant"],
    ["alice", { phase: "playing" }, command, "GameAlreadyStarted"],
    ["alice", { phase: "finished" }, command, "GameAlreadyStarted"],
    ["alice", {}, { ...command, size: 25 }, "InvalidStockSize"],
    ["alice", {}, { ...command, size: 31 }, "InvalidStockSize"],
    ["alice", {}, { ...command, size: 0 }, "InvalidStockSize"],
    ["alice", {}, { ...command, expectedRevision: 1 }, "StaleRevision"],
    ["alice", {}, { ...command, actionId: "" }, "InvalidAction"],
  ] as const)(
    "rejects %s / %j / %j with %s",
    (player, overrides, input, code) => {
      const f = fixture(overrides);
      expect(f.run(player, input)).toEqual({ ok: false, code });
      expect(f.writes()).toBe(0);
    },
  );

  test("retries return the original receipt before checking the stale revision", () => {
    const f = fixture();
    f.run("alice", command);
    const retry = f.run("alice", command);
    expect(retry.ok && retry.value.replayed).toBe(true);
    expect(retry.ok && retry.value.appliedRevision).toBe(3);
    expect(f.writes()).toBe(1);
  });

  test("a reused ID with different input is rejected", () => {
    const f = fixture();
    f.run("alice", command);
    expect(f.run("alice", { ...command, size: 30 })).toEqual({
      ok: false,
      code: "ActionConflict",
    });
    expect(f.writes()).toBe(1);
  });

  test("a second tab cannot apply another command from an old view", () => {
    const f = fixture();
    f.run("alice", command);
    expect(f.run("alice", { ...command, actionId: "second-tab" })).toEqual({
      ok: false,
      code: "StaleRevision",
    });
    expect(f.writes()).toBe(1);
  });

  test("private action receipts are projected only to their owner", () => {
    const f = fixture();
    f.run("alice", command);
    expect(projectRoom(f.room(), "alice").viewer.lastActionId).toBe(
      command.actionId,
    );
    const bob = projectRoom(f.room(), "bob");
    expect(bob.viewer.lastActionId).toBeNull();
    expect(JSON.stringify(bob)).not.toContain(command.actionId);
    expect(bob).not.toHaveProperty("receipts");
    expect(() => projectRoom(f.room(), "stranger")).toThrow(
      "Not a participant",
    );
  });

  test("storage failure cannot be returned as a successful update", () => {
    const f = fixture();
    const program = setStockSize("alice", command).pipe(
      Effect.provideService(RoomRepository, {
        read: f.repository.read,
        save: () => {
          throw new Error("Disk failure");
        },
      }),
    );
    expect(() => Effect.runSync(program)).toThrow("Disk failure");
    expect(f.room().revision).toBe(2);
  });
});
