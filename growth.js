// 성장 계산 (2026-12-22, 사용자 요청 '앱 코칭으로 실력이 점차 느는 경험, 발전하며 성취감').
// 새로 재는 것 없음: 기록(tennis-history)에 이미 있는 항목별 성공 수·판정 수와 훈련 기록만 씀. 저장도 안 함(기록에서 매번 다시 계산 → 기록을 지우거나 다시 채점하면 같이 바뀜).
// 원칙: 우연으로 생긴 차이는 '늘었다/줄었다'고 말하지 않음(아래 cmp). 단계는 한 번 오르면 안 내려감(지금 값은 따로 보여 줌).

export const GOAL = 70, MIN_N = 5, STAGE_N = 10;
// 과제(결과 화면 TASKS) → 그 과제의 판정 id. ok = 통과, bad = 고칠 점(= 훈련 id)
export const TASK_FB = {
  elbow: { ok: ["elbow_ok"], bad: ["elbow"], pose: "back" }, bhSpace: { ok: ["space_ok"], bad: ["close", "far"] }, space: { ok: ["space_ok"], bad: ["close", "far"] },
  finish: { ok: ["finish_ok"], bad: ["finish"] }, knee: { ok: ["knee_ok"], bad: ["knee"] }, head: { ok: ["head_ok"], bad: ["head"] },
  serve: { ok: [], bad: ["toss", "reach", "trophy", "sknee", "follow", "ext"] },
};
// 단계: 그 항목 성공률(10구 이상 모아서)이 처음 넘은 가장 높은 곳. 마지막은 졸업. 경계값은 추정.
export const STAGES = [{ name: "시작", min: 0 }, { name: "감 잡기", min: 30 }, { name: "절반 성공", min: 50 }, { name: "목표 도달", min: GOAL }, { name: "몸에 익음", min: 101 }];
export const stageOf = (pct) => { let k = 0; STAGES.forEach((s, i) => { if (pct >= s.min) k = i; }); return k; };

const pctOf = (b) => b.n ? Math.round(100 * b.ok / b.n) : null;
const okN = (c) => c.ok != null && (c.ok || !c.pct) ? c.ok : Math.round((c.pct || 0) * c.n / 100);
// 두 비율의 차이가 우연으로 보기 어려운가: 차이 ≥ 1.28 × 표준오차(약 80% 신뢰). 작은 표본(5구 이하)도 있어 (ok+1)/(n+2)로 오차를 셈
export function cmpRate(a, b) {
  if (!a || !b || !a.n || !b.n) return "none";
  const v = (x) => { const p = (x.ok + 1) / (x.n + 2); return p * (1 - p) / x.n; };
  const d = b.ok / b.n - a.ok / a.n, z = 1.28 * Math.sqrt(v(a) + v(b));
  return a.n < 3 || b.n < 3 || Math.abs(d) < z ? "same" : d > 0 ? "up" : "down";
}
// 평균 점수: 샷 점수 흩어짐(sd, 옛 기록에 없으면 15점으로 봄)으로 같은 방식
export function cmpAvg(a, b) {
  if (!a || !b || a.avg == null || b.avg == null || !a.scored || !b.scored) return "none";
  const s = (x) => (x.sd || 15) ** 2 / x.scored, d = b.avg - a.avg;
  return a.scored < 3 || b.scored < 3 || Math.abs(d) < 1.28 * Math.sqrt(s(a) + s(b)) ? "same" : d > 0 ? "up" : "down";
}
// 채점 기준(rule = 리포트 양식 해시)이 가장 최근에 분석한 기록과 같은 것만 비교. 기준이 바뀌면 앱이 저장된 결과를 다시 채점함(app.js rescore)
export function comparable(H) {
  if (!H.length) return [];
  const last = H.reduce((a, e) => e.saved > a.saved ? e : a);
  return H.filter(e => (e.rule || "") === (last.rule || ""));
}

// 한 항목의 성장. H = 시간순 기록, ck(e) = 항목별 {ok, n, pct}
export function skill(id, H0, ck, graduated = false) {
  const H = comparable(H0), E = H.map(e => ({ e, c: ck(e)[id] })).filter(x => x.c && x.c.n).map(x => ({ e: x.e, n: x.c.n, ok: okN(x.c) }));
  const n = E.reduce((a, x) => a + x.n, 0);
  // 10구가 될 때까지 기록을 모은 묶음마다 단계를 봄 → 오른 순간 = 성취. 5구로 하면 운 좋은 하루로 거의 모든 항목이 '목표 도달'이 됨(12/22 레슨 기록으로 확인)
  const ups = []; let acc = { n: 0, ok: 0 }, stage = -1, base = -1;
  for (const x of E) {
    acc = { n: acc.n + x.n, ok: acc.ok + x.ok };
    if (acc.n < STAGE_N) continue;
    const k = Math.min(3, stageOf(pctOf(acc)));
    if (stage < 0) base = k; else if (k > stage) ups.push({ k, date: x.e.date, key: x.e.key, pct: pctOf(acc) });
    stage = Math.max(stage, k); acc = { n: 0, ok: 0 };
  }
  // 처음 = 앞에서부터, 지금 = 뒤에서부터 10구 이상이 될 때까지 '날' 단위로 모음(겹치지 않게)
  const days = []; for (const x of E) { const d = days[days.length - 1]; if (d && d.date === x.e.date) { d.n += x.n; d.ok += x.ok; d.yaw.push(x.e.yaw); } else days.push({ date: x.e.date, n: x.n, ok: x.ok, yaw: [x.e.yaw] }); }
  const take = (D) => { const r = { n: 0, ok: 0, k: 0, date: null, yaw: [] }; for (const d of D) { if (r.n >= 10) break; r.n += d.n; r.ok += d.ok; r.k++; r.date = r.date || d.date; r.yaw.push(...d.yaw); } return r.n ? { ...r, pct: pctOf(r) } : null; };
  const now = take([...days].reverse()), first = now ? take(days.slice(0, days.length - now.k)) : null;
  const enough = first && first.n >= MIN_N && now.n >= MIN_N;
  const my = (r) => { const y = r.yaw.filter(Number.isFinite); return y.length ? y.reduce((a, b) => a + b, 0) / y.length : null; };
  const angle = enough && id === "elbow" && my(first) != null && my(now) != null && Math.abs(my(first) - my(now)) > 25;  // 팔꿈치 각도는 찍은 방향에 따라 다르게 보임
  if (graduated) stage = 4;
  const nx = stage < 0 ? 9 : stage + 1, below = stage > 0 && stage < 4 && now && now.pct < STAGES[stage].min;  // below = 지금은 최고 단계보다 낮음
  return { id, n, stage, base, ups, below, need: stage < 0 ? STAGE_N - acc.n : 0, first: enough ? first : null, now, cmp: enough ? cmpRate(first, now) : "none", angle, next: nx <= 3 ? { k: nx, pct: STAGES[nx].min, name: STAGES[nx].name } : nx === 4 ? { k: 4, pct: GOAL, name: STAGES[4].name } : null };
}

// ---------- 주간 리듬 ----------
const dkey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const localDay = (iso) => { const d = new Date(iso); return isNaN(d) ? null : dkey(d); };
export function weekOf(date) { const [y, m, d] = date.split("-").map(Number), t = new Date(y, m - 1, d); t.setDate(t.getDate() - (t.getDay() + 6) % 7); return dkey(t); }  // 그 주 월요일
const addWeek = (w, k) => { const [y, m, d] = w.split("-").map(Number); return dkey(new Date(y, m - 1, d + 7 * k)); };
export const WEEK_GOAL = 3;  // 한 주 훈련 목표(날). 추정
export function week(H, P, today = dkey(new Date())) {
  const w = weekOf(today), days = new Set(P.filter(p => weekOf(p.date) === w).map(p => p.date));
  const act = new Set([...P.map(p => p.date), ...H.map(e => e.date), ...H.map(e => localDay(e.saved))].filter(Boolean).map(weekOf));
  let k = act.has(w) ? w : addWeek(w, -1), streak = 0; while (act.has(k)) { streak++; k = addWeek(k, -1); }
  return { train: days.size, video: H.some(e => weekOf(e.date) === w || weekOf(localDay(e.saved) || e.date) === w), streak, on: act.has(w), weeks: [...act].sort() };
}

// ---------- 성취 (기록에서 계산) ----------
// key = 그 성취가 나온 분석 기록 → 결과 화면 '이번에 새로 이룬 것'
export function milestones(H, P, skills, done, labelOf) {
  const out = [], add = (date, key, icon, t, s = "") => out.push({ date, key, icon, t, s });
  if (H.length) add(H[0].date, H[0].key, "🎬", "첫 영상 분석", "여기서부터 시작이에요");
  let n = 0; const marks = [100, 300, 500, 1000, 2000, 5000];
  for (const e of H) { const b = n; n += e.shots || 0; const m = marks.filter(v => b < v && n >= v).pop(); if (m) add(e.date, e.key, "🎾", `샷 ${m}구 돌파`, "지금까지 분석한 샷"); }
  for (const s of skills) for (const u of s.ups) add(u.date, u.key, ["", "🌱", "🌿", "🎯"][u.k], `${labelOf(s.id)} · ${STAGES[u.k].name}`, u.k === 3 ? `성공률 ${u.pct}%, 목표 ${GOAL}%를 처음 넘었어요` : `성공률 ${u.pct}%까지 올라왔어요`);
  for (const d of done) add(d.date, d.key || null, "🎓", `${labelOf(d.id)} 졸업`, "연습한 날 3번 연속 목표 달성");
  // 최고 점수: 5구 이상 점수 낸 기록끼리, 앞 기록이 2개 이상 있을 때 3점 넘게 새로 쓴 것
  let best = null, cnt = 0;
  for (const e of comparable(H)) { if (e.avg == null || (e.scored || 0) < MIN_N) continue; if (cnt >= 2 && e.avg >= best + 3) add(e.date, e.key, "⭐", `최고 점수 ${e.avg}점`, `이전 최고 ${best}점`); best = best == null ? e.avg : Math.max(best, e.avg); cnt++; }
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
