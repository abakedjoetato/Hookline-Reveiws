import { createHmac, timingSafeEqual } from "crypto";
import { isWebImageKey } from "./artwork-key";

/**
 * Lasting addresses for song artwork.
 *
 * Artwork used to go out as storage links signed for 2 hours, signed again on
 * every queue refresh. Each new signature made the browser fetch the picture
 * again, and one failed load left a song on the default art. Every artwork
 * upload is stored under its own name and never changes, so one address per
 * file can be cached by the browser for good: /api/v1/media/art/<token>.
 *
 * The token is the storage key plus a short signature made with the site's
 * session secret, so only addresses the site handed out work, and nobody can
 * read other stored files by guessing names.
 */

const PREFIX = "/api/v1/media/art/";

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET is not set");
  return "dev-only-art-link-secret";
}

function sign(key: string): string {
  return createHmac("sha256", secret()).update(`song-art:${key}`).digest("base64url").slice(0, 22);
}

/** The lasting address of a stored artwork file (null for none, or a file browsers can't show) */
export function artLink(key: string | null | undefined): string | null {
  if (!isWebImageKey(key)) return null;
  const ext = key.split(".").pop()?.toLowerCase() ?? "img";
  return `${PREFIX}${Buffer.from(key, "utf8").toString("base64url")}.${sign(key)}.${/^[a-z0-9]{2,5}$/.test(ext) ? ext : "img"}`;
}

/** The storage key behind a token from artLink, or null when it wasn't made by this site */
export function artKeyFromToken(token: string): string | null {
  const [encoded, sig] = token.split(".");
  if (!encoded || !sig || sig.length !== 22) return null;
  let key: string;
  try {
    key = Buffer.from(encoded, "base64url").toString("utf8");
  } catch {
    return null;
  }
  if (!key || !isWebImageKey(key)) return null;
  const expected = Buffer.from(sign(key));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  return key;
}
