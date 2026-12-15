import { expect, test, type Page } from "@playwright/test";
import { sourceKey } from "../../src/web/commands";
import type { RoomView } from "../shared/room";

async function seat(page: Page, name: string, url = "/") {
  await page.goto(url);
  await page.getByLabel("Display name").fill(name);
  await page.getByRole("button", { name: "Continue" }).click();
}

test("private two-player game through victory, rematch and creator transfer", async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  const guest = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  const views = new Map<Page, RoomView>();
  for (const tab of [page, guest]) {
    tab.on("websocket", (ws) =>
      ws.on("framereceived", (frame) => {
        const message = JSON.parse(String(frame.payload));
        if (message.type === "room-view") views.set(tab, message.view);
      }),
    );
  }
  await seat(page, "Amber");
  await page.getByText("Create room", { exact: true }).click();
  await expect(page.locator(".lobby .code")).toBeVisible();
  expect(decodeURIComponent(new URL(page.url()).pathname)).toMatch(
    /^\/game\/amber(-[a-f0-9]{5})?$/,
  );
  await seat(
    guest,
    "Blue",
    page.url().replace(/[^/]+$/, (code) => code.toLowerCase()),
  );
  await expect(page.locator(".players li")).toHaveCount(2);
  await page.getByRole("button", { name: "5", exact: true }).click();
  await expect(guest.locator(".waiting")).toContainText("5 stock cards");
  const start = page.getByRole("button", { name: "Start game" });
  await start.click();
  for (const tab of [page, guest]) {
    await expect(tab.locator(".hand .card")).toHaveCount(5);
    const board = views.get(tab)!.board!;
    expect(
      board.players.find((p) => p.name !== board.viewerName)!.cardsInHand,
    ).toBeNull();
    expect(board).not.toHaveProperty("deck");
    expect(board.players[0]).not.toHaveProperty("stockPile");
    expect(
      await tab.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
  await expect(guest.locator(".hand .card").first()).toBeDisabled();
  await expect(guest.locator(".hand .card").first()).toHaveCSS(
    "filter",
    "grayscale(1)",
  );
  await expect(page.locator(".hand .card").first()).toBeEnabled();
  await guest.screenshot({
    animations: "disabled",
    path: "v2/test-results/phone.png",
  });
  await page.screenshot({
    animations: "disabled",
    path: "v2/test-results/table.png",
  });
  await page.locator(".hand .card").first().click();
  await page.locator(".discard-piles .drop-choice").first().dblclick();
  await expect(page.locator(".confirm")).toBeVisible();
  await expect(page.locator(".game-view")).toHaveAttribute(
    "data-revision",
    "0",
  );
  await page.keyboard.press("Escape");
  await expect(page.locator(".confirm")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const first = views.get(page)!.board!;
  expect(views.get(guest)!.board!.legalCommands).toEqual([]);
  await guest.reload();
  await expect(guest.locator(".hand .card")).toHaveCount(5);
  await expect(guest.locator("[data-room]")).toHaveAttribute(
    "data-online",
    "true",
  );
  let dragged = false;
  for (let i = 0; i < 600; i++) {
    const tab = views.get(page)!.board!.isYourTurn ? page : guest;
    const board = views.get(tab)!.board!;
    if (board.status === "finished") break;
    const moves = board.legalCommands;
    const move =
      moves.find((m) => m.source.type === "stockPile") ??
      moves.find((m) => m.source.type === "discardPile") ??
      moves.find((m) => m.type === "playCard" && m.cardValue !== 0) ??
      moves.find((m) => m.type === "playCard") ??
      moves.find(
        (m) =>
          m.type === "discardCard" && m.discardPileIndex === board.turn % 4,
      )!;
    const dest = move.type === "playCard" ? "build" : "discard";
    const index =
      move.type === "playCard" ? move.destinationIndex : move.discardPileIndex;
    const source = tab.locator(
      '[data-source-key="' + sourceKey(move.source) + '"]',
    );
    const pile = tab.locator(
      '[data-drop-type="' + dest + '"][data-drop-index="' + index + '"]',
    );
    if (!dragged && dest === "build") {
      await expect(source).toBeEnabled();
      const r = (await pile.boundingBox())!;
      await source.hover();
      await tab.mouse.down();
      await tab.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
      await tab.mouse.up();
      await expect(tab.locator(".floating")).toHaveCount(0);
      dragged = true;
    } else {
      await source.click();
      await pile.locator(".drop-choice").click();
    }
    if (dest === "discard") {
      await expect(tab.locator(".game-view")).toHaveAttribute(
        "data-revision",
        String(i),
      );
      await tab.locator(".confirm").click();
    }
    await Promise.all(
      [page, guest].map((p) =>
        expect(p.locator(".game-view")).toHaveAttribute(
          "data-revision",
          String(i + 1),
        ),
      ),
    );
  }
  await expect(page.locator("#turn-heading")).toContainText("wins");
  await expect(guest.locator("#turn-heading")).toHaveText(
    await page.locator("#turn-heading").innerText(),
  );
  await expect(page.getByRole("dialog")).toContainText("Game over");
  await expect(guest.getByRole("dialog")).toContainText(
    views.get(page)!.board!.winnerName!,
  );
  await expect(guest.getByText("Play again")).toHaveCount(0);
  await page.screenshot({
    path: "v2/test-results/winner.png",
    animations: "disabled",
  });
  if (test.info().project.name === "webkit" || process.env.SKIBO_REMATCH) {
    await page.getByText("Play again").click();
    for (const tab of [page, guest]) {
      await expect(tab.locator(".game-view")).toHaveAttribute(
        "data-revision",
        "0",
      );
      await expect(tab.getByRole("dialog")).toHaveCount(0);
      expect(views.get(tab)!.board!.gameId).not.toBe(first.gameId);
    }
    await guest.close();
    return;
  }
  await page.getByText("Return to lobby").click();
  await expect(guest.locator(".lobby .code")).toBeVisible();
  await page.getByText("Leave room").click();
  await expect(page.getByText("Create room", { exact: true })).toBeVisible();
  await expect(guest.getByText("Start game")).toBeDisabled();
  await expect(guest).toHaveURL(/\/game\/blue/);
  await page.goto(guest.url());
  await guest.getByText("Start game").click();
  await expect(page.locator(".hand .card")).toHaveCount(5);
  expect(views.get(page)!.board!.gameId).not.toBe(first.gameId);
  await guest.close();
});

test("host can cancel or end during another player's turn and restart in the same lobby", async ({
  browser,
  page,
}) => {
  const guest = await browser.newPage();
  try {
    await page.setViewportSize({ width: 320, height: 568 });
    await seat(page, "Juniper");
    await page.getByText("Create room", { exact: true }).click();
    await expect(page.locator(".lobby")).toBeVisible();
    const url = page.url();
    await seat(guest, "Ash", url);
    const start = page.getByRole("button", { name: "Start game" });
    await start.click();
    const end = page.getByRole("button", { name: "End game", exact: true });
    await expect(guest.locator(".hand .card")).toHaveCount(5);
    await expect(guest.getByRole("button", { name: "End game" })).toHaveCount(
      0,
    );
    await end.click();
    const dialog = page.getByRole("dialog", { name: "End this game?" });
    await expect(dialog).toBeVisible();
    await dialog.getByText("Keep playing").click();
    await expect(page.locator(".game-view")).toHaveAttribute(
      "data-revision",
      "0",
    );
    await page.locator(".hand .card").first().click();
    await page.locator(".discard-piles .drop-choice").first().click();
    await page.locator(".confirm").click();
    await expect(guest.locator("#turn-heading")).toHaveText("Your turn");
    await end.click();
    await dialog.getByText("End game", { exact: true }).click();
    for (const tab of [page, guest]) {
      await expect(tab.locator(".players li")).toHaveCount(2);
      await expect(tab.getByText(/No winner was declared/)).toBeVisible();
      await expect(tab).toHaveURL(url);
    }
    await page.getByRole("button", { name: "5", exact: true }).click();
    await expect(guest.locator(".waiting")).toContainText("5 stock cards");
    await start.click();
    for (const tab of [page, guest])
      await expect(tab.locator(".game-view")).toHaveAttribute(
        "data-revision",
        "0",
      );
    await end.click();
    await dialog.getByText("End game", { exact: true }).click();
    await expect(guest.locator(".lobby")).toBeVisible();
    await guest.getByText("Leave room").click();
    await expect(page.locator(".players li")).toHaveCount(1);
    await page.getByText("Leave room").click();
    await expect(page.getByText("Create room", { exact: true })).toBeVisible();
  } finally {
    await guest.close();
  }
});

test("turn recap, host departure and last seat returning to lobby", async ({
  page,
  browser,
}) => {
  const second = await browser.newPage({
    viewport: { width: 320, height: 568 },
  });
  const third = await browser.newPage();
  try {
    await seat(page, "Dawn");
    await page.getByText("Create room", { exact: true }).click();
    await expect(page.locator(".lobby")).toBeVisible();
    await seat(second, "Lake", page.url());
    await expect(page.locator(".players li")).toHaveCount(2);
    await seat(third, "Sky", page.url());
    await expect(page.locator(".players li")).toHaveCount(3);
    await page.getByText("Start game").click();
    await expect(second.locator(".current-turn")).toHaveText("Current turn");
    await expect(second.locator("#turn-heading strong")).toHaveText("Dawn");
    await page.locator(".hand .card").first().click();
    await page.locator(".discard-piles .drop-choice").first().click();
    await page.locator(".confirm").click();
    await expect(second.locator(".your-turn")).toBeVisible();
    const requests: string[] = [];
    second.on("request", (req) => requests.push(new URL(req.url()).pathname));
    await second.reload();
    await second.getByText("Last turn", { exact: true }).click();
    expect(requests).not.toContain("/api/me");
    await expect(second.locator(".recap")).toContainText("Dawn");
    await expect(second.locator(".recap")).toContainText("Discarded");
    await second.locator(".recap button").click();
    await page.locator(".leave-table").click();
    await page.getByText("Stay", { exact: true }).click();
    await expect(page.locator(".game-view")).toBeVisible();
    for (const tab of [page, second]) {
      await tab.locator(".leave-table").click();
      await tab
        .getByRole("dialog", { name: "Leave the table?" })
        .getByText("Leave table", { exact: true })
        .click();
      await expect(tab.getByText("Create room", { exact: true })).toBeVisible();
      if (tab === page) {
        await expect(second.locator(".end-game")).toBeVisible();
        await expect(second.locator(".your-turn")).toBeVisible();
        await expect(second).toHaveURL(/\/game\/lake/);
        await expect(third.locator(".rival")).toHaveCount(1);
      }
    }
    await expect(third.locator(".lobby")).toContainText(
      "The other player left",
    );
    await expect(third.getByText("Start game")).toBeDisabled();
    await expect(third).toHaveURL(/\/game\/sky/);
    await third.getByText("Leave room").click();
    await expect(third.getByText("Create room", { exact: true })).toBeVisible();
  } finally {
    await second.close();
    await third.close();
  }
});
