import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { settle } from "./audit";

const STATE_DIR = path.join(__dirname, ".state");
const data = existsSync(path.join(STATE_DIR, "data.json"))
  ? JSON.parse(readFileSync(path.join(STATE_DIR, "data.json"), "utf8"))
  : {};
const station = `/${data.hostname}`;

const cardOn = (page: Page) =>
  page.locator(".qt-lift").filter({ has: page.locator(`a[href="${station}"]`) }).first();

/**
 * Presses the exact spot on the screen, like a finger or a mouse would, and
 * not the element itself: whatever lies on top at that spot gets the press.
 */
async function pressAt(page: Page, el: Locator, touch: boolean, at = { x: 0.5, y: 0.5 }) {
  // The spot itself goes to the middle, clear of the bars stuck to the top and bottom
  await el.evaluate((node, part) => {
    const r = node.getBoundingClientRect();
    window.scrollBy({ top: r.top + r.height * part - window.innerHeight / 2, behavior: "instant" });
  }, at.y);
  const box = await el.boundingBox();
  if (!box) throw new Error("nothing to press there");
  const x = box.x + box.width * at.x;
  const y = box.y + box.height * at.y;
  const top = await page.evaluate(([px, py]) => {
    const hit = document.elementFromPoint(px, py);
    return hit ? `<${hit.tagName.toLowerCase()} class="${hit.getAttribute("class") ?? ""}">` : "nothing";
  }, [x, y] as const);
  if (touch) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  return top;
}

const opensStation = (page: Page) =>
  page.waitForURL((url) => url.pathname === station, { timeout: 10_000 }).then(
    () => true,
    () => false,
  );

test.describe("station card", () => {
  test.beforeEach(() => test.skip(!data.hostname, "no seeded station"));

  const spots: [string, (card: Locator) => Locator, { x: number; y: number }?][] = [
    ["banner", (card) => card, { x: 0.5, y: 0.12 }],
    ["station name", (card) => card.locator("h3")],
    ["live title bars", (card) => card.locator(".qt-bars")],
    ["Submissions open chip", (card) => card.getByText("Submissions open")],
    ["bottom edge", (card) => card, { x: 0.5, y: 0.985 }],
  ];

  for (const from of ["/hosts", "/"]) {
    test(`pressing anywhere on the card on ${from} opens the station`, async ({ context }, info) => {
      for (const [name, find, at] of spots) {
        const page = await context.newPage();
        await page.goto(from);
        await settle(page);
        const top = await pressAt(page, find(cardOn(page)), !!info.project.use.hasTouch, at);
        expect.soft(await opensStation(page), `${name} opens the station (on top there: ${top})`).toBe(true);
        await page.close();
      }
    });
  }

  test("copy link and watch stream don't open the station", async ({ page, context }, info) => {
    const touch = !!info.project.use.hasTouch;
    page.on("dialog", (d) => void d.dismiss());
    await context.route(/tiktok\.com/, (route) => route.fulfill({ body: "stream" }));
    await page.goto("/hosts");
    await settle(page);

    await pressAt(page, cardOn(page).getByRole("button", { name: /^copy/i }), touch);
    await page.waitForTimeout(1500);
    expect(new URL(page.url()).pathname).toBe("/hosts");

    const popup = page.waitForEvent("popup");
    await pressAt(page, cardOn(page).locator('a[target="_blank"]'), touch);
    expect((await popup).url()).toContain("tiktok.com");
    expect(new URL(page.url()).pathname).toBe("/hosts");
  });
});

test.describe("site updates", () => {
  // A service worker would answer before the made-up version number below
  test.use({ serviceWorkers: "block" });

  test("after a site update, moving to the station list loads the new version", async ({ page }) => {
    // The site says another version is live
    await page.route("**/build-id", (route) => route.fulfill({ json: { buildId: "a-newer-version" } }));
    await page.goto("/");
    await expect(page.getByText("TheQueue was updated.")).toBeVisible();
    await page.evaluate(() => Object.assign(window, { __oldPage: true }));
    await page.locator('a[href="/hosts"]').filter({ visible: true }).first().click();
    await page.waitForURL(/\/hosts$/);
    await expect
      .poll(() => page.evaluate(() => "__oldPage" in window).catch(() => true), { timeout: 15_000 })
      .toBe(false);
  });
});
