/**
 * Small, browser-free helpers for file uploads and the "add to home screen"
 * flow. They live here (not in the web app) so they can be unit tested.
 */

/** Picture types the API stores, with the extension that identifies each */
const IMAGE_TYPE_BY_EXTENSION: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jfif: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  avif: "image/avif",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
};

/** Non-standard names some phones and computers give common picture types */
const IMAGE_TYPE_ALIASES: Record<string, string> = {
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/x-png": "image/png",
  "image/heic-sequence": "image/heic",
  "image/heif-sequence": "image/heif",
  "image/vnd.microsoft.icon": "image/x-icon",
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/**
 * The real type of a picked picture. Some Android pickers send no type at all
 * (files from Google Drive or a file manager) or "image/jpg"; then the name
 * decides it. Returns "" when it can't tell.
 */
export function normalizeImageType(type: string | null | undefined, name: string | null | undefined): string {
  const t = (type || "").trim().toLowerCase();
  const aliased = IMAGE_TYPE_ALIASES[t] ?? t;
  if (aliased.startsWith("image/") && aliased !== "image/*") return aliased;
  return IMAGE_TYPE_BY_EXTENSION[extensionOf(name || "")] ?? "";
}

/**
 * Width and height that fit inside a square of `maxEdge`, keeping the shape.
 * Never makes a picture bigger.
 */
export function scaleToFit(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= maxEdge) return { width: Math.round(width), height: Math.round(height) };
  const ratio = maxEdge / longest;
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}

/**
 * The name of the app whose built-in browser is showing the site, or null for
 * a normal browser. These browsers often can't pick files properly and never
 * offer "Add to Home Screen", so the site tells people to open a real browser.
 */
export function inAppBrowserName(userAgent: string | null | undefined): string | null {
  const ua = userAgent || "";
  if (!ua) return null;
  const checks: Array<[RegExp, string]> = [
    [/musical_ly|BytedanceWebview|TikTok|\btrill_/i, "TikTok"],
    [/Instagram/i, "Instagram"],
    [/FBAN\/Messenger|MessengerForiOS|Orca-Android|\bFB_IAB\/MESSENGER/i, "Messenger"],
    [/\bFBAN\/|\bFBAV\/|\bFB_IAB\/|\bFBIOS\b/i, "Facebook"],
    [/Snapchat/i, "Snapchat"],
    [/TwitterAndroid/i, "X"],
    [/LinkedInApp/i, "LinkedIn"],
    [/Pinterest/i, "Pinterest"],
    [/\bLine\/\d/i, "LINE"],
  ];
  for (const [pattern, name] of checks) {
    if (pattern.test(ua)) return name;
  }
  // Any other app's Android web view ("; wv)" is how Android marks it)
  if (/Android/i.test(ua) && /;\s*wv\)/i.test(ua)) return "this app";
  return null;
}

/**
 * Adds the "www." twin of each web address (and the plain twin of each
 * "www." one), so a site reachable at both example.com and www.example.com
 * works from either. Local and IP addresses are left alone.
 */
export function withSisterOrigins(origins: string[]): string[] {
  const out: string[] = [];
  const add = (o: string) => {
    if (o && !out.includes(o)) out.push(o);
  };
  for (const raw of origins) {
    const origin = raw.trim().replace(/\/+$/, "");
    if (!origin) continue;
    add(origin);
    let url: URL;
    try {
      url = new URL(origin);
    } catch {
      continue;
    }
    const host = url.hostname;
    const isIp = /^[\d.]+$/.test(host) || host.includes(":");
    if (host === "localhost" || isIp || !host.includes(".")) continue;
    const twinHost = host.startsWith("www.") ? host.slice(4) : `www.${host}`;
    if (!twinHost.includes(".")) continue;
    add(`${url.protocol}//${twinHost}${url.port ? `:${url.port}` : ""}`);
  }
  return out;
}

/**
 * Shown when someone uploads a file that's already one of their songs.
 * The same file can be uploaded again once that song is deleted.
 */
export function duplicateFileMessage(songName?: string | null): string {
  const name = songName?.trim();
  return name
    ? `You already uploaded this file as "${name}". To upload it again, delete that song from your library first.`
    : "You already uploaded this file. To upload it again, delete that song from your library first.";
}
