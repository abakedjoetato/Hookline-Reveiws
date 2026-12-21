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
  /** Plain-words detail, e.g. "right channel, loudest near 7 kHz" */
  detail: string;
}

const TIER_ORDER: DefectTier[] = ["UNHEARD", "LIGHT", "MEDIUM", "HEAVY"];
export const tierRank = (t: DefectTier) => TIER_ORDER.indexOf(t);

export interface DefectSettings {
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
  highPassHz: number;
  lowPassHz: number;
  candidateDb: number;
  maxNeighbour: number;
  maxRingMs: number;
  maxWidthMs: number;
  maxLeadIn: number;
}

export const DEFAULT_DEFECT_SETTINGS: DefectSettings = {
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
  dropMaxSec: 0.3,
  highPassHz: 3000,
  lowPassHz: 15000,
  candidateDb: 4,
  maxNeighbour: 0.8,
  maxRingMs: 1.0,
  maxWidthMs: 0.8,
  maxLeadIn: 0.35,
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
    if (++this.sinceR >= this.hopR && this.pos >= this.nR) { this.sinceR = 0; this.ringFrame(); }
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
    this.spec = new SpectralWatcher(sr, this.s, (type, tier, at, duration, score, detail) =>
      this.add({ type, tier, at, duration, score, detail }),
    );
  }

  private add(d: Defect) {
    d.at = Math.round(Math.max(0, d.at) * 1000) / 1000;
    d.duration = Math.round(d.duration * 1000) / 1000;
    if (d.type === "CLICK" || d.type === "SHIMMER" || d.type === "RINGING") d.score = overHearing(this.s, d.type, d.score);
    else d.score = Math.round(d.score);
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
      this.dAcc += 0.5 * (l * l + r * r);
      if (++this.dN === this.dLen) { this.dropFrame(10 * Math.log10(this.dAcc / this.dN + 1e-20)); this.dAcc = 0; this.dN = 0; }
      this.streamPos++;
    }
    this.scan(false);
  }

  /** Ends the song; returns every defect, in time order */
  finish(): Defect[] {
    this.scan(true);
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
        // a click is alone: nothing within +-25 ms (outside +-2 ms) nearly as big
        let side = 0;
        for (let k = Math.max(0, i - wBg); k < i - wGuard; k++) { const o = Math.abs(h[k]!); if (o > side) side = o; }
        for (let k = i + wGuard; k < Math.min(len, i + wBg); k++) { const o = Math.abs(h[k]!); if (o > side) side = o; }
        if (side >= s.maxNeighbour * v) continue;
        // and over fast: musical transients ring longer
        let ringEnd = i;
        const rl = Math.min(len, i + Math.trunc(0.003 * sr));
        for (let k = i; k < rl; k++) if (Math.abs(h[k]!) > 0.3 * v) ringEnd = k;
        if (((ringEnd - i) * 1000) / sr >= s.maxRingMs) continue;
        // burst width on a 0.2 ms RMS envelope, with a clean lead-in
        const hw = Math.trunc(0.005 * sr), sm = Math.max(1, Math.trunc(0.0002 * sr));
        const s0 = Math.max(sm, i - hw), s1 = Math.min(len - sm, i + hw);
        if (s1 - s0 < 8) continue;
        const env = new Float64Array(s1 - s0);
        let kmax = 0, emax = 0;
        for (let k = s0; k < s1; k++) {
          const e = Math.sqrt(this.energy(c, k - Math.floor(sm / 2), k + Math.floor(sm / 2) + 1) / (sm + 1));
          env[k - s0] = e;
          if (e > emax) { emax = e; kmax = k - s0; }
        }
        const bgr = Math.sqrt(bg);
        const th = Math.max(0.3 * emax, 2 * bgr);
        let a = kmax, b = kmax;
        while (a > 0 && env[a]! > th) a--;
        while (b < env.length - 1 && env[b]! > th) b++;
        const widthMs = ((b - a) * 1000) / sr;
        let preMax = 0;
        for (let k = 0; k < Math.max(1, a - sm); k++) if (env[k]! > preMax) preMax = env[k]!;
        if (widthMs >= s.maxWidthMs || preMax >= Math.max(s.maxLeadIn * emax, 2.5 * bgr)) continue;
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
    this.nextScan = end;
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

  private dropFrame(db: number) {
    const fs = this.dLen / this.sampleRate;
    if (this.dipFrames >= 0) {
      this.dipFrames++;
      this.dipMin = Math.min(this.dipMin, db);
      if (db > this.dipRef - 12) {
        const dur = (this.dipFrames - 1) * fs;
        const depth = Math.min(90, this.dipRef - this.dipMin);
        if (db - this.dipMin > 15) {
          // came back suddenly
          let tier: DefectTier = dur >= 0.05 ? "HEAVY" : dur >= 0.01 ? "MEDIUM" : "LIGHT";
          if (this.dipRef < -30 && tier !== "LIGHT") tier = TIER_ORDER[tierRank(tier) - 1]!;
          const ms = Math.round(dur * 1000);
          this.add({ type: "DROPOUT", tier, at: this.dipStart, duration: dur, score: depth, detail: `sound cut out for ${ms} ms (${this.dipMin < -90 ? "dead silence" : `${Math.round(depth)} dB down`})` });
        }
        this.dipFrames = -1;
      } else if (this.dipFrames * fs > this.s.dropMaxSec) this.dipFrames = -1; // a real stop in the music
    } else if (this.dHistN >= 4) {
      let prevAvg = 0;
      for (let k = 0; k < 4; k++) prevAvg += this.dHist[k]!;
      prevAvg /= 4;
      const last = this.dHist[(this.dHistN - 1) % 4]!;
      if (last > this.s.dropMinPrevDbfs && last > prevAvg - 6 && db < last - this.s.dropDb) {
        this.dipFrames = 1;
        this.dipRef = last;
        this.dipMin = db;
        this.dipStart = (this.streamPos - this.dLen) / this.sampleRate;
      }
    }
    this.dHist[this.dHistN % 4] = db;
    this.dHistN++;
  }
}
