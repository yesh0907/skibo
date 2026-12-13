import { test, expect } from "bun:test";
import { Effect } from "effect";
import { gameAction } from "../application/game-action";
import { RoomRepository } from "../application/set-stock-size";
import { isExpired, projectRoom, type RoomSnapshot } from "../shared/room";
import { createGameState } from "../../src/shared/game-state";

function fixture() {
  let room: RoomSnapshot = {
    roomId: "room",
    creationAttemptId: "attempt",
    creatorId: "a",
    participants: ["a", "b"].map((id) => ({ id, displayName: "Sam" })),
    revision: 8,
    phase: "playing",
    stockSize: 5,
    gameId: crypto.randomUUID(),
    gameRevision: 0,
    turn: 1,
    receipts: {},
    gameState: createGameState(["a", "b"], 5),
    lastActive: 1000,
  };
  const command = projectRoom(room, "a").board!.legalCommands.find(
    (c) => c.type === "discardCard",
  )!;
  const input = {
    actionId: "discard",
    expectedRevision: 8,
    action: {
      type: "move",
      gameId: room.gameId,
      gameRevision: 0,
      command,
    },
  };
  const run = (player: string, request: unknown = input) =>
    Effect.runSync(
      gameAction(player, request).pipe(
        Effect.provideService(RoomRepository, {
          read: () => room,
          save: (updated) => {
            room = updated;
          },
        }),
        Effect.match({
          onFailure: (e) => e._tag,
          onSuccess: (result) => (result.replayed ? "retry" : "saved"),
        }),
      ),
    );
  return { input, run, room: () => room };
}

test("same display names have distinct private hands and legal moves", () => {
  const { room } = fixture();
  const view = projectRoom(room(), "b").board!;
  expect(view.players[0]!.cardsInHand).toBeNull();
  expect(view.players[1]!.cardsInHand).toEqual(
    room().gameState!.players[1]!.cardsInHand,
  );
  expect(view.viewerName).not.toBe(view.currentPlayerName);
  expect(view.legalCommands).toEqual([]);
});

test("out-of-turn, stale, illegal and premature reset actions leave the board untouched", () => {
  const { run, input, room } = fixture();
  const before = structuredClone(room());
  expect(run("c")).toBe("NotParticipant");
  expect(run("b")).toBe("NotYourTurn");
  expect(run("a", { ...input, expectedRevision: 7 })).toBe("StaleRevision");
  expect(
    run("a", {
      ...input,
      action: { ...input.action, gameId: crypto.randomUUID() },
    }),
  ).toBe("StaleRevision");
  expect(
    run("a", { ...input, action: { ...input.action, gameRevision: 1 } }),
  ).toBe("StaleRevision");
  expect(
    run("a", {
      ...input,
      action: {
        ...input.action,
        command: { ...input.action.command, discardPileIndex: 4 },
      },
    }),
  ).toBe("IllegalMove");
  expect(
    run("a", {
      ...input,
      action: { type: "returnToLobby", gameId: room().gameId },
    }),
  ).toBe("InvalidAction");
  expect(room()).toEqual(before);
});

test("discard advances once and conflicting replays fail", () => {
  const { run, room, input } = fixture();
  expect(run("a")).toBe("saved");
  expect(run("a")).toBe("retry");
  expect(run("b")).toBe("ActionConflict");
  expect(
    run("a", { ...input, action: { ...input.action, gameRevision: 1 } }),
  ).toBe("ActionConflict");
  expect(room()).toMatchObject({ revision: 9, gameRevision: 1, turn: 2 });
  expect(projectRoom(room(), "b").board!.isYourTurn).toBe(true);
  expect(projectRoom(room(), "a").board!.legalCommands).toEqual([]);
});

test("idle expiration applies to unfinished games at the 30-day boundary", () => {
  const { room } = fixture();
  const deadline = 1000 + 30 * 86400000;
  expect(isExpired(room(), deadline - 1)).toBe(false);
  expect(isExpired(room(), deadline)).toBe(true);
  expect(isExpired({ ...room(), lastActive: undefined }, deadline)).toBe(false);
});

test("only the host can rematch a finished round, once with the same roster and options", () => {
  const { room, run } = fixture();
  const action = {
    actionId: "new-round",
    expectedRevision: 8,
    action: { type: "rematch", gameId: room().gameId },
  };
  expect(run("a", action)).toBe("InvalidAction");
  room().phase = "finished";
  room().gameState!.players[0]!.stockPile = [];
  room().gameState!.isGameOver = true;
  expect(run("b", action)).toBe("NotCreator");
  expect(run("a", action)).toBe("saved");
  expect(room().gameId).not.toBe(action.action.gameId);
  expect(room()).toMatchObject({
    phase: "playing",
    revision: 9,
    gameRevision: 0,
    turn: 1,
  });
  expect(
    room().gameState!.players.map((p) => [p.name, p.stockPile.length]),
  ).toEqual([
    ["a", 5],
    ["b", 5],
  ]);
  const after = structuredClone(room());
  expect(run("a", action)).toBe("retry");
  expect(room()).toEqual(after);
});

test("only the host can end active play and a retry cannot end a later game", () => {
  const { run, room } = fixture();
  const original = structuredClone(room());
  const end = {
    actionId: "stop",
    expectedRevision: 8,
    action: { type: "endGame", gameId: original.gameId },
  };
  expect(run("b", end)).toBe("NotCreator");
  expect(run("a", { ...end, expectedRevision: 7 })).toBe("StaleRevision");
  expect(
    run("a", {
      ...end,
      action: { ...end.action, gameId: crypto.randomUUID() },
    }),
  ).toBe("StaleRevision");
  expect(room()).toEqual(original);
  expect(run("a", end)).toBe("saved");
  expect(room()).toMatchObject({
    phase: "lobby",
    revision: 9,
    gameState: null,
    participants: original.participants,
    creatorId: "a",
    stockSize: 5,
  });
  for (const key of ["gameId", "gameRevision", "turn"])
    expect(room()).not.toHaveProperty(key);
  expect(projectRoom(room(), "b").board).toBeNull();
  expect(run("a", end)).toBe("retry");
  Object.assign(room(), {
    phase: "playing",
    revision: 10,
    gameId: crypto.randomUUID(),
    gameState: createGameState(["a", "b"], 5),
    gameRevision: 0,
    turn: 1,
  });
  const later = structuredClone(room());
  expect(run("a", end)).toBe("retry");
  expect(run("a", { ...end, actionId: "new", expectedRevision: 10 })).toBe(
    "StaleRevision",
  );
  expect(room()).toEqual(later);
  room().phase = "finished";
  expect(
    run("a", {
      ...end,
      actionId: "new",
      expectedRevision: 10,
      action: { type: "endGame", gameId: room().gameId },
    }),
  ).toBe("InvalidAction");
});

test("last turn exposes wild and stock plays in order without hand positions or draws", () => {
  const { run, input, room } = fixture();
  const stock = room().gameState!.players[0]!.stockPile;
  stock.splice(-2, 2, 2, 0);
  for (const [i, cardValue] of [0, 2].entries()) {
    const play = {
      ...input,
      actionId: "stock" + i,
      expectedRevision: 8 + i,
      action: {
        ...input.action,
        gameRevision: i,
        command: {
          type: "playCard",
          source: { type: "stockPile" },
          cardValue,
          destinationIndex: 2,
        },
      },
    };
    expect(run("a", play)).toBe("saved");
    expect(run("a", play)).toBe("retry");
  }
  expect(projectRoom(room(), "b").board!.lastTurn).toBeUndefined();
  expect(
    run("a", {
      ...input,
      expectedRevision: 10,
      action: { ...input.action, gameRevision: 2 },
    }),
  ).toBe("saved");
  expect(projectRoom(room(), "b").board!.lastTurn).toEqual({
    name: "1 · Sam",
    ending: "discard",
    card: input.action.command.cardValue,
    pile: input.action.command.discardPileIndex + 1,
    plays: [
      { card: 0, source: "stockPile", value: 1, pile: 3 },
      { card: 2, source: "stockPile", value: 2, pile: 3 },
    ],
  });
  expect(
    run("a", {
      actionId: "end",
      expectedRevision: 11,
      action: { type: "endGame", gameId: room().gameId },
    }),
  ).toBe("saved");
  expect(room().lastTurn).toBeUndefined();
});
