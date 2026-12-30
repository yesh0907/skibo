import { getLegalCommands } from "../../src/shared/game-engine";
import type { Command } from "../../src/shared/command";
import type { PlayerView } from "../../src/shared/transport";
import type { GameState } from "../../src/shared/game-state";

export const STOCK_SIZES = [5, 10, 15, 20, 30] as const;
export type StockSize = (typeof STOCK_SIZES)[number];
export type Identity = { id: string; displayName: string };
export type ActionMeta = { actionId: string; expectedRevision: number };
export type StockSizeRequest = ActionMeta & { size: number };
export type GameStartRequest = ActionMeta;

type SetStockSizeOp = {
  type: "setStockSize";
  stockSize: number;
};

type StartGameOp = {
  type: "startGame";
};

export type GameAction =
  | { type: "move"; gameId: string; gameRevision: number; command: Command }
  | { type: "endGame"; gameId: string }
  | { type: "rematch"; gameId: string }
  | { type: "returnToLobby"; gameId: string };
export type Operation = SetStockSizeOp | StartGameOp | GameAction;
export type TurnPlay = {
  card: number;
  source: Command["source"]["type"];
  pile: number;
  value: number;
};
export type TurnRecap = { name: string; plays: TurnPlay[] } & (
  { ending: "discard"; card: number; pile: number } | { ending: "left" }
);
export type Board = Exclude<PlayerView, { status: "waiting" }> & {
  turn: number;
  lastTurn?: TurnRecap;
};

type ReceiptPayload = {
  playerId: string;
  operation: Operation;
  revision: number;
};

// Server-only snapshot. Never send this entire object to a connection.
export type RoomSnapshot = {
  roomId: string;
  creationAttemptId: string;
  creatorId: string;
  revision: number;
  phase: "lobby" | "playing" | "finished";
  stockSize: StockSize;
  participants: Identity[];
  receipts: Record<string, ReceiptPayload>;
  gameId?: string;
  gameRevision?: number;
  turn?: number;
  lastTurn?: TurnRecap;
  plays?: TurnPlay[];
  lastActive?: number;
  gameState: GameState | null;
};

export type RoomView = {
  board: Board | null;
  roomId: string;
  revision: number;
  phase: RoomSnapshot["phase"];
  stockSize: StockSize;
  creatorId: string;
  participants: Identity[];
  viewer: Identity & { canConfigure: boolean; lastActionId: string | null };
};

export type Problem = {
  code: string;
  message: string;
  retryable: boolean;
  details?: SeatConflict;
};

// Public facts about a table, enough to decide whether to switch to it.
export type TableSummary = {
  roomId: string;
  invite: string;
  creatorId: string;
  phase: RoomSnapshot["phase"];
  participants: Identity[];
};
export type SeatConflict = {
  viewerId: string;
  current: TableSummary & { revision: number; gameId?: string };
  target: TableSummary;
};
export type Departure = { roomId: string; revision: number; gameId?: string };

// Whether a player may take a new seat. Seated players may always return.
export function admission(
  room: RoomSnapshot | null,
  playerId: string,
): Problem | null {
  if (!room)
    return {
      code: "RoomNotFound",
      message: "This room does not exist.",
      retryable: false,
    };
  if (room.participants.some((item) => item.id === playerId)) return null;
  if (room.phase !== "lobby")
    return {
      code: "GameAlreadyStarted",
      message: "That game has already started.",
      retryable: false,
    };
  if (room.participants.length >= 6)
    return {
      code: "RoomFull",
      message: "That table is full.",
      retryable: false,
    };
  return null;
}
export type Reply<T> = { ok: true; value: T } | { ok: false; error: Problem };

export function projectRoom(room: RoomSnapshot, playerId: string): RoomView {
  const player = room.participants.find((item) => item.id === playerId);
  if (!player) throw new Error("Not a participant");
  const ownReceipts = Object.entries(room.receipts).filter(
    ([, receipt]) => receipt.playerId === playerId,
  );
  return {
    board: projectBoard(room, playerId),
    roomId: room.roomId,
    revision: room.revision,
    phase: room.phase,
    stockSize: room.stockSize,
    creatorId: room.creatorId,
    participants: room.participants.map((item) => ({ ...item })),
    viewer: {
      ...player,
      canConfigure: room.creatorId === playerId && room.phase === "lobby",
      lastActionId: ownReceipts.at(-1)?.[0] ?? null,
    },
  };
}

function projectBoard(room: RoomSnapshot, viewer: string): Board | null {
  const state = room.gameState;
  if (!state) return null;
  if (!room.gameId || room.gameRevision === undefined || !room.turn)
    throw new Error("Missing game metadata");
  const names = seatNames(room);
  const current = state.players[state.currentPlayerIndex]!.name;
  const currentPlayerName = names.get(current)!;
  const common = {
    gameId: room.gameId,
    revision: room.gameRevision,
    turn: room.turn,
    lastTurn: room.lastTurn,
    viewerName: names.get(viewer)!,
    currentPlayerName,
    buildPiles: state.buildPiles,
    deckCount: state.deck.length,
    completedBuildPileCount: state.completedBuildPiles.length,
    players: state.players.map((p) => ({
      name: names.get(p.name)!,
      cardsInHand: p.name === viewer ? p.cardsInHand : null,
      handCount: p.cardsInHand.length,
      stockCount: p.stockPile.length,
      stockTopCard: p.stockPile.at(-1) ?? null,
      discardPiles: p.discardPiles,
    })),
  };
  return state.isGameOver
    ? {
        ...common,
        status: "finished",
        winnerName: currentPlayerName,
        isYourTurn: false,
        legalCommands: [],
      }
    : {
        ...common,
        status: "playing",
        winnerName: null,
        isYourTurn: current === viewer,
        legalCommands: current === viewer ? getLegalCommands(state) : [],
      };
}

export function isExpired(room: RoomSnapshot, now = Date.now()) {
  return (
    room.lastActive !== undefined && now - room.lastActive >= 30 * 86400000
  );
}

export function seatNames(room: RoomSnapshot) {
  // The table uses names as keys. Disambiguate every seat if names collide.
  const unique =
    new Set(room.participants.map((p) => p.displayName)).size ===
    room.participants.length;
  return new Map(
    room.participants.map((p, i) => [
      p.id,
      unique ? p.displayName : i + 1 + " · " + p.displayName,
    ]),
  );
}
