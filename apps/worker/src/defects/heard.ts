import { BANDS, Hearing, bandCentreHz, fft, hann, pow2Near } from "./hearing";

/**
 * The one hearing test every defect has to pass: would a listener definitely hear
 * this over the music, at normal listening volume? Ported from Spectre 2.6 (Heard.cs).
 *
 *  1. Rebuild the music under the defect from the sound on both sides. What is left over is the defect.
 *  2. Stick-out: how far it stands above the music in its most exposed third of an octave (1 to 16 kHz).
 *  3. Hearing model: how far it is above what the music hides, before, during and after it.
 *
 * Both have to be clearly over their line; the answer is how far over the weaker one is, in dB.
 */
const STICK_OUT_LINE = 12;
const MASK_LINE = 6;
/** A rebuilt peak comes out lower than the real one was, so clipping gets an easier line */
const FLAT_MASK_LINE = 1;
/** How far back the prediction behind the rebuild looks */
const Q = 32;
/** Hearing bands count from 1.5 kHz up */
const FIRST_BAND = 11;
const THIRDS = 12;

export class HeardTest {
  /** Where the last judged defect is most exposed */
  peakHz = 0;
  private readonly ear: Hearing;
  private readonly side: number;
  private readonly pad: number;
  private readonly win: Float64Array;
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly cb = new Float64Array(BANDS);
  private readonly pre = new Float64Array(BANDS);
  private readonly post = new Float64Array(BANDS);
  private readonly far = new Float64Array(BANDS);
  private readonly here = new Float64Array(BANDS);
  private readonly other = new Float64Array(BANDS);
  private readonly mask = new Float64Array(BANDS);

  constructor(private readonly sr: number, listenSpl: number) {
    this.ear = new Hearing(sr, listenSpl);
    const n = this.ear.n;
    this.side = Math.max(1024, 2 * n + n / 2);
    this.pad = Math.max(4, Math.trunc(0.00033 * sr));
    const w = pow2Near(0.0053 * sr);
    this.win = hann(w);
    this.re = new Float64Array(w);
    this.im = new Float64Array(w);
  }

  /** x = the side with the defect, other = the other side, defect = samples a to b (b not included) */
  judge(x: Float32Array, other: Float32Array, count: number, a: number, b: number): number {
    const { side, pad } = this;
    const L = b - a + 2 * pad, n = 2 * side + L, c0 = a - pad - side;
    const cut = (from: Float32Array) => {
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) { const s = c0 + i; out[i] = s >= 0 && s < count ? from[s]! : 0; }
      return out;
    };
    const y = cut(x), d = new Float32Array(n), z = cut(other);
    this.rebuild(z, null, side, L);
    this.rebuild(y, d, side, L);
    return this.measure(d, y, z, L);
  }

  /**
   * Clipping: rebuilds every flat top in the 11 ms around sample c. What the flattening
   * added is a steady sound for that long, so it is weighed as one.
   */
  judgeFlats(x: Float32Array, count: number, c: number, minLevel: number): number {
    const { side, ear } = this;
    const n = 2 * side + ear.n, c0 = c - n / 2;
    if (c0 < 0 || c0 + n > count) return -99;
    const y = x.slice(c0, c0 + n), d = new Float32Array(n);
    for (let i = side; i < side + ear.n; ) {
      let j = i + 1;
      while (j < n - side && y[j] === y[i]) j++;
      if (j - i >= 3 && Math.abs(y[i]!) >= minLevel) this.rebuild(y, d, i, j - i);
      i = j;
    }
    ear.musicBands(d, side, this.cb);
    ear.musicBands(y, side, this.mask);
    return ear.noiseToMask(this.cb, this.mask, -6, FIRST_BAND).nmr - FLAT_MASK_LINE;
  }

  /** Defect (d) and music (y, other side z) already apart, the defect in the middle, L samples long */
  private measure(d: Float32Array, y: Float32Array, z: Float32Array, L: number): number {
    const { ear, pre, post, far, here } = this;
    const n = ear.n, p0 = this.side, mid = p0 + Math.trunc(L / 2);
    const sticks = this.stickOut(d, y, mid);
    // the whole defect, as the ear sums it up over about 8 ms
    const cn = Math.min(L, n);
    ear.clickBands(d, p0 + Math.trunc((L - cn) / 2), cn, Math.trunc(0.008 * this.sr), this.cb);
    this.music(y, z, p0 - n, pre);
    this.music(y, z, p0 + L, post);
    this.music(y, z, p0 - 2 * n, far);
    this.music(y, z, mid - n / 2, here);
    // sound just before hides a lot, sound just after hides a little
    for (let k = 0; k < BANDS; k++)
      this.mask[k] = Math.max(here[k]!, Math.min(pre[k]!, post[k]!), pre[k]! * 0.5, far[k]! * 0.1, post[k]! * 0.3);
    const { nmr, worstBand } = ear.noiseToMask(this.cb, this.mask, -6, FIRST_BAND);
    this.peakHz = bandCentreHz(worstBand);
    return Math.min(sticks - STICK_OUT_LINE, nmr - MASK_LINE);
  }

  private music(y: Float32Array, z: Float32Array, at: number, out: Float64Array) {
    this.ear.musicBands(y, at, out);
    this.ear.musicBands(z, at, this.other);
    for (let k = 0; k < BANDS; k++) out[k] = out[k]! + 0.5 * this.other[k]!;
  }

  private stickOut(d: Float32Array, y: Float32Array, mid: number): number {
    const w = this.win.length, defect = new Float64Array(THIRDS), under = new Float64Array(THIRDS), around = new Float64Array(THIRDS);
    this.thirds(d, mid, defect);
    this.thirds(y, mid, under);
    for (const at of [mid - w, mid - w - w / 2, mid + w, mid + w + w / 2]) this.thirds(y, at, around);
    let best = -99;
    for (let q = 0; q < THIRDS; q++)
      if (defect[q]! > 0) best = Math.max(best, 10 * Math.log10(defect[q]! / (Math.max(under[q]!, around[q]! / 4) + 1e-14)));
    return best;
  }

  /** Adds the energy per third of an octave, 1 to 16 kHz, of the window centred on c */
  private thirds(s: Float32Array, c: number, e: Float64Array) {
    const { re, im, win } = this, w = win.length;
    for (let i = 0; i < w; i++) { re[i] = s[c - w / 2 + i]! * win[i]!; im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < w / 2; k++) {
      const hz = (k * this.sr) / w;
      if (hz < 1000) continue;
      if (hz > 16000) break;
      const q = Math.min(THIRDS - 1, Math.floor(3 * (Math.log(hz / 1000) / Math.LN2)));
      e[q] = e[q]! + re[k]! * re[k]! + im[k]! * im[k]!;
    }
  }

  /** Least-squares rebuild of the L samples at p0 from what is on both sides; d gets what was taken out */
  private rebuild(y: Float32Array, d: Float32Array | null, p0: number, L: number) {
    const n = y.length, p1 = p0 + L, W = Q + 1;
    const r = new Float64Array(W), c = new Float64Array(W), t = new Float64Array(W), ac = new Float64Array(W);
    const s0 = Math.max(0, p0 - 1024), s1 = Math.min(n, p1 + 1024);
    for (let k = 0; k <= Q; k++) {
      let s = 0;
      for (let i = s0 + k; i < s1; i++) {
        if ((i >= p0 && i < p1) || (i - k >= p0 && i - k < p1)) continue;
        s += y[i]! * y[i - k]!;
      }
      r[k] = s * (1 - (0.5 * k) / 1024);
    }
    r[0] = r[0]! * (1 + 1e-7) + 1e-12;
    c[0] = 1;
    let err = r[0]!;
    for (let i = 1; i <= Q; i++) {
      let acc = r[i]!;
      for (let j = 1; j < i; j++) acc += c[j]! * r[i - j]!;
      const k = -acc / err;
      t.set(c);
      c[i] = k;
      for (let j = 1; j < i; j++) c[j] = t[j]! + k * t[i - j]!;
      err *= 1 - k * k;
      if (err <= 1e-18) break;
    }
    for (let k = 0; k <= Q; k++) for (let i = 0; i + k <= Q; i++) ac[k] = ac[k]! + c[i]! * c[i + k]!;
    // Banded Cholesky: M[i * W + k] is row i, k places left of the diagonal
    const M = new Float64Array(L * W), u = new Float64Array(L);
    for (let i = 0; i < L; i++) {
      let s = 0;
      for (let k = -Q; k <= Q; k++) { const q = p0 + i + k; if (q >= p0 && q < p1) continue; s -= ac[Math.abs(k)]! * y[q]!; }
      u[i] = s;
    }
    for (let i = 0; i < L; i++) {
      for (let k = Math.min(Q, i); k >= 0; k--) {
        const j = i - k;
        let s = ac[k]! + (k === 0 ? 1e-9 * ac[0]! : 0);
        for (let m = Math.max(0, i - Q); m < j; m++) s -= M[i * W + i - m]! * M[j * W + j - m]!;
        M[i * W + k] = k === 0 ? Math.sqrt(Math.max(s, 1e-30)) : s / M[j * W]!;
      }
      let v = u[i]!;
      for (let k = 1; k <= Math.min(Q, i); k++) v -= M[i * W + k]! * u[i - k]!;
      u[i] = v / M[i * W]!;
    }
    for (let i = L - 1; i >= 0; i--) {
      let v = u[i]!;
      for (let k = 1; k <= Q && i + k < L; k++) v -= M[(i + k) * W + k]! * u[i + k]!;
      u[i] = v / M[i * W]!;
    }
    for (let i = 0; i < L; i++) { if (d) d[p0 + i] = y[p0 + i]! - u[i]!; y[p0 + i] = u[i]!; }
  }
}
