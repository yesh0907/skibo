import { test, expect } from "bun:test";
import { admission, type RoomSnapshot } from "../shared/room";

const lobby = (players: number): RoomSnapshot => ({
  roomId: "room",
  creationAttemptId: "attempt",
  creatorId: "p0",
  revision: 1,
  phase: "lobby",
  stockSize: 10,
  participants: Array.from({ length: players }, (_, i) => ({
    id: "p" + i,
    displayName: "P" + i,
  })),
  receipts: {},
  gameState: null,
});

test("a lobby with a free seat admits a new player", () => {
  expect(admission(lobby(2), "new")).toBeNull();
});

test("missing, started and full tables turn a new player away", () => {
  expect(admission(null, "new")?.code).toBe("RoomNotFound");
  expect(admission({ ...lobby(2), phase: "playing" }, "new")?.code).toBe(
    "GameAlreadyStarted",
  );
  expect(admission(lobby(6), "new")?.code).toBe("RoomFull");
});

test("a seated player may always return, even mid-game or at a full table", () => {
  expect(admission({ ...lobby(6), phase: "playing" }, "p3")).toBeNull();
});
