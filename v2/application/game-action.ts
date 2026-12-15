import { Data, Effect } from "effect";
import { z } from "zod";
import { createGameState } from "../../src/shared/game-state";
import { CommandSchema } from "../../src/shared/transport";
import { isCommandLegal, resolveCommand } from "../../src/shared/game-engine";
import { seatNames, type RoomSnapshot } from "../shared/room";
import {
  ActionConflict,
  InvalidAction,
  NotCreator,
  NotParticipant,
  RoomNotFound,
  RoomRepository,
  StaleRevision,
} from "./set-stock-size";

const request = z.strictObject({
  actionId: z.string().min(1).max(100),
  expectedRevision: z.int().nonnegative(),
  action: z.discriminatedUnion("type", [
    z.strictObject({
      type: z.literal("move"),
      gameId: z.uuid(),
      gameRevision: z.int().nonnegative(),
      command: CommandSchema,
    }),
    z.strictObject({ type: z.literal("endGame"), gameId: z.uuid() }),
    z.strictObject({ type: z.literal("rematch"), gameId: z.uuid() }),
    z.strictObject({ type: z.literal("returnToLobby"), gameId: z.uuid() }),
  ]),
});
class IllegalMove extends Data.TaggedError("IllegalMove") {}
class NotYourTurn extends Data.TaggedError("NotYourTurn") {}

export function gameAction(playerId: string, raw: unknown) {
  return Effect.gen(function* () {
    const repo = yield* RoomRepository;
    const room = repo.read();
    if (!room) return yield* new RoomNotFound();
    if (!room.participants.some((p) => p.id === playerId))
      return yield* new NotParticipant();
    const parsed = request.safeParse(raw);
    if (!parsed.success) return yield* new InvalidAction();
    const { actionId, expectedRevision, action } = parsed.data;
    const prior =
      Object.hasOwn(room.receipts, actionId) && room.receipts[actionId];
    if (prior) {
      if (
        prior.playerId !== playerId ||
        JSON.stringify(prior.operation) !== JSON.stringify(action)
      )
        return yield* new ActionConflict();
      return { room, appliedRevision: prior.revision, replayed: true };
    }
    const game = room.gameState;
    if (
      !game ||
      action.gameId !== room.gameId ||
      expectedRevision !== room.revision
    )
      return yield* new StaleRevision();
    const revision = room.revision + 1;
    const next: RoomSnapshot = {
      ...room,
      revision,
      receipts: {
        ...room.receipts,
        [actionId]: { playerId, revision, operation: action },
      },
    };
    if (action.type !== "move") {
      if (room.creatorId !== playerId) return yield* new NotCreator();
      const requiredPhase = action.type === "endGame" ? "playing" : "finished";
      if (room.phase !== requiredPhase) return yield* new InvalidAction();
      delete next.plays;
      delete next.lastTurn;
      if (action.type === "rematch") {
        next.phase = "playing";
        next.gameState = createGameState(
          room.participants.map((p) => p.id),
          room.stockSize,
        );
        next.gameId = crypto.randomUUID();
        next.gameRevision = 0;
        next.turn = 1;
      } else {
        next.phase = "lobby";
        next.gameState = null;
        delete next.gameId;
        delete next.gameRevision;
        delete next.turn;
      }
    } else {
      if (room.phase !== "playing" || room.gameRevision !== action.gameRevision)
        return yield* new StaleRevision();
      if (game.players[game.currentPlayerIndex]!.name !== playerId)
        return yield* new NotYourTurn();
      if (!isCommandLegal(game, action.command))
        return yield* new IllegalMove();
      const { nextState } = resolveCommand(action.command, game);
      next.gameState = nextState;
      next.gameRevision = action.gameRevision + 1;
      const cmd = action.command;
      if (cmd.type === "playCard") {
        next.plays = [
          ...(room.plays ?? []),
          {
            card: cmd.cardValue,
            source: cmd.source.type,
            pile: cmd.destinationIndex + 1,
            value: game.buildPiles[cmd.destinationIndex]!.length + 1,
          },
        ];
      } else {
        next.lastTurn = {
          name: seatNames(room).get(playerId)!,
          plays: room.plays ?? [],
          ending: "discard",
          card: cmd.cardValue,
          pile: cmd.discardPileIndex + 1,
        };
        delete next.plays;
        next.turn = room.turn! + 1;
      }
      if (nextState.isGameOver) next.phase = "finished";
    }
    repo.save(next);
    return { room: next, appliedRevision: revision, replayed: false };
  });
}
