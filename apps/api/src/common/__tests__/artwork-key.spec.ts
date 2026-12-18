import { describe, it, expect } from "vitest";
import { isWebImageKey, pickArtworkKey } from "../artwork-key";

describe("pickArtworkKey", () => {
  const heic = { originalObjectKey: "u/1/art/a.heic", masterObjectKey: null, thumbnailObjectKey: null };
  const processed = { originalObjectKey: "u/1/art/a.heic", masterObjectKey: "u/1/art/a-master.webp", thumbnailObjectKey: "u/1/art/a-thumb.webp" };

  it("uses the web copy once the worker has made it, even if the song saved the original", () => {
    expect(pickArtworkKey("u/1/art/a.heic", [processed])).toBe("u/1/art/a-master.webp");
  });

  it("never hands out a file browsers can't show", () => {
    expect(pickArtworkKey("u/1/art/a.heic", [heic])).toBeNull();
    expect(pickArtworkKey(null, [heic])).toBeNull();
  });

  it("falls back to the track's newest web image when the saved file can't be shown", () => {
    const older = { originalObjectKey: "u/1/art/old.jpg", masterObjectKey: "u/1/art/old-master.webp" };
    expect(pickArtworkKey("u/1/art/a.heic", [heic, older])).toBe("u/1/art/old-master.webp");
  });

  it("keeps artwork the artist picked for this song (not one of the track's)", () => {
    expect(pickArtworkKey("images/submission-artwork/u1/x.png", [processed])).toBe("images/submission-artwork/u1/x.png");
  });

  it("uses the track's newest art when nothing was saved with the song", () => {
    expect(pickArtworkKey(null, [processed])).toBe("u/1/art/a-master.webp");
    expect(pickArtworkKey(undefined, [])).toBeNull();
  });

  it("knows which files browsers can show", () => {
    expect(isWebImageKey("a.JPG")).toBe(true);
    expect(isWebImageKey("a.webp")).toBe(true);
    expect(isWebImageKey("a.tiff")).toBe(false);
    expect(isWebImageKey("a.HEIC")).toBe(false);
    expect(isWebImageKey("u/1/no-extension")).toBe(true);
    expect(isWebImageKey(null)).toBe(false);
  });
});
