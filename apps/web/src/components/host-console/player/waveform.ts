/** What the timeline draws: how loud and how bright the song is, 100 times a second */
export interface Waveform {
  perSecond: number;
  /** Loudest point in each slice, 0..1 */
  peaks: Float32Array;
  /** 0 = all bass, 1 = all treble */
  brightness: Float32Array;
}

const PER_SECOND = 100;
/** Enough to tell bass from treble, and far less memory than the full song */
const DECODE_RATE = 16_000;
/** Phones run out of memory decoding very large files, so those keep the plain bar */
const MAX_BYTES_ON_TOUCH = 30 * 1024 * 1024;

export function canDrawWaveform(bytes: number) {
  if (typeof OfflineAudioContext === "undefined") return false;
  return bytes <= MAX_BYTES_ON_TOUCH || !window.matchMedia("(pointer: coarse)").matches;
}

const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/** Reads a whole song file into the shape the timeline draws. Uses up `bytes`. */
export async function readWaveform(bytes: ArrayBuffer, cancelled: () => boolean): Promise<Waveform | null> {
  const ctx = new OfflineAudioContext(1, 1, DECODE_RATE);
  const audio = await ctx.decodeAudioData(bytes);
  if (cancelled()) return null;
  const left = audio.getChannelData(0);
  const right = audio.numberOfChannels > 1 ? audio.getChannelData(1) : left;
  const slice = Math.round(audio.sampleRate / PER_SECOND);
  const count = Math.ceil(audio.length / slice);
  const peaks = new Float32Array(count);
  const brightness = new Float32Array(count);

  // Two gentle filters split each moment into bass (under ~250 Hz) and treble (over ~2.5 kHz)
  const lowStep = 1 - Math.exp((-2 * Math.PI * 250) / audio.sampleRate);
  const highStep = 1 - Math.exp((-2 * Math.PI * 2500) / audio.sampleRate);
  let low = 0;
  let mid = 0;
  let loudest = 0;
  for (let i = 0; i < count; i++) {
    const end = Math.min(audio.length, (i + 1) * slice);
    let peak = 0;
    let bass = 0;
    let treble = 0;
    for (let s = i * slice; s < end; s++) {
      const l = left[s];
      const r = right[s];
      const v = (l + r) / 2;
      low += lowStep * (v - low);
      mid += highStep * (v - mid);
      bass += low * low;
      treble += (v - mid) * (v - mid);
      peak = Math.max(peak, Math.abs(l), Math.abs(r));
    }
    peaks[i] = peak;
    loudest = Math.max(loudest, peak);
    // Treble carries far less energy than bass, so it counts for more here
    brightness[i] = treble + bass === 0 ? 0 : (treble * 12) / (treble * 12 + bass);
    // Long songs take a moment: let clicks and drawing through
    if (i % 6000 === 5999) {
      await breathe();
      if (cancelled()) return null;
    }
  }
  if (loudest > 0) for (let i = 0; i < count; i++) peaks[i] /= loudest;
  return { perSecond: audio.sampleRate / slice, peaks, brightness };
}

/** The loudest point and average brightness between two times */
export function waveBetween(w: Waveform, from: number, to: number): { peak: number; bright: number } {
  const a = Math.max(0, Math.floor(from * w.perSecond));
  const b = Math.min(w.peaks.length, Math.max(a + 1, Math.ceil(to * w.perSecond)));
  let peak = 0;
  let bright = 0;
  for (let i = a; i < b; i++) {
    peak = Math.max(peak, w.peaks[i]);
    bright += w.brightness[i];
  }
  return { peak, bright: b > a ? bright / (b - a) : 0 };
}
