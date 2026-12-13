import { CardFace } from "../../src/web/components/card";
import { useEffect, useState } from "react";
import { Table } from "./table";
import { invitePath } from "../shared/invite";

import type { GameAction } from "../shared/room";
import { createRoot } from "react-dom/client";
import { useAgent } from "agents/react";
import {
  STOCK_SIZES,
  type Identity,
  type Reply,
  type RoomView,
  type StockSizeRequest,
} from "../shared/room";
import { RequestProblem, request, retryRequest } from "./api";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Please try again.";

function App() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [rooms, setRooms] = useState<
    { roomId: string; invite: string }[] | null
  >(null);
  const roomId = location.pathname
    .replace(/^\/game\//i, "/@")
    .replace(/%40/i, "@")
    .match(
      /^\/(?:rooms\/)?(@[a-z0-9_-]{1,38}|[a-z0-9]{7}|[a-f0-9-]{36})\/?$/i,
    )?.[1];

  useEffect(() => {
    request<Identity | null>("/api/me")
      .then(setIdentity)
      .catch((cause) => setError(errorText(cause)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (identity && !roomId)
      request<{ roomId: string; invite: string }[]>("/api/rooms")
        .then(setRooms)
        .catch((cause) => setError(errorText(cause)));
  }, [identity, roomId]);

  async function createIdentity(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setIdentity(
        await request<Identity>("/api/identity", { displayName: name }),
      );
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  async function createRoom() {
    if (!identity) return;
    setBusy(true);
    setError("");
    const key = `skibov2:create:${identity.id}`;
    const attemptId = localStorage.getItem(key) ?? crypto.randomUUID();
    localStorage.setItem(key, attemptId);
    try {
      const result = await retryRequest(() =>
        request<{ roomId: string; inviteLink: string }>("/api/rooms", {
          attemptId,
        }),
      );
      try {
        await navigator.clipboard.writeText(result.inviteLink);
      } catch {
        /* Visible copy button is the fallback. */
      }
      localStorage.removeItem(key);
      location.assign(result.inviteLink);
    } catch (cause) {
      if (cause instanceof RequestProblem && !cause.retryable)
        localStorage.removeItem(key);
      setError(errorText(cause));
      setBusy(false);
    }
  }

  return (
    <div className="shell">
      <header>
        <div className="fan" aria-hidden="true">
          <CardFace value={2} />
          <CardFace value={8} />
          <CardFace value={0} />
          <CardFace value={12} />
          <CardFace value={4} />
        </div>
        <h1>Skibo</h1>
      </header>
      {loading ? (
        <p>Loading your profile…</p>
      ) : !identity ? (
        <section>
          <h2>{roomId ? "Join your friends" : "Take a seat"}</h2>
          <p>Pick a name for the table. We’ll remember it on this device.</p>
          <form onSubmit={createIdentity}>
            <label htmlFor="display-name">Display name</label>
            <input
              id="display-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={32}
              required
              autoComplete="nickname"
            />
            <button disabled={busy || !name.trim()}>Continue</button>
          </form>
        </section>
      ) : roomId ? (
        <Room roomId={roomId} />
      ) : (
        <section>
          <h2>Hi, {identity.displayName}</h2>
          {rooms === null ? (
            <p>Checking your seat…</p>
          ) : rooms[0] ? (
            <>
              <p>
                You have a seat at <strong>{rooms[0].invite}</strong>. Leave
                from the lobby to switch tables.
              </p>
              <a className="resume" href={invitePath(rooms[0].invite)}>
                Return to table
              </a>
            </>
          ) : (
            <>
              <button disabled={busy} onClick={createRoom}>
                {busy ? "Preparing your room…" : "Create room"}
              </button>
              <form
                className="join-code"
                onSubmit={(e) => {
                  e.preventDefault();
                  const code = String(
                    new FormData(e.currentTarget).get("code"),
                  ).trim();
                  if (
                    /^@[a-z0-9_-]{1,38}$/i.test(code) ||
                    /^[A-Z0-9]{7}$/.test(code)
                  )
                    location.assign(invitePath(code));
                  else if (/^[a-z0-9_-]{1,38}$/i.test(code))
                    location.assign(invitePath("@" + code));
                  else setError("Enter a host name or room code.");
                }}
              >
                <input
                  name="code"
                  aria-label="Room code"
                  placeholder="@host or room code"
                  autoComplete="off"
                  required
                />
                <button className="secondary">Join</button>
              </form>
            </>
          )}
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

function Room({ roomId }: { roomId: string }) {
  const [view, setView] = useState<(RoomView & { invite: string }) | null>(
    null,
  );
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    retryRequest(() =>
      request<RoomView & { invite: string }>(`/api/rooms/${roomId}/join`, {}),
    )
      .then((result) => {
        if (active) {
          history.replaceState(null, "", invitePath(result.invite));
          setView(result);
        }
      })
      .catch((cause) => {
        if (active) setError(errorText(cause));
      });
    return () => {
      active = false;
    };
  }, [roomId]);
  return view ? (
    <ConnectedRoom initialView={view} />
  ) : (
    <section>
      <p>{error || "Joining the room…"}</p>
      <a href="/">Back to your rooms</a>
    </section>
  );
}

function ConnectedRoom({
  initialView,
}: {
  initialView: RoomView & { invite: string };
}) {
  const [view, setView] = useState<RoomView>(initialView);
  const board = view.board;
  const [lastPhase, setLastPhase] = useState(initialView.phase);
  const [endedEarly, setEndedEarly] = useState(false);
  if (lastPhase !== view.phase) {
    setEndedEarly(lastPhase === "playing" && view.phase === "lobby");
    setLastPhase(view.phase);
  }
  const [invite, setInvite] = useState(initialView.invite);
  useEffect(() => {
    if (view.creatorId === initialView.creatorId) return;
    let active = true;
    request<RoomView & { invite: string }>(
      "/api/rooms/" + view.roomId + "/join",
      {},
    )
      .then((result) => {
        if (active) {
          setInvite(result.invite);
          history.replaceState(null, "", invitePath(result.invite));
        }
      })
      .catch(() => setError("Refresh to get the new host link."));
    return () => {
      active = false;
    };
  }, [view.creatorId, view.roomId, initialView.creatorId]);

  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const pendingKey = `skibov2:stock:${view.roomId}:${view.viewer.id}`;
  const [pending, setPending] = useState<StockSizeRequest | null>(() => {
    try {
      return JSON.parse(
        localStorage.getItem(pendingKey) ?? "null",
      ) as StockSizeRequest | null;
    } catch {
      return null;
    }
  });

  function acceptView(next: RoomView) {
    setView((previous) =>
      next.revision >= previous.revision ? next : previous,
    );
  }

  const agent = useAgent({
    agent: "GameRoom",
    name: view.roomId,
    onOpen: () => setConnected(true),
    onClose: () => setConnected(false),
    onError: () => setConnected(false),
    onMessage: (event) => {
      if (typeof event.data !== "string") return;
      const message = JSON.parse(event.data);
      if (message.type === "left-room") location.replace("/");
      if (message.type === "room-view") acceptView(message.view as RoomView);
    },
  });

  async function changeStockSize(input: StockSizeRequest) {
    setBusy(true);
    setError("");
    setPending(input);
    localStorage.setItem(pendingKey, JSON.stringify(input));
    try {
      const result = await retryRequest(async () => {
        const reply = await agent.call<Reply<{ view: RoomView }>>(
          "setStockSize",
          [input],
          { timeout: 5000 },
        );
        if (!reply.ok)
          throw new RequestProblem(reply.error.message, reply.error.retryable);
        return reply.value;
      });
      acceptView(result.view);
      localStorage.removeItem(pendingKey);
      setPending(null);
    } catch (cause) {
      setError(errorText(cause));
      if (cause instanceof RequestProblem && !cause.retryable) {
        localStorage.removeItem(pendingKey);
        setPending(null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function act(action?: GameAction) {
    if (busy || !connected) return;
    const input = {
      actionId: crypto.randomUUID(),
      expectedRevision: view.revision,
      action,
    };
    setBusy(true);
    setError("");

    try {
      const result = await retryRequest(() =>
        agent.call<Reply<{ view: RoomView }>>(
          action ? "gameAction" : "startGame",
          [input],
          { timeout: 5000 },
        ),
      );
      if (result.ok) acceptView(result.value.view);
      else {
        setError(result.error.message);
        acceptView(
          await agent.call<RoomView>("getView", [], { timeout: 5000 }),
        );
      }
    } catch {
      setError("Could not confirm the action. Reload to check the table.");
    } finally {
      setBusy(false);
    }
  }

  async function leave() {
    setBusy(true);
    try {
      await request("/api/rooms/" + view.roomId + "/leave", {
        revision: view.revision,
      });
      location.replace("/");
    } catch (cause) {
      setError(errorText(cause));
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopyStatus("Invite copied");
    } catch {
      setCopyStatus("Select and copy the invite link below.");
    }
  }

  const host = view.viewer.canConfigure;
  const tooMany = view.participants.length > 4 && view.stockSize === 30;
  return (
    <div
      className={board ? "match" : "lobby"}
      data-room={view.roomId}
      data-online={connected}
      data-room-revision={view.revision}
    >
      <div className="room-heading">
        <a className="brand" href="/">
          Skibo
        </a>
        {!connected && (
          <span role="status" className="connection">
            Reconnecting…
          </span>
        )}
        {board && (
          <button
            className="help"
            aria-label="How to play"
            onClick={() =>
              document
                .querySelector<HTMLDialogElement>("dialog.rules")
                ?.showModal()
            }
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M9 9a3 3 0 1 1 4.6 2.5Q12 12.5 12 14M12 17h.01" />
            </svg>
          </button>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
      {board ? (
        <>
          <Table
            key={board.gameId}
            board={board}
            busy={busy || !connected}
            onEnd={
              view.creatorId === view.viewer.id
                ? () => act({ type: "endGame", gameId: board.gameId })
                : undefined
            }
            onRematch={
              view.creatorId === view.viewer.id
                ? () => act({ type: "rematch", gameId: board.gameId })
                : undefined
            }
            hostName={view.participants[0]!.displayName}
            onReset={
              view.creatorId === view.viewer.id
                ? () => act({ type: "returnToLobby", gameId: board.gameId })
                : undefined
            }
            onCommand={(command) =>
              act({
                type: "move",
                gameId: board.gameId,
                gameRevision: board.revision,
                command,
              })
            }
          />
          <dialog className="rules">
            <h2>How to play</h2>
            <p>
              Empty your stock first. Build from 1 to 12 with your stock top,
              hand or top discard. S is wild. Completed piles clear. Play your
              whole hand to draw five more.
            </p>
            <p>
              Tap a card and a bright build pile, or drag between them. To
              finish your turn, choose a hand card, choose a discard pile below
              it, then confirm.
            </p>

            <form method="dialog">
              <button>Back to game</button>
            </form>
          </dialog>
        </>
      ) : (
        <>
          <section className="setup" aria-busy={!!pending && busy}>
            <div className="lobby-title">
              <h2>The lobby</h2>
              {host && (
                <button
                  data-locked={view.participants.length < 2 || tooMany}
                  disabled={
                    busy ||
                    !connected ||
                    !!pending ||
                    view.participants.length < 2 ||
                    tooMany
                  }
                  onClick={() => act()}
                >
                  Start game
                </button>
              )}
            </div>
            {endedEarly && (
              <p role="status">
                {host ? "You ended the game." : "The host ended the game."} No
                winner was declared.
              </p>
            )}
            {host ? (
              <>
                <p>Stock size per player</p>
                <div className="sizes">
                  {STOCK_SIZES.map((size) => (
                    <button
                      key={size}
                      data-locked={size === 30 && view.participants.length > 4}
                      aria-pressed={
                        (busy && pending ? pending.size : view.stockSize) ===
                        size
                      }
                      disabled={
                        !connected ||
                        busy ||
                        pending !== null ||
                        (size === 30 && view.participants.length > 4)
                      }
                      onClick={() =>
                        changeStockSize({
                          size,
                          actionId: crypto.randomUUID(),
                          expectedRevision: view.revision,
                        })
                      }
                    >
                      {size}
                    </button>
                  ))}
                </div>

                {pending && !busy && (
                  <button
                    disabled={!connected}
                    onClick={() => changeStockSize(pending)}
                  >
                    Retry stock change
                  </button>
                )}
                {tooMany && (
                  <p>Choose 20 or fewer stock cards for this group.</p>
                )}
                {view.participants.length < 2 && (
                  <p>Share your link to bring someone in.</p>
                )}
              </>
            ) : (
              <p className="waiting">
                {view.stockSize} stock cards each · Waiting for{" "}
                {view.participants[0]?.displayName} to start
              </p>
            )}
          </section>
          <section className="roster">
            <div className="lobby-title">
              <div>
                <span className="label">Your table</span>
                <strong className="code">{invitePath(invite)}</strong>
              </div>
              <button className="secondary" onClick={copyLink}>
                Copy invite link
              </button>
            </div>
            {copyStatus && <p role="status">{copyStatus}</p>}
            {copyStatus.startsWith("Select") && (
              <input
                aria-label="Invite link"
                value={location.href}
                readOnly
                onFocus={(e) => e.target.select()}
              />
            )}
            <h3>
              Players <span>{view.participants.length} / 6</span>
            </h3>
            <ul className="players">
              {view.participants.map((player, i) => (
                <li key={player.id}>
                  <i className="avatar" data-seat={i} aria-hidden="true">
                    {Array.from(player.displayName)[0]}
                  </i>
                  {player.displayName}
                  {player.id === view.viewer.id && " (you)"}
                  {player.id === view.creatorId && (
                    <span className="badge">Host</span>
                  )}
                </li>
              ))}
            </ul>
            <div className="lobby-foot" aria-busy={!!pending && busy}>
              <button
                className="leave"
                disabled={busy || !connected}
                onClick={leave}
              >
                Leave room
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
