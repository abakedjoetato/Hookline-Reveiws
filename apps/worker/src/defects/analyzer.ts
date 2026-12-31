import { NightfallClicks } from "./nightfall-clicks";
/**
 * Sound check: finds the defects an AI song can carry (clicks, vocal
 * shimmer, metallic ringing, clipping, dropouts) and grades each one by how
 * well a listener can actually hear it, using a model of the ear (what the
 * music around a defect masks, in frequency and in time, and the threshold of
 * hearing).
 *
 * Port of the "Suno Defect Detector" desktop app (Emerald Entertainment), so a
 * song graded here gets the same tiers as in the app. Feed it interleaved
 * stereo float samples with push(); finish() returns every defect found.
 */

/**
 * Detector version, the same number the Suno Defect Detector desktop app shows,
 * so a song graded here and in the app gets the same result.
 */
export const DETECTOR_VERSION = "2.5.0";
/** The most relaxed ear setting (Spectre's "Ear: Relaxed"): automatic marks are judged at this */
export const RELAXED_EAR_DB = -4;

export type DefectType = "CLICK" | "SHIMMER" | "RINGING" | "CLIPPING" | "DROPOUT";
export type DefectTier = "UNHEARD" | "LIGHT" | "MEDIUM" | "HEAVY";

export interface Defect {
  type: DefectType;
  tier: DefectTier;
  /** Seconds from the start of the song */
  at: number;
  /** Seconds; 0 for clicks */
  duration: number;
  /**
   * Clicks, shimmer and ringing: dB over the "just noticeable" line (0 = at the
   * edge of hearing). Clipping: flattened samples. Dropout: dB the sound fell.
   */
  score: number;
  /**
   * Still Heavy at the most relaxed setting (ear "Relaxed", -4 dB; Nightfall clicks at sensitivity 0).
   * Only these become automatic marks; the counts and verdict use the normal setting.
   */
  relaxedHeavy?: boolean;
  /** Plain-words detail, e.g. "right channel, loudest near 7 kHz" */
  detail: string;
}

const TIER_ORDER: DefectTier[] = ["UNHEARD", "LIGHT", "MEDIUM", "HEAVY"];
export const tierRank = (t: DefectTier) => TIER_ORDER.indexOf(t);

export interface DefectSettings {
  /** Metallic ringing check (off since detector 2.2: not useful) */
  detectRinging: boolean;
  /** + makes every hearing-based grade pickier, - more relaxed (dB) */
  earOffsetDb: number;
  listenSplAt0dBFS: number;
  maskOffsetDb: number;
  integrationMs: number;
  clickLightAt: number;
  clickMediumAt: number;
  clickHeavyAt: number;
  shimmerSpike: number;
  shimmerFlicker: number;
  shimmerActiveDbfs: number;
  shimmerHfMinDb: number;
  shimmerLight: number;
  shimmerMedium: number;
  shimmerHeavy: number;
  ringPromDb: number;
  ringMinSec: number;
  ringMaxJitterDb: number;
  ringMaxDecayDbPerSec: number;
  ringMaxTogether: number;
  ringLight: number;
  ringMedium: number;
  ringHeavy: number;
  clipMinLevel: number;
  clipLight: number;
  clipMedium: number;
  clipHeavy: number;
  dropDb: number;
  dropMinPrevDbfs: number;
  dropMaxSec: number;
  dropSameSoundDb: number;
  dropSameSoundZeroDb: number;
  highPassHz: number;
  lowPassHz: number;
  candidateDb: number;
  maxNeighbour: number;
  maxRingMs: number;
  maxWidthMs: number;
  maxLeadIn: number;
  /** A click must break the waveform: prediction error at the spot vs. around it */
  clickBreakSnr: number;
  clickBreakIso: number;
  /** More high end after than before (dB) = the start of a hit, not a click */
  clickOnsetDb: number;
  /** snaps/ticks: dB above the high end before AND after; tier steps; longest; how alone */
  /** Nightfall Audio's click check (detector 2.5) */
  nightfallClicks: boolean;
  tickMinDb: number;
  tickMediumDb: number;
  tickHeavyDb: number;
  tickMaxMs: number;
  tickAloneSec: number;
}

export const DEFAULT_DEFECT_SETTINGS: DefectSettings = {
  detectRinging: false,
  earOffsetDb: 0,
  listenSplAt0dBFS: 92,
  maskOffsetDb: -6,
  integrationMs: 8,
  clickLightAt: 0,
  clickMediumAt: 6,
  clickHeavyAt: 12,
  shimmerSpike: 2.5,
  shimmerFlicker: 2.0,
  shimmerActiveDbfs: -50,
  shimmerHfMinDb: -35,
  shimmerLight: -17,
  shimmerMedium: -14,
  shimmerHeavy: -11,
  ringPromDb: 12,
  ringMinSec: 0.6,
  ringMaxJitterDb: 5,
  ringMaxDecayDbPerSec: -60,
  ringMaxTogether: 4,
  ringLight: -6,
  ringMedium: -2,
  ringHeavy: 4,
  clipMinLevel: 0.5,
  clipLight: 16,
  clipMedium: 64,
  clipHeavy: 256,
  dropDb: 25,
  dropMinPrevDbfs: -40,
  dropMaxSec: 0.08,
  dropSameSoundDb: 5,
  dropSameSoundZeroDb: 12,
  highPassHz: 3000,
  lowPassHz: 15000,
  candidateDb: 4,
  maxNeighbour: 0.8,
  maxRingMs: 1.0,
  maxWidthMs: 0.8,
  maxLeadIn: 0.35,
  clickBreakSnr: 12,
  clickBreakIso: 5,
  clickOnsetDb: 6,
  nightfallClicks: true,
  tickMinDb: 10,
  tickMediumDb: 15,
  tickHeavyDb: 20,
  tickMaxMs: 3,
  tickAloneSec: 0.5,
};

/** Raw score → tier, for the types graded against hearing */
function gradeTier(s: DefectSettings, type: DefectType, score: number): DefectTier {
  const x = score + s.earOffsetDb;
  let l: number, m: number, h: number;
  if (type === "CLICK") [l, m, h] = [s.clickLightAt, s.clickMediumAt, s.clickHeavyAt];
  else if (type === "SHIMMER") [l, m, h] = [s.shimmerLight, s.shimmerMedium, s.shimmerHeavy];
  else if (type === "RINGING") [l, m, h] = [s.ringLight, s.ringMedium, s.ringHeavy];
  else return "UNHEARD";
  return x >= h ? "HEAVY" : x >= m ? "MEDIUM" : x >= l ? "LIGHT" : "UNHEARD";
}

/** Score shown to people: dB over the just-noticeable line for that type */
function overHearing(s: DefectSettings, type: DefectType, score: number): number {
  const base = type === "CLICK" ? s.clickLightAt : type === "SHIMMER" ? s.shimmerLight : s.ringLight;
  return Math.round((score - base + s.earOffsetDb) * 10) / 10;
}

// ---------------------------------------------------------------- DSP bits

function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]!; re[i] = re[j]!; re[j] = t;
      t = im[i]!; im[i] = im[j]!; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const xr = re[b]! * cr - im[b]! * ci, xi = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - xr; im[b] = im[a]! - xi; re[a] = re[a]! + xr; im[a] = im[a]! + xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

function pow2Near(n: number) {
  let p = 1;
  while (p * 1.5 < n) p <<= 1;
  return p;
}

function hann(n: number) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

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

// ------------------------------------------------------------ hearing model

/** Zwicker critical band edges (Hz) */
const EDGES = [0, 100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320, 2700, 3150, 3700, 4400, 5300, 6400, 7700, 9500, 12000, 15500, 20500];
const BANDS = 25;
/** Clicks are measured from ~3 kHz up, where they're isolated from the music */
const FIRST_CLICK_BAND = 16;
const bandCentreHz = (b: number) => (b < 0 ? 0 : Math.sqrt(Math.max(EDGES[b]!, 20) * EDGES[b + 1]!));

class Hearing {
  readonly n: number;
  private readonly bandOf: Int8Array;
  private readonly win: Float64Array;
  private readonly winPow: number;
  private readonly spread: Float64Array;
  private readonly ath: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(private readonly sr: number, listenSpl: number) {
    this.n = pow2Near(0.0107 * sr);
    this.re = new Float64Array(this.n);
    this.im = new Float64Array(this.n);
    this.bandOf = new Int8Array(this.n / 2 + 1);
    for (let k = 0; k <= this.n / 2; k++) {
      const f = (k * sr) / this.n;
      let b = -1;
      for (let j = 0; j < BANDS; j++) if (f >= EDGES[j]! && f < EDGES[j + 1]!) { b = j; break; }
      this.bandOf[k] = b;
    }
    this.win = hann(this.n);
    let wp = 0;
    for (let i = 0; i < this.n; i++) wp += this.win[i]! * this.win[i]!;
    this.winPow = wp;
    // Schroeder spreading function, band index ~ Bark
    this.spread = new Float64Array(BANDS * BANDS);
    for (let j = 0; j < BANDS; j++)
      for (let b = 0; b < BANDS; b++) {
        const dz = b - j + 0.474;
        const db = 15.81 + 7.5 * dz - 17.5 * Math.sqrt(1 + dz * dz);
        this.spread[j * BANDS + b] = 10 ** (db / 10);
      }
    // Threshold in quiet (Terhardt); a short burst needs ~14 dB more than a long tone
    this.ath = new Float64Array(BANDS);
    for (let b = 0; b < BANDS; b++) {
      const fk = Math.max(0.05, bandCentreHz(b) / 1000);
      const ath = 3.64 * fk ** -0.8 - 6.5 * Math.exp(-0.6 * (fk - 3.3) ** 2) + 1e-3 * fk ** 4;
      this.ath[b] = 10 ** ((ath + 14 - listenSpl) / 10);
    }
  }

  /** Mean power per band of a music window (Hann), src[start..start+n) */
  musicBands(src: Float32Array, start: number, out: Float64Array) {
    const { n, re, im } = this;
    for (let i = 0; i < n; i++) { re[i] = src[start + i]! * this.win[i]!; im[i] = 0; }
    fft(re, im);
    out.fill(0);
    for (let k = 1; k < n / 2; k++) { const b = this.bandOf[k]!; if (b >= 0) out[b] = out[b]! + re[k]! * re[k]! + im[k]! * im[k]!; }
    const norm = 2 / (n * this.winPow);
    for (let b = 0; b < BANDS; b++) out[b] = out[b]! * norm;
  }

  /** Energy per band of a short burst, as power over the ear's integration time */
  clickBands(src: Float32Array, start: number, count: number, integ: number, out: Float64Array) {
    const { n, re, im } = this;
    for (let i = 0; i < n; i++) { re[i] = i < count ? src[start + i]! : 0; im[i] = 0; }
    fft(re, im);
    out.fill(0);
    for (let k = 1; k < n / 2; k++) { const b = this.bandOf[k]!; if (b >= 0) out[b] = out[b]! + re[k]! * re[k]! + im[k]! * im[k]!; }
    const norm = 2 / n / integ;
    for (let b = 0; b < BANDS; b++) out[b] = out[b]! * norm;
  }

  /** Noise-to-mask ratio (dB); below 0 the music hides it. Bands combine in quadrature. */
  noiseToMask(click: Float64Array, masker: Float64Array, offsetDb: number): { nmr: number; worstBand: number } {
    const off = 10 ** (offsetDb / 10);
    let sum = 0, best = 0, worstBand = -1;
    for (let b = FIRST_CLICK_BAND; b < BANDS; b++) {
      if (EDGES[b]! >= this.sr / 2) break;
      let ex = 0;
      for (let j = 0; j < BANDS; j++) ex += masker[j]! * this.spread[j * BANDS + b]!;
      const thr = Math.max(ex * off, this.ath[b]!);
      const r = click[b]! / thr;
      sum += r * r;
      if (r > best) { best = r; worstBand = b; }
    }
    return { nmr: 10 * Math.log10(Math.sqrt(sum) + 1e-12), worstBand };
  }
}

// ------------------------------------------- shimmer and metallic ringing

type Sink = (type: DefectType, tier: DefectTier, at: number, duration: number, score: number, detail: string) => void;

class SpectralWatcher {
  private readonly ring: Float32Array;
  private readonly ringL: Float32Array;
  private readonly ringR: Float32Array;
  private ringPos = 0;
  private pos = 0;
  // shimmer
  private readonly nS: number;
  private readonly hopS: number;
  private readonly sLo: number;
  private readonly sHi: number;
  private readonly winS: Float64Array;
  private sinceS = 0;
  private amp: Float64Array[];
  private eFull = [0, 0, 0];
  private framesS = 0;
  private hfMaxDb = -200;
  private segSum = 0;
  private segActive = 0;
  private segFrames = 0;
  private readonly segLen: number;
  private runStart = -1;
  private runEnd = 0;
  private runScore = 0;
  private runTier: DefectTier = "UNHEARD";
  private readonly sR: Float64Array;
  private readonly sI: Float64Array;
  private readonly m7 = new Float64Array(7);
  // ringing
  private readonly nR: number;
  private readonly hopR: number;
  private readonly rLo: number;
  private readonly rHi: number;
  private readonly envHalf = 15;
  private readonly winR: Float64Array;
  private sinceR = 0;
  private readonly runLen: Int32Array;
  private readonly runProm: Float64Array;
  private readonly runLastLv: Float64Array;
  private readonly runD: Float64Array;
  private readonly runD2: Float64Array;
  private readonly runStartPos: Float64Array;
  private recent: { f: number; t0: number; t1: number }[] = [];
  private pending: { tier: DefectTier; t0: number; t1: number; score: number; detail: string }[] = [];
  private readonly re: Float64Array;
  private readonly im: Float64Array;

  constructor(private readonly sr: number, private readonly s: DefectSettings, private readonly emit: Sink) {
    this.nS = pow2Near(0.0427 * sr);
    this.hopS = this.nS / 2;
    this.nR = pow2Near(0.0853 * sr);
    this.hopR = this.nR / 2;
    this.ring = new Float32Array(this.nR);
    this.ringL = new Float32Array(this.nR);
    this.ringR = new Float32Array(this.nR);
    this.winS = hann(this.nS);
    this.winR = hann(this.nR);
    this.sLo = Math.ceil((4000 * this.nS) / sr);
    this.sHi = Math.min(this.nS / 2 - 4, Math.trunc((14000 * this.nS) / sr));
    this.amp = [0, 1, 2].map(() => new Float64Array(this.sHi - this.sLo + 1));
    this.segLen = Math.round((2 * sr) / this.hopS);
    this.rLo = Math.ceil((6000 * this.nR) / sr);
    this.rHi = Math.min(this.nR / 2 - this.envHalf - 2, Math.trunc((14000 * this.nR) / sr));
    const nb = this.rHi - this.rLo + 1;
    this.runLen = new Int32Array(nb);
    this.runProm = new Float64Array(nb);
    this.runLastLv = new Float64Array(nb);
    this.runD = new Float64Array(nb);
    this.runD2 = new Float64Array(nb);
    this.runStartPos = new Float64Array(nb);
    this.re = new Float64Array(this.nR);
    this.im = new Float64Array(this.nR);
    this.sR = new Float64Array(this.nS);
    this.sI = new Float64Array(this.nS);
  }

  push(l: number, r: number) {
    this.ringL[this.ringPos] = l;
    this.ringR[this.ringPos] = r;
    this.ring[this.ringPos] = 0.5 * (l + r);
    this.ringPos = (this.ringPos + 1) % this.ring.length;
    this.pos++;
    if (++this.sinceS >= this.hopS && this.pos >= this.nS) { this.sinceS = 0; this.shimmerFrame(); }
    if (this.s.detectRinging && ++this.sinceR >= this.hopR && this.pos >= this.nR) { this.sinceR = 0; this.ringFrame(); }
  }

  finish() {
    this.closeShimmerRun();
    this.flushSegment(true);
    this.closeShimmerRun();
    for (let b = 0; b < this.runLen.length; b++) this.endRun(b);
    this.flushPending(true);
  }

  // ---- shimmer: narrow high spikes that flicker on and off frame to frame
  private shimmerFrame() {
    const { nS, sR, sI, ring } = this;
    const t = this.amp[0]!; this.amp[0] = this.amp[1]!; this.amp[1] = this.amp[2]!; this.amp[2] = t;
    this.eFull[0] = this.eFull[1]!; this.eFull[1] = this.eFull[2]!;
    const newest = this.amp[2]!;
    newest.fill(0);
    let ef = 0;
    const start = (this.ringPos - nS + ring.length) % ring.length;
    // Left and right separately, powers averaged (a mono fold-down invents spikes in wide reverb)
    for (let ch = 0; ch < 2; ch++) {
      const src = ch === 0 ? this.ringL : this.ringR;
      for (let i = 0; i < nS; i++) { sR[i] = src[(start + i) % ring.length]! * this.winS[i]!; sI[i] = 0; }
      fft(sR, sI);
      for (let k = 1; k < nS / 2; k++) ef += 0.5 * (sR[k]! * sR[k]! + sI[k]! * sI[k]!);
      for (let k = this.sLo; k <= this.sHi; k++) newest[k - this.sLo] = newest[k - this.sLo]! + 0.5 * (sR[k]! * sR[k]! + sI[k]! * sI[k]!);
    }
    for (let k = 0; k < newest.length; k++) newest[k] = Math.sqrt(newest[k]!);
    this.eFull[2] = (ef * 2) / (nS * nS * 0.375);
    this.framesS++;
    if (this.framesS < 3) return;

    const a = this.amp[1]!, prev = this.amp[0]!, next = this.amp[2]!, n = a.length, m7 = this.m7;
    let es = 0, eh = 0;
    for (let k = 0; k < n; k++) {
      const v = a[k]!;
      eh += v * v;
      const lo = Math.max(0, k - 3), hi = Math.min(n - 1, k + 3);
      let c = 0;
      for (let j = lo; j <= hi; j++) {
        // insertion sort into m7[0..c)
        const x = a[j]!;
        let p = c++;
        while (p > 0 && m7[p - 1]! > x) { m7[p] = m7[p - 1]!; p--; }
        m7[p] = x;
      }
      const med = m7[c >> 1]!;
      if (v > this.s.shimmerSpike * med && v > this.s.shimmerFlicker * prev[k]! && v > this.s.shimmerFlicker * next[k]!)
        es += v * v - med * med;
    }
    const efNorm = this.eFull[1]!;
    const ehNorm = (eh * 2) / (nS * nS * 0.375);
    const hfDb = 10 * Math.log10(ehNorm + 1e-20);
    if (hfDb > this.hfMaxDb) this.hfMaxDb = hfDb;
    const active =
      10 * Math.log10(efNorm + 1e-20) > this.s.shimmerActiveDbfs &&
      hfDb > this.hfMaxDb - 45 &&
      10 * Math.log10(ehNorm / (efNorm + 1e-20) + 1e-20) > this.s.shimmerHfMinDb;
    if (active) { this.segSum += es / (eh + 1e-20); this.segActive++; }
    this.segFrames++;
    if (this.segFrames >= this.segLen) this.flushSegment(false);
  }

  private flushSegment(partial: boolean) {
    if (this.segFrames === 0) return;
    const segEnd = (this.pos - this.hopS * 1.5) / this.sr;
    const segStart = segEnd - (this.segFrames * this.hopS) / this.sr;
    let tier: DefectTier = "UNHEARD";
    let score = -99;
    if (this.segActive > Math.floor(this.segFrames / 3) && (!partial || this.segFrames > Math.floor(this.segLen / 2))) {
      score = 10 * Math.log10(this.segSum / this.segActive + 1e-12);
      tier = gradeTier(this.s, "SHIMMER", score);
    }
    this.segSum = 0; this.segActive = 0; this.segFrames = 0;
    if (tier === "UNHEARD") { this.closeShimmerRun(); return; }
    if (this.runStart < 0) { this.runStart = segStart; this.runTier = tier; this.runScore = score; }
    else {
      if (tierRank(tier) > tierRank(this.runTier)) this.runTier = tier;
      if (score > this.runScore) this.runScore = score;
    }
    this.runEnd = segEnd;
  }

  private closeShimmerRun() {
    if (this.runStart < 0) return;
    this.emit("SHIMMER", this.runTier, Math.max(0, this.runStart), this.runEnd - this.runStart, this.runScore, "high-frequency sparkle on vocals/cymbals");
    this.runStart = -1;
  }

  // ---- ringing: a steady narrow tone above 6 kHz sitting on the music
  private ringFrame() {
    const { nR, re, im, ring, envHalf } = this;
    const start = (this.ringPos - nR + ring.length) % ring.length;
    for (let i = 0; i < nR; i++) { re[i] = ring[(start + i) % ring.length]! * this.winR[i]!; im[i] = 0; }
    fft(re, im);
    const kA = this.rLo - envHalf, kB = this.rHi + envHalf;
    const db = new Float64Array(kB - kA + 1);
    let ef = 0;
    for (let k = 1; k < nR / 2; k++) ef += re[k]! * re[k]! + im[k]! * im[k]!;
    ef = (ef * 2) / (nR * nR * 0.375);
    for (let k = kA; k <= kB; k++) db[k - kA] = 10 * Math.log10(re[k]! * re[k]! + im[k]! * im[k]! + 1e-20);
    const active = 10 * Math.log10(ef + 1e-20) > this.s.shimmerActiveDbfs;
    const pre = new Float64Array(db.length + 1);
    for (let i = 0; i < db.length; i++) pre[i + 1] = pre[i]! + db[i]!;
    const nb = this.rHi - this.rLo + 1;
    const isPk = new Uint8Array(nb), prom = new Float64Array(nb);
    for (let b = 0; b < nb; b++) {
      const i = b + envHalf;
      const env = (pre[i + envHalf + 1]! - pre[i - envHalf]!) / (2 * envHalf + 1);
      prom[b] = db[i]! - env;
      isPk[b] = active && prom[b]! > this.s.ringPromDb && db[i]! >= db[i - 1]! && db[i]! >= db[i + 1]! ? 1 : 0;
    }
    const need = Math.round((this.s.ringMinSec * this.sr) / this.hopR);
    for (let b = 0; b < nb; b++) {
      const near = isPk[b]! || (b > 0 && isPk[b - 1]!) || (b < nb - 1 && isPk[b + 1]!);
      if (!near) { this.endRun(b); continue; }
      let lv = db[b + envHalf]!;
      if (b > 0) lv = Math.max(lv, db[b - 1 + envHalf]!);
      if (b < nb - 1) lv = Math.max(lv, db[b + 1 + envHalf]!);
      let pr = prom[b]!;
      if (b > 0) pr = Math.max(pr, prom[b - 1]!);
      if (b < nb - 1) pr = Math.max(pr, prom[b + 1]!);
      if (this.runLen[b]! === 0) { this.runStartPos[b] = this.pos - nR / 2; this.runProm[b] = 0; this.runD[b] = 0; this.runD2[b] = 0; }
      else { const d = lv - this.runLastLv[b]!; this.runD[b] = this.runD[b]! + d; this.runD2[b] = this.runD2[b]! + d * d; }
      this.runLastLv[b] = lv;
      this.runProm[b] = this.runProm[b]! + pr;
      this.runLen[b] = this.runLen[b]! + 1;
      if (this.runLen[b]! > need * 20) this.endRun(b);
    }
    this.flushPending(false);
  }

  private endRun(b: number) {
    const n = this.runLen[b]!;
    this.runLen[b] = 0;
    const need = Math.round((this.s.ringMinSec * this.sr) / this.hopR);
    if (n < need) return;
    const meanD = this.runD[b]! / (n - 1);
    const sd = Math.sqrt(Math.max(0, this.runD2[b]! / (n - 1) - meanD * meanD));
    if (sd > this.s.ringMaxJitterDb) return; // a played note, not a steady artefact
    if ((meanD * this.sr) / this.hopR < this.s.ringMaxDecayDbPerSec) return; // dies away like a struck note
    const f = ((b + this.rLo) * this.sr) / this.nR;
    const cbBins = (25 + 75 * (1 + 1.4 * (f / 1000) ** 2) ** 0.69) / (this.sr / this.nR);
    const tnr = this.runProm[b]! / n - 10 * Math.log10(cbBins);
    const t0 = this.runStartPos[b]! / this.sr, t1 = t0 + (n * this.hopR) / this.sr;
    this.recent = this.recent.filter((r) => r.t1 >= t0 - 5);
    if (this.recent.some((r) => Math.abs(r.f - f) < (4 * this.sr) / this.nR && r.t0 < t1 && t0 < r.t1)) return;
    this.recent.push({ f, t0, t1 });
    this.pending.push({ tier: gradeTier(this.s, "RINGING", tnr), t0, t1, score: tnr, detail: `steady whistle at ${(f / 1000).toFixed(2)} kHz` });
  }

  /** Many tones starting together is a bright played note (a harmonic stack), not an artefact */
  private flushPending(all: boolean) {
    const now = this.pos / this.sr;
    let i = 0;
    while (i < this.pending.length) {
      const p = this.pending[i]!;
      if (!all && p.t1 > now - 0.6) { i++; continue; }
      const together = this.pending.filter((q) => Math.abs(q.t0 - p.t0) < 0.12).length;
      this.pending.splice(i, 1);
      if (together >= this.s.ringMaxTogether) {
        this.pending = this.pending.filter((q) => Math.abs(q.t0 - p.t0) >= 0.12);
        i = 0;
        continue;
      }
      this.emit("RINGING", p.tier, p.t0, p.t1 - p.t0, p.score, p.detail);
    }
  }
}

// ------------------------------------------------------------ the analyser

export class DefectAnalyzer {
  readonly defects: Defect[] = [];
  private readonly s: DefectSettings;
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
  private readonly wRise: number;
  private readonly wCtx: number;
  private readonly wClick: number;
  private readonly wInt: number;
  private readonly hear: Hearing;
  private readonly spec: SpectralWatcher;
  private readonly ps: Float64Array[];
  private readonly cBands = new Float64Array(BANDS);
  private readonly mPre = new Float64Array(BANDS);
  private readonly mPost = new Float64Array(BANDS);
  private readonly mFar = new Float64Array(BANDS);
  private readonly mMask = new Float64Array(BANDS);
  // clipping
  private clipPrev = [NaN, NaN];
  private clipRun = [0, 0];
  private clipStart = -1;
  private clipLast = 0;
  private clipSamples = 0;
  private clipMaxRun = 0;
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

  constructor(readonly sampleRate: number, settings: Partial<DefectSettings> = {}) {
    const sr = sampleRate;
    this.s = { ...DEFAULT_DEFECT_SETTINGS, ...settings };
    const lpf = Math.min(this.s.lowPassHz, 0.4 * sr);
    this.filt = [0, 1].map(() => [
      Biquad.highPass(sr, this.s.highPassHz, 0.5412),
      Biquad.highPass(sr, this.s.highPassHz, 1.3066),
      Biquad.lowPass(sr, lpf, 0.5412),
      Biquad.lowPass(sr, lpf, 1.3066),
    ]);
    this.wBg = Math.trunc(0.025 * sr);
    this.wGuard = Math.trunc(0.002 * sr);
    this.wNms = Math.trunc(0.005 * sr);
    this.wRise = Math.trunc(0.001 * sr);
    this.cap = Math.trunc(sr * 2);
    this.hb = [new Float32Array(this.cap), new Float32Array(this.cap)];
    this.raw = [new Float32Array(this.cap), new Float32Array(this.cap)];
    this.ps = [new Float64Array(this.cap + 1), new Float64Array(this.cap + 1)];
    this.hear = new Hearing(sr, this.s.listenSplAt0dBFS);
    this.wClick = Math.max(4, Math.trunc(0.00075 * sr));
    this.wInt = Math.trunc((this.s.integrationMs / 1000) * sr);
    this.wCtx = Math.max(this.wBg, this.wGuard + 3 * this.hear.n) + 4;
    this.dLen = Math.max(1, Math.trunc(0.005 * sr));
    this.dLp = Biquad.lowPass(sr, 300, 0.707);
    this.dHp = Biquad.highPass(sr, 3000, 0.707);
    this.nf = new NightfallClicks(sr, (h) => {
      const ms = ((h.b - h.a) * 1000) / sr;
      this.add({
        type: "CLICK",
        tier: NightfallClicks.tierOf(h),
        at: h.a / sr,
        duration: 0,
        score: h.excess,
        detail: `waveform breaks where the music predicts it, ${h.excess.toFixed(1)} dB past the click line, ${ms.toFixed(2)} ms${h.chans === 3 ? ", both sides" : h.chans === 1 ? ", left" : ", right"} (Nightfall click check)`,
      }, true, NightfallClicks.heavyWhenRelaxed(h));
    });
    this.spec = new SpectralWatcher(sr, this.s, (type, tier, at, duration, score, detail) =>
      this.add({ type, tier, at, duration, score, detail }),
    );
  }

  private nf!: NightfallClicks;

  private add(d: Defect, graded = false, relaxedHeavy?: boolean) {
    // the same click found by two checks (Nightfall's and ours) is reported once
    if (d.type === "CLICK" && this.defects.some((o) => o.type === "CLICK" && Math.abs(o.at - d.at) < 0.005)) return;
    d.at = Math.round(Math.max(0, d.at) * 1000) / 1000;
    d.duration = Math.round(d.duration * 1000) / 1000;
    if (graded) {
      d.relaxedHeavy = relaxedHeavy ?? d.tier === "HEAVY";
      d.score = Math.round(d.score * 10) / 10;
    } else if (d.type === "CLICK" || d.type === "SHIMMER" || d.type === "RINGING") {
      d.relaxedHeavy = gradeTier({ ...this.s, earOffsetDb: RELAXED_EAR_DB }, d.type, d.score) === "HEAVY";
      d.score = overHearing(this.s, d.type, d.score);
    } else {
      d.relaxedHeavy = d.tier === "HEAVY";
      d.score = Math.round(d.score);
    }
    this.defects.push(d);
  }

  /** Interleaved samples (stereo, or mono when channels is 1) */
  push(data: Float32Array, channels = 2) {
    const frames = Math.floor(data.length / channels);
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
      this.spec.push(l, r);
      this.clip(0, l);
      this.clip(1, r);
      const mono = 0.5 * (l + r), lo = this.dLp.run(mono), hi = this.dHp.run(mono), mid = mono - lo - hi;
      this.dAcc += 0.5 * (l * l + r * r);
      this.dB[0] = this.dB[0]! + lo * lo; this.dB[1] = this.dB[1]! + mid * mid; this.dB[2] = this.dB[2]! + hi * hi;
      // sample-accurate: the sound going dead silent (both sides) in the middle of music
      this.stuck(0, l);
      this.stuck(1, r);
      if (this.s.nightfallClicks) this.nf.push(this.streamPos, l, r);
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
    this.nf.flush();
    this.spec.finish();
    this.closeClip();
    this.dipFrames = -1;
    this.defects.sort((a, b) => a.at - b.at);
    return this.defects;
  }

  get seconds() {
    return this.streamPos / this.sampleRate;
  }

  private compact() {
    const keepFrom = this.nextScan - this.wCtx - 4;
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
    const { wBg, wGuard, wNms, wCtx, s, sampleRate: sr } = this;
    const end = this.baseIndex + this.len - (final ? 0 : wCtx + 2);
    const start = Math.max(this.nextScan, this.baseIndex + (final ? 0 : wCtx + 2));
    if (end <= start) return;
    this.prefix();
    const candLin = 10 ** (s.candidateDb / 10);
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
        if (v * v < candLin * bg) continue;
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
        // Tuned on 44 real songs with planted clicks (detector 2.2): the old shape tests (alone,
        // over fast, narrow) threw away real clicks under busy music, so the decision is now:
        // 1. not the start of a hit: after a hit there is suddenly a lot more high end
        {
          const g = Math.trunc(0.001 * sr), w = Math.trunc(0.012 * sr);
          if (i - g - w >= 0 && i + g + w <= len) {
            const onsetDb = 10 * Math.log10((this.energy(c, i + g, i + g + w) / w + 1e-14) / (this.energy(c, i - g - w, i - g) / w + 1e-14));
            if (onsetDb > s.clickOnsetDb) continue;
          }
        }
        // 2. it breaks the waveform: it jumps off what the music before predicts, for a sample or two
        const brk = this.breaks(c, i);
        if (brk.snr < s.clickBreakSnr || brk.iso < s.clickBreakIso) continue;
        // how sharp the edge is
        let rb = i;
        while (rb > i - this.wRise && rb > 0 && Math.abs(h[rb]!) > 0.1 * v) rb--;
        const riseMs = ((i - rb) * 1000) / sr;
        const { nmr, worstBand } = this.perceive(c, i);
        this.lastEmit = gi;
        const where = worstBand >= 0 ? `, loudest near ${(bandCentreHz(worstBand) / 1000).toFixed(1)} kHz` : "";
        this.add({
          type: "CLICK",
          tier: gradeTier(s, "CLICK", nmr),
          at: gi / sr,
          duration: 0,
          score: nmr,
          detail: `${c === 0 ? "left" : "right"} channel, ${riseMs < 0.1 ? "razor-sharp" : riseMs < 0.3 ? "sharp" : "soft"} edge${where}`,
        });
        break;
      }
    }
    this.tickScan(start, end);
    if (final) this.flushTicks(Infinity);
    this.nextScan = end;
  }

  // ---------------------------------------------------------------- snaps / ticks (detector 2.3)
  // The pops heard in Suno songs "like scissors, a finger snap, a Snapple lid": a bright burst of
  // 1-3 ms standing far above the high end both BEFORE and AFTER it (a drum hit keeps going; a
  // snap is gone). Snaps in quick rolls (stutters, glitch hats) are music, so only lone ones count.
  // Tuned on "I heard a click" captures: 5 of 8 presses, ~2.5 flags per normal song vs 13 on the bad one.
  private pendingTicks: { t: number; db: number; widthMs: number }[] = [];
  private recentTicks: number[] = [];
  private lastTickPeak = -1e12;

  private tickScan(start: number, end: number) {
    const sr = this.sampleRate, s = this.s;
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
      if (db < s.tickMinDb) continue;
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
      if (widthMs <= s.tickMaxMs) this.pendingTicks.push({ t, db, widthMs });
    }
    this.flushTicks(this.streamPos / sr - 0.6);
  }

  private flushTicks(upTo: number) {
    const s = this.s;
    const keep: { t: number; db: number; widthMs: number }[] = [];
    for (const p of this.pendingTicks) {
      if (p.t > upTo) { keep.push(p); continue; }
      if (this.recentTicks.some((t) => t !== p.t && Math.abs(t - p.t) < s.tickAloneSec)) continue;
      const tier: DefectTier = p.db >= s.tickHeavyDb ? "HEAVY" : p.db >= s.tickMediumDb ? "MEDIUM" : "LIGHT";
      this.add({
        type: "CLICK",
        tier,
        at: p.t,
        duration: 0,
        score: p.db,
        detail: `snap / tick (${p.widthMs.toFixed(1)} ms, ${p.db.toFixed(0)} dB above the music around it)`,
      }, true, p.db + RELAXED_EAR_DB >= s.tickHeavyDb);
    }
    this.pendingTicks = keep;
    if (Number.isFinite(upTo)) this.recentTicks = this.recentTicks.filter((t) => t >= upTo - 2);
  }

  private lpcSeg: Float64Array | null = null;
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
    }
    const seg = this.lpcSeg, res = this.lpcRes!, A = this.lpcA, T = this.lpcTmp, R = this.lpcR;
    const keep = { snr: 99, iso: 99 }; // too close to the edge to judge: keep it
    const a0 = i - search - look - ctx, end = i + search + look;
    if (a0 - order < 0 || end >= this.len) return keep;
    const x = this.raw[c]!;
    for (let k = 0; k < ctx; k++) seg[k] = x[a0 + k]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (ctx - 1)));
    for (let lag = 0; lag <= order; lag++) {
      let acc = 0;
      for (let k = lag; k < ctx; k++) acc += seg[k]! * seg[k - lag]!;
      R[lag] = acc;
    }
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

  /** How far the click at buffer index i rises above what the music around it hides */
  private perceive(c: number, i: number) {
    const { hear, wGuard, len } = this;
    const n = hear.n;
    let c0 = i - Math.floor(this.wClick / 3), cn = this.wClick;
    if (c0 < 0) c0 = 0;
    if (c0 + cn > len) cn = len - c0;
    hear.clickBands(this.hb[c]!, c0, cn, this.wInt, this.cBands);
    const preS = i - wGuard - n, postS = i + wGuard;
    const havePre = preS >= 0, havePost = postS + n <= len;
    if (havePre) hear.musicBands(this.raw[c]!, preS, this.mPre);
    if (havePost) hear.musicBands(this.raw[c]!, postS, this.mPost);
    if (!havePre) this.mPre.set(this.mPost);
    if (!havePost) this.mPost.set(this.mPre);
    const farS = preS - n, haveFar = farS >= 0;
    if (haveFar) hear.musicBands(this.raw[c]!, farS, this.mFar);
    for (let b = 0; b < BANDS; b++) {
      const sim = Math.min(this.mPre[b]!, this.mPost[b]!); // music playing through the click
      const fwd = this.mPre[b]! * 0.5; // forward masking (-3 dB)
      const fwd2 = haveFar ? this.mFar[b]! * 0.1 : 0; // 10-20 ms back (-10 dB)
      const bwd = this.mPost[b]! * 0.3; // backward masking is weaker (-5 dB)
      this.mMask[b] = Math.max(sim, fwd, fwd2, bwd);
    }
    return hear.noiseToMask(this.cBands, this.mMask, this.s.maskOffsetDb);
  }

  private clip(c: number, x: number) {
    const sr = this.sampleRate;
    if (x === this.clipPrev[c]! && Math.abs(x) >= this.s.clipMinLevel) this.clipRun[c] = this.clipRun[c]! + 1;
    else {
      if (this.clipRun[c]! >= 2) {
        // 3+ identical samples at a high level = a flat top
        const t = (this.streamPos - this.clipRun[c]!) / sr;
        if (this.clipStart >= 0 && t - this.clipLast > 0.1) this.closeClip();
        if (this.clipStart < 0) { this.clipStart = t; this.clipSamples = 0; this.clipMaxRun = 0; }
        this.clipSamples += this.clipRun[c]! + 1;
        this.clipMaxRun = Math.max(this.clipMaxRun, this.clipRun[c]! + 1);
        this.clipLast = t;
      }
      this.clipRun[c] = 0;
    }
    this.clipPrev[c] = x;
    if (c === 1 && this.clipStart >= 0 && this.streamPos / sr - this.clipLast > 0.1) this.closeClip();
  }

  private closeClip() {
    if (this.clipStart < 0) return;
    const n = this.clipSamples, s = this.s;
    const tier: DefectTier = n >= s.clipHeavy ? "HEAVY" : n >= s.clipMedium ? "MEDIUM" : n >= s.clipLight ? "LIGHT" : "UNHEARD";
    const st = this.clipStart;
    this.clipStart = -1;
    this.add({ type: "CLIPPING", tier, at: st, duration: Math.max(0, this.clipLast - st), score: n, detail: `${n} squared-off samples (longest run ${this.clipMaxRun})` });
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
        if (db - this.dipMin > 15 && dur <= this.s.dropMaxSec) {
          // came back suddenly: check what follows
          this.dipDur = dur; this.dipDepth = Math.min(90, this.dipRef - this.dipMin); this.dipWasZero = false;
          this.postFrames = 1; this.postFirst = db; this.postSum[0] = b0; this.postSum[1] = b1; this.postSum[2] = b2;
        }
        this.dipFrames = -1;
      } else if (this.dipFrames * fs > this.s.dropMaxSec) this.dipFrames = -1; // a real stop in the music
    } else if (this.dHistN >= 4) {
      let prevAvg = 0;
      for (let k = 0; k < 4; k++) prevAvg += this.dHist[k]!;
      prevAvg /= 4;
      const last = this.dHist[(this.dHistN - 1) % 4]!;
      // a steady level, then gone within one 5 ms frame
      if (last > this.s.dropMinPrevDbfs && Math.abs(last - prevAvg) < 4 && db < last - this.s.dropDb) {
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
    if (dur < 0.001 || dur > this.s.dropMaxSec || this.postFrames >= 0) return;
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
    if (lv < this.s.dropMinPrevDbfs) return; // it was already quiet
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
        if (!plateau && runLen <= this.s.dropMaxSec * sr) {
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
    let tier: DefectTier = dur >= 0.03 ? "HEAVY" : dur >= 0.01 ? "MEDIUM" : "LIGHT";
    if (20 * Math.log10(around) < -30 && tier !== "LIGHT") tier = TIER_ORDER[tierRank(tier) - 1]!;
    this.add({
      type: "DROPOUT", tier, at: t, duration: dur, score: 90,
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
    const sameSound = diff <= (this.dipWasZero ? this.s.dropSameSoundZeroDb : this.s.dropSameSoundDb);
    const newHit = this.postFirst > this.dipRef + 3; // comes back louder than it left: a new hit
    if (!sameSound || newHit) return;
    let tier: DefectTier = this.dipDur >= 0.03 ? "HEAVY" : this.dipDur >= 0.01 ? "MEDIUM" : "LIGHT";
    if (this.dipRef < -30 && tier !== "LIGHT") tier = TIER_ORDER[tierRank(tier) - 1]!;
    const ms = Math.round(this.dipDur * 1000);
    this.add({
      type: "DROPOUT", tier, at: this.dipStart, duration: this.dipDur, score: this.dipDepth,
      detail: `sound cut out for ${ms} ms mid-note (${this.dipMin < -90 ? "dead silence" : `${Math.round(this.dipDepth)} dB down`})`,
    });
  }
}
