/**
 * Exact jumps in variable-bitrate MP3s.
 *
 * An MP3 has no proper index. When its bitrate changes along the way, browsers
 * guess where a moment sits in the file, so a jump can land seconds away from
 * the time the player shows. An MP4 file does have an index, with the place of
 * every piece of sound. This puts the MP3's own sound, untouched, in an MP4
 * wrapper, so every jump lands where it says.
 */

interface Mp3Header {
  /** 1 = MPEG-1; 2 and 2.5 are the half-rate versions */
  version: 1 | 2 | 2.5;
  bitrateKbps: number;
  sampleRate: number;
  channels: 1 | 2;
  samples: number;
  size: number;
  hasCrc: boolean;
}

const BITRATES_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES_V1 = [44100, 48000, 32000];

/** The byte at `at`; past the end reads as 0 */
const byte = (b: Uint8Array, at: number) => b[at] ?? 0;

/** Reads the MP3 (Layer III) frame header at `at`; null when there isn't one */
function readHeader(b: Uint8Array, at: number): Mp3Header | null {
  if (at + 4 > b.length || byte(b, at) !== 0xff || (byte(b, at + 1) & 0xe0) !== 0xe0) return null;
  const versionBits = (byte(b, at + 1) >> 3) & 3;
  const layerBits = (byte(b, at + 1) >> 1) & 3;
  if (versionBits === 1 || layerBits !== 1) return null;
  const version = versionBits === 3 ? 1 : versionBits === 2 ? 2 : 2.5;
  const bitrateIndex = byte(b, at + 2) >> 4;
  const rateIndex = (byte(b, at + 2) >> 2) & 3;
  if (bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return null;
  const bitrateKbps = (version === 1 ? BITRATES_V1 : BITRATES_V2)[bitrateIndex] ?? 0;
  const sampleRate = (RATES_V1[rateIndex] ?? 44100) / (version === 1 ? 1 : version === 2 ? 2 : 4);
  const samples = version === 1 ? 1152 : 576;
  return {
    version,
    bitrateKbps,
    sampleRate,
    channels: byte(b, at + 3) >> 6 === 3 ? 1 : 2,
    samples,
    size: Math.floor(((samples / 8) * bitrateKbps * 1000) / sampleRate) + ((byte(b, at + 2) >> 1) & 1),
    hasCrc: (byte(b, at + 1) & 1) === 0,
  };
}

const sameStream = (a: Mp3Header, h: Mp3Header) =>
  a.version === h.version && a.sampleRate === h.sampleRate && a.channels === h.channels;

const textAt = (b: Uint8Array, at: number, text: string) => {
  for (let i = 0; i < text.length; i++) if (b[at + i] !== text.charCodeAt(i)) return false;
  return true;
};

/** The first frame is often a note about the file (Xing, Info, VBRI), not sound */
function isInfoFrame(b: Uint8Array, at: number, h: Mp3Header) {
  const side = h.version === 1 ? (h.channels === 1 ? 17 : 32) : h.channels === 1 ? 9 : 17;
  const tag = at + 4 + (h.hasCrc ? 2 : 0) + side;
  return textAt(b, tag, "Xing") || textAt(b, tag, "Info") || textAt(b, at + 36, "VBRI");
}

export interface Mp3Frames {
  /** Where each frame of sound starts, and how long it is, in bytes */
  offsets: number[];
  sizes: number[];
  sampleRate: number;
  channels: number;
  samplesPerFrame: number;
  mpeg1: boolean;
  /** The bitrate changes along the way, so jumps in the plain file are guesses */
  variable: boolean;
}

/** Finds every frame of sound in an MP3; null when the file isn't a clean MP3 */
export function readMp3Frames(b: Uint8Array): Mp3Frames | null {
  let at = 0;
  // Tags at the front (title, cover art), sometimes more than one
  while (at + 10 <= b.length && textAt(b, at, "ID3")) {
    const size = ((byte(b, at + 6) & 0x7f) << 21) | ((byte(b, at + 7) & 0x7f) << 14) | ((byte(b, at + 8) & 0x7f) << 7) | (byte(b, at + 9) & 0x7f);
    at += 10 + size + (byte(b, at + 5) & 0x10 ? 10 : 0);
  }

  // The first frame that another matching frame follows
  const searchEnd = Math.min(b.length, at + 64 * 1024);
  let first: Mp3Header | null = null;
  for (; at < searchEnd; at++) {
    const h = readHeader(b, at);
    const next = h && readHeader(b, at + h.size);
    if (h && next && sameStream(h, next)) {
      first = h;
      break;
    }
  }
  if (!first) return null;

  const offsets: number[] = [];
  const sizes: number[] = [];
  let variable = false;
  let bitrate = 0;
  let lost = 0;
  if (isInfoFrame(b, at, first)) at += first.size;
  while (at + 4 <= b.length) {
    const h = readHeader(b, at);
    if (!h || !sameStream(first, h)) {
      // Tags at the end, or a damaged spot: look a little further on
      if (textAt(b, at, "TAG") || textAt(b, at, "APETAGEX") || textAt(b, at, "LYRICS")) break;
      if (++lost > 64 * 1024) break;
      at++;
      continue;
    }
    if (at + h.size > b.length) break; // cut off mid-frame
    if (bitrate && h.bitrateKbps !== bitrate) variable = true;
    bitrate = h.bitrateKbps;
    offsets.push(at);
    sizes.push(h.size);
    at += h.size;
  }
  if (offsets.length < 2) return null;
  return {
    offsets,
    sizes,
    sampleRate: first.sampleRate,
    channels: first.channels,
    samplesPerFrame: first.samples,
    mpeg1: first.version === 1,
    variable,
  };
}

type Part = number[] | Uint8Array;
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const text = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const zeros = (n: number) => new Array<number>(n).fill(0);

function join(parts: Part[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
function box(name: string, ...parts: Part[]): Uint8Array {
  const body = join(parts);
  return join([u32(body.length + 8), text(name), body]);
}
function table(count: number, value: (i: number) => number): Uint8Array {
  const out = new Uint8Array(count * 4);
  const view = new DataView(out.buffer);
  for (let i = 0; i < count; i++) view.setUint32(i * 4, value(i));
  return out;
}

/** The MP3's sound in an MP4 with an exact index. The sound itself isn't changed. */
export function mp3InMp4(b: Uint8Array, f: Mp3Frames): Uint8Array<ArrayBuffer> {
  const count = f.offsets.length;
  const duration = count * f.samplesPerFrame;
  const soundBytes = f.sizes.reduce((n, s) => n + s, 0);
  const bitrate = Math.round((soundBytes * 8 * f.sampleRate) / duration);
  const unity = [...u32(0x10000), ...zeros(12), ...u32(0x10000), ...zeros(12), ...u32(0x40000000)];

  const ftyp = box("ftyp", text("isom"), u32(512), text("isomiso2mp41"));
  const decoder = [
    f.mpeg1 ? 0x6b : 0x69, // "this is MP3 sound"
    0x15,
    0,
    ...u16(1441),
    ...u32(bitrate),
    ...u32(bitrate),
  ];
  const esds = box("esds", u32(0), [
    0x03, 3 + 2 + decoder.length + 3, 0, 1, 0,
    0x04, decoder.length, ...decoder,
    0x06, 1, 2,
  ]);
  const mp4a = box(
    "mp4a",
    zeros(6), u16(1), zeros(8), u16(f.channels), u16(16), zeros(4), u32(f.sampleRate * 65536), esds,
  );

  const build = (soundAt: number) => {
    // One chunk per second or so, which keeps the index small
    const perChunk = 40;
    const chunks = Math.ceil(count / perChunk);
    const last = count - (chunks - 1) * perChunk;
    const starts: number[] = [];
    let at = soundAt;
    for (let i = 0; i < count; i++) {
      if (i % perChunk === 0) starts.push(at);
      at += f.sizes[i]!;
    }
    const stsc =
      chunks > 1 && last !== perChunk
        ? [...u32(2), ...u32(1), ...u32(perChunk), ...u32(1), ...u32(chunks), ...u32(last), ...u32(1)]
        : [...u32(1), ...u32(1), ...u32(chunks > 1 ? perChunk : last), ...u32(1)];
    const stbl = box(
      "stbl",
      box("stsd", u32(0), u32(1), mp4a),
      box("stts", u32(0), u32(1), u32(count), u32(f.samplesPerFrame)),
      box("stsc", u32(0), stsc),
      box("stsz", u32(0), u32(0), u32(count), table(count, (i) => f.sizes[i]!)),
      box("stco", u32(0), u32(chunks), table(chunks, (i) => starts[i]!)),
    );
    const minf = box(
      "minf",
      box("smhd", zeros(8)),
      box("dinf", box("dref", u32(0), u32(1), box("url ", u32(1)))),
      stbl,
    );
    const mdia = box(
      "mdia",
      box("mdhd", u32(0), zeros(8), u32(f.sampleRate), u32(duration), u16(0x55c4), u16(0)),
      box("hdlr", zeros(8), text("soun"), zeros(12), text("sound"), [0]),
      minf,
    );
    const tkhd = box(
      "tkhd",
      u32(7), zeros(8), u32(1), zeros(4), u32(duration), zeros(8), u16(0), u16(0), u16(0x100), u16(0), unity, zeros(8),
    );
    const mvhd = box(
      "mvhd",
      u32(0), zeros(8), u32(f.sampleRate), u32(duration), u32(0x10000), u16(0x100), zeros(10), unity, zeros(24), u32(2),
    );
    return box("moov", mvhd, box("trak", tkhd, mdia));
  };

  // The index comes first and its size doesn't depend on the places in it
  const headSize = ftyp.length + build(0).length + 8;
  const moov = build(headSize);
  const out = new Uint8Array(headSize + soundBytes);
  out.set(ftyp, 0);
  out.set(moov, ftyp.length);
  out.set([...u32(soundBytes + 8), ...text("mdat")], ftyp.length + moov.length);
  let at = headSize;
  for (let i = 0; i < count; i++) {
    const from = f.offsets[i]!;
    const size = f.sizes[i]!;
    out.set(b.subarray(from, from + size), at);
    at += size;
  }
  return out;
}

/**
 * A copy of this song that every browser jumps in exactly, or null when the
 * file already allows that (any steady-bitrate MP3, and every other format).
 */
export function exactSeekCopy(file: Uint8Array): Uint8Array<ArrayBuffer> | null {
  const frames = readMp3Frames(file);
  return frames?.variable ? mp3InMp4(file, frames) : null;
}
