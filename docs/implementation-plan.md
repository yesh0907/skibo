# Skip-Bo Implementation Plan

## Status

- Current phase — Skibo v2 multiplayer playtesting
- [x] Browser profiles can edit their display name inline from the home greeting for future tables while retaining their identity and invite handle.
- Current deployment — [skibov2](https://skibov2.yeshc.workers.dev) from `t3/switch-tables-from-invite`, using `v2/wrangler.jsonc`.
- The Phase 0–5 sections below record v1 history.

## Joining and returning to a table

- [x] Resume an existing seat directly from home without writing membership. Keep failed joins inline and support a room code or pasted invite.
- [x] Show the host handle as the room code. Confirm clipboard success, provide manual copying when blocked, and keep the rules in the lobby.
- [x] Report per-player socket presence across tabs without changing the room revision or removing disconnected players.
- [x] Opening an invite while seated elsewhere switches tables. An empty lobby of your own closes silently. Otherwise a dialog names who is affected, including mid-game forfeits. The target is checked before the old seat is released, and a stale old table asks again.

## Turn handoff and recovery

- [x] Put turn labels beside the active player, animate deals and refills with a reduced-motion option, and show the previous turn's public plays after reconnect.
- [x] Skip redundant profile and directory requests on return. Refresh on mobile resume and wait for a current server view before enabling moves.
- [x] Allow confirmed departures during play. Transfer the host, recycle the departing seat's cards, preserve turn order and return a lone player to the lobby without a winner.

## End a game early

- [x] Let the host end an active round on any turn after confirmation. Return everyone to the same lobby without a winner and preserve the invite, roster and stock size.
- [x] Check host permissions, stale game IDs and safe retries. Cover cancellation and restarting with different settings in browser tests.

## Kitchen table release

- [x] Apply the Previous typeface (DM Sans) and solid deck from the card study, with a warm neutral table, plain blue-grey backs, a fanned hand, stock count and separate build area.
- [x] Replace discard inspection with two exposed ranks beneath each top discard. Preserve confirmation, keyboard controls and touch dragging.
- [x] Check portrait and landscape bounds, including the turn indicator and next-rank labels.

## Dragging, discards and invites — 2026-12-12

- [x] Move a single card with captured pointer events. Keep it on its destination during confirmation and server acknowledgement. Preserve tap and keyboard controls.
- [x] Show buried ranks beside each discard with full pile inspection for either seat. Test fast edge drops, stack order and touch placement.
- [x] Share /game/username links and redirect legacy handles, codes and UUIDs. Remove deck totals, numbered discard labels, vibration controls, the online badge and final stock counts.
- [x] Keep the lobby layout stable during stock changes and provide visible hover feedback on final-table controls.
- [x] Compare three optional styles in [table studies](table-studies.html). Keep theme selection separate from the live interaction fixes.

## Printed deck redesign — 2026-12-12

- [x] Carry the fanned deck, locally bundled type and illustrated cards from the entry screen through the lobby, table and trophy dialog.
- [x] Give each number range a distinct shape and colour. Separate the navy build mat from the discard preview and yellow End turn action.
- [x] Check single-line card ranks and table fit across six viewport sizes in Chromium and WebKit. Cover touch dragging and prevent a fast confirmation from getting lost after a drop.

## Single table and rematches — 2026-12-12

- [x] Enforce one active seat per browser profile in D1 and resume it across tabs. Keep existing short and UUID invites usable.
- [x] Give hosts stable /@username links. Normalize names, suffix collisions, and update the invite on host transfer.
- [x] Show a game-over dialog with the winner and final counts. Allow the host to deal again immediately or reopen the lobby.
- [x] Distinguish active and waiting turns with a prominent banner and desaturated personal cards. Suppress page panning during card drags.
- [x] Refresh the lobby, table, card artwork and results with a coordinated palette and reduced-motion support.
- [x] Deploy migration 0004 and verify both immediate rematch and lobby return with live Chromium and WebKit playthroughs.

## Table and invite redesign — 2026-12-12

- [x] Unique, case-insensitive seven-character invite codes, direct code entry and support for previous UUID links.
- [x] Host-only settings and start controls at the top. Guests see the selected length. Revisions stay internal.
- [x] Show public opponent cards, hidden hand backs, build requirements and a separate discard row below the hand.
- [x] Preview discards from taps and drags. Require a separate End turn action and warn when the card can build.
- [x] Animate confirmed moves with reduced-motion support. Retry rejected vibration requests on interaction or return to a visible tab.
- [x] Exercise six-player layouts at 320×568 through 1280×720, including phone landscape, with Chromium and WebKit.

## Playable v2 — 2026-12-12

- [x] Integrate the existing pure engine with creator-only start, 2–6 participants, supply checks and stock presets.
- [x] Deliver private hands, exact server-authorized play and discard, separate room/game revisions, action receipts, and turn alerts.
- [x] Preserve the final board, return everyone to the lobby and rematch on the same link.
- [x] Support lobby departure, creator transfer, 30-day idle expiration, bounded receipts and scheduled directory repair.
- [x] Verify full games in Chromium and WebKit and active-game recovery after a local Worker restart.
- [x] Apply migration 0002 and deploy the Worker, browser assets and maintenance trigger.
- [x] Play through victory, creator transfer and a rematch on the public Worker with two isolated Chromium identities.
- [ ] Playtest larger groups and physical-device vibration. Verify scheduled cleanup after the first idle period.

## V2 evaluation — 2026-10-21

Approved boundaries: React renders server-confirmed player views; a Worker authenticates and routes; D1 stores browser identities and room-directory records; each Room DO owns its participants, creator, settings, and game. Agents SDK is under evaluation for transport and connection management. Effect v4 composes application operations. The existing pure engine is preserved.

- [x] Create branch `codex/skibov2`, preserving pre-existing local skill changes.
- [x] Isolate the new Worker, D1 migration, React lobby, and generated types under `v2/`.
- [x] Saved browser identity through an HttpOnly cookie and hashed D1 credential.
- [x] Create/join rooms and list room links; creation attempts retain the same room ID on retry.
- [x] Authenticate `useAgent` connections, send per-player views, and reject direct client state replacement.
- [x] Worked Effect example: creator-only stock size, exactly 5/10/15/20/30, synchronous transactional save plus deduplication receipt, then view delivery.
- [x] Verify two identities, private receipts, repeated/stale actions, shared-seat tabs, reconnects, and lost replies in Chromium and WebKit.
- [x] Verify a fresh local Worker process restores the cookie identity, room membership, stock choice, and revision after all browsers close.
- [x] Add lesson 0014 and an unsolved `start-game.exercise.ts` brief.
- [x] Prepare branch-specific GitHub Actions deployment workflow and pass a local deployment dry run.
- [x] Verify authenticated `cf` CLI; provision/migrate separate D1 and deploy the lobby evaluation at https://skibov2.yeshc.workers.dev. Wrangler has a separate login; its deployment received the active CLI credential only through the child-process environment.
Deployment is manual. See the [v2 README](../v2/README.md) for current commands and runtime behavior.

## Agreed v2 product behavior

- Account-free browser identity stores a display name; multiple tabs share a single seat across all rooms. No cross-browser recovery.
- Creator creates a reusable invite; clipboard failures have a visible copy fallback. Invitees choose a name only if the browser has no identity.
- Everyone joins as a lobby participant, becoming a player when the creator starts. Creator alone chooses a stock preset and starts.
- New arrivals cannot join during play; existing players can reconnect. Disconnects preserve seats and turns, with no auto-skip or forfeit.
- Game completion retains the final board, then the creator may rematch or return the room to its lobby. Participants may leave there, transferring creator controls on explicit departure. Closing the browser is not departure.
- Rooms expire after 30 days without participant visits/actions, including unfinished games.

## V1 progress history

- Progress:
  - established project goals and collaboration model
  - chose a CLI-first architecture
  - decided on one Durable Object per game
  - outlined the phased implementation plan
  - defined the first learning slice as a local HTTP-only Durable Object spike
  - chose a minimal room model: `gameId`, `status`, `players`, `turnIndex`
  - decided the Worker generates `gameId` and addresses rooms with `getByName(gameId)`
  - initially explored lazy room initialization, then replaced it with explicit creation to prevent arbitrary ids from persisting empty rooms
  - scaffolded Worker routes and shared room types around a hand-written `GameRoomDO`
  - added `wrangler.jsonc` with the `GAME_ROOM` binding and first DO migration
  - hand-wrote `GameRoomDO.getState()`, `join()`, `start()`, and `passTurn()`
  - refactored the room to hydrate from DO storage, persist valid transitions, and use `ctx.id.name` for the public `gameId`
  - added validating Bun tests around the room lifecycle and used them as part of the learning loop
  - verified the local Worker HTTP flow end to end through `wrangler dev` for `create`, `join`, `start`, `pass-turn`, and `state`
  - scaffolded a tiny Bun CLI path with `create`, `join`, `start`, `pass-turn`, and `state` commands for the local room spike
  - replaced the early class-heavy engine draft with snapshot-based `GameState`, `PlayerState`, command, and effect shapes
  - clarified the design split between canonical game state, internal engine resolution flow, visible effects, and derived available actions
  - implemented the first pure `resolveCommand(...)` loop for `playCard` and `discardCard`
  - normalized discard resolution so ending a turn advances to the next player and resolves that player's draw before returning
  - added Bun coverage for hand, discard-pile, and stock-pile play paths, game-over on empty stock pile, refill-from-deck, build-pile resolution, discard turn wraparound, and an invalid empty-build-pile play
  - hardened the engine contract around invalid discard-pile and build-pile indexes while keeping returned snapshots immutable
  - validated wild-card continuation behavior and confirmed the first command loop is a natural stopping point before broadening into more official-rule coverage
  - tightened build-pile validation so wild cards stand in for the next sequence position instead of allowing arbitrary later numeric cards
  - shifted the collaboration model from manual learning-first implementation to agent-led delivery with explicit `$teach` interludes
  - added exact legal-command calculation across hand, stock, and discard-pile sources and made it the final command-validation gate
  - derived broad available-action categories from exact legal commands instead of returning them unconditionally
  - rejected commands after game over and closed negative-index command validation gaps
  - enforced setup invariants for player rosters, official stock-pile defaults, short-game variants, and deck feasibility
  - added structural game-state validation for card values, pile shapes, hand size, build sequence, turn index, and game-over consistency
  - applied invariant checks at game creation and both sides of engine transitions
  - kept terminal snapshots canonical when a winning stock card also completes a build pile
  - modeled completed build piles as a distinct reserve instead of immediately mixing them into the draw deck
  - recycled the completed-pile reserve only when a hand draw exhausts the active deck
  - made exhausted supplies produce a partial draw instead of an engine error
  - injected the shuffle source into command resolution so recycling behavior is deterministic under test
  - added a deterministic whole-game simulator that chooses only from exact legal commands and reports winners or bounded diagnostic stops
  - exposed the simulator through a Bun CLI command for reproducible short and standard-stock engine playthroughs
  - added a playable local human-versus-bot CLI that renders canonical state and presents exact legal commands as numbered choices
  - kept terminal input, human choice, and bot policy outside the rules engine while routing every selected command through the same resolver
  - replaced placeholder Durable Object turn state with the canonical pure-engine `GameState`
  - added authoritative DO methods for starting games, reading player-specific views, and resolving player-owned commands
  - persisted resolved snapshots before updating the DO memory cache and verified rehydration through a fresh instance
  - exposed UI-ready HTTP routes for player views and exact legal commands while hiding opponent hands
  - verified create, join, start, stock play, discard turn transition, and second-player hydration through local `wrangler dev`
  - replaced player-name trust with server-issued player tokens used for private views and command authorization
  - filtered next-player draw effects so private card values cannot bypass view projection
  - required explicit room initialization so arbitrary game ids cannot create persisted Durable Objects
  - capped waiting rooms at the official six-player maximum and rejected incompatible legacy snapshots
  - served a responsive browser client and the game API from the same Worker using Cloudflare Static Assets
  - added create, join, waiting-room, short-game start, refresh, and leave flows
  - persisted each player token in per-tab session storage so two tabs can represent two players while surviving refreshes
  - rendered player-specific hands, stock piles, discard piles, shared build piles, opponent public state, and game completion
  - drove source selection and action presentation directly from the server-provided exact legal commands
  - added HTTP polling for opponent turns as the temporary update transport
  - verified a real two-browser create, join, start, card-selection flow at desktop and mobile sizes
  - caught and fixed a browser-only hand-rendering failure through the end-to-end interaction check
  - replaced the command action tray with mouse-and-touch pointer dragging onto exact legal destinations
  - derived glowing drop targets directly from server-provided legal commands instead of recreating rule predicates
  - displayed the effective sequence value on wild cards after they enter a build pile
  - rendered each opponent's public stock top as a visible card with its remaining count
  - added 10, 15, 20, and 25-card game lengths and disabled sizes that cannot fit the joined roster
  - made terminal games unmistakable with a full-screen winner or loser result overlay
  - verified drag interaction and a complete networked game through the winner state in a real browser
  - pinned the shared React 19, Tailwind v4, shadcn, Sonner, dnd-kit, Zod, Testing Library, Playwright, and React Doctor toolchain
  - established strict Zod transport schemas and inferred types for revisioned player views, API errors, mutation requests, and planned state-only WebSocket envelopes
  - documented the zero-based monotonic room revision contract without wiring revision transitions into the current Worker or Durable Object
  - added waiting, playing, finished, stale-snapshot, and stale-envelope fixtures as executable contract examples
  - scaffolded a reducer-backed React build at `/react/` while preserving the playable static client at `/`
  - configured Bun HTML bundling with the Tailwind plugin, selective new-york shadcn aliases, Wrangler custom builds and static assets, RTL/user-event, Playwright, and a warning-blocking React Doctor Prek hook
  - integrated the React client with the revisioned Worker and Durable Object HTTP contract for create, join, read, start, command, waiting-room leave, local exit, polling, and reload restoration
  - moved React player authority into game-scoped HttpOnly same-origin cookies while storing only the public game id in browser storage
  - kept temporary bearer authentication and the legacy join token response for the existing diagnostic and static clients
  - shared the revisioned leave request and response schemas across the Worker and React API client
  - verified player-safe projections in real isolated browser contexts so each player receives only their own hand and no persisted room token fields
  - added Playwright acceptance coverage for create/join/start, a legal move, reload restoration, waiting-room leave, stale and illegal command rejection, safe errors, and unchanged revisions after rejection
  - added a cookie-authenticated Worker WebSocket upgrade route that validates room ownership before forwarding the request with `stub.fetch`
  - adopted the native Durable Object Hibernation API with serialized, versioned player attachments and message, close, and error lifecycle handlers
  - broadcast a separately projected, Zod-validated `PlayerView` envelope to every authenticated connection only after durable room mutations succeed
  - kept all gameplay mutations on revisioned HTTP Worker-to-DO RPC and rejected WebSocket client messages
  - replaced the React 2.5-second polling hook with a bounded exponential reconnect controller, online/offline recovery, and an HTTP snapshot after every connection
  - retained the last valid view through transient live-update errors and exposed connection state through an accessible live status region
  - removed background polling from both browser surfaces while retaining manual HTTP refresh and temporary HTTP bearer compatibility
  - proved live private opponent updates and reconnect snapshot recovery with two isolated browser contexts through local Wrangler Chromium acceptance
  - promoted the React client from the temporary `/react/` migration path to the root product surface and redirected the old scaffold path to `/`
  - removed the duplicate legacy browser implementation while preserving its light visual system, responsive table layout, lobby controls, mouse and touch drag affordances, keyboard selection flow, and winner treatment
  - migrated active legacy tabs to the cookie-authenticated React client using only the validated public game id and deleted the obsolete browser-readable bearer token
  - restored lobby feasibility guards so games cannot start with one player and stock-size choices remain valid for the joined roster
  - extended Wrangler-backed Chromium acceptance to exercise mouse and touch drag sensors plus the narrow responsive breakpoint against the root React client instead of relying only on click selection and CSS text
  - prepared fresh Amp orbs with idempotent locked dependency and Playwright Chromium setup plus a fast no-op resume lifecycle

## Working Agreement

- This document is the source of truth for current scope and progress
- As work is completed, update this file to reflect what changed and what phase is next
- The intended workflow is: complete a small slice, update this plan, and commit code plus plan progress together

## Goals

- Build a correct, playable multiplayer Skip-Bo game quickly with agentic coding tools
- Build Skip-Bo in a way that keeps the core game rules separate from infrastructure
- Start with a CLI client so we can iterate quickly without UI overhead
- Preserve an easy path to a future web app
- Produce a concise `$teach` artifact after each completed implementation slice
- Use deeper `$teach` sessions when the user wants to explore completed work or an upcoming design

## Delivery Priorities

In order of importance:

1. Complete and verify the pure Skip-Bo rules engine
2. Integrate the engine into one authoritative Durable Object per game
3. Deliver a playable browser game over the authoritative HTTP API
4. Keep client/server and Worker/DO boundaries explicit and testable

## Focus Rule

Prefer the smallest complete, tested slice that advances the playable multiplayer loop.

## Product Direction

The next product checkpoint will be a playable browser game backed by the
networked Worker and Durable Object API.

That means:

- the backend still runs on Cloudflare
- the game still supports multiple players
- the game still updates live
- the initial browser client may poll over HTTP before WebSockets are added

The local CLI remains a useful diagnostic client, while the browser becomes the
primary product surface for gameplay iteration.

The first milestone was a thin vertical slice, not a complete polished game.

That first slice proved:

- Worker routes can create and address a game room
- one Durable Object can coordinate a single game
- a CLI client can exercise the room through HTTP commands
- state survives beyond a single request

With the engine and authoritative HTTP backend working, the current focus is a
minimal playable browser client.

## Why Durable Objects Fit

Skip-Bo is a strong fit for Durable Objects because each game needs one authoritative coordinator.

One `GameRoomDO` can own:

- the player roster
- deck and pile state
- turn order
- move validation
- live client connections
- persistence for reconnects

The key Durable Object mental model for this project is:

`one game = one single-threaded coordinator = one Durable Object`

## High-Level Architecture

We will build three connected surfaces:

1. `worker/`
   Cloudflare Worker plus Durable Object backend
2. `web/`
   Browser-based multiplayer game client
3. `cli/`
   Bun-based diagnostic and local-play client

Request flow:

1. Browser or CLI sends an HTTP request to the Worker
2. Worker resolves the correct Durable Object with `getByName(gameId)`
3. Worker calls the Durable Object
4. Durable Object updates durable state and broadcasts changes
5. Client receives player-specific views over HTTP responses or WebSockets

### Transport split

For soundness, the plan should treat these two communication modes differently:

- normal commands such as `create`, `join`, `start`, and `play move` should go through Worker HTTP routes and then into DO RPC methods
- WebSocket upgrades should be validated by the Worker and then proxied to the DO with `stub.fetch(request)`

That distinction matters because DO RPC is the preferred internal Worker-to-DO API, but WebSocket upgrade handling still naturally follows the request/response path.

## Cloudflare Stack

- Cloudflare Workers for public routes
- Cloudflare Durable Objects for per-game coordination and storage
- WebSockets for live game updates
- DO SQLite-backed storage for game persistence
- Bun for the CLI and local development tasks

Not in the first version:

- D1
- R2
- Queues
- SMS sending
- auth providers
- analytics and observability extras
- deployment automation

These can come later after the DO-based gameplay loop is solid.

## Core Design Rules

### 1. Keep the game engine pure

The game engine should know nothing about Cloudflare.

It should only do things like:

- create a game state
- validate a move
- apply a move
- determine the next turn
- detect a win condition

This gives us easier testing and a clean separation of concerns.

### 2. Keep the Durable Object thin but authoritative

The Durable Object should orchestrate:

- loading state
- checking player identity and turn ownership
- calling the pure game engine
- persisting the new state
- broadcasting updates

The DO should not contain scattered game rules if they can live in the pure engine.

### 3. Persist first, broadcast second

On each valid move, the DO should:

1. load current state if needed
2. validate the acting player
3. run the engine transition
4. write the new state to storage
5. update in-memory cache
6. broadcast the result

This will reinforce correct Durable Object usage.

## MVP Scope

The first playable version should support:

- creating a game
- joining a game by id
- storing a player nickname locally in the CLI environment
- starting a game once enough players join
- full official Skip-Bo rules
- turn-by-turn multiplayer play
- live updates to all connected clients
- reconnecting to an existing game

Before that full MVP, we should intentionally complete a smaller systems milestone:

- create a room
- join multiple players
- start a room
- pass a turn or perform a placeholder action
- observe live updates from multiple CLI clients

That systems milestone is the fastest way to learn the Durable Object shape before layering in the full game engine.

The first version should not include:

- SMS invites
- rich auth
- timers
- spectators
- chat
- matchmaking
- leaderboards

## Suggested File Layout

```txt
src/
  shared/
    game-types.ts
    moves.ts
    game-engine.ts
  worker/
    index.ts
    routes.ts
    game-room-do.ts
  cli/
    index.ts
    commands.ts
    api.ts
    render.ts
  tests/
    game-engine.test.ts
    game-room-do.test.ts
```

## API and DO Shape

### Worker routes

Initial routes:

- `POST /api/games`
  Creates a game and returns `gameId`
- `POST /api/games/:gameId/join`
  Joins a player to a game
- `POST /api/games/:gameId/start`
  Starts the game
- `GET /api/games/:gameId/state`
  Returns a reconnect snapshot
- `POST /api/games/:gameId/commands`
  Applies a move through the game engine
- `GET /api/games/:gameId/ws`
  Opens a WebSocket for live updates

Likely transport behavior:

- `POST` and `GET` routes call DO RPC methods where possible
- the WebSocket route validates the upgrade in the Worker and forwards the request to the DO `fetch()` handler

### Durable Object responsibilities

The `GameRoomDO` should handle:

- creating and hydrating durable game state
- managing connected sessions
- validating player actions
- calling the shared engine
- persisting state snapshots
- optionally appending a move log
- broadcasting updates

## Storage Strategy

For the first version, use a simple storage shape:

- one current game snapshot
- optional move log after the core loop works

This keeps the implementation easy to reason about while supporting:

- durable persistence
- rehydration after eviction
- state evolution over time

The move log is useful for debugging and learning, but it should not block the first end-to-end playable slice.

Later, we can revisit whether to keep the snapshot, rely more on event replay, or add external storage.

## Testing Strategy

The testing plan should match the runtime boundary.

- pure game engine tests should run with `bun test`
- Worker and Durable Object behavior should first be exercised through local `wrangler dev` smoke tests
- if needed, we can later add Cloudflare-specific integration testing once the basic shape is stable

This is important because the pure engine can run anywhere, but Durable Object behavior depends on the Cloudflare runtime.

## Delivery Checkpoints

Each phase should leave behind a runnable checkpoint.

1. A tiny room can be created, joined, started, and advanced through a placeholder turn action
2. That room survives multiple requests and reconnects through the Durable Object
3. The pure Skip-Bo engine correctly models official rules under `bun test`
4. The real engine is wired into the Durable Object and drives live multiplayer state
5. A browser game is playable enough for real-world friend testing

## Phase Plan

## Phase 0: Durable Object Spike

Goal: learn the Cloudflare shape before implementing the full rules engine.

Build:

- `wrangler.jsonc` with one DO binding and migration
- a minimal `GameRoomDO`
- `create`, `join`, `start`, and `passTurn` or placeholder action
- a tiny CLI path that can exercise the room end to end

## Phase 1: Core Game Engine

Goal: implement pure TypeScript Skip-Bo rules with no Cloudflare dependency.

Build:

- `GameState`
- `PlayerState`
- deck generation and shuffle
- game initialization
- legal move calculation
- `applyMove`
- win detection

## Phase 2: Real Game Durable Object

Goal: wrap one game in one authoritative Durable Object.

Build:

- `GameRoomDO`
- storage initialization and hydration
- `joinGame`
- `startGame`
- `playMove`
- `getSnapshot`

## Phase 3: Playable Web UI

Goal: make the authoritative game easy to play and iterate on in a browser.

Build:

- create and join room flow
- game-scoped HttpOnly cookie sessions with only the public game id persisted in browser storage
- waiting-room roster and start action
- revision-guarded waiting-room leave and local exit after start
- game table for build, stock, hand, and discard piles
- exact legal-command interaction
- HTTP polling for opponent turns
- isolated-context browser acceptance coverage for the integrated Worker/DO/React boundary

## Phase 4: Real-Time Transport

Goal: make multiplayer updates live.

Completed:

- cookie-authenticated WebSocket upgrade route with Worker-side ownership validation
- native Hibernation WebSocket registration and player attachment recovery in the DO
- versioned, player-specific full-view broadcasts after persisted game state changes
- bounded reconnect support with an HTTP snapshot on every connection
- no client command protocol and no background fallback polling

## Phase 5: Hardening

Goal: make the system resilient enough for real playtesting.

Build:

- longer friend-play sessions and deploy-induced disconnect testing in a non-production environment
- waiting-room seat expiry or explicit post-start forfeiture, if playtesting proves either is needed
- reconnect-frequency and repeated-socket-failure observability without private player state
- removal of temporary bearer compatibility when diagnostic clients no longer require it

## Collaboration Model

- The agent owns implementation, tests, refactors, documentation, and verification by default.
- The user sets product direction and weighs in at meaningful architecture or game-rule forks.
- Each completed implementation slice ends with a concise technical `$teach` artifact.
- Explicit `$teach` requests pause delivery for a deeper lesson grounded in the current code.

## Important Cloudflare Lesson To Reinforce

External clients cannot call Durable Object RPC methods directly.

Clients talk to the public Worker over:

- HTTP
- WebSockets

The Worker then talks to the Durable Object through internal bindings.

That same rule will apply later when this becomes a web app. The browser will still call the Worker, not the DO RPC surface directly.

For this project, a good mental shortcut is:

- HTTP commands: Worker route to DO RPC
- WebSocket connection: Worker upgrade route to DO `fetch()`

## Immediate Next Step

The root React parity slice is complete. The next concrete work remains focused Phase 5 hardening:

- exercise longer friend-play sessions and deploy-induced WebSocket disconnects in a non-production environment
- decide whether waiting-room seat expiry or explicit post-start forfeiture belongs in the product
- add observability for reconnect frequency and repeated socket failures without logging private player state
- revisit the temporary legacy bearer compatibility seam once non-React diagnostic clients no longer require it
