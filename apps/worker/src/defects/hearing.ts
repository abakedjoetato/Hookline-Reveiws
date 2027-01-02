/**
 * The ear model behind the sound check: how much of a defect the music around it
 * hides, in frequency and in time, down to the quietest sound an ear can pick up.
 * Ported from Spectre (Hearing.cs).
 */

/** Radix-2 complex FFT, in place */
export function fft(re: Float64Array, im: Float64Array) {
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

export function pow2Near(n: number) {
  let p = 1;
  while (p * 1.5 < n) p <<= 1;
  return p;
}

export function hann(n: number) {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** out[k] = how much x[0..n) looks like itself k samples later, for k up to order */
export function autocorrelate(x: Float64Array, n: number, order: number, out: Float64Array) {
  // four steps at a time: this runs for every millisecond of a song
  let k = 0;
  for (; k + 3 <= order; k += 4) {
    let a = 0, b = 0, c = 0, d = 0;
    for (let i = k; i < k + 3 && i < n; i++) {
      a += x[i]! * x[i - k]!;
      if (i > k) b += x[i]! * x[i - k - 1]!;
      if (i > k + 1) c += x[i]! * x[i - k - 2]!;
    }
    for (let i = k + 3; i < n; i++) {
      const v = x[i]!;
      a += v * x[i - k]!;
      b += v * x[i - k - 1]!;
      c += v * x[i - k - 2]!;
      d += v * x[i - k - 3]!;
    }
    out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d;
  }
  for (; k <= order; k++) {
    let a = 0;
    for (let i = k; i < n; i++) a += x[i]! * x[i - k]!;
    out[k] = a;
  }
}

/** Zwicker critical band edges (Hz) */
const EDGES = [0, 100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320, 2700, 3150, 3700, 4400, 5300, 6400, 7700, 9500, 12000, 15500, 20500];
export const BANDS = 25;
export const bandCentreHz = (b: number) => (b < 0 ? 0 : Math.sqrt(Math.max(EDGES[b]!, 20) * EDGES[b + 1]!));

export class Hearing {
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

  private sumBands(out: Float64Array, norm: number) {
    const { n, re, im } = this;
    fft(re, im);
    out.fill(0);
    for (let k = 1; k < n / 2; k++) { const b = this.bandOf[k]!; if (b >= 0) out[b] = out[b]! + re[k]! * re[k]! + im[k]! * im[k]!; }
    for (let b = 0; b < BANDS; b++) out[b] = out[b]! * norm;
  }

  /** Mean power per band of a music window (Hann), src[start..start+n) */
  musicBands(src: Float32Array, start: number, out: Float64Array) {
    const { n, re, im } = this;
    for (let i = 0; i < n; i++) { re[i] = src[start + i]! * this.win[i]!; im[i] = 0; }
    this.sumBands(out, 2 / (n * this.winPow));
  }

  /** Energy per band of a short burst, as power over the ear's integration time */
  clickBands(src: Float32Array, start: number, count: number, integ: number, out: Float64Array) {
    const { n, re, im } = this;
    for (let i = 0; i < n; i++) { re[i] = i < count ? src[start + i]! : 0; im[i] = 0; }
    this.sumBands(out, 2 / n / integ);
  }

  /** Noise-to-mask ratio (dB) from firstBand up; below 0 the music hides it. Bands combine in quadrature. */
  noiseToMask(click: Float64Array, masker: Float64Array, offsetDb: number, firstBand: number): { nmr: number; worstBand: number } {
    const off = 10 ** (offsetDb / 10);
    let sum = 0, best = 0, worstBand = -1;
    for (let b = firstBand; b < BANDS; b++) {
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
