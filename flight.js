// 친 뒤의 공: 코트 선 → 카메라 자리, 화면 속 공 궤적 → 3D 궤적 → 속도·구질·네트 여유·떨어질 자리 (2026-12-24).
// PC flight.py와 같은 계산(바꾸면 같이). 이유·좌표·근거는 flight.py 맨 위와 CLAUDE.md '친 뒤의 공'.
import { courtLines, shrink } from "./court.js?v=7b6e5654";
import { slowFps } from "./ball.js?v=7b6e5654";

const FOC = 0.835, W2 = 10.97, L2 = 11.885, SV = 6.40, FIT_MIN = 0.6, RMS_MAX = 2.5, N_MIN = 10, N_MIN_SLOW = 6, FREE = 0.02, LAND_MAX = 12, KMH_MIN = 35, KMH_MAX = 220, CT_MAX = 0.35;
const SEG = [[[0, 0], [0, L2]], [[1.37, 0], [1.37, L2]], [[9.60, 0], [9.60, L2]], [[W2, 0], [W2, L2]], [[0, L2], [W2, L2]], [[1.37, SV], [9.60, SV]], [[W2 / 2, 0], [W2 / 2, SV]]];
const G = 9.81, KA = 0.0367, CD = 0.55, RB = 0.0335;
const fin = Number.isFinite, med = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// ---- 작은 행렬 계산
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j;
    [M[i], M[p]] = [M[p], M[i]];
    for (let j = i + 1; j < n; j++) { const f = M[j][i] / M[i][i]; if (f) for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k]; }
  }
  const x = new Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; }
  return x;
}
const inv = (A) => { const n = A.length, C = A.map(() => new Array(n)); for (let j = 0; j < n; j++) solve(A, A.map((_, i) => i === j ? 1 : 0)).forEach((v, i) => { C[i][j] = v; }); return C; };

// 최소제곱 (튀는 점에 약하게, soft-L1 LM). fn(x) → 잔차. {x, c, J(가중 야코비안, 열 우선)}
function lsq(fn, x, fs, sc, nmax) {
  const n = x.length, cost = (r) => { let c = 0; for (const v of r) c += Math.sqrt(1 + (v / fs) ** 2) - 1; return fin(c) ? c * fs * fs : Infinity; };
  x = [...x]; let lam = 1e-2, r = fn(x), c = cost(r), J = [], w = r.map(() => 1);
  for (let it = 0; it < nmax; it++) {
    J = sc.map((s, j) => { const y = [...x]; y[j] += s * 1e-4; return fn(y).map((v, i) => (v - r[i]) / 1e-4); });
    w = r.map(v => 1 / Math.sqrt(1 + (v / fs) ** 2));
    const A = J.map(a => J.map(b => { let s = 0; for (let i = 0; i < r.length; i++) s += a[i] * w[i] * b[i]; return s; }));
    const g = J.map(a => { let s = 0; for (let i = 0; i < r.length; i++) s += a[i] * w[i] * r[i]; return s; });
    let ok = false, x2, r2, c2;
    for (let k = 0; k < 7; k++) {
      const d = solve(A.map((row, i) => row.map((v, j) => i === j ? v + lam * (v + 1e-9) : v)), g);
      x2 = x.map((v, i) => v - d[i] * sc[i]); r2 = fn(x2); c2 = cost(r2);
      if (c2 < c) { ok = true; break; }
      lam *= 5;
    }
    if (!ok) break;
    const done = c - c2 < 1e-5 * c;
    x = x2; r = r2; c = c2; lam = Math.max(lam / 6, 1e-7);
    if (done) break;
  }
  return { x, c, J: J.map((a, j) => a.map((v, i) => v * Math.sqrt(w[i]) / sc[j])) };
}

// ---- 카메라 자리
function rot(yaw, pitch, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll);
  const r = [cy, -sy, 0], u = [-sy * sp, -cy * sp, cp];
  return [r.map((v, i) => cr * v + sr * u[i]), r.map((v, i) => sr * v - cr * u[i]), [sy * cp, cy * cp, sp]];
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const back3 = (R, d) => [0, 1, 2].map(i => d[0] * R[0][i] + d[1] * R[1][i] + d[2] * R[2][i]);  // 카메라 방향 → 코트 방향
function proj(q, R, cx, cy, X) { const p = [X[0] - q[0], X[1] - q[1], X[2] - q[2]], z = dot(R[2], p); return [cx + q[6] * dot(R[0], p) / z, cy + q[6] * dot(R[1], p) / z, z]; }

const at = (g, x, y) => {
  if (!(x > 1 && x < g.W - 2 && y > 1 && y < g.H - 2)) return NaN;
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, p = j * g.W + i, d = g.d;
  return (d[p] * (1 - a) + d[p + 1] * a) * (1 - b) + (d[p + g.W] * (1 - a) + d[p + g.W + 1] * a) * b;
};
function ridge(g, x, y, nx, ny, w) { const v = at(g, x, y) - Math.max(at(g, x + nx * w, y + ny * w), at(g, x - nx * w, y - ny * w)); return fin(v) ? v : -99; }

// 코트 선 위 점들: 선마다 [{w: 코트 좌표, p: 화면 점, n: 법선, wd: 선 폭}]
function segPts(q, W, H, ns, segs) {
  const R = rot(q[3], q[4], q[5]), cx = W / 2, cy = H / 2;
  return segs.map(k => {
    const [a, b] = SEG[k], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy), out = [];
    for (let i = 0; i < ns; i++) {
      const u = .01 + .98 * i / (ns - 1), w = [a[0] + dx * u, a[1] + dy * u, 0], p = proj(q, R, cx, cy, w);
      if (!(p[2] > .6 && p[0] > 3 && p[0] < W - 3 && p[1] > 3 && p[1] < H - 3)) continue;
      const e = proj(q, R, cx, cy, [w[0] + dx / L * .02, w[1] + dy / L * .02, 0]), tx = e[0] - p[0], ty = e[1] - p[1], l = Math.hypot(tx, ty) + 1e-9, n = [-ty / l, tx / l];
      const s = proj(q, R, cx, cy, [w[0] - dy / L * .05, w[1] + dx / L * .05, 0]);
      out.push({ w, p, n, wd: Math.min(14, Math.max(2.5, Math.abs((s[0] - p[0]) * n[0] + (s[1] - p[1]) * n[1]) + 1.5)) });
    }
    return out;
  });
}
function refine(q, g, f0) {
  const { W, H } = g; q = [...q, f0]; let frac = 0;
  for (const R of [14, 8, 5, 4]) {
    const A = []; let tot = 0;
    for (const S of segPts(q, W, H, 40, [0, 1, 2, 3, 4, 5, 6])) {
      if (S.length < 5) continue;
      tot += S.length;
      for (const s of S) {
        let best = -Infinity, bj = 0; const m = 4 * R;
        for (let j = 0; j <= m; j++) { const o = -R + j / 2, v = ridge(g, s.p[0] + s.n[0] * o, s.p[1] + s.n[1] * o, s.n[0], s.n[1], s.wd); if (v > best) { best = v; bj = j; } }
        if (best > 7 && bj > 0 && bj < m) { const o = -R + bj / 2; A.push([s.w, s.p[0] + s.n[0] * o, s.p[1] + s.n[1] * o, s.n]); }
      }
    }
    if (A.length < 40) return null;
    const fn = (x) => { const M = rot(x[3], x[4], x[5]), r = A.map(([w, X, Y, n]) => { const p = proj(x, M, W / 2, H / 2, w); return (p[0] - X) * n[0] + (p[1] - Y) * n[1]; }); r.push((x[6] - f0) / (.05 * Math.max(W, H))); return r; };
    q = lsq(fn, q, 1, [.1, .1, .05, .01, .01, .01, 20], 12).x;
    frac = fn(q).slice(0, -1).filter(v => Math.abs(v) < 1.5).length / tot;
  }
  return { q, fit: frac };
}
function calib(sets, g, footY) {
  const { W, H } = g, k = shrink(W, H), f = FOC * Math.max(W, H), cx = W / 2, cy = H / 2, U = [], best = [];
  for (const P of sets) {
    const X = [], Y = []; for (let i = 0; i < P.x.length; i++) if (P.y[i] > footY / k - 10) { X.push(P.x[i]); Y.push(P.y[i]); }
    for (const l0 of courtLines(X, Y)) {
      const s = l0[1] >= 0 ? 1 : -1, l = [l0[0] * s, l0[1] * s, l0[2] * k * s];
      if (Math.abs(l[0]) >= .02 && !U.some(m => l[0] * m[0] + l[1] * m[1] > .9998 && Math.abs(l[2] - m[2]) < 12)) U.push(l);
    }
  }
  const behind = [0, 1.37].flatMap(x => Array.from({ length: 8 }, (_, i) => [x, 12.1 + 1.5 * i / 7]));
  for (const a of U) for (const b of U) {
    const det = a[0] * b[1] - a[1] * b[0]; if (a === b || Math.abs(det) < .05) continue;
    const vx = (a[2] * b[1] - a[1] * b[2]) / det, vy = (a[0] * b[2] - a[2] * b[0]) / det;
    if (!(vy > footY - .28 * H && vy < footY + 10 && vx > -W && vx < 2 * W)) continue;
    for (const deg of [-2.4, -1.6, -.8, 0, .8, 1.6, 2.4]) {
      const roll = deg * Math.PI / 180, dx = vx - cx, dy = vy - cy, ux = dx * Math.cos(roll) + dy * Math.sin(roll), uy = -dx * Math.sin(roll) + dy * Math.cos(roll);
      const pitch = Math.atan(uy / f), yaw = -Math.atan(ux * Math.cos(pitch) / f), R = rot(yaw, pitch, roll);
      const slope = (l) => { const y = vy + .28 * H, d = back3(R, [((l[2] - l[1] * y) / l[0] - cx) / f, (y - cy) / f, 1]); return d[2] < 0 ? d[0] / -d[2] : null; };
      const sa = slope(a), sb = slope(b); if (sa == null || sb == null || sb - sa < .2) continue;
      const h = 1.37 / (sb - sa), X = -sa * h; if (!(h > .4 && h < 3.5 && X > -5 && X < .5)) continue;
      const cand = [];
      for (let i = 0; i < 38; i++) {
        const q = [X, i * .13 - 3, h, yaw, pitch, roll, f]; let v = 0;
        const hit = (p, n, wd, os) => os.some(o => ridge(g, p[0] + n[0] * o, p[1] + n[1] * o, n[0], n[1], wd) > 7) ? 1 : 0;
        for (const S of segPts(q, W, H, 24, [4, 5, 6])) if (S.length > 5) v += S.reduce((t, s) => t + hit(s.p, s.n, s.wd, [-4, 0, 4]), 0) / S.length * Math.min(1, S.length / 12);
        let bad = 0; for (const [x, y] of behind) { const e = proj(q, R, cx, cy, [x, y, 0]), d = proj(q, R, cx, cy, [x, y + .05, 0]), l = Math.hypot(d[0] - e[0], d[1] - e[1]) + 1e-9; bad += hit(e, [-(d[1] - e[1]) / l, (d[0] - e[0]) / l], 3, [-2, 0, 2]); }
        cand.push([v - 1.5 * bad / behind.length, q]);
      }
      cand.sort((p, q) => q[0] - p[0]); best.push(cand[0]);
      const c2 = cand.find(c => Math.abs(c[1][1] - cand[0][1][1]) > .2); if (c2) best.push(c2);
    }
  }
  best.sort((p, q) => q[0] - p[0]); let top = null;
  for (const [, q] of best.slice(0, 5)) { const r = refine(q.slice(0, 6), g, f); if (r && (!top || r.fit > top.fit)) top = r; }
  return top;
}
// 프레임 5장의 선 점(linePoints)과 회색 화면(Uint8Array) → {q, fit, flip} 또는 null
export function calibrate(sets, grays, footY, W, H) {
  if (grays.length < 3 || !fin(footY)) return null;
  const m = Math.max(1, Math.round(Math.max(W, H) / 1920)), w = Math.floor(W / m), h = Math.floor(H / m), a = new Float32Array(w * h), N = grays.length, v = new Array(N), mid = N >> 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { const p = (y * m + j) * W + x * m + i; for (let k = 0; k < N; k++) v[k] = grays[k][p]; v.sort((x, y) => x - y); s += N % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2; }
    a[y * w + x] = s / (m * m);
  }
  // GaussianBlur 3×3 (¼ ½ ¼, 가장자리는 거울)
  const pass = (src, dx, dy) => { const o = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = (i) => { let X = x + dx * i, Y = y + dy * i; X = X < 0 ? 1 : X >= w ? w - 2 : X; Y = Y < 0 ? 1 : Y >= h ? h - 2 : Y; return src[Y * w + X]; }; o[y * w + x] = (c(-1) + 2 * c(0) + c(1)) / 4; } return o; };
  const g = { d: pass(pass(a, 1, 0), 0, 1), W: w, H: h }, wl = Math.floor(W / shrink(w * m, h * m));
  for (const flip of [false, true]) {
    let gg = g, P = sets.slice(0, 2);
    if (flip) { const d = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) d[y * w + x] = g.d[y * w + w - 1 - x]; gg = { d, W: w, H: h }; P = P.map(p => ({ x: p.x.map(x => wl - 1 - x), y: p.y })); }
    const r = calib(P, gg, footY / m);
    if (r && r.fit >= FIT_MIN) { const q = [...r.q]; q[6] *= m; return { q: q.map(x => Math.round(x * 1e5) / 1e5), fit: Math.round(r.fit * 1000) / 1000, flip }; }
  }
  return null;
}

// ---- 화면 속 공
export function roiOf(cam, xy, h, W, H) {
  const [x0, x1] = cam.flip ? [0, xy[0] + h] : [xy[0] - h, W];
  return [Math.max(0, x0), Math.max(0, xy[1] - 3 * h), Math.min(W, x1), Math.min(H, xy[1] + 1.5 * h)].map(Math.trunc);
}
// 장면 번호 → 그 장면이 실제로 찍힌 때(장면 단위) 후보들 (2026-12-25, 카카오톡으로 받은 영상, 이유는 flight.py clocks). 맨 앞 null = 적힌 간격 그대로
export function clocks(fps) {
  const out = [null]; if (fps >= 45) return out;
  for (const src of [60, 30]) {
    const q = Math.round(src / fps * 20) / 20; let n = 0; for (let i = 1; i < 6 && !n; i++) if (Math.abs(q * i - Math.round(q * i)) < 1e-6) n = i;
    if (q > 1 && n > 1) for (let i = 0; i < n; i++) out.push((k) => Math.floor(k * q + i / n + 1e-6) / q);
  }
  return out;
}
export const same = (k) => k;
function ahead(q, k, tau, curve = 4) {
  const x = q.map(p => tau(p[0]) - tau(k)), S = [0, 1, 2, 3, 4].map(i => x.reduce((s, v) => s + v ** i, 0)), quad = q.length >= curve;
  return [1, 2].map(c => {
    const T = [0, 1, 2].map(i => q.reduce((s, p, j) => s + x[j] ** i * p[c], 0));
    if (!quad) return (S[2] * T[0] - S[1] * T[1]) / (S[0] * S[2] - S[1] ** 2);
    const d = S[0] * (S[2] * S[4] - S[3] ** 2) - S[1] * (S[1] * S[4] - S[3] * S[2]) + S[2] * (S[1] * S[3] - S[2] ** 2);
    return (T[0] * (S[2] * S[4] - S[3] ** 2) - S[1] * (T[1] * S[4] - S[3] * T[2]) + S[2] * (T[1] * S[3] - S[2] * T[2])) / d;
  });
}
export function follow(B, t, fmax, h, r, tau, uneven = false) {  // uneven = 간격이 들쭉날쭉한 영상(clocks가 여럿): 3점부터 곡선, 허용도 넓게 (flight.py와 같음)
  let miss = 0, k = t[t.length - 1][0];
  while (miss < 6 / r && k < fmax) {
    k++; const [px, py] = ahead(t.slice(-6), k, tau, uneven ? 3 : 4), L = t[t.length - 1], v = Math.hypot(px - L[1], py - L[2]) / (tau(k) - tau(L[0])), tol = (r === 1 ? (t.length < 5 ? .03 : .012) : (t.length < 5 ? .06 : .03)) * h + (uneven ? .2 : .12) * v + miss * 2 * r;
    let c = null; for (const b of B[k] || []) { const d = Math.hypot(b[0] - px, b[1] - py); if (!c || d < c[0]) c = [d, b[0], b[1]]; }
    if (c && c[0] < tol) { t.push([k, c[1], c[2]]); miss = 0; } else miss++;
  }
  return t;
}
export function track(B, f0, xy, fmax, h, r = 1, tau = same, slow = 0) {  // slow = 한 장면에 평균 이만큼은 가야 함
  let best = [];
  for (let f = f0; f < f0 + Math.ceil(7 / r); f++) for (const b of B[f] || []) {
    if (Math.hypot(b[0] - xy[0], b[1] - xy[1]) >= (.25 + .3 * ((f - f0) * r + (r - 1) / 2)) * h) continue;
    for (const g of [1, 2]) for (const b2 of B[f + g] || []) {
      const v = Math.hypot(b2[0] - b[0], b2[1] - b[1]) / (tau(f + g) - tau(f)); if (!(v > .015 * r * h && v < .45 * r * h)) continue;
      const t = follow(B, [[f, b[0], b[1]], [f + g, b2[0], b2[1]]], fmax, h, r, tau, slow > 0), e = t[t.length - 1], s = t[0];
      if (t.length > best.length && Math.hypot(e[1] - s[1], e[2] - s[2]) >= slow * (tau(e[0]) - tau(s[0]))) best = t;
    }
  }
  return best;
}

// ---- 3D 궤적
function acc(v, ct, cs) {
  const s = Math.sqrt(dot(v, v)), h = Math.hypot(v[0], v[1]) + 1e-9, sx = v[1] / h, sy = -v[0] / h, u = [v[0] / s, v[1] / s, v[2] / s], k = KA * s * s, d = -KA * CD * s;
  return [d * v[0] + k * (-ct * sy * u[2] + cs * sx), d * v[1] + k * (ct * sx * u[2] + cs * sy), d * v[2] + k * ct * (sy * u[0] - sx * u[1]) - G];
}
function step(p, v, ct, cs, dt) {
  const a = acc(v, ct, cs), m = v.map((x, i) => x + a[i] * dt / 2), b = acc(m, ct, cs);
  return [p.map((x, i) => x + m[i] * dt), v.map((x, i) => x + b[i] * dt)];
}
const netH = (x) => .914 + .156 * Math.min(1, Math.abs(x - W2 / 2) / 6.4);
function land(p, v, ct, cs) {
  let net = null;
  for (let i = 0; i < 480; i++) {
    const [p2, v2] = step(p, v, ct, cs, 1 / 120);
    if (p[1] > 0 && 0 >= p2[1]) { const a = p[1] / (p[1] - p2[1]), x = p[0] + (p2[0] - p[0]) * a; net = p[2] + (p2[2] - p[2]) * a - netH(x); }
    if (p2[2] <= RB) { const a = (p[2] - RB) / (p[2] - p2[2]); return [net == null ? -1 : net, p[0] + (p2[0] - p[0]) * a, p[1] + (p2[1] - p[1]) * a]; }
    p = p2; v = v2;
  }
  return [NaN, NaN, NaN];
}
function fit(cam, W, H, T, XY, xy0, r0, yPrior, free = 0) {  // free > 0 = 접촉 시각도 ±free초 안에서 같이 찾음 (flight.py)
  const q = cam.q, R = rot(q[3], q[4], q[5]), cx = W / 2, cy = H / 2, ns = 1.5 * Math.max(W, H) / 1920;
  const dir = (x, y) => { const d = [(x - cx) / q[6], (y - cy) / q[6], 1], l = Math.hypot(...d); return back3(R, d.map(v => v / l)); };
  const start = (Q) => dir(Q[1], Q[2]).map((d, i) => q[i] + d * Q[0]);
  const fn = (Q) => {
    let p = start(Q), v = Q.slice(3, 6), t = 0; const y0 = p[1], r = [];
    T.forEach((x, i) => {
      const n = Math.max(1, Math.ceil((x - t) * 60 - 1e-6)), dt = (x - t - (free && !i ? Q[8] : 0)) / n; for (let k = 0; k < n; k++) [p, v] = step(p, v, Q[6], Q[7], dt); t = x;
      const c = [p[0] - q[0], p[1] - q[1], p[2] - q[2]], z = Math.max(dot(R[2], c), .2);
      r.push((cx + q[6] * dot(R[0], c) / z - XY[i][0]) / ns, (cy + q[6] * dot(R[1], c) / z - XY[i][1]) / ns);
    });
    r.push((y0 - yPrior) / .45, (Q[1] - xy0[0]) / r0, (Q[2] - xy0[1]) / r0, Q[6] / .25, Q[7] / .06); if (free) r.push(Q[8] / free); return r;
  };
  const d0 = dir(...xy0); let best = null;
  for (const ang of [-.35, .2]) { const r = lsq(fn, [(yPrior - q[1]) / d0[1], ...xy0, 18 * Math.sin(ang), -18 * Math.cos(ang), 2, 0, 0, ...(free ? [0] : [])], 2, [.5, 3, 3, 3, 3, 2, .1, .05, ...(free ? [.01] : [])], 25); if (!best || r.c < best.c) best = r; }
  const { x, J } = best, C = inv(J.map(a => J.map(b => a.reduce((s, v, i) => s + v * b[i], 0)))), e = fn(x), sd = C.map((r, i) => Math.sqrt(Math.max(r[i], 1e-12)));
  const Ld = (Q) => land(start(Q), Q.slice(3, 6), Q[6], Q[7]), L = Ld(x), D = sd.map((s, i) => { const y = [...x]; y[i] += s * .3; return Ld(y).map((v, k) => (v - L[k]) / (s * .3)); });
  const S = [0, 1, 2].map(k => { let s = 0; for (let i = 0; i < x.length; i++) for (let j = 0; j < x.length; j++) s += D[i][k] * C[i][j] * D[j][k]; return Math.sqrt(Math.max(s, 0)); });
  return { cost: best.c, kmh: Math.hypot(x[3], x[4], x[5]) * 3.6, ct: x[6], ct_sd: sd[6], net: L[0], net_sd: S[0], land: [L[1], L[2]], land_sd: [S[1], S[2]], rms: Math.sqrt(med(T.map((_, i) => (e[2 * i] * ns) ** 2 + (e[2 * i + 1] * ns) ** 2))) };
}
function groundY(cam, x, y, W, H) { const q = cam.q, d = back3(rot(q[3], q[4], q[5]), [(x - W / 2) / q[6], (y - H / 2) / q[6], 1]); return d[2] < 0 ? q[1] + d[1] * (-q[2] / d[2]) : NaN; }
// 발 자리 [옆줄에서, 네트에서] m (복식에서 옆 코트 사람을 가려낼 때, who.js)
export function spot(cam, x, y, W, H) { const q = cam.q, d = back3(rot(q[3], q[4], q[5]), [((cam.flip ? W - 1 - x : x) - W / 2) / q[6], (y - H / 2) / q[6], 1]), s = -q[2] / d[2]; return d[2] < 0 ? [q[0] + d[0] * s, q[1] + d[1] * s] : null; }
// 서브: 뛰기 전 발 → 네트까지 거리 (flight.py stand_y)
export function standY(cam, pts, W, H) { const s = pts.map(([x, y]) => groundY(cam, cam.flip ? W - 1 - x : x, y, W, H)).filter(fin).sort((a, b) => a - b), n = s.length; return n >= 6 && s[Math.trunc(.9 * n)] - s[Math.trunc(.1 * n)] < 1 ? s[n >> 1] : null; }
// 샷 하나 (flight.py flight). B = {프레임: 공 후보}
export function flight(cam, B, c, ts, xy, sure, feet, h, fps, W, H, stand = []) {
  const fx = (x) => cam.flip ? W - 1 - x : x, r = slowFps(fps), yf = groundY(cam, fx(feet[0]), feet[1], W, H), ys = standY(cam, stand, W, H), y0 = ys != null && !(yf <= ys) ? ys : yf, k = Math.max(W, H) / 1920, C = clocks(fps), many = C.length > 1, L = [];
  if (!(y0 > 0 && y0 < 25)) return null;
  for (const u of C) {
    const tau = u || same, t = track(B, c + 1, xy, Math.min(ts.length - 1, c + Math.trunc(.8 * fps)), h, r, tau, many ? .12 * h : 0).filter(p => p[0] >= c + (r < 3 ? 2 : 1));
    if (t.length < (r === 1 ? N_MIN : N_MIN_SLOW)) continue;
    const F = fit(cam, W, H, t.map(p => u ? (tau(p[0]) - tau(c)) / fps : ts[p[0]] - ts[c]), t.map(p => [fx(p[1]), p[2]]), [fx(xy[0]), xy[1]], sure ? 6 * k : .35 * h, y0 - .3, many ? FREE : 0), e = F.cost / t.length; delete F.cost;
    if (F.rms < RMS_MAX * k && [F.net, ...F.land, ...F.land_sd].every(fin) && F.land[1] < LAND_MAX && F.kmh > KMH_MIN && F.kmh < KMH_MAX && Math.abs(F.ct) < CT_MAX) L.push([t, F, e]);
  }
  if (!L.length) return null;
  const m = Math.max(...L.map(x => x[0].length)) - 1, [t, F] = L.filter(x => x[0].length >= m).reduce((a, b) => b[2] < a[2] ? b : a);
  const r3 = (v) => Math.round(v * 1000) / 1000, r2 = (v) => Math.round(v * 100) / 100;
  return { ...Object.fromEntries(Object.entries(F).map(([a, b]) => [a, Array.isArray(b) ? b.map(r2) : r3(b)])), path: t.map(p => [p[0], Math.round(p[1]), Math.round(p[2])]) };
}
