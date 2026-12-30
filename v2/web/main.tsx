import { CardFace } from "../../src/web/components/card";
import { useEffect, useState, useRef } from "react";
import { Table } from "./table";
import { invitePath } from "../shared/invite";

import type { GameAction } from "../shared/room";
import { createRoot } from "react-dom/client";
import { useAgent } from "agents/react";
import {
  STOCK_SIZES,
  type Identity,
  type Departure,
  type Reply,
  type RoomView,
  type SeatConflict,
  type StockSizeRequest,
} from "../shared/room";
import { RequestProblem, request, retryRequest } from "./api";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : "Please try again.";

type JoinedRoom = RoomView & { invite: string };
function home() {
  return retryRequest(() =>
    request<{ identity: Identity | null; room: JoinedRoom | null }>(
      "/api/home",
    ),
  );
}

const entry = location.pathname
  .replace(/^\/game\//i, "/@")
  .replace(/%40/i, "@")
  .match(
    /^\/(?:rooms\/)?(@[a-z0-9_-]{1,38}|[a-z0-9]{7}|[a-f0-9-]{36})\/?$/i,
  )?.[1];

function join(key: string, leave?: Departure) {
  return retryRequest(() =>
    request<JoinedRoom>("/api/rooms/" + key + "/join", { leave }),
  );
}

const departure = ({ roomId, revision, gameId }: SeatConflict["current"]) => ({
  roomId,
  revision,
  gameId,
});
const hostName = (table: SeatConflict["target"]) =>
  table.participants.find((p) => p.id === table.creatorId)?.displayName ??
  table.invite.replace(/^@/, "");

// Start the clipboard operation during the click, even on browsers that
// require transient user activation. The link resolves after room creation.
async function copyCreatedLink(created: Promise<{ inviteLink: string }>) {
  try {
    if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined") {
      const text = created.then(
        ({ inviteLink }) => new Blob([inviteLink], { type: "text/plain" }),
      );
      await navigator.clipboard.write([
        new ClipboardItem({ "text/plain": text }),
      ]);
    } else {
      await navigator.clipboard.writeText((await created).inviteLink);
    }
    return true;
  } catch {
    return false;
  }
}

function Seats({ table }: { table: SeatConflict["target"] }) {
  return (
    <span className="seats">
      {table.participants.map((p, i) => (
        <i key={p.id} className="avatar" data-seat={i} title={p.displayName}>
          {p.displayName[0]}
        </i>
      ))}
    </span>
  );
}

// Asked only when leaving costs something: someone else is at the current table.
function SwitchPrompt({
  conflict,
  busy,
  error,
  onSwitch,
  onStay,
}: {
  conflict: SeatConflict;
  busy: boolean;
  error: string;
  onSwitch: () => void;
  onStay: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);
  const { current, target, viewerId } = conflict;
  const others = current.participants.filter((p) => p.id !== viewerId);
  const names = others.map((p) => p.displayName);
  const listed =
    names.length > 1
      ? names.slice(0, -1).join(", ") + " and " + names.at(-1)
      : names[0];
  const playing = current.phase === "playing";
  const yours = current.creatorId === viewerId;
  // Say something only when leaving costs someone something.
  const consequence = playing
    ? others.length === 1
      ? `Your game with ${listed} will end. No one wins.`
      : "You’ll give up your hand and the others keep playing."
    : yours && others.length
      ? others.length === 1
        ? `${listed} is waiting and takes over as host.`
        : `${listed} are waiting. ${names[0]} takes over as host.`
      : "";
  return (
    <dialog
      ref={dialog}
      className="end-dialog switch-dialog"
      aria-labelledby="switch-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onStay();
      }}
    >
      <h2 id="switch-title">Join {hostName(target)}’s table instead?</h2>
      <dl className="tables">
        <div>
          <dt>Invited to</dt>
          <dd>
            {hostName(target)}’s table
            <Seats table={target} />
          </dd>
        </div>
        <div>
          <dt>You’re at</dt>
          <dd>
            {yours ? "Your" : hostName(current) + "’s"} table
            {playing && <small>Playing now</small>}
            <Seats table={current} />
          </dd>
        </div>
      </dl>
      {consequence && <p className="consequence">{consequence}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="choices">
        <button className="secondary" disabled={busy} onClick={onStay}>
          Stay
        </button>
        <button
          className={playing ? "destructive" : undefined}
          disabled={busy}
          onClick={onSwitch}
        >
          {playing ? "Switch anyway" : "Switch tables"}
        </button>
      </div>
    </dialog>
  );
}

function App() {
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingName, setEditingName] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState(entry?.replace(/^@/, "") ?? "");
  const [seat, setSeat] = useState<string>();
  const [room, setRoom] = useState<JoinedRoom>();
  const [copied, setCopied] = useState<Promise<boolean>>();

  const [conflict, setConflict] = useState<SeatConflict & { key: string }>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  function enter(result: JoinedRoom, message = "") {
    history.replaceState(null, "", invitePath(result.invite));
    setConflict(undefined);
    setNotice(message);
    setRoom(result);
  }

  async function openTable(key: string) {
    try {
      enter(await join(key));
    } catch (cause) {
      if (cause instanceof RequestProblem && cause.code === "Unauthenticated") {
        setIdentity(null);
        return;
      }
      const details =
        cause instanceof RequestProblem && cause.code === "AlreadySeated"
          ? cause.details
          : undefined;
      if (details) {
        const { current, target } = details;
        // Nothing is lost by closing your own lobby when nobody else is in it.
        setError("");
        if (current.phase === "lobby" && current.participants.length === 1)
          try {
            return enter(
              await join(key, departure(current)),
              `Left your empty table for ${hostName(target)}’s.`,
            );
          } catch (failure) {
            setError(errorText(failure));
          }
        setConflict({ ...details, key });
        return;
      }
      if (cause instanceof RequestProblem && cause.code === "RoomNotFound")
        setError(
          "Couldn’t find that table. Check the link or code.",
        );
      else setError(errorText(cause));
      if (
        !identity ||
        (cause instanceof RequestProblem && cause.code === "AlreadySeated")
      ) {
        const current = await home();
        setIdentity(current.identity);
        setSeat(current.room?.invite);
      }
      history.replaceState(null, "", "/");
    }
  }

  async function switchTables() {
    if (!conflict) return;
    setBusy(true);
    setError("");
    try {
      enter(
        await join(conflict.key, departure(conflict.current)),
        conflict.current.creatorId === conflict.viewerId
          ? "You left your old table."
          : `You left ${hostName(conflict.current)}’s table.`,
      );
    } catch (cause) {
      // The old table moved on, or another tab switched: ask again with fresh facts.
      if (
        cause instanceof RequestProblem &&
        (cause.code === "SeatChanged" || cause.code === "AlreadySeated")
      )
        await openTable(conflict.key);
      else setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function stay() {
    setBusy(true);
    try {
      const current = await home();
      setIdentity(current.identity);
      if (current.room) enter(current.room);
      else {
        setConflict(undefined);
        history.replaceState(null, "", "/");
      }
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    async function restore() {
      if (entry) return openTable(entry);
      const current = await home();
      setIdentity(current.identity);
      if (current.room) enter(current.room);
    }
    restore()
      .catch((cause) => setError(errorText(cause)))
      .finally(() => setLoading(false));
  }, []);

  function cancelEdit() {
    setEditingName(false);
    setError("");
  }

  async function saveName(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const profile = await request<Identity>(
        editingName ? "/api/identity/name" : "/api/identity",
        {
          displayName: name,
        },
      );
      if (editingName) {
        setIdentity(profile);
        setEditingName(false);
      } else if (entry) await openTable(entry);
      else setIdentity(profile);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  async function joinTable(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = code
      .trim()
      .replace(/^(?:https?:\/\/[^/]+)?\/game\//i, "@")
      .replace(/\/$/, "");
    if (!/^@?[a-z0-9_-]{1,38}$/i.test(input)) {
      setError("Enter a room code or paste an invite link.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      await openTable(
        input.startsWith("@") || /^[A-Z0-9]{7}$/.test(input)
          ? input
          : "@" + input,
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
    const key = "skibov2:create:" + identity.id;
    const attemptId = localStorage.getItem(key) ?? crypto.randomUUID();
    localStorage.setItem(key, attemptId);
    try {
      const created = retryRequest(() =>
        request<{ roomId: string; inviteLink: string }>("/api/rooms", {
          attemptId,
        }),
      );
      const copy = copyCreatedLink(created);
      const result = await created;
      localStorage.removeItem(key);
      setCopied(copy);
      await openTable(result.roomId);
    } catch (cause) {
      if (cause instanceof RequestProblem && !cause.retryable)
        localStorage.removeItem(key);
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }

  if (room)
    return (
      <div className="shell">
        <ConnectedRoom initialView={room} copied={copied} />
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
      </div>
    );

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
      {conflict ? null : loading ? (
        <p>{entry ? "Opening table…" : "Getting ready…"}</p>
      ) : !identity ? (
        <section>
          <h2>{entry ? "Join your friends" : "Take a seat"}</h2>
          <p>Pick a name for the table. We’ll remember it on this device.</p>
          <form onSubmit={saveName}>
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
      ) : (
        <section className="home">
          <div className="home-heading">
            {editingName ? (
              <form
                className="name-editor"
                onSubmit={saveName}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && !busy) cancelEdit();
                }}
              >
                <input
                  aria-label="Display name"
                  autoFocus
                  onFocus={(event) => event.target.select()}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={32}
                  required
                  autoComplete="nickname"
                  disabled={busy}
                />
                <button
                  aria-label="Save name"
                  title="Save name"
                  disabled={busy || !name.trim()}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m5 12 4 4L19 6" />
                  </svg>
                </button>
                <button
                  type="button"
                  aria-label="Cancel"
                  title="Cancel"
                  disabled={busy}
                  onClick={cancelEdit}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </form>
            ) : (
              <h2 aria-label={`Hi, ${identity.displayName}`}>
                <button
                  className="edit-name"
                  aria-label="Edit name"
                  title="Edit name"
                  disabled={busy}
                  onClick={() => {
                    setName(identity.displayName);
                    setEditingName(true);
                    setError("");
                  }}
                >
                  <span>Hi, {identity.displayName}</span>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m4 16 12-12a2.83 2.83 0 0 1 4 4L8 20l-5 1zM14 6l4 4" />
                  </svg>
                </button>
              </h2>
            )}
            {!seat && (
              <button disabled={busy || editingName} onClick={createRoom}>
                Create room
              </button>
            )}
          </div>
          {seat ? (
            <>
              <p>
                You’re still at <strong>{seat.replace(/^@/, "")}</strong>.
              </p>
              <a className="resume" href={invitePath(seat)}>
                Back to your table
              </a>
            </>
          ) : (
            <>
              <form className="join-code" onSubmit={joinTable}>
                <label htmlFor="code">Join a table</label>
                <input
                  id="code"
                  aria-label="Room code"
                  placeholder="Room code or invite link"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setError("");
                  }}
                  required
                />
                <button disabled={busy || editingName || !code.trim()}>
                  Join
                </button>
              </form>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </section>
      )}
      {!identity && !conflict && error && <p role="alert">{error}</p>}
      {conflict && (
        <SwitchPrompt
          conflict={conflict}
          busy={busy}
          error={error}
          onSwitch={switchTables}
          onStay={stay}
        />
      )}
    </div>
  );
}

function ConnectedRoom({
  initialView,
  copied,
}: {
  initialView: JoinedRoom;
  copied?: Promise<boolean>;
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
    home()
      .then(({ room }) => {
        if (active && room?.roomId === view.roomId) {
          setCopyStatus("");
          setInvite(room.invite);
          history.replaceState(null, "", invitePath(room.invite));
        }
      })
      .catch(() => setError("Refresh to get the new host link."));
    return () => {
      active = false;
    };
  }, [view.creatorId, view.roomId, initialView.creatorId]);

  const [connected, setConnected] = useState(false);
  const [showRetry, setShowRetry] = useState(false);
  useEffect(() => {
    if (connected) {
      setShowRetry(false);
      return;
    }
    const timer = window.setTimeout(() => setShowRetry(true), 2500);
    return () => clearTimeout(timer);
  }, [connected]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const [online, setOnline] = useState<string[]>();
  useEffect(() => {
    let active = true;
    copied?.then((success) => {
      if (active && success) setCopyStatus("Link copied");
    });
    return () => {
      active = false;
    };
  }, [copied]);
  useEffect(() => {
    if (copyStatus !== "Link copied") return;
    const timer = setTimeout(() => setCopyStatus(""), 5500);
    return () => clearTimeout(timer);
  }, [copyStatus]);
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

  const leaving = useRef(false);
  const agent = useAgent({
    agent: "GameRoom",
    name: view.roomId,
    connectionTimeout: 3500,
    minReconnectionDelay: 250,
    maxReconnectionDelay: 3000,
    reconnectionDelayGrowFactor: 1.6,
    onClose: () => setConnected(false),
    onError: () => setConnected(false),
    onMessage: (event) => {
      if (typeof event.data !== "string") return;
      const message = JSON.parse(event.data);
      if (message.type === "presence") setOnline(message.ids);
      if (message.type === "left-room" && !leaving.current)
        location.replace("/");
      if (message.type === "room-view") {
        acceptView(message.view as RoomView);
        setConnected(navigator.onLine);
      }
    },
  });

  useEffect(() => {
    // A suspended mobile tab can wake with an apparently open, dead socket.
    let generation = 0;
    function pause() {
      generation++;
      setConnected(false);
    }
    async function resume() {
      if (document.hidden || leaving.current || !navigator.onLine) return;
      pause();
      const attempt = generation;
      if (agent.readyState !== WebSocket.OPEN) {
        if (agent.readyState !== WebSocket.CONNECTING) agent.reconnect();
        return;
      }
      try {
        const fresh = await agent.call<RoomView>("getView", [], {
          timeout: 1200,
        });
        if (attempt !== generation || agent.readyState !== WebSocket.OPEN)
          return;
        acceptView(fresh);
        setConnected(navigator.onLine);
      } catch {
        if (attempt === generation && !leaving.current) agent.reconnect();
      }
    }
    function visibility() {
      if (document.hidden) generation++;
      else void resume();
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) void resume();
    }
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", resume);
    window.addEventListener("offline", pause);
    return () => {
      generation++;
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", resume);
      window.removeEventListener("offline", pause);
    };
  }, [agent]);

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
    leaving.current = true;
    setBusy(true);
    try {
      await request("/api/rooms/" + view.roomId + "/leave", {
        revision: view.revision,
        gameId: board?.gameId,
      });
      location.replace("/");
    } catch (cause) {
      leaving.current = false;
      setError(errorText(cause));
      setBusy(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(location.href);
      setCopyStatus("Link copied");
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
        <span className="brand">Skibo</span>
        {!connected && (
          <span role="status" className="connection">
            Reconnecting…
            {showRetry && (
              <button className="secondary" onClick={() => agent.reconnect()}>
                Retry
              </button>
            )}
          </span>
        )}
        {!board && (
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
            online={
              connected && online
                ? new Set(
                    view.participants.flatMap((p, i) =>
                      online.includes(p.id) ? [board.players[i]!.name] : [],
                    ),
                  )
                : undefined
            }
            onLeave={leave}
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
        </>
      ) : (
        <>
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
              <button>Got it</button>
            </form>
          </dialog>
          <section className="setup" aria-busy={!!pending && busy}>
            <div className="lobby-title" data-long={invite.length > 11}>
              <div className="invite">
                <span className="label">Room code</span>
                <div className="code-line">
                  <h2 className="code">{invite.replace(/^@/, "")}</h2>
                  <button
                    className="copy"
                    aria-label="Copy invite link"
                    title="Copy invite link"
                    onClick={copyLink}
                  >
                    <svg
                      aria-hidden="true"
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.9"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      {copyStatus === "Link copied" ? (
                        <path d="m4 12 5 5L20 6" />
                      ) : (
                        <>
                          <rect x="8" y="8" width="13" height="13" rx="3" />
                          <path d="M15 5V4a1 1 0 0 0-1-1H5a2 2 0 0 0-2 2v9c0 1 .6 1 2 1" />
                        </>
                      )}
                    </svg>
                  </button>
                </div>
              </div>
              {host && (
                <button
                  className="start"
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
            <div
              className="invite-status"
              data-copied={copyStatus === "Link copied"}
              role="status"
            >
              {copyStatus ||
                (view.participants.length < 2
                  ? "Invite a friend to start"
                  : "")}
            </div>
            {copyStatus.startsWith("Select") && (
              <input
                aria-label="Invite link"
                value={location.href}
                readOnly
                onFocus={(e) => e.target.select()}
              />
            )}
            {endedEarly && (
              <p role="status">
                {view.participants.length === 1
                  ? "The other player left. The game ended."
                  : host
                    ? "You ended the game."
                    : "The host ended the game."}{" "}
                No winner was declared.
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
              </>
            ) : (
              <p className="waiting">
                {view.stockSize} stock cards each · Waiting for{" "}
                {view.participants[0]?.displayName} to start
              </p>
            )}
          </section>
          <section className="roster">
            <h3>
              Players <span>{view.participants.length} / 6</span>
            </h3>
            <ul className="players">
              {view.participants.map((player, i) => (
                <li key={player.id}>
                  <i className="avatar" data-seat={i} aria-hidden="true">
                    {Array.from(player.displayName)[0]}
                  </i>
                  <span>
                    {player.displayName}
                    {player.id === view.viewer.id && " (you)"}
                  </span>
                  {connected && online && player.id !== view.viewer.id && (
                    <span
                      className="availability"
                      data-online={online.includes(player.id)}
                    >
                      {online.includes(player.id) ? "Online" : "Offline"}
                    </span>
                  )}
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
                <svg
                  width="17"
                  height="17"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5" />
                </svg>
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
