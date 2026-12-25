// 긴 경기 영상 → 타구음으로 랠리 구간 찾기. rally_cut.py의 소리 부분(hit_times·pitch·rallies)을 숫자 그대로 옮김 (2026-12-19).
// PC와 다른 점: (1) 소리를 ffmpeg 대신 브라우저(decodeAudioData)가 풀고 8000·22050Hz로 바꿈 → 값이 아주 조금 다를 수 있음.
// (2) 자세 확인(--pose)은 없음: 구간마다 분석하면서 스윙이 0개인 구간은 종합 리포트에서 빠진다.
// 소리가 없거나 하나도 못 찾으면 app.js가 rally_vision.js(화면만 보고 찾기)로 넘어감 (2026-12-22).
// 바꾸면 rally_cut.py와 같이 바꿀 것.

const SR = 8000, HOP = 80;
const LOUD_K = 6.0, LOUD_PCT = 90, MIN_SEP = 0.25;
const SR_SPEC = 22050, RACKET_RATIO = 0.75, RACKET_MAX_RATIO = 3.0;

// mp4 안 AAC 프레임 → ADTS(프레임마다 7바이트 머리) → decodeAudioData (모든 브라우저가 ADTS AAC를 풂)
export function ascRaw(trak) {
  const e = trak.mdia.minf.stbl.stsd.entries[0];
  const find = (d) => { if (!d) return null; if (d.tag === 5 && d.data) return d.data; for (const c of d.descs || []) { const r = find(c); if (r) return r; } return null; };
  const asc = e && e.esds && find(e.esds.esd);
  if (!asc) throw new Error("소리 형식을 읽지 못했어요 (AAC가 아님). 랠리 찾기는 소리가 녹음된 mp4 영상에서만 돼요.");
  return asc;
}
function ascOf(trak) {
  const asc = ascRaw(trak);
  return { aot: asc[0] >> 3, sfi: ((asc[0] & 7) << 1) | (asc[1] >> 7), ch: (asc[1] >> 3) & 15 };
}
function adts(frames, { aot, sfi, ch }) {
  const n = frames.reduce((a, f) => a + f.length + 7, 0), out = new Uint8Array(n);
  let o = 0;
  for (const f of frames) {
    const len = f.length + 7;
    out.set([0xff, 0xf1, ((aot - 1) << 6) | (sfi << 2) | (ch >> 2), ((ch & 3) << 6) | (len >> 11), (len >> 3) & 0xff, ((len & 7) << 5) | 0x1f, 0xfc], o);
    out.set(f, o + 7); o += len;
  }
  return out.buffer;
}

// ffmpeg 기본 리샘플러(libswresample)와 같은 필터: 카이저 창 sinc, filter_size 32, cutoff 0.97, beta 9, exact_rational.
// 브라우저가 바꾼 소리로는 경계값 근처 타구음이 PC와 5% 달랐음 (2026-12-19) → 원래 표본율로 풀고 직접 바꾼다.
function besselI0(x) { let s = 1, t = 1; for (let k = 1; k < 200; k++) { t *= (x / (2 * k)) ** 2; s += t; if (t < 1e-17 * s) break; } return s; }
function makeResampler(inRate, outRate) {
  const g = (a, b) => b ? g(b, a % b) : a, d = g(inRate, outRate), L = inRate / d, M = outRate / d;  // 입력 L칸마다 출력 M칸
  const factor = Math.min(outRate * 0.97 / inRate, 1), taps = Math.max(Math.ceil(32 / factor), 1), center = (taps - 1) >> 1;
  const bank = [];
  let norm = 0;
  for (let ph = 0; ph < M; ph++) {
    const h = new Float64Array(taps);
    for (let i = 0; i < taps; i++) {
      const x = Math.PI * ((i - center) - ph / M) * factor;
      let y = x === 0 ? 1 : Math.sin(x) / x;
      const w = 2 * x / (factor * taps * Math.PI);
      y *= besselI0(9 * Math.sqrt(Math.max(1 - w * w, 0)));
      h[i] = y; if (!ph) norm += y;
    }
    bank.push(h);
  }
  for (const h of bank) for (let i = 0; i < taps; i++) h[i] /= norm;  // 0번 위상 합으로 나눔 (swr과 같음)
  // 출력 k = 입력 위치 k·L/M 중심. get(j) = 입력 j번째 표본(0 앞은 거울)
  return { taps, center, L, M, at(k, get) {
    const s = Math.floor(k * L / M), ph = (k * L) % M, h = bank[ph];
    let v = 0; for (let i = 0; i < taps; i++) v += h[i] * get(s - center + i);
    return v;
  } };
}

// 소리 전체를 8000Hz·22050Hz 모노 16비트로 (PC: ffmpeg -ac 1 -ar 8000 -f s16le). 30초씩 나눠 풀어서 메모리를 아낌.
export async function decodeAudio(V, onProgress = () => {}) {
  const at = V.info.audioTracks[0];
  if (!at) throw new Error("이 영상에는 소리가 없어요. 랠리 찾기는 타구음으로 하기 때문에 소리가 필요해요.");
  const trak = V.mp4.getTrackById(at.id), S = trak.samples, cfg = ascOf(trak);
  const sr = at.audio.sample_rate, K = 1500, PAD = 8, NIN = S.length * 1024;
  const rates = [SR, SR_SPEC], rs = rates.map(r => makeResampler(sr, r));
  const lens = rates.map(r => Math.ceil(NIN * r / sr)), outs = lens.map(n => new Int16Array(n));
  for (let f0 = 0; f0 < S.length; f0 += K) {
    const a = Math.max(0, f0 - PAD), b = Math.min(S.length, f0 + K + PAD), mainEnd = Math.min(S.length, f0 + K);
    const frames = [];
    for (let i = a; i < b;) {  // 붙어 있는 프레임은 한 번에 읽기
      let j = i + 1;
      while (j < b && S[j].offset === S[j - 1].offset + S[j - 1].size) j++;
      const buf = await V.src.read(S[i].offset, S[j - 1].offset + S[j - 1].size - S[i].offset);
      for (let k = i; k < j; k++) frames.push(buf.subarray(S[k].offset - S[i].offset, S[k].offset - S[i].offset + S[k].size));
      i = j;
    }
    const ab = await new OfflineAudioContext(1, 1, sr).decodeAudioData(adts(frames, cfg));
    const chs = [...Array(ab.numberOfChannels)].map((_, c) => ab.getChannelData(c));
    const g0 = a * 1024, n = ab.length, mono = new Float32Array(n);
    for (let i = 0; i < n; i++) { let v = 0; for (const c of chs) v += c[i]; mono[i] = v / chs.length; }  // ffmpeg -ac 1: 평균 (크기는 판정에 무관)
    const get = (j) => { const q = (j < 0 ? -j : j) - g0; return q >= 0 && q < n ? mono[q] : 0; };
    rs.forEach((R, q) => {
      const k0 = Math.ceil(f0 * 1024 * R.M / R.L), k1 = Math.min(lens[q], Math.ceil(mainEnd * 1024 * R.M / R.L)), out = outs[q];
      for (let k = k0; k < k1; k++) out[k] = Math.max(-32768, Math.min(32767, Math.round(R.at(k, get) * 32768)));
    });
    onProgress(mainEnd / S.length);
  }
  return { x8: outs[0], x22: outs[1], dur: NIN / sr };
}

// numpy percentile (선형 보간)
function percentile(a, q) {
  const b = Float64Array.from(a).sort(), p = (b.length - 1) * q / 100, lo = Math.floor(p), hi = Math.ceil(p);
  return b[lo] + (b[hi] - b[lo]) * (p - lo);
}

// rally_cut.hit_times
export function hitTimes(x8) {
  const N = x8.length;
  if (N < SR) return [];
  const n = Math.floor(N / HOP), e = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    let s = 0;
    for (let j = k * HOP; j < (k + 1) * HOP; j++) { const d = (x8[j] - (j ? x8[j - 1] : 0)) / 32768; s += d * d; }
    e[k] = Math.sqrt(s / HOP);
  }
  // 주변 1초(101칸) 중앙값, 가장자리는 끝값으로 채움 (np.pad edge)
  const w = 101, h = w >> 1, base = new Float64Array(n), win = new Float64Array(w);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < w; j++) win[j] = e[Math.min(n - 1, Math.max(0, i - h + j))];
    win.sort(); base[i] = win[h];
  }
  const p90 = percentile(e, LOUD_PCT), sep = Math.trunc(MIN_SEP * SR / HOP), out = [];
  for (let i = 0; i < n; i++) {
    if (!(e[i] > LOUD_K * base[i] && e[i] > p90)) continue;
    if (!out.length || i - out[out.length - 1] > sep) out.push(i);
    else if (e[i] > e[out[out.length - 1]]) out[out.length - 1] = i;
  }
  return out.map(i => i * HOP / SR);
}

// 1024점 실수 FFT (기수 2)
function fftPower(x) {
  const N = x.length, re = Float64Array.from(x), im = new Float64Array(N);
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; }
  }
  for (let len = 2; len <= N; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < N; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
  const P = new Float64Array(N / 2 + 1);
  for (let k = 0; k <= N / 2; k++) P[k] = re[k] * re[k] + im[k] * im[k];
  return P;
}

// rally_cut.pitch: 타구음마다 소리 중심 주파수(Hz)
export function pitch(x22, hits) {
  const win = new Float64Array(1024).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / 1023));
  const w = new Float64Array(1024);
  return hits.map(t => {
    const i = Math.trunc(t * SR_SPEC), s = Math.max(0, i - 256);
    if (s + 1024 > x22.length) return 0;
    for (let j = 0; j < 1024; j++) w[j] = x22[s + j] / 32768 * win[j];
    const P = fftPower(w);
    let num = 0, den = 0;
    for (let k = 0; k < P.length; k++) { num += k * SR_SPEC / 1024 * P[k]; den += P[k]; }
    return num / Math.max(den, 1e-12);
  });
}

const median = (a) => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[n >> 1] : (b[n / 2 - 1] + b[n / 2]) / 2; };

// rally_cut.rallies: [{a, b, hits, racket}], 버린 구간 수
export function rallies(hits, cents, dur, { gap = 5.0, minHits = 3, pre = 2.5, post = 2.0 } = {}) {
  const segs = [];
  let dropped = 0;
  if (!hits.length) return { segs, dropped };
  const md = median(cents), th = RACKET_RATIO * md, thHi = RACKET_MAX_RATIO * md;
  const groups = [];
  let cur = [0];
  for (let i = 1; i < hits.length; i++) {
    if (hits[i] - hits[cur[cur.length - 1]] <= gap) cur.push(i);
    else { groups.push(cur); cur = [i]; }
  }
  groups.push(cur);
  for (const g of groups) {
    if (g.length < minHits) continue;
    const rk = g.filter(i => th <= cents[i] && cents[i] <= thHi);
    if (!rk.length) { dropped++; continue; }
    const a = Math.max(0, hits[rk[0]] - pre), b = Math.min(dur, hits[g[g.length - 1]] + post);
    const last = segs[segs.length - 1];
    // hs = 구간 안 타구음 시각(원본 영상 초) — 서브 리턴 찾기용(2026-12-21). 다른 값은 rally_cut.py와 그대로.
    if (last && a <= last.b) { last.b = b; last.hits += g.length; last.racket += rk.length; last.hs.push(...g.map(i => hits[i])); }
    else segs.push({ a, b, hits: g.length, racket: rk.length, hs: g.map(i => hits[i]) });
  }
  return { segs, dropped };
}

export async function findRallies(V, { onStatus = () => {}, onProgress = () => {} } = {}) {
  onStatus("소리 읽는 중…");
  const { x8, x22, dur } = await decodeAudio(V, onProgress);
  onStatus("타구음 찾는 중…");
  const hits = hitTimes(x8), cents = pitch(x22, hits);
  const { segs, dropped } = rallies(hits, cents, dur);
  return { segs, dropped, hits, cents, dur };
}

export const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;
