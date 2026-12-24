// 코트 사이드라인으로 '네트 방향' 찾기 (2026-12-22). PC court.py와 같은 계산(바꾸면 같이). 이유·방법 설명은 court.py 맨 위.
const FOCAL = 0.79, TH = Array.from({ length: 180 }, (_, i) => i * Math.PI / 180), CT = TH.map(Math.cos), ST = TH.map(Math.sin);
const med = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// 파이썬 round와 같게 (0.5는 짝수로)
export const shrink = (W, H) => { const v = Math.max(W, H) / 960, f = Math.floor(v), d = v - f; return Math.max(1, d > 0.5 || (d === 0.5 && f % 2) ? f + 1 : f); };

export const sampleFrames = (n) => new Set([0, 1, 2, 3, 4].map(i => Math.min(n - 1, Math.floor(n * (1 + 2 * i) / 10))));

// 가늘고 밝고 색이 옅은 점들 (줄인 화면 좌표) → {x: [], y: []}
export function linePoints(rgba, W, H) {
  const k = shrink(W, H), h = Math.floor(H / k), w = Math.floor(W / k), g = new Float64Array(w * h), ok = new Uint8Array(w * h), kk = k * k;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let r = 0, gr = 0, b = 0;
    for (let j = 0; j < k; j++) { let q = ((y * k + j) * W + x * k) * 4; for (let i = 0; i < k; i++, q += 4) { r += rgba[q]; gr += rgba[q + 1]; b += rgba[q + 2]; } }
    r /= kk; gr /= kk; b /= kk;
    const p = y * w + x; g[p] = 0.114 * b + 0.587 * gr + 0.299 * r; ok[p] = g[p] > 105 && Math.max(r, gr, b) - Math.min(r, gr, b) < 70 ? 1 : 0;
  }
  const X = [], Y = [];
  for (let y = 6; y < h - 6; y++) for (let x = 6; x < w - 6; x++) {
    const p = y * w + x; if (!ok[p]) continue; const c = g[p] - 22;
    if ((c > g[p - 4 * w] && c > g[p + 4 * w]) || (c > g[p - 4] && c > g[p + 4])) { X.push(x); Y.push(y); }
  }
  return { x: X, y: Y };
}

// 긴 직선들 [[nx, ny, d, 점 수, 가장 위 점 y]], nx·x + ny·y = d
export function courtLines(X, Y, nmax = 8) {
  const n = X.length, used = new Uint8Array(n), out = [];
  for (let it = 0; it < nmax; it++) {
    let idx = []; for (let i = 0; i < n; i++) if (!used[i]) idx.push(i);
    if (idx.length < 60) break;
    const step = Math.max(1, Math.ceil(idx.length / 6000)), acc = new Int32Array(2400 * 180);
    for (let a = 0; a < idx.length; a += step) { const x = X[idx[a]], y = Y[idx[a]]; for (let j = 0; j < 180; j++) acc[(Math.floor((x * CT[j] + y * ST[j]) / 2 + 0.5) + 1200) * 180 + j]++; }
    let bi = 0; for (let i = 1; i < acc.length; i++) if (acc[i] > acc[bi]) bi = i;
    const rho = (Math.floor(bi / 180) - 1200) * 2, j = bi % 180, near0 = (i) => Math.abs(X[i] * CT[j] + Y[i] * ST[j] - rho) < 4;
    let q = idx.filter(near0), fit = null;
    for (let r = 0; r < 3; r++) {
      if (q.length < 30) { fit = null; break; }
      let cx = 0, cy = 0; for (const i of q) { cx += X[i]; cy += Y[i]; } cx /= q.length; cy /= q.length;
      let xx = 0, yy = 0, xy = 0; for (const i of q) { const a = X[i] - cx, b = Y[i] - cy; xx += a * a; yy += b * b; xy += a * b; }
      const t = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(t), uy = Math.sin(t);
      fit = { cx, cy, ux, uy, d: (i) => Math.abs((X[i] - cx) * -uy + (Y[i] - cy) * ux) };
      q = idx.filter(i => fit.d(i) < 2);
    }
    if (!fit || q.length < 30) { for (let i = 0; i < n; i++) if (near0(i)) used[i] = 1; continue; }
    let lo = Infinity, hi = -Infinity; for (const i of q) { const t = (X[i] - fit.cx) * fit.ux + (Y[i] - fit.cy) * fit.uy; if (t < lo) lo = t; if (t > hi) hi = t; }
    if (hi - lo >= 200 && q.length / (hi - lo) >= 1.2 && Math.abs(fit.uy) < 0.9) out.push([-fit.uy, fit.ux, -fit.uy * fit.cx + fit.ux * fit.cy, q.length, q.reduce((m, i) => Math.min(m, Y[i]), Infinity)]);
    for (const i of idx) if (fit.d(i) < 4) used[i] = 1;
  }
  return out;
}

function vanish(P, yHead, yFoot) {
  const X = [], Y = []; for (let i = 0; i < P.x.length; i++) if (P.y[i] > yFoot - 10) { X.push(P.x[i]); Y.push(P.y[i]); }
  const L = courtLines(X, Y); let best = null;
  for (let i = 0; i < L.length; i++) for (let j = 0; j < i; j++) {
    const a = L[i], b = L[j], det = a[0] * b[1] - a[1] * b[0]; if (Math.abs(det) < 0.05) continue;
    const x = (a[2] * b[1] - a[1] * b[2]) / det, y = (a[0] * b[2] - a[2] * b[0]) / det, w = Math.min(a[3], b[3]);
    if (y >= yHead - 60 && y <= Math.min(yFoot + 5, a[4] - 15, b[4] - 15) && (  // 선의 점들보다 확실히 위 = 지평선. 아니면 코트 모서리
      !best || w > best.w)) best = { w, x };
  }
  return best && best.x;
}

// 프레임별 점들 → {x: 소실점 x(px), f: 초점거리(px)} 또는 null
export function netDir(sets, headY, footY, W, H) {
  const k = shrink(W, H), L = Math.max(W, H);
  if (!Number.isFinite(headY) || !Number.isFinite(footY)) return null;
  const v = sets.map(p => vanish(p, headY / k, footY / k)).filter(x => x != null).map(x => x * k);
  if (v.length < 3) return null;
  const m = med(v);
  if (v.filter(x => Math.abs(x - m) <= 0.03 * L).length < 3) return null;
  return { x: Math.round(m * 10) / 10, f: Math.round(FOCAL * L * 10) / 10 };
}
export const medianY = (P, ks) => { const a = []; for (const fr of P) for (const k of ks) if (fr[k] && Number.isFinite(fr[k][1])) a.push(fr[k][1]); return a.length ? med(a) : NaN; };
