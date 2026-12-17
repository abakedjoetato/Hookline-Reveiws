import { describe, it, expect } from "vitest";
import { inAppBrowserName, normalizeImageType, scaleToFit, withSisterOrigins } from "../index";

describe("normalizeImageType", () => {
  it("keeps standard picture types", () => {
    expect(normalizeImageType("image/png", "a.png")).toBe("image/png");
    expect(normalizeImageType("IMAGE/JPEG", "a.jpg")).toBe("image/jpeg");
  });

  it("fixes the non-standard names some phones send", () => {
    expect(normalizeImageType("image/jpg", "photo.jpg")).toBe("image/jpeg");
    expect(normalizeImageType("image/pjpeg", "photo.jpg")).toBe("image/jpeg");
    expect(normalizeImageType("image/heic-sequence", "IMG_1.HEIC")).toBe("image/heic");
  });

  it("goes by the file name when the type is missing or generic", () => {
    expect(normalizeImageType("", "cover.JPEG")).toBe("image/jpeg");
    expect(normalizeImageType("application/octet-stream", "cover.png")).toBe("image/png");
    expect(normalizeImageType(undefined, "IMG_0042.HEIC")).toBe("image/heic");
  });

  it("returns empty when it can't tell", () => {
    expect(normalizeImageType("", "notes.txt")).toBe("");
    expect(normalizeImageType("", "")).toBe("");
  });
});

describe("scaleToFit", () => {
  it("shrinks the longest side to the limit and keeps the shape", () => {
    expect(scaleToFit(4032, 3024, 2048)).toEqual({ width: 2048, height: 1536 });
    expect(scaleToFit(1179, 2556, 2048)).toEqual({ width: 945, height: 2048 });
  });

  it("never enlarges a small picture", () => {
    expect(scaleToFit(800, 600, 2048)).toEqual({ width: 800, height: 600 });
  });

  it("handles empty sizes", () => {
    expect(scaleToFit(0, 100, 2048)).toEqual({ width: 0, height: 0 });
  });
});

describe("inAppBrowserName", () => {
  it("spots TikTok's browser on iPhone and Android", () => {
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.4.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US",
      ),
    ).toBe("TikTok");
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 trill_370403 BytedanceWebview/d8a21c6",
      ),
    ).toBe("TikTok");
  });

  it("spots Instagram, Facebook and Messenger", () => {
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101",
      ),
    ).toBe("Instagram");
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/490.0.0.40.107;FBBV/1]",
      ),
    ).toBe("Facebook");
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/Messenger;FBAV/480.0]",
      ),
    ).toBe("Messenger");
  });

  it("spots other Android apps' web views", () => {
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (Linux; Android 13; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36",
      ),
    ).toBe("this app");
  });

  it("leaves real browsers alone", () => {
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1",
      ),
    ).toBeNull();
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      ),
    ).toBeNull();
    expect(
      inAppBrowserName(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
      ),
    ).toBeNull();
    expect(inAppBrowserName("")).toBeNull();
  });
});

describe("withSisterOrigins", () => {
  it("adds the www and plain twins of each site", () => {
    expect(withSisterOrigins(["https://www.thequeue.live"])).toEqual([
      "https://www.thequeue.live",
      "https://thequeue.live",
    ]);
    expect(withSisterOrigins(["https://thequeue.live/"])).toEqual([
      "https://thequeue.live",
      "https://www.thequeue.live",
    ]);
  });

  it("doesn't repeat an address that's already listed", () => {
    expect(withSisterOrigins(["https://thequeue.live", "https://www.thequeue.live"])).toEqual([
      "https://thequeue.live",
      "https://www.thequeue.live",
    ]);
  });

  it("leaves local and IP addresses alone", () => {
    expect(withSisterOrigins(["http://localhost:3000", "http://127.0.0.1:3000", " "])).toEqual([
      "http://localhost:3000",
      "http://127.0.0.1:3000",
    ]);
  });

  it("keeps ports", () => {
    expect(withSisterOrigins(["https://example.com:8443"])).toEqual([
      "https://example.com:8443",
      "https://www.example.com:8443",
    ]);
  });
});
