import { HeardTest } from "./heard";
import { autocorrelate, pow2Near } from "./hearing";
import { SunoClicks, type SunoClick } from "./suno-clicks";

/**
 * Sound check: finds the defects an AI song can carry (clicks, clipping,
 * dropouts) and keeps only what a listener definitely hears: every one has to
 * pass the same strict hearing test (heard.ts).
 *
 * Port of Spectre, the desktop app by Emerald Entertainment (DetectorCore.cs),
 * so a song graded here gets the same result as in the app. Feed it interleaved
 * stereo float samples with push(); finish() returns every defect found.
 */

/** Detector version, the same number the Spectre app shows */
export const DETECTOR_VERSION = "2.6.0";

export type DefectType = "CLICK" | "CLIPPING" | "DROPOUT";
export type DefectTier = "UNHEARD" | "LIGHT" | "MEDIUM" | "HEAVY";

export interface Defect {
  type: DefectType;
  tier: DefectTier;
  /** Seconds from the start of the song */
  at: number;
  /** Seconds; 0 for clicks */
  duration: number;
  /** Clicks and clipping: dB over the "definitely heard" line. Dropout: dB the sound fell. */
  score: number;
  /** Plain-words detail, e.g. "right channel, baked-in click, 0.8 ms, loudest near 7.0 kHz" */
  detail: string;
}

/** Playback loudness the hearing test assumes: 0 dBFS = 85 dB SPL (normal listening) */
const LISTEN_SPL = 85;
/** dB over the "definitely heard" line */
const LIGHT_AT = 0, MEDIUM_AT = 6, HEAVY_AT = 12;
/** From here up the click finder flags on its own; below it, one of the older checks has to agree */
const SUNO_SURE = 0.982;

// The older break and snap checks. They flag nothing themselves, they only back up the click finder.
const HIGH_PASS_HZ = 3000, LOW_PASS_HZ = 15_000;
const CANDIDATE = 10 ** (4 / 10);
/** A click must break the waveform: prediction error at the spot vs. around it */
const BREAK_SNR = 12, BREAK_ISO = 5;
/** More high end after than before (dB) = the start of a hit, not a click */
const ONSET_DB = 6;
/** Snaps: dB above the high end before AND after, longest, and how alone */
const TICK_MIN_DB = 10, TICK_MAX_MS = 3, TICK_ALONE_SEC = 0.5;

const CLIP_MIN_LEVEL = 0.5;
const DROP_DB = 25, DROP_MIN_PREV_DBFS = -40, DROP_MAX_SEC = 0.08, DROP_SAME_SOUND_DB = 5, DROP_SAME_SOUND_ZERO_DB = 12;
/** Shorter than this (one side only: the second) an ear can miss a gap in music */
const DROP_HEARD_SEC = 0.01, DROP_ONE_SIDE_HEARD_SEC = 0.02, DROP_HEAVY_SEC = 0.03;

/** Sound is analysed in pieces of at most this many frames, whatever size it arrives in */
const PIECE = 8192;

/** dB over the "definitely heard" line -> tier */
function gradeTier(over: number): DefectTier {
  return over >= HEAVY_AT ? "HEAVY" : over >= MEDIUM_AT ? "MEDIUM" : over >= LIGHT_AT ? "LIGHT" : "UNHEARD";
}

/** How a dropout is graded; in a quiet passage a gap is less obvious */
function dropTier(sec: number, levelDb: number, oneSide: boolean): DefectTier {
  if (sec < (oneSide ? DROP_ONE_SIDE_HEARD_SEC : DROP_HEARD_SEC) || levelDb < DROP_MIN_PREV_DBFS) return "UNHEARD";
  const quiet = levelDb < -30;
  return sec >= DROP_HEAVY_SEC ? (quiet ? "MEDIUM" : "HEAVY") : quiet ? "LIGHT" : "MEDIUM";
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

class Biquad {
  private z1 = 0;
  private z2 = 0;
  private constructor(private b0: number, private b1: number, private b2: number, private a1: number, private a2: number) {}
  static highPass(sr: number, f: number, q: number) {
    const w = (2 * Math.PI * f) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    return new Biquad((1 + cs) / 2 / a0, -(1 + cs) / a0, (1 + cs) / 2 / a0, (-2 * cs) / a0, (1 - al) / a0);
  }
  static lowPass(sr: number, f: number, q: number) {
    const w = (2 * Math.PI * f) / sr, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 + al;
    return new Biquad((1 - cs) / 2 / a0, (1 - cs) / a0, (1 - cs) / 2 / a0, (-2 * cs) / a0, (1 - al) / a0);
  }
  run(x: number) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

// ------------------------------------------------------------ the analyser

export class DefectAnalyzer {
  private readonly defects: Defect[] = [];
  private readonly filt: Biquad[][];
  private readonly cap: number;
  private readonly hb: Float32Array[];
  private readonly raw: Float32Array[];
  private len = 0;
  private baseIndex = 0;
  private nextScan = 0;
  private lastEmit = -1e15;
  private readonly wBg: number;
  private readonly wGuard: number;
  private readonly wNms: number;
  private readonly wCtx: number;
  private readonly heard: HeardTest;
  private readonly suno: SunoClicks;
  /** Where the older break and snap checks point */
  private suspects: number[] = [];
  private readonly ps: Float64Array[];
  // clipping
  private clipPrev = [NaN, NaN];
  private clipRun = [0, 0];
  private clipStart = -1;
  private clipLast = 0;
  private clipSamples = 0;
  private clipMaxRun = 0;
  private clipHeard = 0;
  /** The longest flat top of the last 50 ms, waiting for its hearing test */
  private flat = { at: 0, len: 0, ch: 0, judgeAt: -1 };
  // dropouts (5 ms frames)
  private dAcc = 0;
  private dN = 0;
  private readonly dLen: number;
  private dHist = [0, 0, 0, 0];
  private dHistN = 0;
  private dipFrames = -1;
  private dipRef = 0;
  private dipStart = 0;
  private dipMin = 0;
  private streamPos = 0;
  // band levels (low/mid/high) of the last 32 frames, to check the same sound carries on after a gap
  private dB = [0, 0, 0];
  private dLp!: Biquad;
  private dHp!: Biquad;
  private readonly dBands: Float64Array[] = Array.from({ length: 32 }, () => new Float64Array(3));
  private dBandN = 0;
  private dipBefore = new Float64Array(3);
  private dipDur = 0;
  private dipDepth = 0;
  private dipWasZero = false;
  private postFrames = -1;
  private readonly postSum = new Float64Array(3);
  private postFirst = 0;
  private zeroRun = 0;
  private zeroStart = 0;

  constructor(readonly sampleRate: number) {
    const sr = sampleRate;
    const lpf = Math.min(LOW_PASS_HZ, 0.4 * sr);
    this.filt = [0, 1].map(() => [
      Biquad.highPass(sr, HIGH_PASS_HZ, 0.5412),
      Biquad.highPass(sr, HIGH_PASS_HZ, 1.3066),
      Biquad.lowPass(sr, lpf, 0.5412),
      Biquad.lowPass(sr, lpf, 1.3066),
    ]);
    this.wBg = Math.trunc(0.025 * sr);
    this.wGuard = Math.trunc(0.002 * sr);
    this.wNms = Math.trunc(0.005 * sr);
    this.cap = Math.trunc(sr * 2);
    this.hb = [new Float32Array(this.cap), new Float32Array(this.cap)];
    this.raw = [new Float32Array(this.cap), new Float32Array(this.cap)];
    this.ps = [new Float64Array(this.cap + 1), new Float64Array(this.cap + 1)];
    this.wCtx = Math.max(this.wBg, this.wGuard + 3 * pow2Near(0.0107 * sr)) + 4;
    this.dLen = Math.max(1, Math.trunc(0.005 * sr));
    this.dLp = Biquad.lowPass(sr, 300, 0.707);
    this.dHp = Biquad.highPass(sr, 3000, 0.707);
    this.heard = new HeardTest(sr, LISTEN_SPL);
    this.suno = new SunoClicks(sr, LISTEN_SPL, (c) => this.click(c));
  }

  /** The click finder points at something: is it sure, or does one of the older checks agree? */
  private click(c: SunoClick) {
    const agreed = this.suspects.some((t) => Math.abs(t - c.time) < 0.005);
    this.suspects = this.suspects.filter((t) => t >= c.time - 10);
    if (c.score < SUNO_SURE && !agreed) return;
    if (this.onABeat(c.time)) return;
    // the same click found in two pieces is reported once, at its louder rating
    const same = this.defects.findIndex((d) => d.type === "CLICK" && Math.abs(d.at - c.time) < 0.005);
    if (same >= 0 && this.defects[same]!.score >= c.heardDb) return;
    const side = c.channels === 3 ? "both sides" : c.channels === 1 ? "left channel" : "right channel";
    const click: Defect = {
      type: "CLICK",
      tier: gradeTier(c.heardDb),
      at: same >= 0 ? this.defects[same]!.at : c.time,
      duration: 0,
      score: c.heardDb,
      detail: `${side}, baked-in click, ${c.ms.toFixed(1)} ms, loudest near ${(c.peakHz / 1000).toFixed(1)} kHz`,
    };
    if (same >= 0) this.defects[same] = click;
    else this.defects.push(click);
  }

  /** Interleaved samples (stereo, or mono when channels is 1) */
  push(data: Float32Array, channels = 2) {
    const frames = Math.floor(data.length / channels);
    for (let i = 0; i < frames; i += PIECE) this.pushPiece(data.subarray(i * channels, Math.min(frames, i + PIECE) * channels), channels);
  }

  private pushPiece(data: Float32Array, channels: number) {
    const frames = data.length / channels;
    const fl = this.filt[0]!, fr = this.filt[1]!;
    for (let i = 0; i < frames; i++) {
      const l = data[i * channels]!;
      const r = channels > 1 ? data[i * channels + 1]! : l;
      const hl = fl[3]!.run(fl[2]!.run(fl[1]!.run(fl[0]!.run(l))));
      const hr = fr[3]!.run(fr[2]!.run(fr[1]!.run(fr[0]!.run(r))));
      if (this.len === this.cap) { this.scan(false); this.compact(); }
      this.hb[0]![this.len] = hl; this.hb[1]![this.len] = hr;
      this.raw[0]![this.len] = l; this.raw[1]![this.len] = r;
      this.len++;
      this.clip(0, l);
      this.clip(1, r);
      const mono = 0.5 * (l + r), lo = this.dLp.run(mono), hi = this.dHp.run(mono), mid = mono - lo - hi;
      this.dAcc += 0.5 * (l * l + r * r);
      this.dB[0] = this.dB[0]! + lo * lo; this.dB[1] = this.dB[1]! + mid * mid; this.dB[2] = this.dB[2]! + hi * hi;
      // sample-accurate: the sound going dead silent (both sides) in the middle of music
      this.stuck(0, l);
      this.stuck(1, r);
      this.suno.push(l, r);
      if (Math.abs(l) < 0.001 && Math.abs(r) < 0.001) { if (this.zeroRun++ === 0) this.zeroStart = this.streamPos; }
      else { if (this.zeroRun > 0) this.zeroRunEnded(); this.zeroRun = 0; }
      if (++this.dN === this.dLen) {
        const n = this.dN, lg = (v: number) => 10 * Math.log10(v / n + 1e-20);
        this.dropFrame(lg(this.dAcc), lg(this.dB[0]!), lg(this.dB[1]!), lg(this.dB[2]!));
        this.dAcc = 0; this.dB = [0, 0, 0]; this.dN = 0;
      }
      this.streamPos++;
    }
    this.scan(false);
  }

  /** Ends the song; returns every defect, in time order */
  finish(): Defect[] {
    this.scan(true);
    this.suno.flush();
    this.closeClip();
    this.dipFrames = -1;
    return this.defects
      .sort((a, b) => a.at - b.at)
      .map((d) => ({ ...d, at: round3(Math.max(0, d.at)), duration: round3(d.duration), score: round1(d.score) }));
  }

  get seconds() {
    return this.streamPos / this.sampleRate;
  }

  private compact() {
    // The clipping and dropout checks look back this far too
    const keepFrom = this.nextScan - this.wCtx - 4 - Math.trunc(0.1 * this.sampleRate);
    let drop = Math.max(0, Math.min(this.len - this.wCtx * 3, keepFrom - this.baseIndex));
    if (drop <= 0) {
      drop = Math.floor(this.len / 2);
      if (this.nextScan < this.baseIndex + drop + this.wCtx) this.nextScan = this.baseIndex + drop + this.wCtx;
    }
    for (let c = 0; c < 2; c++) {
      this.hb[c]!.copyWithin(0, drop, this.len);
      this.raw[c]!.copyWithin(0, drop, this.len);
    }
    this.len -= drop;
    this.baseIndex += drop;
  }

  private prefix() {
    for (let c = 0; c < 2; c++) {
      const a = this.hb[c]!, p = this.ps[c]!;
      let s = 0;
      p[0] = 0;
      for (let i = 0; i < this.len; i++) { s += a[i]! * a[i]!; p[i + 1] = s; }
    }
  }

  private energy(c: number, a: number, b: number) {
    if (a < 0) a = 0;
    if (b > this.len) b = this.len;
    return b <= a ? 0 : this.ps[c]![b]! - this.ps[c]![a]!;
  }

  private scan(final: boolean) {
    const { wBg, wGuard, wNms, wCtx, sampleRate: sr } = this;
    const end = this.baseIndex + this.len - (final ? 0 : wCtx + 2);
    const start = Math.max(this.nextScan, this.baseIndex + (final ? 0 : wCtx + 2));
    if (end <= start) return;
    this.prefix();
    const len = this.len;
    for (let gi = start; gi < end; gi++) {
      const i = gi - this.baseIndex;
      for (let c = 0; c < 2; c++) {
        const h = this.hb[c]!;
        const v = Math.abs(h[i]!);
        if (v < 1e-6) continue;
        // background: the louder of the high band just before and just after
        const nPre = Math.min(i - wGuard, wBg - wGuard), nPost = Math.min(len - (i + wGuard), wBg - wGuard);
        if (nPre < Math.floor(wBg / 4) || nPost < Math.floor(wBg / 4)) continue;
        const bg = Math.max(this.energy(c, i - wBg, i - wGuard) / nPre, this.energy(c, i + wGuard, i + wBg) / nPost) + 1e-14;
        if (v * v < CANDIDATE * bg) continue;
        // the biggest spike within +-5 ms
        let isMax = true;
        const a0 = Math.max(0, i - wNms), a1 = Math.min(len - 1, i + wNms);
        for (let k = a0; k <= a1; k++) {
          if (k === i) continue;
          const o = Math.abs(h[k]!);
          if (o > v || (o === v && k < i)) { isMax = false; break; }
        }
        if (!isMax) continue;
        if (gi - this.lastEmit < wNms) continue;
        // Not the start of a hit: after a hit there is suddenly a lot more high end
        {
          const g = Math.trunc(0.001 * sr), w = Math.trunc(0.012 * sr);
          if (i - g - w >= 0 && i + g + w <= len) {
            const onsetDb = 10 * Math.log10((this.energy(c, i + g, i + g + w) / w + 1e-14) / (this.energy(c, i - g - w, i - g) / w + 1e-14));
            if (onsetDb > ONSET_DB) continue;
          }
        }
        // It breaks the waveform: it jumps off what the music before predicts, for a sample or two
        const brk = this.breaks(c, i);
        if (brk.snr < BREAK_SNR || brk.iso < BREAK_ISO) continue;
        this.lastEmit = gi;
        this.suspects.push(gi / sr);
        break;
      }
    }
    this.tickScan(start, end);
    if (final) this.flushTicks(Infinity);
    this.nextScan = end;
  }

  // ---------------------------------------------------------------- snaps
  // A bright burst of 1-3 ms standing far above the high end both BEFORE and AFTER it, like
  // scissors or a finger snap (a drum hit keeps going; a snap is gone). Snaps in quick rolls
  // (stutters, glitch hats) are music, so only lone ones count.
  private pendingTicks: number[] = [];
  private recentTicks: number[] = [];
  private lastTickPeak = -1e12;

  private tickScan(start: number, end: number) {
    const sr = this.sampleRate;
    const ms = Math.max(1, Math.trunc(sr / 1000)), half = 5 * ms, len = this.len;
    const h0 = this.hb[0]!, h1 = this.hb[1]!;
    const E = (a: number, b: number) => this.energy(0, a, b) + this.energy(1, a, b);
    for (let gi = start; gi < end; gi++) {
      const i = gi - this.baseIndex;
      if (i - 26 * ms < 0 || i + 26 * ms > len) continue;
      const v = Math.max(Math.abs(h0[i]!), Math.abs(h1[i]!));
      if (v < 1e-3) continue;
      let isMax = true;
      for (let k = i - half; k <= i + half; k++) {
        if (k === i) continue;
        const o = Math.max(Math.abs(h0[k]!), Math.abs(h1[k]!));
        if (o > v || (o === v && k < i)) { isMax = false; break; }
      }
      if (!isMax || gi - this.lastTickPeak < half) continue;
      this.lastTickPeak = gi;
      const tick = E(i - Math.trunc(ms / 2), i + 2 * ms) / (2.5 * ms);
      const pre = E(i - 25 * ms, i - 3 * ms) / (22 * ms);
      const post = E(i + 5 * ms, i + 25 * ms) / (20 * ms);
      const db = 10 * Math.log10(tick / (Math.max(pre, post) + 1e-14));
      if (db < TICK_MIN_DB) continue;
      const w = Math.max(1, Math.trunc(ms / 4)), s0 = i - 5 * ms, s1 = i + 5 * ms;
      const env: number[] = [];
      let peak = 0;
      for (let k = s0; k < s1; k++) {
        const a = Math.trunc(w / 2);
        const e = Math.sqrt(E(k - a, k + a + 1) / (w + 1));
        env.push(e);
        if (e > peak) peak = e;
      }
      const widthMs = env.filter((e) => e > 0.25 * peak).length / ms;
      const t = gi / sr;
      this.recentTicks.push(t);
      if (widthMs <= TICK_MAX_MS) this.pendingTicks.push(t);
    }
    this.flushTicks(this.streamPos / sr - 0.6);
  }

  /** Pass on the snaps that are old enough to know they weren't part of a roll */
  private flushTicks(upTo: number) {
    for (const p of this.pendingTicks)
      if (p <= upTo && !this.recentTicks.some((t) => t !== p && Math.abs(t - p) < TICK_ALONE_SEC)) this.suspects.push(p);
    this.pendingTicks = this.pendingTicks.filter((p) => p > upTo);
    this.recentTicks = this.recentTicks.filter((t) => t >= upTo - 6);
  }

  /**
   * One of a steady run (hi-hats, a ticking part, a roll)? True when other bright ticks within a
   * second sit at even steps from it: one either side at the same distance, or two in a row.
   */
  private onABeat(at: number) {
    const d = this.recentTicks.map((t) => t - at).filter((x) => Math.abs(x) > 0.03 && Math.abs(x) < 1);
    return d.some((a, i) => d.slice(i + 1).some((b) => Math.abs(a + b) < 0.01 || Math.abs(b - 2 * a) < 0.01 || Math.abs(a - 2 * b) < 0.01));
  }

  private lpcSeg: Float64Array | null = null;
  private lpcWin = new Float64Array(0);
  private lpcRes: Float64Array | null = null;
  private readonly lpcA = new Float64Array(64);
  private readonly lpcTmp = new Float64Array(64);
  private readonly lpcR = new Float64Array(65);

  /**
   * Linear-prediction test: fit the music just before the spot, predict through it,
   * and measure whether the prediction error spikes for a few samples only (a click)
   * or not (a musical sound). snr = error peak vs. its RMS around; iso = vs. its max around.
   */
  private breaks(c: number, i: number): { snr: number; iso: number } {
    const sr = this.sampleRate, order = 32;
    const ctx = pow2Near(0.021 * sr), look = Math.trunc(0.005 * sr), search = Math.max(4, Math.trunc(0.0005 * sr));
    if (!this.lpcSeg || this.lpcSeg.length !== ctx) {
      this.lpcSeg = new Float64Array(ctx);
      this.lpcRes = new Float64Array(2 * (look + search) + 1);
      this.lpcWin = this.lpcSeg.map((_, k) => 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (ctx - 1)));
    }
    const seg = this.lpcSeg, res = this.lpcRes!, A = this.lpcA, T = this.lpcTmp, R = this.lpcR;
    const keep = { snr: 99, iso: 99 }; // too close to the edge to judge: keep it
    const a0 = i - search - look - ctx, end = i + search + look;
    if (a0 - order < 0 || end >= this.len) return keep;
    const x = this.raw[c]!;
    for (let k = 0; k < ctx; k++) seg[k] = x[a0 + k]! * this.lpcWin[k]!;
    autocorrelate(seg, ctx, order, R);
    if (R[0]! <= 1e-12) return keep;
    R[0] = R[0]! * 1.0001;
    // Levinson-Durbin: x[n] ~ sum a[j] x[n-1-j]
    let err = R[0]!;
    A.fill(0);
    for (let m = 0; m < order; m++) {
      let acc = R[m + 1]!;
      for (let j = 0; j < m; j++) acc -= A[j]! * R[m - j]!;
      const kk = acc / err;
      for (let j = 0; j < m; j++) T[j] = A[j]! - kk * A[m - 1 - j]!;
      for (let j = 0; j < m; j++) A[j] = T[j]!;
      A[m] = kk;
      err *= 1 - kk * kk;
      if (err <= 0) return keep;
    }
    const s0 = i - search - look;
    for (let n = 0; n < res.length; n++) {
      const idx = s0 + n;
      let pred = 0;
      for (let j = 0; j < order; j++) pred += A[j]! * x[idx - 1 - j]!;
      res[n] = x[idx]! - pred;
    }
    const centre = search + look;
    let bestN = centre, best = 0;
    for (let n = centre - search; n <= centre + search; n++) if (Math.abs(res[n]!) > best) { best = Math.abs(res[n]!); bestN = n; }
    const guard = Math.max(6, Math.trunc(0.00025 * sr));
    let sideMax = 0, sideSq = 0, sideN = 0;
    for (let n = 0; n < res.length; n++) {
      if (Math.abs(n - bestN) <= guard) continue;
      const v = Math.abs(res[n]!);
      if (v > sideMax) sideMax = v;
      sideSq += v * v;
      sideN++;
    }
    if (sideN === 0) return keep;
    return { snr: best / (Math.sqrt(sideSq / sideN) + 1e-12), iso: best / (sideMax + 1e-12) };
  }

  /**
   * Flat-topped peaks are grouped into bursts. Every 50 ms the spot with the longest flat top goes
   * through the hearing test: the peaks are rebuilt, and what the flattening added is compared with the music.
   */
  private clip(c: number, x: number) {
    const sr = this.sampleRate;
    if (x === this.clipPrev[c]! && Math.abs(x) >= CLIP_MIN_LEVEL) this.clipRun[c] = this.clipRun[c]! + 1;
    else {
      if (this.clipRun[c]! >= 2) {
        // 3+ identical samples at a high level = a flat top
        const t = (this.streamPos - this.clipRun[c]!) / sr;
        if (this.clipStart >= 0 && t - this.clipLast > 0.1) this.closeClip();
        if (this.clipStart < 0) { this.clipStart = t; this.clipSamples = 0; this.clipMaxRun = 0; this.clipHeard = -99; }
        this.clipSamples += this.clipRun[c]! + 1;
        this.clipMaxRun = Math.max(this.clipMaxRun, this.clipRun[c]! + 1);
        this.clipLast = t;
        const f = this.flat, run = this.clipRun[c]! + 1;
        if (f.judgeAt < 0) { f.judgeAt = this.streamPos + Math.trunc(0.05 * sr); f.len = 0; }
        if (run > f.len) { f.len = run; f.at = this.streamPos - run; f.ch = c; }
      }
      this.clipRun[c] = 0;
    }
    this.clipPrev[c] = x;
    if (this.flat.judgeAt >= 0 && this.streamPos >= this.flat.judgeAt) this.judgeFlat();
    if (c === 1 && this.clipStart >= 0 && this.streamPos / sr - this.clipLast > 0.1) this.closeClip();
  }

  private judgeFlat() {
    const f = this.flat;
    f.judgeAt = -1;
    const middle = f.at - this.baseIndex + Math.trunc(f.len / 2);
    this.clipHeard = Math.max(this.clipHeard, this.heard.judgeFlats(this.raw[f.ch]!, this.len, middle, CLIP_MIN_LEVEL));
  }

  private closeClip() {
    if (this.flat.judgeAt >= 0) this.judgeFlat();
    if (this.clipStart < 0) return;
    const at = this.clipStart, over = this.clipHeard;
    this.clipStart = -1;
    this.defects.push({
      type: "CLIPPING",
      tier: gradeTier(over),
      at,
      duration: Math.max(0, this.clipLast - at),
      score: over,
      detail: `${this.clipSamples} squared-off samples (longest run ${this.clipMaxRun})`,
    });
  }

  /**
   * A real dropout: the sound cuts out in an instant, for a split second, and the SAME
   * sound carries on afterwards (same balance of lows/mids/highs, no new hit). A stop in
   * the music fades or ends a phrase and comes back with a new hit or another sound.
   */
  private dropFrame(db: number, b0: number, b1: number, b2: number) {
    const fs = this.dLen / this.sampleRate;
    if (this.postFrames >= 0) {
      // collecting what comes after the gap
      if (this.postFrames === 0) this.postFirst = db;
      this.postSum[0] = this.postSum[0]! + b0; this.postSum[1] = this.postSum[1]! + b1; this.postSum[2] = this.postSum[2]! + b2;
      this.postFrames++;
      if (this.postFrames >= 6) { this.judgeDropout(); this.postFrames = -1; }
    } else if (this.dipFrames >= 0) {
      this.dipFrames++;
      this.dipMin = Math.min(this.dipMin, db);
      if (db > this.dipRef - 12) {
        const dur = (this.dipFrames - 1) * fs;
        if (db - this.dipMin > 15 && dur <= DROP_MAX_SEC) {
          // came back suddenly: check what follows
          this.dipDur = dur; this.dipDepth = Math.min(90, this.dipRef - this.dipMin); this.dipWasZero = false;
          this.postFrames = 1; this.postFirst = db; this.postSum[0] = b0; this.postSum[1] = b1; this.postSum[2] = b2;
        }
        this.dipFrames = -1;
      } else if (this.dipFrames * fs > DROP_MAX_SEC) this.dipFrames = -1; // a real stop in the music
    } else if (this.dHistN >= 4) {
      let prevAvg = 0;
      for (let k = 0; k < 4; k++) prevAvg += this.dHist[k]!;
      prevAvg /= 4;
      const last = this.dHist[(this.dHistN - 1) % 4]!;
      // a steady level, then gone within one 5 ms frame
      if (last > DROP_MIN_PREV_DBFS && Math.abs(last - prevAvg) < 4 && db < last - DROP_DB) {
        this.dipFrames = 1; this.dipRef = last; this.dipMin = db;
        this.dipStart = (this.streamPos - this.dLen) / this.sampleRate;
        this.dipBefore = new Float64Array(3);
        let n = 0;
        for (let k = 2; k <= 7 && k <= this.dBandN; k++) {
          const f = this.dBands[(this.dBandN - k) % 32]!;
          for (let q = 0; q < 3; q++) this.dipBefore[q] = this.dipBefore[q]! + f[q]!;
          n++;
        }
        if (n === 0) this.dipFrames = -1;
        else for (let q = 0; q < 3; q++) this.dipBefore[q] = this.dipBefore[q]! / n;
      }
    }
    this.dHist[this.dHistN % 4] = db;
    this.dHistN++;
    const cur = this.dBands[this.dBandN % 32]!;
    cur[0] = b0; cur[1] = b1; cur[2] = b2;
    this.dBandN++;
  }

  /** A dead-silent run just ended: between 1 and 80 ms inside loud music it may be a dropout */
  private zeroRunEnded() {
    const dur = this.zeroRun / this.sampleRate;
    if (dur < 0.001 || dur > DROP_MAX_SEC || this.postFrames >= 0) return;
    const framesBack = Math.ceil((this.streamPos - this.zeroStart) / this.dLen) + 1;
    if (this.dBandN < framesBack + 4 || framesBack + 4 > 32) return;
    const before = new Float64Array(3);
    let lv = 0;
    for (let k = framesBack; k < framesBack + 4; k++) {
      const f = this.dBands[(this.dBandN - 1 - k + 3200) % 32]!;
      for (let q = 0; q < 3; q++) before[q] = before[q]! + f[q]!;
      lv += 10 * Math.log10(10 ** (f[0]! / 10) + 10 ** (f[1]! / 10) + 10 ** (f[2]! / 10));
    }
    for (let q = 0; q < 3; q++) before[q] = before[q]! / 4;
    lv /= 4;
    if (lv < DROP_MIN_PREV_DBFS) return; // it was already quiet
    this.dipBefore = before; this.dipRef = lv; this.dipMin = -120; this.dipDur = dur; this.dipDepth = 90;
    this.dipStart = this.zeroStart / this.sampleRate; this.dipFrames = -1; this.dipWasZero = true;
    this.postFrames = 0; this.postSum.fill(0);
  }

  // ---------------------------------------------------------- frozen-sample dropouts (detector 2.4, from Nightfall Audio)
  // The waveform stuck on one exact value for 1 ms or more, with sound on both sides: music never repeats a sample
  // bit for bit that long, so the audio dropped out, whatever comes after. A stuck run at a peak is clipping instead.
  private stVal = [0, 0];
  private stStart = [0, 0];
  private stEnd = [0, 0];
  private stPrev = [0, 0];
  private stPre = [0, 0];
  private stRing = [new Float64Array(1024), new Float64Array(1024)];
  private stRingPos = [0, 0];
  private stRingSum = [0, 0];
  private stJudgeAt = [0, 0];
  private stPostAcc = [0, 0];
  private stPostN = [0, 0];
  private stJ = [{ start: 0, len: 0, pre: 0, zero: false }, { start: 0, len: 0, pre: 0, zero: false }];
  private lastStuckDrop = -10;

  private stuck(c: number, v: number) {
    const pos = this.streamPos, sr = this.sampleRate;
    const ring = Math.min(1024, Math.max(1, Math.trunc(0.02 * sr)));
    if (this.stJudgeAt[c]! > 0) {
      this.stPostAcc[c]! += v * v;
      this.stPostN[c]!++;
      if (pos >= this.stJudgeAt[c]!) { this.judgeStuck(c); this.stJudgeAt[c] = 0; }
    }
    if (pos > 0 && v === this.stVal[c]) this.stEnd[c] = pos + 1;
    else {
      const runLen = this.stEnd[c]! - this.stStart[c]!;
      if (this.stEnd[c] === pos && runLen >= Math.max(2, Math.trunc(0.001 * sr)) && this.stJudgeAt[c] === 0) {
        const rv = this.stVal[c]!;
        const plateau = rv !== 0 && Math.abs(this.stPrev[c]!) < Math.abs(rv) && Math.abs(v) < Math.abs(rv);
        if (!plateau && runLen <= DROP_MAX_SEC * sr) {
          this.stJudgeAt[c] = pos + ring;
          this.stPostAcc[c] = v * v;
          this.stPostN[c] = 1;
          this.stJ[c] = { start: this.stStart[c]!, len: runLen, pre: this.stPre[c]!, zero: rv === 0 };
        }
      }
      this.stPrev[c] = this.stVal[c]!;
      this.stStart[c] = pos;
      this.stEnd[c] = pos + 1;
      this.stVal[c] = v;
      this.stPre[c] = Math.sqrt(this.stRingSum[c]! / ring);
    }
    const rp = this.stRingPos[c]!, rg = this.stRing[c]!;
    this.stRingSum[c] = Math.max(0, this.stRingSum[c]! + v * v - rg[rp]!);
    rg[rp] = v * v;
    this.stRingPos[c] = (rp + 1) % ring;
  }

  private judgeStuck(c: number) {
    const j = this.stJ[c]!, sr = this.sampleRate;
    const post = Math.sqrt(this.stPostAcc[c]! / Math.max(1, this.stPostN[c]!));
    const around = Math.min(j.pre, post);
    if (around < 0.003) return; // not inside sound (about -50 dBFS on both sides)
    if (post > 1.41 * j.pre) return; // comes back 3 dB+ louder than it left: a stop and a new hit, not a dropout
    const t = j.start / sr, dur = j.len / sr;
    if (Math.abs(t - this.lastStuckDrop) < 0.005) return; // the other channel, same dropout
    this.lastStuckDrop = t;
    // does the other side play on through the gap?
    let oneSide = true;
    const g = j.start - this.baseIndex, back = Math.trunc(0.02 * sr);
    if (g - back >= 0 && g + j.len <= this.len) {
      const q = this.raw[1 - c]!;
      let was = 0, now = 0;
      for (let k = g - back; k < g; k++) was += (q[k]! * q[k]!) / back;
      for (let k = g; k < g + j.len; k++) now += (q[k]! * q[k]!) / j.len;
      oneSide = now > 0.06 * was && now > 1e-7;
    }
    this.defects.push({
      type: "DROPOUT", tier: dropTier(dur, 20 * Math.log10(around), oneSide), at: t, duration: dur, score: 90,
      detail: j.zero
        ? `sound cut out for ${Math.max(1, Math.round(dur * 1000))} ms mid-note (dead digital silence)`
        : `sound froze for ${Math.max(1, Math.round(dur * 1000))} ms mid-note (the waveform stuck on one value)`,
    });
  }

  private judgeDropout() {
    if (Math.abs(this.dipStart - this.lastStuckDrop) < 0.01) return; // already reported as a frozen-sample dropout
    let diff = 0;
    for (let q = 0; q < 3; q++) diff = Math.max(diff, Math.abs(this.postSum[q]! / 6 - this.dipBefore[q]!));
    // dead-silent gaps never happen by themselves mid-music, so they get more leeway than dips
    const sameSound = diff <= (this.dipWasZero ? DROP_SAME_SOUND_ZERO_DB : DROP_SAME_SOUND_DB);
    const newHit = this.postFirst > this.dipRef + 3; // comes back louder than it left: a new hit
    if (!sameSound || newHit) return;
    const ms = Math.round(this.dipDur * 1000);
    this.defects.push({
      type: "DROPOUT", tier: dropTier(this.dipDur, this.dipRef, false), at: this.dipStart, duration: this.dipDur, score: this.dipDepth,
      detail: `sound cut out for ${ms} ms mid-note (${this.dipMin < -90 ? "dead silence" : `${Math.round(this.dipDepth)} dB down`})`,
    });
  }
}
