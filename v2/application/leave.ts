import { removePlayer } from "../../src/shared/game-engine";
import { seatNames, type RoomSnapshot } from "../shared/room";

export function depart(room: RoomSnapshot, id: string): RoomSnapshot {
  const participants = room.participants.filter((p) => p.id !== id);
  if (participants.length === room.participants.length) return room;
  const next = {
    ...room,
    participants,
    creatorId: participants[0]?.id ?? "",
    revision: room.revision + 1,
  };
  const game = room.gameState;
  if (!game) return next;
  if (participants.length < 2 || room.phase === "finished") {
    next.phase = "lobby";
    next.gameState = null;
    delete next.gameId;
    delete next.gameRevision;
    delete next.turn;
    delete next.plays;
    delete next.lastTurn;
  } else {
    next.gameState = removePlayer(game, id);
    next.gameRevision = room.gameRevision! + 1;
    if (game.players[game.currentPlayerIndex]!.name === id) {
      next.turn = room.turn! + 1;
      next.lastTurn = {
        name: seatNames(room).get(id)!,
        plays: room.plays ?? [],
        ending: "left",
      };
      delete next.plays;
    }
  }
  return next;
}
