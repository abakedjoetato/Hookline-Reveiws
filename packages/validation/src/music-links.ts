import { z } from "zod";

/**
 * Recognises links to music on streaming and hosting sites.
 *
 * Used by the API (to validate artist links and link-based tracks) and by the
 * web app (to label links and build embeddable players), so both always agree.
 */

export type TrackLinkPlatform =
  | "YOUTUBE"
  | "YOUTUBE_MUSIC"
  | "SPOTIFY"
  | "APPLE_MUSIC"
  | "SOUNDCLOUD"
  | "BANDCAMP"
  | "SUNO"
  | "UDIO"
  | "AUDIOMACK"
  | "DEEZER"
  | "TIDAL"
  | "AMAZON_MUSIC"
  | "GOOGLE_DRIVE"
  | "DROPBOX"
  | "DIRECT_AUDIO";

/** Values of the database TrackSourceType enum that a link can map to. */
export type LinkSourceType =
  | "YOUTUBE"
  | "SOUNDCLOUD"
  | "SPOTIFY"
  | "BANDCAMP"
  | "DIRECT_AUDIO_URL"
  | "OTHER_EXTERNAL";

export interface TrackLinkInfo {
  platform: TrackLinkPlatform;
  /** Human-readable platform name, e.g. "Apple Music". */
  label: string;
  /** Cleaned https URL to store and open. */
  url: string;
  sourceType: LinkSourceType;
  /** Platform-specific id when one can be read from the URL, else the URL. */
  externalId: string;
  /** URL for an <iframe> player when the platform offers one, else null. */
  embedUrl: string | null;
  /** True when the URL points straight at an audio file an <audio> tag can play. */
  isDirectAudio: boolean;
}

interface PlatformRule {
  platform: TrackLinkPlatform;
  label: string;
  hosts: string[];
  sourceType: LinkSourceType;
}

const PLATFORM_RULES: PlatformRule[] = [
  { platform: "YOUTUBE_MUSIC", label: "YouTube Music", hosts: ["music.youtube.com"], sourceType: "YOUTUBE" },
  { platform: "YOUTUBE", label: "YouTube", hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"], sourceType: "YOUTUBE" },
  { platform: "SPOTIFY", label: "Spotify", hosts: ["open.spotify.com", "spotify.com", "spotify.link"], sourceType: "SPOTIFY" },
  { platform: "APPLE_MUSIC", label: "Apple Music", hosts: ["music.apple.com", "itunes.apple.com"], sourceType: "OTHER_EXTERNAL" },
  { platform: "SOUNDCLOUD", label: "SoundCloud", hosts: ["soundcloud.com", "on.soundcloud.com", "snd.sc"], sourceType: "SOUNDCLOUD" },
  { platform: "BANDCAMP", label: "Bandcamp", hosts: ["bandcamp.com"], sourceType: "BANDCAMP" },
  { platform: "SUNO", label: "Suno", hosts: ["suno.com", "suno.ai", "app.suno.ai"], sourceType: "OTHER_EXTERNAL" },
  { platform: "UDIO", label: "Udio", hosts: ["udio.com"], sourceType: "OTHER_EXTERNAL" },
  { platform: "AUDIOMACK", label: "Audiomack", hosts: ["audiomack.com"], sourceType: "OTHER_EXTERNAL" },
  { platform: "DEEZER", label: "Deezer", hosts: ["deezer.com", "deezer.page.link", "link.deezer.com"], sourceType: "OTHER_EXTERNAL" },
  { platform: "TIDAL", label: "TIDAL", hosts: ["tidal.com", "listen.tidal.com"], sourceType: "OTHER_EXTERNAL" },
  { platform: "AMAZON_MUSIC", label: "Amazon Music", hosts: ["music.amazon.com", "music.amazon.ca", "music.amazon.co.uk", "amazon.com"], sourceType: "OTHER_EXTERNAL" },
  { platform: "GOOGLE_DRIVE", label: "Google Drive", hosts: ["drive.google.com"], sourceType: "OTHER_EXTERNAL" },
  { platform: "DROPBOX", label: "Dropbox", hosts: ["dropbox.com"], sourceType: "OTHER_EXTERNAL" },
];

const DIRECT_AUDIO_EXTENSIONS = /\.(mp3|wav|flac|m4a|aac|ogg|oga|opus|webm)$/i;

/** Human-readable list for error messages and help text. */
export const SUPPORTED_TRACK_LINK_LABELS = [
  "YouTube",
  "Spotify",
  "Apple Music",
  "SoundCloud",
  "Suno",
  "Bandcamp",
  "Audiomack",
  "Udio",
  "Deezer",
  "TIDAL",
  "Amazon Music",
  "Google Drive",
  "Dropbox",
  "a direct .mp3/.wav link",
];

function hostMatches(hostname: string, host: string): boolean {
  return hostname === host || hostname.endsWith(`.${host}`);
}

/** Parses a user-typed URL (scheme optional) into an https URL, or null. */
export function parseHttpUrl(input: string): URL | null {
  let trimmed = (input ?? "").trim();
  if (!trimmed) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) trimmed = `https://${trimmed}`;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (!parsed.hostname.includes(".")) return null;
    if (parsed.username || parsed.password) return null;
    parsed.protocol = "https:";
    parsed.hash = "";
    return parsed;
  } catch {
    return null;
  }
}

function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (hostMatches(host, "youtu.be")) return url.pathname.split("/")[1] ?? null;
  if (url.pathname === "/watch") return url.searchParams.get("v");
  const m = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,})/);
  return m?.[1] ?? null;
}

function spotifyItem(url: URL): { type: string; id: string } | null {
  // /track/{id}, /intl-xx/track/{id}, /album/{id}, /playlist/{id}, /episode/{id}
  const m = url.pathname.match(/\/(track|album|playlist|episode|artist)\/([A-Za-z0-9]+)/);
  return m?.[1] && m[2] ? { type: m[1], id: m[2] } : null;
}

function sunoId(url: URL): string | null {
  const m = url.pathname.match(/\/(?:song|embed)\/([0-9a-f-]{8,})/i);
  return m?.[1] ?? null;
}

/**
 * Identifies a link to a track. Returns null when the URL is malformed or not
 * from a supported site.
 */
export function detectTrackLink(input: string): TrackLinkInfo | null {
  const url = parseHttpUrl(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  const clean = url.toString();

  const rule = PLATFORM_RULES.find((r) => r.hosts.some((h) => hostMatches(host, h)));

  if (!rule) {
    if (DIRECT_AUDIO_EXTENSIONS.test(url.pathname)) {
      return {
        platform: "DIRECT_AUDIO",
        label: "Audio file",
        url: clean,
        sourceType: "DIRECT_AUDIO_URL",
        externalId: clean,
        embedUrl: null,
        isDirectAudio: true,
      };
    }
    return null;
  }

  // amazon.com is only a music link under /music
  if (rule.platform === "AMAZON_MUSIC" && host === "amazon.com" && !url.pathname.startsWith("/music")) {
    return null;
  }

  let externalId = clean;
  let embedUrl: string | null = null;

  switch (rule.platform) {
    case "YOUTUBE":
    case "YOUTUBE_MUSIC": {
      const id = youtubeId(url);
      if (id) {
        externalId = id;
        embedUrl = `https://www.youtube.com/embed/${encodeURIComponent(id)}`;
      }
      break;
    }
    case "SPOTIFY": {
      const item = spotifyItem(url);
      if (item) {
        externalId = item.id;
        embedUrl = `https://open.spotify.com/embed/${item.type}/${item.id}`;
      }
      break;
    }
    case "APPLE_MUSIC": {
      if (host === "music.apple.com") {
        embedUrl = `https://embed.music.apple.com${url.pathname}${url.search}`;
        externalId = url.searchParams.get("i") || url.pathname.split("/").filter(Boolean).pop() || clean;
      }
      break;
    }
    case "SOUNDCLOUD": {
      if (host === "soundcloud.com") {
        embedUrl = `https://w.soundcloud.com/player/?url=${encodeURIComponent(clean)}&auto_play=false&visual=true`;
      }
      break;
    }
    case "SUNO": {
      const id = sunoId(url);
      if (id) {
        externalId = id;
        embedUrl = `https://suno.com/embed/${id}`;
      }
      break;
    }
    default:
      break;
  }

  return {
    platform: rule.platform,
    label: rule.label,
    url: clean,
    sourceType: rule.sourceType,
    externalId,
    embedUrl,
    isDirectAudio: DIRECT_AUDIO_EXTENSIONS.test(url.pathname) && rule.platform !== "DROPBOX",
  };
}

/** Short platform label for any stored link; "Link" when it isn't recognised. */
export function trackLinkLabel(url: string | null | undefined): string {
  if (!url) return "Link";
  return detectTrackLink(url)?.label ?? "Link";
}

export const trackLinkUrlSchema = z
  .string()
  .trim()
  .min(1, "Paste a link to your track")
  .max(2048, "Link is too long")
  .refine((val) => detectTrackLink(val) !== null, {
    message: `Unsupported link. Use ${SUPPORTED_TRACK_LINK_LABELS.slice(0, -1).join(", ")} or ${SUPPORTED_TRACK_LINK_LABELS.slice(-1)[0]}.`,
  })
  .transform((val) => detectTrackLink(val)!.url);

// ---------------------------------------------------------------------------
// Artist profile links (Spotify, Apple Music or YouTube)
// ---------------------------------------------------------------------------

export type ArtistLinkPlatform = "SPOTIFY" | "APPLE_MUSIC" | "YOUTUBE";

export const ARTIST_LINK_PLATFORMS: {
  value: ArtistLinkPlatform;
  label: string;
  placeholder: string;
}[] = [
  { value: "SPOTIFY", label: "Spotify", placeholder: "https://open.spotify.com/artist/..." },
  { value: "APPLE_MUSIC", label: "Apple Music", placeholder: "https://music.apple.com/us/artist/..." },
  { value: "YOUTUBE", label: "YouTube", placeholder: "https://www.youtube.com/@yourchannel" },
];

const ARTIST_LINK_HOSTS: Record<ArtistLinkPlatform, string[]> = {
  SPOTIFY: ["open.spotify.com", "spotify.com", "spotify.link"],
  APPLE_MUSIC: ["music.apple.com", "itunes.apple.com"],
  YOUTUBE: ["youtube.com", "youtu.be", "music.youtube.com"],
};

/** Which of the three artist-link platforms a URL belongs to, or null. */
export function detectArtistLinkPlatform(input: string | null | undefined): ArtistLinkPlatform | null {
  if (!input) return null;
  const url = parseHttpUrl(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  for (const [platform, hosts] of Object.entries(ARTIST_LINK_HOSTS) as [ArtistLinkPlatform, string[]][]) {
    if (hosts.some((h) => hostMatches(host, h))) return platform;
  }
  return null;
}

export function artistLinkLabel(input: string | null | undefined): string {
  const platform = detectArtistLinkPlatform(input);
  return ARTIST_LINK_PLATFORMS.find((p) => p.value === platform)?.label ?? "Link";
}

/**
 * Optional artist link: a Spotify, Apple Music or YouTube URL. Empty input
 * becomes null. Stored in the artist identity's `spotifyUrl` column, which
 * now holds any of the three (the platform is read back from the URL).
 */
export const optionalArtistLinkSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((val) => {
    if (!val) return null;
    const url = parseHttpUrl(val);
    return url ? url.toString() : val;
  })
  .refine((val) => val === null || detectArtistLinkPlatform(val) !== null, {
    message: "Must be a Spotify, Apple Music or YouTube link",
  });
