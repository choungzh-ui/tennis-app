// 성장 계산 (2026-12-22, 사용자 요청 '앱 코칭으로 실력이 점차 느는 경험, 발전하며 성취감').
// 새로 재는 것 없음: 기록(tennis-history)에 이미 있는 항목별 성공 수·판정 수와 훈련 기록만 씀. 저장도 안 함(기록에서 매번 다시 계산 → 기록을 지우거나 다시 채점하면 같이 바뀜).
// 원칙: 우연으로 생긴 차이는 '늘었다/줄었다'고 말하지 않음(아래 cmp). 단계는 한 번 오르면 안 내려감(지금 값은 따로 보여 줌).

export const GOAL = 70, MIN_N = 5, STAGE_N = 10, WIN = 30;  // WIN = 성공률을 믿을 만한 샷 수 (30구면 오차 ±11%p, 10구는 ±19%p, 80% 구간)
// 과제(결과 화면 TASKS) → 그 과제의 판정 id. ok = 통과, bad = 고칠 점(= 훈련 id)
export const TASK_FB = {
  bhSpace: { ok: ["space_ok"], bad: ["close", "far"] }, space: { ok: ["space_ok"], bad: ["close", "far"] },
  finish: { ok: ["finish_ok"], bad: ["finish"] }, knee: { ok: ["knee_ok"], bad: ["knee"] }, head: { ok: ["head_ok"], bad: ["head"] },
  thru: { ok: ["thru_ok"], bad: ["thru"] }, over: { ok: ["over_ok"], bad: ["over"] },  // 2027-01-01
  serve: { ok: [], bad: ["toss", "reach", "trophy", "sknee", "follow", "ext"] },
};
// 단계: 최근 약 30구 성공률에서 오차를 뺀 값(하한)이 넘은 가장 높은 곳. '목표 도달'은 30구, '절반 성공'은 20구, 그 아래는 10구를 모아야. 마지막은 졸업. 경계값은 추정.
export const STAGES = [{ name: "시작", min: 0 }, { name: "감 잡기", min: 30 }, { name: "절반 성공", min: 50 }, { name: "목표 도달", min: GOAL }, { name: "몸에 익음", min: 101 }];
export const stageOf = (pct) => { let k = 0; STAGES.forEach((s, i) => { if (pct >= s.min) k = i; }); return k; };

const pctOf = (b) => b.n ? Math.round(100 * b.ok / b.n) : null;
const okN = (c) => c.ok != null && (c.ok || !c.pct) ? c.ok : Math.round((c.pct || 0) * c.n / 100);
const pv = (x) => { const p = (x.ok + 1) / (x.n + 2); return p * (1 - p) / x.n; };  // 성공률의 분산. 작은 표본이 0·100%여도 오차가 0이 안 되게 (ok+1)/(n+2)
const GATE = [STAGE_N, STAGE_N, 20, WIN];  // 단계마다 모아야 하는 샷 수
const low = (b) => 100 * (b.ok / b.n - 0.67 * Math.sqrt(pv(b)));  // 오차를 뺀 성공률 %
const reach = (min) => { for (let ok = 0; ok <= WIN; ok++) if (low({ ok, n: WIN }) >= min) return Math.ceil(100 * ok / WIN); return 100; };  // 30구일 때 이 단계에 오르려면 몇 % (70% 단계 = 77%)
// 차이 d를 오차 se와 비교: 확실(1.96배 넘음) = up·down, 그런 것 같음(1.28배 넘음) = up?·down?, 나머지 same.
// 1.28배 하나로만 보면 실력이 그대로여도 항목마다 12%가 '늘었다'로 나옴(7개 항목이면 절반 넘게 하나는 틀림) → 확실하다고 말하는 건 1.96배(약 3%)
const tier = (d, se) => Math.abs(d) < 1.28 * se || !d ? "same" : (d > 0 ? "up" : "down") + (Math.abs(d) < 1.96 * se ? "?" : "");
export function cmpRate(a, b) {
  if (!a || !b || !a.n || !b.n) return "none";
  return a.n < 3 || b.n < 3 ? "same" : tier(b.ok / b.n - a.ok / a.n, Math.sqrt(pv(a) + pv(b)));
}
// 평균 점수: 샷 점수 흩어짐(sd, 옛 기록에 없으면 15점으로 봄)으로 같은 방식
export function cmpAvg(a, b) {
  if (!a || !b || a.avg == null || b.avg == null || !a.scored || !b.scored) return "none";
  if (!!a.air !== !!b.air) return "none";  // 친 공(네트·아웃)을 본 기록과 못 본 기록은 점수 기준이 달라 비교하지 않음 (2026-12-24)
  const s = (x) => (x.sd || 15) ** 2 / x.scored;
  return a.scored < 3 || b.scored < 3 ? "same" : tier(b.avg - a.avg, Math.sqrt(s(a) + s(b)));
}
// 채점 기준(rule = 리포트 양식 해시)이 가장 최근에 분석한 기록과 같은 것만 비교. 기준이 바뀌면 앱이 저장된 결과를 다시 채점함(app.js rescore)
export function comparable(H) {
  if (!H.length) return [];
  const last = H.reduce((a, e) => e.saved > a.saved ? e : a);
  return H.filter(e => (e.rule || "") === (last.rule || ""));
}

// ---------- 겹치는 기록 (2026-12-26) ----------
// 같은 영상(랠리)이 여러 기록에 들어갈 수 있음: 영상 A·B를 분석하고 다시 A·B·C를 함께 분석, 경기의 랠리 10개만 분석하고 나중에 전부 분석.
// 그대로 세면 같은 샷이 성장·졸업·샷 수에 두 번 들어가고 '지난번'이 자기 자신이 됨 → 영상의 절반 넘게 이미 센 기록은 뺌(샷이 많은 기록을 남김). 기록 목록에는 그대로 보임.
// e.cks = 그 기록의 영상 이름표(app.js clipKey: c:이름|크기, r:이름|크기|시작|끝). 없는 옛 기록은 겹치는지 알 수 없어 그대로 셈.
const seg = (k) => { const q = k.slice(2).split("|"); return k[0] === "r" && q.length >= 4 ? { f: q.slice(0, -2).join("|"), a: +q[q.length - 2], b: +q[q.length - 1] } : { f: k.slice(2) }; };
const sameClip = (x, y) => x.f === y.f && (x.a == null || y.a == null || Math.min(x.b, y.b) - Math.max(x.a, y.a) > 0.5 * Math.min(x.b - x.a, y.b - y.a));  // 랠리를 다시 잘라 앞뒤가 조금 달라도 같은 것
export function overlap(a, b) {  // a의 영상 가운데 b들에 있는 비율. b = 기록 또는 기록 목록
  const A = (a.cks || []).map(seg), B = [].concat(b).flatMap(e => (e.cks || []).map(seg)); if (!A.length || !B.length) return 0;
  return A.filter(x => B.some(y => sameClip(x, y))).length / A.length;
}
export function once(H, keep = null) {  // keep = 꼭 남길 기록(지금 보고 있는 결과)의 key
  if (H.length < 2 || !H.some(e => e.cks && e.cks.length)) return H;
  const rule = H.reduce((a, e) => e.saved > a.saved ? e : a).rule || "", rank = (e) => [e.key === keep, (e.rule || "") === rule, e.shots || 0, e.saved];
  const S = [...H].sort((a, b) => { const p = rank(a), q = rank(b); for (let i = 0; i < 4; i++) if (p[i] !== q[i]) return p[i] > q[i] ? -1 : 1; return 0; }), K = [];
  for (const e of S) if (e.key === keep || overlap(e, K) <= 0.5) K.push(e);
  return K.length === H.length ? H : H.filter(e => K.includes(e));
}

// ---------- 연습과 게임 (2026-12-26): 같은 날도 게임에서는 연습보다 훨씬 낮게 나옴(12/25 무릎 66 → 44%) → 비교는 연습끼리, 게임끼리 ----------
// e.mode = 사용자가 고른 것(modeBy "user") 또는 랠리를 찾으면서 영상을 다 본 것("video"). 없으면 짐작:
//  서브가 있으면 게임(원본 14개: 연습 7개는 서브 0번, 나머지 7개는 28~73번), 서브가 없고 랠리가 많거나(8개~) 길면(랠리마다 3구~) 연습.
//  둘 다 아니면 확실하지 않음(sure false) → 결과 화면에서 물어봄. 서브를 넣는 레슨은 게임으로 짐작함(가릴 수 없음)
export const MODES = { prac: "연습", game: "게임" };
export function modeInfo(e) {
  if (MODES[e.mode]) return { mode: e.mode, sure: true };
  const sv = ((e.ck || {}).serve || {}).n || 0, shots = e.shots || 0, per = shots / (e.clips || 1);
  if (sv && sv >= 0.05 * shots) return { mode: "game", sure: true };
  if (e.clips >= 8 || per >= 3) return { mode: "prac", sure: true };
  return { mode: per >= 2 ? "prac" : "game", sure: false };
}
export const modeOf = (e) => modeInfo(e).mode;
// 찍은 자리 (2026-12-26): 옆에서 찍은 영상(골반 방향 44~70°)과 네트 옆(4~28°)은 같은 동작도 값이 다르게 나올 수 있어 서로 비교하지 않음. 모르면 네트 옆으로 봄
export const placeOf = (e) => Math.abs(e.yaw ?? 0) > 35 ? "side" : "net";
const kin = (e) => modeOf(e) + placeOf(e);  // 비교할 수 있는 묶음
export const bothModes = (H) => new Set(H.map(modeOf)).size > 1;
// 지금 = 뒤에서부터 30구 이상, 처음 = 그 앞 기록을 앞에서부터 30구까지 '날' 단위로 모음(겹치지 않게)
function part(E) {
  const n = E.reduce((a, x) => a + x.n, 0);
  const days = []; for (const x of E) { const d = days[days.length - 1]; if (d && d.date === x.e.date) { d.n += x.n; d.ok += x.ok; } else days.push({ date: x.e.date, n: x.n, ok: x.ok }); }
  const take = (D) => { const r = { n: 0, ok: 0, k: 0, date: null }; for (const d of D) { if (r.n >= WIN) break; r.n += d.n; r.ok += d.ok; r.k++; r.date = r.date || d.date; } return r.n ? { ...r, pct: pctOf(r) } : null; };
  const now = take([...days].reverse()), first = now ? take(days.slice(0, days.length - now.k)) : null, enough = first && first.n >= STAGE_N && now.n >= WIN;
  return { n, now, first: enough ? first : null, cmp: enough ? cmpRate(first, now) : "none", firstNeed: enough ? 0 : Math.max(1, WIN + STAGE_N - n) };
}
// 연습보다 게임에서 확실히 떨어지는 것: 최근 성공률이 우연이 아니라고 볼 만큼(1.96배) 낮은 항목, 차이가 큰 순. 게임이 목표를 넘었어도 넣음(87 → 73%도 떨어진 것)
export function gaps(skills) {
  return skills.filter(s => s.both && s.by.prac.place === s.by.game.place).map(s => ({ id: s.id, prac: s.by.prac.now, game: s.by.game.now })).filter(g => g.prac.n >= STAGE_N && g.game.n >= STAGE_N && cmpRate(g.prac, g.game) === "down").sort((a, b) => (b.prac.pct - b.game.pct) - (a.prac.pct - a.game.pct));
}

// 뛰어가서 친 공의 거리 (2026-12-26): 최근 뛰어가서 친 30구가 모일 때까지의 기록에서, 안 뛴 공보다 확실히(1.96배) 낮을 때만. 양쪽 10구부터. 연습·게임은 안 나눔(둘 다에서 떨어졌음)
export function runGap(H, ck) {
  const r = { n: 0, ok: 0 }, s = { n: 0, ok: 0 }, add = (o, c) => { if (c && c.n) { o.n += c.n; o.ok += okN(c); } }, P = (o) => ({ ...o, pct: Math.round(100 * o.ok / o.n) });
  for (const e of [...comparable(H)].reverse()) { if (r.n >= WIN) break; const c = ck(e); add(r, c.run); add(s, c.stay); }
  return r.n >= STAGE_N && s.n >= STAGE_N && cmpRate(s, r) === "down" ? { run: P(r), stay: P(s) } : null;
}

// 한 항목의 성장. H = 시간순 기록, ck(e) = 항목별 {ok, n, pct}
export function skill(id, H0, ck, graduated = false) {
  const H = comparable(H0), E = H.map(e => ({ e, c: ck(e)[id] })).filter(x => x.c && x.c.n).map(x => ({ e: x.e, m: modeOf(x.e), n: x.c.n, ok: okN(x.c) }));
  const n = E.reduce((a, x) => a + x.n, 0);
  // 기록이 하나 늘 때마다 그때까지의 최근 약 30구로 단계를 봄 → 오른 순간 = 성취.
  // 10구 묶음의 %만 보면 진짜 60%인 사람도 60구쯤 치면 94%가 '목표 도달'이 됨 → 오차(표준오차의 0.67배)를 빼고도 넘어야 (12/22 모의 계산)
  const ups = []; let stage = -1;
  // 묶음은 두 가지(전체 / 그 기록과 같은 연습·게임끼리) 중 높은 단계 → 게임을 섞어 올려도 연습에서 이룬 단계를 놓치지 않음 (2026-12-26)
  E.forEach((x, i) => {
    const win = (same) => { let m = 0, ok = 0; for (let j = i; j >= 0 && m < WIN; j--) if (!same || E[j].m === x.m) { m += E[j].n; ok += E[j].ok; } return m < STAGE_N ? { k: -1 } : { m, ok, k: Math.min(m < GATE[2] ? 1 : m < GATE[3] ? 2 : 3, stageOf(low({ ok, n: m }))) }; };
    const a = win(false), b = win(true), { m, ok, k } = b.k > a.k ? b : a;
    if (k < 0) return;
    if (stage >= 0 && k > stage) ups.push({ k, n: m, date: x.e.date, key: x.e.key, pct: Math.round(100 * ok / m) });
    stage = Math.max(stage, k);
  });
  // 지금·처음은 연습끼리, 게임끼리. 화면에 먼저 나오는 것(mode) = 가장 최근에 잰 쪽
  // 찍은 자리가 다른 기록은 빼고, 그 종류를 가장 최근에 찍은 자리의 것끼리만
  const same = (m) => { const X = E.filter(x => x.m === m), pl = X.length ? placeOf(X[X.length - 1].e) : null; return { ...part(X.filter(x => placeOf(x.e) === pl)), place: pl }; };
  const by = { prac: same("prac"), game: same("game") }, both = by.prac.n >= 3 && by.game.n >= 3;  // 한쪽이 1~2구면 없는 것으로 봄(잘못 본 서브 1구가 '연습 0%'로 나오던 것)
  const mode = both ? E[E.length - 1].m : by.game.n > by.prac.n ? "game" : "prac", me = by[mode];
  if (graduated) stage = 4;
  const nx = stage < 0 ? 9 : stage + 1, best = Math.max(...Object.values(by).filter(p => p.now && (p.n >= STAGE_N || !both)).map(p => p.now.pct), -1), below = stage > 0 && stage < 4 && best >= 0 && best < STAGES[stage].min;  // below = 지금은 최고 단계보다 낮음
  return { id, n, stage, ups, below, need: stage < 0 ? STAGE_N - n : 0, by, mode, both, firstNeed: me.firstNeed, first: me.first, now: me.now, cmp: me.cmp, next: nx <= 3 ? { k: nx, pct: reach(STAGES[nx].min), name: STAGES[nx].name, need: Math.max(0, GATE[nx] - n) } : nx === 4 ? { k: 4, pct: GOAL, name: STAGES[4].name } : null };
}

// ---------- 졸업과 게임 별 (2026-12-26, 사용자 '졸업 기준이 너무 과하면 성취감을 느끼기 힘들 것 같아') ----------
// 졸업 = 연습한 날 3번 연속 70% 이상 + 합 25구. 게임만으로 더 많이 채웠으면(게임만 올리는 사람, 서브) 게임으로 셈. 게임 성적은 졸업을 막지 않음
// 게임 별 = 게임한 날 2번 연속 70% 이상 + 합 20구. 한 번 받으면 안 없어짐(그 뒤 떨어져도). 모의 계산(12주, 주 1번): 진짜 75%면 99%·약 4주, 60%면 16~39%. '최근 20구 70%' 하나로는 60%인 사람도 80% 넘게 받았음
// 날 = 같은 날 기록을 합쳐 5구 이상 판정한 날. 예전엔 연습·게임을 섞어 셌음
export const GRAD = { k: 3, n: 25 }, STAR = { k: 2, n: 20 };
export function daysOf(id, H, ck, mode = null) {
  const by = new Map();
  for (const e of H) { if (mode && modeOf(e) !== mode) continue; const c = ck(e)[id]; if (!c || !c.n) continue; const d = by.get(e.date) || { date: e.date, n: 0, ok: 0 }; d.n += c.n; d.ok += okN(c); d.key = e.key; by.set(e.date, d); }
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date)).map(d => ({ ...d, pct: Math.round(100 * d.ok / d.n) }));
}
// 채운 칸: 마지막 날부터 거꾸로 70% 이상이 이어진 날 수와 샷 수
function run(D, need) {
  let k = 0, n = 0; for (let i = D.length - 1; i >= 0 && D[i].pct >= GOAL; i--) { k++; n += D[i].n; }
  return { k: Math.min(k, need.k), of: need.k, more: Math.max(0, need.n - n), met: k >= need.k && n >= need.n, last: D.length ? D[D.length - 1] : null };
}
export function gradOf(id, H, ck) {
  const [P, G] = ["prac", "game"].map(m => { const D = daysOf(id, H, ck, m); return { D, r: run(D.filter(d => d.n >= MIN_N), GRAD) }; });
  const mode = P.r.met ? "prac" : G.r.met || G.r.k > P.r.k || (!P.r.last && G.r.last) ? "game" : "prac", { D, r } = mode === "prac" ? P : G;
  const z = D[D.length - 1], lastDate = H.length ? H[H.length - 1].date : null;
  return { ...r, mode, short: z && z.date === lastDate && z.n < MIN_N ? z.n : 0 };
}
// got = 처음 받은 날 {date, key}. saved = 전에 받아 둔 별(기록을 지우거나 채점 기준이 바뀌어도 남김, 단 그 기록을 연습으로 고쳤으면 다시 봄)
export function starOf(id, H, ck, saved = null) {
  const D = daysOf(id, H, ck, "game").filter(d => d.n >= MIN_N); let got = null;
  for (let i = 1; i <= D.length && !got; i++) if (run(D.slice(0, i), STAR).met) got = { date: D[i - 1].date, key: D[i - 1].key };
  if (!got && saved) { const e = H.find(x => x.key === saved.key); if (!e || modeOf(e) === "game") got = saved; }
  return { ...run(D, STAR), got };
}
// 이번에 좋아진 점 한 가지 (새로 이룬 것이 없는 날에도 하나는 보여 줌): 지난번보다 는 항목 → 없으면 오늘 가장 잘 된 항목
export function brightOf(e, prev, ck) {
  const c = ck(e), p = prev ? ck(prev) : {}, ids = ["space", "finish", "knee", "thru", "over", "head", "serve"].filter(id => c[id] && c[id].n >= 3 && c[id].pct != null);
  const up = ids.filter(id => p[id] && p[id].pct != null && /^up/.test(cmpRate({ n: p[id].n, ok: okN(p[id]) }, { n: c[id].n, ok: okN(c[id]) }))).sort((a, b) => (c[b].pct - p[b].pct) - (c[a].pct - p[a].pct))[0];
  if (up) return { id: up, pct: c[up].pct, before: p[up].pct, sure: cmpRate({ n: p[up].n, ok: okN(p[up]) }, { n: c[up].n, ok: okN(c[up]) }) === "up" };
  const top = ids.filter(id => c[id].n >= MIN_N && c[id].pct >= GOAL).sort((a, b) => c[b].pct - c[a].pct)[0];
  return top ? { id: top, pct: c[top].pct, n: c[top].n, ok: okN(c[top]) } : null;
}

// ---------- 주간 리듬 ----------
const dkey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const localDay = (iso) => { const d = new Date(iso); return isNaN(d) ? null : dkey(d); };
export function weekOf(date) { const [y, m, d] = date.split("-").map(Number), t = new Date(y, m - 1, d); t.setDate(t.getDate() - (t.getDay() + 6) % 7); return dkey(t); }  // 그 주 월요일
const addWeek = (w, k) => { const [y, m, d] = w.split("-").map(Number); return dkey(new Date(y, m - 1, d + 7 * k)); };
export const WEEK_GOAL = 3;  // 한 주 훈련 목표(날). 추정
// 저장하는 파일 이름 끝에 붙이는 시각(월일-시분초). 찍은 날만 쓰면 같은 날 만든 영상·이미지가 서로 덮어써짐
export function stamp(d = new Date()) { const p = (n) => String(n).padStart(2, "0"); return `저장${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; }
export function week(H, P, today = dkey(new Date())) {
  const w = weekOf(today), days = new Set(P.filter(p => weekOf(p.date) === w).map(p => p.date));
  const act = new Set([...P.map(p => p.date), ...H.map(e => e.date)].filter(Boolean).map(weekOf));  // 영상은 찍은 날로만 셈 (2026-12-24, 올린 날도 세서 영상 하나로 '2주 연속'이 나오던 것)
  let k = act.has(w) ? w : addWeek(w, -1), streak = 0; while (act.has(k)) { streak++; k = addWeek(k, -1); }
  return { train: days.size, video: H.some(e => weekOf(e.date) === w), streak, on: act.has(w), weeks: [...act].sort() };
}

// ---------- 성취 (기록에서 계산) ----------
// key = 그 성취가 나온 분석 기록 → 결과 화면 '이번에 새로 이룬 것'
export function milestones(H, P, skills, done, labelOf, stars = [], ck = null) {
  const out = [], add = (date, key, icon, t, s = "") => out.push({ date, key, icon, t, s });
  if (H.length) add(H[0].date, H[0].key, "🎬", "첫 영상 분석", "여기서부터 시작이에요");
  let n = 0; const marks = [100, 300, 500, 1000, 2000, 5000];
  for (const e of H) { const b = n; n += e.shots || 0; const m = marks.filter(v => b < v && n >= v).pop(); if (m) add(e.date, e.key, "🎾", `샷 ${m}구 돌파`, "지금까지 분석한 샷"); }
  for (const s of skills) for (const u of s.ups) add(u.date, u.key, ["", "🌱", "🌿", "🎯"][u.k], `${labelOf(s.id)} · ${STAGES[u.k].name}`, u.k === 3 ? `최근 ${u.n}구 성공률 ${u.pct}%, 목표 ${GOAL}%를 넘었어요` : `최근 ${u.n}구 성공률 ${u.pct}%`);
  for (const d of done) add(d.date, d.key || null, "🎓", `${labelOf(d.id)} 졸업`, d.note || "3번 연속 목표 달성");
  for (const s of stars) add(s.date, s.key, "🌟", `${labelOf(s.id)} · 게임 별`, "게임에서도 2번 연속 목표 달성");
  // 항목 최고 기록 (2026-12-26): 10구 이상 판정한 같은 종류·같은 자리 기록끼리, 앞 기록이 2개 이상 있을 때 5%p 넘게 새로 쓴 것. 한 기록에 하나만(가장 크게 넘은 것)
  if (ck) { const T = {}, two = bothModes(comparable(H)); for (const e of comparable(H)) { let w = null; for (const s of skills) { const c = ck(e)[s.id]; if (s.id === "bhSpace" || !c || c.n < STAGE_N || c.pct == null) continue; const k = s.id + kin(e), b = T[k] || (T[k] = { v: 0, n: 0 }), d = c.pct - b.v; if (b.n >= 2 && d >= 5 && (!w || d > w.d)) w = { id: s.id, d, pct: c.pct, v: b.v }; b.v = Math.max(b.v, c.pct); b.n++; } if (w) add(e.date, e.key, "🏅", `${labelOf(w.id)} ${two ? MODES[modeOf(e)] + " " : ""}최고 기록 ${w.pct}%`, `이전 최고 ${w.v}%`); } }
  // 최고 점수: 5구 이상 점수 낸 기록끼리, 앞 기록이 2개 이상 있을 때 3점 넘게 새로 쓴 것
  // 연습은 연습끼리, 게임은 게임끼리, 찍은 자리도 같은 것끼리 (2026-12-26)
  const B = {}, two = bothModes(comparable(H));
  for (const e of comparable(H)) { if (e.avg == null || (e.scored || 0) < MIN_N) continue; const m = modeOf(e), b = B[kin(e)] || (B[kin(e)] = { v: null, n: 0 }); if (b.n >= 2 && e.avg >= b.v + 3) add(e.date, e.key, "⭐", `${two ? MODES[m] + " " : ""}최고 점수 ${e.avg}점`, `이전 최고 ${b.v}점`); b.v = b.v == null ? e.avg : Math.max(b.v, e.avg); b.n++; }
  const pd = [...new Set(P.map(p => p.date))].sort(); for (const m of [3, 10, 30, 50, 100]) if (pd.length >= m) add(pd[m - 1], null, "💪", `훈련 ${m}일째`, "꾸준함이 실력이에요");
  const W = week(H, P).weeks; let run = 0; W.forEach((w, i) => { run = i && addWeek(W[i - 1], 1) === w ? run + 1 : 1; if ([2, 4, 8, 12, 26, 52].includes(run)) add(w, null, "🔥", `${run}주 연속`, "한 주도 쉬지 않았어요"); });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- 오늘의 훈련 ----------
// 과제에 맞는 훈련: 그 과제에서 가장 자주 나온 고칠 점(기록의 bad 수), 없으면 첫 번째
export function drillOf(task, H) {
  const ids = (TASK_FB[task] || { bad: [] }).bad;
  for (const e of [...H].reverse()) { const b = e.bad || {}, r = ids.filter(id => b[id]).sort((x, y) => b[y] - b[x]); if (r.length) return r[0] === "ext" ? "reach" : r[0]; }  // 팔 펴기는 따로 훈련이 없어 타점 훈련으로
  return ids[0] || null;
}
// 훈련 단계: 같은 훈련을 이틀 할 때마다 다음 단계(섀도 → 드롭 피드 → 피딩). 마지막 단계는 계속. 이틀은 추정
export function stepOf(drillId, nSteps, P, today) {
  const n = new Set(P.filter(p => p.id === drillId && p.date !== today).map(p => p.date)).size;
  return Math.min(nSteps - 1, Math.floor(n / 2));
}
// 마지막 분석 뒤 훈련한 날 수 → 3일이면 영상으로 확인할 때
export function sinceVideo(H, P) {
  if (!H.length) return 0;
  const t = H.reduce((a, e) => { const d = localDay(e.saved) || e.date; return d > a ? d : a; }, "");
  return new Set(P.filter(p => p.date >= t).map(p => p.date)).size;
}
