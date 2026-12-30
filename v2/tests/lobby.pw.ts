import { expect, test, type Page, type WebSocketRoute } from "@playwright/test";
import { z } from "zod";

async function identify(page: Page, name: string, path = "/") {
  await page.goto(path);
  await page.getByLabel("Display name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await expect(
    page.getByLabel("Display name", { exact: true }),
  ).not.toBeVisible();
}

async function rpc(page: Page, method: string, args: unknown[] = []) {
  return page.evaluate(
    ({ method, args }) =>
      new Promise<unknown>((resolve, reject) => {
        const roomId = document
          .querySelector("[data-room]")!
          .getAttribute("data-room");
        const socket = new WebSocket(
          `${location.origin.replace("http", "ws")}/agents/game-room/${roomId}`,
        );
        const id = crypto.randomUUID();
        const timeout = setTimeout(() => {
          socket.close();
          reject(new Error("Test RPC timed out"));
        }, 5000);
        socket.onopen = () =>
          socket.send(JSON.stringify({ type: "rpc", id, method, args }));
        socket.onmessage = (event) => {
          const message = JSON.parse(event.data);
          if (message.type === "rpc" && message.id === id) {
            clearTimeout(timeout);
            socket.close();
            resolve(message);
          }
        };
        socket.onerror = () => {
          clearTimeout(timeout);
          socket.close();
          reject(new Error("Test socket failed"));
        };
      }),
    { method, args },
  );
}

test("two identities, private views, reconnects, same-seat tabs, and safe RPC retries", async ({
  browser,
}) => {
  const aliceContext = await browser.newContext();
  const bobContext = await browser.newContext();
  const alice = await aliceContext.newPage();
  const bob = await bobContext.newPage();
  const aliceFrames: string[] = [];
  const bobFrames: string[] = [];
  let replay: { route: WebSocketRoute; data: string } | undefined;
  const rpcReplies: Record<string, unknown> = {};

  await alice.routeWebSocket("**/agents/**", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (
        typeof message === "string" &&
        JSON.parse(message).method === "setStockSize"
      )
        replay = { route: server, data: message };
      server.send(message);
    });
    server.onMessage((message) => {
      if (typeof message === "string") {
        aliceFrames.push(message);
        const frame = JSON.parse(message);
        if (frame.type === "rpc") rpcReplies[frame.id] = frame;
      }
      socket.send(message);
    });
  });
  bob.on("websocket", (socket) =>
    socket.on("framereceived", (frame) =>
      bobFrames.push(String(frame.payload)),
    ),
  );
  try {
    await identify(alice, "Alice");
    await alice
      .getByRole("button", { name: "Create room", exact: true })
      .click();
    await expect(alice.locator(".lobby .code")).toBeVisible();
    await expect(alice.locator("[data-room]")).toHaveAttribute(
      "data-online",
      "true",
    );
    const path = new URL(alice.url()).pathname;
    await identify(bob, "Bob", path);
    await expect(bob.locator("[data-room]")).toHaveAttribute(
      "data-online",
      "true",
    );
    await expect(alice.locator(".players li")).toHaveCount(2);
    await expect(bob.locator(".sizes")).toHaveCount(0);
    expect(
      await rpc(bob, "setStockSize", [
        { actionId: crypto.randomUUID(), expectedRevision: 1, size: 30 },
      ]),
    ).toMatchObject({ result: { ok: false, error: { code: "NotCreator" } } });
    expect(
      await rpc(bob, "initialize", [
        "forged-room",
        { id: "forged", displayName: "Forged" },
        "forged-attempt",
      ]),
    ).toMatchObject({ success: false });
    const before = Number(
      await alice.locator("[data-room]").getAttribute("data-room-revision"),
    );
    await alice.getByRole("button", { name: "20", exact: true }).click();
    await expect(bob.locator(".waiting")).toContainText("20 stock cards");
    await expect(alice.locator("[data-room]")).toHaveAttribute(
      "data-room-revision",
      String(before + 1),
    );
    expect(replay).toBeDefined();
    const action = JSON.parse(replay!.data);
    const actionId = action.args[0].actionId;
    expect(aliceFrames.some((frame) => frame.includes(actionId))).toBe(true);
    expect(bobFrames.some((frame) => frame.includes(actionId))).toBe(false);

    // Replay a real captured SDK request, preserving the application action ID.
    const replayId = crypto.randomUUID();
    replay!.route.send(JSON.stringify({ ...action, id: replayId }));
    await expect
      .poll(() => rpcReplies[replayId])
      .toMatchObject({
        success: true,
        result: { ok: true, value: { replayed: true } },
      });
    await expect(alice.locator("[data-room]")).toHaveAttribute(
      "data-room-revision",
      String(before + 1),
    );

    // A different action from an old tab must be rejected.
    const staleId = crypto.randomUUID();
    replay!.route.send(
      JSON.stringify({
        ...action,
        id: staleId,
        args: [{ ...action.args[0], actionId: crypto.randomUUID(), size: 30 }],
      }),
    );
    await expect
      .poll(() => rpcReplies[staleId])
      .toMatchObject({
        result: { ok: false, error: { code: "StaleRevision" } },
      });

    await alice.reload();
    await expect(alice.locator("[data-room]")).toHaveAttribute(
      "data-online",
      "true",
    );
    await expect(
      alice.getByRole("button", { name: "20", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(alice.locator(".players li")).toHaveCount(2);

    const secondTab = await aliceContext.newPage();
    await secondTab.goto(path);
    await expect(secondTab.locator("[data-room]")).toHaveAttribute(
      "data-online",
      "true",
    );
    await expect(secondTab.locator(".players li")).toHaveCount(2);
    await secondTab.getByRole("button", { name: "15", exact: true }).click();
    await expect(
      alice.getByRole("button", { name: "15", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(bob.locator(".waiting")).toContainText("15 stock cards");
    await secondTab.close();

    // A real socket interruption exercises useAgent reconnect rather than page reload.
    await bobContext.setOffline(true);
    await alice.getByRole("button", { name: "5", exact: true }).click();
    await expect(
      alice.getByRole("button", { name: "5", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await bobContext.setOffline(false);
    await expect(bob.locator(".waiting")).toContainText("5 stock cards", {
      timeout: 15_000,
    });

    await alice.setViewportSize({ width: 390, height: 844 });
    await expect(alice.locator(".lobby .code")).toBeVisible();
    expect(
      await alice.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await alice.screenshot({
      path: "v2/test-results/lobby-mobile.png",
      fullPage: true,
    });
  } finally {
    await aliceContext.close();
    await bobContext.close();
  }
});

test("creation attempts are stable and cross-origin writes are rejected", async ({
  page,
}) => {
  await identify(page, "Retry tester");
  const result = await page.evaluate(async () => {
    const attemptId = crypto.randomUUID();
    const create = () =>
      fetch("/api/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ attemptId }),
      }).then((response) => response.json());
    const [first, second] = await Promise.all([create(), create()]);
    const listing = await fetch("/api/rooms").then((response) =>
      response.json(),
    );
    return { first, second, listing };
  });
  const created = z.object({
    ok: z.literal(true),
    value: z.object({ roomId: z.string() }),
  });
  expect(created.parse(result.first).value.roomId).toBe(
    created.parse(result.second).value.roomId,
  );
  expect(result.listing).toMatchObject({
    ok: true,
    value: [expect.objectContaining({ roomId: expect.any(String) })],
  });
  const rejected = await page.request.post("/api/rooms", {
    headers: { Origin: "https://other.example" },
    data: { attemptId: crypto.randomUUID() },
  });
  expect(rejected.status()).toBe(403);
});

test("clients cannot replace server state or route to another player's room", async ({
  browser,
  page,
}) => {
  await identify(page, "Creator");
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(page.locator(".lobby .code")).toBeVisible();
  await expect(page.locator("[data-room]")).toHaveAttribute(
    "data-online",
    "true",
  );
  const initial = z
    .object({ result: z.object({ revision: z.number() }) })
    .parse(await rpc(page, "getView"));
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const socket = new WebSocket(
          `${location.origin.replace("http", "ws")}/agents/game-room/${document.querySelector("[data-room]")!.getAttribute("data-room")}`,
        );
        socket.onopen = () => {
          socket.send(
            JSON.stringify({
              type: "cf_agent_state",
              state: { stockSize: 30, receipts: { stolen: true } },
            }),
          );
          socket.send(
            JSON.stringify({
              type: "rpc",
              id: "after-forged-state",
              method: "getView",
              args: [],
            }),
          );
        };
        socket.onmessage = (event) => {
          if (JSON.parse(event.data).id === "after-forged-state") {
            socket.close();
            resolve();
          }
        };
      }),
  );
  expect(await rpc(page, "getView")).toMatchObject({
    result: { stockSize: 10, revision: initial.result.revision },
  });

  const outsiderContext = await browser.newContext();
  try {
    const outsider = await outsiderContext.newPage();
    await identify(outsider, "Outsider");
    const path = await page.locator("[data-room]").getAttribute("data-room");
    const response = await outsider.request.get(`/agents/game-room/${path}`, {
      headers: { Origin: "http://127.0.0.1:8788", Upgrade: "websocket" },
    });
    expect(response.status()).toBe(403);
    const anonymous = await browser.newContext();
    try {
      expect(
        (
          await anonymous.request.get("http://127.0.0.1:8788/api/rooms")
        ).status(),
      ).toBe(401);
    } finally {
      await anonymous.close();
    }
  } finally {
    await outsiderContext.close();
  }
});

test("a lost creation response and a lost action reply are safe to retry", async ({
  page,
}) => {
  let creations = 0;
  await page.route("**/api/rooms", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    creations++;
    if (creations === 1) {
      await route.fetch(); // The server commits, but the browser never receives the response.
      await route.abort("failed");
    } else await route.continue();
  });
  let dropped = false;
  let firstRpcId = "";
  const applicationActionIds: string[] = [];
  await page.routeWebSocket("**/agents/**", (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (typeof message === "string") {
        const frame = JSON.parse(message);
        if (frame.method === "setStockSize") {
          applicationActionIds.push(frame.args[0].actionId);
          if (!firstRpcId) firstRpcId = frame.id;
        }
      }
      server.send(message);
    });
    server.onMessage((message) => {
      if (typeof message === "string") {
        const frame = JSON.parse(message);
        if (frame.type === "rpc" && frame.id === firstRpcId && !dropped) {
          dropped = true;
          return;
        }
      }
      socket.send(message);
    });
  });
  await identify(page, "Interrupted response");
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await expect(page.locator(".lobby .code")).toBeVisible();
  expect(creations).toBe(2);
  await expect(page.locator("[data-room]")).toHaveAttribute(
    "data-online",
    "true",
  );
  const roster = page.locator(".roster");
  const beforeSave = await roster.boundingBox();
  const choice = page.getByRole("button", { name: "20", exact: true });
  await choice.click();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await expect(choice).toHaveCSS("opacity", "1");
  await expect(page.getByText("Start game")).toHaveCSS("opacity", "0.45");
  expect((await roster.boundingBox())?.y).toBe(beforeSave?.y);
  await expect(page.locator(".setup")).toHaveAttribute("aria-busy", "false", {
    timeout: 10_000,
  });
  expect(dropped).toBe(true);
  expect(applicationActionIds).toHaveLength(2);
  expect(applicationActionIds[0]).toBe(applicationActionIds[1]);
  await expect(page.locator("[data-room]")).toHaveAttribute(
    "data-room-revision",
    "1",
  );
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) =>
        key.startsWith("skibov2:stock:"),
      ),
    ),
  ).toEqual([]);
});

test("one seat survives concurrent creates and blocks other tables until departure", async ({
  page,
  browser,
}) => {
  const other = await browser.newPage();
  const name = "Sky " + crypto.randomUUID().slice(0, 8);
  await identify(page, name);
  await identify(other, name);
  const links = await page.evaluate(async () =>
    Promise.all(
      [1, 2].map(async () => {
        const response = await fetch("/api/rooms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ attemptId: crypto.randomUUID() }),
        });
        return ((await response.json()) as { value: { inviteLink: string } })
          .value.inviteLink;
      }),
    ),
  );
  expect(links[0]).toBe(links[1]);
  expect(links[0]).toContain("/game/" + name.toLowerCase().replace(" ", "-"));
  await other.getByText("Create room", { exact: true }).click();
  await expect(other.locator(".lobby")).toBeVisible();
  expect(other.url()).not.toBe(links[0]);
  await page.goto("/");
  await expect(page.getByText("Create room", { exact: true })).toHaveCount(0);
  await expect(page).toHaveURL(links[0]!);
  // Nobody else is at this table, so an invite closes it without asking.
  await page.goto(other.url());
  await expect(page.locator(".notice")).toContainText(
    "Left your empty table for",
  );
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".players li")).toHaveCount(2);
  await expect(other.locator(".players li")).toHaveCount(2);
  await other.close();
});

test("an invite while seated with others asks first, and a closed table keeps your seat", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const tag = crypto.randomUUID().slice(0, 6);
  const [alice, bob, carol] = await Promise.all(
    [0, 1, 2].map(async () => (await browser.newContext()).newPage()),
  );
  await identify(alice!, "Alice " + tag);
  await alice!.getByText("Create room", { exact: true }).click();
  await expect(alice!.locator(".lobby")).toBeVisible();
  await identify(carol!, "Carol " + tag);
  await carol!.getByText("Create room", { exact: true }).click();
  await expect(carol!.locator(".lobby")).toBeVisible();
  const aliceLink = alice!.url();
  const carolLink = carol!.url();
  await identify(bob!, "Bob " + tag, aliceLink);
  await expect(alice!.locator(".players li")).toHaveCount(2);

  // Staying keeps Bob at Alice's table.
  await bob!.goto(carolLink);
  const prompt = bob!.getByRole("dialog");
  await expect(prompt).toContainText(`Join Carol ${tag}’s table instead?`);
  await expect(prompt.locator(".consequence")).toHaveCount(0);
  await prompt.getByRole("button", { name: "Stay" }).click();
  await expect(bob!).toHaveURL(aliceLink);
  await expect(bob!.locator(".players li")).toHaveCount(2);

  // Switching moves him in one step.
  await bob!.goto(carolLink);
  await bob!.getByRole("button", { name: "Switch tables" }).click();
  await expect(bob!).toHaveURL(carolLink);
  await expect(bob!.locator(".notice")).toContainText(
    `You left Alice ${tag}’s table.`,
  );
  await expect(carol!.locator(".players li")).toHaveCount(2);
  await expect(alice!.locator(".players li")).toHaveCount(1);

  // A table that can't seat Alice leaves her own table untouched.
  await carol!.getByRole("button", { name: "Start game" }).click();
  await expect(bob!.locator(".hand .card")).toHaveCount(5);
  await alice!.goto(carolLink);
  await expect(alice!.getByRole("alert")).toContainText(
    "That game has already started.",
  );
  await alice!.goto("/");
  await expect(alice!).toHaveURL(aliceLink);
  await expect(alice!.locator(".lobby")).toBeVisible();

  // Leaving mid-game is called out before it happens.
  await bob!.goto(aliceLink);
  await expect(bob!.getByRole("dialog")).toContainText(
    `Your game with Carol ${tag} will end. No one wins.`,
  );
  await bob!.getByRole("button", { name: "Switch anyway" }).click();
  await expect(bob!).toHaveURL(aliceLink);
  await expect(alice!.locator(".players li")).toHaveCount(2);
  await expect(carol!.locator(".lobby")).toBeVisible();
  for (const tab of [alice, bob, carol]) await tab!.context().close();
});

test("room code, clipboard confirmation, inline join errors and lobby-only rules", async ({
  page,
  browser,
}) => {
  const guest = await browser.newPage();
  try {
    await page.addInitScript(() => {
      const record = (value: string) => {
        document.documentElement.dataset.copied = value;
      };
      Object.defineProperty(navigator, "clipboard", {
        value: {
          write: async ([item]: ClipboardItem[]) =>
            record(await (await item!.getType("text/plain")).text()),
          writeText: async (text: string) => record(text),
        },
      });
    });
    await page.setViewportSize({ width: 320, height: 568 });
    await identify(page, "Dune");
    await page
      .getByLabel("Room code")
      .fill("missing-" + crypto.randomUUID().slice(0, 8));
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page.locator(".home [role=alert]")).toContainText(
      "Couldn’t find that table",
    );
    await expect(page).toHaveURL(/\/$/);
    await page.screenshot({ path: "v2/test-results/home-error.png" });
    await page.getByText("Create room", { exact: true }).click();
    await expect(page.getByText("Link copied")).toBeVisible();
    const url = page.url();
    await expect(page.locator("html")).toHaveAttribute("data-copied", url);
    await expect(page.locator(".code")).toHaveText(
      new URL(url).pathname.split("/").pop()!,
    );
    await page.screenshot({ path: "v2/test-results/created.png" });
    await page.getByRole("button", { name: "How to play" }).click();
    await page.getByText("Got it").click();
    await identify(guest, "Eve");
    await guest.getByLabel("Room code").fill(url);
    await guest.getByRole("button", { name: "Join", exact: true }).click();
    await expect(guest.locator(".waiting")).toBeVisible();
    await page.getByText("Start game").click();
    await expect(page.locator(".hand")).toBeVisible();
    await expect(page.getByRole("button", { name: "How to play" })).toHaveCount(
      0,
    );
    await guest.goto("/");
    await expect(guest.locator(".game-view")).toBeVisible();
    await expect(guest).toHaveURL(url);
    await page.locator(".end-game").click();
    await page.locator(".end-dialog .destructive:visible").click();
    await guest.getByText("Leave room").click();
    await expect(guest.locator(".home")).toBeVisible();
    await page.getByText("Leave room").click();
    await expect(page.locator(".home")).toBeVisible();
  } finally {
    await guest.close();
  }
});

test("each player stays online until their final tab closes, and can resume by code", async ({
  page,
  browser,
}) => {
  const context = await browser.newContext();
  const guest = await context.newPage();
  try {
    await identify(page, "Daisy");
    await page.getByText("Create room", { exact: true }).click();
    const code = await page.locator(".code").innerText();
    await identify(guest, "Miles");
    await guest.getByLabel("Room code").fill(code);
    await guest.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page.locator(".players .availability")).toHaveText("Online");
    const extra = await guest.context().newPage();
    await extra.goto("/");
    await expect(
      extra.locator('[data-room][data-online="true"]'),
    ).toBeVisible();
    await page.getByText("Start game").click();
    await expect(page.locator(".rival .availability")).toHaveText("Online");
    await extra.close();
    await expect(page.locator(".rival .availability")).toHaveText("Online");
    await guest.goto("about:blank");
    await expect(page.locator(".rival .availability")).toHaveText("Offline");
    await guest.goto("/");
    await expect(page.locator(".rival .availability")).toHaveText("Online");
    await expect(page.locator(".game-view")).toHaveAttribute(
      "data-revision",
      "0",
    );
    await guest.locator(".leave-table").click();
    await guest
      .getByRole("dialog", { name: "Leave the table?" })
      .locator(".destructive")
      .click();
    await expect(guest.locator(".home")).toBeVisible();
    await page.getByText("Leave room").click();
    await expect(page.locator(".home")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("blocked clipboard offers manual copy and leaving releases every tab", async ({
  page,
  context,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "clipboard", { value: undefined }),
  );
  await identify(page, "Juniper");
  await page.getByText("Create room", { exact: true }).click();
  await expect(page.locator(".lobby")).toBeVisible();
  await expect(page.getByText("Link copied")).toHaveCount(0);
  await page.getByLabel("Copy invite link").click();
  await expect(page.getByLabel("Invite link", { exact: true })).toHaveValue(
    page.url(),
  );
  const extra = await context.newPage();
  const joins: string[] = [];
  extra.on("request", (req) => {
    if (req.url().endsWith("/join")) joins.push(req.url());
  });
  await extra.goto("/");
  await expect(extra.locator(".lobby[data-online=true]")).toBeVisible();
  await page.getByText("Leave room").click();
  for (const tab of [extra, page])
    await expect(tab.locator(".home")).toBeVisible();
  expect(joins).toEqual([]);
  await extra.reload();
  await expect(extra.locator(".home")).toBeVisible();
});

test("edit name preserves the browser player across reloads", async ({
  page,
}) => {
  await identify(page, "Ada");
  const me = async () =>
    (await (await page.request.get("/api/me")).json()).value;
  const player = await me();
  const edit = page.getByRole("button", { name: "Edit name" });
  const input = page.getByLabel("Display name", { exact: true });
  const save = page.getByRole("button", { name: "Save name" });
  await edit.click();
  await expect(input).toHaveValue("Ada");
  await input.fill("   ");
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: "Cancel" }).click();
  await edit.click();
  await expect(input).toHaveValue("Ada");
  await expect(page.getByRole("button", { name: "Create room" })).toBeVisible();
  await input.fill("Discard");
  await input.press("Escape");
  await edit.click();
  await expect(input).toHaveValue("Ada");
  await input.fill(" Grace ");
  await save.click();
  await expect(page.getByRole("heading", { name: "Hi, Grace" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Hi, Grace" })).toBeVisible();
  expect(await me()).toEqual({ ...player, displayName: "Grace" });
});
