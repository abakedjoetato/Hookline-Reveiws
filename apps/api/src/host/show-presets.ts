import { PrismaClient, generateUuidV7 } from "@platform/database";
import type { ShowPreset, ShowPresetsResponse } from "@platform/types";
import { MAX_SHOW_PRESETS, showPresetSchema } from "@platform/validation";

/** Station setting holding the host's saved Go Live presets, as JSON */
export const SHOW_PRESETS_KEY = "goLive.presets";

/** Reads saved presets, dropping any that no longer fit the shape */
export function readShowPresets(raw: string | null | undefined): ShowPreset[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((p) => showPresetSchema.safeParse(p))
    .filter((r) => r.success)
    .map((r) => r.data as ShowPreset)
    .slice(0, MAX_SHOW_PRESETS);
}

export async function getShowPresets(prisma: PrismaClient, stationId: string): Promise<ShowPresetsResponse> {
  const row = await prisma.stationSetting.findUnique({
    where: { stationId_key: { stationId, key: SHOW_PRESETS_KEY } },
  });
  return { items: readShowPresets(row?.value) };
}

/** Replaces the whole list; names are kept unique (the later one wins) */
export async function saveShowPresets(
  prisma: PrismaClient,
  stationId: string,
  items: ShowPreset[],
): Promise<ShowPresetsResponse> {
  const byName = new Map<string, ShowPreset>();
  for (const p of items) byName.set(p.name.trim().toLowerCase(), { ...p, name: p.name.trim() });
  const clean = [...byName.values()].slice(0, MAX_SHOW_PRESETS);
  const value = JSON.stringify(clean);
  await prisma.stationSetting.upsert({
    where: { stationId_key: { stationId, key: SHOW_PRESETS_KEY } },
    create: { id: generateUuidV7(), stationId, key: SHOW_PRESETS_KEY, value },
    update: { value },
  });
  return { items: clean };
}
