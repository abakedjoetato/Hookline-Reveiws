import { BadRequestException } from "@nestjs/common";
import { SONG_CREDIT_ROLES, type SongCredit, type SongCreditRole } from "@platform/types";

/** Checks and tidies a song's credits: trimmed names, known roles, no repeats, at most 12 */
export function cleanCredits(input: unknown): SongCredit[] {
  if (!Array.isArray(input)) throw new BadRequestException("Credits must be a list.");
  if (input.length > 12) throw new BadRequestException("A song can have up to 12 credits.");
  const seen = new Set<string>();
  const out: SongCredit[] = [];
  for (const raw of input) {
    const name = typeof raw?.name === "string" ? raw.name.trim().replace(/\s+/g, " ") : "";
    const role = String(raw?.role ?? "") as SongCreditRole;
    if (!name) continue;
    if (name.length > 80) throw new BadRequestException("Credit names can be up to 80 characters.");
    if (!SONG_CREDIT_ROLES.includes(role)) throw new BadRequestException("Pick a role for each credit.");
    const key = `${role}:${name.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, role });
  }
  return out;
}
