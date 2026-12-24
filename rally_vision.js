// 소리 없는 경기 영상에서 화면만 보고 랠리 찾기 (2026-12-22). rally_vision.py(swings·group)와 rally_cut.py track_chunk를 숫자 그대로 옮김 — 바꾸면 같이.
// 1초에 5장만 자세를 보고(영상은 끝까지 읽음) 서브·스트로크를 찾아 묶는다. 기준값의 근거는 rally_vision.py.
import * as A from "./analysis.js?v=2e7e4f73";
import { frames } from "./video.js?v=2e7e4f73";
import { getLandmarker } from "./pipeline.js?v=2e7e4f73";

export const FPS = 5;
const VIS_MIN = 0.78, SWING_V = 1.0, SWING_GAP = 0.9;
const SERVE_TOP = 0.05, SERVE_TOSS = 0.15, CASUAL_STANCE = 0.30, CASUAL_HAND = -0.11;
const STROKE_SPAN = 0.42, STROKE_PATH = 1.1, WEAK_SPAN = 0.30, WEAK_PATH = 0.65, REAL_V = 1.3, REAL_STANCE = 0.38, FAR_H = 0.78;
const GAP = 7.0, SERVE_NEW = 5.0, PRE_SERVE = 2.5, PRE_STROKE = 3.8, POST = 3.0;
const fin = Number.isFinite;
const perc = (a, q) => { const b = [...a].sort((x, y) => x - y), p = (b.length - 1) * q / 100, lo = Math.floor(p); return b[lo] + (b[Math.ceil(p)] - b[lo]) * (p - lo); };

// P = 프레임마다 [[x, y, 신뢰도] × 17] 또는 null(못 찾음) → [{t, kind: "serve"|"stroke"|"weak"}]
export function swings(P, hand = "r", fps = FPS) {
  const n = P.length, rw = hand === "r" ? 6 : 5, lw = hand === "r" ? 5 : 6;
  const mid = (p, a, b) => [(p[a][0] + p[b][0]) / 2, (p[a][1] + p[b][1]) / 2];
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  P = P.map(p => {
    if (!p) return null;
    let vis = 0; for (let k = 0; k < 13; k++) vis += p[k][2] / 13;
    const hy = mid(p, 7, 8)[1], ay = mid(p, 11, 12)[1], sy = mid(p, 1, 2)[1];
    return vis >= VIS_MIN && !(ay - hy < 0.3 * Math.abs(hy - sy)) ? p : null;  // 신뢰도 낮음·발목이 골반 위 = 사람이 아님
  });
  const hip = P.map(p => p && mid(p, 7, 8));
  const h = P.map(p => {
    if (!p) return NaN;
    const sh = mid(p, 1, 2);
    return (len(p[0], sh) + len(sh, mid(p, 7, 8)) + (len(p[7], p[9]) + len(p[9], p[11]) + len(p[8], p[10]) + len(p[10], p[12])) / 2) / 0.88;
  });
  const H = h.map((_, i) => { const q = h.slice(Math.max(0, i - 2 * fps), i + 2 * fps + 1).filter(fin); return q.length > fps ? perc(q, 80) : NaN; });
  const rel = P.map((p, i) => p && [p[rw][0] - hip[i][0], p[rw][1] - hip[i][1]]);
  const d = P.map((p, i) => {
    const j = Math.max(0, i - 1);
    if (!p || !P[j]) return 0;
    const v = len(rel[i], rel[j]) * fps / H[i], hv = len(hip[i], hip[j]) * fps / H[i];
    return hv <= 4 && p[rw][2] >= 0.3 && fin(v) ? v : 0;
  });
  const got = [];
  for (const f of d.map((_, i) => i).sort((a, b) => d[b] - d[a])) {
    if (d[f] < SWING_V) break;
    if (got.every(g => Math.abs(f - g) > SWING_GAP * fps)) got.push(f);
  }
  const out = [];
  for (const f of got.sort((a, b) => a - b)) {
    let top = -Infinity, toss = -Infinity, stance = 0, x0 = Infinity, x1 = -Infinity, path = 0;
    for (let i = Math.max(0, f - fps), a = i, e = Math.min(n, f + Math.round(0.8 * fps) + 1); i < e; i++) {
      const p = P[i];
      if (!p) continue;
      top = Math.max(top, (p[0][1] - p[rw][1]) / H[f]); toss = Math.max(toss, (p[0][1] - p[lw][1]) / H[f]);
      stance = Math.max(stance, Math.abs(p[11][0] - p[12][0]) / H[f]);
      x0 = Math.min(x0, rel[i][0] / H[f]); x1 = Math.max(x1, rel[i][0] / H[f]);
      if (i > a && P[i - 1]) path += len(rel[i], rel[i - 1]) / H[f];
    }
    const span = x1 - x0;
    const kind = top >= SERVE_TOP && toss >= SERVE_TOSS ? "serve"
      : stance < CASUAL_STANCE && toss < CASUAL_HAND ? null  // 서서 공을 넘겨 주는 동작
      : span >= STROKE_SPAN && path >= STROKE_PATH ? "stroke"
      : span >= WEAK_SPAN && path >= WEAK_PATH ? (d[f] >= REAL_V && stance >= REAL_STANCE && toss >= CASUAL_HAND ? "stroke" : "weak") : null;  // 양손 백핸드는 손목이 덜 움직임
    if (kind) out.push({ t: f / fps, kind, H: H[f] });
  }
  const big = out.filter(s => s.kind !== "weak").map(s => s.H), lim = big.length >= 5 ? FAR_H * perc(big, 50) : 0;
  return out.filter(s => s.H >= lim).map(({ t, kind }) => ({ t, kind }));
}

// 스윙 → 랠리 구간. serveOnly = 서브 뒤에 이어지는 스윙이 없음(폴트·에이스)
export function group(ev, dur) {
  const groups = [];
  for (const s of ev) {
    const g = groups[groups.length - 1];
    if (g && s.t - g[g.length - 1].t <= (s.kind === "serve" ? SERVE_NEW : GAP)) g.push(s); else groups.push([s]);
  }
  const segs = [];
  for (let g of groups) {
    const i = g.findIndex(s => s.kind !== "weak");
    if (i < 0) continue;
    g = g.slice(i);
    segs.push({ a: Math.max(0, g[0].t - (g[0].kind === "serve" ? PRE_SERVE : PRE_STROKE)), b: Math.min(dur, g[g.length - 1].t + POST), swings: g.length, serveOnly: g.every(s => s.kind === "serve"), hs: [] });
  }
  return segs;
}

// 소리로 찾은 랠리 + 화면으로 찾은 스윙 (2026-12-23, rally_vision.py combine과 같음 — 바꾸면 같이). sound = [{a, b}] (여유 pre·post 포함)
const LONG = 30.0, LONG_GAP = 4.5, JOIN = 1.0;  // JOIN: 이 초 안에서 맞닿은 구간은 같은 랠리(같은 샷의 소리와 스윙 시각이 조금 다름)
export function combine(sound, ev, dur, pre = 2.5, post = 2.0) {
  const core = sound.map(s => [s.a + pre, s.b - post, pre, post, false]);
  for (const s of group(ev, dur)) {
    const t0 = ev.find(e => e.t >= s.a && e.kind !== "weak").t;
    core.push([t0, s.b < dur ? s.b - POST : Math.max(...ev.filter(e => e.t <= s.b).map(e => e.t)), t0 - s.a, POST, s.serveOnly]);
  }
  const out = [];
  for (const c of core.sort((x, y) => x[0] - y[0] || x[1] - y[1])) {
    const o = out[out.length - 1];
    if (o && c[0] <= o[1] + JOIN) { if (c[1] > o[1]) { o[1] = c[1]; o[3] = c[3]; } o[4] = o[4] && c[4]; } else out.push([...c]);
  }
  const parts = [], todo = out.reverse();
  while (todo.length) {  // 30초 넘는 랠리는 가장 오래 쉰 곳에서 나눔
    const c = todo.pop(), ts = [c[0], ...ev.filter(e => c[0] < e.t && e.t < c[1]).map(e => e.t), c[1]];
    let g = 0, at = 0;
    for (let i = 1; i < ts.length - 2; i++) if (ts[i + 1] - ts[i] > g) { g = ts[i + 1] - ts[i]; at = i; }
    if (c[1] - c[0] + c[2] + c[3] > LONG && g >= LONG_GAP) todo.push([ts[at + 1], c[1], PRE_STROKE, c[3], c[4]], [c[0], ts[at], c[2], POST, c[4]]);
    else parts.push(c);
  }
  return parts.map(([a, b, p0, p1, only], i) => {  // 옆 랠리와 여유가 겹치면 가운데에서 나눔
    const lo = i ? (parts[i - 1][1] + a) / 2 : 0, hi = i + 1 < parts.length ? (b + parts[i + 1][0]) / 2 : dur;
    const x = Math.max(lo, a - p0, 0), y = Math.min(hi, b + p1, dur);
    return { a: x, b: y, swings: ev.filter(e => x <= e.t && e.t < y).length, serveOnly: only, hs: [] };
  }).filter(s => s.swings);  // 소리는 났지만 내 스윙이 없는 구간은 뺌
}

// 영상 전체에서 1초 5장 자세 추적 (track_chunk와 같음: 60초마다 새로 시작, 10초마다 전체를 다시 봐서 더 큰 사람이 있으면 옮겨 감)
export async function trackVideo(V, { delegate = "GPU", onProgress = () => {} } = {}) {
  const L = await getLandmarker(delegate), detect = (cv) => L.detect(cv), tmp = document.createElement("canvas");
  const N = Math.floor(V.dur * FPS), P = new Array(N).fill(null), tick = new Map();
  for (let k = 0, i = 0; k < N; k++) {  // PC의 ffmpeg fps=5와 같은 프레임: (k+0.5)/5초 바로 앞 프레임
    while (i + 1 < V.n && V.ts[i + 1] < (k + 0.5) / FPS) i++;
    tick.set(i, k);
  }
  const height = (pts) => { const q = A.bodyBbox(pts); return q[3] - q[1]; };
  let prev = null, lost = 0;
  for await (const { i, canvas } of frames(V, (i) => tick.has(i))) {
    const k = tick.get(i), n = k % (60 * FPS);
    if (!n) { prev = null; lost = 0; }
    // lost: 1 = 이 안에서는 전체 탐색을 하지 않게 (전체 탐색 시점은 아래에서 정함)
    let got = prev && A.trackFrame(detect, canvas, V.W, V.H, { prev, lost: 1 }, tmp);
    got = got ? got.pts : null;
    if ((!got && lost % FPS === 0) || n % (10 * FPS) === 5 * FPS) {
      const b = A.searchFull(detect, canvas, V.W, V.H, tmp);
      if (b && (!got || height(b.pts) > 1.4 * height(got))) got = b.pts;
    }
    if (got) { prev = got; lost = 0; P[k] = got; } else if (++lost > 2 * FPS) prev = null;
    onProgress(k / N);
  }
  return P;
}

export async function findByVideo(V, { hand = "r", ...opt } = {}) {
  const ev = swings(await trackVideo(V, opt), hand);
  return { segs: combine([], ev, V.dur), ev, dropped: 0, dur: V.dur, by: "video" };
}
