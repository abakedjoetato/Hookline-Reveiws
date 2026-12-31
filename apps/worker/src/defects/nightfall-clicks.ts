// Spectre - Nightfall Audio's click detector (ported from Nightfall's Repair suite, Detect.cpp clicksIn/detectClicks).
// A click is where the signal stops being predictable for a moment: the residual of a short-term linear
// predictor jumps far above its usual size for under ~3 ms, and the sound after it is no louder than before.
// Streams in 2 s blocks with 100 ms of context either side.

export interface NightfallHit {
  a: number;
  b: number;
  chans: number;
  excess: number;
  /** how far the burst stands out from the prediction error just around it */
  iso: number;
  pre: number;
  post: number;
}

const db = (lin: number) => (lin <= 1e-12 ? -240 : 20 * Math.log10(lin));

function rms(x: Float32Array, a: number, b: number) {
  const n = x.length;
  if (a < 0) a = 0;
  if (b > n) b = n;
  if (b <= a) return 0;
  let s = 0;
  for (let i = a; i < b; i++) s += x[i]! * x[i]!;
  return Math.sqrt(s / (b - a));
}

function mad(v: Float64Array) {
  if (v.length === 0) return 0;
  const w = Float64Array.from(v).sort();
  const m = w[w.length >> 1]!;
  for (let i = 0; i < w.length; i++) w[i] = Math.abs(w[i]! - m);
  w.sort();
  return 1.4826 * w[w.length >> 1]!;
}

function levinson(r: Float64Array, p: number, a: Float64Array) {
  a.fill(0);
  if (r[0]! <= 1e-18) return false;
  const tmp = new Float64Array(a.length);
  let err = r[0]! * (1 + 1e-9);
  for (let i = 1; i <= p; i++) {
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

export class NightfallClicks {
  sensitivity = 0.5;
  private readonly block: number;
  private readonly margin: number;
  private buf: [number[], number[]] = [[], []];
  private bufStart = 0;
  private doneTo = 0;

  constructor(private readonly sr: number, private readonly found: (h: NightfallHit) => void) {
    this.block = Math.trunc(2 * sr);
    this.margin = Math.trunc(0.1 * sr);
  }

  push(pos: number, l: number, r: number) {
    if (this.buf[0].length === 0) { this.bufStart = pos; if (this.doneTo < pos) this.doneTo = pos; }
    this.buf[0].push(l);
    this.buf[1].push(r);
    if (this.buf[0].length >= this.block + 2 * this.margin) this.process(false);
  }

  flush() { if (this.buf[0].length > 0) this.process(true); }

  /** Nightfall's grading: severity = 0.25 + excess/20; High at 0.66, Medium at 0.33 */
  static tierOf(h: NightfallHit): "LIGHT" | "MEDIUM" | "HEAVY" {
    const sev = Math.max(0, Math.min(1, 0.25 + h.excess / 20));
    return sev >= 0.66 ? "HEAVY" : sev >= 0.33 ? "MEDIUM" : "LIGHT";
  }

  /**
   * Still Heavy at Nightfall's most relaxed sensitivity (0): the click line is 6.5 sigma instead of 5
   * (2.3 dB higher) and it must stand out 9x from the error around it instead of 6.5x.
   */
  static heavyWhenRelaxed(h: NightfallHit): boolean {
    const excessRelaxed = h.excess - 20 * Math.log10(6.5 / 5);
    return excessRelaxed >= 8.2 && h.iso >= 9;
  }

  private sensK(atHalf: number, span: number) { return atHalf - (this.sensitivity - 0.5) * 2 * span; }

  private process(final: boolean) {
    const n = this.buf[0].length;
    const coreFrom = this.doneTo, coreTo = final ? this.bufStart + n : this.bufStart + n - this.margin;
    const per: NightfallHit[] = [];
    for (let c = 0; c < 2; c++) {
      const x = Float32Array.from(this.buf[c]!);
      for (const h of this.clicksIn(x)) {
        const a = h.a + this.bufStart;
        if (a < coreFrom || a >= coreTo) continue;
        per.push({ ...h, a, b: h.b + this.bufStart, chans: 1 << c });
      }
    }
    per.sort((p, q) => p.a - q.a);
    const merged: NightfallHit[] = [];
    for (const m of per) {
      const t = merged[merged.length - 1];
      if (t && m.a <= t.b + 8) { t.b = Math.max(t.b, m.b); t.chans |= m.chans; t.excess = Math.max(t.excess, m.excess); t.iso = Math.max(t.iso, m.iso); }
      else merged.push({ ...m });
    }
    for (const m of merged) this.found(m);
    this.doneTo = coreTo;
    const keep = final ? 0 : Math.min(n, 2 * this.margin);
    const drop = n - keep;
    this.buf[0].splice(0, drop);
    this.buf[1].splice(0, drop);
    this.bufStart += drop;
  }

  private clicksIn(x: Float32Array): NightfallHit[] {
    const hits: NightfallHit[] = [];
    const n = x.length, p = 24, B = 2048, H = 1024, sr = this.sr;
    if (n < B) return hits;
    const res = new Float32Array(n);
    const win = new Float64Array(B);
    for (let i = 0; i < B; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (B - 1));
    const w = new Float64Array(B), r = new Float64Array(p + 1), a = new Float64Array(p + 1);
    for (let s = 0; s + B <= n || s === 0; s += H) {
      const len = Math.min(B, n - s);
      for (let i = 0; i < len; i++) w[i] = x[s + i]! * win[Math.trunc((i * (B - 1)) / Math.max(1, len - 1))]!;
      for (let k = 0; k <= p; k++) { let acc = 0; for (let i = k; i < len; i++) acc += w[i]! * w[i - k]!; r[k] = acc; }
      if (!levinson(r, p, a)) { if (s + B >= n) break; continue; }
      const from = s === 0 ? p : s + H / 2, to = Math.min(n, s + B >= n ? n : s + H / 2 + H);
      for (let i = Math.max(from, p); i < to; i++) {
        let pred = 0;
        for (let k = 1; k <= p; k++) pred += a[k]! * x[i - k]!;
        res[i] = x[i]! - pred;
      }
      if (s + B >= n) break;
    }
    const W = 1024;
    const sigma = new Float64Array(Math.trunc(n / W) + 2);
    for (let s = 0, k = 0; s < n; s += W, k++) {
      const m = Math.min(W, n - s), v = new Float64Array(m);
      for (let i = 0; i < m; i++) v[i] = res[s + i]!;
      sigma[k] = Math.max(mad(v), 1e-6);
    }
    const kThr = this.sensK(5, 1.5);
    const maxLen = Math.trunc(0.003 * sr), ms1 = Math.trunc(0.001 * sr);
    const resRms = (a0: number, b0: number) => {
      if (a0 < 0) a0 = 0;
      if (b0 > n) b0 = n;
      if (b0 <= a0) return 0;
      let s2 = 0;
      for (let i = a0; i < b0; i++) s2 += res[i]! * res[i]!;
      return Math.sqrt(s2 / (b0 - a0));
    };
    const pkAt = (c0: number, c1: number) => {
      let mx = 0;
      for (let k = Math.max(c0, 0); k < Math.min(c1, n); k++) mx = Math.max(mx, Math.abs(res[k]!));
      return mx;
    };
    for (let i = p; i < n; i++) {
      const sg = sigma[Math.trunc(i / W)]!, ri = Math.abs(res[i]!);
      if (ri < kThr * sg) continue;
      let a0 = i, b0 = i + 1, peak = ri;
      for (let j = i + 1, gap = 0; j < n && gap < 8; j++) {
        const rj = Math.abs(res[j]!);
        if (rj >= Math.max(peak / 3, 3 * sg)) { b0 = j + 1; gap = 0; peak = Math.max(peak, rj); } else gap++;
      }
      for (let j = i - 1, gap = 0; j >= p && gap < 8; j--) {
        const rj = Math.abs(res[j]!);
        if (rj >= Math.max(peak / 3, 3 * sg)) { a0 = j; gap = 0; } else gap++;
      }
      i = b0;
      const loc = rms(x, a0 - 5 * ms1, b0 + 5 * ms1);
      if (peak < Math.max(1e-4, loc / 30)) continue; // too small to hear against the music
      if (b0 - a0 > maxLen) continue; // a hit or a noisy sound
      const pre = rms(x, a0 - 12 * ms1, a0 - ms1), post = rms(x, b0 + 3 * ms1, b0 + 25 * ms1);
      const rImm = resRms(b0 + 1, b0 + Math.max(ms1 / 2, 8));
      const preNear = rms(x, a0 - 3 * ms1, a0), postNear = rms(x, b0, b0 + 3 * ms1);
      const islandAfter = rImm < peak / 6 && postNear < 1.5 * Math.max(preNear, 1e-9);
      if (!islandAfter && pre > 1e-9 && post / pre > 1.9) continue; // a musical onset
      if (!islandAfter && pre <= 1e-9 && post > 1e-4) continue; // a note out of silence
      const rPre = resRms(a0 - 5 * ms1, a0 - ms1 / 2), rPost = resRms(b0 + ms1 / 2, b0 + 5 * ms1);
      const iso = peak / Math.max(rPre, islandAfter ? rImm : rPost, 1e-9);
      if (iso < this.sensK(6.5, 2.5)) continue; // not isolated
      if (!islandAfter && rPre > 1e-9 && rPost / rPre > 2) continue; // a new noisy sound
      let lag = 0;
      for (let L = ms1; L <= 25 * ms1 && !lag; L++) {
        const bk = pkAt(a0 - L - 2, b0 - L + 2) >= peak / 2, fw = pkAt(a0 + L - 2, b0 + L + 2) >= peak / 2;
        if ((bk && fw) || (bk && pkAt(a0 - 2 * L - 3, b0 - 2 * L + 3) >= peak / 2) || (fw && pkAt(a0 + 2 * L - 3, b0 + 2 * L + 3) >= peak / 2)) lag = L;
      }
      if (lag) continue; // repeats every period: part of the waveform
      hits.push({ a: a0, b: b0, chans: 0, excess: db(peak / (kThr * sg)), iso, pre, post });
    }
    return hits;
  }
}
