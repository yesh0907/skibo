import { test, expect } from "@playwright/test";

test("six seats fit, legacy links resume, and discards safely preview", async ({
  browser,
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Display name").fill("River");
  await page.getByText("Continue").click();
  await page.getByText("Create room", { exact: true }).click();
  const id = await page.locator(".lobby").getAttribute("data-room");
  const link = page.url();
  await page.goto(link.replace("/game/", "/@"));
  await expect(page).toHaveURL(link);
  await page.goto("/rooms/" + id);
  await expect(page).toHaveURL(link);
  await expect(page.getByText(/Room revision/)).toHaveCount(0);
  const guests = await Promise.all(
    Array.from({ length: 5 }, async (_, index) => {
      const guest = await browser.newPage();
      await guest.goto(link);
      await guest.getByLabel("Display name").fill("Friend " + index);
      await guest.getByText("Continue").click();
      await expect(guest.locator(".waiting")).toBeVisible();
      await expect(guest.locator(".sizes")).toHaveCount(0);
      return guest;
    }),
  );
  await expect(page.locator(".players li")).toHaveCount(6);
  await page.getByText("Start game").click();
  await expect(page.locator(".rival")).toHaveCount(5);
  await page.bringToFront();
  await page.locator(".hand .card").first().click();
  await page.locator(".discard-piles .drop-choice").first().click();
  await expect(page.locator(".hand .card").first()).toBeHidden();
  await expect(page.locator(".preview")).toBeVisible();
  await expect(page.locator(".action-bar")).not.toContainText(/D[1-4]/);
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [390, 844],
    [667, 375],
    [844, 390],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    const issues = await page.evaluate(() => {
      const issues = [];
      if (
        document.documentElement.scrollHeight > innerHeight ||
        document.documentElement.scrollWidth > innerWidth
      )
        issues.push(
          "scroll " +
            document.documentElement.scrollWidth +
            "x" +
            document.documentElement.scrollHeight,
        );
      for (const item of document.querySelectorAll(
        "#turn-heading,.hand .card,.stock .card,.pile-slot,.build-piles small,.action-bar button,.rival:first-child .mini-stock",
      )) {
        const r = item.getBoundingClientRect();
        if (
          r.top < 0 ||
          r.left < 0 ||
          r.bottom > innerHeight + 1 ||
          r.right > innerWidth + 1
        )
          issues.push(item.className);
      }
      for (const face of document.querySelectorAll<HTMLElement>(
        ".hand .card-value,.stock .card-value",
      )) {
        const width = face.parentElement!.offsetWidth;
        const digits = document.createRange();
        digits.selectNodeContents(face);
        if (
          face.offsetWidth < width * 0.8 ||
          Math.abs(face.offsetWidth - face.offsetHeight) > 1 ||
          digits.getClientRects().length !== 1 ||
          digits.getBoundingClientRect().width >
            face.getBoundingClientRect().width + 1
        )
          issues.push("distorted rank " + face.textContent);
      }
      const hand = document.querySelector(".hand")!.getBoundingClientRect();
      if (
        hand.bottom >
        document.querySelector(".discard-zone h2")!.getBoundingClientRect().top
      )
        issues.push("hand overlap");
      return issues;
    });
    expect(issues, width + " by " + height).toEqual([]);
    if (width === 360 || width === 667)
      await page.screenshot({
        path: "v2/test-results/armed-" + width + ".png",
        animations: "disabled",
      });
  }
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.locator(".game-view")).toHaveAttribute(
    "data-revision",
    "0",
  );
  if (test.info().project.name === "chromium") {
    const source = page.locator(".hand .card").first();
    const destination = page.locator(".discard-piles .pile-slot").last();
    await page.setViewportSize({ width: 360, height: 640 });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
    const start = (await source.boundingBox())!;
    const finish = (await destination.boundingBox())!;
    const point = (t: number) => ({
      x:
        (start.x + start.width / 2) * (1 - t) +
        (finish.x + finish.width / 2) * t,
      y:
        (start.y + start.height / 2) * (1 - t) +
        (finish.y + finish.height / 2) * t,
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [point(0)],
    });
    for (let i = 1; i <= 12; i++)
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [point(i / 12)],
      });
    await expect(destination).toHaveAttribute("data-hover", "");
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(page.locator(".confirm")).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await source.hover();
    const rect = (await destination.boundingBox())!;
    await page.mouse.down();
    await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2, {
      steps: 15,
    });
    await expect(destination).toHaveAttribute("data-hover", "");
    await page.mouse.up();
    await expect(page.locator(".confirm")).toBeVisible();
    await expect(page.locator(".game-view")).toHaveAttribute(
      "data-revision",
      "0",
    );
  } else {
    await page.locator(".hand .card").first().tap();
    await page.locator(".discard-piles .drop-choice").last().tap();
    await expect(page.locator(".confirm")).toBeVisible();
  }
  await page.locator(".confirm").click();
  await expect(page.locator(".game-view")).toHaveAttribute(
    "data-revision",
    "1",
  );
  await expect(guests[0]!.locator(".mini-piles .card")).toHaveCount(1);
  await Promise.all(guests.map((g) => g.close()));
});

test("quick drops stay placed and discard stacks reveal buried ranks without a dialog", async ({
  browser,
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const guest = await browser.newPage();
  try {
    for (const [i, tab] of [page, guest].entries()) {
      await tab.goto(i ? page.url() : "/");
      await tab.getByLabel("Display name").fill(i ? "Cedar" : "Oak");
      await tab.getByText("Continue").click();
      if (!i) await tab.getByText("Create room", { exact: true }).click();
      await expect(tab.locator(".lobby")).toBeVisible();
    }
    await expect(page.getByText("Turn alerts")).toHaveCount(0);
    await expect(page.getByText("Connected")).not.toBeVisible();
    await expect(page.getByText("Start game")).toBeEnabled();
    await page.getByText("Start game").click();
    const ranks: string[] = [];
    await expect(page.locator(".your-turn")).toBeVisible();
    await page.evaluate(() => {
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (
          this.matches(".hand > div") &&
          Array.isArray(frames) &&
          frames[0]?.opacity === 0
        )
          document.body.dataset.drawn =
            this.querySelector(".card")!.getAttribute("data-value")!;
        return animate.call(this, frames, options);
      };
    });
    for (const [i, tab] of [page, guest, page].entries()) {
      const source = tab.locator(".hand .card").first();
      await expect(source).toBeEnabled();
      if (i === 2) {
        const drawn = await page
          .locator(".hand .card")
          .last()
          .getAttribute("data-value");
        await expect(page.locator("body")).toHaveAttribute(
          "data-drawn",
          drawn!,
        );
      }
      const rank = await source.getAttribute("data-value");
      if (tab === page) ranks.unshift(rank!);
      const pile = tab.locator(".discard-piles .pile-slot").first();
      const end = (await pile.boundingBox())!;
      await source.hover();
      await tab.mouse.down();
      await tab.mouse.move(end.x - 3, end.y + end.height / 2);
      await tab.mouse.up();
      await expect(source).toBeHidden();
      await expect(tab.locator(".floating")).toHaveCount(0);
      await expect(pile.locator(".preview")).toHaveAttribute(
        "data-value",
        rank!,
      );
      await tab.locator(".confirm").click();
      await expect(tab.locator(".game-view")).toHaveAttribute(
        "data-revision",
        String(i + 1),
      );
    }
    const stack = page.locator(".discard-piles .pile-slot").first();
    await expect(stack.locator(".peek")).toHaveAttribute(
      "data-value",
      ranks[1]!,
    );
    await expect(stack.locator(".card")).toHaveAttribute(
      "data-value",
      ranks[0]!,
    );
    await expect(stack.locator("button")).toHaveCount(1);
    await expect(guest.locator(".mini-piles .card").first()).toHaveAttribute(
      "data-value",
      ranks[0]!,
    );
    await stack.locator(".peek").click({ position: { x: 6, y: 4 } });
    await expect(page.getByRole("dialog")).toHaveCount(0);
  } finally {
    await guest.close();
  }
});
