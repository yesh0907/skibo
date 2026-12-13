import { Data, Effect } from "effect";
import {
  STOCK_SIZES,
  type GameStartRequest,
  type RoomSnapshot,
} from "../shared/room";
import {
  ActionConflict,
  GameAlreadyStarted,
  InvalidAction,
  InvalidStockSize,
  NotCreator,
  NotParticipant,
  RoomNotFound,
  RoomRepository,
  StaleRevision,
} from "./set-stock-size";
import { createGameState, HAND_SIZE } from "../../src/shared/game-state";
import { GAME_DECK_SIZE } from "../../src/shared/deck";

export class NotEnoughParticipants extends Data.TaggedError(
  "NotEnoughParticipants",
) {}
export class TooManyParticipants extends Data.TaggedError(
  "TooManyParticipants",
) {}
export class InsufficientCards extends Data.TaggedError("InsufficientCards") {}

export function startGame(playerId: string, input: GameStartRequest) {
  return Effect.gen(function* () {
    const repository = yield* RoomRepository;
    const room = yield* Effect.sync(repository.read);
    if (!room) return yield* Effect.fail(new RoomNotFound());
    if (!room.participants.some((player) => player.id === playerId)) {
      return yield* Effect.fail(new NotParticipant());
    }
    if (
      !input ||
      typeof input.actionId !== "string" ||
      input.actionId.length < 1 ||
      input.actionId.length > 100 ||
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision < 0
    ) {
      return yield* Effect.fail(new InvalidAction());
    }

    const previous = Object.hasOwn(room.receipts, input.actionId)
      ? room.receipts[input.actionId]
      : undefined;
    if (previous) {
      if (
        previous.playerId !== playerId ||
        previous.operation?.type !== "startGame"
      ) {
        return yield* Effect.fail(new ActionConflict());
      }
      return { room, appliedRevision: previous.revision, replayed: true };
    }

    if (room.creatorId !== playerId)
      return yield* Effect.fail(new NotCreator());
    if (room.phase !== "lobby")
      return yield* Effect.fail(new GameAlreadyStarted());
    if (room.participants.length < 2)
      return yield* Effect.fail(new NotEnoughParticipants());
    if (room.participants.length > 6)
      return yield* Effect.fail(new TooManyParticipants());
    if (!STOCK_SIZES.includes(room.stockSize))
      return yield* Effect.fail(new InvalidStockSize());
    if (room.revision !== input.expectedRevision)
      return yield* Effect.fail(new StaleRevision());

    const playerIds = room.participants.map((participant) => participant.id);

    const requiredCards = playerIds.length * (HAND_SIZE + room.stockSize);
    if (requiredCards > GAME_DECK_SIZE)
      return yield* Effect.fail(new InsufficientCards());
    const gameState = yield* Effect.sync(() =>
      createGameState(playerIds, room.stockSize),
    );
    const next: RoomSnapshot = {
      ...room,
      gameState,
      gameId: crypto.randomUUID(),
      gameRevision: 0,
      turn: 1,
      phase: "playing",
      revision: room.revision + 1,
      receipts: {
        ...room.receipts,
        [input.actionId]: {
          playerId,
          operation: {
            type: "startGame",
          },
          revision: room.revision + 1,
        },
      },
    };

    yield* Effect.sync(() => repository.save(next));
    return { room: next, appliedRevision: next.revision, replayed: false };
  });
}
