import { useCardDrag } from "./drag";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CardFace, CardContents } from "../../src/web/components/card";

import {
  commandForDrop,
  sameSource,
  sourceKey,
  type CardSource,
  type DropDestination,
} from "../../src/web/commands";
import type { Command, DiscardCardCommand } from "../../src/shared/command";
import type { Board } from "../shared/room";

const rank = (value: number) => value || "Wild";

function Opponent({
  online,
  player,
  active,
  index,
  total,
}: {
  online?: boolean;
  index: number;
  total: number;
  player: Board["players"][number];
  active: boolean;
}) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (active)
      ref.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active]);
  return (
    <article className="rival" ref={ref} data-active={active}>
      <div className="rival-info">
        <div aria-live="polite" id={active ? "turn-heading" : undefined}>
          {active && <span className="current-turn">Current turn</span>}
          <strong>{player.name}</strong>
          {online !== undefined && (
            <span className="availability" data-online={online}>
              {online ? "Online" : "Offline"}
            </span>
          )}
        </div>
        <div className="backs" aria-label={player.handCount + " hidden cards"}>
          {Array.from({ length: player.handCount }, (_, i) => (
            <i
              key={i}
              style={{ rotate: (i - (player.handCount - 1) / 2) * 9 + "deg" }}
            />
          ))}
        </div>
        {total > 1 && (
          <button
            className="next-rival"
            aria-label="Next opponent"
            onClick={() => {
              const next =
                ref.current?.nextElementSibling ??
                ref.current?.parentElement?.firstElementChild;
              next?.scrollIntoView({
                inline: "start",
                block: "nearest",
                behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "instant"
                  : "smooth",
              });
            }}
          >
            {index + 1}/{total} ›
          </button>
        )}
      </div>
      <div
        className="mini-stock"
        data-label="Stock"
        aria-label={
          "Stock " +
          player.stockCount +
          ", top " +
          (player.stockTopCard === null ? "empty" : rank(player.stockTopCard))
        }
      >
        {player.stockTopCard !== null ? (
          <CardFace value={player.stockTopCard} count={player.stockCount} />
        ) : (
          "✓"
        )}
      </div>
      <div className="mini-piles" data-label="Discards">
        {player.discardPiles.map((pile, i) => {
          const value = pile.at(-1);
          return (
            <span
              key={i}
              aria-label={
                "Discard " +
                (i + 1) +
                ", " +
                (value === undefined ? "empty" : rank(value))
              }
            >
              {value === undefined ? (
                "·"
              ) : (
                <CardFace key={pile.length} value={value} />
              )}
            </span>
          );
        })}
      </div>
    </article>
  );
}

type Selection = {
  revision: number;
  source: CardSource;
  discard?: DiscardCardCommand;
};
export function Table({
  online,
  board,
  busy,
  onCommand,
  onLeave,
  onEnd,
  onReset,
  onRematch,
  hostName,
}: {
  board: Board;
  busy: boolean;
  online?: Set<string>;
  onCommand: (command: Command) => void;
  onLeave: () => void;
  onEnd?: () => void;
  onReset?: () => void;
  onRematch?: () => void;
  hostName: string;
}) {
  const previous = useRef(board);
  const leaveDialog = useRef<HTMLDialogElement>(null);
  const historyDialog = useRef<HTMLDialogElement>(null);
  const recap = board.lastTurn;
  const endDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // Stop native page panning even before the touch sensor crosses its threshold.
    // Leave horizontal opponent browsing and modal scrolling available.
    function stopPan(event: TouchEvent) {
      if (
        event.touches.length === 1 &&
        event.cancelable &&
        (event.target as Element).closest(".personal,.discard-zone,.build-zone")
      )
        event.preventDefault();
    }
    document.addEventListener("touchmove", stopPan, { passive: false });
    return () => document.removeEventListener("touchmove", stopPan);
  }, []);
  const hand = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const before = previous.current;
    if (
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      board.status !== "playing"
    )
      return;
    const oldCount = before.players.find(
      (p) => p.name === before.viewerName,
    )!.handCount;
    const count = hand.current!.childElementCount;
    const deal = before === board && board.revision === 0;
    const refill = board.isYourTurn && count > oldCount;
    if (!deal && !refill) {
      if (board.isYourTurn && !before.isYourTurn) {
        // On the first rotation there may already be five cards.
        for (const [i, slot] of Array.from(hand.current!.children).entries())
          slot.animate(
            [
              { translate: "0 5px" },
              { translate: "0 -5px" },
              { translate: "0 0" },
            ],
            { duration: 300, delay: i * 38, easing: "ease-out" },
          );
      }
      return;
    }
    // Playing the last card refills the whole hand in the same revision.
    const start = deal || before.isYourTurn ? 0 : oldCount;
    const bounds = hand.current!.getBoundingClientRect();
    const origin = document
      .querySelector(".build-zone")!
      .getBoundingClientRect();
    for (const [i, slot] of Array.from(hand.current!.children)
      .slice(start)
      .entries()) {
      const rect = slot.getBoundingClientRect();
      const dx = origin.right - rect.right;
      const dy =
        origin.top + origin.height / 2 - bounds.top - bounds.height / 2;
      slot.animate(
        [
          {
            translate: dx + "px " + dy + "px",
            rotate: "16deg",
            scale: ".72",
            opacity: 0,
          },
          { opacity: 1, offset: 0.25 },
          { translate: "0px 0px", rotate: "0deg", scale: "1", opacity: 1 },
        ],
        {
          duration: 300,
          delay: i * 52,
          easing: "cubic-bezier(.18,.76,.24,1)",
          fill: "backwards",
        },
      );
    }
  }, [board]);
  // Only remote plays need to travel across the board after acknowledgement.
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = board;
    if (before.revision === board.revision) return;
    if (before.isYourTurn || before.gameId !== board.gameId) return;
    if (
      board.revision !== before.revision + 1 ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const built = board.buildPiles.findIndex(
      (pile, i) => pile.length !== before.buildPiles[i]!.length,
    );
    const pile = document.querySelector<HTMLElement>(
      '.build-piles [data-drop-index="' + built + '"]',
    );
    if (!pile?.animate) return;
    const face = pile.querySelector<HTMLElement>(".card");
    if (!face) {
      pile.animate(
        [
          { transform: "scale(.8)", opacity: 0.25 },
          { transform: "scale(1.08)", opacity: 1 },
          { transform: "scale(1)" },
        ],
        { duration: 350 },
      );
      return;
    }
    const rect = pile.getBoundingClientRect();
    const start = document
      .querySelector(".rival[data-active=true] .backs")
      ?.getBoundingClientRect();
    if (!start || start.right < 0 || start.left > innerWidth) return;
    const dx = start.left + start.width / 2 - rect.left - rect.width / 2;
    const dy = start.top + start.height / 2 - rect.top - rect.height / 2;
    face.animate(
      [
        {
          transform:
            "translate(" + dx + "px," + dy + "px) rotate(-9deg) scale(.76)",
          opacity: 0.65,
        },
        { transform: "translate(0,0) scale(1.06)", opacity: 1, offset: 0.82 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 260, easing: "ease-out" },
    );
  }, [board]);
  function commit(command: Command) {
    setPending({ revision: board.revision, command });
    setChoice(null);
    onCommand(command);
  }
  const [choice, setChoice] = useState<Selection | null>(null);
  const [dragging, drag] = useState(false);
  const [pending, setPending] = useState<{
    revision: number;
    command: Command;
  } | null>(null);
  const sending =
    busy && pending?.revision === board.revision ? pending.command : null;
  const selection =
    !busy && choice?.revision === board.revision ? choice : null;
  const selected = selection?.source;
  const armed = selection?.discard;
  const placed = sending ?? armed;
  const me = board.players.find((p) => p.name === board.viewerName)!;
  const others = board.players.filter((p) => p !== me);
  const moves = (source: CardSource) =>
    board.legalCommands.filter((c) => sameSource(c.source, source));
  const options = selected ? moves(selected) : [];
  const card = options[0]?.cardValue;
  const canBuild = options.some((c) => c.type === "playCard");
  function select(source: CardSource) {
    setChoice(
      selected && sameSource(selected, source)
        ? null
        : { revision: board.revision, source },
    );
  }
  function target(destination: DropDestination, source = selected) {
    const command = source && commandForDrop(moves(source), destination);
    if (!command || busy) return setChoice(null);
    if (command.type === "discardCard") {
      setChoice({
        revision: board.revision,
        source: command.source,
        discard: command,
      });
      return;
    }
    commit(command);
  }
  useEffect(() => {
    setChoice(null);
    drag(false);
    if (!busy) setPending(null);
  }, [busy, board.revision]);
  const bindings = useCardDrag(
    board.revision,
    busy,
    (source) => {
      drag(true);
      setChoice({ revision: board.revision, source });
    },
    (source, destination) => {
      drag(false);
      if (destination) target(destination, source);
      else setChoice(null);
    },
  );
  useEffect(() => {
    if (!selected || dragging) return;
    if (
      armed &&
      document.activeElement?.classList.contains("drop-choice") &&
      document.activeElement.matches(":focus-visible")
    )
      document.querySelector<HTMLElement>(".confirm")?.focus();
    const key = sourceKey(selected);
    function keyboard(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        setChoice((prev) =>
          prev?.discard ? { ...prev, discard: undefined } : null,
        );
        document
          .querySelector<HTMLElement>('[data-source-key="' + key + '"]')
          ?.focus();
      }
      if (e.key.startsWith("Arrow")) {
        const targets = Array.from(
          document.querySelectorAll<HTMLElement>(".drop-choice"),
        );
        if (!targets.length) return;
        e.preventDefault();
        const index = targets.indexOf(document.activeElement as HTMLElement);
        const step = ["ArrowLeft", "ArrowUp"].includes(e.key) ? -1 : 1;
        targets[
          index < 0 ? 0 : (index + step + targets.length) % targets.length
        ]?.focus();
      }
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  }, [selected, armed, dragging]);

  function sourceCard(
    value: number,
    source: CardSource,
    label: string,
    count?: number,
  ) {
    const commands = moves(source);
    const disabled = busy || !commands.length;
    const active = !!selected && sameSource(source, selected);
    const hidden = placed && sameSource(placed.source, source);
    return (
      <button
        type="button"
        aria-label={rank(value) + " from " + label}
        data-value={value}
        data-source-key={sourceKey(source)}
        disabled={disabled}
        aria-pressed={active}
        className={[
          "card",
          value === 0 && "wild",
          !disabled && "actionable",
          active && "selected-card",
          hidden && "placed",
        ]
          .filter(Boolean)
          .join(" ")}
        {...bindings(source, () => select(source))}
      >
        <CardContents value={value} count={count} />
      </button>
    );
  }
  const done = board.status === "finished";

  const prompt = armed
    ? "Discard " + rank(armed.cardValue) + "?"
    : card !== undefined
      ? canBuild
        ? "Play " + rank(card) + " on a marked pile"
        : "Choose a discard pile below"
      : busy
        ? "Updating…"
        : board.isYourTurn
          ? "Tap or drag a card"
          : "Waiting for your turn";
  return (
    <>
      <main
        className="game-view"
        data-waiting={!board.isYourTurn && !done}
        data-selecting={!!selected}
        data-revision={board.revision}
        onClick={(e) => {
          if (!(e.target as Element).closest("button")) setChoice(null);
        }}
      >
        <div className="turn-bar" data-active={board.isYourTurn}>
          {done ? (
            <h1 id="turn-heading">{board.winnerName} wins!</h1>
          ) : (
            <>
              {recap && (
                <button
                  className="last-turn"
                  onClick={() => historyDialog.current?.showModal()}
                >
                  Last turn
                </button>
              )}
              <button
                className="leave-table"
                disabled={busy}
                onClick={() => leaveDialog.current?.showModal()}
              >
                Leave table
              </button>
            </>
          )}
          {!done && onEnd && (
            <button
              className="end-game"
              disabled={busy}
              onClick={() => endDialog.current?.showModal()}
            >
              End game
            </button>
          )}
          {done ? (
            <button
              onClick={() =>
                document
                  .querySelector<HTMLDialogElement>(".results")
                  ?.showModal()
              }
            >
              Results
            </button>
          ) : null}
        </div>
        <div
          className="rivals"
          aria-label="Opponents"
          tabIndex={others.length > 1 ? 0 : undefined}
        >
          {others.map((p, index) => (
            <Opponent
              index={index}
              total={others.length}
              key={p.name}
              player={p}
              online={online?.has(p.name)}
              active={!done && p.name === board.currentPlayerName}
            />
          ))}
        </div>
        <section className="build-zone">
          <h2>Build piles</h2>
          <div className="build-piles">
            {board.buildPiles.map((pile, index) => {
              const incoming =
                sending?.type === "playCard" &&
                sending.destinationIndex === index;
              const value = incoming ? sending.cardValue : pile.at(-1);
              const destination = { type: "build" as const, index };
              return (
                <DropPile
                  key={index}
                  label={
                    "Build pile " + (index + 1) + ", needs " + (pile.length + 1)
                  }
                  destination={destination}
                  selectedMode={!dragging}
                  allowed={!!commandForDrop(options, destination)}
                  onChoose={target}
                >
                  {pile.length + Number(incoming) > 1 && (
                    <span className="paper-edge" aria-hidden="true" />
                  )}
                  {value !== undefined ? (
                    <CardFace
                      key={pile.length}
                      value={value}
                      assignedValue={
                        value === 0 ? pile.length + Number(incoming) : undefined
                      }
                    />
                  ) : (
                    <span className="start" aria-hidden="true">
                      1
                    </span>
                  )}
                  <small>
                    {value === undefined
                      ? "Start at 1"
                      : pile.length + Number(incoming) === 12
                        ? "Complete"
                        : "Next " + (pile.length + Number(incoming) + 1)}
                  </small>
                </DropPile>
              );
            })}
          </div>
        </section>
        <div className="action-bar" data-armed={!!armed}>
          <div aria-live="polite">
            {board.isYourTurn && !selected && !busy ? (
              <span key={board.turn} id="turn-heading" className="your-turn">
                Your turn
              </span>
            ) : done ? (
              "Game complete"
            ) : (
              prompt
            )}
            {armed && canBuild && <small>This card can build!</small>}
          </div>
          {selected && !dragging && (
            <button
              className="secondary"

              onClick={() => setChoice(null)}
            >
              Cancel
            </button>
          )}
          {armed && (
            <button
              className="confirm"

              onClick={() => commit(armed)}
            >
              End turn
            </button>
          )}
        </div>
        <section className="personal">
          <div className="stock">
            <h2>Your stock</h2>
            {me.stockTopCard === null
              ? "✓"
              : sourceCard(
                  me.stockTopCard,
                  { type: "stockPile" },
                  "stock",
                  me.stockCount,
                )}
          </div>
          <div>
            <h2>Your hand</h2>
            <div className="hand" ref={hand}>
              {me.cardsInHand!.map((value, index) => (
                <div
                  key={index + "-" + value}
                  style={
                    {
                      "--offset": index - (me.cardsInHand!.length - 1) / 2,
                    } as React.CSSProperties
                  }
                >
                  {sourceCard(
                    value,
                    { type: "hand", index },
                    "hand " + (index + 1),
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="discard-zone">
          <h2>Your discards</h2>
          <div className="discard-piles">
            {me.discardPiles.map((pile, index) => {
              const value = pile.at(-1);
              const destination = { type: "discard" as const, index };
              const preview =
                placed?.type === "discardCard" &&
                placed.discardPileIndex === index
                  ? placed
                  : null;
              const stack = preview ? [...pile, preview.cardValue] : pile;
              return (
                <DropPile
                  key={index}
                  destination={destination}
                  label={
                    "Discard pile " +
                    (index + 1) +
                    (stack.length
                      ? ", top first " +
                        stack.slice(-3).reverse().map(rank).join(", ")
                      : ", empty")
                  }
                  selectedMode={!dragging}
                  allowed={!!commandForDrop(options, destination)}
                  onChoose={target}
                >
                  {stack.slice(-3, -1).map((n, j, visible) => (
                    <span
                      key={j}
                      className="peek"
                      data-value={n}
                      style={
                        { "--depth": visible.length - j } as React.CSSProperties
                      }
                      aria-hidden="true"
                    >
                      {n || "S"}
                    </span>
                  ))}
                  {preview ? (
                    <CardFace className="preview" value={preview.cardValue} />
                  ) : value !== undefined ? (
                    sourceCard(
                      value,
                      { type: "discardPile", index },
                      "discard " + (index + 1),
                    )
                  ) : (
                    <span className="empty-drop" aria-hidden="true">
                      +
                    </span>
                  )}
                </DropPile>
              );
            })}
          </div>
        </section>
      </main>
      {recap && (
        <dialog
          ref={historyDialog}
          className="recap"
          aria-labelledby="recap-title"
        >
          <h2 id="recap-title">Last turn · {recap.name}</h2>
          <ol>
            {recap.plays.map((play, i) => (
              <li key={i}>
                <b>{play.card === 0 ? "Wild as " + play.value : play.card}</b>
                <span>
                  from{" "}
                  {play.source === "stockPile" ? (
                    <strong>stock</strong>
                  ) : play.source === "hand" ? (
                    "hand"
                  ) : (
                    "discards"
                  )}{" "}
                  → build {play.pile}
                </span>
              </li>
            ))}
            <li>
              {recap.ending === "left" ? (
                "Left the table"
              ) : (
                <>
                  Discarded <b>{rank(recap.card)}</b> to pile {recap.pile}
                </>
              )}
            </li>
          </ol>
          <form method="dialog">
            <button>Close</button>
          </form>
        </dialog>
      )}
      <dialog
        ref={leaveDialog}
        className="end-dialog"
        aria-labelledby="leave-title"
      >
        <h2 id="leave-title">Leave the table?</h2>
        <p>
          {done
            ? "The remaining players will return to the lobby."
            : others.length === 1
              ? "The game will end without a winner. The other player will return to the lobby."
              : "The game will continue without you. You can rejoin after this round."}
          {onEnd && " " + others[0]!.name + " will become host."}
        </p>
        <form method="dialog">
          <button className="secondary">Stay</button>
          <button
            className="destructive"
            disabled={busy}
            onClick={() => {
              leaveDialog.current?.close();
              onLeave();
            }}
          >
            Leave table
          </button>
        </form>
      </dialog>
      {!done && onEnd && (
        <dialog
          className="end-dialog"
          ref={endDialog}
          aria-labelledby="end-title"
          aria-describedby="end-detail"
        >
          <h2 id="end-title">End this game?</h2>
          <p id="end-detail">
            Everyone will return to this lobby. No one wins, and you can’t
            resume this round.
          </p>
          <form method="dialog">
            <button className="secondary">Keep playing</button>
            <button
              className="destructive"
              disabled={busy}
              onClick={() => {
                endDialog.current?.close();
                onEnd();
              }}
            >
              End game
            </button>
          </form>
        </dialog>
      )}
      {board.status === "finished" && (
        <Results
          board={board}
          busy={busy}
          hostName={hostName}
          onLeave={() => leaveDialog.current?.showModal()}
          onReset={onReset}
          onRematch={onRematch}
        />
      )}
    </>
  );
}

function DropPile({
  destination,
  allowed,
  selectedMode,
  label,
  onChoose,
  children,
}: {
  destination: DropDestination;
  allowed: boolean;
  selectedMode: boolean;
  label: string;
  onChoose: (destination: DropDestination) => void;
  children: React.ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={allowed ? "pile-slot drop-allowed" : "pile-slot"}
      data-drop-type={destination.type}
      data-drop-index={destination.index}
    >
      {children}
      {selectedMode && allowed && (
        <button
          type="button"
          className="drop-choice"
          aria-label={"Play selected card on " + label}
          onClick={() => onChoose(destination)}
        />
      )}
    </div>
  );
}

function Results({
  onLeave,
  board,
  busy,
  hostName,
  onReset,
  onRematch,
}: {
  board: Board;
  busy: boolean;
  onLeave: () => void;
  hostName: string;
  onReset?: () => void;
  onRematch?: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    modal.current?.showModal();
  }, []);
  const won = board.viewerName === board.winnerName;
  return (
    <dialog ref={modal} className="results" aria-labelledby="result-title">
      <div className="medal" aria-hidden="true">
        <svg viewBox="0 0 100 100" fill="none">
          <path
            d="M29 21H9Q10 49 36 50M71 21H91Q90 49 64 50"
            stroke="#ffbf5e"
            strokeWidth="6"
          />
          <path
            d="M24 12H76Q76 55 54 61V73L69 80H31L46 73V61Q24 55 24 12Z"
            fill="#ffb748"
          />
          <path d="M24 12H50V61Q24 55 24 12Z" fill="#ffe393" />
          <path
            d="M50 21L54 30L64 31L56 38L58 48L50 43L42 48L44 38L36 31L46 30Z"
            fill="#fff6d6"
          />
          <rect x="26" y="80" width="48" height="8" rx="3" fill="#ffdf89" />
        </svg>
      </div>
      <strong className="over">Game over</strong>
      <h2 id="result-title">{board.winnerName} wins!</h2>
      <p>
        {won ? "You" : board.winnerName} cleared {won ? "your" : "their"} stock
        in {board.turn} {board.turn === 1 ? "turn" : "turns"}.
      </p>
      {onReset && onRematch ? (
        <>
          <button disabled={busy} onClick={onRematch}>
            Play again
          </button>
          <button className="secondary" disabled={busy} onClick={onReset}>
            Return to lobby
          </button>
          <p>Invite players or change game length in the lobby.</p>
        </>
      ) : (
        <p>Waiting for {hostName} to start a rematch or reopen the lobby.</p>
      )}
      <button className="inspect" onClick={() => modal.current?.close()}>
        View final table
      </button>
      <button className="inspect" disabled={busy} onClick={onLeave}>
        Leave table
      </button>
    </dialog>
  );
}
