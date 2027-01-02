import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { inspect, record, settle, shoot, watchErrors } from "./audit";
import { uniqueSong } from "./unique-song";

const STATE_DIR = path.join(__dirname, ".state");
const data = existsSync(path.join(STATE_DIR, "data.json"))
  ? JSON.parse(readFileSync(path.join(STATE_DIR, "data.json"), "utf8"))
  : {};

/** Does an open dialog fit on screen, and can its last button be reached? */
async function dialogFit(page: Page) {
  return page.evaluate(() => {
    const d = Array.from(document.querySelectorAll("[role=dialog]")).pop() as HTMLElement | undefined;
    if (!d) return { open: false };
    const panel = (Array.from(d.querySelectorAll("*")) as HTMLElement[]).find((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 200 && r.height > 120 && getComputedStyle(el).position !== "fixed";
    }) ?? d;
    const r = panel.getBoundingClientRect();
    const buttons = Array.from(d.querySelectorAll("button")).filter((b) => b.getBoundingClientRect().width > 0);
    const last = buttons[buttons.length - 1];
    let lastReachable = true;
    if (last) {
      last.scrollIntoView({ block: "center" });
      const lr = last.getBoundingClientRect();
      // Disabled buttons ignore the pointer; check where they sit, not whether they react
      const before = last.style.pointerEvents;
      last.style.pointerEvents = "auto";
      const hit = document.elementFromPoint(lr.left + lr.width / 2, lr.top + lr.height / 2);
      last.style.pointerEvents = before;
      lastReachable = !!hit && (last === hit || last.contains(hit));
    }
    return {
      open: true,
      width: Math.round(r.width),
      left: Math.round(r.left),
      right: Math.round(r.right),
      viewport: window.innerWidth,
      fitsWidth: r.left >= -1 && r.right <= window.innerWidth + 1,
      lastButton: last ? (last.innerText || last.getAttribute("aria-label") || "").trim().slice(0, 30) : null,
      lastReachable,
    };
  });
}

test.describe("artist on a live station", () => {
  test.use({ storageState: path.join(STATE_DIR, "artist.json") });

  test("submit and tip dialogs fit the screen", async ({ page }, info) => {
    test.skip(!data.hostname, "no seeded station");
    const errors = watchErrors(page);
    await page.goto(`/${data.hostname}`);
    await settle(page);

    const submit = page.getByRole("button", { name: /submit/i }).filter({ visible: true }).first();
    const hasSubmit = await submit.isVisible().catch(() => false);
    let submitDialog: unknown = "no visible Submit button";
    if (hasSubmit) {
      await submit.click();
      await page.waitForTimeout(800);
      await shoot(page, info, "flow-submit-dialog", false);
      submitDialog = await dialogFit(page);
      const inside = await inspect(page, !!info.project.use.hasTouch);
      record(info, { flow: "submit dialog", dialog: submitDialog, smallInputs: inside.smallInputs, overflowPx: inside.overflowPx });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(300);
      if (await page.locator("[role=dialog]").count()) {
        await page.getByRole("button", { name: /close|cancel/i }).first().click({ timeout: 3_000 }).catch(() => {});
      }
    } else {
      record(info, { flow: "submit dialog", problem: submitDialog });
    }

    await page.goto(`/${data.hostname}`);
    await settle(page);
    const tip = page.getByRole("button", { name: /tip/i }).filter({ visible: true }).first();
    if (await tip.isVisible().catch(() => false)) {
      await tip.click();
      await page.waitForTimeout(800);
      await shoot(page, info, "flow-tip-dialog", false);
      record(info, { flow: "tip dialog", dialog: await dialogFit(page) });
    } else {
      record(info, { flow: "tip dialog", problem: "no visible Tip button" });
    }
    record(info, { flow: "station dialogs errors", errors });
    expect(hasSubmit, "station page shows a Submit button").toBeTruthy();
  });

  test("a song uploaded in the Submit window is sent once it's ready", async ({ page }, info) => {
    test.skip(!data.hostname, "no seeded station");
    test.setTimeout(150_000);
    // A fresh file: the site turns away a file this artist already uploaded
    const song = uniqueSong("song.mp3");
    await page.goto(`/${data.hostname}`);
    await settle(page);
    const submit = page.getByRole("button", { name: /submit/i }).filter({ visible: true }).first();
    test.skip(!(await submit.isVisible().catch(() => false)), "no visible Submit button");
    await submit.click();
    const dialog = page.getByRole("dialog").last();
    await dialog.getByRole("button", { name: /Upload New Track|Upload Audio Now/ }).first().click();
    await dialog.locator('input[type="file"][aria-label="Choose an audio file"]').setInputFiles(song);
    await dialog.getByPlaceholder("e.g. Midnight Horizon").fill(`Picked for me ${info.project.name}`.slice(0, 80));
    await dialog.getByRole("button", { name: "Upload and Submit" }).click();
    // Once checked, the song goes to the free line, or to the line picker
    // with it chosen when only paid lines are open
    const sent = dialog.getByRole("heading", { name: /You're (#\d+ in line|in line|up next|on air)/ });
    const picker = dialog.getByRole("button", { name: /Proceed to Payment|Pay .* to move it up|Pay .* for/ });
    const alert = dialog.getByRole("alert");
    const outcome = await Promise.race([
      sent.waitFor({ state: "visible", timeout: 100_000 }).then(() => "sent"),
      picker.first().waitFor({ state: "visible", timeout: 100_000 }).then(() => "line picker"),
      alert.first().waitFor({ state: "visible", timeout: 100_000 }).then(() => "message"),
    ]).catch(() => "nothing");
    const message = outcome === "message" ? await alert.first().innerText() : "";
    // A limit message (one free song per live, line full) still means the song was handled
    const ok = outcome === "sent" || outcome === "line picker" || /limit|already|full|closed/i.test(message);
    await shoot(page, info, "flow-submit-upload", false);
    record(info, {
      flow: "upload in submit window",
      outcome,
      ...(ok ? {} : { problem: `new song wasn't sent${message ? `: ${message.slice(0, 140)}` : ` (${outcome})`}` }),
    });
    expect.soft(ok, "the new song should be sent once it's ready").toBe(true);
  });

  test("phone menus: tab bar, search and account menu", async ({ page }, info) => {
    test.skip(!info.project.use.isMobile, "phones only");
    const errors = watchErrors(page);
    await page.goto("/");
    await settle(page);
    const results: Record<string, string> = {};
    for (const label of ["Live", "Library", "Submissions", "Account", "Home"]) {
      const tab = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: label, exact: true });
      if (!(await tab.isVisible().catch(() => false))) {
        results[label] = "tab not visible";
        continue;
      }
      await tab.click();
      await page.waitForTimeout(1200);
      results[label] = new URL(page.url()).pathname;
    }
    await page.getByRole("button", { name: "Search people" }).click().catch(() => (results.search = "no search button"));
    await page.waitForTimeout(500);
    await shoot(page, info, "flow-search-open", false);
    await page.locator("#user-menu-button").click().catch(() => (results.userMenu = "no account button"));
    await page.waitForTimeout(500);
    await shoot(page, info, "flow-user-menu", false);
    const menu = await page.evaluate(() => {
      const m = document.getElementById("user-menu-dropdown");
      if (!m) return "not open";
      const r = m.getBoundingClientRect();
      return `left=${Math.round(r.left)} right=${Math.round(r.right)} bottom=${Math.round(r.bottom)} vw=${innerWidth} vh=${innerHeight}`;
    });
    record(info, { flow: "phone menus", tabs: results, userMenu: menu, errors });
  });
});

test.describe("host console", () => {
  test.use({ storageState: path.join(STATE_DIR, "host.json") });

  test("console, schedule and settings open and fit", async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto("/host/studio");
    await settle(page);
    await shoot(page, info, "flow-console", false);
    const out: Record<string, unknown> = {};
    for (const name of [/^schedule$/i, /settings/i]) {
      const btn = page.getByRole("button", { name }).filter({ visible: true }).first();
      if (!(await btn.isVisible().catch(() => false))) {
        out[String(name)] = "button not visible";
        continue;
      }
      await btn.click();
      await page.waitForTimeout(900);
      await shoot(page, info, `flow-console-${String(name).replace(/\W+/g, "")}`, false);
      out[String(name)] = await dialogFit(page);
      const inside = await inspect(page, !!info.project.use.hasTouch);
      out[`${String(name)} inputs`] = inside.smallInputs;
      await page.keyboard.press("Escape");
      await page.goto("/host/studio");
      await settle(page);
    }
    record(info, { flow: "host console", ...out, errors });
  });
});

test.describe("visitor", () => {
  test("sign-in form keeps working with the phone keyboard", async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto("/login");
    await settle(page);
    await page.locator("#login-identifier").fill("nobody");
    await page.locator("#login-password").fill("wrong-password-123");
    await page.locator("#login-submit-button").click();
    await page.waitForTimeout(1500);
    await shoot(page, info, "flow-login-error", false);
    const message = await page.locator("form [role=alert]").first().innerText().catch(() => "");
    record(info, { flow: "wrong password", message: message.slice(0, 120), errors });
    expect(message.length, "a wrong password shows a message").toBeGreaterThan(0);
  });
});
