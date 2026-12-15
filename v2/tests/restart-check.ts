// Real-runtime persistence check. Run with `bun run test:v2:restart`.
import { chromium } from "@playwright/test";
import { $ } from "bun";

const origin = "http://127.0.0.1:8790";
const persistence = "v2/.wrangler/restart-check";
await $`bunx wrangler d1 migrations apply DB --local --config v2/wrangler.jsonc --persist-to ${persistence} --env-file .env.types`.quiet();

async function startServer() {
  const child = Bun.spawn(
    [
      "bunx",
      "wrangler",
      "dev",
      "--config",
      "v2/wrangler.jsonc",
      "--port",
      "8790",
      "--persist-to",
      persistence,
      "--env-file",
      ".env.types",
    ],
    {
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  const log = new Response(child.stderr).text();
  for (let attempt = 0; attempt < 100; attempt++) {
    if (child.exitCode !== null) throw new Error(`Worker exited: ${await log}`);
    try {
      if ((await fetch(`${origin}/api/me`)).ok) return { child, log };
    } catch {
      /* Wait for workerd to listen. */
    }
    await Bun.sleep(100);
  }
  child.kill();
  throw new Error("Local Worker did not start");
}

let server = await startServer();
let browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(origin);
  await page
    .getByLabel("Display name", { exact: true })
    .fill("Persistence tester");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.getByRole("button", { name: "Create room", exact: true }).click();
  await page.locator('[data-online="true"]').waitFor();
  await page.getByRole("button", { name: "30", exact: true }).click();
  await page
    .getByRole("button", { name: "30", exact: true, pressed: true })
    .waitFor();
  const roomUrl = page.url();
  const guest = await browser.newPage();
  await guest.goto(roomUrl);
  await guest.getByLabel("Display name").fill("Guest");
  await guest.getByRole("button", { name: "Continue" }).click();
  await page.getByText("Start game").click();
  await page.locator(".hand .card").first().click();
  await page.locator(".discard-piles .drop-choice").first().click();
  await page.locator(".confirm").click();
  await page.locator('.game-view[data-revision="1"]').waitFor();
  const hand = await page.locator(".hand .card").allTextContents();
  const revision = await page
    .locator("[data-room]")
    .getAttribute("data-room-revision");
  const storageState = await context.storageState();
  await browser.close();
  server.child.kill("SIGINT");
  await server.child.exited;
  server = await startServer();
  browser = await chromium.launch();
  const restored = await browser.newContext({ storageState });
  const reopened = await restored.newPage();
  await reopened.goto(roomUrl);
  await reopened.locator('[data-online="true"]').waitFor();
  if ((await reopened.locator("#turn-heading strong").innerText()) !== "Guest")
    throw new Error("Turn changed");
  await reopened.locator(".last-turn").click();
  if (!(await reopened.locator(".recap").innerText()).includes("Discarded"))
    throw new Error("Lost turn recap");
  await reopened.locator(".recap button").click();
  if (
    (await reopened
      .locator("[data-room]")
      .getAttribute("data-room-revision")) !== revision
  )
    throw new Error("Revision changed during recovery");
  if ((await reopened.locator(".stock .card-count").innerText()) !== "30")
    throw new Error("Incorrect stock");
  if (
    JSON.stringify(await reopened.locator(".hand .card").allTextContents()) !==
    JSON.stringify(hand)
  )
    throw new Error("Hand changed");
  console.log(
    "PASS: identity, hand, stock size, turn and revision survive browser and Worker restart.",
  );
} finally {
  await browser.close();
  server.child.kill("SIGINT");
  await server.child.exited;
}
