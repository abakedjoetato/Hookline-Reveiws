import { describe, expect, it } from "vitest";
import { DefectAnalyzer, DETECTOR_VERSION } from "../../defects/analyzer";
import { summarize } from "../../defects/summary";
import { SoundCheckScanner } from "../../defects/sound-check";

const SR = 48_000;

/** A soft, steady "song": a few sine notes and a little noise, stereo interleaved */
function song(seconds: number, seed = 1) {
  const n = Math.round(seconds * SR);
  const out = new Float32Array(n * 2);
  let x = seed;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const v = 0.12 * Math.sin(2 * Math.PI * 220 * t) + 0.06 * Math.sin(2 * Math.PI * 330 * t) + 0.04 * Math.sin(2 * Math.PI * 440 * t) + 0.002 * rand();
    out[i * 2] = v;
    out[i * 2 + 1] = v;
  }
  return out;
}

function analyse(samples: Float32Array) {
  const a = new DefectAnalyzer(SR);
  // in chunks, the way ffmpeg delivers it
  for (let i = 0; i < samples.length; i += 16384) a.push(samples.subarray(i, Math.min(samples.length, i + 16384)), 2);
  return a.finish();
}

describe("sound check analyser", () => {
  it("finds nothing in a clean song", () => {
    const d = analyse(song(12));
    expect(d.filter((x) => x.tier !== "UNHEARD")).toEqual([]);
  });

  it("marks a loud click as Heavy, at the right time, with a reason", () => {
    const s = song(12);
    const at = Math.round(6.5 * SR) * 2; // left channel
    s[at] = s[at]! + 0.3;
    s[at + 2] = s[at + 2]! - 0.18;
    const d = analyse(s);
    const click = d.find((x) => x.type === "CLICK");
    expect(click).toBeDefined();
    expect(click!.tier).toBe("HEAVY");
    expect(Math.abs(click!.at - 6.5)).toBeLessThan(0.005);
    expect(click!.detail).toContain("left channel");
    const summary = summarize(d, 12);
    expect(summary.verdict).toBe("HEAVY");
    expect(summary.marks).toHaveLength(1);
    expect(summary.marks[0]!.label).toBe("Heavy click");
    expect(summary.marks[0]!.note).toMatch(/dB over hearing/);
  });

  it("grades a click hidden under the music lower than the same click in a quiet part", () => {
    const quiet = song(12);
    const loud = song(12);
    for (let i = 0; i < loud.length; i++) loud[i] = loud[i]! * 6 + (i % 2 === 0 ? 0.05 * Math.sin(i * 1.7) : 0.05 * Math.sin(i * 1.3));
    const put = (s: Float32Array) => {
      const at = Math.round(6 * SR) * 2;
      s[at] = s[at]! + 0.02;
      s[at + 2] = s[at + 2]! - 0.012;
    };
    put(quiet);
    put(loud);
    const q = analyse(quiet).find((x) => x.type === "CLICK");
    const l = analyse(loud).find((x) => x.type === "CLICK");
    expect(q).toBeDefined();
    if (l) expect(l.score).toBeLessThan(q!.score);
  });

  it("catches a dropout and grades it by length", () => {
    const s = song(12);
    s.fill(0, Math.round(5 * SR) * 2, Math.round(5.08 * SR) * 2); // 80 ms gap
    const d = analyse(s).filter((x) => x.type === "DROPOUT");
    expect(d).toHaveLength(1);
    expect(d[0]!.tier).toBe("HEAVY");
    expect(Math.abs(d[0]!.at - 5)).toBeLessThan(0.02);
  });

  it("doesn't call a musical stop a dropout (the music comes back with something new)", () => {
    const s = song(12);
    // 60 ms of silence, then a new, louder sound: a stop and a new hit
    const at = Math.round(5 * SR) * 2;
    s.fill(0, at, at + Math.round(0.06 * SR) * 2);
    for (let i = at + Math.round(0.06 * SR) * 2; i < s.length; i++) s[i] = s[i]! * 3 + (i % 2 === 0 ? 0.05 : -0.05) * Math.sin(i * 0.9);
    expect(analyse(s).filter((x) => x.type === "DROPOUT")).toEqual([]);
  });

  it("catches a lone snap (scissors / finger-snap pop) but not a roll of them", () => {
    const burst = (x: Float32Array, at: number) => {
      const i0 = Math.round(at * SR);
      for (let k = 0; k < 48; k++) {
        const v = 0.25 * Math.exp(-k / 12) * (k % 2 ? 1 : -1); // ~1 ms bright crackle
        x[(i0 + k) * 2]! += v;
        x[(i0 + k) * 2 + 1]! += v;
      }
    };
    const lone = song(6);
    burst(lone, 3);
    const snaps = analyse(lone).filter((d) => d.type === "CLICK" && d.detail.startsWith("snap"));
    expect(snaps.length).toBe(1);
    expect(Math.abs(snaps[0]!.at - 3)).toBeLessThan(0.01);
    const roll = song(6, 7);
    for (let t = 2; t < 3; t += 0.1) burst(roll, t);
    expect(analyse(roll).filter((d) => d.detail.startsWith("snap")).length).toBe(0);
  });

  it("catches the sound freezing on one value mid-note (frozen-sample dropout)", () => {
    const s = song(10, 3);
    const at = Math.round(4 * SR) * 2, n = Math.round(0.004 * SR);
    const v0 = s[at]!, v1 = s[at + 1]!;
    for (let k = 0; k < n; k++) { s[at + 2 * k] = v0; s[at + 2 * k + 1] = v1; }
    const d = analyse(s).filter((x) => x.type === "DROPOUT");
    expect(d.length).toBe(1);
    expect(d[0]!.detail).toContain("froze");
    expect(Math.abs(d[0]!.at - 4)).toBeLessThan(0.01);
  });

  it("stamps the detector version on the summary", () => {
    expect(summarize([], 10).detectorVersion).toBe(DETECTOR_VERSION);
  });

  it("catches squared-off clipping", () => {
    const s = song(12);
    for (let i = Math.round(4 * SR) * 2; i < Math.round(4.5 * SR) * 2; i++) s[i] = Math.max(-0.6, Math.min(0.6, s[i]! * 8));
    const d = analyse(s).filter((x) => x.type === "CLIPPING");
    expect(d.length).toBeGreaterThan(0);
    expect(d[0]!.tier).toBe("HEAVY");
  });
});

describe("sound check scanner", () => {
  const logger = { info: () => undefined, warn: () => undefined, error: () => undefined } as any;

  function fakePrisma(opts: { entries: any[]; current?: any[]; done?: string[]; versions: any[] }) {
    const calls: any[] = [];
    return {
      calls,
      queueEntry: {
        findMany: async (q: any) => {
          calls.push(q);
          return opts.entries;
        },
      },
      trackMediaVersion: {
        findMany: async (q: any) => (q.where.isCurrent ? opts.current ?? [] : opts.versions.filter((v) => q.where.id.in.includes(v.id))),
      },
      trackSoundCheck: {
        findMany: async () => (opts.done ?? []).map((mediaVersionId) => ({ mediaVersionId })),
      },
    } as any;
  }

  const entry = (trackId: string, mediaVersionId: string | null, sourceType = "UPLOADED_AUDIO") => ({
    submission: { sourceTrackId: trackId, trackSnapshot: { mediaVersionId, sourceType } },
  });

  it("only checks the song being played, in lives of hosts an admin gave sound check to", async () => {
    const prisma = fakePrisma({ entries: [], versions: [] });
    const s = new SoundCheckScanner(prisma, { getObjectStream: async () => null as any }, logger);
    expect(await s.nextToCheck()).toBeNull();
    expect(prisma.calls[0].where.status).toBe("PLAYING");
    expect(prisma.calls[0].where.liveSession.station.host).toEqual({ soundCheckEnabled: true });
  });

  it("skips links and files already checked, and falls back to the current file", async () => {
    const prisma = fakePrisma({
      entries: [entry("t1", "v1"), entry("t2", null, "EXTERNAL_LINK"), entry("t3", null)],
      current: [{ id: "v3", trackId: "t3" }],
      done: ["v1"],
      versions: [
        { id: "v1", trackId: "t1", originalObjectKey: "a", processedObjectKey: null, sampleRateHz: 44100 },
        { id: "v3", trackId: "t3", originalObjectKey: "c", processedObjectKey: "c2", sampleRateHz: 48000 },
      ],
    });
    const s = new SoundCheckScanner(prisma, { getObjectStream: async () => null as any }, logger);
    expect(await s.nextToCheck()).toEqual({ id: "v3", trackId: "t3", objectKey: "c2", sampleRateHz: 48000 });
  });
});
