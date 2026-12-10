import { describe, it, expect } from "vitest";
import {
  detectTrackLink,
  detectArtistLinkPlatform,
  optionalArtistLinkSchema,
  trackLinkUrlSchema,
  updateStationSchema,
} from "../index";

describe("detectTrackLink", () => {
  it.each([
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "YOUTUBE", "dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ"],
    ["youtu.be/dQw4w9WgXcQ", "YOUTUBE", "dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ"],
    ["https://youtube.com/shorts/abcDEF12345", "YOUTUBE", "abcDEF12345", "https://www.youtube.com/embed/abcDEF12345"],
    ["https://music.youtube.com/watch?v=dQw4w9WgXcQ", "YOUTUBE_MUSIC", "dQw4w9WgXcQ", "https://www.youtube.com/embed/dQw4w9WgXcQ"],
    ["https://open.spotify.com/intl-fr/track/4uLU6hMCjMI75M1A2tKUQC?si=x", "SPOTIFY", "4uLU6hMCjMI75M1A2tKUQC", "https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC"],
    ["https://music.apple.com/ca/album/song/123?i=456", "APPLE_MUSIC", "456", "https://embed.music.apple.com/ca/album/song/123?i=456"],
    ["https://suno.com/song/3f1c2a9e-1111-2222-3333-444455556666", "SUNO", "3f1c2a9e-1111-2222-3333-444455556666", "https://suno.com/embed/3f1c2a9e-1111-2222-3333-444455556666"],
  ])("recognises %s", (input, platform, id, embed) => {
    const info = detectTrackLink(input)!;
    expect(info.platform).toBe(platform);
    expect(info.externalId).toBe(id);
    expect(info.embedUrl).toBe(embed);
    expect(info.url.startsWith("https://")).toBe(true);
  });

  it("builds a SoundCloud widget URL", () => {
    const info = detectTrackLink("https://soundcloud.com/artist/track-name")!;
    expect(info.platform).toBe("SOUNDCLOUD");
    expect(info.embedUrl).toContain("w.soundcloud.com/player/?url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Ftrack-name");
  });

  it.each([
    ["https://artist.bandcamp.com/track/song", "BANDCAMP"],
    ["https://audiomack.com/artist/song/title", "AUDIOMACK"],
    ["https://www.udio.com/songs/abc", "UDIO"],
    ["https://www.deezer.com/track/123", "DEEZER"],
    ["https://tidal.com/browse/track/123", "TIDAL"],
    ["https://music.amazon.com/albums/B0", "AMAZON_MUSIC"],
    ["https://drive.google.com/file/d/abc/view", "GOOGLE_DRIVE"],
    ["https://www.dropbox.com/s/abc/song.mp3?dl=0", "DROPBOX"],
  ])("accepts %s as an external link", (input, platform) => {
    expect(detectTrackLink(input)?.platform).toBe(platform);
  });

  it("treats a link to an audio file as directly playable", () => {
    const info = detectTrackLink("https://cdn.example.org/mixes/final.mp3")!;
    expect(info.platform).toBe("DIRECT_AUDIO");
    expect(info.isDirectAudio).toBe(true);
    expect(info.sourceType).toBe("DIRECT_AUDIO_URL");
  });

  it.each([
    "",
    "not a url",
    "javascript:alert(1)",
    "ftp://example.com/song.mp3",
    "https://example.com/page",
    "https://www.amazon.com/dp/B000",
    "https://user:pass@youtube.com/watch?v=x",
  ])("rejects %s", (input) => {
    expect(detectTrackLink(input)).toBeNull();
  });

  it("validates through the schema with a helpful message", () => {
    expect(trackLinkUrlSchema.parse(" youtu.be/dQw4w9WgXcQ ")).toBe("https://youtu.be/dQw4w9WgXcQ");
    const bad = trackLinkUrlSchema.safeParse("https://example.com");
    expect(bad.success).toBe(false);
    expect(bad.error?.issues[0]?.message).toContain("Suno");
  });
});

describe("artist links", () => {
  it.each([
    ["https://open.spotify.com/artist/abc", "SPOTIFY"],
    ["music.apple.com/us/artist/name/123", "APPLE_MUSIC"],
    ["https://www.youtube.com/@emerald", "YOUTUBE"],
    ["https://music.youtube.com/channel/UC123", "YOUTUBE"],
  ])("detects %s", (input, platform) => {
    expect(detectArtistLinkPlatform(input)).toBe(platform);
  });

  it("accepts the three platforms and clears blanks", () => {
    expect(optionalArtistLinkSchema.parse("music.apple.com/us/artist/x/1")).toBe("https://music.apple.com/us/artist/x/1");
    expect(optionalArtistLinkSchema.parse("")).toBeNull();
    expect(optionalArtistLinkSchema.parse(null)).toBeNull();
  });

  it("rejects other sites", () => {
    expect(optionalArtistLinkSchema.safeParse("https://soundcloud.com/artist").success).toBe(false);
    expect(optionalArtistLinkSchema.safeParse("https://evil.example/open.spotify.com").success).toBe(false);
  });
});

describe("updateStationSchema", () => {
  it("accepts visibility and go-live defaults", () => {
    const parsed = updateStationSchema.parse({
      publicQueueVisibilityMode: "SHOW_ARTIST_ONLY",
      showTierPublicly: false,
      defaultPaidSubmissionsOpen: false,
    });
    expect(parsed).toMatchObject({ publicQueueVisibilityMode: "SHOW_ARTIST_ONLY", defaultPaidSubmissionsOpen: false });
    expect(updateStationSchema.safeParse({ publicQueueVisibilityMode: "NOPE" }).success).toBe(false);
  });
});
