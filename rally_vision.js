// 소리 없는 경기 영상에서 화면만 보고 랠리 찾기 (2026-12-22). rally_vision.py(swings·group)와 rally_cut.py track_chunk를 숫자 그대로 옮김 — 바꾸면 같이.
// 1초에 5장만 자세를 보고(영상은 끝까지 읽음) 서브·스트로크를 찾아 묶는다. 기준값의 근거는 rally_vision.py.
import * as A from "./analysis.js?v=f2caccc4";
import { frames } from "./video.js?v=f2caccc4";
import { eachPose, lanesPose, opt } from "./pipeline.js?v=f2caccc4";
import { colorsOf, scoreOf, beside } from "./who.js?v=f2caccc4";

export const FPS = 5;
const VIS_MIN = 0.78, SWING_V = 1.0, SWING_GAP = 0.9;
const SERVE_TOP = 0.05, SERVE_TOSS = 0.15, CASUAL_STANCE = 0.30, CASUAL_HAND = -0.11;
const STROKE_SPAN = 0.42, STROKE_PATH = 1.1, WEAK_SPAN = 0.30, WEAK_PATH = 0.65, REAL_V = 1.3, REAL_STANCE = 0.38, FAR_H = 0.78;
const GAP = 7.0, SERVE_NEW = 5.0, PRE_SERVE = 2.5, PRE_STROKE = 2.8, POST = 4.5;
const FEED_STILL = 0.12, FEED_APART = 0.25, FEED_LEFT = 0.14, FEED_OUT = 0.12, FEED_LOW = -0.10, FEED_HIP = 0.25, FEED_STANCE = 0.26;  // 피드(라켓을 옆에 든 채 서서 떨어뜨려 침)
const BEND = 0.30, BEND_MIN = 5, HINT_V = 0.6, HIT_NEAR = 0.7, AFTER_FEED = 0.8, AFTER_BEND = 0.4;
const SWING = new Set(["serve", "stroke", "weak"]);
export const RULE = 2;  // 저장해 둔 스윙 목록이 이 규칙으로 찾은 것인지 (2026-12-26 피드·공 줍기)
const fin = Number.isFinite;
const perc = (a, q) => { const b = [...a].sort((x, y) => x - y), p = (b.length - 1) * q / 100, lo = Math.floor(p); return b[lo] + (b[Math.ceil(p)] - b[lo]) * (p - lo); };

// P = 프레임마다 [[x, y, 신뢰도] × 17] 또는 null(못 찾음) → [{t, kind: "serve"|"stroke"|"weak"|"feed"|"hint"|"bend"|"rise"}]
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
    if (d[f] < HINT_V) break;
    if (got.every(g => Math.abs(f - g) > SWING_GAP * fps)) got.push(f);
  }
  const med = (a) => perc(a, 50);
  const isFeed = (f) => {
    const Q = [];
    for (let i = Math.max(0, f - 5); i < f - 1; i++) if (P[i]) Q.push(i);
    if (Q.length < 3) return false;
    const h = H[f], r = Q.map(i => [rel[i][0] / h, rel[i][1] / h]), l = Q.map(i => [(P[i][lw][0] - hip[i][0]) / h, (P[i][lw][1] - hip[i][1]) / h]);
    const side = Q.map(i => Math.sign(P[i][rw - 4][0] - P[i][lw - 4][0]));  // 라켓 쪽 어깨가 있는 방향
    const c = [med(r.map(q => q[0])), med(r.map(q => q[1]))];
    return Math.max(...r.map(q => len(q, c))) <= FEED_STILL
      && Math.max(...r.map((q, k) => len(q, l[k]))) >= FEED_APART
      && med(l.map((q, k) => q[0] * side[k])) <= FEED_LEFT
      && med(r.map((q, k) => q[0] * side[k])) >= FEED_OUT
      && Math.max(...Q.map(i => (mid(P[i], 1, 2)[1] - P[i][rw][1]) / h)) <= FEED_LOW
      && Math.max(...Q.map(i => len(hip[i], hip[f]) / h)) <= FEED_HIP
      && med(Q.map(i => Math.abs(P[i][11][0] - P[i][12][0]))) / h <= FEED_STANCE;
  };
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
    let kind = top >= SERVE_TOP && toss >= SERVE_TOSS ? "serve"
      : isFeed(f) ? "feed"
      : stance < CASUAL_STANCE && toss < CASUAL_HAND ? null  // 서서 공을 넘겨 주는 동작
      : span >= STROKE_SPAN && path >= STROKE_PATH ? "stroke"
      : span >= WEAK_SPAN && path >= WEAK_PATH ? (d[f] >= REAL_V && stance >= REAL_STANCE && toss >= CASUAL_HAND ? "stroke" : "weak") : null;  // 양손 백핸드는 손목이 덜 움직임
    if ((d[f] < SWING_V || !kind) && kind !== "feed") kind = "hint";
    out.push({ t: f / fps, kind, H: H[f] });
  }
  const big = out.filter(s => s.kind === "serve" || s.kind === "stroke").map(s => s.H), lim = big.length >= 5 ? FAR_H * perc(big, 50) : 0;
  const sw = out.filter(s => s.H >= lim).map(({ t, kind }) => ({ t, kind })), bends = [];
  const low = P.map((p, i) => !!p && (hip[i][1] - p[0][1]) / H[i] < BEND);
  for (let i = 0; i < n;) {  // 허리를 숙이고 있음 = 공 줍기. 몸을 낮춰 친 샷은 아님
    let j = i;
    while (j < n && (low[j] || (j > i && low[j + 1]))) j++;
    if (j - i >= BEND_MIN && !sw.some(s => (s.kind === "serve" || s.kind === "stroke") && i / fps - 0.4 <= s.t && s.t <= j / fps + 0.4)) bends.push([i / fps, j / fps]);
    i = Math.max(j, i + 1);
  }
  return [...sw.filter(s => !bends.some(([a, b]) => a <= s.t && s.t <= b)), ...bends.flatMap(([a, b]) => [{ t: a, kind: "bend" }, { t: b, kind: "rise" }])]
    .sort((x, y) => x.t - y.t || (x.kind < y.kind ? -1 : x.kind > y.kind ? 1 : 0));
}

// 스윙 → 랠리마다 [{t, kind}]. 피드·공 줍기를 사이에 두면 다른 랠리
export function group(ev) {
  const groups = [];
  let cut = true, fed = -99;
  for (const e of ev) {
    const t = e.t, kind = e.kind === "weak" && t - fed <= GAP - 2 ? "stroke" : e.kind;  // 피드한 공이 돌아와서 친 것
    if (!SWING.has(kind)) { cut = true; if (kind === "feed") fed = t; continue; }
    const g = groups[groups.length - 1];
    if (cut || t - g[g.length - 1].t > (kind === "serve" ? SERVE_NEW : GAP)) { groups.push([{ t, kind }]); cut = false; } else g.push({ t, kind });
  }
  return groups.map(g => { const i = g.findIndex(s => s.kind !== "weak"); return i < 0 ? null : g.slice(i); }).filter(Boolean);
}

// 작은 움직임(weak·hint) 때 공 맞는 소리가 있으면 스트로크, 소리가 없는 hint는 버림
export function withHits(ev, hits) {
  return ev.map(e => (e.kind === "weak" || e.kind === "hint") && hits.some(h => Math.abs(h - e.t) <= HIT_NEAR) ? { t: e.t, kind: "stroke" } : e).filter(e => e.kind !== "hint");
}

// 랠리 중인데 피드·공 줍기로 잘못 본 것을 걸러 냄 (rally_vision.py real_cuts)
export function realCuts(ev, hits) {
  const out = []; let last = -99, skip = false;
  for (let { t, kind } of ev) {
    const d = t - last;
    if (kind === "feed" && d < SOON_FEED && !hits.some(h => Math.abs(h - t) <= 0.4)) continue;
    if (kind === "feed" && SOON_FEED <= d && d <= BACK && hits.some(h => last + OPP[0] <= h && h <= t - 0.8)) kind = "stroke";
    if (kind === "bend") skip = d < SOON_BEND;
    if ((kind === "bend" || kind === "rise") && skip) continue;
    if (SWING.has(kind)) last = t;
    out.push({ t, kind });
  }
  return out;
}

// 소리로 찾은 랠리 + 화면으로 찾은 스윙 (2026-12-23, 앞뒤 다듬기 2026-12-26, rally_vision.py combine과 같음 — 바꾸면 같이). sound = [{a, b}] (여유 pre·post 포함), hits = 타구음 시각.
// swings 0 = 소리는 났지만 내 스윙이 안 보이는 구간 → keep일 때만 돌려줌
// 랠리가 끝나기 전에 잘리던 것 (2026-12-31, 이유와 숫자는 rally_vision.py): 뒤 여유 2.5 → 4.5초, 상대가 친 소리가 있으면 그 공이 떨어질 때까지, 60초 넘을 때만 5.2초 쉰 곳에서 나눔, 치자마자 나온 피드·숙임은 안 믿음
const SOON_FEED = 2.4, SOON_BEND = 2.5, BACK = 4.6, OPP = [0.8, 3.2], REPLY = 2.2, leadOf = (kind) => kind === "serve" ? 2.2 : 1.8;
const LONG = 60.0, LONG_GAP = 5.2, JOIN = 1.0;  // JOIN: 이 초 안에서 맞닿은 구간은 같은 랠리(같은 샷의 소리와 스윙 시각이 조금 다름)
export function combine(sound, ev, dur, hits = [], keep = false, pre = 2.5, post = 2.0, duo = false) {
  // duo = 복식 (2026-12-31): 발리는 손이 조금만 움직이고 랠리도 짧아 소리 구간 밖에 있을 때가 많음 → 작은 스윙(weak)은 영상 전체의 타구음과 맞춰 봄. 소리로만 찾은(내가 안 친) 랠리는 뺌
  if (duo) ev = ev.map(e => e.kind === "weak" && hits.some(h => Math.abs(h - e.t) <= HIT_NEAR) ? { t: e.t, kind: "stroke" } : e);
  const small = ev.filter(e => (e.kind === "weak" || e.kind === "hint") && hits.some(h => Math.abs(h - e.t) <= HIT_NEAR)).map(e => e.t);  // 작은 움직임 + 소리: 랠리 끝을 늘리는 데만 씀
  ev = realCuts(withHits(ev, hits.filter(h => sound.some(s => s.a <= h && h <= s.b))), hits);
  const parts = [], todo = group(ev).map(g => [g, g.every(s => s.kind === "serve")]).reverse();
  while (todo.length) {  // 60초 넘는 랠리는 가장 오래 쉰 곳에서 나눔
    const [g, only] = todo.pop(), head = g[0].kind === "serve" ? PRE_SERVE : PRE_STROKE, last = g[g.length - 1].t;
    let gap = 0, at = 0;
    for (let i = 0; i + 1 < g.length; i++) if (g[i + 1].t - g[i].t > gap) { gap = g[i + 1].t - g[i].t; at = i; }
    if (last - g[0].t + head + POST > LONG && gap >= LONG_GAP) todo.push([g.slice(at + 1), only], [g.slice(0, at + 1), only]);
    else {
      let opp = -99;  // 상대가 친 소리. 복식은 그 뒤로 파트너와 상대가 계속 치면(2.6초 안에 이어지면) 끝까지 따라감
      for (const h of hits) if (h >= last + OPP[0] && (h <= last + OPP[1] || duo && opp > 0 && h - opp <= 2.6)) opp = h; else if (h > last + OPP[1]) break;
      const end = Math.max(last + POST, opp + REPLY, ...small.filter(t => last + 1.8 <= t && t <= last + 5.0).map(t => t + 3.0));
      parts.push([g[0].t, last, head, end - last, only, g[0].kind]);
    }
  }
  const feeds = ev.filter(e => e.kind === "feed").map(e => e.t), mine = [...parts];
  const near = (x, y, a, b) => x <= b + JOIN && a - JOIN <= y;
  const quiet = [];
  for (const s of sound) {
    const a = s.a + pre, b = s.b - post;
    if (!mine.some(p => near(p[0], p[1], a, b)) && !quiet.some(p => near(p[0], p[1], a, b)) && !feeds.some(t => near(t, t, a, b))) { quiet.push([a, b]); parts.push([a, b, pre, post, false, "stroke"]); }
  }
  parts.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  // 앞뒤 여유를 붙이되 옆 랠리와 겹치면 가운데에서 나눔, 피드·공 줍기는 넘지 않음
  const after = [...feeds.map(t => [t, t + AFTER_FEED]), ...ev.filter(e => e.kind === "rise").map(e => [e.t, e.t + AFTER_BEND])];
  const before = [...feeds.map(t => [t, t - 1.0, 1.8]), ...ev.filter(e => e.kind === "bend").map(e => [e.t, e.t - 0.2, 2.5])];  // [언제, 끝낼 곳, 적어도 이만큼은 둠]
  const cut = parts.slice(1).map((q, i) => Math.max((parts[i][1] + q[0]) / 2, q[0] - leadOf(q[5])));  // 이웃한 랠리를 나누는 곳: 다음 스윙 바로 앞
  return parts.map(([a, b, p0, p1, only], i) => {
    const lo = i ? cut[i - 1] : 0, hi = i + 1 < parts.length ? cut[i] : dur;
    const x = Math.max(lo, a - p0, 0, ...after.filter(w => w[0] < a).map(w => Math.min(w[1], a - 0.6)));
    const y = Math.min(hi, b + p1, dur, ...before.filter(w => w[0] > b + 0.6).map(w => Math.min(Math.max(w[1], b + w[2]), w[0] - 0.6)));
    return { a: x, b: y, swings: ev.filter(e => SWING.has(e.kind) && x <= e.t && e.t < y).length, serveOnly: only, hs: [] };
  }).filter(s => keep || s.swings);
}

// 영상 전체에서 1초 5장 자세 추적 (track_chunk와 같음: 60초마다 새로 시작, 10초마다 전체를 다시 봐서 더 큰 사람이 있으면 옮겨 감)
// only = [{a, b}]이면 그 구간만 봄(소리로 찾은 랠리의 앞뒤를 다듬을 때). 나머지는 null
export async function trackVideo(V, { delegate = "GPU", onProgress = () => {}, only = null, who = null } = {}) {  // who = 복식에서 고른 '나'(who.js)
  const seen = new Set();
  const N = Math.floor(V.dur * FPS), P = new Array(N).fill(null), tick = new Map();
  for (let k = 0, i = 0; k < N; k++) {  // PC의 ffmpeg fps=5와 같은 프레임: (k+0.5)/5초 바로 앞 프레임
    while (i + 1 < V.n && V.ts[i + 1] < (k + 0.5) / FPS) i++;
    if (!only || only.some(s => s.a - 1 <= k / FPS && k / FPS <= s.b + 1)) tick.set(i, k);
  }
  const height = (pts) => { const q = A.bodyBbox(pts); return q[3] - q[1]; };
  const step = async (item, look, st) => {
    const { i } = item; let { prev, lost, was } = st;
    const k = tick.get(i), n = k % (60 * FPS);
    if (!n || k > was + 1) { prev = null; lost = 0; }
    was = k;
    // lost: 1 = 이 안에서는 전체 탐색을 하지 않게 (전체 탐색 시점은 아래에서 정함)
    let got = prev && await A.trackFrame(look, V.W, V.H, { prev, lost: 1 });
    got = got ? got.pts : null;
    if (who) {  // 장면마다 색을 확인해서 파트너면 버리고, 놓치면 화면 전체에서 나를 찾음
      if (got && scoreOf(who, colorsOf(item, V, got)) < 0) got = null;
      if (!got && lost % 3 === 0) {
        const read = (q) => colorsOf(item, V, q), E = (await A.everyone(look, V.W, V.H, true)).map(p => [scoreOf(who, read(p.pts)), p.pts, p.h]), me = E.filter(p => p[0] > 0).sort((a, b) => b[0] - a[0])[0], pt = E.filter(p => p[0] < 0).sort((a, b) => b[2] - a[2])[0];
        if (me) got = me[1];
        else if (pt) { const b = await beside(look, V.W, V.H, A.bodyBbox(pt[1]), [0.28, 0.22, 0.35][Math.floor(lost / 3) % 3], who, read); if (b) got = b.pts; }  // 카메라 가까이 선 파트너 바로 옆의 나 (2027-01-01)
      }
    } else if ((!got && lost % FPS === 0) || n % (10 * FPS) === 5 * FPS) {
      const b = await A.searchFull(look, V.W, V.H);
      if (b && (!got || height(b.pts) > 1.4 * height(got))) got = b.pts;
    }
    P[k] = got || null;
    if (got) { prev = got; lost = 0; } else if (++lost > 2 * FPS) prev = null;
    Object.assign(st, { prev, lost, was });
    onProgress(seen.add(i).size / tick.size);
    return !!got;
  };
  // 새 방식(WebGPU)은 몇 곳에서 나란히 (2026-12-26). 추적을 새로 시작하는 자리(60초마다·건너뛴 자리)에서만 나누므로 결과가 한 줄로 본 것과 같음
  const all = [...tick], K = opt.K, cut = [0];
  for (let j = 1; j < K; j++) { const c = all.findIndex(([, k], q) => q >= all.length * j / K && (k % (60 * FPS) === 0 || k > all[q - 1][1] + 1)); if (c > cut[cut.length - 1]) cut.push(c); }
  const fresh = () => ({ prev: null, lost: 0, was: -1 });
  const lanes = cut.map((c, j) => { const mine = new Set(all.slice(c, cut[j + 1]).map(([i]) => i)); return { want: (i) => mine.has(i), state: fresh(), step }; });
  if (!await lanesPose(V, delegate, lanes)) await eachPose(V, delegate, (i) => tick.has(i), fresh(), step);
  return P;
}

// 복식: 점수가 난 뒤나 경기가 끝나고 파트너와 라켓을 맞대며 인사하는 장면 (2027-01-01, 사용자 '끝나고 인사하는 장면인데 랠리로 잘못 인식').
//  라켓 부딪치는 소리가 공 치는 소리로 들려 작은 움직임(weak·hint)이 스윙이 됐음 → 그 순간 앞뒤 0.2초 세 장면 중 둘 이상(하나는 그 순간이거나 그 전)에서
//  다른 사람이 같은 깊이(키 비율 0.78 이상·발 높이 차 0.2H 안)로 1.9H(약 3m) 안에 있으면 "greet" = 스윙이 아니고 랠리가 끝난 것. 큰 스윙(stroke·serve)은 안 건드림.
//  12/31 복식 영상 2개(세 사람)에서 걸린 14번을 사진으로 확인: 라켓 맞대기 13번, 공 넘겨 주기 1번, 진짜 샷 0
const GREET_D = 1.9;
export async function greets(V, ev, who, hits = null, delegate = "GPU", onProgress = () => {}) {
  const want = new Map(), near = ev.map(() => []);
  ev.forEach((e, k) => {
    if (e.kind !== "weak" && !(e.kind === "hint" && (!hits || hits.some(h => Math.abs(h - e.t) <= HIT_NEAR)))) return;
    for (const d of [-0.2, 0, 0.2]) {  // 추적할 때와 같은 장면: (t + 0.1)초 바로 앞 프레임
      const t = e.t + d + 0.1; let lo = 0, hi = V.n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (V.ts[m] <= t) lo = m; else hi = m - 1; }
      if (!want.has(lo)) want.set(lo, []); want.get(lo).push([k, d]);
    }
  });
  if (!want.size) return ev;
  const size = (p) => ((p[11][1] + p[12][1]) / 2 - p[0][1]) * 1.13, hip = (p) => (p[7][0] + p[8][0]) / 2, foot = (p) => (p[11][1] + p[12][1]) / 2;
  const step = async (item, look) => {
    const E = (await A.everyone(look, V.W, V.H, true)).map(p => [scoreOf(who, colorsOf(item, V, p.pts)), p.pts]).filter(p => fin(p[0])).sort((a, b) => b[0] - a[0]);
    if (E.length > 1 && E[0][0] > 0) {
      const me = E[0][1], a = size(me);
      const ok = E.slice(1).some(([, q]) => { const b = size(q), M = Math.max(a, b); return a > 0 && b > 0 && Math.min(a, b) / M > 0.78 && Math.abs(foot(me) - foot(q)) < 0.2 * M && Math.abs(hip(me) - hip(q)) < GREET_D * M; });
      if (ok) for (const [k, d] of want.get(item.i)) near[k].push(d);
    }
    onProgress(0.99); return true;
  };
  const all = [...want.keys()].sort((a, b) => a - b), mid = all[all.length >> 1];
  const lanes = [(i) => i < mid, (i) => i >= mid].slice(0, opt.K).map((f, j, L) => ({ want: (i) => want.has(i) && (L.length < 2 || f(i)), state: {}, step }));
  if (!await lanesPose(V, delegate, lanes)) await eachPose(V, delegate, (i) => want.has(i), {}, step);
  return ev.map((e, k) => { const n = new Set(near[k]); return n.size > 1 && (n.has(0) || n.has(-0.2)) ? { t: e.t, kind: "greet" } : e; });
}

export const ruleOf = (who) => who ? RULE + 2 : RULE;  // 복식만 인사 장면을 빼므로 전에 찾은 복식 결과는 다시 찾음 (단식은 그대로)
export async function findByVideo(V, { hand = "r", hits = null, ...opt } = {}) {
  let ev = swings(await trackVideo(V, opt), hand);
  if (opt.who) ev = await greets(V, ev, opt.who, hits, opt.delegate, opt.onProgress);
  return { ev, rule: ruleOf(opt.who), dropped: 0, dur: V.dur, by: opt.only ? "trim" : "video" };
}
