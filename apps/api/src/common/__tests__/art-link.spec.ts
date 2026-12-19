import { describe, expect, it } from "vitest";
import { artKeyFromToken, artLink } from "../art-link";

const token = (link: string) => link.replace("/api/v1/media/art/", "");

describe("artLink", () => {
  it("gives one lasting address per stored file", () => {
    const a = artLink("artworks/user-1/track-2/master-abc.webp")!;
    expect(a).toMatch(/^\/api\/v1\/media\/art\/[\w-]+\.[\w-]{22}\.webp$/);
    expect(artLink("artworks/user-1/track-2/master-abc.webp")).toBe(a);
    expect(artLink("artworks/user-1/track-2/master-def.webp")).not.toBe(a);
  });

  it("reads the stored file back from its address", () => {
    const key = "artworks/u/t/original-1.png";
    expect(artKeyFromToken(token(artLink(key)!))).toBe(key);
  });

  it("gives no address for missing art or files browsers can't show", () => {
    expect(artLink(null)).toBeNull();
    expect(artLink("artworks/u/t/photo.HEIC")).toBeNull();
  });

  it("refuses addresses the site didn't make", () => {
    const real = token(artLink("artworks/u/t/a.png")!);
    const [, sig, ext] = real.split(".");
    const other = Buffer.from("tracks/u/t/song.mp3").toString("base64url");
    expect(artKeyFromToken(`${other}.${sig}.${ext}`)).toBeNull();
    expect(artKeyFromToken("nonsense")).toBeNull();
    expect(artKeyFromToken(`${real.split(".")[0]}.${"A".repeat(22)}.png`)).toBeNull();
  });
});
