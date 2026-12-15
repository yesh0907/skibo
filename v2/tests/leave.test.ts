import { test, expect } from "bun:test";
import { depart } from "../application/leave";
import { projectRoom, type RoomSnapshot } from "../shared/room";
import { createGameState, type GameState } from "../../src/shared/game-state";

function setup(): RoomSnapshot {
  const names = ["a", "b", "c"];
  const gameState = createGameState(names, 5);
  gameState.currentPlayerIndex = 2;
  for (const p of gameState.players)
    p.discardPiles[1]!.push(p.cardsInHand.pop()!);
  return {
    roomId: "test",
    creationAttemptId: "start",
    creatorId: "a",
    participants: names.map((id) => ({ id, displayName: id })),
    revision: 12,
    phase: "playing",
    gameId: "game",
    turn: 3,
    gameRevision: 5,
    stockSize: 5,
    receipts: {},
    gameState,
    plays: [{ source: "hand", card: 1, value: 1, pile: 1 }],
  };
}
function cards(game: GameState) {
  return [
    ...game.deck,
    ...game.players.flatMap((p) => [
      ...p.cardsInHand,
      ...p.stockPile,
      ...p.discardPiles.flat(),
    ]),
    ...game.buildPiles.flat(),
    ...game.completedBuildPiles.flat(),
  ].sort((a, b) => a - b);
}

test("active departure wraps, refills the next player, preserves every card and records the partial turn", () => {
  const room = setup();
  const before = structuredClone(room);
  const after = depart(room, "c");
  expect(room).toEqual(before);
  expect(cards(after.gameState!)).toEqual(cards(room.gameState!));
  const view = projectRoom(after, "a").board!;
  expect(view).toMatchObject({
    isYourTurn: true,
    turn: 4,
    revision: 6,
    lastTurn: { name: "c", ending: "left", plays: room.plays },
  });
  expect(view.players[0]!.cardsInHand).toHaveLength(5);
  expect(view.players[1]!.cardsInHand).toBeNull();
  expect(after.plays).toBeUndefined();
  expect(depart(after, "c")).toBe(after);
});
test("a waiting host leaving preserves the active hand, then one remaining seat closes the game", () => {
  const room = setup();
  const after = depart(room, "a");
  expect(after.creatorId).toBe("b");
  expect(after.turn).toBe(3);
  expect(after.plays).toEqual(room.plays);
  expect(after.gameState!.players[after.gameState!.currentPlayerIndex]).toEqual(
    room.gameState!.players[2]!,
  );
  const lobby = depart(after, "b");
  expect(lobby).toMatchObject({
    creatorId: "c",
    phase: "lobby",
    revision: 14,
    gameState: null,
    stockSize: 5,
  });
  for (const key of ["turn", "gameId", "gameRevision", "plays", "lastTurn"])
    expect(lobby).not.toHaveProperty(key);
});
