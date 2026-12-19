import { describe, expect, it, vi } from "vitest";
import { readShowPresets, saveShowPresets, SHOW_PRESETS_KEY } from "../show-presets";

const preset = (name: string, extra: Record<string, unknown> = {}) => ({
  id: `id-${name}`,
  name,
  liveTitle: `${name} night`,
  streamUrl: null,
  submissionsOpen: true,
  freeLineOpen: true,
  paidSubmissionsOpen: false,
  ...extra,
});

describe("show presets", () => {
  it("reads saved presets and drops broken ones", () => {
    const raw = JSON.stringify([preset("Friday"), { name: "half a preset" }, preset("Sunday")]);
    expect(readShowPresets(raw).map((p) => p.name)).toEqual(["Friday", "Sunday"]);
    expect(readShowPresets("not json")).toEqual([]);
    expect(readShowPresets(null)).toEqual([]);
  });

  it("keeps names unique and saves at most 6", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const prisma = { stationSetting: { upsert } } as any;
    const items = [
      preset("Friday"),
      preset("friday ", { liveTitle: "Newer Friday" }),
      ...["A", "B", "C", "D", "E", "F"].map((n) => preset(n)),
    ];
    const res = await saveShowPresets(prisma, "station-1", items as any);
    expect(res.items).toHaveLength(6);
    expect(res.items[0]).toMatchObject({ name: "friday", liveTitle: "Newer Friday" });
    expect(upsert.mock.calls[0][0].where.stationId_key).toEqual({ stationId: "station-1", key: SHOW_PRESETS_KEY });
  });
});
