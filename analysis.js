// analyze.py의 측정 로직을 그대로 옮긴 것 (2026-12-19). 숫자·순서를 바꾸지 말 것: PC 결과와 같아야 한다.
// P: 프레임마다 17관절 [x, y, vis] (원본 px, 없으면 NaN), Wd: world [x, y, z].
export const KP_NAMES = ["nose", "l_sh", "r_sh", "l_el", "r_el", "l_wr", "r_wr", "l_hip", "r_hip", "l_kn", "r_kn", "l_an", "r_an", "l_heel", "r_heel", "l_ft", "r_ft"];
export const KP_IDX = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
export const NI = Object.fromEntries(KP_NAMES.map((k, i) => [k, i]));
const fin = Number.isFinite;

// ---------------- 포즈 추적 (track_video)
export function poseToArrays(res, k, x0, y0, sx, sy) {
  const lm = res.landmarks[k], wl = res.worldLandmarks[k];
  return {
    pts: KP_IDX.map(i => [Math.fround(lm[i].x * sx + x0), Math.fround(lm[i].y * sy + y0), Math.fround(lm[i].visibility ?? 0)]),
    w: KP_IDX.map(i => [wl[i].x, wl[i].y, wl[i].z]),
  };
}
export function bodyBbox(pts) {
  let good = pts.filter(p => p[2] > 0.3);
  if (good.length < 5) good = pts;
  const xs = good.map(p => p[0]), ys = good.map(p => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

// look(x0, y0, w, h, 나갈 가로, 나갈 세로) = 화면의 그 네모를 잘라 사람을 찾음 → {landmarks, worldLandmarks}. 찾는 방식(WebGPU·MediaPipe)은 pipeline.js가 정함 (2026-12-26)

// 앞에서 찾은 선수(prev) 둘레만 512px로 키워 다시 찾기 (look_near)
export async function lookNear(look, W, H, prev) {
  const [x1, y1, x2, y2] = bodyBbox(prev);
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
  const side = Math.max(x2 - x1, y2 - y1) * 1.9 + 40;
  const x0 = Math.trunc(Math.max(0, cx - side / 2)), y0 = Math.trunc(Math.max(0, cy - side / 2));
  const x3 = Math.trunc(Math.min(W, cx + side / 2)), y3 = Math.trunc(Math.min(H, cy + side / 2));
  const cw = x3 - x0, ch = y3 - y0;
  if (!(cw > 0 && ch > 0)) return null;
  const scale = 512 / Math.max(cw, ch);
  const sw = Math.round(cw * scale), sh = Math.round(ch * scale);  // cv2.resize(fx=scale) 크기
  const res = await look(x0, y0, cw, ch, sw, sh);
  let bestd = null, got = null;
  for (let k = 0; k < res.landmarks.length; k++) {
    const { pts, w } = poseToArrays(res, k, x0, y0, cw, ch);
    const [bx1, by1, bx2, by2] = bodyBbox(pts);
    const d = Math.hypot((bx1 + bx2) / 2 - cx, (by1 + by2) / 2 - cy);
    if (bestd === null || d < bestd) { bestd = d; got = { pts, w }; }
  }
  return got && bestd > side * 0.45 ? null : got;
}

const SURE_VIS = 0.85;  // 관절이 이만큼 또렷하면 사람으로 봄. 아니면 그 둘레를 키워 한 번 더 확인
const NEAR_VIS = 0.80;  // 키워서 봤을 때 이만큼은 또렷해야 사람
const visMean = (pts) => pts.reduce((a, p) => a + p[2], 0) / pts.length;
// 사람다움 (person_like): 네트 기둥에 건 통을 선수로 보지 않게 (2026-12-25)
export function personLike(pts) {
  const [, y1, , y2] = bodyBbox(pts), mid = (a, b) => (pts[NI[a]][1] + pts[NI[b]][1]) / 2;
  const hip = mid("l_hip", "r_hip"), trunk = hip - mid("l_sh", "r_sh"), legs = mid("l_an", "r_an") - hip;
  return visMean(pts) ** 4 * (y2 - y1) * (0.6 * trunk < legs && legs < 2.4 * trunk ? 1 : 0.3);
}

// 작은 선수도 찾도록 프레임을 겹치는 타일로 나눠 탐색. 가장 사람다운 것을 고르고, 흐릿하면 다시 확인 (search_full)
async function lookAll(look, W, H, quick) {
  const found = [];
  for (const tile of [Math.trunc(H * 0.5), Math.trunc(H * 0.8)]) {
    const step = Math.trunc(tile / 2);
    for (let y0 = 0; y0 < Math.max(1, H - tile + 1); y0 += step) {
      if (quick && tile < H * 0.6 && y0 !== step) continue;  // 작은 조각은 가운데 줄만(선수가 서 있는 높이)
      for (let x0 = 0; x0 < Math.max(1, W - tile + 1); x0 += step) {
        const cw = Math.min(tile, W - x0), ch = Math.min(tile, H - y0);
        const res = await look(x0, y0, cw, ch, cw, ch);
        for (let k = 0; k < res.landmarks.length; k++) {
          const { pts, w } = poseToArrays(res, k, x0, y0, cw, ch);
          const [x1, y1, x2, y2] = bodyBbox(pts);
          found.push({ score: visMean(pts) * (y2 - y1), pts, w, like: personLike(pts), x: (x1 + x2) / 2, y: (y1 + y2) / 2, h: y2 - y1 });
        }
      }
    }
  }
  return found;
}
// pick(사람)이 true면 그 사람으로 끝. 가장 사람다운 순서로 물어봄
async function sureOnes(look, W, H, found, pick) {
  const most = (L, k) => L.reduce((a, c) => (c[k] > a[k] ? c : a));
  while (found.length) {
    const top = most(found, "like");
    const near = found.filter(c => Math.hypot(c.x - top.x, c.y - top.y) <= 0.5 * Math.max(c.h, top.h));  // 여러 타일에서 찾은 같은 사람
    const best = most(near, "score");  // 그중 가장 크고 확실한 것 (예전 규칙)
    let sure = visMean(best.pts) >= SURE_VIS;
    if (!sure) { const again = await lookNear(look, W, H, best.pts); sure = !!again && visMean(again.pts) >= NEAR_VIS; }
    if (sure && pick(best)) return best;
    found = found.filter(c => !near.includes(c));
  }
  return null;
}
export async function searchFull(look, W, H) { return sureOnes(look, W, H, await lookAll(look, W, H), () => true); }
// 화면의 모든 사람 (복식에서 나를 고를 때, who.js). quick = 작은 타일은 가운데 줄만(빠름)
export async function everyone(look, W, H, quick = false) { const L = []; await sureOnes(look, W, H, await lookAll(look, W, H, quick), (p) => { L.push(p); return false; }); return L; }

// 한 프레임 처리. state = { prev, lost } 를 이어서 넘긴다.
export async function trackFrame(look, W, H, state) {
  let got = null;
  if (state.prev) got = await lookNear(look, W, H, state.prev);
  if (!got && (!state.prev || state.lost >= 3)) {
    if (state.lost === 0 || state.lost % 15 === 3) {  // 잃어버리면 가끔만 전체 탐색 (느림)
      const b = await searchFull(look, W, H);
      if (b) got = { pts: b.pts, w: b.w };
    }
  }
  if (got) { state.prev = got.pts; state.lost = 0; }
  else { state.lost += 1; if (state.lost > 30) state.prev = null; }
  return got;
}

// ---------------- numpy 대응
function percentile(arr, q) {  // numpy 기본(linear)
  const a = arr.filter(fin).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const pos = (a.length - 1) * q / 100, lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}
function median(arr) { return percentile(arr, 50); }
function nanmedianCols(rows) {  // rows: [[x,y],...] → [median x, median y]
  return [0, 1].map(j => median(rows.map(r => r[j])));
}
// a: n×d 배열(NaN 가능) → 열마다 선형 보간 (np.interp: 양 끝은 가장 가까운 값)
export function interpNan(a) {
  const n = a.length, d = n ? a[0].length : 0, out = a.map(r => r.slice());
  for (let j = 0; j < d; j++) {
    const idx = []; for (let i = 0; i < n; i++) if (fin(out[i][j])) idx.push(i);
    if (idx.length < 2) continue;
    let p = 0;
    for (let i = 0; i < n; i++) {
      if (fin(a[i][j])) continue;
      if (i <= idx[0]) { out[i][j] = a[idx[0]][j]; continue; }
      if (i >= idx[idx.length - 1]) { out[i][j] = a[idx[idx.length - 1]][j]; continue; }
      while (idx[p + 1] < i) p++;
      const i0 = idx[p], i1 = idx[p + 1];
      out[i][j] = a[i0][j] + (a[i1][j] - a[i0][j]) * (i - i0) / (i1 - i0);
    }
  }
  return out;
}
function smooth(a, win) {  // 이동 평균, 양 끝은 가장자리 값으로 채움
  if (win <= 1) return a;
  const n = a.length, pad = Math.floor(win / 2), d = a[0].length;
  const g = (i) => a[Math.min(n - 1, Math.max(0, i))];
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = new Array(d).fill(0);
    for (let k = 0; k < win; k++) { const v = g(i - pad + k); for (let j = 0; j < d; j++) r[j] += v[j] / win; }
    out.push(r);
  }
  return out;
}
function gradient(a) {
  const n = a.length;
  return a.map((_, i) => a[0].map((__, j) => n < 2 ? 0 : i === 0 ? a[1][j] - a[0][j] : i === n - 1 ? a[n - 1][j] - a[n - 2][j] : (a[i + 1][j] - a[i - 1][j]) / 2));
}
const xy = (P, f, k) => [P[f][NI[k]][0], P[f][NI[k]][1]];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const hipMid = (P) => P.map(fr => [(fr[NI.l_hip][0] + fr[NI.r_hip][0]) / 2, (fr[NI.l_hip][1] + fr[NI.r_hip][1]) / 2]);
export const hipTrack = (P) => interpNan(hipMid(P));

// ---------------- 키 H (height_px)
export function heightPx(P) {
  const tot = [];
  for (let f = 0; f < P.length; f++) {
    const sh = [(P[f][NI.l_sh][0] + P[f][NI.r_sh][0]) / 2, (P[f][NI.l_sh][1] + P[f][NI.r_sh][1]) / 2];
    const hip = [(P[f][NI.l_hip][0] + P[f][NI.r_hip][0]) / 2, (P[f][NI.l_hip][1] + P[f][NI.r_hip][1]) / 2];
    const seg = (a, b) => dist(xy(P, f, a), xy(P, f, b));
    const head = dist(xy(P, f, "nose"), sh), torso = dist(sh, hip);
    const leg = (seg("l_hip", "l_kn") + seg("l_kn", "l_an") + seg("r_hip", "r_kn") + seg("r_kn", "r_an")) / 2;
    const t = head + torso + leg;
    if (fin(t)) tot.push(t);
  }
  if (!tot.length) return NaN;
  const tall = (v) => { const hi = percentile(v, 80); return median(v.filter(t => t >= hi)); }, h = tall(tot), m = median(tot);
  return (m < 0.45 * h ? tall(tot.filter(t => t <= 2 * m)) : h) / 0.88;  // 카메라 바로 앞을 지나간 큰 몸은 빼고 (2027-01-01, analyze.py와 같음)
}

// 프레임마다 그 순간 화면 속 키 (height_track, 2026-12-24): ±1초 관절 길이 합 80백분위 ÷ 0.88 × 1.04. 리포트 JS Hs와 같음.
// 이유: 선수가 카메라 앞을 지나간 랠리는 영상 키가 샷 때의 1.7배까지 커져 공·스윙을 놓쳤음
export function heightTrack(P, ts, Hpx, fps) {
  const n = P.length, seg = (f, a, b) => dist(xy(P, f, a), xy(P, f, b)), hips = hipMid(P);
  const tot = P.map((fr, f) => {
    const sh = [(fr[NI.l_sh][0] + fr[NI.r_sh][0]) / 2, (fr[NI.l_sh][1] + fr[NI.r_sh][1]) / 2];
    return dist(xy(P, f, "nose"), sh) + dist(sh, hips[f]) + (seg(f, "l_hip", "l_kn") + seg(f, "l_kn", "l_an") + seg(f, "r_hip", "r_kn") + seg(f, "r_kn", "r_an")) / 2;
  });
  const out = new Array(n).fill(Hpx); let lo = 0, hi = 0;
  for (let f = 0; f < n; f++) {
    while (ts[lo] < ts[f] - 1) lo++;
    while (hi < n && ts[hi] < ts[f] + 1) hi++;
    const v = tot.slice(lo, hi + 1).filter(fin);
    if (v.length > 0.4 * fps) { const x = percentile(v, 80) / 0.88 * 1.04; if (x > 0.45 * Hpx && x < 1.5 * Hpx) out[f] = x; }
  }
  return out;
}

// 관절 하나의 궤적: 가시도 낮은 점·튀는 점 제거 후 보간 (clean_track)
export function cleanTrack(P, Hpx, name) {
  const a = P.map(fr => { const p = fr[NI[name]]; return p[2] < 0.5 || !fin(p[2]) ? [NaN, NaN] : [p[0], p[1]]; });
  const n = a.length;
  for (let i = 0; i < n; i++) {
    const win = a.slice(Math.max(0, i - 3), Math.min(n, i + 4));
    if (!win.some(r => fin(r[0]) || fin(r[1]))) continue;
    const med = nanmedianCols(win);
    if (fin(a[i][0]) && fin(a[i][1]) && Math.hypot(a[i][0] - med[0], a[i][1] - med[1]) > 0.15 * Hpx) a[i] = [NaN, NaN];
  }
  return interpNan(a);
}

// 골반 기준 라켓 손목 속도 피크 = 스윙 후보 (find_shots). Hs = 프레임마다 키(heightTrack), 없으면 영상 키
export function findShots(P, fps, Hpx, hand, Hs = null) {
  const wr = cleanTrack(P, Hpx, hand + "_wr");
  const hip = interpNan(hipMid(P));
  if (!wr.every(r => fin(r[0]) && fin(r[1]))) return { picked: [], v: new Array(P.length).fill(0) };
  const rel = smooth(wr.map((r, i) => [r[0] - hip[i][0], r[1] - hip[i][1]]), fps >= 22 && fps < 45 ? 3 : 5);  // 30장 영상은 3장 (analyze.py find_shots)
  const v = gradient(rel).map((g, i) => Math.hypot(g[0], g[1]) * fps / (Hs ? Hs[i] : Hpx));
  const thr = Math.max(1.5, percentile(v, 98) * 0.4);
  const gap = Math.trunc(fps * 0.9);
  const order = v.map((x, i) => i).sort((a, b) => (fin(v[b]) ? v[b] : -Infinity) - (fin(v[a]) ? v[a] : -Infinity));
  const picked = [];
  for (const f of order) {
    if (!(v[f] >= thr)) break;
    if (picked.every(p => Math.abs(f - p) > gap)) picked.push(f);
  }
  return { picked: picked.sort((a, b) => a - b), v };
}

// 정면 영상에서 공이 비주력 쪽 0.2H 넘는 자리에서 맞았으면 백핸드 (analyze.py ball_side와 같음, 2026-12-22)
// 스윙 후보에서 공을 못 찾았을 때 대신 볼 순간 = 0.9초 안의 다음으로 빠른 봉우리 (analyze.py second_peak와 같음, 2026-12-25)
export function secondPeak(v, peak, picked, fps) {
  const r = Math.trunc(0.13 * fps), gap = Math.trunc(0.9 * fps); let best = null;
  for (let f = Math.max(0, peak - gap); f < Math.min(v.length, peak + gap + 1); f++) {
    if (Math.abs(f - peak) <= r || v[f] < Math.max(1.5, 0.8 * v[peak]) || v[f] < Math.max(...v.slice(Math.max(0, f - r), f + r + 1))) continue;
    if (picked.some(p => p !== peak && Math.abs(f - p) <= 0.5 * fps)) continue;
    if (best === null || v[f] > v[best]) best = f;
  }
  return best;
}
export const isFront = (view, net) => !!view && Math.abs(view.yaw) <= (net ? 45 : 30);  // analyze.py is_front와 같음 (2026-12-23)
export function ballSide(kind, P, c, ball, Hpx, front, hand) {
  if (kind !== "포핸드" || !ball || !front) return kind;
  const cx = ["l_sh", "r_sh", "l_hip", "r_hip"].reduce((a, k) => a + P[c][NI[k]][0], 0) / 4;
  return (ball[0] - cx) * (hand === "r" ? 1 : -1) > 0.2 * Hpx ? "백핸드" : kind;
}

// 치기 전 0.7~0.05초에 몸이 어느 쪽으로 돌아 있었나 (analyze.py turned_side와 같음, 2026-12-24 한 손 백핸드를 포핸드로 보던 문제)
export function turnedSide(P, Wd, c, prev, view, fps, Hpx, hand) {
  if (!view) return null;
  const r = (s) => Math.floor(s * fps + 0.5), a = Math.max(0, c - r(0.7), prev == null ? -1 : prev + r(0.5)), ang = [], off = [];
  for (let f = a; f <= c - r(0.05); f++) {
    const p = Wd[f][NI.l_sh], q = Wd[f][NI.r_sh], dx = p[0] - q[0], dz = p[2] - q[2];
    const w = ["l_sh", "r_sh", "l_hip", "r_hip"].reduce((s, k) => s + P[f][NI[k]][0], 0) / 4 - P[f][NI[hand + "_wr"]][0];
    if (fin(dx) && fin(dz) && fin(w)) { ang.push((Math.atan2(dz, dx) * 180 / Math.PI - view.yaw + 540) % 360 - 180); off.push(w / Hpx); }
  }
  if (ang.length < 5) return null;
  const m = hand === "r" ? 1 : -1, s = median(ang) * m, w = median(off) * m;
  return s > 30 && w < 0.05 ? "백핸드" : s < -30 && w > 0.1 ? "포핸드" : null;
}

// 샷 종류 대분류 (classify) — 리포트 JS가 더 세분함
export function classify(P, f, Hpx, hand, fps) {
  const wr = xy(P, f, hand + "_wr"), nose = xy(P, f, "nose");
  const ok = (p) => fin(p[0]) && fin(p[1]);
  if (ok(wr) && ok(nose) && wr[1] < nose[1] - 0.05 * Hpx) return "서브/스매시";
  // 포/백: 접촉 0.25초 전 ~ 접촉 다수결, 같으면 접촉 프레임 (analyze.py classify와 같음, 2026-12-20)
  const now = sideAt(P, f, Hpx, hand);
  if (fps) {
    let nf = 0, nb = 0;
    for (let k = Math.max(0, f - Math.floor(0.25 * fps + 0.5)); k <= f; k++) { const s = sideAt(P, k, Hpx, hand); if (s === "포핸드") nf++; else if (s === "백핸드") nb++; }
    if (nf !== nb) return nf > nb ? "포핸드" : "백핸드";
  }
  return now || "포핸드";
}
// 서브 접촉 후보가 팔로스루에 잡힌 경우 손목 최고점으로 (analyze.py serve_top과 같음, 2026-12-20)
export function serveTop(P, c0, fps, Hpx, hand) {
  let best = -Infinity, bf = null;
  for (let f = Math.max(0, c0 - Math.floor(0.4 * fps + 0.5)); f <= c0; f++) {
    const d = (P[f][NI.nose][1] - P[f][NI[hand + "_wr"]][1]) / Hpx;
    if (fin(d) && d > best) { best = d; bf = f; }
  }
  const r = bf != null && best >= 0.12 && best < 0.5 && c0 - bf >= 0.08 * fps ? bf : c0, wi = NI[hand + "_wr"];
  if (P.slice(Math.max(0, c0 - 2), c0 + 3).some(p => p[wi][2] < 0.5)) {  // 토스 중에 라켓 손이 몸에 가려 튄 순간을 스윙으로 고른 경우 (2027-01-01, analyze.py serve_top과 같음)
    best = 0.12; bf = null;
    for (let f = c0 + 1; f < Math.min(P.length, c0 + Math.trunc(0.45 * fps) + 1); f++) { const d = (P[f][NI.nose][1] - P[f][wi][1]) / Hpx; if (P[f][wi][2] >= 0.5 && best <= d && d < 0.5) { best = d; bf = f; } }
    if (bf !== null && serveShape(P, bf, fps, Hpx, hand)) return bf;
  }
  return r;
}
// ±0.15초 안에 손목이 코보다 0.12H 위로 갔고 접촉 손목이 최고점보다 0.05H 넘게 낮으면 서브: 접촉 = 손목 최고점, 공 버림 (analyze.py serve_fix)
// 짝으로 찾은 공이 코보다 0.35H 넘게 위가 아니면 서브가 아님 (2026-12-24, 라켓을 머리 위로 넘기는 포핸드 마무리)
export function serveFix(P, c, ball, fps, Hpx, hand, pair = false) {
  if (pair && ball && P[c][NI.nose][1] - ball[1] < 0.35 * Hpx) return [c, ball];
  const h = (f) => (P[f][NI.nose][1] - P[f][NI[hand + "_wr"]][1]) / Hpx;
  const d0 = h(c);
  let best = -Infinity, bf = null;
  for (let f = Math.max(0, c - Math.floor(0.15 * fps + 0.5)); f <= Math.min(P.length - 1, c + Math.floor(0.15 * fps + 0.5)); f++) {
    const d = h(f); if (fin(d) && d > best) { best = d; bf = f; }
  }
  return bf != null && best >= 0.12 && best < 0.5 && !(fin(d0) && d0 >= best - 0.05) ? [bf, null] : [c, ball];
}
// 서브 토스를 샷으로 본 것인가 (2027-01-01, analyze.py tossing과 같음)
export function tossing(P, c, fps, h, hand) {
  const off = NI[(hand === "r" ? "l" : "r") + "_wr"], k0 = Math.max(0, c - Math.trunc(0.15 * fps)), k1 = Math.min(P.length, c + Math.trunc(0.5 * fps) + 1), up = (f) => (P[f][NI.nose][1] - P[f][off][1]) / h;
  let low = null, best = null;
  for (let f = k0; f < k1; f++) { const u = up(f); if (!Number.isFinite(u)) continue; if (f <= c + Math.trunc(0.05 * fps) && (low === null || u < low)) low = u; if (f >= c && (best === null || u > up(best))) best = f; }
  if (low === null || best === null) return false;
  const rw = (P[best][NI.nose][1] - P[best][NI[hand + "_wr"]][1]) / h;
  return up(best) >= 0.11 && up(best) - low >= 0.40 && rw <= up(best) - 0.03;
}
// 공을 못 찾았어도 서브 모양인가 (2027-01-01, analyze.py serve_shape와 같음)
export function serveShape(P, c, fps, h, hand) {
  const ok = (f, w, t) => (P[f][NI.nose][1] - P[f][NI[w + "_wr"]][1]) / h >= t;
  if (!ok(c, hand, 0.12)) return false;
  for (let f = Math.max(0, c - Math.trunc(1.5 * fps)); f < Math.max(0, c - Math.trunc(0.2 * fps)); f++) if (ok(f, hand === "r" ? "l" : "r", 0.14)) return true;
  return false;
}
// 한 프레임에서 라켓 손이 몸 어느 쪽인가 (analyze.py side_at)
function sideAt(P, f, Hpx, hand) {
  const o = hand === "r" ? "l" : "r";
  const wr = xy(P, f, hand + "_wr"), ow = xy(P, f, o + "_wr");
  const ok = (p) => fin(p[0]) && fin(p[1]);
  if (ok(ow) && dist(wr, ow) < 0.12 * Hpx) return "백핸드";
  const shh = xy(P, f, hand + "_sh"), sho = xy(P, f, o + "_sh");
  const pts = ["l_sh", "r_sh", "l_hip", "r_hip"].map(k => xy(P, f, k));
  const ctr = [pts.reduce((a, p) => a + p[0], 0) / 4, pts.reduce((a, p) => a + p[1], 0) / 4];
  const ax = [shh[0] - sho[0], shh[1] - sho[1]], na = Math.hypot(ax[0], ax[1]);
  if (ok(ax) && na > 1e-6 && ok(wr)) {
    const d = ((wr[0] - ctr[0]) * ax[0] + (wr[1] - ctr[1]) * ax[1]) / na;
    if (d < -0.15 * Hpx) return "백핸드";  // ctr에 NaN이 있으면 비교가 false (numpy와 같음)
  }
  return ok(wr) ? "포핸드" : null;
}

// 테이크백 세팅 자세 (set_position)
export function setPosition(P, c, fps, Hpx, hand) {
  const wr = cleanTrack(P, Hpx, hand + "_wr");
  const a = Math.max(0, c - Math.trunc(1.0 * fps));
  const b = Math.max(a + 1, c - Math.trunc(0.25 * fps));
  const ys = wr.slice(a, b).map(r => r[1]);
  if (!ys.some(fin)) return { top: a, hold: [a] };
  let top = a, best = Infinity;
  ys.forEach((y, i) => { if (fin(y) && y < best) { best = y; top = a + i; } });
  const lim = wr[top][1] + 0.06 * Hpx;
  let lo = top; while (lo - 1 >= a && wr[lo - 1][1] <= lim) lo--;
  let hi = top; while (hi + 1 < c - Math.trunc(0.12 * fps) && wr[hi + 1][1] <= lim) hi++;
  const hold = []; for (let f = lo; f <= hi; f++) hold.push(f);
  return { top, hold };
}

// 촬영 방향 (camera_view) — 측정값에는 안 쓰고 리포트의 신뢰도 표시에만
export function cameraView(P, Wd, hand) {
  let s = 0, c = 0, m = 0;
  for (let f = 0; f < P.length; f++) {
    const d = [0, 1, 2].map(j => Wd[f][NI.l_hip][j] - Wd[f][NI.r_hip][j]);
    const vis = Math.min(P[f][NI.l_hip][2], P[f][NI.r_hip][2]);
    if (!d.every(fin) || !(vis >= 0.5)) continue;
    const a = Math.atan2(d[2], d[0]); s += Math.sin(a); c += Math.cos(a); m++;
  }
  if (m < 10) return null;
  s /= m; c /= m;
  const yaw = Math.atan2(s, c) * 180 / Math.PI, ay = Math.abs(yaw);
  const label = ay < 30 ? "정면" : ay < 60 ? "정면 대각" : ay <= 120 ? "측면" : "후면 쪽";
  const side = ay >= 10 ? ((yaw > 0) === (hand === "r") ? "포핸드 쪽" : "백핸드 쪽") : null;
  return { yaw: Math.round(yaw * 10) / 10, R: Math.round(Math.hypot(s, c) * 100) / 100, label, side };
}

// 리포트 사진 영역 (crop_box)
export function cropBox(P, a, b, Hpx, W, H) {
  const pts = [];
  for (let f = a; f <= b; f++) for (const p of P[f]) if (fin(p[0]) && fin(p[1])) pts.push(p);
  if (!pts.length) return [0, 0, W, H];
  const x1 = Math.min(...pts.map(p => p[0])), x2 = Math.max(...pts.map(p => p[0]));
  const y1 = Math.min(...pts.map(p => p[1])), y2 = Math.max(...pts.map(p => p[1]));
  const pad = 0.55 * Hpx, cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
  let side = Math.max(x2 - x1, y2 - y1) + 2 * pad;
  side = Math.min(side, W, H);
  const clip = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  return [Math.trunc(clip(cx - side / 2, 0, W - side)), Math.trunc(clip(cy - side / 2, 0, H - side)), Math.trunc(side), Math.trunc(side)];
}
