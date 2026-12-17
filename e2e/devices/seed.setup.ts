import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, request, test, type APIRequestContext } from "@playwright/test";

/**
 * Builds a realistic site for the device audit: a host who is live with a
 * schedule and an event, an artist with songs in that host's queue, and the
 * owner. Saves each one's signed-in browser state for the page checks.
 */
export const STATE_DIR = path.join(__dirname, ".state");
const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const PASSWORD = "Str0ng!Pass-devices";

function sql(statement: string) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is needed to mark test accounts verified");
  execSync(`psql "${url}" -v ON_ERROR_STOP=1 -c ${JSON.stringify(statement)}`, { stdio: "inherit" });
}

async function call(ctx: APIRequestContext, method: string, url: string, data?: unknown, headers?: Record<string, string>) {
  const res = await ctx.fetch(`/api/v1${url}`, { method, data, headers });
  const text = await res.text();
  console.log(`[seed] ${method} ${url} -> ${res.status()} ${text.slice(0, 300)}`);
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { ok: res.ok(), status: res.status(), json };
}

async function signUp(username: string, displayName: string) {
  const ctx = await request.newContext({ baseURL: BASE });
  await call(ctx, "POST", "/auth/register", {
    email: `${username}@example.com`,
    username,
    displayName,
    password: PASSWORD,
    passwordConfirmation: PASSWORD,
    acceptTerms: true,
  });
  return ctx;
}

async function signIn(identifier: string, password: string) {
  const ctx = await request.newContext({ baseURL: BASE });
  const res = await call(ctx, "POST", "/auth/login", { email: identifier, password });
  expect(res.ok, `sign in as ${identifier}`).toBeTruthy();
  return ctx;
}

test("seed a live host, an artist and the owner", async () => {
  test.setTimeout(180_000);
  mkdirSync(STATE_DIR, { recursive: true });
  const stamp = Date.now().toString(36).slice(-5);
  const hostUser = `host_${stamp}`;
  const artistUser = `artist_${stamp}`;

  (await signUp(hostUser, "Neon Nights")).dispose();
  (await signUp(artistUser, "Velvet Static")).dispose();
  sql(
    `UPDATE users SET "emailVerified" = true, "accountStatus" = 'ACTIVE' WHERE username IN ('${hostUser}', '${artistUser}')`,
  );

  const owner = await signIn(process.env.ADMIN_BOOTSTRAP_EMAIL || "owner@example.com", process.env.ADMIN_BOOTSTRAP_PASSWORD || "Change-Me-Owner-123");
  const host = await signIn(hostUser, PASSWORD);
  const artist = await signIn(artistUser, PASSWORD);

  // Host: apply, connect payouts (dev bypass), get approved
  await call(host, "POST", "/host/apply", {
    publicHostName: "Neon Nights Radio",
    primaryStreamingPlatform: "TIKTOK",
    primaryStreamingProfileUrl: "https://www.tiktok.com/@neonnights",
    country: "CA",
    biography: "Late night indie and electronic reviews.",
    acceptHostTerms: true,
  });
  await call(host, "POST", "/host/stripe/connect");
  await call(host, "POST", "/host/stripe/status");
  const apps = await call(owner, "GET", "/admin/host-applications");
  const list: any[] = Array.isArray(apps.json) ? apps.json : apps.json?.items ?? apps.json?.applications ?? apps.json?.data ?? [];
  for (const app of list) {
    if (String(JSON.stringify(app)).includes("Neon Nights Radio")) {
      await call(owner, "POST", `/admin/host-applications/${app.id}/approve`, {});
    }
  }
  const station = await call(host, "GET", "/host/station");
  expect(station.ok, "host has an approved station").toBeTruthy();

  await call(host, "PATCH", "/host/station", {
    description: "Send your best new music. I play everything on stream and give honest feedback.",
    discordUrl: "https://discord.gg/example",
  });

  // A weekly show and a one-off event two weeks out
  const event = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);
  await call(host, "PUT", "/host/station/schedule", {
    timeZone: "America/Halifax",
    slots: [
      { dayOfWeek: 5, startMinute: 20 * 60, durationMinutes: 180, title: "Friday Night Reviews" },
      { dayOfWeek: 0, date: event, startMinute: 19 * 60, durationMinutes: 120, title: "New Year Showcase", description: "Top songs of the year, live." },
    ],
  });

  const live = await call(host, "POST", "/host/go-live", {
    liveTitle: "Friday Night Reviews",
    primaryStreamingPlatform: "TIKTOK",
    streamUrl: "https://www.tiktok.com/@neonnights/live",
    submissionsOpen: true,
    freeLineOpen: true,
    paidSubmissionsOpen: true,
  });
  const refreshed = await call(host, "GET", "/host/station");
  const sessionId: string | null =
    refreshed.json?.currentSessionId ?? live.json?.id ?? live.json?.liveSession?.id ?? live.json?.session?.id ?? null;

  // Artist: songs in the library and in the host's queue
  const songs = [
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "Midnight Signal (Extended Radio Edit With A Really Long Name)", "Velvet Static"],
    ["https://soundcloud.com/example/glass-hearts", "Glass Hearts", "Velvet Static"],
    ["https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "Low Tide", "Velvet Static feat. Somebody"],
  ];
  const trackIds: string[] = [];
  for (const [url, songName, artistName] of songs) {
    const t = await call(artist, "POST", "/tracks/link", { url, songName, artistName, durationSeconds: 200 });
    const id = t.json?.id ?? t.json?.track?.id;
    if (id) trackIds.push(id);
  }
  if (sessionId) {
    for (const trackId of trackIds.slice(0, 2)) {
      await call(artist, "POST", `/live-sessions/${sessionId}/submissions`, { sourceTrackId: trackId, noteToHost: "Thanks for listening!" }, { "Idempotency-Key": `seed-${trackId}` });
    }
    await call(host, "POST", `/live-sessions/${sessionId}/queue/play-next`, {});
  }

  const data = {
    hostname: refreshed.json?.slug ?? station.json?.slug,
    sessionId,
    artistUsername: artistUser,
    hostUsername: hostUser,
  };
  console.log("[seed] data", JSON.stringify(data));
  writeFileSync(path.join(STATE_DIR, "data.json"), JSON.stringify(data, null, 2));

  for (const [name, ctx] of [["owner", owner], ["host", host], ["artist", artist]] as const) {
    await ctx.storageState({ path: path.join(STATE_DIR, `${name}.json`) });
    await ctx.dispose();
  }
});
