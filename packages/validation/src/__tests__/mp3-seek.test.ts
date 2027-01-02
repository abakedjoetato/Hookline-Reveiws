import { describe, expect, it } from "vitest";
import { exactSeekCopy, mp3InMp4, readMp3Frames } from "../index";

const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];

/** One 44.1 kHz stereo MPEG-1 Layer III frame filled with `fill` */
function frame(kbps: number, fill: number, tag?: string): number[] {
  const size = Math.floor((144 * kbps * 1000) / 44100);
  const out = new Array<number>(size).fill(fill);
  out.splice(0, 4, 0xff, 0xfb, KBPS.indexOf(kbps) << 4, 0x00);
  if (tag) for (let i = 0; i < tag.length; i++) out[36 + i] = tag.charCodeAt(i);
  return out;
}
const song = (rates: number[]) => rates.map((r, i) => frame(r, (i % 200) + 1));
const bytes = (...parts: number[][]) => new Uint8Array(parts.flat());

/** The body of the first box called `name` */
function findBox(b: Uint8Array, name: string) {
  const want = Array.from(name, (c) => c.charCodeAt(0));
  for (let i = 4; i < b.length - 4; i++) {
    if (want.every((c, k) => b[i + k] === c)) {
      const size = new DataView(b.buffer, b.byteOffset).getUint32(i - 4);
      return new DataView(b.buffer, b.byteOffset + i + 4, size - 8);
    }
  }
  throw new Error(`No ${name} box`);
}

describe("exactSeekCopy", () => {
  it("leaves steady-bitrate MP3s and other files alone", () => {
    expect(exactSeekCopy(bytes(...song(new Array(50).fill(192))))).toBeNull();
    expect(exactSeekCopy(new Uint8Array(5000))).toBeNull();
    expect(exactSeekCopy(new TextEncoder().encode("RIFF....WAVEfmt "))).toBeNull();
    expect(exactSeekCopy(new Uint8Array(0))).toBeNull();
  });

  it("indexes every frame of a variable-bitrate MP3 at its real place", () => {
    const rates = Array.from({ length: 95 }, (_, i) => [64, 320, 128, 192][i % 4]!);
    const frames = song(rates);
    const mp4 = exactSeekCopy(bytes(...frames))!;
    expect(mp4).not.toBeNull();

    const stsz = findBox(mp4, "stsz");
    expect(stsz.getUint32(8)).toBe(95);
    const stco = findBox(mp4, "stco");
    expect(stco.getUint32(4)).toBe(3);
    // 40 frames a chunk: the 1st, 41st and 81st frames start the chunks
    [0, 40, 80].forEach((n, chunk) => {
      const at = stco.getUint32(8 + chunk * 4);
      expect(Array.from(mp4.subarray(at, at + frames[n]!.length))).toEqual(frames[n]);
    });
    // The sound is all there, unchanged and in order
    expect(Array.from(mp4.subarray(stco.getUint32(8)))).toEqual(frames.flat());
    const mdhd = findBox(mp4, "mdhd");
    expect(mdhd.getUint32(12)).toBe(44100);
    expect(mdhd.getUint32(16)).toBe(95 * 1152);
  });
});

describe("readMp3Frames", () => {
  const tagAtFront = [...Array.from("ID3", (c) => c.charCodeAt(0)), 4, 0, 0, 0, 0, 1, 72, ...new Array(200).fill(0xff)];

  it("skips tags at both ends and the info frame", () => {
    const sound = song([128, 160, 128, 160, 128]);
    const end = [...Array.from("TAG", (c) => c.charCodeAt(0)), ...new Array(125).fill(0)];
    const f = readMp3Frames(bytes(tagAtFront, frame(128, 0, "Xing"), ...sound, end))!;
    expect(f.offsets).toHaveLength(5);
    expect(f.offsets[0]).toBe(tagAtFront.length + frame(128, 0).length);
    expect(f.variable).toBe(true);
    expect(f).toMatchObject({ sampleRate: 44100, channels: 2, mpeg1: true });
  });

  it("carries on after a damaged spot and drops a cut-off last frame", () => {
    const sound = song([128, 192, 128]);
    const f = readMp3Frames(bytes(sound[0]!, sound[1]!, [1, 2, 3, 4, 5], sound[2]!, frame(192, 9).slice(0, 100)))!;
    expect(f.offsets).toHaveLength(3);
    const mp4 = mp3InMp4(bytes(sound[0]!, sound[1]!, [1, 2, 3, 4, 5], sound[2]!), f);
    expect(findBox(mp4, "stsz").getUint32(8)).toBe(3);
  });
});
