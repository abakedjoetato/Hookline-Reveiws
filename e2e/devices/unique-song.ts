import { execFileSync } from "node:child_process";
import { randomInt } from "node:crypto";
import { mkdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * A fresh song file for one test. Every device signs in as the same artist,
 * and the site turns away a file that person has already uploaded, so each
 * upload needs its own file. A tone at a random pitch makes the audio itself
 * different, which works for every format (ADTS AAC can't carry tags).
 */
const ENCODERS: Record<string, string[]> = {
  mp3: ["-c:a", "libmp3lame"],
  wav: ["-c:a", "pcm_s16le"],
  flac: ["-c:a", "flac"],
  aac: ["-c:a", "aac", "-f", "adts"],
  m4a: ["-c:a", "aac"],
  ogg: ["-c:a", "libvorbis"],
  webm: ["-c:a", "libopus"],
  opus: ["-c:a", "libopus"],
};

const DIR = path.join(os.tmpdir(), "thequeue-unique-songs");

/** Makes a new song in the format of `file`'s extension and returns its path */
export function uniqueSong(file: string): string {
  const ext = file.split(".").pop()!.toLowerCase();
  const codec = ENCODERS[ext];
  if (!codec) throw new Error(`no encoder for .${ext}`);
  mkdirSync(DIR, { recursive: true });
  const hz = (200 + randomInt(0, 700_000) / 1000).toFixed(3);
  const out = path.join(DIR, `${Date.now()}-${randomInt(0, 1e9)}.${ext}`);
  execFileSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${hz}:duration=4`, ...codec, out],
    { stdio: "ignore" },
  );
  return out;
}

/** True for the song fixtures that should play once uploaded */
export function isRealSong(file: string) {
  return /^song\.|^SONG-WINDOWS\./i.test(file);
}
