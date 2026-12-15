import { Context, Data, Effect } from "effect";
import {
  STOCK_SIZES,
  type RoomSnapshot,
  type StockSize,
  type StockSizeRequest,
} from "../shared/room";

export class NotCreator extends Data.TaggedError("NotCreator") {}
export class NotParticipant extends Data.TaggedError("NotParticipant") {}
export class GameAlreadyStarted extends Data.TaggedError(
  "GameAlreadyStarted",
) {}
export class InvalidStockSize extends Data.TaggedError("InvalidStockSize") {}
export class InvalidAction extends Data.TaggedError("InvalidAction") {}
export class ActionConflict extends Data.TaggedError("ActionConflict") {}
export class StaleRevision extends Data.TaggedError("StaleRevision") {}
export class RoomNotFound extends Data.TaggedError("RoomNotFound") {}

// A dependency describes what the operation needs, without naming Cloudflare.
// Synchronous storage keeps the read/validate/write sequence within one DO turn.
export class RoomRepository extends Context.Service<
  RoomRepository,
  {
    read: () => RoomSnapshot | null;
    save: (room: RoomSnapshot) => void;
  }
>()("skibov2/RoomRepository") {}

/** Worked example: follow each yield from dependency → checks → durable change. */
export function setStockSize(playerId: string, input: StockSizeRequest) {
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

    // A retry must be recognized before checking its now-outdated revision.
    const previous = Object.hasOwn(room.receipts, input.actionId)
      ? room.receipts[input.actionId]
      : undefined;
    if (previous) {
      if (
        previous.playerId !== playerId ||
        previous.operation?.type !== "setStockSize" ||
        previous.operation.stockSize !== input.size
      ) {
        return yield* Effect.fail(new ActionConflict());
      }
      return { room, appliedRevision: previous.revision, replayed: true };
    }

    if (room.creatorId !== playerId)
      return yield* Effect.fail(new NotCreator());
    if (room.phase !== "lobby")
      return yield* Effect.fail(new GameAlreadyStarted());
    if (!STOCK_SIZES.includes(input.size as StockSize))
      return yield* Effect.fail(new InvalidStockSize());
    if (room.revision !== input.expectedRevision)
      return yield* Effect.fail(new StaleRevision());

    const next: RoomSnapshot = {
      ...room,
      stockSize: input.size as StockSize,
      revision: room.revision + 1,
      receipts: {
        ...room.receipts,
        [input.actionId]: {
          playerId,
          operation: {
            type: "setStockSize",
            stockSize: input.size,
          },
          revision: room.revision + 1,
        },
      },
    };
    // Storage exceptions remain defects: they must not be mistaken for success.
    yield* Effect.sync(() => repository.save(next));
    return { room: next, appliedRevision: next.revision, replayed: false };
  });
}
