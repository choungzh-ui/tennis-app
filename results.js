// 모바일 결과 화면 · 친구 공유 카드 · 과제 추이 기록 (2026-12-19).
// 점수·판정·피드백·훈련법은 모두 report_template.html의 JS가 계산해서 넘겨 준 요약(summary)을 그대로 보여 준다. 여기서 새로 계산하지 않는다.
import { clocks } from "./flight.js?v=5f4d99a2";
import { GOAL, MIN_N, STAGE_N as STAGE_MIN, MODES, STAGES, TASK_FB, WEEK_GOAL, GRAD, bothModes, brightOf, cmpRate, cmpAvg, comparable, gaps, gradOf, runGap, once, overlap, placeOf, starOf, modeInfo, modeOf, skill, week, milestones, drillOf, stepOf, sinceVideo, stamp } from "./growth.js?v=5f4d99a2";
const $ = (id) => document.getElementById(id);
const esc = (x) => String(x ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const FONT = 'system-ui,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif';

// ---------- 리포트 계산을 보이지 않는 화면에서 돌려 요약 받기 ----------
// srcdoc(같은 출처)로 열어 blob 주소를 막는 브라우저도 피함. 오류는 그대로 알려 줌.
// 오늘의 베스트 (2027-01-01): 점수가 가장 높은 샷. 친 뒤의 스윙을 못 잰 정면 포핸드·양손 백핸드는 어색한 샷이어도 점수가 높을 수 있어 다른 샷이 없을 때만
const bestShot = (L) => { const blind = (x) => !x.m.spHold && (x.kind === "포핸드" && x.m.thru == null || x.kind === "양손 백핸드" && x.m.over == null) ? 1 : 0; return L.filter(x => x.score != null).sort((a, b) => blind(a) - blind(b) || b.score - a.score || (b.m.air ? b.m.air.kmh : 0) - (a.m.air ? a.m.air.kmh : 0))[0]; };
export function reportSummary(html, timeout = 30000) {
  return new Promise((res, rej) => {
    const f = document.createElement("iframe");
    f.setAttribute("aria-hidden", "true"); f.tabIndex = -1;
    f.style.cssText = "position:fixed;left:-9999px;top:0;width:400px;height:300px;border:0;opacity:0;pointer-events:none";
    let sum = null;
    const done = (fn, v) => { clearTimeout(to); window.removeEventListener("message", on); f.remove(); fn(v); };
    const on = (e) => {
      if (e.source !== f.contentWindow || !e.data) return;
      if (e.data.type === "summary") sum = e.data.data;
      else if (e.data.type === "report-ready") sum ? done(res, sum) : done(rej, new Error("리포트 요약이 비었어요"));
      else if (e.data.type === "report-error") done(rej, new Error("리포트 계산 오류: " + e.data.msg));
    };
    window.addEventListener("message", on);
    const to = setTimeout(() => done(rej, new Error("리포트 계산이 너무 오래 걸려요")), timeout);
    document.body.appendChild(f);
    f.srcdoc = html;
  });
}

// ---------- 날짜 ----------
// 영상 날짜 (기록·성장 그래프 순서): 파일 이름의 YYYYMMDD(갤럭시·아이폰 카메라 이름 = 찍은 날) > 영상 안 촬영 시각(mvhd, 2026-12-20 추가) > 파일 수정일.
// 나중에 올려도 찍은 날 순서로 정리됨. 메신저로 받은 영상은 촬영 시각이 지워진 경우가 많아 받은 날이 될 수 있음.
export function videoDate(name, lastModified, created = null) {
  const m = /(20\d{2})(\d{2})(\d{2})/.exec(name || "");
  if (m && +m[2] >= 1 && +m[2] <= 12 && +m[3] >= 1 && +m[3] <= 31) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = created ? new Date(created) : lastModified ? new Date(lastModified) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const md = (d) => d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "";
const today = () => videoDate("", Date.now());

// ---------- 기록 저장 (이 폰 localStorage) ----------
const H_KEY = "tennis-history", P_KEY = "tennis-practice";
const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch (e) { return []; } };
const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { console.warn("저장 실패", k, e); window.dispatchEvent(new CustomEvent("tennis-nostore")); } };  // 저장 공간이 모자라면 app.js가 알림
export const loadHistory = () => load(H_KEY).sort((a, b) => a.date.localeCompare(b.date) || a.saved.localeCompare(b.saved));
const growHistory = () => once(loadHistory());  // 성장·졸업·비교에 쓰는 기록: 같은 영상이 든 기록은 하나만 (growth.js once)
// 영상 이름표가 없는 옛 기록에 채워 넣음 (저장된 결과 묶음 clipKeys에서). m = 기록 key → 이름표 목록
export function fillClipKeys(m) { const H = load(H_KEY); let n = 0; for (const e of H) if (!e.cks && (m.get(e.key) || []).length) { e.cks = m.get(e.key); n++; } if (n) store(H_KEY, H); return n; }
const median = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y), h = b.length >> 1; return !b.length ? null : b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };

export function makeEntry(sess) {
  const S = sess.summary, old = load(H_KEY).find(x => x.key === sess.key), sc = S.shots.map(x => x.score).filter(v => v != null), mean = sc.reduce((a, b) => a + b, 0) / (sc.length || 1);
  // 연습·게임: 사용자가 고른 것 > 같은 영상의 다른 랠리 묶음에서 고른 것 > 이번에 영상을 다 보고 안 것 > 전에 저장한 것. 없으면 볼 때마다 짐작(growth.js modeInfo)
  const st = stemOf(sess.key), told = old && old.modeBy === "user" ? old : st && load(H_KEY).find(x => x.modeBy === "user" && stemOf(x.key) === st), md0 = told || (sess.mode ? sess : old) || {};
  const bad = {}; for (const x of S.shots) for (const f of x.fb) if (f.type === "r") bad[f.id] = (bad[f.id] || 0) + 1;
  return {
    // saved = 처음 분석한 때(결과를 다시 열거나 다시 채점해도 순서가 안 바뀌게). rule = 채점 기준(리포트 양식), sd = 샷 점수 흩어짐, bad = 고칠 점 수, pics = 항목별 못 한·잘한 장면
    key: sess.key, date: sess.date, saved: old ? old.saved : new Date().toISOString(), rule: sess.rule || "", sd: sc.length > 2 ? +Math.sqrt(sc.reduce((a, b) => a + (b - mean) ** 2, 0) / (sc.length - 1)).toFixed(1) : null, bad, pics: picsOf(sess), title: sess.title, clips: S.nClips, shots: S.nShots, scored: S.nScored,
    avg: S.avg, grade: S.grade, air: (S.air || []).reduce((a, k) => a + k.n, 0),  // air = 친 공을 계산한 샷 수
    bh: { pct: S.bhSpacing.pct, n: S.bhSpacing.n, ok: S.bhSpacing.ok, total: S.bhSpacing.total },
    sp: { pct: S.spacing.pct, n: S.spacing.n },
    top: S.top.map(x => ({ id: x.id, title: x.title, avg: x.avg })),
    goods: S.goods.slice(0, 3).map(g => g.t[0]), bads: S.bads.slice(0, 3).map(b => b.t[0]),
    yaw: median(S.yaw),
    ...(MODES[md0.mode] ? { mode: md0.mode, modeBy: md0.modeBy || "video" } : {}),
    cks: (() => { const k = sess.items.map(x => x.ck).filter(Boolean); return k.length ? k : (old && old.cks) || []; })(),  // 어느 영상(랠리)이 들었는지 → 같은 영상을 두 번 세지 않게
    pro: S.pro || (old && old.pro) || [],  // 선수와 비교 (기록 탭)
    ck: checksOf(S), lost: S.lost || null,  // lost = 과제 항목마다 잃은 점수의 합 (첫 과제 고르기)
  };
}

// 경기 통째로 분석한 기록의 원본 영상 이름 (같은 영상의 랠리를 나눠 분석하면 기록이 여러 개)
const stemOf = (key) => { const m = /^match:(.*?)(?::v2|:t)?:[\d,]*$/.exec(key || ""); return m ? m[1] : null; };
// 연습·게임 바꾸기: 그 기록과, 같은 원본에서 나온 기록 모두
function setMode(key, mode) {
  const st = stemOf(key), H0 = growHistory(), s0 = stars0();
  store(H_KEY, load(H_KEY).map(e => e.key === key || (st && stemOf(e.key) === st) ? { ...e, mode, modeBy: "user" } : e));
  // 지금 기록으로 받은 별은 바꾼 구분으로 다시 셈(잘못 누른 것을 되돌려도 별이 남지 않게). 기록이 지워져 남겨 둔 별은 그대로
  store(S_KEY, Object.fromEntries(Object.entries(s0).filter(([id]) => !starOf(id, H0, ckOf).got))); saveStars();
}
const modeBtns = (key, cur) => `<span class="seg" role="group" aria-label="연습인지 게임인지">${Object.entries(MODES).map(([m, t]) => `<button type="button" data-mode="${m}" data-key="${esc(key)}" aria-pressed="${m === cur}"${m === cur ? ' class="on"' : ""}>${t}</button>`).join("")}</span>`;

// 항목마다 가장 못 한 장면·가장 잘한 장면 하나씩 (기록 탭 '그때와 지금'용). 사진은 저장하지 않고 어느 영상의 몇 번째 샷인지만
function picsOf(sess) {
  const out = {};
  for (const [id, m] of Object.entries(TASK_FB)) {
    if (!m.ok.length) continue;
    const X = sess.summary.shots.filter(x => (id !== "bhSpace" || /백핸드/.test(x.kind)) && sess.items[x.ci] && sess.items[x.ci].ck);
    const ref = (x) => x && { ck: sess.items[x.ci].ck, i: x.i, kind: x.kind };
    const b = X.filter(x => x.fb.some(f => m.bad.includes(f.id))).sort((p, q) => Math.max(...q.fb.filter(f => m.bad.includes(f.id)).map(f => f.lv)) - Math.max(...p.fb.filter(f => m.bad.includes(f.id)).map(f => f.lv)))[0];
    const g = X.filter(x => x.fb.some(f => m.ok.includes(f.id))).sort((p, q) => (q.score || 0) - (p.score || 0))[0];
    if (b || g) out[id] = { b: ref(b), g: ref(g) };
  }
  return out;
}

// ---------- 과제와 졸업 (2026-12-19, 사용자 요청) ----------
// 과제 = 지금 집중해서 고치는 1~2가지. 연습한 날 3번(그 과제를 5구 이상 판정한 날만) 연속 70% 이상 + 합쳐 25구면 '졸업' → 다음 과제를 추천. 게임에서도 되면 '게임 별'(졸업을 막지 않는 보너스, growth.js starOf).
// 다음 과제 = 아직 안 해 본 항목 중 이번 영상 달성률이 가장 낮은 것. 직접 고를 수도 있음. 저장 = localStorage `tennis-tasks`.
// 처음 쓰는 사람(저장된 과제·기록 없음)은 과제 없이 시작 → 분석 결과로 점수를 많이 잃는 1~2개를 과제로 정함 (firstTasks).
// 기록은 있는데 과제를 저장한 적 없는 사람(이전 버전 사용자)은 거리(포·백)로 시작.
// 리포트의 '과제 미달' 등급은 앱이 넘긴 현재 과제(RAW.tasks)로 매김. 우선순위 동점 순서(PRIORITY)는 그대로.
const T_KEY = "tennis-tasks", GRAD_N = GRAD.k, GRAD_SUM = GRAD.n;
export const TASKS = {
  bhSpace: { label: "백핸드 공과 몸 사이 거리", unit: "백핸드", okTxt: "알맞은 거리", desc: "백핸드에서 공과 몸 사이 거리가 알맞은 샷이 70% 이상" },
  finish: { label: "어깨 위까지 끝까지 휘두르기", unit: "그라운드 샷", okTxt: "어깨 위까지 마무리", desc: "공을 친 뒤 라켓이 어깨 위까지 올라간 샷이 70% 이상" },
  knee: { label: "공 높이에 맞게 무릎 굽히기", unit: "그라운드 샷", okTxt: "공 높이에 맞게 굽힘", desc: "낮은 공은 깊이, 허리 높이 공은 살짝 무릎을 굽힌 샷이 70% 이상 (가슴 높이로 온 공은 빼고 세요)" },
  space: { label: "공과 몸 사이 거리 (포·백)", unit: "그라운드 샷", okTxt: "알맞은 거리", desc: "포핸드·백핸드에서 공과 몸 사이 거리가 알맞은 샷이 70% 이상" },
  thru: { label: "포핸드 공 쪽으로 길게 뻗기", unit: "포핸드", okTxt: "길게 뻗음", desc: "맞힌 뒤 라켓 손이 공 쪽으로 길게 나간 포핸드가 70% 이상" },  // 아래 over와 함께 2027-01-01
  over: { label: "양손 백핸드 어깨 너머로 넘기기", unit: "양손 백핸드", okTxt: "어깨 너머까지 넘김", desc: "맞힌 뒤 두 손이 반대쪽 어깨 너머까지 간 양손 백핸드가 70% 이상" },
  head: { label: "치는 순간 머리 고정", unit: "그라운드 샷", okTxt: "머리를 고정", desc: "공을 친 뒤 0.2초 동안 머리가 거의 안 움직인 샷이 70% 이상 · 큐 \"맞는 자리를 끝까지 본다\"" },
  serve: { label: "서브 기본 자세", unit: "서브", okTxt: "고칠 점 없음", desc: "토스 팔·트로피 자세·무릎·타점 높이·팔 펴짐·마무리에서 고칠 점이 없는 서브가 70% 이상" },
};
// 팔꿈치 과제 끝냄 (2026-12-23): 각도로는 테이크백 크기를 알 수 없어(리포트 elbow2d 참고 숫자 설명) 채점을 그만둠. 지금 과제였으면 졸업으로 남기고 다음 과제로.
const RETIRED = { elbow: { label: "포핸드 컴팩트 테이크백", note: "프로 선수도 굽히거나 펴서 치기 때문에 이제 채점하지 않아요" } };
const NO = ["①", "②"];

// ---------- 실력 단계별 코칭 순서 (2026-12-20, 사용자 요청 '실력 수준에 따라 집중할 코칭을 나눠 차례대로 하나씩') ----------
// 설정의 '테니스 시작한 달'로 구력 → 단계. 단계를 정하면 과제는 한 번에 1개, 아래 순서대로(졸업하면 다음 것).
// 순서 근거(코칭 관례, 추정): 공까지 거리(발)가 모든 스윙의 바탕 → 스윙 마무리 → 하체(낮은 자세) → 움직이며 치기(백핸드 이동).
// 중급(머리 고정·서브)은 2026-12-20 사용자 요청('상급 코칭도 추가')으로 자동 채점 과제가 됨(기준은 추정, 검증 전).
// 단계 다시 나눔 (2026-12-20 밤, 사용자 '스플릿 스텝은 상급 전에 연습해야 하지 않나?'): 기초 동작은 앞 단계로, 세기·구질은 뒤로(코칭 관례, 추정).
//  스플릿 스텝 상급 → 초급(움직이며 치기의 바탕), 서브 기본 자세 중급 → 초급(경기마다 필요, 버릇이 굳기 전에), 몸통 회전과 체중 이동 상급 → 중급. 상급 = 래깅·서브 구질.
//  2027-01-01: 길게 뻗기(포핸드)는 입문 끝에, 어깨 너머로 넘기기(양손 백핸드)는 초급에 넣음(순서는 추정).
// 🔒 항목 = 아직 자동으로 못 재는 것: 코칭 내용(큐·이유·훈련·스스로 확인하는 법)만 보여 주고 과제로는 안 씀. '앱:' = 못 재는 이유·필요한 것.
const G = (name, cue, why, drill, self, app) => ({ name, cue, why, drill, self, app });
export const LEVELS = [
  { name: "입문", from: 0, desc: "시작 ~ 6개월: 공까지 거리·끝까지 휘두르기·길게 뻗기", steps: ["space", "finish", "thru"] },
  { name: "초급", from: 6, desc: "6개월 ~ 2년: 낮은 자세·백핸드 마무리·발(스플릿 스텝, 움직이며 치기)·서브 기본", steps: ["knee", "over", "bhSpace", "serve"],
    soon: [G("스플릿 스텝", "상대가 치는 순간 살짝 점프", "두 발로 가볍게 착지하면서 공 방향을 보면 첫발이 0.2초쯤 빨라져요. 좌우로 뛰어가야 하는 공을 따라가려면 첫발이 빨라야 해서, 움직이며 치기(백핸드 거리)보다 먼저 익혀요.",
        ["제자리에서 '탁' 소리에 맞춰 스플릿 → 좌우로 한 발 10회 × 3세트", "랠리 중 상대 타구음과 내 착지를 맞추기 20번"],
        "영상에서 상대가 공을 칠 때 내 두 발이 막 땅에 닿고 있으면 성공", "상대 타구 시각(소리)과 내 발목 높이로 잴 수 있을지 검토 중이에요.")] },
  { name: "중급", from: 24, desc: "2년 ~ 5년: 시선·타점·몸통으로 치기", steps: ["head"],
    soon: [G("몸 앞에서 맞히기", "공은 앞발보다 앞에서", "몸 옆이나 뒤에서 맞으면 팔로만 밀게 되고 공이 짧아져요. 앞에서 맞히면 체중이 공에 실려요.",
      ["벽 앞에 앞발을 두고, 라켓면이 앞발보다 30cm 앞에서 공에 닿는 자세로 멈춤 섀도 10회", "볼 머신·피드 공으로 '앞에서 맞혔다'고 느낀 공만 세며 10개 × 3세트"],
      "옆(코트 옆, 진행 방향과 직각)에서 찍은 영상에서 공 맞는 순간 라켓이 앞발보다 앞에 있으면 성공", "정측면 영상에서만 잴 수 있어요. 정측면 영상으로 기준을 확인하면 과제로 바뀌어요."),
      G("몸통 회전과 체중 이동", "등이 보이게 돌리고, 뒷발에서 앞발로", "어깨를 충분히 돌려 감았다가 풀면서 체중을 앞으로 옮기면 팔 힘 없이도 공이 깊게 가요.",
        ["라켓 없이 양손을 모아 어깨를 90° 돌렸다 풀기 15회", "뒷발에 체중을 싣고 치면서 앞발로 옮겨 서는 섀도 10회", "랠리에서 친 뒤 뒷발 뒤꿈치가 들리는지 확인 10구"],
        "뒤에서 찍은 영상에서 준비 때 등이 보이고, 친 뒤 뒷발 뒤꿈치가 들려 있으면 성공", "어깨 회전은 3D 자세가 정확해야 해서 아직 못 재요.")] },
  { name: "상급", from: 60, desc: "5년 이상: 라켓 스피드(래깅)·서브 구질", steps: [],
    soon: [
      G("래깅 (손잡이 끝이 공을 향하게)", "손이 먼저, 라켓 머리는 나중에", "손목과 팔을 늦게 풀면 라켓 머리 속도가 빨라지고 회전이 많이 걸려요. 상급자 포핸드의 힘은 대부분 여기서 나와요.",
        ["손잡이 끝(버트캡)이 공 쪽을 가리키는 순간에서 멈춤 섀도 10회", "느린 피드 공으로 '손 먼저' 큐만 생각하고 20개", "랠리에서 회전이 많이 걸린 공 10개 세기"],
        "옆에서 찍은 영상에서 공 맞기 직전 손잡이 끝이 공 쪽, 라켓 머리는 뒤에 남아 있으면 성공", "라켓 찾기는 시험해 봤어요(95% 찾음). 공 위치 오류에 민감해서 판정 기준을 확인 중이에요."),
      G("서브 구질 (킥·슬라이스)", "토스 위치로 구질을 바꾼다", "플랫 서브만으로는 상급자를 상대하기 어려워요. 회전 서브는 안정적으로 들어가고 바운드 뒤 튀어 올라요.",
        ["킥: 토스를 머리 위 살짝 뒤, 라켓을 아래에서 위로 쓸어 올리기 10개 × 3", "슬라이스: 토스를 오른쪽 앞, 공의 오른쪽 옆을 깎기 10개 × 3", "두 번째 서브를 킥으로 10개 중 7개 넣기"],
        "두 번째 서브가 10개 중 7개 이상 들어가고, 바운드 뒤 높게 튀면 성공", "공 회전은 60fps 영상으로 보이지 않아 못 재요. 서브 자세(토스·트로피 등)는 초급 '서브 기본 자세'에서 재요."),
    ] },
];
const ROAD = LEVELS.flatMap(l => l.steps);
export function profile() { try { return JSON.parse(localStorage.getItem("tennis-app-settings") || "{}"); } catch (e) { return {}; } }
// 단계 = 설정에서 직접 고른 단계(p.level 0~3) > 구력으로 자동. 구력과 실력이 다를 수 있어 직접 고를 수 있게 함
export function levelInfo(p = profile()) {
  const hasStart = p.start && /^\d{4}-\d{2}$/.test(p.start), pick = Number.isInteger(p.level) && LEVELS[p.level];
  if (!hasStart && !pick) return null;
  let months = null;
  if (hasStart) { const [y, m] = p.start.split("-").map(Number), now = new Date(); months = Math.max(0, (now.getFullYear() - y) * 12 + now.getMonth() + 1 - m); }
  let li = 0; if (pick) li = p.level; else LEVELS.forEach((l, i) => { if (months >= l.from) li = i; });
  return { months, li, picked: !!pick, level: LEVELS[li], startAt: ROAD.indexOf(LEVELS.slice(li).flatMap(l => l.steps)[0] ?? ROAD[ROAD.length - 1]) };
}
// 로드맵 다음 과제: 내 단계 첫 항목부터, 졸업했거나 최근 3번 연속 70% 이상인 것은 건너뜀. 다 끝나면 앞 단계까지 다시 보고, 그래도 없으면 null
function nextRoad(st, H = growHistory(), skip = []) {
  const L = levelInfo(); if (!L) return null;
  const ok = (id) => !skip.includes(id) && !st.done.some(d => d.id === id) && !isGrad(id, H);
  return ROAD.slice(L.startAt).find(ok) || ROAD.slice(0, L.startAt).find(ok) || null;
}
// 설정에서 시작한 달을 정하면 바로 로드맵 과제 1개로 바꿈
export function applyRoadmap() {
  const st = taskState(), nx = nextRoad(st);
  if (!nx) return null;
  setTaskState({ cur: [nx], done: st.done, road: true }); renderHomeTasks();
  return nx;
}
const roadOn = () => !!levelInfo() && taskState().road;
// 앱을 열 때 한 번만 봄: 분석하면 기록이 먼저 저장되므로 나중에 보면 처음 쓰는 사람도 기록이 있는 것처럼 보임
const OLD_USER = (() => { try { return !localStorage.getItem("tennis-tasks") && JSON.parse(localStorage.getItem("tennis-history") || "[]").length > 0; } catch (e) { return false; } })();
export function taskState() {
  try { const s = JSON.parse(localStorage.getItem(T_KEY) || "null"); if (s && Array.isArray(s.cur)) { const st = { cur: s.cur.filter(id => TASKS[id]), done: s.done || [], road: !!s.road, keep: s.keep || [], ...(s.trial ? { trial: s.trial } : {}) }; return s.cur.some(id => RETIRED[id]) ? retire(st, s.cur) : st; } } catch (e) {}
  if (OLD_USER) { const s = { cur: ["space"], done: [] }; setTaskState(s); return s; }  // 이전 버전 사용자
  return { cur: [], done: [] };  // 처음 쓰는 사람: 첫 분석 뒤 정함
}
// 끝낸 과제가 지금 과제면: 졸업으로 옮기고 다음 과제(내 단계 순서, 없으면 거리 → 피니시 → 무릎 …)로
function retire(st, old) {
  for (const id of old.filter(id => RETIRED[id])) st.done = st.done.filter(d => d.id !== id).concat([{ id, date: today(), key: "-", auto: true, note: RETIRED[id].note }]);
  const H = growHistory(), nx = (st.road && nextRoad(st, H, st.cur)) || ["space", "finish", "knee", ...ROAD].find(id => !st.cur.includes(id) && !st.done.some(d => d.id === id) && !isGrad(id, H));
  if (nx) st.cur = nx === "space" ? ["space", ...st.cur.filter(id => id !== "bhSpace")] : [nx, ...st.cur];  // 거리(포·백)에 백핸드 거리가 들어 있음
  setTaskState(st); return st;
}
export const curTasks = () => taskState().cur;
// 첫 과제 (2026-12-24 바꿈): 지금까지의 기록을 합쳐, 목표 미만인 항목 중 점수를 가장 많이 잃는 순으로 1~2개. 포·백이 FIRST_N구 모일 때까지는 임시(trial)라 분석할 때마다 다시 고름.
//  이유: 샷 3구로 고르면 46%가 점수를 훨씬 덜 잃는 항목을 골랐고(랠리 354개), 15구를 모으면 15%. 한 번 정하면 졸업할 때까지 안 바뀌던 것도 문제였음.
const FIRST_N = 15;
function firstTasks(H) {
  if (levelInfo()) { const nx = nextRoad({ cur: [], done: [] }); if (nx) return { ids: [nx], n: null }; }  // 단계를 정했으면 로드맵 첫 과제 1개
  const R = comparable(H).filter(e => e.lost && e.lost.n), n = R.reduce((a, e) => a + e.lost.n, 0);
  const all = ["space", "finish", "knee", "thru", "over"].map(id => { const c = R.map(e => ckOf(e)[id]), k = c.reduce((a, x) => a + x.n, 0); return { id, lost: R.reduce((a, e) => a + (e.lost[id] || 0), 0), n: k, pct: k ? 100 * c.reduce((a, x) => a + okOf(x), 0) / k : null }; }).filter(x => x.n);
  const bad = all.filter(x => x.lost > 0).sort((p, q) => q.lost - p.lost), low = bad.filter(x => x.pct < GOAL);
  const pick = low.length ? low.slice(0, 2) : bad.length ? bad.slice(0, 1) : all.filter(x => x.n >= 3).sort((p, q) => p.pct - q.pct).slice(0, 1);
  return { ids: pick.map(x => x.id), n };
}
// 과제로 권할 것 (2027-01-01): 최근 30구쯤에서 지금 과제들보다 점수를 1.5배 넘게 잃는 항목 하나. 과제를 몰래 바꾸지 않고 물어보기만 함(1.5배·15구는 추정)
function betterTask(st, H) {
  if (!st.cur.length || st.trial) return null;
  const R = []; let n = 0; for (const e of [...comparable(H)].reverse()) { if (!e.lost || !e.lost.n) continue; R.push(e); n += e.lost.n; if (n >= 30) break; }
  if (n < FIRST_N) return null;
  const lost = (id) => R.reduce((a, e) => a + (e.lost[id === "bhSpace" ? "space" : id] || 0), 0) / n, top = Math.max(...st.cur.map(lost));
  const best = ["space", "finish", "knee", "thru", "over"].filter(id => !st.cur.includes(id) && !(id === "space" && st.cur.includes("bhSpace")) && !isDone(id, st)).map(id => { const c = R.map(e => ckOf(e)[id]), k = c.reduce((a, x) => a + x.n, 0); return { id, lost: lost(id), n: k, pct: k ? Math.round(100 * c.reduce((a, x) => a + okOf(x), 0) / k) : null }; })
    .filter(x => x.n >= 5 && x.pct < GOAL && x.lost >= 1 && x.lost > 1.5 * top).sort((a, b) => b.lost - a.lost)[0];
  if (!best) return null;
  const keep = st.cur.length > 1 ? [...st.cur].sort((a, b) => lost(b) - lost(a))[0] : st.cur[0];  // 두 개면 점수를 덜 잃는 쪽을 뺌
  return { ...best, cur: [best.id, keep], out: st.cur.find(id => id !== keep) || null };
}
// ---------- 성장 (2026-12-22, 사용자 '코칭으로 실력이 점차 느는 경험, 성취감'): 계산은 growth.js, 여기는 그리기 ----------
const isDone = (id, st = taskState()) => st.done.some(d => d.id === id);
const skillOf = (id, H = growHistory()) => skill(id, H, ckOf, isDone(id));
const allSkills = (H = growHistory()) => Object.keys(TASKS).map(id => skillOf(id, H)).filter(s => s.n);
const labelOf = (id) => (TASKS[id] || RETIRED[id] || {}).label || id;
// 졸업 기록에는 어느 분석에서 졸업했는지(key)가 없던 때가 있음 → 그날 마지막 기록으로
// 졸업·별을 받은 기록이 겹쳐서 빠졌으면 그 영상이 든 남은 기록으로
const liveKey = (key, H) => { if (!key || H.some(e => e.key === key)) return key; const a = loadHistory().find(e => e.key === key), b = a && H.find(e => overlap(a, e) > 0.5); return b ? b.key : key; };
const doneKeys = (H) => taskState().done.map(d => ({ ...d, key: liveKey(d.key, H) || (H.filter(e => e.date === d.date).pop() || {}).key }));
export const achievements = (H = growHistory()) => milestones(H, practice(), allSkills(H), doneKeys(H), labelOf, Object.entries(starsNow(H)).map(([id, s]) => [id, s.got ? { ...s, got: { ...s.got, key: liveKey(s.got.key, H) } } : s]).filter(([id, s]) => s.got && (id !== "bhSpace" || taskState().cur.includes(id) || isDone(id)) && H.some(e => e.key === s.got.key || e.date > s.got.date)).map(([id, s]) => ({ id, ...s.got })), ckOf);
// 단계 막대 5칸 + 지금 % + 다음 단계
function stageBar(s) {
  const k = Math.max(0, s.stage);
  return `<div class="stage" role="img" aria-label="${s.stage < 0 ? "아직 단계를 정할 샷이 부족해요" : `단계 ${k + 1}/5 ${STAGES[k].name}`}">${STAGES.map((x, i) => `<i class="${s.stage >= 0 && i <= k ? "on" : ""}${s.stage >= 0 && i === k ? " me" : ""}"><em>${x.name}</em></i>`).join("")}</div>`;
}
// 연습과 게임이 다 있으면 둘 다: '연습 66% · 게임 44%'
const nowTwo = (s) => s.both ? Object.keys(MODES).map(m => `${MODES[m]} ${s.by[m].now.pct}%`).join(" · ") : `${s.now.pct}%`;
const nowTxt = (s) => s.now ? `<b>지금 ${nowTwo(s)}</b>${s.need > 0 ? ` · ${s.need}구 더 모이면 단계가 정해져요` : s.below ? ` · 최고 단계 ${STAGES[s.stage].name}. 다시 ${STAGES[s.stage].min}%로 올려 봐요` : s.next ? ` · 다음 단계 ${s.next.name}${s.next.k === 4 ? "" : s.next.need ? ` (${s.next.need}구 더 모이면 확인)` : `은 ${s.next.pct}%부터`}` : ""}` : "";
function growTxt(s0, short = false, m = s0.mode) {  // m = 연습·게임 중 어느 쪽
  const s = s0.by[m], w = s0.both ? MODES[m] + " " : "";
  if (s.cmp === "none") return `<span class="gr">${w}${s.firstNeed}구 더 모이면 처음과 비교해 드려요</span>`;
  const t = `${w}처음 ${s.first.pct}% → 지금 ${s.now.pct}%`;
  return s.cmp === "up" ? `<span class="gr up">▲ ${t} · 확실히 늘었어요</span>` : s.cmp === "down" ? `<span class="gr down">▼ ${t} · 요즘 잠깐 흔들려요. 훈련 1단계로 돌아가 봐요</span>` : s.cmp === "up?" ? `<span class="gr up">↗ ${t} · 늘고 있는 것 같아요</span>` : s.cmp === "down?" ? `<span class="gr">↘ ${t} · 조금 내려간 것 같아요</span>` : `<span class="gr">${t} · 아직 비슷해요${short ? "" : ". 샷이 더 모이면 분명해져요"}</span>`;
}
const D_KEY = "tennis-drills", B_KEY = "tennis-basis";
const drills = () => { try { return JSON.parse(localStorage.getItem(D_KEY) || "{}"); } catch (e) { return {}; } };
export const saveDrills = (d, basis) => { if (d) store(D_KEY, d); if (basis) store(B_KEY, basis); };  // basis = 평가 기준의 근거 (기록 탭 '선수와 비교')
// 집중할 것 하나: 그 분석에서 과제가 목표 미만이면 그 과제의 훈련, 넘었으면 점수를 가장 많이 잃는 것. 결과 화면 '고칠 1가지'와 홈 '오늘의 훈련'이 같이 씀
export function focusOf(e, cur) {
  const ck = ckOf(e), task = cur.find(id => ck[id].pct != null && ck[id].pct < GOAL);
  const tp = e.top.find(x => !RETIRED[x.id]);  // 옛 기록에는 끝낸 훈련이 1순위일 수 있음
  return task ? { task, id: drillOf(task, [e]) } : { task: null, id: tp ? tp.id : cur.length ? drillOf(cur[0], [e]) : null };
}
// 이번 훈련 단계. 그 과제가 확실히 떨어졌으면(cmp down) 1단계로 — 화면의 '1단계로 돌아가 봐요'와 같게
const stepNow = (id, nSteps, task, H) => task && skillOf(task, H).cmp === "down" ? 0 : stepOf(id, nSteps, practice(), today());
// 연습에서는 이미 되는데(70% 이상) 게임에서 확실히 떨어지는 과제 → 섀도 스윙 대신 게임처럼 연습 (2027-01-01).
//  이유: 포핸드 뻗기는 자리·공·준비가 같아도 게임에서만 짧았음(CLAUDE.md). 게임처럼 하면 나아진다는 것은 추정
function gameStep(task, H, id) {
  task = task || (TASKS[id] ? id : ["close", "far"].includes(id) ? "space" : null); if (!task) return null;  // 과제가 아니어도 훈련으로 나온 항목이면 같이 봄
  const s = skillOf(task, H), g = s.both ? gaps([s])[0] : null;
  return g && g.prac.pct >= GOAL ? ["게임처럼 연습하기", [`연습 ${g.prac.pct}%, 게임 ${g.game.pct}%예요. 동작은 되니까 이제 점수를 세면서 해 봐요.`, "상대와 10점 먼저 내기로 랠리해요.", "이기는 것보다 이것 하나만 떠올려요. 한 점이 끝날 때마다 됐는지 스스로 말해 봐요."]] : null;
}
// 오늘의 훈련: 집중할 훈련의 이번 단계 하나만
function todayDrill(H = growHistory()) {
  const st = taskState(); if (!st.cur.length || !H.length) return null;
  const { id, task } = focusOf(H[H.length - 1], st.cur), d = drills()[id]; if (!d) return null;
  const k = stepNow(id, d.steps.length, task, H), gs = gameStep(task, H, id);
  return { id, ...d, k, step: gs || d.steps[k] };
}
// 홈 화면: 지금 연습 과제(단계·성장) + 오늘의 훈련 + 이번 주
export function renderHomeTasks() {
  const box = $("homeGoals"); if (!box) return;
  const st = taskState(), cur = st.cur;
  const H = growHistory(); saveStars(H); const last = st.done.length ? st.done[st.done.length - 1] : null;
  const goal = (id, k) => { const s = skillOf(id, H);
    return `<div class="goal"><div class="no">${k + 1}</div><div class="grow"><b>${esc(TASKS[id].label)}</b>${s.n ? `${k ? "" : stageBar(s)}<small class="gp">${nowTxt(s)}</small>${/up|down$/.test(s.cmp || "") ? `<small>${growTxt(s, true)}</small>` : ""}` : `<small>${esc(TASKS[id].desc)}</small>`}${gradRow(id, H)}${starRow(id, H)}</div></div>`; };
  const more = st.done.map(d => d.id).filter(id => TASKS[id] && !cur.includes(id) && !hasStar(id, H)).slice(-1)[0];  // 졸업했지만 게임 별이 없는 과제(가장 최근 하나)
  box.innerHTML = (last && last.auto && H.length && last.date >= H[H.length - 1].date ? `<p class="hint" style="margin:0 0 6px">🎓 ${esc(labelOf(last.id))} 졸업! 다음 과제로 바꿨어요.${last.note ? " " + esc(last.note) + "." : ""}</p>` : "")
    + (cur.length ? cur.map(goal).join("") + (st.trial ? `<p class="hint" style="margin:6px 0 0">아직 ${st.trial}구만 보고 고른 과제예요. ${FIRST_N}구가 모이면 확실히 정해져요.</p>` : "")
    : `<p class="hint" style="margin:0">아직 과제가 없어요. 첫 영상을 분석하면 가장 먼저 고칠 ${levelInfo() ? "1가지" : "1~2가지"}를 연습 과제로 정해 드려요.</p>`) + (more ? `<div class="morestar"><small>졸업한 과제 · ${esc(TASKS[more].label)}</small>${starRow(more, H)}</div>` : "") + roadHTML(st);
  renderToday(H);
}
function renderToday(H) {
  const el = $("homeToday"); if (!el) return;
  const P = practice(), d = todayDrill(H), w = week(H, P);
  el.hidden = !H.length; if (!H.length) return;
  const did = d && didToday(d.id), since = sinceVideo(H, P), ready = since >= WEEK_GOAL;
  const say = ready ? `마지막 영상 뒤 훈련을 ${since}일 했어요. <b>이제 영상으로 얼마나 늘었는지 확인해요.</b>` : did ? `오늘 훈련 완료! ${WEEK_GOAL - since}일 더 하고 영상으로 확인해요.` : "";
  el.innerHTML = `<div class="spread"><div class="eyebrow" style="margin:0">오늘의 훈련</div><span class="hint">${w.streak >= 2 ? `🔥 ${w.streak}주 연속` : ""}</span></div>
    ${d ? `<h2 style="margin:4px 0 0">${esc(d.step[0])}</h2><p class="hint" style="margin:2px 0 6px">${esc(d.title)}</p><div class="cue">${esc(d.cue)}</div>
      <ol>${d.step[1].map(x => `<li>${esc(x)}</li>`).join("")}</ol><button class="btn${did ? "" : " pri"}" id="homeDid" style="width:100%">${did ? "✓ 오늘 했어요 (다시 누르면 취소)" : "오늘 훈련 했어요"}</button>`
      : `<p class="hint" style="margin:6px 0">결과를 한 번 열면 과제에 맞는 훈련이 여기에 나와요.</p>`}
    ${say ? `<p class="saynext">${say}${ready ? ` <button class="btn sm" id="homeShoot">영상 고르기</button>` : ""}</p>` : ""}
    <div class="wk"><span>이번 주</span>${Array.from({ length: WEEK_GOAL }, (_, i) => `<i class="${i < w.train ? "on" : ""}">${i < w.train ? "✓" : ""}</i>`).join("")}<span>훈련 ${w.train}/${WEEK_GOAL}일</span><i class="v ${w.video ? "on" : ""}">${w.video ? "✓" : ""}</i><span>영상</span></div>`;
  if (d) $("homeDid").onclick = () => { togglePractice(d.id, d.title); renderHomeTasks(); };
  if ($("homeShoot")) $("homeShoot").onclick = () => $("pick").scrollIntoView({ behavior: "smooth" });
}
// 단계별 코칭 순서(로드맵): ✓ 졸업 · ▶ 지금 · ○ 다음 · 🔒 준비 중
export function roadHTML(st = taskState()) {
  const L = levelInfo();
  if (!L) return `<p class="hint" style="margin:10px 0 0">설정에서 테니스 시작한 달을 넣으면 실력 단계에 맞춰 고칠 것을 하나씩 차례대로 정해 드려요.</p>`;
  const H = growHistory(), mark = (id) => st.cur.includes(id) ? "now" : st.done.some(d => d.id === id) || isGrad(id, H) ? "done" : "next";
  const ic = { now: "▶", done: "✓", next: "○" };
  const k = ROAD.findIndex(id => st.cur.includes(id));
  return `<details class="road"><summary class="eyebrow" style="margin-top:12px;cursor:pointer">코칭 순서 보기 · ${L.level.name} 단계${L.months != null ? ` (구력 ${L.months}개월)` : ""}${k >= 0 ? ` · ${k + 1}/${ROAD.length}번째` : ""}</summary>${LEVELS.map((l, i) => `
    <div class="lv${i === L.li ? " me" : ""}"><b>${l.name}</b><small>${esc(l.desc)}</small><div class="steps">${l.steps.map(id => `<span class="st ${mark(id)}">${ic[mark(id)]} ${esc(TASKS[id].label)}${hasStar(id, H) ? " 🌟" : ""}</span>`).join("")}</div>
      ${(l.soon || []).map(g => `<details class="guide"><summary><span class="st soon">🔒 ${esc(g.name)}</span><em>눌러서 코칭 보기</em></summary>
        <div class="cue">${esc(g.cue)}</div><p>${esc(g.why)}</p><ol>${g.drill.map(d => `<li>${esc(d)}</li>`).join("")}</ol><p><b>스스로 확인</b> ${esc(g.self)}</p><p class="hint">자동 채점 준비 중 · ${esc(g.app)}</p></details>`).join("")}</div>`).join("")}<p class="hint" style="margin:6px 0 0">한 번에 하나씩. 연습에서 3번 연속 70% 이상이면(하루 5구 이상 판정) 졸업하고 다음 것으로 넘어가요. 게임에서도 2번 연속 70%를 넘으면 🌟 게임 별을 받아요. 받은 별은 없어지지 않아요.</p></details>`;
}
const setTaskState = (s) => { try { localStorage.setItem(T_KEY, JSON.stringify(s)); } catch (e) {} };
const ckOne = (c) => c ? { pct: c.pct ?? null, n: c.n || 0, ok: c.ok || 0 } : { pct: null, n: 0, ok: 0 };
export function checksOf(S) {
  const c = S.checks || {};
  return { bhSpace: ckOne({ pct: S.bhSpacing.pct, n: S.bhSpacing.n, ok: S.bhSpacing.ok }),
    finish: ckOne(c.finish), knee: ckOne(c.knee), thru: ckOne(c.thru), over: ckOne(c.over), space: ckOne(c.space || { pct: S.spacing.pct, n: S.spacing.n, ok: S.spacing.ok }), head: ckOne(c.head), serve: ckOne(c.serve), run: ckOne(c.run), stay: ckOne(c.stay) };  // run·stay = 거리를 뛰어가서 친 공과 아닌 공으로 (2026-12-26)
}
// 예전 기록(ck 없음)은 있는 값만
const ckOf = (e) => ({ ...Object.fromEntries(Object.keys(TASKS).map(id => [id, ckOne(null)])), ...(e.ck || { bhSpace: ckOne({ pct: e.bh.pct, n: e.bh.n, ok: e.bh.ok }), space: ckOne({ pct: e.sp.pct, n: e.sp.n }) }) });
const okOf = (c) => c.ok != null && (c.ok || !c.pct) ? c.ok : Math.round((c.pct || 0) * c.n / 100);
// 졸업·게임 별 계산은 growth.js gradOf·starOf (2026-12-26). 별은 받으면 localStorage `tennis-stars`에 남김
const isGrad = (id, H) => gradOf(id, H, ckOf).met;
const S_KEY = "tennis-stars", stars0 = () => { try { return JSON.parse(localStorage.getItem(S_KEY) || "{}") || {}; } catch (e) { return {}; } };
const starsNow = (H = growHistory()) => { const s = stars0(); return Object.fromEntries(Object.keys(TASKS).map(id => [id, starOf(id, H, ckOf, s[id])])); };
function saveStars(H = growHistory()) { const s = starsNow(H); store(S_KEY, Object.fromEntries(Object.entries(s).filter(([, x]) => x.got).map(([id, x]) => [id, x.got]))); return s; }
const hasStar = (id, H) => !!starOf(id, H, ckOf, stars0()[id]).got;
// 채워지는 칸 한 줄: 🎓 졸업 ■■□ 한 번만 더! / 🌟 게임 별 ■□ …
const boxes = (r) => `<span class="bx" aria-hidden="true">${Array.from({ length: r.of }, (_, i) => `<i class="${i < r.k ? "on" : ""}"></i>`).join("")}</span>`;
function gradRow(id, H) {
  const g = gradOf(id, H, ckOf), w = MODES[g.mode], left = g.of - g.k, done = isDone(id) || g.met;
  const t = done ? "✓ 받았어요" : g.k === g.of ? `${g.more}구만 더 치면 졸업!` : left === 1 ? `${w}에서 한 번만 더!` : g.k ? `${w} ${left}번 남았어요` : g.last ? `지난 ${w} ${g.last.pct}% · ${GOAL}%면 한 칸` : `${GOAL}%를 넘으면 한 칸`;
  return `<div class="star${done ? " got" : ""}"><b>🎓 졸업</b>${done ? "" : boxes(g)}<span>${t}${!done && g.short ? ` · 이번 ${g.short}구는 적어서 안 셌어요(${MIN_N}구부터)` : ""}</span></div>`;
}
function starRow(id, H) {
  const s = starOf(id, H, ckOf, stars0()[id]);
  const t = s.got ? `✓ ${md(s.got.date)}에 받았어요` : !s.last ? "게임 영상을 올리면 확인해 드려요" : s.k === s.of ? `${s.more}구만 더 치면 받아요!` : s.k ? "게임에서 한 번만 더!" : `지난 게임 ${s.last.pct}% · ${GOAL}%면 한 칸`;
  return `<div class="star${s.got ? " got" : ""}"><b>🌟 게임 별</b>${s.got ? "" : boxes(s)}<span>${t}</span></div>`;
}
function nextTask(st, ck, H = growHistory()) {
  const cand = Object.keys(TASKS).filter(id => !st.cur.includes(id) && !st.done.some(d => d.id === id) && !isGrad(id, H));
  if (!cand.length) return null;
  const meas = cand.filter(id => ck[id] && ck[id].n >= 3 && ck[id].pct != null).sort((a, b) => ck[a].pct - ck[b].pct);
  return meas[0] || cand[0];
}
export function saveEntry(e) { store(H_KEY, load(H_KEY).filter(x => x.key !== e.key).concat([e])); }
export function prevEntry(e) {
  const H = growHistory().filter(x => x.key !== e.key && overlap(x, e) <= 0.5 && overlap(e, x) <= 0.5 && modeOf(x) === modeOf(e) && placeOf(x) === placeOf(e) && (x.rule || "") === (e.rule || "") && (x.date < e.date || (x.date === e.date && x.saved < e.saved)));
  return H[H.length - 1] || null;
}
const practice = () => load(P_KEY);
function weekPractice() { const t = Date.now() - 7 * 864e5; return practice().filter(p => new Date(p.date).getTime() >= t - 864e5); }
function togglePractice(id, title) {
  const P = practice(), d = today(), i = P.findIndex(p => p.date === d && p.id === id);
  if (i >= 0) P.splice(i, 1); else P.push({ date: d, id, title });
  store(P_KEY, P);
  return i < 0;
}
const didToday = (id) => practice().some(p => p.date === today() && p.id === id);

// ---------- 작은 조각 ----------
const clsOf = (v) => v == null ? "" : v >= 70 ? "sc-g" : v >= 50 ? "sc-m" : "sc-r";
function ring(v, size = 112) {
  const r = 46, c = 2 * Math.PI * r, p = v == null ? 0 : Math.max(0, Math.min(100, v)) / 100;
  return `<div class="ring" style="width:${size}px;height:${size}px"><svg viewBox="0 0 112 112"><circle cx="56" cy="56" r="${r}" fill="none" stroke="rgba(255,255,255,.18)" stroke-width="10"/>
    <circle cx="56" cy="56" r="${r}" fill="none" stroke="#d4f03c" stroke-width="10" stroke-linecap="round" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}"/></svg>
    <b>${v == null ? "–" : v}</b><small>평균 점수</small></div>`;
}
// 지난번과 비교: 우연으로 볼 만한 차이면 '비슷'(2026-12-22, 예전엔 2~3구 차이도 ▼30%p로 나왔음)
function delta(c, before, lab = "지난번") {
  const r = cmpRate(before, c);
  return r === "up" ? `<span class="delta up">▲ ${lab} ${before.pct}%</span>` : r === "down" ? `<span class="delta down">▼ ${lab} ${before.pct}%</span>` : r === "same" ? `<span class="delta">${lab}(${before.pct}%)과 비슷</span>` : r === "none" ? "" : `<span class="delta">${lab} ${before.pct}%</span>`;  // up?·down? = 숫자만
}
function taskCard(id, c, prev, naTxt, rows, lab) {
  const pct = c.pct, label = TASKS[id].label;
  return `<div class="task"><div class="head"><span class="lab">${esc(label)}</span><span class="v">${pct == null ? "–" : pct + "%"}</span></div>
    <div class="tbar" role="img" aria-label="${esc(label)} ${pct == null ? "판정 못 함" : pct + "%"}, 목표 ${GOAL}%"><i style="width:${pct || 0}%"></i><span class="goal" style="left:${GOAL}%"></span></div>
    ${pct == null ? `<div class="sub">${esc(naTxt)}</div>` : prev ? `<div class="sub">${delta(c, prev, lab)}</div>` : ""}${rows}</div>`;
}
// 거리가 뛰어가서 친 공에서 확실히 떨어질 때만 (growth.js runGap)
const runHTML = (r) => `<div class="runrow"><b>뛰어가서 친 공에서 떨어져요</b><div class="gapv">안 뛴 공 <b>${r.stay.pct}%</b> → 뛰어가서 <b>${r.run.pct}%</b></div><p class="hint" style="margin:4px 0 0">공 앞에서 잔걸음으로 먼저 멈춘 다음에 쳐 봐요.</p></div>`;
const img = (src, alt) => src ? `<img src="${src}" alt="${esc(alt)}" loading="lazy">` : `<div class="noimg"></div>`;

// ---------- 결과 화면 ----------
const fold = (id, title, sub, body) => body ? `<details class="card fold" data-fold="${id}"><summary><b>${esc(title)}</b><span>${esc(sub)}</span></summary><div>${body}</div></details>` : "";
// sess = { key, title, date, items(점수 낸 영상, 리포트 순서), summary, prev }
// hooks = { refresh(), hasVideo(ci), shotImg(ci, i), play(videoEl, ci, i), coach(ci?, i?), reel() }
export function renderSession(sess, hooks) {
  sessNow = sess;
  const S = sess.summary, P = sess.prev;
  saveDrills(S.drills, S.basis);
  const ck = checksOf(S);
  let st = taskState();
  if (!st.cur.length || st.trial) {
    const A = loadHistory(), f = firstTasks(once(A.some(e => e.key === sess.key) ? A : A.concat([makeEntry(sess)]), sess.key)), old = st.cur;
    if (f.ids.length) {
      const set = f.ids.join() !== old.join();
      st = { ...st, cur: f.ids, trial: f.n != null && f.n < FIRST_N ? Math.max(1, f.n) : undefined }; setTaskState(st);
      sess.firstPick = st.trial ? `아직 ${f.n}구만 보고 고른 과제예요. 샷이 모이면 바뀔 수 있어요.` : f.n != null ? `지금까지 ${f.n}구에서 점수를 가장 많이 잃은 항목이에요.` : "내 단계에서 가장 먼저 익힐 항목이에요.";
      if (old.length && set) sess.firstPick = `샷이 더 모여서 과제를 다시 골랐어요. ${sess.firstPick}`;
    }
  }
  renderHomeTasks();
  const H0 = (() => { const all = loadHistory(), i = all.findIndex(e => e.key === sess.key); return i >= 0 ? all.slice(0, i + 1) : all.concat([makeEntry(sess)]); })(), H = once(H0, sess.key);
  const grads = st.cur.filter(id => isGrad(id, H) && !(st.keep || []).includes(id));  // keep = '졸업 되돌리기'로 계속하기로 한 과제
  // 졸업하면 바로 다음 과제로 바꿈(예전엔 버튼을 눌러야 바뀌어서 그대로 남아 있었음). 가장 최근 기록을 볼 때만, 되돌리기 가능.
  const latest = (() => { const all = loadHistory(); return !all.length || all[all.length - 1].key === sess.key || all.every(e => e.date <= sess.date); })();
  if (latest && grads.length && !sess.gradKept) {
    const before = JSON.parse(JSON.stringify(st)); sess.gradAuto = sess.gradAuto || [];
    for (const id of grads) {
      const nx = (roadOn() && nextRoad(st, H, [id, ...st.cur])) || nextTask(st, ck, H);
      st.done = st.done.filter(d => d.id !== id).concat([{ id, date: sess.date, auto: true, key: sess.key }]);
      if (nx) st.cur = st.cur.map(x => x === id ? nx : x); else st.cur = st.cur.filter(x => x !== id);
      sess.gradAuto.push({ from: id, to: nx || null });
    }
    if (!st.cur.length) st.cur = before.cur;  // 남은 과제가 없으면 지금 과제를 유지
    sess.gradUndo = sess.gradUndo || before; setTaskState(st); renderHomeTasks();
  }
  // 집중할 것 하나로 맞춤 (2026-12-22): 지금 과제가 목표 미만이면 그 훈련, 다 넘었으면 점수를 가장 많이 잃는 것. 홈·음성 코칭도 같은 순서
  const bt = latest ? betterTask(st, H) : null;
  const { task: ft, id: fid } = focusOf(makeEntry(sess), st.cur);
  const top = ft ? { ...((S.drills || {})[fid] || {}), id: fid, task: ft, ...(S.top.find(d => d.id === fid) || {}) } : S.top[0];
  sess.focus = top || null; sess.won = null;
  const RANK = ["🎓", "🌟", "🎯", "⭐", "🏅", "🌿", "🌱"], rk = (m) => (RANK.indexOf(m.icon) + 1) || 9, got0 = H.length < H0.length ? achievements(once(H0.slice(0, -1))).filter(m => m.key !== sess.key) : [];  // got0 = 겹치는 앞 기록에서 이미 이룬 것
  const fresh = achievements(H).filter(m => m.key === sess.key && !got0.some(q => q.icon === m.icon && q.t === m.t)).sort((a, b) => rk(a) - rk(b));  // 큰 성취부터
  const vs = P ? cmpAvg(P, H[H.length - 1]) : "none";
  // 연습·게임 (2026-12-26): 비교는 같은 종류끼리
  const mi = modeInfo(H[H.length - 1]), HB = comparable(H), two = bothModes(HB), last = two ? `지난 ${MODES[mi.mode]}` : "지난번";
  const e0 = H[H.length - 1], other = !P && HB.some(e => e !== e0 && modeOf(e) === mi.mode && placeOf(e) !== placeOf(e0));  // other = 같은 종류는 있는데 찍은 자리가 다름, only = 이 종류로는 처음
  const bright = fresh.length ? null : brightOf(e0, P, ckOf);  // 새로 이룬 것이 없는 날에도 좋아진 점 하나
  const bh = S.bhSpacing;
  const t2na = bh.mid && !bh.n ? `백핸드 ${bh.mid}구의 거리가 가까움과 알맞음 사이라 이번에는 정하지 않았어요` : bh.total ? `이번 영상에서는 백핸드 거리를 못 봤어요 (옆에서 찍혔거나 공이 안 보였어요)` : "이번 영상에는 백핸드가 없었어요";
  const scored = S.shots.filter(x => x.score != null).sort((a, b) => b.score - a.score);
  // 결과 화면 (2026-12-31, 사용자 '글은 줄이고 직관적이고 재미있게'): 점수 → 새로 이룬 것 → 베스트 샷 영상 → 고칠 1가지 → 과제 → 친 공 → 샷 사진 줄 → 공유.
  //  뺀 것: 자세한 리포트 페이지, 잘한 점·고칠 점 목록, 종류별 점수, 그다음 훈련. 연습·게임 비교와 선수와 비교는 기록 탭에.
  const best = bestShot(scored);
  const card = (x) => `<button class="shotc ${clsOf(x.score)}" data-shot="${x.ci}:${x.i}" aria-label="${esc(x.kind)} ${x.score == null ? "점수 없음" : x.score + "점"}">${img(hooks.shotImg(x.ci, x.i), x.kind)}<div><b>${x.score == null ? "–" : x.score}</b><span>${esc(x.kind)}${x.m.air ? `<br>${x.m.air.kmh}km/h` : ""}</span></div></button>`;
  const steps = (d) => { const done = didToday(d.id), gs = gameStep(d.task, H, d.id); return `<div class="drill"><details class="steps" data-fold="drill"><summary>훈련 방법</summary>${(gs ? [gs, ...d.steps] : d.steps).map(([ti, l], j) => `<details${j === (gs ? 0 : stepNow(d.id, d.steps.length, d.task, H)) ? " open" : ""}><summary>${esc(ti)}</summary><ol>${l.map(x => `<li>${esc(x)}</li>`).join("")}</ol></details>`).join("")}
      <button class="btn${done ? "" : " pri"}" data-practice="${d.id}" data-title="${esc(d.title)}" style="width:100%;margin-top:10px">${done ? "✓ 오늘 했어요 (다시 누르면 취소)" : "오늘 이 훈련 했어요"}</button></details></div>`; };
  const off = offShots(sess);
  sess.won = fresh.find(m => /[🎓🌟🎯⭐🏅🌿]/u.test(m.icon)) || null;  // 공유 카드에 넣을 성취
  const brag = bragLine(S, fresh, vs, P, st, ck);
  const was = $("sessBody").dataset.key === sess.key ? new Set([...$("sessBody").querySelectorAll("details[data-fold][open]")].map(d => d.dataset.fold)) : new Set();  // 같은 결과를 다시 그릴 때 펼친 칸 그대로
  $("sessBody").dataset.key = sess.key;
  $("sessBody").innerHTML = `
    <div class="hero">${ring(S.avg)}<div><span class="pill">${esc(S.grade || "점수 없음")}</span><h2>${esc(sess.titleShort || "오늘의 스윙")}</h2>
      <p>${md(sess.date)} · 샷 ${S.nShots}개${vs === "up" ? `<br>▲ ${last} ${P.avg}점보다 올랐어요` : vs === "down" ? `<br>${last} ${P.avg}점보다 낮아요` : vs === "same" ? `<br>${last} ${P.avg}점과 비슷해요` : vs === "none" ? "" : `<br>${last} ${P.avg}점 → 이번 ${S.avg}점`}</p></div></div>
    <div class="moderow"><span>${mi.sure ? "이 영상은" : "연습인가요, 게임인가요?"}</span>${modeBtns(sess.key, mi.mode)}</div>
    ${other ? `<p class="hint modehint">지난 기록과 찍은 자리가 달라서 비교하지 않았어요.</p>` : ""}
    ${fresh.length ? `<div class="card won"><div class="eyebrow">이번에 새로 이룬 것</div>${fresh.slice(0, 3).map(mileHTML).join("")}${brag && sess.won ? `<button class="btn sm" id="sBrag">친구에게 자랑하기</button>` : ""}</div>` : ""}
    ${bright ? `<div class="bright"><b>${bright.before != null ? "▲ 좋아진 점" : "✓ 오늘 가장 잘 된 것"}</b><span>${esc(TASKS[bright.id].label)} ${bright.before != null ? `${bright.before}% → ${bright.pct}%` : `${bright.pct}%`}</span></div>` : ""}
    ${best && (hooks.hasVideo(best.ci) || hooks.shotImg(best.ci, best.i)) ? `<button class="best" data-shot="${best.ci}:${best.i}" aria-label="오늘의 베스트 샷 자세히">${clipHTML("bestVid", sess, best, hooks)}<span class="btag">오늘의 베스트</span><span class="bcap"><b>${best.score}점</b> ${esc(best.kind)}</span>${best.m.air ? `<span class="bkmh" id="bestKmh"><b>${best.m.air.kmh}</b> km/h</span>` : ""}</button>` : ""}
    ${sess.items.some(x => offPlayer(x.D)) ? `<p class="hint">선수가 아닌 곳을 비추는 장면이 있을 수 있어요. 홈에서 같은 영상을 다시 골라 '다시 분석'을 누르면 고쳐져요.</p>` : ""}
    ${top ? `<div class="focus"><div class="k">이번 주 고칠 1가지</div><div class="t">${esc(top.cue || top.title)}</div><p>${esc(top.title)}${ft ? ` · 지금 <b>${ck[ft].pct}%</b>, 목표 ${GOAL}%` : ""}</p>`
      : `<div class="focus ok"><div class="k">이번 결과</div><div class="t">기준을 모두 넘었어요!</div>`}
      <button class="btn pri coachbtn" id="sCoach">▶ 코칭 영상 보기</button>${top && top.steps ? steps(top) : ""}</div>
    <div class="card"><div class="eyebrow">과제</div>
    ${sess.firstPick ? `<p class="hint" style="margin:4px 0 8px">${sess.firstPick}</p>` : ""}
    ${st.cur.length ? "" : `<p class="hint" style="margin:4px 0 8px">아직 과제가 없어요. 다음 영상을 분석하면 정해 드려요.</p>`}
    <div class="tasks">${st.cur.map(id => taskCard(id, ck[id], P ? ckOf(P)[id] : null, id === "bhSpace" ? t2na : "이번에는 판정한 샷이 없어요", gradRow(id, H) + starRow(id, H), last)).join("")}</div>
    ${(sess.gradAuto || []).map(g => `<div class="grad"><b>🎓 과제 졸업! ${esc(TASKS[g.from].label)}</b><span>${GRAD_N}번 연속 ${GOAL}%를 넘었어요. 이제 몸에 익었어요.${hasStar(g.from, H) ? "" : " 게임에서도 되면 🌟 게임 별을 받아요."}</span>
      <span>${g.to ? `다음 과제: <b>${esc(TASKS[g.to].label)}</b>${ck[g.to].pct != null ? ` · 이번 ${ck[g.to].pct}%` : ""}` : "남은 과제가 없어요. 지금 실력을 유지해요!"}</span></div>`).join("")}
    ${sess.gradUndo ? `<button class="btn sm" id="gradUndo" style="margin:4px 0 8px">졸업 되돌리기 (예전 과제 계속)</button>` : ""}
    ${(latest ? [] : grads).map(id => { const nx = (roadOn() && nextRoad(st, H, [id, ...st.cur])) || nextTask(st, ck); return `<div class="grad"><b>🎓 과제 졸업! ${esc(TASKS[id].label)}</b><span>${GRAD_N}번 연속 ${GOAL}%를 넘었어요. 이제 몸에 익었어요.</span>
      ${nx ? `<button class="btn pri sm" data-grad="${id}:${nx}">다음 과제로: ${esc(TASKS[nx].label)}${ck[nx].pct != null ? ` (이번 ${ck[nx].pct}%)` : ""}</button>` : `<span>남은 과제가 없어요. 지금 실력을 유지해요!</span>`}</div>`; }).join("")}
    ${bt ? `<div class="grad"><b>요즘 점수를 가장 많이 잃는 것</b><span>${esc(TASKS[bt.id].label)} · 지금 ${bt.pct}%</span><button class="btn pri sm" id="tBetter">${bt.out ? "이것으로 바꾸기" : "이것도 과제로 하기"}</button>${bt.out ? `<span>'${esc(TASKS[bt.out].label)}' 대신 들어가요</span>` : ""}</div>` : ""}
    <details class="tpick" data-fold="tpick"${st.cur.length ? "" : " open"}><summary>${st.cur.length ? "과제 바꾸기" : "과제 직접 고르기"}</summary><p class="hint" style="margin:6px 0">1~2개만 골라요.</p>
      ${Object.keys(TASKS).map(id => `<label><input type="checkbox" name="tsel" value="${id}"${st.cur.includes(id) ? " checked" : ""}><span>${esc(TASKS[id].label)}</span><em>${ck[id].pct == null ? "판정 못 함" : `이번 ${ck[id].pct}%`}${st.done.some(d => d.id === id) ? " · 졸업" : ""}</em></label>`).join("")}
      <button class="btn sm" id="tSave">이 과제로 정하기</button></details></div>
    ${(S.air || []).length ? `<div class="card airc">${airTiles(S)}<details class="mini" data-fold="air"><summary>종류별 속도와 구질</summary>${airHTML(S, sess.items)}</details></div>` : fold("air", "공 속도와 구질", "이번에는 안 나왔어요", airHTML(S, sess.items))}
    ${S.shots.length ? `<div class="card strip"><div class="spread"><b>모든 샷</b><span class="hint">눌러서 보기</span></div><div class="hscroll">${S.shots.map(card).join("")}</div>
      <button class="btn" id="sReel" style="width:100%">샷 골라 보기 · 하이라이트 저장</button></div>` : ""}
    ${brag && !sess.won ? `<div class="brag"><div><b>${esc(brag)}</b><span>친구들에게 자랑해 볼까요?</span></div><button class="btn" id="sBrag">공유하기</button></div>` : ""}
    ${off.length ? `<button class="btn sm" id="offBack">뺀 샷 ${off.length}개 다시 넣기</button>` : ""}`;
  const body = $("sessBody");
  body.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { setMode(sess.key, b.dataset.mode); const e = loadHistory().find(x => x.key === sess.key); sess.prev = e ? prevEntry(e) : null; renderHomeTasks(); renderSession(sess, hooks); });
  body.querySelectorAll("details[data-fold]").forEach(d => { if (was.has(d.dataset.fold)) d.open = true; });
  if (best) playLoop($("bestVid"), sess, best, hooks, { onTime: (rel) => { const k = $("bestKmh"); if (k) k.classList.toggle("on", rel >= 0.05); } });
  if ($("offBack")) $("offBack").onclick = () => { off.forEach(([v, i]) => editFix(v, i, d => { delete d.excl; })); hooks.refresh(); };
  if ($("airAsk")) $("airAsk").onclick = () => openAsk(S, hooks);
  body.querySelectorAll("[data-shot]").forEach(b => b.onclick = () => { const [ci, i] = b.dataset.shot.split(":").map(Number); openShot(S.shots.find(x => x.ci === ci && x.i === i), hooks); });
  body.querySelectorAll("[data-practice]").forEach(b => b.onclick = () => { togglePractice(b.dataset.practice, b.dataset.title); renderHomeTasks(); renderSession(sess, hooks); });
  if (brag) $("sBrag").onclick = () => openShare(sess, hooks);
  $("sCoach").onclick = () => hooks.coach();
  if ($("sReel")) $("sReel").onclick = () => hooks.reel();
  body.querySelectorAll("[data-grad]").forEach(b => b.onclick = () => {
    const [from, to] = b.dataset.grad.split(":"), s = taskState();
    s.done = s.done.filter(d => d.id !== from).concat([{ id: from, date: sess.date }]); s.cur = s.cur.map(id => id === from ? to : id);
    setTaskState(s); renderSession(sess, hooks);
  });
  if ($("tBetter")) $("tBetter").onclick = () => { setTaskState({ ...taskState(), cur: bt.cur }); sess.firstPick = null; renderHomeTasks(); renderSession(sess, hooks); };
  if ($("gradUndo")) $("gradUndo").onclick = () => { const u = sess.gradUndo; u.keep = [...new Set([...(u.keep || []), ...sess.gradAuto.map(g => g.from)])]; setTaskState(u); renderHomeTasks(); sess.gradUndo = null; sess.gradAuto = null; sess.gradKept = true; renderSession(sess, hooks); };
  $("tSave").onclick = () => {
    const sel = [...body.querySelectorAll("input[name=tsel]:checked")].map(i => i.value);
    if (!sel.length || sel.length > 2) { alert("과제는 1~2개 골라 주세요."); return; }
    const s = taskState(); s.cur = sel; s.keep = []; delete s.trial; sess.firstPick = null; setTaskState(s); renderSession(sess, hooks);
  };
}

// 친 공 (2026-12-24): 종류마다 속도(보통·최고), 구질, 들어갔는지. 값은 리포트가 준 S.air 그대로
// 공 속도·구질이 안 나온 이유 (2026-12-24, 친구 아이폰에서 안 나옴). airV = 친 공 계산 판(2 = 1초 30장·HDR 영상도 됨, 3 = 카카오톡이 24장으로 줄인 영상도 됨)
export const airOld = (D) => D.cam === undefined || (D.airV || 1) < 3 && clocks(D.fps).length > 1 || (D.airV || 1) < 2 && (D.fps < 45 || !!D.meta && D.meta.color === "canvas" && !D.shots.some(s => s.flight));
// 선수가 아닌 곳(네트 기둥에 건 통 등)으로 튀었던 옛 결과 (2026-12-25). trk 2 = 사람다운 것을 고르는 새 찾기(analysis.js searchFull). 0.6초 안에 골반이 키의 2배 넘게 옮겨 가면 튄 것
export function offPlayer(D) {
  if (!D || !D.pose || D.trk >= 2) return false;
  const L = D.kp.indexOf("l_hip"), R = D.kp.indexOf("r_hip"); let q = null;
  for (let i = 0; i < D.pose.length; i++) {
    const a = D.pose[i][L], b = D.pose[i][R]; if (a[0] == null || b[0] == null) continue;
    const p = [i, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (q && p[0] - q[0] <= 0.6 * D.fps && Math.hypot(p[1] - q[1], p[2] - q[2]) > 2 * D.Hpx) return true;
    q = p;
  }
  return false;
}
const AIR_UNSEEN = "이번 영상에서는 친 공이 잘 안 보여서 속도와 구질을 알 수 없었어요.";
export function airWhy(items) {
  const Ds = items.map(x => x.D).filter(Boolean); if (!Ds.length || Ds.some(D => D.shots.some(s => s.flight))) return "";
  if (Ds.some(airOld)) return "공 속도와 구질이 나오기 전에 분석한 결과예요. 같은 영상을 다시 골라 '다시 분석'을 누르면 볼 수 있어요.";
  if (!Ds.some(D => D.cam)) return "공 속도와 구질은 네트 기둥 옆에서, 코트 옆줄이 보이게 찍은 영상에서만 나와요.";
  return AIR_UNSEEN;
}
const FPS_TIP = "1초에 담긴 장면이 적은 영상이라 일부 샷에서만 나와요. 메신저로 받은 영상이면 원본 화질로 다시 받아 보고, 찍을 때는 카메라를 60fps로 맞춰 주세요.";
// 왜 안 나왔는지 물어볼 때 바로 알 수 있게 영상 크기·초당 장수를 같이 보여 줌
const vidInfo = (items) => { const D = (items.find(x => x.D) || {}).D; return D ? ` (영상 ${D.W}×${D.H}, 1초 ${Math.round(D.fps)}장)` : ""; };
// 친 공 세 칸: 가장 빠른 공 · 들어간 공 · 많이 친 구질
function airTiles(S) {
  const A = S.air || []; if (!A.length) return "";
  const f = A.reduce((a, k) => k.max > a.max ? k : a), sum = (g) => A.reduce((a, k) => a + g(k), 0), good = sum(k => k.res.in || 0), all = good + sum(k => (k.res.net || 0) + (k.res.long || 0) + (k.res.wide || 0)), spin = ["탑스핀", "플랫", "슬라이스"].map(t => [t, sum(k => k.spin[t] || 0)]).sort((a, b) => b[1] - a[1])[0];
  return `<div class="tiles"><div class="tile"><div class="l">가장 빠른 공</div><div class="v">${f.max}</div><div class="s">km/h · ${esc(f.kind)}</div></div>
    <div class="tile"><div class="l">들어간 공</div><div class="v">${all ? Math.round(100 * good / all) + "%" : "–"}</div><div class="s">${all ? `${all}구 중 ${good}구` : "아직 몰라요"}</div></div>
    ${spin[1] ? `<div class="tile"><div class="l">많이 친 구질</div><div class="v sp">${spin[0]}</div><div class="s">${spin[1]}구</div></div>` : ""}</div>`;
}
function airHTML(S, items) {
  const A = S.air || [], why = A.length ? "" : airWhy(items), all = A.reduce((a, k) => a + k.n, 0) >= S.shots.filter(x => x.kind !== "공 넘기기").length, tip = (A.length || why === AIR_UNSEEN) && !all && items.some(x => x.D && x.D.fps < 45) ? ` ${FPS_TIP}` : "";
  if (!A.length) return why ? `<p class="hint" style="margin:0">${why}${tip}${vidInfo(items)}</p>` : "";
  const SP = ["탑스핀", "플랫", "슬라이스"], RS = [["in", "들어감", "g"], ["net", "네트", "r"], ["long", "길게", "r"], ["wide", "옆으로", "r"]], unsure = A.reduce((a, k) => a + k.n - RS.reduce((b, r) => b + (k.res[r[0]] || 0), 0), 0);
  return `${A.map(k => `<div class="air"><div class="spread"><b>${esc(k.kind)}</b><span><b class="kmh">${k.kmh}</b> km/h <em>${k.n > 1 ? `최고 ${k.max} · ` : ""}${k.n}구</em></span></div>
      <div class="chips">${SP.filter(t => k.spin[t]).map(t => `<span>${t} ${k.spin[t]}</span>`).join("")}${RS.filter(r => k.res[r[0]]).map(r => `<span class="${r[2]}">${r[1]} ${k.res[r[0]]}</span>`).join("")}</div></div>`).join("")}
    <p class="hint" style="margin:8px 0 0">친 직후 속도예요. 속도계로 잰 값과 조금 다를 수 있어요.${unsure ? ` ${unsure}구는 아슬아슬해서 정하지 않았어요.` : ""}${tip}</p>${askHTML(S)}`;
}

// 선수와 비교 (2026-12-24): 값·선수 숫자는 리포트가 준 S.pro 그대로. 초록 띠 = 선수들 값, 점 = 나(중간값)
function proHTML(S) {
  const R = S.pro || []; if (!R.length && !S.basis) return "";
  const row = (r) => {
    const p = (v) => Math.max(0, Math.min(100, (v - r.lo) / (r.hi - r.lo) * 100)), P = r.pros.map(x => x[1]), a = p(Math.min(...P)), b = p(Math.max(...P)), ok = r.near ? Math.abs(r.me - P[0]) <= r.near : r.me >= Math.min(...P), w = Math.max(3, b - a);
    return `<li><div class="spread"><b>${esc(r.label)}</b><span class="${ok ? "sc-g" : ""}">나 <b>${esc(r.meT)}</b>${ok ? r.near ? " · 선수와 비슷" : " · 선수 수준" : ""}</span></div>
      <div class="ptrack" role="img" aria-label="나 ${esc(r.meT)}, ${esc(r.pros.map(x => x[0] + " " + x[2]).join(", "))}"><i style="left:${Math.min(97, Math.max(0, (a + b) / 2 - w / 2))}%;width:${w}%"></i><u style="left:${p(r.me)}%"></u></div>
      <div class="pnames">${r.pros.map(x => `${esc(x[0])} ${esc(x[2])}`).join(" · ")}</div></li>`;
  };
  const by = [...new Set(R.map(r => r.kind))];
  return `<div class="pro">
    ${by.map(k => `<h3>${esc(k)} <em>${Math.max(...R.filter(r => r.kind === k).map(r => r.n))}구의 중간값</em></h3><ul>${R.filter(r => r.kind === k).map(row).join("")}</ul>`).join("")}
    ${R.length ? `<p class="hint" style="margin:8px 0 0">점 = 나, 초록 = 선수들. 선수만큼 해야 합격인 건 아니에요. 합격선은 더 낮고, 선수 값까지 가면 그 항목이 만점이에요.${R.some(r => r.near) ? " 거리는 클수록 좋은 게 아니라 선수와 비슷할수록 좋아요." : ""}</p>` : `<p class="hint">아직 선수 값과 견줄 샷이 없어요.</p>`}
    ${S.basis ? `<details><summary>평가 기준은 어디서 왔나요?</summary>${S.basis.map(([t, L]) => `<h3>${esc(t)}</h3><ul class="basis">${L.map(([a, b]) => `<li><b>${esc(a)}</b><span>${esc(b)}</span></li>`).join("")}</ul>`).join("")}<p class="hint">선수 이름은 자료를 밝히려고 적었어요. 선수나 대회와 관계가 있는 앱은 아니에요.</p></details>` : ""}</div>`;
}
// ---------- 공이 어디로 갔나요? (2026-12-24, 네트·아웃 판정의 정답 모으기) ----------
// 친 공이 나온 샷을 차례로 보여 주고 답을 받음. 앱이 본 결과는 답한 뒤에만 보여 줌(보고 따라 답하지 않게).
// 저장: tennis-labels[영상|샷].air {auto("none" = 정하지 않음), truth(in·net·long·wide, skip = 모름), 계산값}. 앱이 틀렸으면 tennis-fix-<영상>[샷].airRes = [결과, 접촉 프레임] → 리포트가 점수를 다시 계산.
const AIR_ANS = [["in", "들어감"], ["net", "네트"], ["long", "길게 나감"], ["wide", "옆으로 나감"]];
const airName = (r) => (AIR_ANS.find(a => a[0] === r) || [0, "정하지 않음"])[1];
const askable = (S) => S.shots.filter(x => x.video && x.m.air);
const airTold = (x) => { const L = loadL()[`${x.video}|${x.i}`]; return L && L.air && Math.abs((L.contact ?? x.contact) - x.contact) <= 6 ? L.air.truth : null; };
function askHTML(S) {
  const A = askable(S), n = A.filter(airTold).length; if (!A.length) return "";
  return `<button class="btn" id="airAsk" style="width:100%;margin-top:10px">공이 어디로 갔는지 알려 주기${n ? ` (${n}/${A.length})` : ""}</button>`;
}
function setAir(x, v) {  // 돌려주는 값: 점수가 바뀌는지
  const key = `${x.video}|${x.i}`, a = x.m.air, auto = a.auto || null, r2 = (q) => q == null ? "" : Math.round(q * 100) / 100;
  const all = loadL(), L = all[key] || {}; L.contact = x.contact; L.air = { auto: auto || "none", truth: v, kmh: a.kmh, net: r2(a.net), over: r2(a.over), side: r2(a.side) }; all[key] = L; store(L_KEY, all);
  const K = "tennis-fix-" + x.video; let fix = {}; try { fix = JSON.parse(localStorage.getItem(K) || "{}"); } catch (e) {}
  const d = fix[x.i] || {}, was = JSON.stringify(d.airRes);
  if (auto && v !== "skip" && v !== auto) d.airRes = [v, x.contact]; else delete d.airRes;
  if (Object.keys(d).length) fix[x.i] = d; else delete fix[x.i];
  try { if (Object.keys(fix).length) localStorage.setItem(K, JSON.stringify(fix)); else localStorage.removeItem(K); } catch (e) {}
  devSave();
  return JSON.stringify(d.airRes) !== was;
}
function openAsk(S, hooks) {
  const A = askable(S), el = $("shotSheet"); let k = A.findIndex(x => !airTold(x)), changed = false, timer = null; if (k < 0) k = 0;
  const finish = () => { clearTimeout(timer); if (changed) { changed = false; hooks.refresh && hooks.refresh(); } else { const b = $("airAsk"), n = A.filter(airTold).length; if (b) b.textContent = `공이 어디로 갔는지 알려 주기 (${n}/${A.length})`; } };
  const end = () => {
    el.querySelectorAll("video").forEach(v => v.pause());
    const J = A.filter(x => x.m.air.auto && airTold(x) && airTold(x) !== "skip"), judged = J.length, right = J.filter(x => airTold(x) === x.m.air.auto).length;
    el.innerHTML = `<div class="grab"></div><h2 style="margin:0 0 6px">다 봤어요. 고마워요!</h2><p>${judged ? `앱이 정한 공 ${judged}구 중 ${right}구가 맞았어요.` : "비교할 수 있는 답은 아직 없어요."}${changed ? " 닫으면 틀린 것을 고쳐서 점수를 다시 계산해요." : ""}</p><button class="btn pri" data-close style="width:100%">닫기</button>`;
  };
  const show = () => {
    clearTimeout(timer); if (k >= A.length) return end();
    const x = A[k], cur = airTold(x), vid = hooks.hasVideo && hooks.hasVideo(x.ci), img = vid ? null : hooks.shotImg(x.ci, x.i), serve = x.kind === "서브";
    el.querySelectorAll("video").forEach(v => v.pause());
    el.innerHTML = `<div class="grab"></div><div class="spread" style="margin-bottom:8px"><div><b style="font-size:18px">공이 어디로 갔나요?</b> <span class="hint">${k + 1}/${A.length} · ${esc(x.kind)} · ${sess1(x)}${esc(x.t)}</span></div><button class="btn sm" data-close>닫기</button></div>
      ${vid ? `<video id="askVid" playsinline muted controls></video>` : `${img ? `<img class="big" src="${img}" alt="공 맞힌 순간">` : ""}<p class="hint">저장된 영상이 없어요. 기억나는 공만 답해 주세요.</p>`}
      <div class="ask">${AIR_ANS.map(([v, t]) => `<button class="btn${cur === v ? " pri" : ""}" data-ask="${v}">${serve ? t.replace("나감", "폴트") : t}</button>`).join("")}<button class="btn${cur === "skip" ? " pri" : ""}" data-ask="skip">모르겠어요</button></div>
      <div class="askmsg" role="status"><span class="hint">확실한 것만 답해 주세요. 앱이 본 결과는 답한 뒤에 보여 드려요.</span></div>
      ${k ? `<button class="btn sm" id="askPrev">← 앞 공</button>` : ""}`;
    if (vid) hooks.play($("askVid"), x.ci, x.i, { pre: 0.8, post: 3.5, rate: 1 });
    if (k) $("askPrev").onclick = () => { k--; show(); };
    el.querySelectorAll("[data-ask]").forEach(b => b.onclick = () => {
      const v = b.dataset.ask, auto = x.m.air.auto; changed = setAir(x, v) || changed;
      el.querySelectorAll("[data-ask]").forEach(o => { o.classList.toggle("pri", o === b); });
      el.querySelector(".askmsg").textContent = v === "skip" ? "넘어갈게요." : !auto ? "앱은 아슬아슬해서 정하지 못한 공이에요. 고마워요!" : v === auto ? "✓ 앱도 똑같이 봤어요." : `앱이 본 결과: ${airName(auto)}. 답한 대로 고쳐 둘게요.`;
      clearTimeout(timer); timer = setTimeout(() => { if (!el.hidden) { k++; show(); } }, v === "skip" ? 300 : 1300);
    });
  };
  el._closed = finish; sheet(el, true); show();
}
const sess1 = (x) => sessNow && sessNow.items.length > 1 ? `${esc((sessNow.items[x.ci] || {}).label || "")} · ` : "";
const mileHTML = (m) => `<div class="mile"><i>${m.icon}</i><div><b>${esc(m.t)}</b><span>${esc(m.s)}</span></div></div>`;
// 자랑할 거리 (없으면 null): 새로 이룬 것 > 과제 목표 넘음 > 지난번보다 오름 > 높은 점수
function bragLine(S, fresh, vs, P, st, ck) {
  const m = fresh.find(x => /[🎓🌟🎯⭐🏅🌿]/u.test(x.icon)); if (m) return `${m.icon} ${m.t}!`;
  for (const [k, id] of st.cur.entries()) if (ck[id].pct != null && ck[id].pct >= GOAL && ck[id].n >= 3) return `과제 ${NO[k]} 목표 넘음! ${TASKS[id].label} ${ck[id].pct}%`;
  if (vs === "up") return `지난번보다 ${S.avg - P.avg}점 올랐어요!`;
  if (S.avg != null && S.avg >= 70 && S.nScored >= 3) return `평균 ${S.avg}점, ${S.grade}!`;
  return null;
}

// ---------- 짧은 영상 (2026-12-31): 샷 하나를 선수 쪽으로 당겨서 되풀이. 맞는 순간만 느리게. 영상이 없으면 사진 ----------
const itemOf = (sess, x) => sess.items[x.ci];
function clipHTML(id, sess, x, hooks) {
  const D = itemOf(sess, x).D, s = D.shots[x.i], src = hooks.shotImg(x.ci, x.i), A = 4 / 3, [x0, y0, side] = s.box || [0, 0, D.H];
  if (!src && !hooks.hasVideo(x.ci)) return "";
  // 사진을 자른 네모(선수 둘레)의 높이가 칸 높이에 꽉 차게, 영상 밖은 안 보이게. 값은 칸 크기에 대한 비율
  const k = Math.max(1 / side, 1 / D.H, A / D.W), w = D.W * k / A, h = D.H * k, lim = (v, a) => Math.max(1 - a, Math.min(0, v));
  const l = lim(0.5 - (x0 + side / 2) * k / A, w), t = lim(0.5 - (y0 + side / 2) * k, h), p = (v) => (100 * v).toFixed(2) + "%";
  return `<span class="clip">${src ? `<img src="${src}" alt="${esc(x.kind)} 공 맞은 순간">` : ""}${hooks.hasVideo(x.ci) ? `<video id="${id}" muted playsinline preload="auto" style="width:${p(w)};height:${p(h)};left:${p(l)};top:${p(t)}"></video>` : ""}</span>`;
}
// 되풀이 재생. 화면에서 안 보이거나 다른 화면이 위에 열리면 멈춤. 돌려주는 값: { hold(f) = 그 장면에 멈춤, free() = 다시 재생, held }
function playLoop(v, sess, x, hooks, { pre = 1.2, post = 1.1, slow = 0.35, onTime = null } = {}) {
  if (!v) return null;
  const { D, url } = itemOf(sess, x), t0 = D.t0 || 0, tc = D.ts[x.contact], a = Math.max(0, tc - pre), b = Math.min(D.ts[D.n - 1], tc + post), inSheet = !!v.closest(".bottom");
  const still = window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches, me = { held: null };
  let ready = false;
  v.src = url; v.onloadedmetadata = () => { ready = true; v.currentTime = t0 + (me.held != null ? D.ts[me.held] + 0.4 / D.fps : a); };
  v.onplaying = v.onseeked = () => { v.style.opacity = 1; };
  const free = () => !document.hidden && !$("sess").hidden && $("coach").hidden && $("reel").hidden && (inSheet ? !v.closest(".bottom").hidden : ![...document.querySelectorAll(".bottom")].some(q => !q.hidden));
  const seen = () => { const r = v.parentElement.getBoundingClientRect(); return r.bottom > 40 && r.top < innerHeight - 40; };
  const timer = setInterval(() => {
    if (!v.isConnected) { clearInterval(timer); v.pause(); v.removeAttribute("src"); v.load(); return; }  // 다시 그려서 없어진 영상은 놓아 줌
    if (!ready || me.held != null) return;
    const want = !still && free() && seen();
    if (!want) { if (!v.paused) v.pause(); return; }
    const rel = v.currentTime - t0;
    if (rel > b || rel < a - 0.3 || v.ended) v.currentTime = t0 + a;
    const rate = Math.abs(rel - tc) < 0.3 ? slow : 1; if (v.playbackRate !== rate) v.playbackRate = rate;
    if (v.paused) v.play().catch(() => {});
    if (onTime) onTime(rel - tc);
  }, 80);
  me.hold = (f) => { me.held = f; v.pause(); if (ready) v.currentTime = t0 + D.ts[f] + 0.4 / D.fps; };
  me.free = () => { me.held = null; };
  return me;
}
// 고친 내용: 리포트와 같은 저장(tennis-fix-<영상>[샷 번호]). 비면 지움
const FIX = "tennis-fix-", readFix = (video) => { try { return JSON.parse(localStorage.getItem(FIX + video) || "{}") || {}; } catch (e) { return {}; } };
function editFix(video, i, fn) {
  const fix = readFix(video), d = fix[i] || {}; fn(d);
  if (Object.keys(d).length) fix[i] = d; else delete fix[i];
  try { if (Object.keys(fix).length) localStorage.setItem(FIX + video, JSON.stringify(fix)); else localStorage.removeItem(FIX + video); } catch (e) { window.dispatchEvent(new Event("tennis-nostore")); }
}
const offShots = (sess) => sess.items.flatMap(({ D }) => Object.entries(readFix(D.video)).filter(([i, d]) => d.excl && D.shots[i]).map(([i]) => [D.video, +i]));  // '이 샷 빼기'로 뺀 샷

// ---------- 샷 하나 (아래에서 올라오는 창) ----------
// 2026-12-31: 영상이 바로 되풀이되고, 글은 고칠 점 2개·잘한 점 1개까지만. 자세한 리포트에 있던 '맞은 순간 고치기·샷 빼기'를 여기 '고치기' 칸으로 옮김
function openShot(x, hooks) {
  if (!x) return;
  const el = $("shotSheet"), a = x.m.air, D = itemOf(sessNow, x).D, s0 = D.shots[x.i], vid = hooks.hasVideo(x.ci), fx = readFix(D.video)[x.i] || {};
  const cue = (f) => { const c = f.cue || (sessNow.summary.cues || {})[f.id]; return c ? `<span class="tip">${esc(c)}</span>` : `<span>${esc(f.why)}</span>`; };  // 이유와 숫자는 '더 자세히'에
  const li = (f, long) => `<li><span class="ic ${f.type}">${{ g: "✓", r: "!", n: "·" }[f.type] || "·"}</span><div><b>${esc(f.title)}</b>${long === 1 ? cue(f) : long ? `<span>${esc(f.why)}</span>${f.ref ? `<span class="pref"><em>선수 ${esc(f.ref.b)}</em>${esc(f.ref.t)}</span>` : ""}` : ""}</div></li>`;
  const bad = x.fb.filter(f => f.type === "r"), good = x.fb.filter(f => f.type === "g"), show = [...bad.slice(0, 2), ...good.slice(0, bad.length ? 1 : 2)], note = x.fb.filter(f => f.type !== "r" && f.type !== "g");
  const list = show.length ? show : note.slice(0, 1);
  el.innerHTML = `<div class="grab"></div><div class="spread" style="margin-bottom:8px"><div><b style="font-size:18px">${esc(x.kind)}</b> <span class="${clsOf(x.score)}" style="font-weight:800;font-size:20px">${x.score == null ? "" : x.score + "점"}</span></div><button class="btn sm" data-close>닫기</button></div>
    ${clipHTML("shotVid", sessNow, x, hooks)}
    ${a ? `<div class="chips" style="margin:10px 0 0"><span><b>${a.kmh}</b> km/h</span>${a.spin ? `<span>${esc(a.spin)}</span>` : ""}${a.res ? `<span class="${a.res === "in" ? "g" : "r"}">${esc(a.txt.split(" · ").pop())}</span>` : ""}</div>` : ""}
    <ul class="pts">${list.map(f => li(f, f.type === "g" ? 0 : 1)).join("")}</ul>
    <button class="btn pri" id="shotCoach" style="width:100%;margin:6px 0 10px">▶ 이 샷 코칭 보기</button>
    ${x.fb.length > list.length || good.length ? `<details class="mini"><summary>더 자세히</summary><ul class="pts">${x.fb.map(f => li(f, true)).join("")}</ul></details>` : ""}
    <details class="mini" id="shotFix"><summary>판정이 틀렸어요</summary>
      ${vid ? `<div class="lab-row"><span class="lab-t">공 맞은 순간 <em id="fxAt"></em></span><div class="lab-b"><button class="btn sm" data-step="-1">◀ 한 장면 앞</button><button class="btn sm" data-step="1">한 장면 뒤 ▶</button><button class="btn sm pri" id="fxSet" hidden>여기로 고치기</button></div><p class="hint" id="fxHint" style="margin:4px 0 0">위 영상을 한 장면씩 넘겨서 맞은 순간을 찾아요.</p></div>` : `<p class="hint">영상이 남아 있으면 공 맞은 순간도 고칠 수 있어요.</p>`}
      ${labelHTML(x, sessNow)}
      <div class="row" style="margin-top:10px">${fx.contact != null || fx.ball !== undefined ? `<button class="btn sm" id="fxUndo">맞은 순간 원래대로</button>` : ""}<button class="btn sm" id="fxOff">이 샷 빼기</button></div></details>`;
  sheet(el, true); el.scrollTop = 0;
  bindLabels(el, x, hooks); el.classList.remove("fixing");
  $("shotFix").ontoggle = () => { el.classList.toggle("fixing", $("shotFix").open); el.scrollTop = 0; if (P && !$("shotFix").open) { P.free(); dot.hidden = true; ball = null; f = x.contact; } };  // 고치는 동안은 영상과 고치기 단추만
  const P = playLoop($("shotVid"), sessNow, x, hooks, { pre: 1.0, post: 0.9 }), dot = document.createElement("i");
  let f = x.contact, ball = null;
  const again = () => { sheet(el, false); hooks.refresh(); };
  $("shotCoach").onclick = () => { sheet(el, false); hooks.coach(x.ci, x.i); };
  $("fxOff").onclick = () => { editFix(D.video, x.i, d => { d.excl = true; }); again(); };
  if ($("fxUndo")) $("fxUndo").onclick = () => { editFix(D.video, x.i, d => { delete d.contact; delete d.ball; delete d.airRes; }); again(); };
  if (!P) return;
  const box = $("shotVid").parentElement; dot.className = "fxdot"; dot.hidden = true; box.append(dot);
  const say = () => { const n = f - x.contact; $("fxAt").textContent = n ? `${Math.abs(n)}장면 ${n < 0 ? "앞" : "뒤"}` : "지금 자리"; $("fxSet").hidden = !n && !ball; $("fxHint").textContent = ball ? "공 위치를 표시했어요. '여기로 고치기'를 누르면 다시 채점해요." : "이제 영상 속 공을 눌러 주세요. 그래야 공과의 거리도 다시 재요."; };
  el.querySelectorAll("[data-step]").forEach(b => b.onclick = () => { if (P.held != null || +b.dataset.step) { f = Math.max(s0.a ?? 0, Math.min(s0.b ?? D.n - 1, P.held == null ? x.contact + +b.dataset.step : f + +b.dataset.step)); ball = null; dot.hidden = true; } P.hold(f); say(); });
  box.onclick = (e) => {
    if (P.held == null) return;
    const r = $("shotVid").getBoundingClientRect(), q = box.getBoundingClientRect();
    ball = [Math.round((e.clientX - r.left) / r.width * D.W * 10) / 10, Math.round((e.clientY - r.top) / r.height * D.H * 10) / 10];
    dot.style.left = e.clientX - q.left + "px"; dot.style.top = e.clientY - q.top + "px"; dot.hidden = false; say();
  };
  $("fxSet").onclick = () => { editFix(D.video, x.i, d => { if (f === s0.contact) delete d.contact; else d.contact = f; d.ball = ball; }); again(); };
}
// ---------- 판정이 맞나요? (2026-12-20, 정답 모으기) ----------
// 샷 종류 = 리포트와 같은 저장(tennis-fix-<영상> kindLabel, 틀리면 kind도 바꿔서 점수에 반영) → 리포트 '샷 종류 확인'과 같은 수치.
// 거리(가까움/알맞음/멂) = tennis-labels { "영상|샷번호": { sp: {auto, v, truth}, contact } }. 판정 기준 확인용(점수에는 안 씀). 팔꿈치 답(el)은 12/23부터 안 받음(전에 답한 것은 파일에 남음).
const L_KEY = "tennis-labels";
const loadL = () => { const v = load(L_KEY); return v && !Array.isArray(v) ? v : {}; };  // load()의 기본값은 배열이라 객체로
const KINDS = ["포핸드", "양손 백핸드", "한손 백핸드", "슬라이스", "서브", "스매시", "발리", "드롭샷", "공 넘기기"];
let sessNow = null;
const spAuto = (x) => x.m.spJ ?? null;  // 리포트 판정 그대로 (mid = 애매함)
const SP_TXT = { close: "가까움", mid: "가까움과 알맞음 사이", ok: "알맞음", far: "멂" };
function labelHTML(x, sess) {
  if (!sess || !x.video) return "";
  const L = loadL()[`${x.video}|${x.i}`] || {}, sa = spAuto(x);
  const kOk = x.kindLabel != null, row = (t, inner) => `<div class="lab-row"><span class="lab-t">${t}</span><div class="lab-b">${inner}</div></div>`;
  const pick = (grp, val, cur, txt, auto) => `<button class="btn sm${cur === val ? " pri" : ""}" data-lab="${grp}:${val}">${txt}${auto === val ? " (자동)" : ""}</button>`;
  return `<div class="labels"><div class="eyebrow">맞는 답을 눌러 주세요</div>
    ${row(`샷 종류 <em>자동: ${esc(x.kindAuto || x.kind)}</em>`, `<button class="btn sm${kOk && x.kindLabel === x.kindAuto ? " pri" : ""}" data-lab="kind:ok">맞아요</button>
      <select class="lab-sel" data-labsel="kind"><option value="">틀려요 → 정답 고르기</option>${KINDS.filter(k => k !== x.kindAuto).map(k => `<option${x.kindLabel === k ? " selected" : ""}>${k}</option>`).join("")}</select>`)}
    ${sa ? row(`공과 몸 사이 거리 <em>자동: ${SP_TXT[sa]}</em>`, ["close", "ok", "far"].map(v => pick("sp", v, L.sp && L.sp.truth, SP_TXT[v], sa)).join("")) : ""}
    ${x.m.air ? row(`공이 간 곳 <em>자동: ${airName(x.m.air.auto)}</em>`, AIR_ANS.map(([v, t]) => pick("air", v, airTold(x), t, x.m.air.auto)).join("")) : ""}
    <p class="hint lab-ok" style="margin:4px 0 0"></p></div>`;
}
function bindLabels(el, x, hooks) {
  if (!sessNow || !x.video) return;
  const key = `${x.video}|${x.i}`, said = (t) => { const p = el.querySelector(".lab-ok"); if (p) p.textContent = t; };
  const setKind = (label) => {  // 리포트와 같은 저장 형식
    const K = "tennis-fix-" + x.video; let fix = {}; try { fix = JSON.parse(localStorage.getItem(K) || "{}"); } catch (e) {}
    const d = fix[x.i] || {}; d.kindLabel = label; if (label === x.kindAuto) delete d.kind; else d.kind = label; fix[x.i] = d;
    try { localStorage.setItem(K, JSON.stringify(fix)); } catch (e) {}
    const all = loadL(), L = all[key] || { contact: x.contact }; L.kind = { auto: x.kindAuto || x.kind, truth: label }; all[key] = L; store(L_KEY, all);  // 정답 파일용
    devSave();
  };
  el.querySelectorAll("[data-lab]").forEach(b => b.onclick = () => {
    const [g, v] = b.dataset.lab.split(":");
    if (g === "air") { if (setAir(x, v)) { sheet(el, false); hooks.refresh && hooks.refresh(); return; } said("저장했어요. 고마워요!"); }
    else if (g === "kind") { setKind(x.kindAuto); x.kindLabel = x.kindAuto; if (x.kind !== x.kindAuto) { sheet(el, false); hooks.refresh && hooks.refresh(); return; } said("저장했어요. 고마워요!"); }  // 다른 종류로 고쳐 뒀던 샷이면 되돌려 다시 채점
    else {
      const all = loadL(), L = all[key] || { contact: x.contact };
      L[g] = { auto: spAuto(x), v: Math.round(x.m.sp * 1000) / 1000, truth: v };
      all[key] = L; store(L_KEY, all); said("저장했어요. 고마워요!"); devSave();
    }
    el.querySelectorAll(`[data-lab^="${g}:"]`).forEach(o => o.classList.toggle("pri", o === b));
  });
  const sel = el.querySelector("[data-labsel=kind]");
  if (sel) sel.onchange = () => { if (!sel.value) return; setKind(sel.value); said(`'${sel.value}'로 바꿨어요. 점수도 다시 계산해요.`); sheet(el, false); hooks.refresh && hooks.refresh(); };
}
// 설정 화면: 내가 확인한 판정 정확도 + 정답 CSV (기준 다시 잡을 때 씀)
const airAcc = (L) => { const all = L.filter(x => x.air && x.air.truth !== "skip"), a = all.filter(x => x.air.auto !== "none"); return { all: all.length, n: a.length, ok: a.filter(x => x.air.auto === x.air.truth).length }; };
export function labelStats() {
  let kOk = 0, kN = 0;
  for (const k of Object.keys(localStorage).filter(k => k.startsWith("tennis-fix-"))) {
    let f = {}; try { f = JSON.parse(localStorage.getItem(k) || "{}"); } catch (e) {}
    Object.values(f).forEach(d => { if (d.kindLabel != null) { kN++; if (!d.kind) kOk++; } });  // 정답이 자동과 같으면 kind를 안 바꿔 둠
  }
  const L = Object.values(loadL()), acc = (g) => { const a = L.filter(x => x[g] && x[g].auto && x[g].auto !== "mid"); return { n: a.length, ok: a.filter(x => x[g].auto === x[g].truth).length }; };
  return { kind: { n: kN, ok: kOk }, el: acc("el"), sp: acc("sp"), air: { ...airAcc(L) } };
}
// 정답 파일 보내기 (2026-12-20, 사용자 '폰에서 답하면 너한테 가나?'): 답은 이 폰 브라우저에만 있음 → 파일로 만들어 공유 창(카톡 나에게·구글 드라이브·메일)으로 보냄.
//  공유 창이 안 되는 브라우저는 내려받기. 샷 종류는 이 기능 전 답(tennis-fix에만 있음)도 넣음(자동값은 모르면 빈칸).
const L_COLS = ["video", "shot", "contact", "kind_auto", "kind_truth", "elbow_deg", "elbow_auto", "elbow_truth", "spacing_H", "spacing_auto", "spacing_truth", "air_auto", "air_truth", "air_kmh", "air_net_m", "air_over_m", "air_side_m"];
function labelRows() {
  const rows = [];
  const L = loadL();
  for (const k of Object.keys(localStorage).filter(k => k.startsWith("tennis-fix-"))) {
    let f = {}; try { f = JSON.parse(localStorage.getItem(k) || "{}"); } catch (e) {}
    for (const [i, d] of Object.entries(f)) { const key = `${k.slice(11)}|${i}`; if (d.kindLabel != null && !(L[key] && L[key].kind)) { L[key] = L[key] || {}; L[key].kind = { auto: d.kind ? "" : d.kindLabel, truth: d.kindLabel }; } }
  }
  for (const [k, x] of Object.entries(L)) { const [v, i] = k.split("|"); rows.push([v, +i, x.contact ?? "", x.kind ? x.kind.auto : "", x.kind ? x.kind.truth : "", x.el ? x.el.v : "", x.el ? x.el.auto : "", x.el ? x.el.truth : "", x.sp ? x.sp.v : "", x.sp ? x.sp.auto : "", x.sp ? x.sp.truth : "", ...(x.air && x.air.truth !== "skip" ? [x.air.auto, x.air.truth, x.air.kmh, x.air.net, x.air.over, x.air.side] : ["", "", "", "", "", ""])]); }
  return rows.filter(r => r.slice(3).some(v => v !== ""));  // 모르겠다고만 답한 샷은 뺌
}
// PC 개발판(dev_server.py, 127.0.0.1)에서는 답할 때마다 전체 답을 tennis-tool/tests/labels.json에 저장 (2026-12-21, 사용자 요청 'PC에서 답하면 바로 받기').
//  공개판(github.io)에서는 아무것도 안 함. 서버가 없거나 실패해도 조용히 넘어감(답은 localStorage에 그대로).
const DEV_HOST = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
function devSave() {
  if (!DEV_HOST) return;
  const rows = labelRows().map(r => Object.fromEntries(L_COLS.map((c, j) => [c, r[j]])));
  fetch("/tests/labels.json", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ saved: new Date().toISOString(), n: rows.length, rows }) }).catch(() => {});
}
export async function labelCSV() {
  const rows = [L_COLS, ...labelRows().map(r => [`"${r[0]}"`, ...r.slice(1)])];
  const d = new Date(), ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const file = new File(["\ufeff" + rows.map(r => r.join(",")).join("\n")], `테니스_판정정답_${ymd}.csv`, { type: "text/csv" });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "테니스 판정 정답" }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  download(file);
}
function sheet(el, on) {
  el.hidden = !on; $("dim").hidden = !on;
  if (!on) { el.querySelectorAll("video").forEach(v => v.pause()); const f = el._closed; el._closed = null; if (f) f(); }
}
document.addEventListener("click", (e) => {
  if (e.target.matches("[data-close]") || e.target.id === "dim") document.querySelectorAll(".bottom").forEach(b => sheet(b, false));
});

// ---------- 친구 공유 카드 (1080×1350 이미지) ----------
function loadImg(src) { return new Promise(r => { if (!src) return r(null); const i = new Image(); i.onload = () => r(i); i.onerror = () => r(null); i.src = src; }); }
function wrapText(ctx, text, x, y, maxW, lh, maxLines = 2) {
  let line = "", lines = 0;
  for (const ch of String(text)) {
    if (ctx.measureText(line + ch).width > maxW && line) { ctx.fillText(line, x, y); y += lh; line = ch; if (++lines >= maxLines - 1 && ctx.measureText(line).width > maxW) break; }
    else line += ch;
  }
  if (line) ctx.fillText(line, x, y);
  return y + lh;
}
async function drawCard(sess, hooks, withPhoto) {
  const S = sess.summary, W = 1080, H = 1350, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
  const c = cv.getContext("2d");
  const g = c.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#0f3d2a"); g.addColorStop(1, "#1b6b47");
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.fillStyle = "#d4f03c"; c.beginPath(); c.arc(110, 110, 44, 0, 7); c.fill();
  c.fillStyle = "#fff"; c.font = `800 46px ${FONT}`; c.fillText(sess.name ? `${sess.name}의 테니스 스윙` : "테니스 스윙 리포트", 180, 98);
  c.font = `500 32px ${FONT}`; c.globalAlpha = .8; c.fillText(`${sess.date.replace(/-/g, ".")} · 샷 ${S.nShots}개 자동 분석`, 180, 146); c.globalAlpha = 1;
  // 점수 고리
  const cx = 250, cy = 420, r = 150;
  c.lineWidth = 34; c.strokeStyle = "rgba(255,255,255,.16)"; c.beginPath(); c.arc(cx, cy, r, 0, 7); c.stroke();
  c.strokeStyle = "#d4f03c"; c.lineCap = "round"; c.beginPath(); c.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * Math.max(0.01, (S.avg || 0) / 100)); c.stroke();
  c.fillStyle = "#fff"; c.textAlign = "center"; c.font = `800 120px ${FONT}`; c.fillText(S.avg == null ? "–" : S.avg, cx, cy + 40);
  c.font = `600 30px ${FONT}`; c.fillText("평균 샷 점수", cx, cy + 90);
  const P = sess.prev, up = P && cmpAvg(P, makeEntry(sess)) === "up" ? S.avg - P.avg : null;  // 확실히 오른 때만
  if (up) { c.fillStyle = "#d4f03c"; c.font = `800 34px ${FONT}`; c.fillText(`지난번보다 ▲ ${up}점`, cx, cy + 230); }
  else if (S.grade) { c.fillStyle = "#d4f03c"; c.font = `800 34px ${FONT}`; c.fillText(S.grade, cx, cy + 230); }
  c.textAlign = "left"; c.fillStyle = "#fff";
  // 사진
  const best = bestShot(S.shots);
  const ph = withPhoto && best ? await loadImg(hooks.shotImg(best.ci, best.i)) : null;
  if (ph) {
    const x = 500, y = 250, s = 500;
    c.save(); c.beginPath(); c.roundRect ? c.roundRect(x, y, s, s, 36) : c.rect(x, y, s, s); c.clip(); c.drawImage(ph, x, y, s, s); c.restore();
    c.fillStyle = "rgba(0,0,0,.55)"; c.fillRect(x, y + s - 70, s, 70);
    c.fillStyle = "#fff"; c.font = `700 30px ${FONT}`; c.fillText(`베스트 샷 · ${best.kind} ${best.score}점`, x + 24, y + s - 24);
  } else {
    c.fillStyle = "#d4f03c"; c.font = `800 52px ${FONT}`; c.fillText(S.grade || "", 520, 400);
    c.fillStyle = "#fff"; c.font = `500 34px ${FONT}`; c.fillText(`점수 낸 샷 ${S.nScored}구`, 520, 460);
  }
  // 과제 막대
  const bar = (y, label, pct, note) => {
    c.fillStyle = "#fff"; c.font = `700 36px ${FONT}`; c.fillText(label, 80, y);
    c.textAlign = "right"; c.font = `800 44px ${FONT}`; c.fillText(pct == null ? "–" : pct + "%", W - 80, y); c.textAlign = "left";
    c.fillStyle = "rgba(255,255,255,.18)"; c.fillRect(80, y + 24, W - 160, 22);
    if (pct != null) { c.fillStyle = pct >= GOAL ? "#d4f03c" : "#fbbf77"; c.fillRect(80, y + 24, (W - 160) * pct / 100, 22); }
    c.fillStyle = "#fff"; c.fillRect(80 + (W - 160) * GOAL / 100 - 2, y + 14, 4, 42);
    c.font = `500 26px ${FONT}`; c.globalAlpha = .8; c.fillText(note, 80, y + 92); c.globalAlpha = 1;
  };
  const tst = taskState(), tck = checksOf(S);
  tst.cur.forEach((id, k) => { const v = tck[id]; bar(860 + 160 * k, TASKS[id].label, v.pct, v.pct == null ? "이번엔 판정 못 함" : `${v.pct >= GOAL ? "목표 달성" : "목표 " + GOAL + "%까지 " + (GOAL - v.pct) + "%p"} · ${TASKS[id].unit} ${v.n}구`); });
  // 잘한 점 / 이번 주 훈련
  c.fillStyle = "#fff"; c.font = `700 32px ${FONT}`;
  let y = 1180;
  const won = sess.won && `${sess.won.icon} ${sess.won.t}!`;
  if (won && tst.cur.length < 2) {  // 과제가 하나면 막대 아래 빈자리에 크게
    c.font = `800 40px ${FONT}`; const w = Math.min(W - 160, c.measureText(won).width + 72);
    c.fillStyle = "#d4f03c"; c.beginPath(); c.roundRect ? c.roundRect(80, 1010, w, 84, 42) : c.rect(80, 1010, w, 84); c.fill();
    c.fillStyle = "#16211b"; c.fillText(won, 116, 1066, w - 72); c.font = `700 32px ${FONT}`; c.fillStyle = "#fff";
  }
  if (won && tst.cur.length >= 2) y = wrapText(c, won, 80, y, W - 160, 42, 1);
  else if (S.goods[0]) { c.fillStyle = "#d4f03c"; c.fillText("✓", 80, y); c.fillStyle = "#fff"; y = wrapText(c, S.goods[0].t[0], 130, y, W - 210, 42, 1); }
  const fo = sess.focus || S.top[0];
  if (fo && fo.title) { c.fillStyle = "#fbbf77"; c.fillText("→", 80, y); c.fillStyle = "#fff"; wrapText(c, "이번 주 훈련: " + fo.title, 130, y, W - 210, 42, 1); }
  c.font = `500 22px ${FONT}`; c.globalAlpha = .6; c.fillText("영상으로 자동 채점한 결과예요", 80, H - 40); c.globalAlpha = 1;
  return cv;
}
export async function openShare(sess, hooks) {
  const el = $("shareSheet");
  const draw = async () => { const cv = await drawCard(sess, hooks, $("sharePhoto").checked); $("shareImg").src = cv.toDataURL("image/png"); return cv; };
  sheet(el, true);
  let cv = await draw();
  $("sharePhoto").onchange = async () => { cv = await draw(); };
  const fileOf = () => new Promise(r => cv.toBlob(b => r(new File([b], `테니스리포트_${sess.date}_${stamp()}.png`, { type: "image/png" })), "image/png"));
  const text = `${sess.name ? sess.name + "의 " : ""}테니스 스윙 ${md(sess.date)} · 평균 ${sess.summary.avg ?? "–"}점`;
  $("shareGo").onclick = async () => {
    const f = await fileOf();
    if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: "테니스 스윙 리포트", text }); } catch (e) {} }
    else download(f);
  };
  $("shareSave").onclick = async () => download(await fileOf());
}
function download(f) { const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); }

// ---------- 기록 탭 ----------
// 과제별 작은 선 그래프(한 그래프에 한 계열, 목표선 점선). 점을 누르면 그날 값이 아래에 나옴. 샘플 3구 미만은 속 빈 점.
// 연습과 게임이 다 있으면 선 두 개(연습 초록 실선·동그라미, 게임 파랑 점선·네모, 2026-12-26). 점마다 g = 그날 게임 값 {v, n}
const C2 = { prac: "#177a4c", game: "#2a78d6" };
function lineChart(id, title, pts, { goal = null, unit = "%" } = {}) {
  if (pts.some(p => p.g)) return lineChart2(id, title, pts, goal, unit);
  const W = 340, H = 150, L = 34, R = 14, T = 12, B = 24, n = pts.length;
  const xs = (i) => n === 1 ? (L + W - R) / 2 : L + (W - L - R) * i / (n - 1), ys = (v) => T + (H - T - B) * (1 - v / 100);
  const ok = pts.map((p, i) => ({ ...p, i })).filter(p => p.v != null);
  let path = "", pen = false;
  pts.forEach((p, i) => { if (p.v == null) { pen = false; return; } path += `${pen ? "L" : "M"}${xs(i).toFixed(1)},${ys(p.v).toFixed(1)}`; pen = true; });
  const last = ok[ok.length - 1];
  const lbl = (i) => `<text x="${xs(i)}" y="${H - 6}" font-size="10" fill="#5f6d65" text-anchor="middle">${md(pts[i].date)}</text>`;
  const xl = n <= 4 ? pts.map((_, i) => lbl(i)).join("") : lbl(0) + lbl(Math.floor((n - 1) / 2)) + lbl(n - 1);
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)} 추이">
    ${[0, 50, 100].map(v => `<line x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}" stroke="#e3e8e2"/><text x="${L - 6}" y="${ys(v) + 3}" font-size="10" fill="#5f6d65" text-anchor="end">${v}</text>`).join("")}
    ${goal != null ? `<line x1="${L}" x2="${W - R}" y1="${ys(goal)}" y2="${ys(goal)}" stroke="#16211b" stroke-dasharray="4 4" stroke-width="1"/><text x="${W - R}" y="${ys(goal) - 4}" font-size="10" fill="#16211b" text-anchor="end">목표 ${goal}${unit}</text>` : ""}
    <path d="${path}" fill="none" stroke="#1b6b47" stroke-width="2" stroke-linejoin="round"/>
    ${ok.map(p => `<circle cx="${xs(p.i)}" cy="${ys(p.v)}" r="5" fill="${p.n != null && p.n < 3 ? "#fff" : "#1b6b47"}" stroke="#fff" stroke-width="2"/>${p.n != null && p.n < 3 ? `<circle cx="${xs(p.i)}" cy="${ys(p.v)}" r="4" fill="none" stroke="#1b6b47" stroke-width="2"/>` : ""}`).join("")}
    ${last ? `<text x="${Math.min(xs(last.i), W - R - 2)}" y="${last.v > 90 ? ys(last.v) + 18 : ys(last.v) - 10}" font-size="12" font-weight="700" fill="#16211b" text-anchor="${n > 1 ? "end" : "middle"}">${last.v}${unit}</text>` : ""}
    ${xl}
    ${pts.map((_, i) => `<rect data-i="${i}" x="${xs(i) - (n > 1 ? (W - L - R) / (n - 1) / 2 : 40)}" y="0" width="${n > 1 ? (W - L - R) / (n - 1) : 80}" height="${H - B}" fill="transparent"/>`).join("")}
  </svg>`;
  return `<div class="card chart" id="${id}"><h3>${esc(title)}</h3>${svg}<div class="note">${ok.length ? "점을 누르면 그날 값을 보여 줘요" + (pts.some(p => p.n != null && p.n < 3) ? " · 속 빈 점 = 3구 미만" : "") : "아직 판정한 기록이 없어요"}</div></div>`;
}
function lineChart2(id, title, pts, goal, unit) {
  const W = 340, H = 150, L = 34, R = 46, T = 12, B = 24, n = pts.length;
  const xs = (i) => n === 1 ? (L + W - R) / 2 : L + (W - L - R) * i / (n - 1), ys = (v) => T + (H - T - B) * (1 - v / 100);
  const S = [["prac", pts.map((p, i) => ({ v: p.v, n: p.n, i }))], ["game", pts.map((p, i) => ({ v: p.g ? p.g.v : null, n: p.g ? p.g.n : 0, i }))]].map(([m, a]) => [m, a.filter(p => p.v != null)]);
  const lbl = (i) => `<text x="${xs(i)}" y="${H - 6}" font-size="10" fill="#5f6d65" text-anchor="middle">${md(pts[i].date)}</text>`;
  const ends = S.map(([m, a]) => a.length ? { m, v: a[a.length - 1].v, x: xs(a[a.length - 1].i), y: ys(a[a.length - 1].v) } : null).filter(Boolean);
  if (ends.length === 2 && Math.abs(ends[0].y - ends[1].y) < 13) { const [u, d] = ends[0].y <= ends[1].y ? ends : [ends[1], ends[0]], mid = (u.y + d.y) / 2; u.y = mid - 6.5; d.y = mid + 6.5; }  // 이름표가 겹치지 않게
  const mark = (m, p) => m === "prac" ? `<circle cx="${xs(p.i)}" cy="${ys(p.v)}" r="4.5" fill="${p.n < 3 ? "#fff" : C2.prac}" stroke="${p.n < 3 ? C2.prac : "#fff"}" stroke-width="2"/>` : `<rect x="${xs(p.i) - 4.5}" y="${ys(p.v) - 4.5}" width="9" height="9" rx="1.5" fill="${p.n < 3 ? "#fff" : C2.game}" stroke="${p.n < 3 ? C2.game : "#fff"}" stroke-width="2"/>`;
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)} 추이, 연습과 게임 따로">
    ${[0, 50, 100].map(v => `<line x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}" stroke="#e3e8e2"/><text x="${L - 6}" y="${ys(v) + 3}" font-size="10" fill="#5f6d65" text-anchor="end">${v}</text>`).join("")}
    ${goal != null ? `<line x1="${L}" x2="${W - R}" y1="${ys(goal)}" y2="${ys(goal)}" stroke="#16211b" stroke-dasharray="1 4" stroke-width="1"/><text x="${W - R}" y="${T - 2}" font-size="10" fill="#5f6d65" text-anchor="end">점선 = 목표 ${goal}${unit}</text>` : ""}
    ${S.map(([m, a]) => `<path d="${a.map((p, k) => `${k ? "L" : "M"}${xs(p.i).toFixed(1)},${ys(p.v).toFixed(1)}`).join("")}" fill="none" stroke="${C2[m]}" stroke-width="2" stroke-linejoin="round"${m === "game" ? ' stroke-dasharray="5 4"' : ""}/>${a.map(p => mark(m, p)).join("")}`).join("")}
    ${ends.map(e => `<text x="${W - R + 9}" y="${e.y + 4}" font-size="12" font-weight="700" fill="#16211b">${e.v}${unit}</text>`).join("")}
    ${n <= 4 ? pts.map((_, i) => lbl(i)).join("") : lbl(0) + lbl(Math.floor((n - 1) / 2)) + lbl(n - 1)}
    ${pts.map((_, i) => `<rect data-i="${i}" x="${xs(i) - (n > 1 ? (W - L - R) / (n - 1) / 2 : 40)}" y="0" width="${n > 1 ? (W - L - R) / (n - 1) : 80}" height="${H - B}" fill="transparent"/>`).join("")}
  </svg>`;
  return `<div class="card chart" id="${id}"><h3>${esc(title)}</h3><div class="legend"><span><svg viewBox="0 0 24 10" width="24" height="10" aria-hidden="true"><path d="M0 5H24" stroke="${C2.prac}" stroke-width="2"/><circle cx="12" cy="5" r="4" fill="${C2.prac}"/></svg>연습</span><span><svg viewBox="0 0 24 10" width="24" height="10" aria-hidden="true"><path d="M0 5H24" stroke="${C2.game}" stroke-width="2" stroke-dasharray="5 4"/><rect x="8" y="1" width="8" height="8" rx="1.5" fill="${C2.game}"/></svg>게임</span></div>${svg}<div class="note">점을 누르면 그날 값을 보여 줘요${S.some(([, a]) => a.some(p => p.n < 3)) ? " · 속 빈 점 = 3구 미만" : ""}</div></div>`;
}
function bindChart(id, pts, fmt) {
  const el = $(id); if (!el) return;
  el.querySelectorAll("rect[data-i]").forEach(r => {
    const show = () => { const p = pts[+r.dataset.i]; el.querySelector(".note").textContent = fmt(p); };
    r.addEventListener("click", show); r.addEventListener("pointerenter", show);
  });
}
// 기록 지키기 칸. 기록이 없는 새 폰에서도 불러오기는 보여야 함 (2026-12-26, 전에는 기록이 있을 때만 나와서 폰을 바꾸면 불러올 수 없었음)
const backupHTML = (some) => `<div class="card"><h2>${some ? "기록 지키기" : "다른 폰에서 쓰던 기록이 있나요?"}</h2><p class="muted" style="margin:0 0 8px">${some ? "기록은 이 폰 브라우저에만 있어요. 폰을 바꾸거나 브라우저 데이터를 지우면 사라지니 가끔 백업해 두세요. 영상과 사진은 들어가지 않아요." : "전에 만든 백업 파일을 불러오면 점수와 성장 기록이 그대로 이어져요."}</p>
      <div class="row">${some ? `<button class="btn" id="bkSave" style="flex:1">백업 파일 만들기</button>` : ""}<label class="btn" style="flex:1;text-align:center">백업 불러오기<input type="file" id="bkLoad" accept=".json,application/json" hidden></label></div><p class="hint" id="bkMsg" style="margin:8px 0 0"></p></div>`;
function bindBackup(onChange, lib) {
  if ($("bkSave")) $("bkSave").onclick = backupSave;
  $("bkLoad").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { const n = await backupLoad(f); renderHomeTasks(); renderHistory(onChange, lib); $("bkMsg").textContent = `불러왔어요. 기록 ${n}개가 있어요. 설정은 앱을 다시 열면 바뀌어요.`; } catch (err) { $("bkMsg").textContent = "백업 파일을 읽지 못했어요: " + err.message; } };
}
export function niceTitle(t) {
  const m = /^20\d{6}[_-]?(\d{2})(\d{2})(?:\d{2})?(?!\d)(.*)$/.exec(t || ""), h = m ? +m[1] : 99;
  if (m && h < 24 && +m[2] < 60) return `${h < 12 ? "오전" : "오후"} ${h % 12 || 12}:${m[2]}${m[3].replace(/^[_\s]+/, " ").replace(/_/g, " ").replace(/\s+$/, "")}`;
  return String(t || "").replace(/^\d{4}-\d{2}-\d{2} (?=영상 )/, "");
}
export function renderHistory(onChange = () => {}, lib = null) {  // lib = {has(key), open(key), del(key)}: 저장된 분석 결과 (app.js)
  const all = loadHistory(), H = once(all), P = practice(), box = $("histBody");  // all = 목록에 보여 줄 전부, H = 겹치는 것을 뺀 것
  if (!H.length) {
    box.innerHTML = `<div class="card"><h2>아직 기록이 없어요</h2><p class="muted" style="margin:0">영상을 분석하면 날짜별로 과제 달성률이 여기에 쌓여요. 매번 같은 자리에서 찍으면 변화를 믿을 수 있어요.</p></div>`
      + (P.length ? `<div class="card"><h2>훈련 기록</h2><p class="muted" style="margin:0">최근 7일 ${weekPractice().length}회</p></div>` : "") + backupHTML(false);
    bindBackup(onChange, lib); return;
  }
  // 그래프는 날마다 한 점(같은 날 기록은 샷 수대로 합침), 지금 채점 기준으로 잰 기록만 (2026-12-22). HG = 그 종류를 가장 최근에 찍은 자리의 기록만 (2026-12-26)
  const st = taskState(), HC = comparable(H), nOld = H.length - HC.length;
  // 연습과 게임이 다 있으면 따로 모음(g = 게임, 2026-12-26)
  const two = bothModes(HC), seat = {}; for (const e of HC) seat[modeOf(e)] = placeOf(e);
  const HG = HC.filter(e => placeOf(e) === seat[modeOf(e)]), nSide = HC.length - HG.length;
  const dayOf = (E, get, k) => { const m = new Map(); for (const e of E) { const c = get(e); const d = m.get(e.date) || { date: e.date, n: 0, sum: 0 }; if (c && c.n) { d.n += c.n; d.sum += c.sum; } m.set(e.date, d); } return [...m.values()].map(d => ({ date: d.date, n: d.n, ok: d.sum, v: d.n ? Math.round(k * d.sum / d.n) : null })); };
  const byDay = (get, k) => {
    if (!two) return dayOf(HG, get, k);
    const [a, b] = Object.keys(MODES).map(m => new Map(dayOf(HG.filter(e => modeOf(e) === m), get, k).map(d => [d.date, d]))), no = { n: 0, ok: 0, v: null };
    return [...new Set(HG.map(e => e.date))].map(date => ({ date, ...no, ...a.get(date), g: b.get(date) || no }));
  };
  const series = st.cur.map(id => byDay(e => { const c = ckOf(e)[id]; return { n: c.n, sum: okOf(c) }; }, 100));
  const sc = byDay(e => ({ n: e.avg == null ? 0 : e.scored, sum: (e.avg || 0) * e.scored }), 1);
  const SK = allSkills(H).sort((a, b) => (st.cur.includes(b.id) - st.cur.includes(a.id)) || b.stage - a.stage), W = week(H, P), ach = achievements(H).reverse(), upOf = (r) => SK.flatMap(s => Object.keys(MODES).filter(m => s.by[m].cmp === r).map(m => ({ ...s, ...s.by[m], m }))), ups = upOf("up"), ups2 = upOf("up?");
  const nameOf = (s) => `${esc(TASKS[s.id].label)}${s.both ? ` [${MODES[s.m]}]` : ""}`, GP = two ? SK.filter(s => s.both && s.id !== "bhSpace" && s.by.prac.n >= STAGE_MIN && s.by.game.n >= STAGE_MIN && s.by.prac.place === s.by.game.place) : [], worst = gaps(GP)[0], RG = runGap(H, ckOf);
  const cut = ach.length > 6 ? 5 : 6;
  // 기록 탭 순서 (2026-12-31): 내 성장(지금 과제만 펼침) → 분석 기록(최근 3개) → 나머지. 전에는 '결과 보기'가 3화면 넘게 아래였음
  const was = new Set([...box.querySelectorAll("details[data-h][open]")].map(d => d.dataset.h));  // 다시 그려도 펼친 칸 그대로 (연습·게임 바꾸기, 지우기)
  const SHOW = 3, rest = SK.filter(s => !st.cur.includes(s.id)), skHTML = (s) => `<div class="sk"><div class="head"><span class="lab">${st.cur.includes(s.id) ? "▶ " : ""}${esc(TASKS[s.id].label)}${isDone(s.id, st) ? " 🎓" : ""}${hasStar(s.id, H) ? " 🌟" : ""}</span><span class="v">${nowTwo(s)}</span></div>${stageBar(s)}<div class="sub"><b>${s.need > 0 ? `단계까지 ${s.need}구` : (s.below ? "최고 기록: " : "") + STAGES[s.stage].name}</b> · ${growTxt(s, true)}${s.both ? `<br>${growTxt(s, true, s.mode === "prac" ? "game" : "prac")}` : ""}</div></div>`;
  // 목록 한 줄. 이름에 든 날짜·시각은 '오후 4:22'처럼 (파일 이름 그대로는 읽기 어려움)
  const rows = [...all].reverse().map(e => `<li><div class="grow"><div class="t"><span>${md(e.date)} · ${esc(niceTitle(e.title))}</span>${modeBtns(e.key, modeOf(e))}</div>
        <div class="s">평균 ${e.avg ?? "–"}점 · ${st.cur.map((id, k) => `${NO[k]} ${ckOf(e)[id].pct ?? "–"}% (${ckOf(e)[id].n}구) · `).join("")}샷 ${e.shots}개${H.includes(e) ? "" : `<br>같은 영상이 든 기록이 또 있어서 성장에는 한 번만 셌어요`}</div></div>
        ${lib && lib.has(e.key) ? `<button class="btn sm pri" data-open="${esc(e.key)}">결과 보기</button>` : ""}
        <details data-h="d:${esc(e.key)}"><summary>그날 피드백 · 지우기</summary>${e.top.length ? `<p style="margin:6px 0">이번 주 훈련: <b>${esc(e.top[0].title)}</b> (샷당 −${e.top[0].avg}점)</p>` : ""}${e.goods.length ? `<p style="margin:4px 0">✓ ${e.goods.map(esc).join(" · ")}</p>` : ""}${e.bads.length ? `<p style="margin:4px 0">! ${e.bads.map(esc).join(" · ")}</p>` : ""}<button class="btn sm" data-del="${esc(e.key)}" style="margin-top:6px">이 기록 지우기</button></details></li>`);
  box.innerHTML = `
    <div class="tiles">
      <div class="tile"><div class="l">분석한 샷</div><div class="v">${H.reduce((a, e) => a + (e.shots || 0), 0)}구</div><div class="s">${md(H[0].date)} 부터</div></div>
      <div class="tile"><div class="l">훈련한 날</div><div class="v">${new Set(P.map(p => p.date)).size}일</div><div class="s">이번 주 ${W.train}/${WEEK_GOAL}일</div></div>
      <div class="tile"><div class="l">이어 온 주</div><div class="v">${W.streak}주</div><div class="s">${W.on ? "이번 주도 이어 가는 중" : W.streak ? "이번 주에 훈련하면 이어져요" : "이번 주부터 시작해요"}</div></div>
    </div>
    <div class="card"><div class="eyebrow">내 성장 · 처음과 지금</div>
      <p class="grsum">${ups.length ? `<b>${ups.map(nameOf).join(", ")}</b> 확실히 늘었어요!` : ups2.length ? `<b>${ups2.map(nameOf).join(", ")}</b> 늘고 있는 것 같아요. 샷이 더 모이면 확실해져요.` : SK.some(s => Object.values(s.by).some(p => p.cmp !== "none")) ? "꾸준히 쌓는 중이에요. 우연이 아니라고 볼 만큼 달라지면 여기에 알려 드려요." : "다른 날 찍은 영상을 하나 더 분석하면 처음과 지금을 비교해 드려요."}</p>
      ${SK.filter(s => st.cur.includes(s.id)).map(skHTML).join("")}${rest.length ? (rest.length === SK.length ? rest.map(skHTML).join("") : `<details class="hmore" data-h="sk"><summary>다른 항목 ${rest.length}개 더 보기</summary>${rest.map(skHTML).join("")}</details>`) : ""}
      <p class="hint" style="margin:8px 0 0">%는 최근 약 30구를 모은 성공률이에요. 30구보다 적으면 운에 따라 크게 달라져요. 막대는 지금까지 오른 최고 단계예요. 🎓 = 졸업, 🌟 = 게임에서도 성공.${two ? " 연습은 연습끼리, 게임은 게임끼리 비교해요." : ""}${nSide ? ` 찍은 자리가 다른 기록 ${nSide}개는 비교와 그래프에서 뺐어요.` : ""}${nOld ? ` 저장된 결과가 없는 예전 기록 ${nOld}개는 채점 기준이 달라서 비교에서 뺐어요.` : ""}</p></div>
    <div class="card"><div class="spread"><h2 style="margin:0">분석 기록</h2><button class="btn sm" id="hCsv">CSV 저장</button></div>
      <ul class="list hist">${rows.slice(0, SHOW).join("")}</ul>${rows.length > SHOW ? `<details class="hmore" data-h="rec"><summary>이전 기록 ${rows.length - SHOW}개 더 보기</summary><ul class="list hist">${rows.slice(SHOW).join("")}</ul></details>` : ""}
      <p class="hint">기록과 분석 결과는 이 폰 브라우저에만 저장돼요. '결과 보기'로 그때 결과와 영상을 다시 볼 수 있어요. 영상이 지워졌으면 한 번만 다시 골라 주면 돼요.</p></div>
    ${GP.length ? `<div class="card"><div class="eyebrow">연습과 게임</div><p class="grsum">${worst ? `연습보다 게임에서 가장 많이 떨어지는 것은 <b>${esc(TASKS[worst.id].label)}</b>예요. ${worst.prac.pct >= GOAL ? "연습에서는 이미 되니까, 점수를 세면서 연습해 봐요." : "다음 게임에서는 이것 하나만 떠올려 봐요."}` : "게임에서 확실히 떨어지는 것은 아직 없어요. 샷이 더 모이면 분명해져요."}</p>
      <table class="pg"><thead><tr><th></th><th>연습</th><th>게임</th></tr></thead><tbody>${GP.map(s => `<tr${worst && worst.id === s.id ? ' class="on"' : ""}><th>${esc(TASKS[s.id].label)}</th><td>${s.by.prac.now.pct}%</td><td>${s.by.game.now.pct}%</td></tr>`).join("")}</tbody></table>
      <p class="hint" style="margin:8px 0 0">게임은 공이 더 까다로워서 연습보다 낮게 나오기 쉬워요.</p></div>` : ""}
    ${RG ? `<div class="card"><div class="eyebrow">공과 몸 사이 거리 · 언제 떨어지나</div>${runHTML(RG)}</div>` : ""}
    <div id="thenNow"></div>
    ${(() => { const e = [...H].reverse().find(x => x.pro && x.pro.length); if (!e) return ""; let basis = null; try { basis = JSON.parse(localStorage.getItem(B_KEY)); } catch (err) {} return `<details class="card fold" data-h="pro"><summary><b>선수와 비교</b><span>${md(e.date)} 영상</span></summary><div>${proHTML({ pro: e.pro, basis })}</div></details>`; })()}
    <div class="card"><div class="eyebrow">이룬 것 ${ach.length}</div>${ach.slice(0, cut).map(m => mileHTML({ ...m, s: `${md(m.date)} · ${m.s}` })).join("")}${ach.length > cut ? `<details data-h="ach"><summary class="hint">이전 것 ${ach.length - cut}개 더 보기</summary>${ach.slice(cut).map(m => mileHTML({ ...m, s: `${md(m.date)} · ${m.s}` })).join("")}</details>` : ""}</div>
    ${st.cur.map((id, k) => lineChart("chTask" + k, `과제 ${NO[k]} ${TASKS[id].label} %`, series[k], { goal: GOAL })).join("")}
    ${lineChart("chSc", "평균 샷 점수", sc, { unit: "점" })}
    ${backupHTML(true)}
    ${P.length ? `<div class="card"><h2>훈련 기록</h2><ul class="list">${[...P].reverse().slice(0, 14).map(p => `<li><div class="grow"><div class="t">${md(p.date)}</div><div class="s">${esc(p.title)}</div></div></li>`).join("")}</ul></div>` : ""}`;
  box.querySelectorAll("details[data-h]").forEach(d => { if (was.has(d.dataset.h)) d.open = true; });
  const pair = (p, f) => `${md(p.date)} · ${[["연습", p], ["게임", p.g]].filter(x => x[1].v != null).map(([t, q]) => `${t} ${f(q)}`).join(" · ") || "판정 못 함"}`;
  st.cur.forEach((id, k) => bindChart("chTask" + k, series[k], (p) => p.g ? pair(p, q => `${q.v}% (${q.n}구)`) : p.v == null ? `${md(p.date)} · 판정 못 함` : `${md(p.date)} · ${p.v}% (${TASKS[id].unit} ${p.n}구 중 ${p.ok}구)`));
  bindChart("chSc", sc, (p) => p.g ? pair(p, q => `${q.v}점 (${q.n}구)`) : p.v == null ? `${md(p.date)} · 점수 없음` : `${md(p.date)} · ${p.v}점 (점수 낸 샷 ${p.n}구)`);
  box.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { const y = $("histBody").scrollTop; setMode(b.dataset.key, b.dataset.mode); renderHomeTasks(); renderHistory(onChange, lib); $("histBody").scrollTop = y; });
  if (lib && lib.photo) thenNow(HC, ups, lib);
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    if (!confirm("이 기록을 지울까요? 되돌릴 수 없어요.")) return;
    store(H_KEY, load(H_KEY).filter(x => x.key !== b.dataset.del)); if (lib) lib.del(b.dataset.del); renderHistory(onChange, lib); onChange();
  });
  box.querySelectorAll("[data-open]").forEach(b => b.onclick = () => lib.open(b.dataset.open));
  bindBackup(onChange, lib);
  $("hCsv").onclick = () => {
    const MORE = ["thru", "over", "head", "serve"];
    const rows = [["date", "title", "clips", "shots", "scored", "avg_score", "bh_ok_pct", "bh_n", "spacing_all_pct", "spacing_n", "finish_pct", "finish_n", "knee_pct", "knee_n", "top_drill", "yaw_median", "mode", ...MORE.flatMap(id => [id + "_pct", id + "_n"])]]
      .concat(H.map(e => { const c = ckOf(e); return [e.date, `"${String(e.title || "").replace(/"/g, '""')}"`, e.clips, e.shots, e.scored, e.avg ?? "", e.bh.pct ?? "", e.bh.n, e.sp.pct ?? "", e.sp.n, c.finish.pct ?? "", c.finish.n, c.knee.pct ?? "", c.knee.n, `"${e.top[0] ? e.top[0].title : ""}"`, e.yaw ?? "", modeOf(e), ...MORE.flatMap(id => [c[id].pct ?? "", c[id].n])]; }));
    download(new File(["﻿" + rows.map(r => r.join(",")).join("\n")], "테니스_과제기록.csv", { type: "text/csv" }));
  };
}

// 그때와 지금: 확실히 늘어난 항목만, 처음 무렵 못 한 장면과 최근 잘한 장면을 나란히 (사진은 저장된 결과에서 읽음)
async function thenNow(H, ups, lib) {
  const box = $("thenNow"); if (!box) return;
  for (const s of ups) {
    const E = H.filter(e => e.pics && e.pics[s.id] && modeOf(e) === s.m && placeOf(e) === s.place), a = E.find(e => e.pics[s.id].b), b = [...E].reverse().find(e => e.pics[s.id].g);
    if (!a || !b || a.date >= b.date) continue;
    const [pa, pb] = await Promise.all([lib.photo(a.pics[s.id].b), lib.photo(b.pics[s.id].g)]);
    if (!pa || !pb || !box.isConnected) continue;
    box.innerHTML = `<div class="card"><div class="eyebrow">그때와 지금 · ${esc(TASKS[s.id].label)}</div><div class="duo"><figure>${img(pa, "처음 무렵")}<figcaption>${md(a.date)} 고칠 점이 있던 샷</figcaption></figure><figure>${img(pb, "최근")}<figcaption>${md(b.date)} 잘한 샷</figcaption></figure></div>
      <p class="hint" style="margin:8px 0 0">성공률 ${s.first.pct}% → ${s.now.pct}%</p></div>`;
    return;
  }
}
// 백업: 기록·훈련·과제·설정·정답·고친 내용 (영상·사진·결과 저장본은 뺌). 불러오기 = 기록은 합치고, 과제·설정은 이 폰에 없을 때만 넣음
const BK_SKIP = [D_KEY, B_KEY, "tennis-speed", "tennis-install-hide", "tennis-videos", "tennis-coach-said"];
async function backupSave() {
  const data = {}; for (const k of Object.keys(localStorage)) if (k.startsWith("tennis-") && !BK_SKIP.includes(k)) data[k] = localStorage.getItem(k);
  const f = new File([JSON.stringify({ app: "tennis-coach", v: 1, saved: new Date().toISOString(), data })], `테니스_기록백업_${today().replace(/-/g, "")}.json`, { type: "application/json" });
  if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f], title: "테니스 기록 백업" }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
  download(f);
}
async function backupLoad(file) {
  let b = null; try { b = JSON.parse(await file.text()); } catch (e) {} if (!b || b.app !== "tennis-coach" || !b.data) throw new Error("이 앱의 백업 파일이 아니에요");
  const arr = (s) => { const v = JSON.parse(s); if (!Array.isArray(v)) throw new Error("기록 형식이 달라요"); return v; };
  const H = b.data[H_KEY] ? arr(b.data[H_KEY]).filter(e => e && e.key && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.saved && e.bh && e.sp && Array.isArray(e.top) && Array.isArray(e.goods) && Array.isArray(e.bads)) : [], P = b.data[P_KEY] ? arr(b.data[P_KEY]).filter(p => p && p.id && /^\d{4}-\d{2}-\d{2}$/.test(p.date)) : [];
  const mine = load(H_KEY), has = new Set(mine.map(e => e.key)), mp = practice(), hp = new Set(mp.map(p => p.date + p.id));
  store(H_KEY, mine.concat(H.filter(e => !has.has(e.key)))); store(P_KEY, mp.concat(P.filter(p => !hp.has(p.date + p.id))));
  // 별·졸업·답은 이 폰에 이미 있어도 합침 (2026-12-26, 앱을 열기만 해도 빈 별 목록이 생겨서 백업의 별과 졸업이 사라졌음). 이 폰에 기록이 없었으면 과제는 백업 것 그대로
  const obj = (k) => { try { const v = JSON.parse(b.data[k] || "null"); return v && typeof v === "object" && !Array.isArray(v) ? v : null; } catch (e) { return null; } };
  const S = obj(S_KEY); if (S) { const my = stars0(); for (const [id, x] of Object.entries(S)) if (x && x.date && (!my[id] || x.date < my[id].date)) my[id] = x; store(S_KEY, my); }
  const T = obj(T_KEY); if (T && Array.isArray(T.cur)) { const my = mine.length && localStorage.getItem(T_KEY) ? taskState() : null; if (!my) store(T_KEY, T); else { const add = (T.done || []).filter(d => d && d.id && !my.done.some(q => q.id === d.id) && !my.cur.includes(d.id)); if (add.length) setTaskState({ ...my, done: add.concat(my.done) }); } }
  const L = obj(L_KEY); if (L) store(L_KEY, { ...L, ...loadL() });
  for (const [k, v] of Object.entries(b.data)) if (k.startsWith("tennis-") && k !== H_KEY && k !== P_KEY && !BK_SKIP.includes(k) && typeof v === "string" && localStorage.getItem(k) == null) localStorage.setItem(k, v);
  return load(H_KEY).length;
}
