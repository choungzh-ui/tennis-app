// analyze.py의 ball_blobs / ball_contact를 그대로 옮김 (2026-12-19). 숫자를 바꾸면 analyze.py도 같이.
// 공 후보 = 움직이는 형광 노랑 덩어리. 나가는 공(빠름)과 들어오는 공을 시간까지 맞춰 외삽해 만나는 점 = 접촉.
import { clocks, follow, same } from "./flight.js?v=7779e5bc";
const fin = Number.isFinite;

// RGBA(ROI) → OpenCV와 같은 8비트 회색(BGR2GRAY)과 노란색 마스크(BGR2HSV + inRange (22,60,100)~(50,255,255))
// HSV는 OpenCV의 정수 나눗셈 표 방식 그대로 (2026-12-19): 1,677만 색 전부 H·S가 OpenCV와 같음.
// 실수 계산 + 반올림이던 이전 방식은 1,641색에서 노란색 판정이 달랐음.
const rint = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 || (d === 0.5 && f % 2) ? f + 1 : f; };  // cvRound(짝수 반올림)
const SDIV = new Int32Array(256), HDIV = new Int32Array(256);
for (let i = 1; i < 256; i++) { SDIV[i] = rint((255 << 12) / i); HDIV[i] = rint((180 << 12) / (6 * i)); }
export function grayAndYellow(rgba, w, h) {
  const n = w * h, gray = new Uint8Array(n), col = new Uint8Array(n);
  for (let p = 0, q = 0; p < n; p++, q += 4) {
    const r = rgba[q], g = rgba[q + 1], b = rgba[q + 2];
    gray[p] = (r * 9798 + g * 19235 + b * 3735 + 16384) >> 15;  // OpenCV 5 BGR2GRAY (15비트 계수, 1,677만 색 전부 일치. 14비트 계수는 43,864색 다름)
    const v = Math.max(r, g, b);
    if (v < 100) continue;
    const d = v - Math.min(r, g, b);
    if (((d * SDIV[v] + 2048) >> 12) < 60) continue;
    let hh = v === r ? g - b : v === g ? b - r + 2 * d : r - g + 4 * d;
    hh = (hh * HDIV[d] + 2048) >> 12;
    if (hh < 0) hh += 180;
    if (hh >= 22 && hh <= 50) col[p] = 1;
  }
  return { gray, col };
}

// 폰 크롬이 주는 RGB에서 원본 밝기·색차를 되살림 (2026-12-26, 이유는 video.js roiPix). c = RGBA(w·h, 둘 다 짝수)
// 필요한 2×2 칸만 그때그때 계산(lazy). 결과 b = 밝기 w·h개 + 색차(U, V 번갈아) w·h/2개 (w·h는 짝수)
export function unmix(c, w, h, m) {
  const [kr, kb] = m === "bt601" ? [0.299, 0.114] : [0.2126, 0.0722], kg = 1 - kr - kb, n = w * h, b = new Uint8ClampedArray(n * 1.5), ok = new Uint8Array(n >> 2);
  const su = 224 / 255 / (2 * (1 - kb)), sv = 224 / 255 / (2 * (1 - kr)), gu = 2 * (1 - kb) * kb / kg * 255 / 224, gv = 2 * (1 - kr) * kr / kg * 255 / 224;
  const lazy = (X, Y) => {
    const x = X & ~1, y = Y & ~1, id = (y * w >> 2) + (x >> 1);
    if (ok[id]) return;
    ok[id] = 1;
    const p0 = y * w + x; let u = 0, v = 0, k = 0, ua = 0, va = 0;
    for (let j = 0; j < 4; j++) {
      const q = 4 * (p0 + (j & 1) + (j >> 1) * w), R = c[q], G = c[q + 1], B = c[q + 2], l = kr * R + kg * G + kb * B;
      ua += B - l; va += R - l;
      if (R && G && B && R < 255 && G < 255 && B < 255) { u += B - l; v += R - l; k++; }
    }
    if (!k) { u = ua; v = va; k = 4; }  // 네 점이 다 잘렸으면 있는 대로
    const U = Math.round(u / k * su + 128), S = Math.round(v / k * sv + 128), z = n + (y >> 1) * w + x;
    b[z] = U; b[z + 1] = S;
    for (let j = 0; j < 4; j++) {
      const p = p0 + (j & 1) + (j >> 1) * w, q = 4 * p, R = c[q], G = c[q + 1], B = c[q + 2];
      b[p] = Math.round((R && B && R < 255 && B < 255 || !G || G > 254 ? kr * R + kg * G + kb * B : G + gu * (U - 128) + gv * (S - 128)) * 219 / 255 + 16);
    }
  };
  return { b, lazy, src: c };
}
// 색차를 2×2에 그대로 편 그림인가 (사이를 부드럽게 이은 그림이면 되살릴 수 없음): 한 칸 네 점의 색차가 반올림(±0.6)보다 크게 다른 칸이 거의 없어야 함
export function blocky(c, w, h, m) {
  const [kr, kb] = m === "bt601" ? [0.299, 0.114] : [0.2126, 0.0722], kg = 1 - kr - kb; let n = 0, bad = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, ok = true;
    for (let j = 0; j < 4 && ok; j++) {
      const q = 4 * ((y + (j >> 1)) * w + x + (j & 1)), R = c[q], G = c[q + 1], B = c[q + 2], l = kr * R + kg * G + kb * B;
      ok = R > 0 && G > 0 && B > 0 && R < 255 && G < 255 && B < 255;
      u0 = Math.min(u0, B - l); u1 = Math.max(u1, B - l); v0 = Math.min(v0, R - l); v1 = Math.max(v1, R - l);
    }
    if (ok) { n++; if (u1 - u0 > 2.5 || v1 - v0 > 2.5) bad++; }
  }
  return n > 0 && bad / n < 0.002;
}
const unmixAll = (c, w, h, m) => { const u = unmix(c, w, h, m); for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) u.lazy(x, y); return u.b; };

// ---- 필요한 점만 계산 (2026-12-24, 분석 속도): P = video.js roiPix. 노란 점은 화면의 1%도 안 되고, 회색은 그 둘레에서만 필요함. 값은 위 grayAndYellow를 네모 전체에 한 것과 같음.
const sat = (x) => x < 0 ? 0 : x > 255 ? 255 : x;
const isYel = (r, g, b) => {
  const v = Math.max(r, g, b); if (v < 100) return false;
  const d = v - Math.min(r, g, b); if (((d * SDIV[v] + 2048) >> 12) < 60) return false;
  let hh = v === r ? g - b : v === g ? b - r + 2 * d : r - g + 4 * d;
  hh = (hh * HDIV[d] + 2048) >> 12; if (hh < 0) hh += 180;
  return hh >= 22 && hh <= 50;
};
const rgbOf = (T, y, u, v) => { const f = T.fy[y]; return [sat(f + T.rv[v]), sat(f + T.gu[u] + T.gv[v]), sat(f + T.bu[u])]; };
// 네모 안 노란 점의 번호(y·w + x) 목록, 작은 번호부터
export function yellowIdx(P) {
  const { w, h } = P, out = [];
  if (P.rgba) { const c = P.rgba; for (let p = 0, q = 0; p < w * h; p++, q += 4) if (isYel(c[q], c[q + 1], c[q + 2])) out.push(p); return out; }
  if (P.lazy) {  // RGB에서 되살리는 영상(폰 크롬): 노랑일 수 있는 점만 되살려 같은 계산. 여유는 모든 색으로 확인(노란 색 170만 개 중 잘못 버림 0)
    const { T, b, ox, oy, src, L: [A, B] } = P, W = A.stride;
    for (let y = 0; y < h; y++) for (let x = 0, X = ox, q = 4 * ((y + oy) * W + ox); x < w; x++, X++, q += 4) {
      const r = src[q], g = src[q + 1], bl = src[q + 2], v = r > g ? r : g, d = v - bl;
      if (v < 98 || d * 255 < 59 * v - 640 || (r > g ? g - bl < 0.7 * d - 3 : r - bl < 0.31 * d - 3)) continue;  // 색상 22~50 = 빨강이 크면 (G−B)/d ≥ 0.72, 초록이 크면 (R−B)/d ≥ 0.32
      P.lazy(X, y + oy);
      const z = B.offset + ((y + oy) >> 1) * W + (X & ~1);
      if (isYel(...rgbOf(T, b[(y + oy) * W + X], b[z], b[z + 1]))) out.push(y * w + x);
    }
    return out;
  }
  const { T, b, ox, oy, cs, L: [A, B, C] } = P, tab = T.yel;  // tab[u<<8|v]: 0 아직 모름, 1 어떤 밝기여도 노랑 아님, 2 노랑일 수 있음
  for (let y = 0; y < h; y++) {
    const ry = A.offset + (y + oy) * A.stride + ox, cy = (y + oy) >> 1, ru = B.offset + cy * B.stride, rv = C.offset + cy * C.stride;
    for (let x = 0; x < w;) {
      const cx = (x + ox) >> 1, u = b[ru + cx * cs], v = b[rv + cx * cs], k = u << 8 | v, end = Math.min(w, (cx + 1) * 2 - ox);
      if (!tab[k]) { tab[k] = 1; for (let l = 0; l < 256; l++) if (isYel(...rgbOf(T, l, u, v))) { tab[k] = 2; break; } }
      if (tab[k] === 2) for (; x < end; x++) if (isYel(...rgbOf(T, b[ry + x], u, v))) out.push(y * w + x);
      x = end;
    }
  }
  return out;
}
function grayAt(P, x, y) {
  if (P.rgba) { const q = (y * P.w + x) * 4, c = P.rgba; return (c[q] * 9798 + c[q + 1] * 19235 + c[q + 2] * 3735 + 16384) >> 15; }
  const { T, b, cs, L } = P, X = x + P.ox, Y = y + P.oy, cx = (X >> 1) * cs, cy = Y >> 1;
  if (P.lazy) P.lazy(X, Y);
  const f = T.fy[b[L[0].offset + Y * L[0].stride + X]], u = b[L[1].offset + cy * L[1].stride + cx], v = b[L[2].offset + cy * L[2].stride + cx];
  return (sat(f + T.rv[v]) * 9798 + sat(f + T.gu[u] + T.gv[v]) * 19235 + sat(f + T.bu[u]) * 3735 + 16384) >> 15;
}

// 프레임 f의 공 후보 [(x, y, area)] (ball_blobs). P0,P1,P2 = f-2, f, f+2 (roiPix), 네모가 (x0, y0)에서 시작
// big = 공 크기 위쪽 한계(px², 카메라로 다가오는 공용, 2026-12-24)
export function ballBlobs(P0, P1, P2, x0, y0, Hpx, big = 0) {
  const { w, h } = P1, n = w * h, col = yellowIdx(P1), mo = new Uint8Array(n);  // mo: 0 아직 모름, 1 안 움직임, 2 움직임
  const moved = (x, y) => {
    const p = y * w + x;
    if (!mo[p]) { const g = grayAt(P1, x, y); mo[p] = Math.abs(g - grayAt(P0, x, y)) > 15 && Math.abs(g - grayAt(P2, x, y)) > 15 ? 2 : 1; }
    return mo[p] === 2;
  };
  // 움직임을 3×3 팽창한 뒤 노란색과 AND
  const m = new Uint8Array(n);
  for (const p of col) {
    const x = p % w, y = (p - x) / w;
    let hit = 0;
    for (let dy = -1; dy <= 1 && !hit; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx >= 0 && xx < w && moved(xx, yy)) { hit = 1; break; } } }
    m[p] = hit;
  }
  // 8방향 연결 덩어리. 순서는 OpenCV connectedComponents와 같게 = 덩어리가 처음 나오는 2×2 블록 순서(두 줄씩 훑음).
  // 궤적 잇기가 먼저 온 덩어리부터 하므로 순서가 다르면 다른 궤적이 됨 (무작위 그림 300장 전부 이 순서와 일치, 2026-12-19).
  const lab = new Int32Array(n), out = [], stack = [];
  const amin = (0.02 * Hpx) ** 2, amax = big || (0.11 * Hpx) ** 2;
  let L = 0;
  const bw2 = (w + 1) >> 1;
  for (const p0 of col) {
    if (!m[p0] || lab[p0]) continue;
    L++; lab[p0] = L; stack.push(p0);
    let area = 0, sx = 0, sy = 0, xmin = w, xmax = -1, ymin = h, ymax = -1, key = Infinity;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p - x) / w;
      area++; sx += x; sy += y; const k = (y >> 1) * bw2 + (x >> 1); if (k < key) key = k;
      if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (y < ymin) ymin = y; if (y > ymax) ymax = y;
      for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= h) continue; for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= w) continue; const q = yy * w + xx; if (m[q] && !lab[q]) { lab[q] = L; stack.push(q); } } }
    }
    const bw = xmax - xmin + 1, bh = ymax - ymin + 1;
    if (amin <= area && area <= amax && Math.max(bw, bh) <= 6 * Math.max(1, Math.min(bw, bh))) out.push([sx / area + x0, sy / area + y0, area, key]);
  }
  return out.sort((a, b) => a[3] - b[3]).map(o => o.slice(0, 3));
}

// ---- 들어오는 공·나가는 공 짝 찾기 (2026-12-22, analyze.py pair_contact와 숫자가 같아야 함. 이유·근거는 거기와 CLAUDE.md '공 찾기 짝 맞추기')
const r5 = (v) => Math.floor(v + 0.5);
const med = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const lin3 = (pts, k) => {
  const n = pts.length; let m = 0, sxx = 0; for (const p of pts) m += p[0]; m /= n;
  for (const p of pts) sxx += (p[0] - m) ** 2;
  return [1, 2].map(c => { let mv = 0, sxy = 0; for (const p of pts) mv += p[c]; mv /= n; for (const p of pts) sxy += (p[0] - m) * (p[c] - mv); return mv + sxy / sxx * (k - m); });
};
const step = (t, j) => { const d = t[j + 1][0] - t[j][0]; return [(t[j + 1][1] - t[j][1]) / d, (t[j + 1][2] - t[j][2]) / d]; };
// 1초 30장 영상이면 2, 60장이면 1 (2026-12-24, 아이폰 기본 = 30장). 이유는 analyze.py slow_fps
export const slowFps = (fps) => fps >= 45 ? 1 : Math.min(3, Math.floor(60 / fps + 0.5));
const jump = (t, j, a, b, Hpx, r = 1) => {
  const st = []; for (let i = a; i < b; i++) st.push(step(t, i));
  const v = step(t, j); return Math.hypot(v[0] - med(st.map(q => q[0])), v[1] - med(st.map(q => q[1]))) > 0.045 * r * Hpx;
};
const cleanEnd = (t, Hpx, r = 1) => { const n = t.length; for (let j = Math.max(2, n - 7); j < n - 1; j++) if (jump(t, j, Math.max(0, j - 3), j, Hpx, r)) return t.slice(0, j + 1); return t; };
const cleanStart = (t, Hpx, r = 1) => { const n = t.length; for (let j = Math.min(4, n - 4); j >= 0; j--) if (jump(t, j, j + 1, Math.min(n - 1, j + 4), Hpx, r)) return t.slice(j + 1); return t; };
const slowBall = (t, Hpx, r = 1) => {
  if (t.length < 6) return false;
  const q = t.slice(-6);
  for (let i = 0; i < 5; i++) if (Math.hypot(...step(q, i)) >= 0.065 * r * Hpx) return false;
  return q.every(p => { const L = lin3(q, p[0]); return Math.max(Math.abs(L[0] - p[1]), Math.abs(L[1] - p[2])) < 0.015 * Hpx; });
};
// 들어오는 공과 나가는 공이 한 궤적으로 이어진 경우 나눔 (analyze.py split_hits와 같음, 2026-12-24): 앞 3걸음과 뒤 3걸음의 속도 차가 가장 크고 0.08H를 넘는 점(양쪽에 넣음)
const splitHits = (t, Hpx, r = 1) => {
  const st = []; for (let i = 0; i < t.length - 1; i++) st.push(step(t, i));
  const m = (a, k) => med(a.map(q => q[k])); let best = null;
  for (let j = 3; j < t.length - 3; j++) {
    const a = st.slice(j - 3, j), b = st.slice(j, j + 3), d = Math.hypot(m(b, 0) - m(a, 0), m(b, 1) - m(a, 1));
    if (d > 0.08 * r * Hpx && (best === null || d > best[0])) best = [d, j];
  }
  return best === null ? [t] : [t.slice(0, best[1] + 1), t.slice(best[1])];
};
// 라켓 줄 위의 공을 찾을 때 보는 범위 [x0, y0, x1, y1] (ball_area)
export const ballArea = ([cx, cy], Hpx, W, H) => [Math.max(0, cx - 1.3 * Hpx), Math.max(0, cy - 1.3 * Hpx), Math.min(W, cx + 1.3 * Hpx), Math.min(H, cy + 0.8 * Hpx)].map(Math.trunc);
// area 부분의 노란 정도 = min(R, G) − B, 0 미만은 0 (yellowness). P = roiPix, area는 그 네모(rx0, ry0에서 시작) 안에 있음
export function yellowness(P, [rx0, ry0], [x0, y0, x1, y1]) {
  const w = x1 - x0, h = y1 - y0;
  if (P.lazy) {  // 몇 장만 쓰이므로 그 자리의 색만 복사해 두고, 처음 쓸 때 계산
    const W = P.L[0].stride, H = P.src.length / 4 / W, ax = (x0 - rx0 + P.ox) & ~1, ay = (y0 - ry0 + P.oy) & ~1, aw = Math.min(W - ax, (x1 - rx0 + P.ox - ax + 1) & ~1), ah = Math.min(H - ay, (y1 - ry0 + P.oy - ay + 1) & ~1);
    if (aw > 0 && ah > 0) {
      const c = new Uint8Array(aw * ah * 4), { T, m } = P, ox = x0 - rx0 + P.ox - ax, oy = y0 - ry0 + P.oy - ay; let d = null;
      for (let y = 0; y < ah; y++) { const q = 4 * ((y + ay) * W + ax); c.set(P.src.subarray(q, q + 4 * aw), 4 * y * aw); }
      return { w, h, x0, y0, get d() { return d || (d = yellowness({ T, b: unmixAll(c, aw, ah, m), ox, oy, cs: 2, L: [{ offset: 0, stride: aw }, { offset: aw * ah, stride: aw }, { offset: aw * ah + 1, stride: aw }] }, [0, 0], [0, 0, w, h]).d); } };
    }
  }
  const d = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = x + x0 - rx0, Y = y + y0 - ry0; let r, g, b;
    if (P.rgba) { const q = (Y * P.w + X) * 4; r = P.rgba[q]; g = P.rgba[q + 1]; b = P.rgba[q + 2]; }
    else {
      const T = P.T, L = P.L, cx = ((X + P.ox) >> 1) * P.cs, cy = (Y + P.oy) >> 1, f = T.fy[P.b[L[0].offset + (Y + P.oy) * L[0].stride + X + P.ox]], u = P.b[L[1].offset + cy * L[1].stride + cx], v = P.b[L[2].offset + cy * L[2].stride + cx];
      r = sat(f + T.rv[v]); g = sat(f + T.gu[u] + T.gv[v]); b = sat(f + T.bu[u]);
    }
    const k = Math.min(r, g) - b; d[y * w + x] = k > 0 ? k : 0;
  }
  return { d, w, h, x0, y0 };
}
const RING = Array.from({ length: 12 }, (_, k) => [Math.cos(k * Math.PI / 6), Math.sin(k * Math.PI / 6)]);
function findBall(Y, q, Hpx) {
  const h = Math.max(1, r5(0.016 * Hpx)), R = r5(0.07 * Hpx), rb = r5(0.045 * Hpx);
  const ring = [0.045, 0.06, 0.075].flatMap(a => RING.map(([c, s]) => [r5(a * Hpx * c), r5(a * Hpx * s)]));
  const m = R + Math.ceil(0.075 * Hpx) + h + 1, X = r5(q[0]) - Y.x0, Yc = r5(q[1]) - Y.y0, n = 2 * m + 1, N = n + 1;
  if (X - m < 0 || Yc - m < 0 || X + m >= Y.w || Yc + m >= Y.h) return null;
  const at = (j, i) => Y.d[(Yc - m + j) * Y.w + X - m + i], I = new Int32Array(N * N);
  for (let j = 0; j < n; j++) for (let i = 0, row = 0; i < n; i++) { row += at(j, i); I[(j + 1) * N + i + 1] = I[j * N + i + 1] + row; }
  let best = null;
  for (let j = m - R; j <= m + R; j++) for (let i = m - R; i <= m + R; i++) {
    if ((i - m) ** 2 + (j - m) ** 2 > R * R) continue;
    const c = I[(j + h + 1) * N + i + h + 1] - I[(j - h) * N + i + h + 1] - I[(j + h + 1) * N + i - h] + I[(j - h) * N + i - h];
    if (best === null || c > best[0]) best = [c, i, j];
  }
  const [c0, i, j] = best, c = c0 / (2 * h + 1) ** 2, s = c - ring.map(([a, b]) => at(j + b, i + a)).sort((a, b) => a - b)[18];
  if (s < 28) return null;
  let k = 0, sx = 0, sy = 0;
  for (let b = -rb; b <= rb; b++) for (let a = -rb; a <= rb; a++) if (a * a + b * b <= rb * rb && at(j + b, i + a) >= c - s / 2) { k++; sx += a; sy += b; }
  return k ? [i + sx / k + X - m + Y.x0, j + sy / k + Yc - m + Y.y0] : [i + X - m + Y.x0, j + Yc - m + Y.y0];
}
function pairContact(tracks, hip, wr, c0, Hpx, yel, r = 1) {
  const dist = (p, q) => Math.hypot(p[1] - q[0], p[2] - q[1]);
  const reach = (t) => { const ds = t.filter(p => fin(wr[p[0]][0]) && fin(wr[p[0]][1])).map(p => dist(p, wr[p[0]])); return ds.length >= 3 ? Math.max(...ds) : Infinity; };
  const ins = [], outs = [];
  for (const t0 of tracks) {
    const t = cleanEnd(t0, Hpx, r); if (t.length < 4) continue;
    const e = t[t.length - 1];
    if (reach(t) >= 0.45 * Hpx) ins.push([dist(t[0], hip[t[0][0]]) - dist(e, hip[e[0]]) >= 0.3 * Hpx ? 1 : 2, t]);
    if (slowBall(t, Hpx, r)) ins.push([3, t]);
  }
  for (const t0 of tracks) for (let s = 0; s < t0.length - 3; s++) {
    const t = t0.slice(s); if (cleanStart(t, Hpx, r).length !== t.length) continue;
    const v = []; for (let i = 0; i < Math.min(t.length, 8) - 1; i++) v.push(Math.hypot(...step(t, i)));
    if (med(v) < 0.08 * r * Hpx || reach(t) < 0.45 * Hpx) continue;
    const d0 = dist(t[0], hip[t[0][0]]);
    if (Math.max(...t.slice(3, 21).map(q => dist(q, hip[q[0]]))) > d0 + 0.15 * Hpx && d0 < 1.8 * Hpx) outs.push(t);
  }
  const meet = (t, u) => {
    let best = null; const T = t.slice(-3), U = u.slice(0, 3);
    for (let k = t[t.length - 1][0]; k <= u[0][0]; k += 0.25) {
      const pi = lin3(T, k), po = lin3(U, k), d = Math.hypot(pi[0] - po[0], pi[1] - po[1]);
      if (best === null || d < best[0] - 1e-9) best = [d, k, [(pi[0] + po[0]) / 2, (pi[1] + po[1]) / 2]];
    }
    return best;
  };
  const dir = (p) => { const a = lin3(p, 0), b = lin3(p, 1); return [b[0] - a[0], b[1] - a[1]]; };
  let best = null;
  for (let tier = 1; tier <= 3 && best === null; tier++) for (const [g, t] of ins) {
    if (g !== tier) continue;
    const vi = dir(t.slice(-3));
    for (const u of outs) {
      const gap = u[0][0] - t[t.length - 1][0]; if (!(gap > 0 && gap <= 12 / r)) continue;
      const vo = dir(u.slice(0, 3)); if (vi[0] * vo[0] + vi[1] * vo[1] > 0.5 * Math.hypot(...vi) * Math.hypot(...vo)) continue;
      const c = meet(t, u); if (c[0] > 0.12 * Hpx) continue;
      const sc = c[0] / Hpx + 0.01 * r * gap + 0.004 * r * Math.abs(c[1] - c0);
      if (best === null || sc < best[0]) best = [sc, t, u];
    }
  }
  if (best === null) return null;
  const t = [...best[1]], u = [...best[2]];
  const extend = (pts, f) => { const y = yel(f); if (!y) return null; const q = lin3(pts, f), b = findBall(y, q, Hpx); return b && Math.hypot(b[0] - q[0], b[1] - q[1]) <= 0.06 * Hpx ? [f, b[0], b[1]] : null; };
  let goO = true, goI = true; const last = () => t[t.length - 1][0];
  while (u[0][0] - last() > 1 && (goO || goI)) {
    if (goO) { const b = extend(u.slice(0, 3), u[0][0] - 1); if (b) u.unshift(b); else goO = false; }
    if (goI && u[0][0] - last() > 1) { const b = extend(t.slice(-3), last() + 1); if (b) t.push(b); else goI = false; }
  }
  const c = meet(t, u);
  // 맞은 장면 = 공이 맞은 자리에 가장 가까이 있는 장면 (2026-12-31). 전에는 시각을 반올림해서 이미 날아간 뒤의 장면이 골라지곤 했음(analyze.py와 같음)
  const P = new Map([...t, ...u].map(p => [p[0], [p[1], p[2]]])), k0 = Math.floor(c[1]);
  const off = (k) => { const q = P.get(k) || (k <= c[1] ? lin3(t.slice(-3), k) : lin3(u.slice(0, 3), k)); return Math.hypot(q[0] - c[2][0], q[1] - c[2][1]); };
  return [c[1] === k0 || off(k0) <= off(k0 + 1) ? k0 : k0 + 1, c[2], Math.floor(c[1] + 0.5)];  // 끝 = 맞은 시각에 가장 가까운 장면(친 공 속도 계산의 시작)
}

// 메신저가 24장으로 줄인 영상(장면 간격이 2칸·3칸 번갈아)의 접촉 (2026-12-25, analyze.py uneven_contact와 숫자가 같아야 함. 이유·근거는 거기). [접촉 프레임, [x, y]] 또는 null
function smoothTracks(B, h, r, tau, last) {
  const out = [], used = new Set(), key = (a, b) => a.join() + "|" + b.join();
  for (const f of Object.keys(B).map(Number).sort((a, b) => a - b)) for (const b of B[f]) for (const g of [1, 2]) for (const b2 of B[f + g] || []) {
    const k1 = [f, b[0], b[1]], k2 = [f + g, b2[0], b2[1]], v = Math.hypot(b2[0] - b[0], b2[1] - b[1]) / (tau(f + g) - tau(f));
    if (used.has(key(k1, k2)) || !(v > .015 * r * h && v < .45 * r * h)) continue;
    const t = follow(B, [k1, k2], last, h, r, tau, true);
    if (t.length >= 3) { out.push(t); for (let i = 1; i < t.length; i++) used.add(key(t[i - 1], t[i])); }
  }
  return out;
}
function lineAt(q, x, tau) {  // 점들의 직선(시각 tau)으로 때 x의 자리와 속도 [x, y, vx, vy]
  const T = q.map(p => tau(p[0])), m = T.reduce((a, b) => a + b, 0) / T.length, s = T.reduce((a, b) => a + (b - m) ** 2, 0);
  const [a, b] = [1, 2].map(c => { const mv = q.reduce((z, p) => z + p[c], 0) / q.length, k = T.reduce((z, u, i) => z + (u - m) * (q[i][c] - mv), 0) / s; return [mv + k * (x - m), k]; });
  return [a[0], b[0], a[1], b[1]];
}
function curveAt(q0, x, tau) {  // 나가는 공의 첫 5점 곡선(2차)으로 때 x의 자리와 속도 (analyze.py _curve_at과 같음)
  const q = q0.slice(0, 5), n = q.length; if (n < 4) return lineAt(q.slice(0, 3), x, tau);
  const T = q.map(p => tau(p[0]) - x), sum = (a) => a.reduce((s, v) => s + v, 0), m = sum(T) / n, U = T.map(a => a - m), s2 = sum(U.map(a => a * a)), s3 = sum(U.map(a => a * a * a)), s4 = sum(U.map(a => a * a * a * a));
  const [a, b] = [1, 2].map(c => {
    const mv = sum(q.map(p => p[c])) / n, V = q.map(p => p[c] - mv), r1 = sum(U.map((u, i) => u * V[i])), r2 = sum(U.map((u, i) => u * u * V[i]));
    const k2 = (r2 - s3 / s2 * r1) / (s4 - s2 * s2 / n - s3 * s3 / s2), k1 = (r1 - s3 * k2) / s2;
    return [mv - k2 * s2 / n - k1 * m + k2 * m * m, k1 - 2 * k2 * m];
  });
  return [a[0], b[0], a[1], b[1]];
}
export function unevenContact(blobs, hip, wr, c0, fps, h) {
  const r = slowFps(fps), last = Math.max(0, ...Object.keys(blobs).map(Number)), ok = (p) => fin(p[0]) && fin(p[1]), end = (t) => t[t.length - 1]; let best = null;
  const dw = (p) => { const w = wr[p[0]]; return ok(w) ? Math.hypot(p[1] - w[0], p[2] - w[1]) : 0; }, dh = (p) => Math.hypot(p[1] - hip[p[0]][0], p[2] - hip[p[0]][1]);
  const pace = (t, tau) => Math.hypot(end(t)[1] - t[0][1], end(t)[2] - t[0][2]) / (tau(end(t)[0]) - tau(t[0][0])), far = (t, f) => Math.max(...t.map(f));
  for (const u0 of clocks(fps)) {
    const tau = u0 || same, L = smoothTracks(blobs, h, r, tau, last);
    for (const u of L) {  // 나가는 공: 빠르고 몸에서 멀어짐
      if (pace(u, tau) < .18 * h || far(u, dh) <= dh(u[0]) + .15 * h || far(u, dw) < .6 * h) continue;
      for (const t0 of L) {  // 들어오는 공
        const t = t0.filter(p => p[0] < u[0][0]); if (t.length < 3 || u[0][0] - end(t)[0] > 4) continue;
        const near = far(t, dw) < .45 * h;  // 내내 손목 근처면 라켓일 수 있음 → 천천히 곧게 오는 것만 공으로 봄
        if (near && (t.length < 5 || pace(t, tau) > .16 * h || far(t, p => { const q = lineAt(t, tau(p[0]), tau); return Math.hypot(q[0] - p[1], q[1] - p[2]); }) > .03 * h)) continue;
        const a = tau(end(t)[0]); let m = null;
        for (let i = 0; i <= Math.trunc((tau(u[0][0]) - a) * 8 + .5); i++) {
          const p = lineAt(t.slice(-3), a + i / 8, tau), q = curveAt(u, a + i / 8, tau), d = Math.hypot(p[0] - q[0], p[1] - q[1]);
          if (!m || d < m[0]) m = [d, a + i / 8, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, p, q];
        }
        const [d, x, mx, my, p, q] = m;
        if (d > .2 * h || Math.hypot(q[2] - p[2], q[3] - p[3]) < .15 * h || p[2] * q[2] + p[3] * q[3] > .5 * Math.hypot(p[2], p[3]) * Math.hypot(q[2], q[3])) continue;  // 안 만남·방향이나 빠르기가 안 바뀜(맞지 않고 지나간 공)
        let k = end(t)[0]; for (let f = k + 1; f <= u[0][0]; f++) if (Math.abs(tau(f) - x) < Math.abs(tau(k) - x)) k = f;
        const w = wr[k]; if (ok(w) && Math.hypot(mx - w[0], my - w[1]) > .6 * h) continue;
        const sc = d / h + .02 * (u[0][0] - end(t)[0]) + .02 * Math.abs(k - c0) - .03 * (Math.min(t.length, 5) + Math.min(u.length, 6)) - (dh(t[0]) - dh(end(t)) >= .3 * h ? .1 : 0) + (near ? .1 : 0);
        if (!best || sc < best[0]) best = [sc, k, [mx, my]];
      }
    }
  }
  return best && best.slice(1);
}

// 한 줄로 이어진 공 궤적에서 라켓 손 곁(0.4H 안)인데 속도가 확 바뀐 점 = 맞은 순간 (analyze.py kink_contact와 같음, 2026-12-26). 다른 방법이 모두 못 찾은 샷에만 씀
export const NEAR_BALL = 0.45, HOLD_UP = 1.0, HOLD = 0.7;  // HOLD_UP·HOLD: 맞는 순간 앞뒤 0.15초에 손이 초당 이만큼(H)은 움직여야 샷 (머리 위·그 밖, analyze.py와 같음)
function kinkContact(tracks, wr, ank, c0, Hpx, fps, r = 1) {
  const L = [...tracks], ok = (p) => fin(p[0]) && fin(p[1]); let best = null;
  for (const t of tracks) for (const u of tracks) {
    const e = t[t.length - 1], g = u[0][0] - e[0];
    if (t.length >= 4 && u.length >= 4 && g > 0 && g <= 3 / r && Math.hypot(u[0][1] - e[1], u[0][2] - e[2]) < 0.12 * r * Hpx * g) L.push([...t, ...u]);
  }
  for (const t of L) for (let j = 3; j < t.length - 4; j++) {
    const [f, x, y] = t[j], s = (f - c0) / fps;
    if (s < -0.13 || s > 0.06 || !ok(wr[f]) || Math.hypot(x - wr[f][0], y - wr[f][1]) > 0.4 * Hpx) continue;
    const st = []; for (let k = j - 3; k < j + 4; k++) st.push(step(t, k));
    const a = [0, 1].map(z => med(st.slice(0, 3).map(q => q[z]))), b = [0, 1].map(z => med(st.slice(3).map(q => q[z]))), d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d < 0.06 * r * Hpx || Math.hypot(b[0], b[1]) < 0.045 * r * Hpx) continue;
    if (a[1] > 0 && b[1] < 0 && fin(ank[f]) && y > ank[f] - 0.15 * Hpx) continue;  // 바닥에 튄 공
    const e = t[Math.min(t.length - 1, j + Math.floor(12 / r))];
    if (Math.hypot(e[1] - x, e[2] - y) < 0.45 * Hpx) continue;
    if (!best || d > best[0] + 1e-9) best = [d, f, [x, y]];
  }
  return best && [best[1], best[2]];
}
// 라켓 손 0.7H 안에 온 노란 것이 손에서 멀어지거나 다가온 거리(H)의 최대값. 공 없는 빈 스윙·공 줍기는 0에 가까움 (analyze.py ball_near와 같음)
function ballNear(tracks, wr, Hpx) {
  let m = 0;
  for (const t of tracks) {
    const d = t.filter(p => fin(wr[p[0]][0]) && fin(wr[p[0]][1])).map(p => Math.hypot(p[1] - wr[p[0]][0], p[2] - wr[p[0]][1]) / Hpx);
    if (d.length >= 4 && Math.min(...d) < 0.7) m = Math.max(m, Math.max(...d) - Math.min(...d));
  }
  return m;
}
// 접촉 프레임·공 위치·짝으로 찾았나 (contact_from). Hpx = 그 순간의 키(analysis.js heightTrack). yel(f) = yellowness 결과(없으면 짝을 이어 붙이지 않음), W·H = 화면 크기. blobs: {프레임: [(x,y,area)]}, hip: 보간된 골반 중심
// 점 [프레임, x, y]들의 2차 곡선(3점 이하는 직선)으로 프레임 x의 자리 (analyze.py _quad_at)
function quadAt(pts, x) {
  const n = pts.length, m = pts.reduce((s, p) => s + p[0], 0) / n, U = pts.map(p => p[0] - m), S = (f) => U.reduce((s, a, i) => s + f(a, i), 0), s2 = S(a => a * a), s3 = S(a => a * a * a), s4 = S(a => a * a * a * a);
  return [1, 2].map(c => {
    const mv = pts.reduce((s, p) => s + p[c], 0) / n, r1 = S((a, i) => a * (pts[i][c] - mv)), r2 = S((a, i) => a * a * (pts[i][c] - mv));
    const k2 = n > 3 ? (r2 - s3 / s2 * r1) / (s4 - s2 * s2 / n - s3 * s3 / s2) : 0, k1 = (r1 - s3 * k2) / s2, d = x - m;
    return mv - k2 * s2 / n + k1 * d + k2 * d * d;
  });
}
// 헛스윙: 맞았다는 자리를 공이 꺾이지 않고 그대로 지나감 (2027-01-01, analyze.py passed_by와 같음)
export function passedBy(blobs, c, ball, h, fps) {
  if (!ball || clocks(fps).length > 1) return false;
  const r = slowFps(fps), w = Math.trunc(0.15 * fps + 0.5), need = Math.trunc(0.12 * fps + 0.5), at = (f) => blobs[f] || [], L = Math.hypot;
  for (let f = c - 3; f <= c + 1; f++) for (const p of at(f)) {
    if (L(p[0] - ball[0], p[1] - ball[1]) > 0.15 * h) continue;
    for (const g of [1, 2]) for (const q of at(f + g)) {
      const d = L(q[0] - p[0], q[1] - p[1]) / g; if (!(0.015 * r * h < d && d < 0.3 * r * h)) continue;
      for (const z of at(f + 2 * g)) {
        if (L(z[0] - 2 * q[0] + p[0], z[1] - 2 * q[1] + p[1]) > 0.03 * h) continue;
        const t = [[f, p[0], p[1]], [f + g, q[0], q[1]], [f + 2 * g, z[0], z[1]]];
        for (const step of [1, -1]) {
          let k = step > 0 ? t[t.length - 1][0] : t[0][0], miss = 0;
          while (miss < 3 && Math.abs(k + step - c) <= w) {
            k += step; const [x, y] = quadAt(step > 0 ? t.slice(-8) : t.slice(0, 8), k); let b = null, e = Infinity;
            for (const v of at(k)) { const s = L(v[0] - x, v[1] - y); if (s < e) { e = s; b = v; } }
            if (b && e < 0.04 * h) { if (step > 0) t.push([k, b[0], b[1]]); else t.unshift([k, b[0], b[1]]); miss = 0; } else miss++;
          }
        }
        const K = [t[0][0], t[t.length - 1][0]]; if (K[0] > c - need || K[1] < c + need || t.length < 0.7 * (K[1] - K[0] + 1)) continue;
        if (t.every(a => { const v = quadAt(t, a[0]); return L(v[0] - a[1], v[1] - a[2]) < 0.02 * h; })) return true;
      }
    }
  }
  return false;
}
// more = 빈 객체를 주면 kink(kinkContact)와 near(ballNear)도 채움. ank = 프레임마다 두 발목 중 아래쪽 y
export function ballContact(blobs, hip, c0, fps, Hpx, wr, yel, W, H, more = null, ank = null) {
  if (clocks(fps).length > 1) { const b = unevenContact(blobs, hip, wr, c0, fps, Hpx); return b && [b[0], b[1][0] >= 0 && b[1][0] < W && b[1][1] >= 0 && b[1][1] < H ? b[1] : null, true, b[0]]; }
  const r = slowFps(fps), vmax = 0.35 * r * Hpx, tracks = [];
  for (const f of Object.keys(blobs).map(Number).sort((a, b) => a - b)) {
    for (const [x, y] of blobs[f]) {
      let best = null;
      for (const t of tracks) {
        const [lf, lx, ly] = t[t.length - 1];
        if (lf !== f - 1) continue;
        let px, py, tol;
        if (t.length >= 2) { px = 2 * lx - t[t.length - 2][1]; py = 2 * ly - t[t.length - 2][2]; tol = 0.12 * r * Hpx; }
        else { px = lx; py = ly; tol = vmax; }
        const d = Math.hypot(x - px, y - py);
        if (d < tol && (best === null || d < best[0])) best = [d, t];
      }
      if (best) best[1].push([f, x, y]); else tracks.push([[f, x, y]]);
    }
  }
  if (more) { more.kink = kinkContact(tracks, wr, ank, c0, Hpx, fps, r); more.near = ballNear(tracks, wr, Hpx); }
  // 꺾이는 점에서 궤적 나누기 (analyze.py split_turns와 같음, 2026-12-20): 앞·뒤 이동 둘 다 0.03H 이상이고 방향이 70° 넘게(cos < 0.342) 바뀌면 나눔(그 점은 양쪽에)
  const splitTurns = (t) => {
    const pieces = []; let cur = [t[0]];
    for (let j = 1; j < t.length; j++) {
      cur.push(t[j]);
      if (j + 1 < t.length) {
        const ax = t[j][1] - t[j - 1][1], ay = t[j][2] - t[j - 1][2], bx = t[j + 1][1] - t[j][1], by = t[j + 1][2] - t[j][2];
        const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
        if (la >= 0.03 * r * Hpx && lb >= 0.03 * r * Hpx && (ax * bx + ay * by) / (la * lb) < 0.342) { pieces.push(cur); cur = [t[j]]; }
      }
    }
    pieces.push(cur);
    return pieces;
  };
  const split = tracks.flatMap(splitTurns); tracks.length = 0; tracks.push(...split);
  // 들어오는 공·나가는 공 짝 (2026-12-22). 짝이 없으면 아래 이전 방식
  const pc = pairContact(tracks, hip, wr, c0, Hpx, yel, r) || pairContact(tracks.flatMap(t => splitHits(t, Hpx, r)), hip, wr, c0, Hpx, yel, r);  // 두 번째 = 한 줄로 이어진 궤적을 나눠서 (2026-12-24)
  if (pc) { const [x, y] = pc[1]; return [pc[0], x >= 0 && x < W && y >= 0 && y < H ? [x, y] : null, true, pc[2]]; }  // 화면 밖에서 맞았으면 거리는 못 잼
  const fit = (fs, vs) => {  // np.polyfit(…, 1)
    const n = fs.length, mf = fs.reduce((a, b) => a + b, 0) / n, mv = vs.reduce((a, b) => a + b, 0) / n;
    let sxx = 0, sxy = 0; for (let i = 0; i < n; i++) { sxx += (fs[i] - mf) ** 2; sxy += (fs[i] - mf) * (vs[i] - mv); }
    const k = sxy / sxx; return (q) => mv + k * (q - mf);
  };
  const lin = (t, k, back) => { const pts = back ? t.slice(0, 3) : t.slice(-3); const fs = pts.map(p => p[0]); return [fit(fs, pts.map(p => p[1]))(k), fit(fs, pts.map(p => p[2]))(k)]; };
  const median = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const spd = (t) => median(t.slice(0, -1).map((p, i) => Math.hypot(t[i + 1][1] - p[1], t[i + 1][2] - p[2])));
  // 1) 나가는 공: 빠르고(≥0.08H/프레임) 몸에서 멀어지는 궤적
  const outs = tracks.filter(t => {
    if (t.length < 4 || spd(t) < 0.08 * r * Hpx) return false;
    const [f0, x0, y0] = t[0], d0 = Math.hypot(x0 - hip[f0][0], y0 - hip[f0][1]);
    const f3 = t[3][0], d3 = Math.hypot(t[3][1] - hip[f3][0], t[3][2] - hip[f3][1]);
    return d3 > d0 + 0.15 * Hpx && d0 < 1.3 * Hpx;
  });
  // 엄격한 궤적이 없을 때만 3~20번째 점 중 가장 먼 점으로 멀어짐 판정 (analyze.py와 같음, 2026-12-20, 12-21 8→20번째)
  if (!outs.length) for (const t of tracks) {
    if (t.length < 4 || spd(t) < 0.08 * r * Hpx) continue;
    const [f0, x0, y0] = t[0], d0 = Math.hypot(x0 - hip[f0][0], y0 - hip[f0][1]);
    let dm = -Infinity;
    for (let j = 3; j < Math.min(t.length, 21); j++) dm = Math.max(dm, Math.hypot(t[j][1] - hip[t[j][0]][0], t[j][2] - hip[t[j][0]][1]));
    if (dm > d0 + 0.15 * Hpx && d0 < 1.3 * Hpx) outs.push(t);
  }
  if (!outs.length) return null;
  const out = outs.reduce((a, t) => Math.abs(t[0][0] - c0) < Math.abs(a[0][0] - c0) ? t : a);
  const fs = out[0][0];
  // 2) 들어오는 공: 나가는 공 직전에 끝나는 궤적 중 시간까지 맞춰 외삽했을 때 0.15H 안에서 만나는 것(후보).
  //    몸 쪽으로 0.3H 이상 다가온 후보가 있으면 가장 많이 다가온 것, 없으면 가장 가깝게 만나는 것 (analyze.py와 같음, 라켓 머리를 공으로 잡던 문제)
  const toward = (t) => { const a = t[0], b = t[t.length - 1]; return Math.hypot(a[1] - hip[a[0]][0], a[2] - hip[a[0]][1]) - Math.hypot(b[1] - hip[b[0]][0], b[2] - hip[b[0]][1]); };
  // 라켓 머리 걸러내기 (analyze.py와 같음, 2026-12-20): 모든 점이 그 순간 라켓 손목(wr[f] = [x, y], 없으면 NaN)에서 0.45H 안이면 후보에서 뺌.
  const racketLike = (t) => { const ds = t.filter(p => wr && Number.isFinite(wr[p[0]][0]) && Number.isFinite(wr[p[0]][1])).map(p => Math.hypot(p[1] - wr[p[0]][0], p[2] - wr[p[0]][1])); return ds.length >= 3 && Math.max(...ds) < 0.45 * Hpx; };
  const cands = [];
  for (const t0 of tracks) {
    if (t0 === out) continue;
    const t = t0.filter(p => p[0] < fs);  // 나가는 공 시작 전 점만 (analyze.py와 같음, 2026-12-20)
    if (t.length < 4) continue;
    const lf = t[t.length - 1][0];
    if (!(fs - 10 / r <= lf && lf < fs) || racketLike(t)) continue;
    let tb = null;
    for (let k = lf; k <= fs; k++) {
      const pi = lin(t, k, false), po = lin(out, k, true), d = Math.hypot(pi[0] - po[0], pi[1] - po[1]);
      if (tb === null || d < tb[0]) tb = [d, k, [(pi[0] + po[0]) / 2, (pi[1] + po[1]) / 2]];
    }
    if (tb[0] < 0.15 * Hpx) cands.push([tb, toward(t)]);
  }
  const near = cands.filter(c => c[1] >= 0.3 * Hpx), pool = near.length ? near : cands;
  let best = null;
  for (const c of pool) if (best === null || (near.length ? c[1] > best[1] : c[0][0] < best[0][0])) best = c;
  const k = best ? best[0][1] : fs - Math.floor(2 / r);  // 들어오는 공을 못 찾으면: 라켓에 가려지는 약 2프레임을 거꾸로 외삽
  // 어림한 접촉은 스윙 0.11초 전 ~ 0.06초 뒤일 때만 (analyze.py와 같음, 2026-12-23)
  if (!((k - c0) / fps >= -0.11 && (k - c0) / fps <= 0.06)) return null;
  // 어림한 자리 둘레에 맞기 직전 2장면 ~ 맞은 장면 동안 공 모양이 한 번도 안 보이면 자리를 안 믿음 (2026-12-31, analyze.py와 같음). 샷은 그대로 두고 거리만 안 봄
  const p = best ? best[0][2] : lin(out, k, true); let seen = false;
  for (let f = k - Math.floor(2 / r); f <= k && !seen; f++) { const y = yel(f); seen = !!y && findBall(y, p, Hpx) != null; }
  if (!seen) return [k, null, false, k];
  return [k, p, false, k];
}

// 샷 하나의 공 탐색 창과 ROI (ball_contact 앞부분)
export function ballWindow(hip, c0, fps, Hpx, n, W, H) {
  const a = Math.max(2, c0 - Math.trunc(0.35 * fps)), b = Math.min(n - 3, c0 + Math.trunc(0.35 * fps));
  if (!fin(hip[c0][0]) || !fin(hip[c0][1])) return null;
  const [cx, cy] = hip[c0], R = 2.2 * Hpx;
  const roi = [Math.trunc(Math.max(0, cx - R)), Math.trunc(Math.max(0, cy - R)), Math.trunc(Math.min(W, cx + R)), Math.trunc(Math.min(H, cy + R))];
  return { a, b, roi };
}
