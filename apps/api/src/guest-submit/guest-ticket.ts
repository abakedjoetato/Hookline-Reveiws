import { createHmac, randomUUID, timingSafeEqual } from "crypto";

/** What a guest's upload was started with. Signed, so the later steps can't be pointed at anything else. */
export interface GuestTicket {
  userId: string;
  liveId: string;
  trackId: string;
  /** Null when the file was already here from an earlier song of theirs */
  uploadIntentId: string | null;
  songName: string;
  artistName: string;
  note?: string;
}

/** Long enough for a slow upload, short enough that a lost ticket is useless */
export const TICKET_MS = 30 * 60 * 1000;

const sign = (body: string, secret: string) => createHmac("sha256", secret).update(`guest-file:${body}`).digest("base64url");

export function makeTicket(t: GuestTicket, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ ...t, id: randomUUID(), until: now + TICKET_MS })).toString("base64url");
  return `${body}.${sign(body, secret)}`;
}

/** The ticket's contents, or null when it's forged or too old */
export function readTicket(ticket: string, secret: string, now = Date.now()): (GuestTicket & { id: string }) | null {
  const [body, mac] = (ticket ?? "").split(".");
  if (!body || !mac) return null;
  const expected = Buffer.from(sign(body, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    return t.until > now ? t : null;
  } catch {
    return null;
  }
}
