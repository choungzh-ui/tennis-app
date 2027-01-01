// 복식: 화면에 두 사람이 있을 때 '나'만 따라가기 (2026-12-31, 사용자 '나만 선택해서 평가하려면'). PC(analyze.py)에는 없음.
//  사용자가 한 장면에서 나를 한 번 누르면, 몸 부분별 색(상의·반바지·정강이·양말·신발)으로 두 사람을 구분함. 얼굴은 쓰지 않음.
//  이유: 12/31 복식 영상 두 개는 둘 다 검은 상의·검은 반바지라 옷 하나로는 못 가림. 양말·신발은 뚜렷이 달랐음(흰 양말 vs 검은 양말: 밝기 차이가 흔들림의 5배).
//  '나'를 안 고른 영상(단식)은 이 파일을 거치지 않으므로 결과가 그대로.
import * as A from "./analysis.js?v=d06481c7";
import { linePoints, medianY } from "./court.js?v=d06481c7";
import { grayAndYellow } from "./ball.js?v=d06481c7";
import { calibrate, spot } from "./flight.js?v=d06481c7";
const NI = A.NI, fin = Number.isFinite, med = (a) => { const b = a.filter(fin).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };

// 몸 부분의 색을 읽음: 사람 둘레를 키 200px 정도로 줄여 그린 뒤 관절 사이 점들의 가운데 값. [밝기, 빨강-초록, 파랑-노랑] × 5부분, 안 보이면 NaN
let cv = null;
export function colorsOf(item, V, pts) {
  const [x1, y1, x2, y2] = A.bodyBbox(pts), m = 0.06 * (y2 - y1), X = Math.max(0, x1 - m), Y = Math.max(0, y1 - m), w = Math.min(V.W, x2 + m) - X, h = Math.min(V.H, y2 + m) - Y;
  if (!(w > 8 && h > 30)) return null;
  const k = 200 / h, cw = Math.min(400, Math.max(8, Math.round(w * k))), ch = 200;
  cv = cv || new OffscreenCanvas(400, 200); const c = cv.getContext("2d", { willReadFrequently: true });
  c.drawImage(item.frame && !V.rot ? item.frame : item.canvas, X, Y, w, h, 0, 0, cw, ch);
  const px = c.getImageData(0, 0, cw, ch).data, kx = cw / w, P = (n) => { const p = pts[NI[n]]; return [(p[0] - X) * kx, (p[1] - Y) * k, p[2]]; }, mix = (a, b, t) => [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, Math.min(a[2], b[2])];
  const part = (list, r) => {
    const L = [[], [], []];
    for (const [x, y, v] of list) if (v > 0.5) for (let j = Math.max(0, Math.round(y - r)); j <= Math.min(ch - 1, Math.round(y + r)); j++) for (let i = Math.max(0, Math.round(x - r)); i <= Math.min(cw - 1, Math.round(x + r)); i++) {
      const q = 4 * (j * cw + i), R = px[q], G = px[q + 1], B = px[q + 2]; L[0].push(0.299 * R + 0.587 * G + 0.114 * B); L[1].push(R - G); L[2].push(B - (R + G) / 2);
    }
    return L.map(med);
  };
  const sh = [P("l_sh"), P("r_sh")], hp = [P("l_hip"), P("r_hip")], kn = [P("l_kn"), P("r_kn")], an = [P("l_an"), P("r_an")], he = [P("l_heel"), P("r_heel")], ft = [P("l_ft"), P("r_ft")];
  const S = mix(sh[0], sh[1], 0.5), H = mix(hp[0], hp[1], 0.5), two = (f) => [0, 1].flatMap(f);
  return [
    ...part([0.25, 0.5, 0.75].flatMap(t => two(a => [((p) => [p[0] + 0.4 * (sh[a][0] - S[0]), p[1], Math.min(p[2], sh[a][2])])(mix(S, H, t))])), 4),
    ...part(two(a => [mix(hp[a], kn[a], 0.35)]), 4), ...part(two(a => [mix(kn[a], an[a], 0.25), mix(kn[a], an[a], 0.4)]), 3),
    ...part(two(a => [mix(kn[a], an[a], 0.82), mix(kn[a], an[a], 0.92)]), 2.5), ...part(two(a => [mix(he[a], ft[a], 0.5)]), 3)];
}
const NOISE = [14, 6, 6, 14, 6, 6, 18, 9, 9, 30, 9, 9, 28, 9, 9];  // 같은 사람 안에서 흔들리는 크기(대략). 배운 뒤에는 실제 흔들림과 섞음

// 배우기: S = [{ f: 색 15개, g: 장면 번호 }], me·other = 사용자가 누른 장면의 나·파트너. 같은 장면의 두 사람은 서로 다른 사람이라는 것을 이용해 나머지에 이름을 붙임
// me, other = 누른 사람(번호 하나 또는 여러 개). 두 사람이 같이 나온 장면마다 한 명만 나 → 나로 고른 사진들의 색이 가장 고르게 되는 짝 고르기를 찾음(파트너는 도중에 바뀔 수 있음)
const SPLIT = 5, dist = (f, g) => { let s = 0, n = 0; for (let d = 0; d < 15; d++) if (fin(f[d]) && fin(g[d])) { s += Math.min(36, (f[d] - g[d]) ** 2 / NOISE[d] ** 2); n++; } return n ? s / n : 99; };
export const nearer = (S, i, me, out) => Math.min(...me.map(k => dist(S[i].f, S[k].f))) < Math.min(...me.map(k => dist(S[out].f, S[k].f)));  // i가 out보다 나(me)와 비슷한가
export function learn(S, me, other) {
  me = [].concat(me); other = [].concat(other);
  const G = new Map(); S.forEach((s, i) => G.set(s.g, [...(G.get(s.g) || []), i]));
  const fix = (i) => me.includes(i) ? 1 : other.includes(i) ? -1 : 0, pairs = [...G.values()].filter(I => I.length > 1).map(I => { const y = I.filter(i => fix(i) === 1), c = y.length ? y : I.some(i => fix(i) === -1) ? [] : I; return c.length ? { I, c } : null; }).filter(Boolean), free = pairs.map((_, k) => k).filter(k => pairs[k].c.length > 1);
  const varOf = (L, d) => { let s = 0, q = 0, n = 0; for (const i of L) { const v = S[i].f[d]; if (fin(v)) { s += v; q += v * v; n++; } } return n > 1 ? Math.max(0, q / n - (s / n) ** 2) : 0; };
  const cost = (A) => { const a = me.filter(i => !pairs.some(p => p.I.includes(i))).concat(A), o = pairs.flatMap((p, k) => p.I.filter(i => i !== A[k])); let x = 0, y = 0; for (let d = 0; d < 15; d++) { const n2 = NOISE[d] ** 2; x += Math.log(n2 + varOf(a, d)); y += Math.log(n2 + varOf(o, d)); } return Math.min(x + 0.4 * y, 0.4 * x + y); };  // 둘 중 늘 있던 사람 쪽을 단단히 묶음. 전에는 늘 '나' 쪽이라, 도중에 들어온 사람을 고르면 늘 있던 사람을 나로 배웠음
  let r = 7; const rnd = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648, seeds = me.map(i => S[i].f), far = (f) => { let s = 0, n = 0; for (const q of seeds) for (let d = 0; d < 15; d++) if (fin(q[d]) && fin(f[d])) { s += Math.min(36, (q[d] - f[d]) ** 2 / NOISE[d] ** 2); n++; } return n ? s / n : 99; };
  let best = null;
  for (let t = 0; t < 24; t++) {
    const A = pairs.map(p => t === 0 ? p.c.reduce((a, b) => far(S[b].f) < far(S[a].f) ? b : a) : p.c[Math.floor(rnd() * p.c.length)]); let c = cost(A);
    for (let go = true; go;) { go = false; for (const k of free) for (const i of pairs[k].c) { const old = A[k]; if (i === old) continue; A[k] = i; const n = cost(A); if (n < c - 1e-9) { c = n; go = true; } else A[k] = old; } }
    if (!best || c < best.c - 1e-9) best = { c, A: A.slice() };
  }
  const lab = S.map((_, i) => fix(i)); pairs.forEach((p, k) => p.I.forEach(i => lab[i] = i === best.A[k] ? 1 : -1));
  const model = (use = () => true) => {
    const a = S.filter((_, i) => lab[i] === 1 && use(i)).map(s => s.f), o = S.filter((_, i) => lab[i] === -1 && use(i)).map(s => s.f);
    // 두 사람을 잘 가르는 색에 무게를 더 줌
    const w = NOISE.map((n, d) => { const ma = med(a.map(f => f[d])), mo = med(o.map(f => f[d])), sd = med(a.map(f => Math.abs(f[d] - ma))) * 1.48, v = fin(sd) ? (n * n + sd * sd) / 2 : n * n, far = fin(ma) && fin(mo) ? (ma - mo) ** 2 / v : 0; return Math.min(1, 0.05 + far / 4) / v; });
    return { w, me: a, ot: o };
  };
  // 두 무리로는 맞게 나눴는데 이름이 서로 바뀌었나: 누른 사람(색이 이상하게 읽힌 장면일 수도 있음)을 뺀 나머지로 배워서, 누른 사람이 파트너 쪽에 가까우면 바꿔 단다
  const loose = (i) => !fix(i) && !(fixedG.has(S[i].g)), fixedG = new Set([...me, ...other].map(i => S[i].g));
  if (S.filter((_, i) => loose(i) && lab[i] === 1).length > 1 && S.filter((_, i) => loose(i) && lab[i] === -1).length > 1) {
    const Q = model(loose), v = [...me.map(i => scoreOf(Q, S[i].f)), ...other.map(i => -scoreOf(Q, S[i].f))].filter(fin).reduce((x, y) => x + y, 0);
    if (v < 0) lab.forEach((l, i) => { if (loose(i)) lab[i] = -l; });
  }
  // 파트너가 도중에 바뀐 영상에서 나중에 온 사람을 고르면 앞의 파트너까지 '나'로 묶임 → 나로 본 사진이 뚜렷이 두 무리면 누른 사람 쪽만 남김(내가 없는 장면도 있을 수 있음)
  // 12/31 영상으로 잰 두 무리의 차이: 한 사람이면 거의 1.5 이하(드물게 4~7), 두 사람이 섞이면 6.4 이상
  for (let again = 0; again < 2; again++) {
    const X = S.map((_, i) => i).filter(i => lab[i] === 1), mid = (I) => NOISE.map((_, d) => med(I.map(i => S[i].f[d])));
    if (X.length < 4) break;
    let two = null;  // 여러 자리에서 시작해 가장 잘 갈리는 두 무리. 누른 사진이 이상하게 읽힌 장면이어도 되게, 누른 사진은 마지막에 어느 무리인지 고를 때만 씀
    for (const s of X) {
      let c = [S[s].f, S[X.slice().sort((a, b) => dist(S[b].f, S[s].f) - dist(S[a].f, S[s].f))[Math.floor(X.length * 0.1)]].f], P = null;
      for (let k = 0; k < 8; k++) { P = [[], []]; for (const i of X) P[dist(S[i].f, c[0]) <= dist(S[i].f, c[1]) ? 0 : 1].push(i); if (!P[0].length || !P[1].length) break; const n = P.map(mid); if (dist(n[0], c[0]) + dist(n[1], c[1]) < 1e-9) break; c = n; }
      if (Math.min(P[0].length, P[1].length) < Math.max(2, 0.08 * X.length)) continue;
      const w = P[0].reduce((q, i) => q + dist(S[i].f, c[0]), 0) + P[1].reduce((q, i) => q + dist(S[i].f, c[1]), 0); if (!two || w < two.w) two = { w, c, P };
    }
    if (!two || dist(two.c[0], two.c[1]) < SPLIT) break;
    // 사람이 바뀐 것이면 시간 순서로도 앞뒤가 갈림. 두 무리가 번갈아 나오면 몸을 숙이거나 가려서 색이 잘못 읽힌 장면일 뿐이라 안 나눔
    const o = X.slice().sort((a, b) => S[a].g - S[b].g).map(i => two.P[0].includes(i)), runs = 1 + o.filter((v, i) => i && v !== o[i - 1]).length;
    if (runs > 0.6 * (1 + 2 * two.P[0].length * two.P[1].length / X.length)) break;
    const near = (c) => me.reduce((q, i) => q + dist(S[i].f, c), 0), B = two.P[near(two.c[0]) <= near(two.c[1]) ? 1 : 0].filter(i => !me.includes(i));
    B.forEach(i => lab[i] = -1);
  }
  let M = model(); G.forEach(I => { if (I.length === 1 && !fix(I[0])) lab[I[0]] = scoreOf(M, S[I[0]].f) > 0 ? 1 : -1; });
  M = model(); return { M, lab };
}
// 나에 가까울수록 +, 파트너에 가까울수록 −. (파트너까지 거리 − 나까지 거리) ÷ 합 → −1~1
export function scoreOf(M, f) {
  if (!f) return NaN;
  const near = (L) => { const D = L.map(q => { let s = 0, n = 0; for (let d = 0; d < 15; d++) if (fin(q[d]) && fin(f[d])) { s += M.w[d] * Math.min(36 * NOISE[d] ** 2, (q[d] - f[d]) ** 2); n += M.w[d]; } return n ? s / n : NaN; }).filter(fin).sort((a, b) => a - b); return D.length ? D.slice(0, 3).reduce((a, x) => a + x, 0) / Math.min(3, D.length) : NaN; };
  const a = Math.sqrt(near(M.me)), b = Math.sqrt(near(M.ot)); return fin(a) && fin(b) ? (b - a) / (a + b + 1e-6) : NaN;
}

// ---- 화면에 몇 사람이 있나. ranges = [[초, 초], ...], n = 볼 장면 수. 돌려주는 값: 사람마다 { g: 장면, i, t, pts, f: 색, box, pic }
// 처음 12장면에 두 사람이 한 번도 같이 안 보이면 단식으로 보고 그만둠. shift = 장면을 고르는 자리(다시 고를 때는 다른 장면을 봄)
const SIDE = 2.4;  // 옆줄 밖 몇 m까지 내 코트 사람으로 볼지
// 가까이 선 큰 사람만 보일 때, 멀리 있는 작은 사람을 더 찾음 (2027-01-01: 폰 시험에서 10초 내내 둘이 보이는데 한 사람으로 보고 파트너를 평가했음)
// 폰이 사람 키 높이라 머리 높이가 거의 같음 → 그 높이를 따라 작은 네모로 훑음
async function farOnes(look, W, H, E) {
  const s = Math.trunc(0.3 * H), [bx1, by1, bx2] = A.bodyBbox(E[0].pts), Y = Math.trunc(Math.max(0, Math.min(H - s, by1 - 0.25 * s)));
  for (let X = 0; X < W - s / 2; X += Math.trunc(0.6 * s)) {
    const x = Math.min(X, W - s); if (x + s / 2 > bx1 && x + s / 2 < bx2) continue;
    const res = await look(x, Y, s, s, 512, 512);
    for (let n = 0; n < res.landmarks.length; n++) {
      const q = A.poseToArrays(res, n, x, Y, s, s), v = q.pts.reduce((a, p) => a + p[2], 0) / q.pts.length, [x1, y1, x2, y2] = A.bodyBbox(q.pts), h = y2 - y1, c = (x1 + x2) / 2;
      if (v < 0.8 || h < 0.08 * H || h > 0.7 * E[0].h || (c > bx1 && c < bx2) || E.some((e, k) => k && Math.abs(e.cx - c) < 0.4 * h)) continue;
      E.push({ pts: q.pts, w: q.w, h, cx: c });
    }
  }
}
export async function crowd(V, ranges, { n = 36, first = 12, shift = 0.5, alive = () => true, run }) {
  const T = []; { const tot = ranges.reduce((s, [a, b]) => s + b - a, 0); for (let k = 0; k < n; k++) { let x = (k + shift) / n * tot; for (const [a, b] of ranges) { if (x <= b - a) { T.push(a + x); break; } x -= b - a; } } }
  const idx = T.map(t => { let lo = 0, hi = V.n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (V.ts[m] < t) lo = m + 1; else hi = m; } return lo; });
  const early = idx.filter((_, k) => k % Math.round(n / first) === 1), late = idx.filter(i => !early.includes(i)), out = [], full = new Map(), lines = new Map(); let fc = null, cam, feet = null;
  const look1 = async (item, look) => {
    if (!alive()) return;
    for (let k = out.length; k--;) if (out[k].g === item.i) out.splice(k, 1);  // 다시 읽는 장면이면 앞의 것은 버림
    if (lines.size < 5 && !lines.has(item.i)) { const px = item.ctx.getImageData(0, 0, V.W, V.H).data; lines.set(item.i, [linePoints(px, V.W, V.H), grayAndYellow(px, V.W, V.H).gray]); }
    const E = (await A.everyone(look, V.W, V.H, true)).filter(p => p.h > 0.08 * V.H);
    if (E.length === 1 && E[0].h > 0.22 * V.H) await farOnes(look, V.W, V.H, E);
    if (E.length > 1 && full.size < 12) { fc = fc || document.createElement("canvas"); fc.width = 720; fc.height = Math.round(720 * V.H / V.W); fc.getContext("2d").drawImage(item.canvas || item.frame, 0, 0, fc.width, fc.height); full.set(item.i, fc.toDataURL("image/jpeg", 0.8)); }
    E.forEach(p => { const [x1, y1, x2, y2] = A.bodyBbox(p.pts); out.push({ g: item.i, i: item.i, t: V.ts[item.i], pts: p.pts, w: p.w, h: p.h, box: [x1, y1, x2, y2], f: colorsOf(item, V, p.pts), pic: pic(item, V, [x1, y1, x2, y2]) }); });
  };
  // 내 코트 안의 사람만 셈: 옆 코트 사람·코치가 자주 같이 찍힘(단식 원본 17개 중 5개). 코트 선으로 발 자리를 구하고, 선이 안 보이는 자리면 키로 가림
  const mine = () => {
    if (cam === undefined) { const L = [...lines.values()]; const y = medianY(out.map(p => p.pts), [A.NI.l_an, A.NI.r_an]); feet = [medianY(out.map(p => p.pts), [A.NI.nose]), y]; cam = calibrate(L.map(l => l[0]), L.map(l => l[1]), y, V.W, V.H); for (const l of L) if (!cam) cam = calibrate([l[0]], [l[1], l[1], l[1]], y, V.W, V.H);  // 도중에 폰이 움직인 영상은 여러 장을 합치면 선이 흐려짐 → 한 장씩
      if (!cam) { const m = med(out.map(p => p.h)), F = out.filter(p => p.h < 0.72 * m); if (F.length >= 3) { const z = medianY(F.map(p => p.pts), [A.NI.l_an, A.NI.r_an]); cam = calibrate(L.map(l => l[0]), L.map(l => l[1]), z, V.W, V.H); if (cam) feet[1] = z; } }  // 가까이 선 사람 발로는 코트 선을 못 찾으면 멀리 있는 사람 발 높이로 (2027-01-01)
      lines.clear(); for (let k = 0; k < 5; k++) lines.set(-1 - k, null); }
    const big = {}; out.forEach(p => big[p.g] = Math.max(big[p.g] || 0, p.h)); const top = med(Object.values(big));  // 장면마다 가장 큰 사람: 모든 사람의 가운데값이면 네트 건너편 상대가 자주 잡힐 때 상대 키가 기준이 됨 (2027-01-01, 옆 촬영 단식 34개 중 2개)
    for (let k = out.length; k--;) {
      const p = out[k], ft = ["l_an", "r_an", "l_heel", "r_heel", "l_ft", "r_ft"].map(n => p.pts[A.NI[n]]), s = cam && spot(cam, med(ft.map(f => f[0])), Math.max(...ft.map(f => f[1])), V.W, V.H);
      if (s ? s[0] < -SIDE || s[0] > 10.97 + SIDE || s[1] < -1 || s[1] > 11.885 + 7 : p.h < 0.72 * top) out.splice(k, 1);
    }
  };
  const two = () => { mine(); const c = {}; out.forEach(p => c[p.g] = (c[p.g] || 0) + 1); return Object.values(c).filter(x => x > 1).length; };
  await run(new Set(early), look1); if (!alive()) return null; const c0 = {}; out.forEach(p => c0[p.g] = (c0[p.g] || 0) + 1); if (!Object.values(c0).some(x => x > 1) || !two()) return { S: out, two: 0, n: early.length, full, W: V.W, H: V.H, cam, y: feet };
  await run(new Set(late), look1); if (!alive()) return null;
  return { S: out, two: two(), n: idx.length, full, W: V.W, H: V.H, cam, y: feet };
}
let pc = null;
export function pic(item, V, [x1, y1, x2, y2], ph = 220) {
  const m = 0.08 * (y2 - y1), h = Math.min(V.H, y2 + m) - Math.max(0, y1 - 2 * m), w = 0.62 * h, X = Math.max(0, Math.min(V.W - w, (x1 + x2) / 2 - w / 2)), Y = Math.max(0, y1 - 2 * m);  // 위쪽은 넉넉하게(y1이 눈·코 높이라 머리가 잘렸음)
  pc = pc || document.createElement("canvas"); pc.width = Math.round(0.62 * ph); pc.height = ph; pc.getContext("2d").drawImage(item.canvas || item.frame, X, Y, w, h, 0, 0, pc.width, ph); return pc.toDataURL("image/jpeg", 0.8);
}

// ---- 따라가기 (analysis.js trackFrame 대신). st = { prev, lost, k, bad, me }, read(pts) = 색
//  0.2초마다, 그리고 몸이 한 장면 만에 튀면(파트너로 옮겨 감) 바로 색을 확인. 파트너면 마지막으로 나였던 자리 둘레에서 나를 찾고, 없으면 3번 이어질 때 놓친 것으로 봄. log[i] = 확인한 점수 → 끝난 뒤 clean()이 바뀐 동안을 지움
//  (2027-01-01) 전에는 파트너가 나를 가리고 지나가면 1초 넘게 비어서 그 사이 친 샷을 놓치거나 포핸드로만 나왔음(두 영상의 빈 장면 5~20%)
export const EVERY = 12, FIND = 0.25;  // FIND = 놓친 뒤 '나'로 다시 받아들이는 점수. 숙이거나 뛰는 파트너가 0.08~0.23으로 읽혀 가짜 샷 3개가 나왔음(나는 보통 0.4~0.8)
const torso = (p) => { const m = (a, b, k) => (p[NI[a]][k] + p[NI[b]][k]) / 2, sx = m("l_sh", "r_sh", 0), sy = m("l_sh", "r_sh", 1), hx = m("l_hip", "r_hip", 0), hy = m("l_hip", "r_hip", 1); return [(sx + hx) / 2, (sy + hy) / 2, Math.hypot(sx - hx, sy - hy), m("l_an", "r_an", 1) - sy]; };
const jumped = (a, b) => { const p = torso(a), q = torso(b), r = q[3] / p[3]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.6 * Math.max(p[2], 0.25 * p[3]) || !(r > 0.7 && r < 1.43); };
// 네모 하나를 키워 보고 나를 찾음 (한 번에 두 사람까지 나옴)
async function inBox(look, W, H, cx, top, s, M, read) {
  s = Math.trunc(Math.min(H, s)); const X = Math.trunc(Math.max(0, Math.min(W - s, cx - s / 2))), Y = Math.trunc(Math.max(0, Math.min(H - s, top))), res = await look(X, Y, s, s, 512, 512); let best = null;
  for (let n = 0; n < res.landmarks.length; n++) { const q = A.poseToArrays(res, n, X, Y, s, s), v = q.pts.reduce((a, p) => a + p[2], 0) / q.pts.length; if (v < 0.6) continue; const c = scoreOf(M, read(q.pts)); if (c > FIND && (!best || c > best.s)) best = { pts: q.pts, w: q.w, s: c }; }
  return best;
}
const nearMe = (look, W, H, me, M, read) => { const [x1, y1, x2, y2] = A.bodyBbox(me), s = Math.max(x2 - x1, y2 - y1) * 2.2 + 40; return inBox(look, W, H, (x1 + x2) / 2, (y1 + y2 - s) / 2, s, M, read); };
// 파트너 바로 옆(왼쪽·오른쪽). 카메라 가까이 크게 선 파트너 옆의 작은 나는 큰 네모에서는 사람으로 안 잡힘: 빈 장면 84곳 중 나를 찾은 곳이 17 → 43 이상
export async function beside(look, W, H, pt, size, M, read) {
  const s = size * H; let best = null;
  for (const cx of [pt[0] - 0.3 * s, pt[2] + 0.3 * s]) { if (cx < 0 || cx > W) continue; const b = await inBox(look, W, H, cx, pt[1] - 0.25 * s, s, M, read); if (b && (!best || b.s > best.s)) best = b; }
  return best;
}
// 큰 파트너 옆에서는 앞 장면의 나 둘레만 작게 봄(파트너 쪽은 덜 넣음). 보통 크기로 보면 파트너가 잡혀, 찾아 놓고도 다음 장면에서 다시 놓쳤음 (2027-01-01, 170312 영상 8:15 서브)
const TIGHT = 30;  // 장면. 이만큼 작게 따라간 뒤 보통 크기로 다시 해 봄
async function tight(look, W, H, me, pt, M, read) {
  const [x1, y1, x2, y2] = A.bodyBbox(me), c = (x1 + x2) / 2, s = Math.max(1.5 * Math.max(x2 - x1, y2 - y1), 0.16 * H), d = pt ? (c < (pt[0] + pt[2]) / 2 ? -0.15 : 0.15) : 0;
  const b = await inBox(look, W, H, c + d * s, (y1 + y2) / 2 - 0.5 * s, s, M, read); return b && !jumped(me, b.pts) ? b : null;
}
// 튀지 않고 이어 따라가던 중 몇 장면만 살짝 파트너 색으로 읽힌 것은 나 (2027-01-01: 몸을 크게 뻗어 친 포핸드 0.6초가 지워졌음. 진짜 파트너는 −0.8쯤, 헷갈린 나는 −0.07~−0.42)
const SURELY = 1.0;
const mild = (st, log) => { if (st.bad && st.neg > -SURELY) for (const k of st.run || []) delete log[k]; st.run = []; };
export async function followMe(look, W, H, st, M, read, log, i, every = EVERY) {
  if (st.prev && st.tight > 0) {
    const b = await tight(look, W, H, st.prev, st.pt, M, read);
    if (b) { st.tight--; log[i] = b.s; st.bad = 0; st.k = 0; st.me = st.prev = b.pts; st.lost = 0; return { pts: b.pts, w: b.w }; }
    st.tight = 0;
  }
  let got = st.prev ? await A.lookNear(look, W, H, st.prev) : null;
  st.k = (st.k || 0) + 1;
  const hop = got && jumped(st.prev, got.pts), found = (b) => { log[i] = b.s; st.bad = 0; st.k = 0; st.me = b.pts; st.tight = TIGHT; return { pts: b.pts, w: b.w }; };
  if (got && (st.bad || hop || st.k % every === 0)) {
    const s = scoreOf(M, read(got.pts));
    if (s < 0) {
      st.pt = A.bodyBbox(got.pts);
      // 튄 동안은 매 장면 파트너가 잡힘: 넓은 네모는 4장면에 한 번(626번 중 6번만 찾음), 오래 못 찾으면 한 장면 걸러 봄 → 파트너가 가까운 랠리의 시간이 줄어듦
      const rest = hop && st.lost > 4 && st.lost % 2, wide = !hop || st.lost % 4 === 0;
      const b = st.me && !rest ? await tight(look, W, H, st.me, st.pt, M, read) || (wide ? await nearMe(look, W, H, st.me, M, read) : null) : null;
      if (b) { st.tight = TIGHT; if (!hop && jumped(got.pts, b.pts)) log[i] = s; else if (!hop) mild(st, log); st.bad = 0; st.me = b.pts; got = { pts: b.pts, w: b.w }; }  // 나를 바로 찾음
      else if (hop) got = null;                                                                 // 튄 곳은 파트너: 앞 자리를 그대로 두고 다음 장면에서 다시
      else { log[i] = s; st.bad = (st.bad || 0) + 1; st.neg = (st.bad > 1 ? st.neg : 0) + s; (st.run = st.bad > 1 ? st.run : []).push(i); if (st.bad >= 3 && (st.neg < -SURELY || st.bad >= 10)) { got = null; st.prev = null; st.lost = 0; } }
    } else if (s >= 0) { if (s >= FIND && !hop) mild(st, log); log[i] = s; st.bad = 0; if (s >= FIND) st.me = got.pts; }
  }
  if (!got && (!st.prev || st.lost >= 3) && (st.lost === 0 || st.lost % 15 === 3)) {
    const E = (await A.everyone(look, W, H, true)).map(p => ({ ...p, s: scoreOf(M, read(p.pts)) })), me = E.filter(p => p.s > FIND).sort((a, b) => b.s - a.s)[0], pt = E.filter(p => p.s < 0).sort((a, b) => b.h - a.h)[0];
    st.pt = pt ? A.bodyBbox(pt.pts) : null; if (me) got = found(me);
  }
  if (!got && st.lost % 5 === 0 && (!st.prev || st.lost >= 3)) {
    const b = (st.pt && await beside(look, W, H, st.pt, [0.28, 0.22, 0.35][Math.floor(st.lost / 5) % 3], M, read)) || (st.me && st.lost < 90 && await nearMe(look, W, H, st.me, M, read)); if (b) got = found(b);
  }
  if (got) { st.prev = got.pts; st.lost = 0; } else { st.lost += 1; if (st.lost > 30) st.prev = null; }
  return got;
}
// 확인한 프레임 사이를 정리: 다음 확인이 파트너였으면(−) 그 앞 마지막으로 뚜렷한 확인(FIND 이상)부터 그때까지 지움
export function clean(R, log) {
  const I = Object.keys(log).map(Number).sort((a, b) => a - b); let cut = 0, from = 0;
  for (const i of I) { if (log[i] < 0) { for (let f = from; f <= i; f++) if (R[f]) { R[f] = null; cut++; } } if (!(log[i] >= 0 && log[i] < FIND)) from = i + 1; }
  // 놓친 사이에 아주 잠깐(0.25초 미만) 잡힌 조각은 버림: 자리가 튀어 '아주 빠른 스윙'으로 보이고, 진짜 샷이 그 기준에 못 미쳐 빠졌음 (2027-01-01)
  // 한두 장면짜리와, 앞뒤로 0.4초 넘게 비어 있는 외딴 조각만 (샷 중에 깜빡 놓친 사이의 조각은 진짜 나)
  const runs = []; for (let a = 0; a < R.length;) { if (!R[a]) { a++; continue; } let b = a; while (b < R.length && R[b]) b++; runs.push([a, b]); a = b; }
  runs.forEach(([a, b], k) => { if (b - a < 4 || b - a < 15 && a - (k ? runs[k - 1][1] : -99) >= 24 && (k < runs.length - 1 ? runs[k + 1][0] : R.length + 99) - b >= 24) for (let f = a; f < b; f++) { R[f] = null; cut++; } });
  return cut;
}

// 네트 앞에서 맞은 공: 5장면 넘게 곧게 다가오던 공이 라켓 손 0.45H 안에서 끝나고, 바로 다음에 다른 쪽으로 빠르게 나감(두 장면이면 됨). → [프레임, [x, y]] 또는 null
export function quickHit(blobs, wr, h, c0, lim) {
  const at = (f) => blobs[f] || [], sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (v) => Math.hypot(v[0], v[1]); let best = null;
  for (let c = c0 - lim; c <= c0 + lim; c++) for (const p of at(c)) {
    if (!wr[c] || !(len(sub(p, wr[c])) < 0.45 * h)) continue;
    for (const p1 of at(c - 1)) {
      let v = sub(p, p1); if (len(v) < 0.04 * h || len(v) > 0.4 * h) continue;
      const T = [p, p1]; for (let f = c - 2, q = p1; f > c - 20; f--) { const w = [q[0] - v[0], q[1] - v[1]], b = at(f).map(z => [len(sub(z, w)), z]).sort((a, b) => a[0] - b[0])[0]; if (!b || b[0] > 0.05 * h) break; v = sub(q, b[1]); q = b[1]; T.push(q); }
      if (T.length < 5) continue;
      const inn = sub(p, T[Math.min(4, T.length - 1)]);
      for (const [a, b] of [[c, c + 1], [c + 1, c + 2]]) for (const q of a === c ? [p] : at(a)) {
        if (len(sub(q, p)) > 0.25 * h) continue;
        for (const r of at(b)) { const o = sub(r, q); if (len(o) < 0.1 * h || len(o) > 0.7 * h || (o[0] * inn[0] + o[1] * inn[1]) / len(o) / len(inn) > 0.5) continue; const k = T.length + len(o) / h; if (!best || k > best[2]) best = [c, [p[0], p[1]], k]; }
      }
    }
  }
  return best;
}
