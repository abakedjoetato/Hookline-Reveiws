import { inflateRawSync } from "zlib";
import { autocorrelate } from "./hearing";
import { HeardTest } from "./heard";
import { SUNO_CLICK_MODEL } from "./suno-click-model";

/**
 * Finds the clicks and pops a music generator bakes into the sound, as well as plain
 * digital clicks, also after the song became an MP3. Ported from Spectre 2.6
 * (SunoClicks.cs), same numbers, same trained model:
 *
 *  1. Predict every sample from the 24 before it. A click is where the sound stops being predictable for under 3 ms.
 *  2. Measure 148 things about each such spot: how sharp, how alone, how it stands out before and after.
 *  3. Trained decision trees throw out the clear non-clicks; a small trained network judges the rest from the waveform.
 *  4. HeardTest measures whether a listener hears it over the music.
 *
 * The model was trained at 48 kHz, so other rates are converted first. Runs in blocks of about
 * a second with sound kept from either side.
 */
export interface SunoClick {
  /** Seconds into the song */
  time: number;
  /** How long it lasts */
  ms: number;
  /** 1 = left, 2 = right, 3 = both */
  channels: number;
  /** 0 to 1, how sure the model is */
  score: number;
  /** dB over the "definitely heard" line */
  heardDb: number;
  /** Where it is most exposed */
  peakHz: number;
}

const P = 24, B = 2048, H = 1024, W = 1024, NF = 148, RATE = 48_000;
const GATE = 3.5;
const MARGIN = 8 * 1024, BLOCK = 46 * 1024, SIZE = BLOCK + 2 * MARGIN;
/** Under this the trees are sure it's no click, and the network isn't asked */
const SCREEN = 0.05;
/** From here up the model leans towards "a click" */
const LEANS = 0.731;
const MS1 = RATE / 1000, MAX_LEN = 3 * MS1;

const db = (v: number) => (v <= 1e-12 ? -240 : 20 * Math.log10(v));
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const lim = (v: number) => (v < -60 ? -60 : v > 60 ? 60 : v);

interface Hit { a: number; b: number; score: number; chan: number; heard: number; hz: number }

/** Push the song sample by sample; clicks come out of `found` a second or two later */
export class SunoClicks {
  private readonly heard: HeardTest;
  private readonly rs: [Resampler, Resampler] | null;
  private readonly buf = [new Float32Array(SIZE), new Float32Array(SIZE)];
  private len = 0;
  private bufStart = 0;
  private doneTo = 0;
  /** Found, but the next second could still show it is part of a roll */
  private waiting: Hit[] = [];
  private recent: number[] = [];
  private finder: ClickFinder | null = null;

  constructor(sampleRate: number, listenSpl: number, private readonly found: (c: SunoClick) => void) {
    this.heard = new HeardTest(RATE, listenSpl);
    const sr = Math.round(sampleRate);
    this.rs = sr === RATE ? null : [new Resampler(sr, RATE), new Resampler(sr, RATE)];
  }

  push(l: number, r: number) {
    if (!this.rs) { this.add(l, r); return; }
    const [a, b] = this.rs;
    const n = a.push(l);
    b.push(r);
    for (let i = 0; i < n; i++) this.add(a.out[i]!, b.out[i]!);
  }

  /** Judge everything still held (the song ended) */
  flush() {
    if (this.len > 0) this.process(true);
    this.len = 0;
  }

  private add(l: number, r: number) {
    this.buf[0]![this.len] = l;
    this.buf[1]![this.len] = r;
    if (++this.len === SIZE) this.process(false);
  }

  private process(final: boolean) {
    const n = this.len, coreTo = this.bufStart + n - (final ? 0 : MARGIN);
    const x = this.buf.map((b) => b.subarray(0, n));
    const finder = (this.finder ??= new ClickFinder());
    const same = x[0]!.every((v, i) => v === x[1]![i]);
    const left = finder.clicksIn(x[0]!);
    const per = [left, same ? left : finder.clicksIn(x[1]!)];
    const all: Hit[] = [];
    for (let c = 0; c < 2; c++)
      for (const h of per[c]!) {
        const a = h.a + this.bufStart;
        if (a < this.doneTo || a >= coreTo) continue;
        const heard = this.heard.judge(x[c]!, x[1 - c]!, n, h.a, h.b);
        all.push({ a, b: h.b + this.bufStart, score: h.score, chan: 1 << c, heard, hz: this.heard.peakHz });
      }
    all.sort((p, q) => p.a - q.a || p.chan - q.chan);
    for (const m of all) {
      // Pieces of one click, or the same click in both channels, join when under 3 ms apart
      const t = this.waiting[this.waiting.length - 1];
      if (t && m.a <= t.b + MAX_LEN) {
        t.b = Math.max(t.b, m.b);
        t.chan |= m.chan;
        t.score = Math.max(t.score, m.score);
        if (m.heard > t.heard) { t.heard = m.heard; t.hz = m.hz; }
      } else {
        this.waiting.push(m);
        this.recent.push(m.a);
      }
    }
    // More than 8 within a second either side follow the music (chip sounds, hard synths, glitch rolls): left out
    const ready = final ? Infinity : coreTo - RATE;
    while (this.waiting.length && this.waiting[0]!.a < ready) {
      const h = this.waiting.shift()!;
      if (this.recent.filter((q) => q >= h.a - RATE && q <= h.a + RATE).length > 9) continue;
      this.found({ time: h.a / RATE, ms: ((h.b - h.a) * 1000) / RATE, channels: h.chan, score: h.score, heardDb: h.heard, peakHz: h.hz });
    }
    if (final) return;
    this.recent = this.recent.filter((q) => q >= ready - RATE);
    this.doneTo = coreTo;
    const drop = n - 2 * MARGIN;
    for (const b of this.buf) b.copyWithin(0, drop, n);
    this.len = 2 * MARGIN;
    this.bufStart += drop;
  }
}

/** Finds the clicks in one channel of one block; holds the working arrays so they aren't made anew each second */
class ClickFinder {
  private readonly model = ClickModel.get();
  private readonly spectrum = new Spectrum();
  private readonly res = new Float32Array(SIZE);
  private readonly bres = new Float32Array(SIZE);
  private readonly cr = new Float64Array(SIZE + 1);
  private readonly cx = new Float64Array(SIZE + 1);
  private readonly win = new Float64Array(B);
  private readonly sigma = new Float64Array(Math.trunc(SIZE / W) + 2);
  private readonly f = new Float32Array(NF);
  private readonly nwin = new Float32Array(1024);
  private readonly loud = new Int32Array(101 * MS1 + MAX_LEN + 64);

  constructor() {
    for (let i = 0; i < B; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (B - 1));
  }

  /** res = how far each sample is from what the 24 before it predict; bres = the same from the 24 after it */
  private predict(x: Float32Array) {
    const { res, bres, win } = this, n = x.length;
    res.fill(0);
    bres.fill(0);
    const w = new Float64Array(B), r = new Float64Array(P + 1), a = new Float64Array(P + 1), tmp = new Float64Array(P + 1);
    for (let s = 0; s + B <= n || s === 0; s += H) {
      const len = Math.min(B, n - s), last = s + B >= n;
      for (let i = 0; i < len; i++) w[i] = x[s + i]! * win[Math.trunc((i * (B - 1)) / Math.max(1, len - 1))]!;
      autocorrelate(w, len, P, r);
      if (levinson(r, a, tmp)) {
        const from = s === 0 ? P : s + H / 2, to = Math.min(n, last ? n : s + H / 2 + H);
        for (let i = Math.max(from, P); i < to; i++) {
          let pred = 0;
          for (let k = 1; k <= P; k++) pred += a[k]! * x[i - k]!;
          res[i] = x[i]! - pred;
          if (i + P < n) {
            let back = 0;
            for (let k = 1; k <= P; k++) back += a[k]! * x[i + k]!;
            bres[i] = x[i]! - back;
          }
        }
      }
      if (last) break;
    }
  }

  clicksIn(x: Float32Array): { a: number; b: number; score: number }[] {
    const hits: { a: number; b: number; score: number }[] = [];
    const n = x.length;
    if (n < B) return hits;
    this.predict(x);
    const { res, bres, sigma, f, loud, cr, cx } = this;
    // How unpredictable the music usually is here: a robust spread per 1024 samples
    const v = new Float64Array(W);
    for (let s = 0, k = 0; s < n; s += W, k++) {
      const m = Math.min(n, s + W) - s;
      for (let i = 0; i < m; i++) v[i] = res[s + i]!;
      sigma[k] = Math.max(spreadOf(v, m), 1e-6);
    }
    for (let q = 0; q < n; q++) { cr[q + 1] = cr[q]! + res[q]! * res[q]!; cx[q + 1] = cx[q]! + x[q]! * x[q]!; }

    for (let i = P; i < n; i++) {
      const sg = sigma[Math.trunc(i / W)]!, ri = Math.abs(res[i]!);
      if (ri < GATE * sg) continue;
      let a0 = i, b0 = i + 1, peak = ri;
      for (let j = i + 1, gap = 0; j < n && gap < 8; j++) {
        const rj = Math.abs(res[j]!);
        if (rj >= Math.max(peak / 3, 3 * sg)) { b0 = j + 1; gap = 0; peak = Math.max(peak, rj); } else gap++;
      }
      for (let j = i - 1, gap = 0; j >= P && gap < 8; j--) {
        const rj = Math.abs(res[j]!);
        if (rj >= Math.max(peak / 3, 3 * sg)) { a0 = j; gap = 0; } else gap++;
      }
      i = b0;
      if (b0 - a0 > MAX_LEN) continue; // a hit or a noisy sound

      const loc = rms(x, a0 - 5 * MS1, b0 + 5 * MS1, n), pre = rms(x, a0 - 12 * MS1, a0 - MS1, n), post = rms(x, b0 + 3 * MS1, b0 + 25 * MS1, n);
      const rImm = rms(res, b0 + 1, b0 + Math.max(MS1 / 2, 8), n);
      const preNear = rms(x, a0 - 3 * MS1, a0, n), postNear = rms(x, b0, b0 + 3 * MS1, n);
      const rPre = rms(res, a0 - 5 * MS1, a0 - MS1 / 2, n), rPost = rms(res, b0 + MS1 / 2, b0 + 5 * MS1, n);
      const island = rImm < peak / 6 && postNear < 1.5 * Math.max(preNear, 1e-9);
      const iso = peak / Math.max(rPre, island ? rImm : rPost, 1e-9);

      // Does it come back every period (part of the waveform)? Running count of samples at half the peak or more
      const lo = Math.max(0, a0 - 50 * MS1 - 3), hiEnd = Math.min(n, b0 + 50 * MS1 + 3), half = Math.fround(peak / 2);
      loud[0] = 0;
      for (let k = lo, cnt = 0; k < hiEnd; k++) { const q = res[k]!; if (q >= half || -q >= half) cnt++; loud[k - lo + 1] = cnt; }
      const any = (a: number, b: number) => {
        if (a < 0) a = 0;
        if (b > n) b = n;
        return b > a && loud[b - lo]! > loud[a - lo]!;
      };
      let lag = false;
      for (let L = MS1; L <= 25 * MS1 && !lag; L++) {
        const bk = any(a0 - L - 2, b0 - L + 2), fw = any(a0 + L - 2, b0 + L + 2);
        lag = (bk && fw) || (bk && any(a0 - 2 * L - 3, b0 - 2 * L + 3)) || (fw && any(a0 + 2 * L - 3, b0 + 2 * L + 3));
      }

      let dB = 0, dC = 0, cN = 0;
      for (let k = Math.max(1, a0); k < Math.min(n, b0 + 1); k++) { const dd = Math.fround(x[k]! - x[k - 1]!); dB += dd * dd; }
      for (let k = Math.max(1, a0 - 5 * MS1); k < Math.min(n, b0 + 5 * MS1); k++) {
        if (k >= a0 && k <= b0) continue;
        const dd = Math.fround(x[k]! - x[k - 1]!);
        dC += dd * dd;
        cN++;
      }
      const hf = dB / Math.max(1, b0 - a0 + 1) / (dC / Math.max(1, cN) + 1e-20);
      const burst = rms(res, a0, b0, n);
      let pk = a0, bpk = 0, bsum = 0, bmax = 0;
      for (let k = a0; k < b0; k++) if (Math.abs(res[k]!) > Math.abs(res[pk]!)) pk = k;
      for (let k = Math.max(0, a0 - 2); k < Math.min(n, b0 + 2); k++) bpk = Math.max(bpk, Math.abs(bres[k]!));
      for (let k = a0; k < b0; k++) { const q = res[k]! * res[k]!; bsum += q; bmax = Math.max(bmax, q); }

      f[0] = db(peak / sg);
      f[1] = db(peak / Math.max(loc, 1e-12));
      f[2] = (1000 * (b0 - a0)) / RATE;
      f[3] = db(Math.max(post, 1e-12) / Math.max(pre, 1e-12));
      f[4] = db(Math.max(postNear, 1e-12) / Math.max(preNear, 1e-12));
      f[5] = db(Math.max(rImm, 1e-12) / peak);
      f[6] = db(iso);
      f[7] = db(Math.max(rPost, 1e-12) / Math.max(rPre, 1e-12));
      f[8] = lag ? 1 : 0;
      f[9] = 10 * Math.log10(Math.max(hf, 1e-20));
      f[10] = db(peak / Math.max(burst, 1e-12));
      f[11] = db(Math.max(loc, 1e-12));
      f[12] = db(sg / Math.max(loc, 1e-12));
      // 13 to 15 and 18 to 41: how far each band rises above the sound just before and just after
      this.spectrum.novelty(x, Math.trunc((a0 + b0) / 2), f);
      f[16] = db(bpk / sg);
      f[17] = bsum > 0 ? bmax / bsum : 0;
      for (let q = -8; q <= 8; q++) f[50 + q] = Math.abs(res[clamp(pk + q, 0, n - 1)]!) / sg;
      for (let q = -4; q <= 4; q++) f[63 + q] = Math.abs(bres[clamp(pk + q, 0, n - 1)]!) / sg;
      // Energy of the prediction error and of the sound in 1 ms steps from -10 to +19 ms, and of the
      // error in 10 ms steps from -100 to +99 ms, against the burst's own millisecond
      const o = pk - MS1 / 2, r0 = energy(cr, n, o, o + MS1) + 1e-14, x0 = energy(cx, n, o, o + MS1) + 1e-14;
      for (let q = -10; q < 20; q++) {
        f[78 + q] = rel(energy(cr, n, o + q * MS1, o + (q + 1) * MS1) / r0);
        f[108 + q] = rel(energy(cx, n, o + q * MS1, o + (q + 1) * MS1) / x0);
      }
      for (let q = -10; q < 10; q++) f[138 + q] = rel(energy(cr, n, o + q * 10 * MS1, o + (q + 1) * 10 * MS1) / r0);

      const screen = this.model.trees(f);
      const score = screen >= SCREEN ? this.listen(x, pk, sg, f, screen) : 0;
      if (score >= LEANS) hits.push({ a: a0, b: b0, score });
    }
    return hits;
  }

  /** The network's word on the 11 ms of waveform around the spot */
  private listen(x: Float32Array, pk: number, sg: number, f: Float32Array, screen: number) {
    const { nwin, res } = this, n = x.length;
    let ss = 0;
    for (let q = 0; q < 512; q++) { const k = clamp(pk - 256 + q, 0, n - 1); ss += x[k]! * x[k]!; }
    const nrm = 1 / Math.max(Math.sqrt(ss / 512), 1e-6);
    for (let q = 0; q < 512; q++) {
      const k = clamp(pk - 256 + q, 0, n - 1);
      nwin[q] = x[k]! * nrm;
      nwin[512 + q] = Math.asinh(res[k]! / sg) / 3;
    }
    return this.model.judge(nwin, f, screen);
  }
}

// ------------------------------------------------------------ small maths

function energy(c: Float64Array, n: number, a: number, b: number) {
  a = clamp(a, 0, n);
  b = clamp(b, 0, n);
  return b > a ? Math.max(0, c[b]! - c[a]!) / (b - a) : 0;
}
const rel = (v: number) => lim(10 * Math.log10(v + 1e-9));

function rms(x: Float32Array, a: number, b: number, n: number) {
  a = Math.max(0, a);
  b = Math.min(b, n);
  if (b <= a) return 0;
  let s = 0;
  for (let i = a; i < b; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / (b - a));
}

/** Levinson-Durbin; false when there is nothing to predict (silence) */
function levinson(r: Float64Array, a: Float64Array, tmp: Float64Array) {
  a.fill(0);
  if (r[0]! <= 1e-18) return false;
  let err = r[0]! * (1 + 1e-9);
  for (let i = 1; i <= P; i++) {
    let acc = r[i]!;
    for (let j = 1; j < i; j++) acc -= a[j]! * r[i - j]!;
    const k = acc / err;
    tmp.set(a);
    a[i] = k;
    for (let j = 1; j < i; j++) a[j] = tmp[j]! - k * tmp[i - j]!;
    err *= 1 - k * k;
    if (err <= 1e-18) break;
  }
  return true;
}

/** Median absolute deviation of the first n values, scaled to match a standard deviation (reorders them) */
function spreadOf(v: Float64Array, n: number) {
  if (n <= 0) return 0;
  const m = select(v, n, n >> 1);
  for (let i = 0; i < n; i++) v[i] = Math.abs(v[i]! - m);
  return 1.4826 * select(v, n, n >> 1);
}

/** The k-th smallest of the first n values (reorders them) */
function select(v: Float64Array, n: number, k: number) {
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const p = v[lo + ((hi - lo) >> 1)]!;
    let i = lo, j = hi;
    while (i <= j) {
      while (v[i]! < p) i++;
      while (v[j]! > p) j--;
      if (i <= j) { const t = v[i]!; v[i] = v[j]!; v[j] = t; i++; j--; }
    }
    if (k <= j) hi = j;
    else if (k >= i) lo = i;
    else break;
  }
  return v[k]!;
}

// ------------------------------------------------------------ 256-sample spectra

/** Third-octave levels of 5 ms frames */
class Spectrum {
  private readonly re = new Float64Array(256);
  private readonly im = new Float64Array(256);
  private readonly win = new Float32Array(256);
  private readonly cos = new Float64Array(128);
  private readonly sin = new Float64Array(128);
  private readonly rev = new Uint8Array(256);
  /** Spectrum line -> third of an octave, from 1.5 to 16 kHz */
  private readonly lines: { k: number; band: number }[] = [];
  private readonly here = new Float64Array(12);
  private readonly before = new Float64Array(12);
  private readonly after = new Float64Array(12);

  constructor() {
    for (let k = 1; k <= 128; k++) {
      const hz = k * (RATE / 256);
      if (hz >= 1500 && hz <= 16000) this.lines.push({ k, band: Math.min(11, Math.floor(3 * (Math.log(hz / 1500) / Math.LN2))) });
    }
    for (let i = 0; i < 256; i++) {
      this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 256);
      let r = 0;
      for (let b = 0; b < 8; b++) if (i & (1 << b)) r |= 1 << (7 - b);
      this.rev[i] = r;
    }
    for (let k = 0; k < 128; k++) { const a = (-2 * Math.PI * k) / 256; this.cos[k] = Math.cos(a); this.sin[k] = Math.sin(a); }
  }

  /**
   * Adds the band energies of the frame centred on c1 to e1, and of the one centred on c2 to e2.
   * Both go through one transform, as its real and imaginary half. Frames must lie inside the sound;
   * -1 leaves a half empty.
   */
  private bands(x: Float32Array, c1: number, e1: Float64Array, c2: number, e2: Float64Array) {
    const { re, im, win, cos, sin, rev } = this;
    for (let i = 0; i < 256; i++) {
      const q = rev[i]!;
      re[i] = c1 >= 0 ? x[c1 - 128 + q]! * win[q]! : 0;
      im[i] = c2 >= 0 ? x[c2 - 128 + q]! * win[q]! : 0;
    }
    for (let len = 2; len <= 256; len <<= 1) {
      const step = 256 / len, half = len >> 1;
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step]!, wi = sin[k * step]!;
        for (let a = k; a < 256; a += len) {
          const b = a + half, br = re[b]!, bi = im[b]!, ur = re[a]!, ui = im[a]!;
          const vr = br * wr - bi * wi, vi = br * wi + bi * wr;
          re[a] = ur + vr; im[a] = ui + vi; re[b] = ur - vr; im[b] = ui - vi;
        }
      }
    }
    for (const { k, band } of this.lines) {
      const r1 = re[k]!, r2 = re[256 - k]!, i1 = im[k]!, i2 = im[256 - k]!;
      e1[band] = e1[band]! + ((r1 + r2) ** 2 + (i1 - i2) ** 2) / 4;
      e2[band] = e2[band]! + ((i1 + i2) ** 2 + (r1 - r2) ** 2) / 4;
    }
  }

  /** How far each band of the frame on the spot rises above the frames just before and just after it */
  novelty(x: Float32Array, c: number, f: Float32Array) {
    const { here, before, after } = this;
    const inside = (at: number) => (at - 128 >= 0 && at + 128 <= x.length ? at : -1);
    f.fill(0, 13, 16);
    f.fill(0, 18, 42);
    if (inside(c) < 0) return;
    here.fill(0);
    before.fill(0);
    after.fill(0);
    this.bands(x, c, here, -1, after);
    let nb = 0, na = 0;
    for (let k = 2; k <= 4; k++) {
      const b = inside(c - 128 * k), a = inside(c + 128 * k);
      this.bands(x, b, before, a, after);
      if (b >= 0) nb++;
      if (a >= 0) na++;
    }
    let mb = -60, ma = -60;
    for (let b = 0; b < 12; b++) {
      const e = here[b]! + 1e-20;
      const rb = nb ? lim(10 * Math.log10(e / (before[b]! / nb + 1e-20))) : 0;
      const ra = na ? lim(10 * Math.log10(e / (after[b]! / na + 1e-20))) : 0;
      mb = Math.max(mb, rb);
      ma = Math.max(ma, ra);
      f[18 + b] = rb;
      f[30 + b] = ra;
    }
    f[13] = mb;
    f[14] = ma;
    f[15] = Math.min(mb, ma);
  }
}

// ------------------------------------------------------------ the trained model

class ClickModel {
  private static one: ClickModel | null = null;
  /** Unpacked the first time a song is checked, then kept */
  static get() { return (this.one ??= new ClickModel()); }

  private readonly bias: number;
  private readonly roots: Int32Array;
  private readonly feat: Uint8Array;
  private readonly val: Float32Array;
  private readonly right: Int32Array;
  private readonly mu: Float32Array;
  private readonly sd: Float32Array;
  private readonly conv: { w: Float32Array; b: Float32Array; inputs: number; length: number; out: Float32Array }[];
  private readonly faw: Float32Array;
  private readonly fab: Float32Array;
  private readonly f1w: Float32Array;
  private readonly f1b: Float32Array;
  private readonly f2w: Float32Array;
  private readonly f2b: number;
  private readonly mix: number;
  private readonly bias2: number;
  private readonly fn = new Float32Array(NF);
  private readonly pool = new Float32Array(32 * 8 + 64);
  private readonly hidden = new Float32Array(64);

  private constructor() {
    const data = inflateRawSync(Buffer.from(SUNO_CLICK_MODEL.join(""), "base64"));
    let at = 0;
    const int = () => { at += 4; return data.readInt32LE(at - 4); };
    const float = () => { at += 4; return data.readFloatLE(at - 4); };
    const floats = (n: number) => Float32Array.from({ length: n }, float);
    const trees = int();
    this.bias = data.readDoubleLE(at);
    at += 8;
    const nodes = int() / 5;
    this.feat = new Uint8Array(nodes);
    this.val = new Float32Array(nodes);
    this.right = new Int32Array(nodes);
    this.roots = new Int32Array(trees);
    for (let i = 0; i < nodes; i++) { this.feat[i] = data[at++]!; this.val[i] = float(); }
    let node = 0;
    for (let t = 0; t < trees; t++) { this.roots[t] = node; node = this.link(node); }
    this.mu = floats(NF);
    this.sd = floats(NF);
    this.conv = [[2, 16, 512], [16, 32, 256], [32, 32, 128], [32, 32, 64]].map(([inputs, outputs, length]) => ({
      w: floats(inputs! * outputs! * 9),
      b: floats(outputs!),
      inputs: inputs!,
      length: length!,
      out: new Float32Array((outputs! * length!) / 2),
    }));
    this.faw = floats(64 * NF);
    this.fab = floats(64);
    this.f1w = floats(64 * 320);
    this.f1b = floats(64);
    this.f2w = floats(64);
    this.f2b = float();
    this.mix = float();
    this.bias2 = float();
    if (node !== nodes || at !== data.length) throw new Error("The click model is damaged");
  }

  /** Nodes are stored first-child-next: the "yes" side follows its question, the "no" side starts after it */
  private link(i: number): number {
    if (this.feat[i] === 255) return i + 1;
    const no = this.link(i + 1);
    this.right[i] = no;
    return this.link(no);
  }

  trees(f: Float32Array) {
    const { feat, val, right } = this;
    let s = this.bias;
    for (let i of this.roots) {
      while (feat[i] !== 255) i = f[feat[i]!]! <= val[i]! ? i + 1 : right[i]!;
      s += val[i]!;
    }
    return Math.fround(1 / (1 + Math.exp(-s)));
  }

  /** The network's word on the waveform, weighed together with the trees' word */
  judge(win: Float32Array, f: Float32Array, screen: number) {
    const { pool, fn, hidden } = this;
    let x = win;
    for (const layer of this.conv) { convolve(x, layer.inputs, layer.length, layer.w, layer.b, layer.out); x = layer.out; }
    for (let c = 0; c < 32; c++)
      for (let q = 0; q < 8; q++) { const o = c * 32 + q * 4; pool[c * 8 + q] = Math.max(x[o]!, x[o + 1]!, x[o + 2]!, x[o + 3]!); }
    for (let i = 0; i < NF; i++) fn[i] = (lim(f[i]!) - this.mu[i]!) / this.sd[i]!;
    dense(fn, this.faw, this.fab, pool, 256);
    dense(pool, this.f1w, this.f1b, hidden, 0);
    let y = this.f2b;
    for (let i = 0; i < 64; i++) y += this.f2w[i]! * hidden[i]!;
    const t = Math.log(Math.max(screen, 1e-6) / Math.max(1 - screen, 1e-6));
    return Math.fround(1 / (1 + Math.exp(-(y + this.mix * t - this.bias2))));
  }
}

/** One layer: 9-tap filters, every second sample, negative results set to zero */
function convolve(x: Float32Array, inputs: number, len: number, w: Float32Array, b: Float32Array, y: Float32Array) {
  const olen = len >> 1;
  for (let o = 0; o < b.length; o++) {
    const yo = o * olen;
    y.fill(b[o]!, yo, yo + olen);
    for (let c = 0; c < inputs; c++) {
      const wi = (o * inputs + c) * 9, xc = c * len;
      const w0 = w[wi]!, w1 = w[wi + 1]!, w2 = w[wi + 2]!, w3 = w[wi + 3]!, w4 = w[wi + 4]!, w5 = w[wi + 5]!, w6 = w[wi + 6]!, w7 = w[wi + 7]!, w8 = w[wi + 8]!;
      for (let t = 2, q = xc + 4; t < olen - 2; t++, q += 2)
        y[yo + t] = y[yo + t]! + w0 * x[q - 4]! + w1 * x[q - 3]! + w2 * x[q - 2]! + w3 * x[q - 1]! + w4 * x[q]! + w5 * x[q + 1]! + w6 * x[q + 2]! + w7 * x[q + 3]! + w8 * x[q + 4]!;
      for (const t of [0, 1, olen - 2, olen - 1]) {
        let s = 0;
        for (let k = Math.max(0, 4 - 2 * t); k < Math.min(9, len + 4 - 2 * t); k++) s += w[wi + k]! * x[xc + 2 * t + k - 4]!;
        y[yo + t] = y[yo + t]! + s;
      }
    }
    for (let t = yo; t < yo + olen; t++) if (!(y[t]! > 0)) y[t] = 0;
  }
}

function dense(x: Float32Array, w: Float32Array, b: Float32Array, y: Float32Array, at: number) {
  const n = x.length;
  for (let o = 0; o < b.length; o++) {
    let s = b[o]!;
    for (let i = 0, q = o * n; i < n; i++) s += w[q + i]! * x[i]!;
    y[at + o] = s > 0 ? s : 0;
  }
}

// ------------------------------------------------------------ sample rate conversion to 48 kHz

class Resampler {
  /** The 48 kHz samples the last push() gave */
  readonly out: Float32Array;
  private readonly up: number;
  private readonly down: number;
  private readonly taps: number;
  private readonly h: Float32Array;
  private readonly ring: Float32Array;
  private at = 0;
  private phase = 0;
  private got = 0;
  private next = 0;

  constructor(from: number, to: number) {
    let g = from;
    for (let b = to; b; ) [g, b] = [b, g % b];
    this.up = to / g;
    this.down = from / g;
    this.out = new Float32Array(Math.ceil(to / from) + 1);
    const fc = 0.47 * Math.min(1, to / from);
    const taps = (this.taps = Math.trunc(Math.ceil(48 * Math.max(1, from / to)) / 2) * 2);
    this.h = new Float32Array(this.up * taps);
    this.ring = new Float32Array(taps * 2);
    for (let p = 0; p < this.up; p++) {
      const v = new Float64Array(taps);
      let sum = 0;
      for (let k = 0; k < taps; k++) {
        const t = k - taps / 2 + p / this.up, w = t / (taps / 2);
        const win = Math.abs(w) >= 1 ? 0 : 0.42 + 0.5 * Math.cos(Math.PI * w) + 0.08 * Math.cos(2 * Math.PI * w);
        v[k] = (Math.abs(t) < 1e-9 ? 2 * fc : Math.sin(2 * Math.PI * fc * t) / (Math.PI * t)) * win;
        sum += v[k]!;
      }
      for (let k = 0; k < taps; k++) this.h[p * taps + k] = v[k]! / sum;
    }
  }

  /** Takes one sample; returns how many 48 kHz samples are now in `out` */
  push(x: number) {
    const { taps, h, ring } = this;
    this.at = this.at === 0 ? taps - 1 : this.at - 1;
    ring[this.at] = ring[this.at + taps] = x; // newest first
    const newest = this.got++;
    let n = 0;
    while (this.next + taps / 2 <= newest) {
      // single precision at every step, like the app, so both hear exactly the same samples
      let s = 0;
      for (let k = 0, p = this.phase * taps; k < taps; k++) s = Math.fround(s + Math.fround(h[p + k]! * ring[this.at + k]!));
      this.out[n++] = s;
      this.phase += this.down;
      this.next += Math.trunc(this.phase / this.up);
      this.phase %= this.up;
    }
    return n;
  }
}
