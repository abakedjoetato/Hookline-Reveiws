import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { record, settle, shoot } from "./audit";
import { isRealSong, uniqueSong } from "./unique-song";

/**
 * Every song file, picture and link type the site takes, on every device,
 * plus files it should turn away. Each case checks the outcome and that any
 * message is shown where the person can see it. Files come from
 * make-fixtures.sh; storage is a local stand-in, never the live site.
 */
const STATE_DIR = path.join(__dirname, ".state");
const FIXTURES = path.join(__dirname, ".fixtures");
const fixture = (name: string) => path.join(FIXTURES, name);

test.use({ storageState: path.join(STATE_DIR, "artist.json") });
test.describe.configure({ timeout: 120_000 });

function report(info: TestInfo, upload: string, outcome: string, expected: string, detail?: string) {
  const ok = outcome === expected || expected.split("|").includes(outcome);
  record(info, {
    upload,
    outcome,
    expected,
    detail: detail?.slice(0, 200),
    ...(ok ? {} : { problem: `${upload}: expected ${expected}, got ${outcome}${detail ? ` (${detail.slice(0, 140)})` : ""}` }),
  });
  expect.soft(ok, `${upload}: expected ${expected}, got ${outcome} ${detail ?? ""}`).toBe(true);
}

async function openUploader(page: Page) {
  await page.goto("/library");
  await settle(page);
  await page.getByRole("button", { name: /Upload (New|Your First) Track/ }).first().click();
  const dialog = page.getByRole("dialog").last();
  await expect(dialog).toBeVisible();
  return dialog;
}

async function fillNames(dialog: Locator, title: string) {
  await dialog.getByPlaceholder("e.g. Midnight Horizon").fill(title);
  const artist = dialog.getByPlaceholder("e.g. Solar Echo");
  if ((await artist.count()) && (await artist.isVisible()) && !(await artist.inputValue())) {
    await artist.fill("Velvet Static");
  }
}

/** A track row in the library, by its title */
function row(page: Page, title: string) {
  return page.locator("div.group").filter({ hasText: title }).first();
}

// ---------------------------------------------------------------- songs

/** The type a browser reports for each song file */
function mimeFor(file: string) {
  const ext = file.split(".").pop()!.toLowerCase();
  return (
    {
      mp3: "audio/mpeg",
      wav: "audio/wav",
      flac: "audio/flac",
      aac: "audio/aac",
      m4a: "audio/mp4",
      ogg: "audio/ogg",
      webm: "audio/webm",
      opus: "audio/opus",
    }[ext] ?? "application/octet-stream"
  );
}

interface SongCase {
  file: string;
  /** Name the browser reports, when testing a renamed copy */
  as?: string;
  /** Type the browser reports ("" = none, as some Android pickers send) */
  mime?: string;
  /** ready: plays in the library. rejected: message before upload. failed: uploads, then flagged */
  expect: string;
  message?: RegExp;
}

const SONGS: SongCase[] = [
  { file: "song.mp3", expect: "ready" },
  { file: "song.wav", expect: "ready" },
  { file: "song.flac", expect: "ready" },
  { file: "song.aac", expect: "ready" },
  { file: "song.m4a", expect: "ready" },
  { file: "song.ogg", expect: "ready" },
  { file: "song.webm", expect: "ready" },
  { file: "song.opus", expect: "ready|rejected", message: /audio file|MP3, WAV/i },
  { file: "SONG-WINDOWS.MP3", expect: "ready" },
  { file: "song.mp3", as: "android-no-type.mp3", mime: "", expect: "ready" },
  { file: "song.m4a", as: "iphone-voice-memo.m4a", mime: "audio/x-m4a", expect: "ready" },
  { file: "song.wav", as: "odd-type.wav", mime: "audio/vnd.wave", expect: "ready" },
  { file: "fake-song.mp3", expect: "failed", message: /couldn't be read as a song/i },
  { file: "notes.txt", expect: "rejected", message: /isn't an audio file/i },
  { file: "video.mp4", expect: "rejected", message: /isn't an audio file/i },
  { file: "too-big.mp3", expect: "rejected", message: /75 MB/ },
];

test.describe("song uploads", () => {
  for (const c of SONGS) {
    const label = c.as ?? c.file;
    test(`song ${label}`, async ({ page }, info) => {
      test.skip(!existsSync(fixture(c.file)), `${c.file} wasn't made`);
      const dialog = await openUploader(page);
      const input = dialog.locator('input[type="file"][aria-label="Choose an audio file"]');
      // Real songs get a fresh file each time: the site turns away a file
      // this artist already uploaded, and every device shares one artist
      const source = isRealSong(c.file) ? uniqueSong(c.file) : fixture(c.file);
      if (c.as !== undefined || c.mime !== undefined || source !== fixture(c.file)) {
        await input.setInputFiles({
          name: c.as ?? c.file,
          mimeType: c.mime ?? mimeFor(c.file),
          buffer: readFileSync(source),
        });
      } else {
        await input.setInputFiles(source);
      }

      const alert = dialog.getByRole("alert");
      await page.waitForTimeout(600);
      if (await alert.isVisible().catch(() => false)) {
        const text = (await alert.innerText()).trim();
        const inView = await alert.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= window.innerHeight;
        });
        await shoot(page, info, `upload-song-${label}`, false);
        const clear = !c.message || c.message.test(text);
        report(info, `song ${label}`, "rejected", c.expect, `${text}${inView ? "" : " [message off screen]"}${clear ? "" : " [unexpected wording]"}`);
        if (c.expect.includes("rejected")) expect.soft(inView, "message should be on screen").toBe(true);
        return;
      }

      const title = `${label} ${info.project.name}`.slice(0, 80);
      await fillNames(dialog, title);
      await dialog.getByRole("button", { name: "Upload Track" }).click();
      // The dialog closes when the upload is done; a message means it failed
      const done = await Promise.race([
        dialog.waitFor({ state: "hidden", timeout: 60_000 }).then(() => "closed"),
        alert.waitFor({ state: "visible", timeout: 60_000 }).then(() => "alert"),
      ]).catch(() => "timeout");
      if (done !== "closed") {
        const text = done === "alert" ? await alert.innerText() : "upload didn't finish in 60 s";
        await shoot(page, info, `upload-song-${label}`, false);
        report(info, `song ${label}`, "upload-error", c.expect, text);
        return;
      }

      // The worker checks the file in the background; the library refreshes itself
      let state = "checking";
      let detail = "";
      for (let i = 0; i < 30 && state === "checking"; i++) {
        const text = await row(page, title).innerText().catch(() => "");
        if (/couldn't be read as a song/i.test(text)) {
          state = "failed";
          detail = text.replace(/\s+/g, " ");
        } else if (/\bFailed\b/.test(text)) {
          state = "failed";
          detail = "Failed badge with no reason";
        } else if (/\bReady\b/.test(text)) {
          state = "ready";
        } else {
          await page.waitForTimeout(2_000);
        }
      }
      if (state === "checking") {
        detail = "still checking after 60 s, without a page refresh";
        state = "stuck";
      }
      await row(page, title).scrollIntoViewIfNeeded().catch(() => {});
      await shoot(page, info, `upload-song-${label}`, false);
      report(info, `song ${label}`, state, c.expect, detail);
    });
  }
});

test.describe("song tags", () => {
  test("song tags fill the form", async ({ page }, info) => {
    test.skip(!existsSync(fixture("tagged.mp3")), "tagged.mp3 wasn't made");
    const dialog = await openUploader(page);
    await dialog.locator('input[type="file"][aria-label="Choose an audio file"]').setInputFiles(fixture("tagged.mp3"));
    const note = dialog.getByText(/from the song file/i);
    const shown = await note.waitFor({ state: "visible", timeout: 10_000 }).then(() => true).catch(() => false);
    const title = await dialog.getByPlaceholder("e.g. Midnight Horizon").inputValue();
    const artist = await dialog.getByPlaceholder("e.g. Solar Echo").inputValue().catch(() => "");
    const offered = await dialog.getByRole("button", { name: /Neon Harbor/ }).isVisible().catch(() => false);
    const cover = await dialog.locator("img").filter({ visible: true }).count();
    await shoot(page, info, "upload-song-tags", false);
    const got = [
      title === "Tagged Title" ? "title" : `title=${title}`,
      artist === "Neon Harbor" ? "artist" : offered ? "artist offered" : `artist=${artist}`,
      cover > 0 ? "cover" : "no cover",
      shown ? "note" : "no note",
    ].join(", ");
    const ok = title === "Tagged Title" && (artist === "Neon Harbor" || offered) && cover > 0 && shown;
    report(info, "song tags tagged.mp3", ok ? "filled" : "not-filled", "filled", got);
  });
});

// ---------------------------------------------------------------- pictures

interface PictureCase {
  file: string;
  /** stored: goes up as it is. converted: resized/re-saved first. rejected: message */
  expect: string;
  message?: RegExp;
}

const PICTURES: PictureCase[] = [
  { file: "pic.png", expect: "stored" },
  { file: "pic.jpg", expect: "stored" },
  { file: "pic.webp", expect: "stored" },
  { file: "pic.gif", expect: "stored" },
  { file: "pic.bmp", expect: "converted" },
  // Desktop Linux browsers may not open these two; a clear message is fine there
  { file: "pic.avif", expect: "converted|stored|rejected", message: /PNG, JPG/ },
  { file: "pic.heic", expect: "converted|rejected", message: /HEIC/ },
  { file: "big-photo.png", expect: "converted" },
  { file: "too-big.gif", expect: "rejected", message: /15 MB/ },
  { file: "logo.svg", expect: "rejected", message: /PNG, JPG, WebP or GIF/ },
  { file: "fake-picture.png", expect: "rejected", message: /isn't a picture/ },
  { file: "document.pdf", expect: "rejected", message: /PNG, JPG, WebP or GIF/ },
];

async function pickPicture(page: Page, info: TestInfo, input: Locator, box: Locator, c: PictureCase, where: string) {
  const put = page
    .waitForRequest((r) => r.method() === "PUT" && r.url().includes(":9000/"), { timeout: 45_000 })
    .then((r) => ({ kind: "put" as const, req: r }))
    .catch(() => null);
  const alert = box.getByRole("alert").first();
  const shown = alert
    .waitFor({ state: "visible", timeout: 45_000 })
    .then(() => ({ kind: "alert" as const }))
    .catch(() => null);
  await input.setInputFiles(fixture(c.file));
  const first = (await Promise.race([put, shown])) ?? (await put) ?? (await shown);
  const name = `${where} ${c.file}`;

  if (!first) {
    await shoot(page, info, `upload-${where}-${c.file}`, false);
    return report(info, name, "nothing-happened", c.expect, "no upload and no message within 45 s");
  }
  if (first.kind === "alert") {
    const text = (await alert.innerText()).trim();
    const inView = await alert.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
    });
    await shoot(page, info, `upload-${where}-${c.file}`, false);
    const clear = !c.message || c.message.test(text);
    return report(info, name, "rejected", c.expect, `${text}${inView ? "" : " [message off screen]"}${clear ? "" : " [unexpected wording]"}`);
  }
  const res = await first.req.response();
  const type = first.req.headers()["content-type"] ?? "";
  const original = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" }[c.file.split(".").pop()!];
  // Wait for the upload's own result message, if any
  await page.waitForTimeout(1_500);
  const late = (await alert.isVisible().catch(() => false)) ? await alert.innerText() : "";
  await shoot(page, info, `upload-${where}-${c.file}`, false);
  if (!res || res.status() >= 300 || late) {
    return report(info, name, "upload-error", c.expect, `storage ${res?.status() ?? "no answer"} ${late}`);
  }
  report(info, name, c.file !== "big-photo.png" && type === original ? "stored" : "converted", c.expect, `sent as ${type}`);
}

test.describe("picture uploads", () => {
  for (const c of PICTURES) {
    test(`profile picture ${c.file}`, async ({ page }, info) => {
      test.skip(!existsSync(fixture(c.file)), `${c.file} wasn't made`);
      await page.goto("/account/profile");
      await settle(page);
      const input = page.locator('input[type="file"]').first();
      await pickPicture(page, info, input, input.locator("xpath=.."), c, "profile");
    });
  }

  // Song artwork uses the small square button in each library row
  for (const c of PICTURES.filter((p) => ["pic.png", "fake-picture.png", "too-big.gif"].includes(p.file))) {
    test(`library artwork ${c.file}`, async ({ page }, info) => {
      test.skip(!existsSync(fixture(c.file)), `${c.file} wasn't made`);
      await page.goto("/library");
      await settle(page);
      const box = page.getByRole("button", { name: /(Add|Change) artwork/ }).first().locator("xpath=..");
      const input = box.locator('input[type="file"]');
      await pickPicture(page, info, input, box, c, "artwork");
    });
  }
});

// ---------------------------------------------------------------- links

const LINKS: Array<{ url: string; label: string | null }> = [
  { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", label: "YouTube" },
  { url: "https://youtu.be/dQw4w9WgXcQ", label: "YouTube" },
  { url: "https://m.youtube.com/watch?v=dQw4w9WgXcQ", label: "YouTube" },
  { url: "https://youtube.com/shorts/dQw4w9WgXcQ", label: "YouTube" },
  { url: "youtube.com/watch?v=dQw4w9WgXcQ", label: "YouTube" },
  { url: "https://music.youtube.com/watch?v=dQw4w9WgXcQ", label: "YouTube Music" },
  { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", label: "Spotify" },
  { url: "https://open.spotify.com/intl-fr/track/4uLU6hMCjMI75M1A2tKUQC?si=abc", label: "Spotify" },
  { url: "https://spotify.link/AbCdEf123", label: "Spotify" },
  { url: "https://music.apple.com/us/album/song/1440857781?i=1440857782", label: "Apple Music" },
  { url: "https://soundcloud.com/artist-name/song-name", label: "SoundCloud" },
  { url: "https://on.soundcloud.com/AbC123", label: "SoundCloud" },
  { url: "https://artist.bandcamp.com/track/song-name", label: "Bandcamp" },
  { url: "https://suno.com/song/3f2b1c4d-1234-4abc-9def-1234567890ab", label: "Suno" },
  { url: "https://www.udio.com/songs/abc123", label: "Udio" },
  { url: "https://audiomack.com/artist/song/song-name", label: "Audiomack" },
  { url: "https://www.deezer.com/track/3135556", label: "Deezer" },
  { url: "https://tidal.com/browse/track/12345678", label: "TIDAL" },
  { url: "https://music.amazon.com/tracks/B0ABCDEF12", label: "Amazon Music" },
  { url: "https://drive.google.com/file/d/1AbCdEfGh/view?usp=sharing", label: "Google Drive" },
  { url: "https://www.dropbox.com/s/abc123/song.mp3?dl=0", label: "Dropbox" },
  { url: "https://example.com/music/song.mp3", label: "Audio file" },
  { url: "https://www.tiktok.com/@someone/video/7300000000000000000", label: null },
  { url: "https://www.instagram.com/reel/AbCdEf/", label: null },
  { url: "https://example.com/my-song-page", label: null },
  { url: "not a link", label: null },
  { url: "javascript:alert(1)", label: null },
];

test.describe("song links", () => {
  for (const l of LINKS) {
    test(`link ${l.url}`, async ({ page }, info) => {
      const dialog = await openUploader(page);
      await dialog.getByRole("tab", { name: "Paste a link" }).click();
      await dialog.locator("#track-link").fill(l.url);
      const name = `link ${l.url}`;
      if (!l.label) {
        const warn = dialog.getByText("That site isn't supported yet.");
        const shown = await warn.isVisible().catch(() => false);
        const addDisabled = await dialog.getByRole("button", { name: "Add Track" }).isDisabled();
        report(info, name, shown && addDisabled ? "rejected" : "not-flagged", "rejected", shown ? "" : "no message");
        return;
      }
      const recognised = await dialog.getByText(`${l.label} link`, { exact: false }).first().isVisible().catch(() => false);
      if (!recognised) {
        await shoot(page, info, `link-${l.label}`, false);
        return report(info, name, "not-recognised", "added", await dialog.locator("#track-link").locator("xpath=../..").innerText());
      }
      const title = `${l.label} ${info.project.name} ${Date.now() % 100000}`;
      await fillNames(dialog, title);
      await dialog.getByRole("button", { name: "Add Track" }).click();
      const alert = dialog.getByRole("alert");
      const done = await Promise.race([
        dialog.waitFor({ state: "hidden", timeout: 30_000 }).then(() => "closed"),
        alert.waitFor({ state: "visible", timeout: 30_000 }).then(() => "alert"),
      ]).catch(() => "timeout");
      if (done !== "closed") {
        await shoot(page, info, `link-${l.label}`, false);
        return report(info, name, "add-error", "added", done === "alert" ? await alert.innerText() : "timed out");
      }
      const inLibrary = await row(page, title)
        .waitFor({ state: "visible", timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      report(info, name, inLibrary ? "added" : "missing-from-library", "added");
    });
  }
});
