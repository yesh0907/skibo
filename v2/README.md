# Skibo v2

[Play on Cloudflare](https://skibov2.yeshc.workers.dev). Enter a display name, create a room and share your /game/username link. Players can enter the room code shown in the lobby or paste a /game/username invite. Creation attempts to copy the link. A check mark confirms success. Use the copy icon to try again or select the link if clipboard access is blocked. The question mark in the lobby opens the rules. Duplicate names get a short suffix. Old /@username links, room codes and /rooms/ links still work. Your profile can host or join one table at a time. Use Leave table during a round or Leave room in the lobby to switch tables. For a quick game select 5 stock cards. A second browser profile or separate device can join as a different player. Tabs in one profile share a seat. Opening the home page with the same browser cookie resumes your existing seat. A different invite never moves you out of a game automatically. When the host leaves, the next player becomes host and the code changes to their handle.

Play stock, hand or top discard cards onto shared piles from 1 through 12. S is wild. Tap a card and a highlighted destination or drag between them. Choose a discard pile below your hand to preview a discard. Select End turn to commit, or Cancel to reconsider. Escape backs out one step. Empty your stock to win. The host can choose End game in the top bar on any turn. Confirming ends the round without a winner and returns everyone to the same lobby. Choose Keep playing to cancel. After a win the host can select Play again for a fresh deal with the same settings or Return to lobby to change the stock size and invite players.

Online means at least one tab for that seat has a live socket. It does not indicate whether someone is looking at the game. Closing a tab preserves the seat.

The active opponent has a Current turn label above their name. Your turn appears above your hand as new cards arrive. Last turn lists the previous player's public plays, including stock cards, wild values and the final discard. Private draws stay hidden.

If someone leaves mid-round, their hand, stock and discards are shuffled back into the draw deck. Play passes to the next seat if the departing player was active. A lone remaining player returns to the lobby without a winner. Leaving from the results screen reopens the lobby for the remaining seats.

## Local development

From the repository root run these commands in order.

```sh
bun install --frozen-lockfile
bun run db:v2:local
bun run dev:v2
```

Open http://127.0.0.1:8788. The root Worker and its dev script still serve v1.

## Verification and deployment

```sh
bun run check
bun run check:v2
bun test
bunx playwright install chromium webkit
bun run test:v2:e2e
bun run test:v2:restart
bunx wrangler deploy --config v2/wrangler.jsonc --dry-run
```

With an authenticated Wrangler session, `bun run deploy:v2` applies pending D1 migrations and deploys only the skibov2 Worker. Run `SKIBO_LIVE_TEST=1 bun run test:v2:e2e game.pw --project chromium` to create two test identities and play a complete game on the public deployment.

## Runtime

- The Worker authenticates a browser cookie against a hashed credential in D1. Room membership is checked again inside the Agent. D1 enforces a single seat per profile. The host link follows the current host, while room codes stay with the table.
- The room stores its private snapshot in SQLite. Only server-projected views travel over the socket. The engine uses stable player IDs. Matching display names get seat numbers on the board.
- Effect operations check permissions and revisions, then save state and receipts together before broadcasting. The room revision never resets. Each game gets a fresh ID and starts at revision zero. The latest 256 receipts support replay. Older requests with stale revisions cannot reapply a move.
- Closing a browser preserves the seat and turn. Leaving transfers ownership to the earliest remaining participant. The next invitee becomes creator if the lobby emptied.
- Rooms reject access after 30 idle days. Hourly maintenance checks up to 20 directory records, repairs membership and removes expired snapshots and attempts. Pre-upgrade rooms start their idle clock at their first check or visit.
- Your discard stacks expose the two most recent buried ranks. Only the top card can be played. A discard stays on its target until you confirm or cancel. Visual turn indicators work without notification permission. There is no account recovery across browsers.
