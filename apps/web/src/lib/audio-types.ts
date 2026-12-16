/**
 * Audio files we take. The picker lists exact types (not "audio/*") because an
 * iPhone treats "audio/*" as a media request and opens the photo and video
 * library instead of Files.
 */
const BY_EXTENSION: Record<string, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  flac: "audio/flac",
  aac: "audio/aac",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  webm: "audio/webm",
};

export const AUDIO_ACCEPT = [
  // Audio-only types. Left out on purpose: "audio/mp4" and WebM, which an
  // iPhone also matches to video files, so videos showed up in the picker.
  // M4A files are still covered by ".m4a" and "audio/x-m4a".
  ".mp3",
  ".wav",
  ".flac",
  ".aac",
  ".m4a",
  ".ogg",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/flac",
  "audio/x-flac",
  "audio/aac",
  "audio/x-m4a",
  "audio/m4a",
  "audio/ogg",
].join(",");

const ALLOWED = new Set([...AUDIO_ACCEPT.split(",").filter((t) => t.includes("/")), "audio/mp4", "audio/webm"]);

function extensionOf(name: string): string {
  return (name.split(".").pop() || "").toLowerCase();
}

export function isAudioFile(file: File): boolean {
  return ALLOWED.has(file.type.toLowerCase()) || extensionOf(file.name) in BY_EXTENSION;
}

/**
 * The file's real audio type. Phones sometimes send no type, or one we don't
 * list (e.g. "audio/vnd.wave"); then the file name decides it.
 */
export function audioMimeFor(file: File): string {
  const type = file.type.toLowerCase();
  if (ALLOWED.has(type)) return type;
  return BY_EXTENSION[extensionOf(file.name)] ?? "audio/mpeg";
}
