import { execFileSync, execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, request, test, type Page } from "@playwright/test";
import { inspect, record, settle, shoot, watchErrors } from "./audit";

/**
 * The host's song player, with a real uploaded song: a click on the timeline
 * plays the moment under the pointer, and the controls sit right under the
 * artwork. The song is a variable-bitrate MP3, the kind browsers jump badly
 * in, and its pitch climbs steadily, so the sound itself says where it is.
 */
const STATE_DIR = path.join(__dirname, ".state");
const BASE = process.env.E2E_BASE_URL || "http://localhost:3000";
const data = existsSync(path.join(STATE_DIR, "data.json"))
  ? JSON.parse(readFileSync(path.join(STATE_DIR, "data.json"), "utf8"))
  : {};
const SECONDS = 100;
const START_HZ = 500;
const HZ_PER_SECOND = 30;
const CHECKLIST_CLOSE = "Hide getting started";

test.describe.configure({ timeout: 240_000 });
test.use({ storageState: path.join(STATE_DIR, "host.json") });

// Every device shares one host, whose player holds one song: take turns with it
const TURN = path.join(os.tmpdir(), "thequeue-player-turn");
test.beforeEach(async () => {
  for (let i = 0; i < 200; i++) {
    try {
      mkdirSync(TURN);
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 1_000));
    }
  }
});
test.afterEach(() => rmSync(TURN, { recursive: true, force: true }));

/** Makes the song, sends it in as the artist and loads it into the host's player */
async function loadSong(project: string) {
  const file = path.join(os.tmpdir(), `player-${project}-${Date.now()}.mp3`);
  // Quiet and busy stretches take very different bitrates; the noise is unique, so no two songs are the same file
  const seed = Date.now() % 1_000_000;
  execFileSync("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "lavfi", "-i", `aevalsrc='0.3*sin(2*PI*(${START_HZ}*t+${HZ_PER_SECOND / 2}*t*t))':s=44100:d=${SECONDS}`,
    "-f", "lavfi", "-i", `anoisesrc=d=${SECONDS}:c=white:a=0.5:r=44100:seed=${seed}`,
    "-filter_complex",
    "[1]highpass=f=9000,highpass=f=9000,volume='if(lt(mod(t,20),11),0,1)':eval=frame[n];[0][n]amix=inputs=2:normalize=0,aformat=channel_layouts=stereo",
    "-c:a", "libmp3lame", "-q:a", "2", file,
  ]);
  const body = readFileSync(file);
  const as = async (who: string) =>
    request.newContext({ baseURL: BASE, storageState: path.join(STATE_DIR, `${who}.json`) });
  const artist = await as("artist");
  const host = await as("host");
  const name = `Climbing Tone ${project}`;

  const intent = await artist.post("/api/v1/tracks/upload-url", {
    data: { songName: name, artistName: "Velvet Static", originalFilename: "tone.mp3", mimeType: "audio/mpeg", fileSize: body.length },
  });
  expect(intent.ok(), await intent.text()).toBeTruthy();
  const { uploadUrl, trackId, uploadIntentId } = await intent.json();
  expect((await artist.put(uploadUrl, { data: body, headers: { "Content-Type": "audio/mpeg" } })).ok()).toBeTruthy();
  const done = await artist.post(`/api/v1/tracks/${trackId}/upload-complete`, { data: { uploadIntentId } });
  expect(done.ok(), await done.text()).toBeTruthy();
  await expect
    .poll(async () => (await (await artist.get(`/api/v1/tracks/${trackId}`)).json()).processingState, { timeout: 40_000 })
    .toBe("READY");
  const sent = await artist.post(`/api/v1/live-sessions/${data.sessionId}/submissions`, {
    data: { sourceTrackId: trackId, noteToHost: "The chorus is the part I'm unsure about." },
    headers: { "Idempotency-Key": `player-${trackId}` },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  const queue = await (await host.get(`/api/v1/live-sessions/${data.sessionId}/host-queue`)).json();
  const entry = queue.active.find((e: { songName: string }) => e.songName === name);
  const loaded = await host.post(`/api/v1/live-sessions/${data.sessionId}/queue/entries/${entry.id}/load`, {
    data: { expectedQueueRevision: queue.queueRevision },
  });
  expect(loaded.ok(), await loaded.text()).toBeTruthy();
  await artist.dispose();
  await host.dispose();
  return name;
}

const time = (page: Page) => page.evaluate(() => document.querySelector("audio")!.currentTime);

/** Where in the song the sound coming out right now is from, against what the player says */
async function heardVersusShown(page: Page) {
  return page.evaluate(
    async ([startHz, perSecond]) => {
      const w = window as unknown as { __ear?: { ctx: AudioContext; ear: AnalyserNode } };
      const audio = document.querySelector("audio")!;
      if (!w.__ear) {
        const ctx = new AudioContext();
        const ear = ctx.createAnalyser();
        ear.fftSize = 16384;
        ear.smoothingTimeConstant = 0;
        ctx.createMediaElementSource(audio).connect(ear);
        ear.connect(ctx.destination);
        w.__ear = { ctx, ear };
      }
      const { ctx, ear } = w.__ear;
      await ctx.resume();
      await new Promise((r) => setTimeout(r, 900));
      const bins = new Float32Array(ear.frequencyBinCount);
      ear.getFloatFrequencyData(bins);
      const shown = audio.currentTime;
      const hz = ctx.sampleRate / ear.fftSize;
      let best = Math.round(400 / hz);
      for (let i = best; i * hz < 4000; i++) if (bins[i] > bins[best]) best = i;
      const heard = (best * hz - startHz) / perSecond;
      // The pitch read is the middle of the slice of sound just played
      return { shown, heard: heard + ear.fftSize / ctx.sampleRate / 2, level: bins[best] };
    },
    [START_HZ, HZ_PER_SECOND],
  );
}

test("the timeline goes where it's pressed, and the controls are under the artwork", async ({ page }, info) => {
  test.skip(!data.sessionId, "no seeded live");
  // Sound check on, and room in the free line for one more song per device
  const url = process.env.DATABASE_URL;
  const statement =
    'UPDATE host_profiles SET "soundCheckEnabled" = true; UPDATE free_line_configurations SET "maxFreeSubmissionsPerUser" = 99';
  if (url) execSync(`psql "${url}" -c ${JSON.stringify(statement)}`, { stdio: "ignore" });
  const name = await loadSong(info.project.name);
  const touch = !!info.project.use.hasTouch;
  const errors = watchErrors(page);
  // The size of an ordinary laptop, with the first-time checklist put away
  if (!touch) await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/host/studio");
  await settle(page);
  await page.getByRole("button", { name: CHECKLIST_CLOSE }).click({ timeout: 5_000 }).catch(() => {});
  const player = page.getByRole("region", { name: "Player" });
  await expect(player.getByRole("heading", { name })).toBeVisible();
  const line = player.getByRole("slider", { name: "Song position" });
  await expect(line).toBeVisible();
  const drawn = await player.getByRole("button", { name: "Close-up of the waveform" }).waitFor({ timeout: 20_000 }).then(() => true, () => false);
  await shoot(page, info, "player-loaded", false);
  const findings: Record<string, unknown> = { flow: "player", waveform: drawn };
  findings.source = await page.evaluate(() => document.querySelector("audio")!.src.split(":")[0]);

  // Artwork, then controls, then the artist's note, the markers and sound check
  const box = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!;
  const play = player.getByRole("button", { name: "Play", exact: true });
  const art = await box(player.locator("div.aspect-square").first());
  const controls = await box(play);
  const note = await box(player.getByText("Note from the artist"));
  const mark = await box(player.getByRole("button", { name: /^Mark/ }).last());
  findings.order = { artBottom: art.y + art.height, controls: controls.y, note: note.y, mark: mark.y };
  expect(art.y + art.height).toBeLessThanOrEqual(controls.y);
  expect(controls.y - (art.y + art.height)).toBeLessThan(60);
  expect(controls.y).toBeLessThan(note.y);
  expect(note.y).toBeLessThan(mark.y);

  // Press all over the timeline, from its top edge to its bottom
  if (touch) await line.scrollIntoViewIfNeeded();
  // On a laptop the whole timeline shows without scrolling
  if (!touch) {
    const shown = await line.evaluate((el) => {
      const b = el.getBoundingClientRect();
      return [b.top + 2, b.bottom - 2].every((y) => el.contains(document.elementFromPoint(b.left + b.width / 2, y)));
    });
    findings.timelineInView = shown;
    expect(shown).toBe(true);
  }
  const length = await page.evaluate(() => document.querySelector("audio")!.duration);
  const misses: number[] = [];
  for (const [x, y] of [[0.02, 0.5], [0.25, 0.05], [0.5, 0.95], [0.803, 0.5], [0.97, 0.3], [0.4, 0.5]]) {
    const b = await box(line);
    const at = { x: b.width * x, y: b.height * y };
    if (touch) await line.tap({ position: at });
    else await line.click({ position: at });
    await page.waitForTimeout(250);
    misses.push(Math.abs((await time(page)) - (Math.round(at.x) / b.width) * length));
  }
  findings.worstMissSeconds = Math.max(...misses);
  expect(Math.max(...misses)).toBeLessThan(touch ? 0.6 : 0.3);

  // While it plays, the sound has to match the time shown
  await play.click();
  const heard: { pressed: number; shown: number; heard: number }[] = [];
  for (const x of [0.7, 0.33, 0.88]) {
    const b = await box(line);
    const at = { x: b.width * x, y: b.height / 2 };
    if (touch) await line.tap({ position: at });
    else await line.click({ position: at });
    heard.push({ pressed: length * x, ...(await heardVersusShown(page)) });
  }
  findings.heard = heard;
  const playing = player.getByRole("button", { name: "Pause", exact: true });
  await shoot(page, info, "player-playing", false);
  await playing.click();

  if (!touch) {
    // Keyboard: on the timeline, and the console's own shortcuts
    await line.focus();
    const from = await time(page);
    await page.keyboard.press("ArrowLeft");
    expect(Math.abs((await time(page)) - (from - 10))).toBeLessThan(0.3);
    await page.keyboard.press("Shift+ArrowRight");
    expect(Math.abs((await time(page)) - (from - 9))).toBeLessThan(0.3);
    await page.keyboard.press("2");
    expect(Math.abs((await time(page)) - length * 0.2)).toBeLessThan(0.3);

    // A two-second loop stays inside itself
    await page.keyboard.press("l");
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("l");
    await page.keyboard.press("2");
    await page.keyboard.press("Space");
    await page.waitForTimeout(5_000);
    const inLoop = await time(page);
    findings.loop = { from: length * 0.2, at: inLoop };
    await page.mouse.move((await box(line)).x + 200, (await box(line)).y + 20);
    await shoot(page, info, "player-loop", false);
    expect(inLoop).toBeGreaterThan(length * 0.2 - 0.3);
    expect(inLoop).toBeLessThan(length * 0.2 + 2.4);
    await page.keyboard.press("Space");
  }
  const sound = player.getByRole("region", { name: "Sound check" });
  if (await sound.waitFor({ timeout: 10_000 }).then(() => true, () => false)) {
    await sound.scrollIntoViewIfNeeded();
    await shoot(page, info, "player-sound-check", false);
  }
  const look = await inspect(page, touch);
  record(info, { ...findings, overflowPx: look.overflowPx, covered: look.covered, errors });
  expect(look.overflowPx).toBeLessThanOrEqual(1);
  for (const h of heard) {
    // The sound that comes out starts where the timeline was pressed
    expect(h.heard).toBeGreaterThan(h.pressed - 0.3);
    expect(h.heard).toBeLessThan(h.pressed + 3);
    // Playwright's Safari is a Linux build whose clock runs about a second
    // ahead of its sound after any jump, in a bare audio element too, so only
    // Chrome and Edge are held to it
    if (info.project.use.browserName !== "webkit" && info.project.use.defaultBrowserType !== "webkit") {
      expect(Math.abs(h.heard - h.shown)).toBeLessThan(0.35);
    }
  }
});

/** Link songs depend on YouTube and SoundCloud answering, so this only reports */
test("link songs take the same controls", async ({ page }, info) => {
  test.skip(!data.sessionId || !/edge/.test(info.project.name), "one desktop browser is enough");
  const artist = await request.newContext({ baseURL: BASE, storageState: path.join(STATE_DIR, "artist.json") });
  const host = await request.newContext({ baseURL: BASE, storageState: path.join(STATE_DIR, "host.json") });
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [site, url] of [
    ["YouTube", "https://www.youtube.com/watch?v=M7lc1UVf-VE"],
    ["SoundCloud", "https://soundcloud.com/forss/flickermood"],
  ]) {
    const made = await artist.post("/api/v1/tracks/link", {
      data: { url, songName: `${site} song`, artistName: "Velvet Static", durationSeconds: 200 },
    });
    const track = await made.json();
    await artist.post(`/api/v1/live-sessions/${data.sessionId}/submissions`, {
      data: { sourceTrackId: track.id ?? track.track?.id },
      headers: { "Idempotency-Key": `player-${site}-${Date.now()}` },
    });
    const queue = await (await host.get(`/api/v1/live-sessions/${data.sessionId}/host-queue`)).json();
    const entry = queue.active.find((e: { songName: string }) => e.songName === `${site} song`);
    if (!entry) {
      record(info, { flow: `player, ${site}`, problem: "the song didn't get into the queue" });
      continue;
    }
    await host.post(`/api/v1/live-sessions/${data.sessionId}/queue/entries/${entry.id}/load`, {
      data: { expectedQueueRevision: queue.queueRevision },
    });
    await page.goto("/host/studio");
    await settle(page);
    await page.getByRole("button", { name: CHECKLIST_CLOSE }).click({ timeout: 3_000 }).catch(() => {});
    const player = page.getByRole("region", { name: "Player" });
    const line = player.getByRole("slider", { name: "Song position" });
    const answers = await line.waitFor({ timeout: 15_000 }).then(() => true, () => false);
    const found: Record<string, unknown> = { flow: `player, ${site}`, answers };
    if (answers) {
      await player.getByRole("button", { name: "Play", exact: true }).click();
      await page.waitForTimeout(4_000);
      found.afterPlay = await line.getAttribute("aria-valuetext");
      const b = (await line.boundingBox())!;
      await line.click({ position: { x: b.width / 2, y: b.height / 2 } });
      await page.waitForTimeout(3_000);
      found.afterJumpToMiddle = await line.getAttribute("aria-valuetext");
    }
    await shoot(page, info, `player-${site.toLowerCase()}`, false);
    record(info, found);
  }
  await artist.dispose();
  await host.dispose();
});
