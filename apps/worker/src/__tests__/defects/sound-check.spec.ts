import { spawnSync } from "child_process";
import { Readable } from "stream";
import { describe, expect, it } from "vitest";
import { DefectAnalyzer, DETECTOR_VERSION, type Defect } from "../../defects/analyzer";
import { summarize } from "../../defects/summary";
import { analyseStream, SoundCheckScanner } from "../../defects/sound-check";

const SR = 48_000;

/** A soft, steady "song": a few sine notes and a little noise, stereo interleaved */
function song(seconds: number, seed = 1, sr = SR) {
  const n = Math.round(seconds * sr);
  const out = new Float32Array(n * 2);
  let x = seed;
  const rand = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648) * 2 - 1;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const v = 0.12 * Math.sin(2 * Math.PI * 220 * t) + 0.06 * Math.sin(2 * Math.PI * 330 * t) + 0.04 * Math.sin(2 * Math.PI * 440 * t) + 0.002 * rand();
    out[i * 2] = v;
    out[i * 2 + 1] = v;
  }
  return out;
}

const LEFT = [0], BOTH = [0, 1];

/** A digital click: the waveform jumps and comes back */
function click(s: Float32Array, at: number, size: number, channels: number[], sr = SR) {
  for (const c of channels) {
    const i = Math.round(at * sr) * 2 + c;
    s[i] = s[i]! + size;
    s[i + 2] = s[i + 2]! - 0.6 * size;
  }
}

/** The sound goes dead for a moment */
function cut(s: Float32Array, at: number, seconds: number, channels: number[]) {
  for (let k = 0; k < Math.round(seconds * SR); k++) for (const c of channels) s[(Math.round(at * SR) + k) * 2 + c] = 0;
}

/** Turned up until the peaks are squared off */
function squash(s: Float32Array, at: number, seconds: number, gain: number) {
  for (let i = Math.round(at * SR) * 2; i < Math.round((at + seconds) * SR) * 2; i++) s[i] = Math.max(-0.6, Math.min(0.6, s[i]! * gain));
}

function analyse(samples: Float32Array, sr = SR, chunk = 16384) {
  const a = new DefectAnalyzer(sr);
  // in chunks, the way ffmpeg delivers it
  for (let i = 0; i < samples.length; i += chunk) a.push(samples.subarray(i, Math.min(samples.length, i + chunk)), 2);
  return a.finish();
}

const heardOnes = (d: Defect[]) => d.filter((x) => x.tier !== "UNHEARD");

/** One song with everything in it */
function damaged() {
  const s = song(16, 5);
  click(s, 2, 0.3, LEFT);
  click(s, 4, 0.02, BOTH);
  click(s, 5.5, 0.004, BOTH);
  cut(s, 7, 0.006, BOTH);
  cut(s, 8, 0.015, BOTH);
  cut(s, 9, 0.015, LEFT);
  cut(s, 10, 0.05, BOTH);
  squash(s, 12, 0.3, 4);
  squash(s, 14, 0.3, 10);
  squash(s, 15, 0.1, 2.8);
  return s;
}

describe("sound check analyser", { timeout: 20_000 }, () => {
  it("finds nothing in a clean song", () => {
    expect(analyse(song(12))).toEqual([]);
  });

  it("gives the same results as the Spectre app on the same sound", () => {
    // What Spectre 2.6.0's own detector says about this song
    expect(analyse(damaged()).map((d) => [d.type, d.tier, d.at, d.duration, d.score])).toEqual([
      ["CLICK", "HEAVY", 2, 0, 15.3],
      ["DROPOUT", "UNHEARD", 7, 0.006, 90],
      ["DROPOUT", "MEDIUM", 8, 0.015, 90],
      ["DROPOUT", "UNHEARD", 9, 0.015, 90],
      ["DROPOUT", "HEAVY", 10, 0.05, 90],
      ["CLIPPING", "HEAVY", 12, 0.298, 22.4],
      ["CLIPPING", "HEAVY", 14, 0.298, 15],
    ]);
  });

  it("gives the same answer whatever size the sound arrives in", () => {
    expect(analyse(damaged(), SR, 2_000)).toEqual(analyse(damaged(), SR, 1_000_000));
  });

  it("marks a loud click as Heavy, at the right time, with a reason", () => {
    const s = song(12);
    click(s, 6.5, 0.3, LEFT);
    const d = analyse(s);
    expect(d).toHaveLength(1);
    expect(d[0]!.type).toBe("CLICK");
    expect(d[0]!.tier).toBe("HEAVY");
    expect(Math.abs(d[0]!.at - 6.5)).toBeLessThan(0.005);
    expect(d[0]!.detail).toContain("left channel");
    const summary = summarize(d);
    expect(summary.verdict).toBe("HEAVY");
    expect(summary.marks).toHaveLength(1);
    expect(summary.marks[0]!.label).toBe("Heavy click");
    expect(summary.marks[0]!.note).toMatch(/dB over hearing/);
  });

  it("finds clicks in files at other sample rates too", () => {
    for (const sr of [44_100, 96_000]) {
      const s = song(8, 1, sr);
      click(s, 4, 0.3, BOTH, sr);
      const d = heardOnes(analyse(s, sr));
      expect(d).toHaveLength(1);
      expect(d[0]!.type).toBe("CLICK");
      expect(Math.abs(d[0]!.at - 4)).toBeLessThan(0.005);
    }
  });

  it("leaves a steady run of ticks alone: that's the music", () => {
    const s = song(10, 7);
    for (let t = 2; t < 8; t += 0.25) click(s, t, 0.3, BOTH);
    expect(heardOnes(analyse(s))).toEqual([]);
  });

  it("counts a click the music hides, but doesn't flag it", () => {
    const s = song(12);
    for (let i = 0; i < s.length; i++) s[i] = s[i]! * 4 + (i % 2 === 0 ? 0.05 * Math.sin(i * 1.7) : 0.05 * Math.sin(i * 1.3));
    click(s, 6, 0.06, BOTH);
    const d = analyse(s);
    expect(heardOnes(d)).toEqual([]);
    expect(summarize(d).verdict).toBe("CLEAN");
  });

  it("only flags a dropout long enough to be sure it's heard", () => {
    const tierOf = (ms: number, channels: number[]) => {
      const s = song(10);
      cut(s, 5, ms / 1000, channels);
      const d = analyse(s).filter((x) => x.type === "DROPOUT");
      expect(d).toHaveLength(1);
      expect(Math.abs(d[0]!.at - 5)).toBeLessThan(0.02);
      return d[0]!.tier;
    };
    expect(tierOf(6, BOTH)).toBe("UNHEARD");
    expect(tierOf(15, BOTH)).toBe("MEDIUM");
    expect(tierOf(50, BOTH)).toBe("HEAVY");
    // the other side plays on
    expect(tierOf(15, LEFT)).toBe("UNHEARD");
    expect(tierOf(25, LEFT)).toBe("MEDIUM");
  });

  it("doesn't call a musical stop a dropout (the music comes back with something new)", () => {
    const s = song(12);
    // 60 ms of silence, then a new, louder sound: a stop and a new hit
    const at = Math.round(5 * SR) * 2;
    s.fill(0, at, at + Math.round(0.06 * SR) * 2);
    for (let i = at + Math.round(0.06 * SR) * 2; i < s.length; i++) s[i] = s[i]! * 3 + (i % 2 === 0 ? 0.05 : -0.05) * Math.sin(i * 0.9);
    expect(analyse(s).filter((x) => x.type === "DROPOUT")).toEqual([]);
  });

  it("catches the sound freezing on one value mid-note (frozen-sample dropout)", () => {
    const s = song(10, 3);
    const at = Math.round(4 * SR) * 2, n = Math.round(0.02 * SR);
    const v0 = s[at]!, v1 = s[at + 1]!;
    for (let k = 0; k < n; k++) { s[at + 2 * k] = v0; s[at + 2 * k + 1] = v1; }
    const d = analyse(s).filter((x) => x.type === "DROPOUT");
    expect(d).toHaveLength(1);
    expect(d[0]!.tier).toBe("MEDIUM");
    expect(d[0]!.detail).toContain("froze");
    expect(Math.abs(d[0]!.at - 4)).toBeLessThan(0.01);
  });

  it("stamps the detector version on the summary", () => {
    expect(summarize([]).detectorVersion).toBe(DETECTOR_VERSION);
  });
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

describe.skipIf(!hasFfmpeg)("decoding a file for the sound check", { timeout: 20_000 }, () => {
  /** A 16-bit WAV of the first channel(s) of a stereo song */
  function wav(s: Float32Array, channels: number) {
    const frames = s.length / 2, data = Buffer.alloc(frames * channels * 2), head = Buffer.alloc(44);
    for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) data.writeInt16LE(Math.round(s[i * 2 + c]! * 32767), (i * channels + c) * 2);
    head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20); head.writeUInt16LE(channels, 22); head.writeUInt32LE(SR, 24); head.writeUInt32LE(SR * channels * 2, 28);
    head.writeUInt16LE(channels * 2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
    return Readable.from([Buffer.concat([head, data])]);
  }

  it("hears a mono file exactly as loud as the same sound in stereo", async () => {
    const s = song(8);
    click(s, 4, 0.05, BOTH);
    const mono = await analyseStream(wav(s, 1), SR), stereo = await analyseStream(wav(s, 2), SR);
    expect(stereo.defects).toHaveLength(1);
    expect(mono).toEqual(stereo);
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
