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
  ...Object.keys(BY_EXTENSION).map((ext) => `.${ext}`),
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/wave",
  "audio/flac",
  "audio/x-flac",
  "audio/aac",
  "audio/mp4",
  "audio/x-m4a",
  "audio/m4a",
  "audio/ogg",
  "audio/webm",
].join(",");

const ALLOWED = new Set(AUDIO_ACCEPT.split(",").filter((t) => t.includes("/")));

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
