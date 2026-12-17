import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { inspect, record, settle, shoot, watchErrors } from "./audit";

const STATE_DIR = path.join(__dirname, ".state");
const data = existsSync(path.join(STATE_DIR, "data.json"))
  ? JSON.parse(readFileSync(path.join(STATE_DIR, "data.json"), "utf8"))
  : {};
const station = data.hostname ? `/${data.hostname}` : null;

const pages: Record<"visitor" | "artist" | "host" | "owner", (string | null)[]> = {
  visitor: [
    "/",
    "/hosts",
    station,
    data.artistUsername ? `/profile/${data.artistUsername}` : null,
    data.sessionId ? `/session/${data.sessionId}` : null,
    "/login",
    "/register",
    "/forgot-password",
    "/reset-password?token=not-a-real-token",
    "/verify-email?token=not-a-real-token",
    "/privacy",
    "/terms",
    "/this-page-does-not-exist-404",
  ],
  artist: [
    "/",
    "/hosts",
    station,
    "/library",
    "/submissions",
    "/following",
    "/account",
    "/account/profile",
    "/account/security",
    "/account/settings",
    "/account/artists",
    "/host/onboarding",
  ],
  host: ["/host/studio", "/host/income", "/host/payments", "/host/recaps", station, "/account"],
  owner: ["/admin", "/admin/users", "/admin/hosts", "/admin/badges", "/admin/reports", "/admin/customization"],
};

for (const [role, urls] of Object.entries(pages)) {
  test.describe(role, () => {
    if (role !== "visitor") test.use({ storageState: path.join(STATE_DIR, `${role}.json`) });

    for (const url of urls.filter(Boolean) as string[]) {
      test(`${role} ${url}`, async ({ page }, info) => {
        const errors = watchErrors(page);
        const touch = !!info.project.use.hasTouch;
        const res = await page.goto(url);
        await settle(page);
        const name = `${role}${url.replace(/[^a-z0-9]+/gi, "-").replace(/-+$/, "")}`;
        await shoot(page, info, name);
        const top = await inspect(page, touch);
        // Then at the very bottom, where a fixed bar can hide the last buttons
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await page.waitForTimeout(400);
        const bottom = await inspect(page, touch);
        const finalUrl = new URL(page.url()).pathname;
        record(info, {
          role,
          url,
          status: res?.status() ?? null,
          landedOn: finalUrl,
          ...top,
          covered: bottom.covered,
          errors: errors.slice(0, 8),
        });
        expect(res?.status() ?? 0, "page answered").toBeLessThan(500);
      });
    }
  });
}
