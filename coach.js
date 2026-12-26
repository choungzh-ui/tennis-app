import { taskState, checksOf, TASKS, makeEntry, airWhy } from "./results.js?v=9935da43";
import { TASK_FB, cmpRate, cmpAvg } from "./growth.js?v=9935da43";
// 코칭 보며 재생 (2026-12-19, 사용자 요청): 분석한 영상을 재생하면서 샷마다 그 순간에 코칭을 보여 주고(원하면 읽어 줌).
// 새로 재는 것은 없음: 점수·판정·준비 자세 구간·공 위치는 리포트(report_template.html)가 계산해 summary로 보낸 값 그대로.
// 화면 위 팔 선·각도 숫자만 그 프레임의 관절 위치로 그림(판정은 리포트의 중앙값 기준).
//
// 샷 하나의 흐름 (접촉 시각 tc 기준, 초):
//   tc−1.6 ~ 준비 자세 시작 : 다음 샷 종류 + 큐 (글로만)
//   준비 자세 구간          : (포핸드) 라켓 팔 선 + 팔꿈치 각도(참고 숫자, 판정·말 없음 — 2026-12-23)
//   고칠 점 장면            : 그 프레임에서 멈추고 무엇이 문제인지·어떻게 고칠지 말함, 말이 끝나면 이어서 재생
//   tc−0.4 ~ tc+0.35        : 0.5배속(켜 두었을 때)
//   tc+0.5 ~ tc+2.4         : 점수 + 코멘트 (고쳤을 때·깔끔할 때만 짧게 말함)
// 말과 장면 맞추기 (2026-12-22): 말은 그 장면이 보이는 동안만. 다음 샷 장면 전까지 못 끝나면 영상이 기다림(말이 다음 샷 위로 밀리지 않음).

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const PREF = "tennis-coach";
const pref = () => { const d = { voice: true, slow: true, zoom: true }; try { return { ...d, ...JSON.parse(localStorage.getItem(PREF) || "{}") }; } catch (e) { return d; } };
const setPref = (p) => { try { localStorage.setItem(PREF, JSON.stringify(p)); } catch (e) {} };
const isBH = (k) => /백핸드/.test(k);
const isGround = (k) => k === "포핸드" || isBH(k);
// 서브·스매시·슬라이스도 채점 (2026-12-19). 발리·드롭샷은 직접 고른 경우만 (슬라이스 기준)
const isServe = (k) => k === "서브" || k === "스매시", isSliceLike = (k) => ["슬라이스", "발리", "드롭샷"].includes(k);
const isScoredK = (k) => isGround(k) || isServe(k) || isSliceLike(k);
export const grpOf = (k) => k === "포핸드" ? "포핸드" : isBH(k) ? "백핸드" : isServe(k) ? "서브" : k === "공 넘기기" ? k : "슬라이스";
const turnDeg = (v) => Math.round(v);  // 네트에서 돈 각도 (리포트 turnR)

// ---------- 코칭 말 (2026-12-19, 사용자 요청: 점수는 말하지 않고 코치처럼 잘한 건 칭찬, 고칠 건 피드백) ----------
// 샷마다 '칭찬 한 마디(잘한 점이 있으면)' + '고칠 점과 어떻게 고칠지(있으면)' + '앞 샷과 비교(있으면)'.
// 판정 id는 리포트 feedback()의 것 그대로. 말에는 숫자를 넣지 않음(듣기에 자연스럽고, 나중에 녹음 파일로 바꾸기 쉬움).
const GOOD = {  // 잘한 점 → 칭찬 (우선순위 = 현재 과제 먼저)
  turn_ok: ["어깨가 먼저 돌았어요. 몸통으로 치는 준비, 좋아요.", "라켓보다 어깨가 먼저 돌았어요. 그거예요!", "옆으로 잘 돌아섰어요."],
  retlow_ok: ["리턴을 낮은 자세로 기다렸어요. 첫 발이 빨라요.", "무릎을 굽히고 서브를 기다렸어요. 좋아요."],
  space_ok: ["공과의 거리를 발로 잘 맞췄어요.", "거리 조절 좋았어요.", "공이랑 간격이 딱 알맞았어요.", "발로 공 옆에 잘 섰어요."],
  early: ["준비가 빨라서 여유 있게 쳤어요.", "일찍 준비하고 기다린 거 좋아요."],
  height_ok: ["치기 좋은 높이에서 잘 맞혔어요.", "타점 높이 좋았어요."],
  finish_ok: ["끝까지 잘 휘둘렀어요. 라켓이 어깨 위까지 올라갔어요.", "마무리 좋아요. 스윙을 끝까지 했어요.", "피니시가 시원했어요!"],
  knee_ok: ["무릎을 굽혀 낮게 잘 쳤어요.", "다리로 잘 받쳐 줬어요. 자세가 안정적이에요.", "낮은 자세 좋았어요."],
  head_ok: ["맞는 순간까지 머리를 잘 고정했어요.", "친 뒤에도 맞는 자리를 보고 있었어요. 아주 좋아요.", "머리가 흔들리지 않았어요."],
  front_ok: ["공을 몸 앞에서 잘 맞혔어요.", "타점이 앞이라 힘이 공에 잘 실렸어요."],
  reach_ok: ["높은 곳에서 잘 맞혔어요.", "타점이 높아요. 아주 좋아요.", "팔을 쭉 뻗어서 가장 높은 데서 쳤어요.", "가장 높은 곳에서 딱 맞혔어요.", "타점이 하늘에 있어요. 그 높이 그대로!"],
  toss_ok: ["토스 팔을 하늘로 잘 뻗었어요.", "반대 손이 높이 올라갔어요. 좋아요.", "토스 자세 깔끔해요.", "왼손이 하늘을 가리켰어요. 토스가 안정적이에요.", "토스 팔이 끝까지 잘 버텨 줬어요."],
  trophy_ok: ["트로피 자세 좋았어요.", "팔꿈치가 어깨 높이까지 잘 올라갔어요.", "트로피 자세에서 팔꿈치가 잘 섰어요.", "라켓을 등 뒤로 떨어뜨릴 준비가 잘 됐어요."],
  sknee_ok: ["무릎을 굽혀서 힘을 잘 모았어요.", "다리를 잘 썼어요.", "무릎을 굽혔다가 위로 잘 밀어 올렸어요.", "다리 힘이 서브에 실렸어요."],
  ext_ok: ["맞힐 때 팔이 쭉 펴졌어요.", "팔을 다 펴서 쳤어요.", "맞는 순간 팔이 하늘까지 쭉 뻗었어요.", "팔을 끝까지 펴서 높게 맞혔어요."],
  follow_ok: ["끝까지 잘 휘둘러 내려왔어요.", "마무리까지 깔끔해요.", "친 뒤 라켓이 몸 반대쪽으로 시원하게 내려왔어요.", "스윙을 끊지 않고 끝까지 내려왔어요."],
  tilt_ok: ["토스 쪽 어깨가 잘 올라갔어요.", "어깨가 기울어서 몸이 위를 봤어요. 좋아요.", "트로피에서 어깨 기울기 좋았어요."],
  leap_ok: ["위로 뛰어오르면서 쳤어요. 다리 힘이 실렸어요.", "발이 떴어요! 그 느낌이에요.", "다리로 잘 밀어 올렸어요."],
};
const FIX = {  // 고칠 점 → 무엇이 문제인지 + 어떻게
  turn: ["어깨가 안 돌고 팔로만 라켓을 뺐어요. 공이 보이면 어깨부터 옆으로.", "가슴이 네트를 본 채로 쳤어요. 라켓보다 어깨를 먼저 돌려요."],
  retlow: ["리턴을 선 채로 기다렸어요. 상대가 토스하면 무릎을 굽히고, 칠 때 살짝 뛰어 넓게 착지해요.", "기다릴 때 다리가 펴져 있었어요. 낮게 앉아 있어야 빠른 서브에 첫 발이 나가요."],
  close: ["공에 너무 붙었어요. 공이 오면 먼저 한 발 비켜서요.", "공이 몸 가까이 왔어요. 옆으로 한 발 빠져서 칠 공간을 만들어요.", "팔이 몸에 끼였어요. 공과 조금 더 거리를 둬 봐요."],
  far: ["공이 멀었어요. 마지막 걸음을 잘게 해서 더 다가가요.", "팔을 뻗어서 쳤어요. 발로 한 걸음 더 다가가 봐요.", "거리가 멀었어요. 큰 걸음으로 가고, 마지막엔 잔걸음으로 맞춰요."],
  high: ["공이 높았어요. 한 걸음 물러나서 내려올 때 쳐 봐요.", "머리 높이에서 쳤어요. 조금 기다렸다가 허리 높이에서 쳐요."],
  low: ["낮은 공이었어요. 허리 말고 무릎을 굽혀서 낮춰요.", "공이 낮았어요. 무릎으로 내려가서 쳐요."],
  finish: ["스윙이 중간에 멈췄어요. 치고 나서 라켓을 반대쪽 어깨 위까지 올려요.", "마무리가 짧아요. 끝까지 휘둘러서 어깨 위에서 끝내요.", "공을 맞히고 멈췄어요. 라켓이 어깨 위로 넘어갈 때까지 휘둘러 봐요."],
  knee: ["곧게 서서 쳤어요. 치기 전에 무릎을 살짝 굽혀 앉아요.", "다리가 펴져 있었어요. 무릎을 굽혀서 낮게 쳐 봐요.", "몸이 높았어요. 의자에 앉기 직전처럼 무릎을 굽혀요."],
  head: ["치자마자 고개를 들었어요. 맞는 자리를 0.2초 더 보고 있어요.", "머리가 공을 따라갔어요. 공은 라켓이 보내 주니까, 눈은 맞는 자리에 둬요.", "고개가 먼저 돌았어요. 친 뒤에도 맞은 자리를 보고 있어요."],
  front: ["타점이 늦었어요. 공을 몸 앞에서 맞혀요.", "공이 몸 옆까지 왔어요. 준비를 일찍 끝내고 한 박자 빨리 휘둘러요."],
  toss: ["토스 팔이 일찍 내려왔어요. 공을 놓은 손은 하늘을 가리킨 채로 둬요.", "반대 손이 낮았어요. 토스한 팔을 머리 위로 쭉 뻗어요.", "토스하고 손을 바로 내렸어요. 공이 꼭대기에 갈 때까지 손으로 공을 가리켜요.", "토스 팔이 낮아서 몸이 덜 열렸어요. 반대 손을 하늘로 쭉."],
  trophy: ["팔꿈치가 어깨보다 낮았어요. 칠 준비할 때 팔꿈치를 어깨 높이로 올려요.", "트로피 자세가 낮아요. 팔꿈치는 어깨 높이, 라켓은 등 뒤로.", "라켓 팔꿈치가 처졌어요. 팔꿈치를 어깨선 위로 들어요.", "트로피에서 팔이 낮았어요. 팔꿈치를 높이 들고 잠깐 멈췄다가 쳐요."],
  sknee: ["무릎을 거의 안 굽혔어요. 토스하면서 무릎을 굽혔다가 위로 밀어 올려요.", "다리를 안 썼어요. 무릎을 굽혀서 힘을 모아요.", "다리가 펴진 채 쳤어요. 토스 올릴 때 무릎을 같이 굽혀요.", "무릎 굽힘이 적어요. 앉았다가 공을 향해 뛰어오르듯이."],
  reach: ["타점이 낮았어요. 팔을 쭉 뻗어서 가장 높은 곳에서 맞혀요.", "조금 낮은 데서 쳤어요. 토스를 살짝 더 높이 올려 봐요.", "타점이 내려왔어요. 공이 떨어지기 전에, 가장 높을 때 쳐요.", "팔이 다 뻗기 전에 맞혔어요. 공을 기다리지 말고 위로 올라가서 쳐요."],
  ext: ["맞힐 때 팔이 굽어 있었어요. 팔을 다 펴서 쳐요.", "팔꿈치가 덜 펴졌어요. 하늘 끝까지 뻗어서 맞혀요.", "맞는 순간 팔꿈치가 굽어 있었어요. 하늘에 있는 공을 잡으러 가듯 팔을 다 펴요."],
  follow: ["스윙이 위에서 멈췄어요. 친 뒤 라켓을 반대쪽 허리 아래까지 내려요.", "마무리가 짧아요. 끝까지 휘둘러 내려와요.", "치고 나서 팔을 멈췄어요. 라켓이 반대쪽 허벅지 옆까지 오게 휘둘러요.", "스윙이 짧게 끊겼어요. 팔에 힘을 빼고 끝까지 내려요."],
  tilt: ["두 어깨가 수평이었어요. 토스 팔을 뻗으면서 그쪽 어깨를 들어요.", "어깨가 평평해서 옆으로 휘둘렀어요. 토스 쪽 어깨는 위, 라켓 쪽 어깨는 아래로.", "트로피에서 어깨가 안 기울었어요. 하늘을 보는 느낌으로 몸을 열어요."],
  leap: ["발이 바닥에 붙은 채 쳤어요. 무릎을 굽혔다가 위로 살짝 뛰어올라요.", "다리로 안 밀었어요. 공을 향해 위로 뛰어오르듯 쳐요.", "제자리에서 팔로만 쳤어요. 발끝으로 바닥을 밀어 올려요."],
};
// 얼마나 벗어났는지(리포트의 lv: 1 조금·2 꽤·3 많이)에 따라 다른 말 (2026-12-20). 없는 단계는 위 FIX를 씀
const FIX_LV = {
  close: { 1: ["공이 살짝 가까웠어요. 반 걸음만 떨어져요.", "조금 붙었어요. 마지막 한 발만 옆으로 빼요."],
    3: ["공이 몸에 붙었어요. 공이 오는 쪽에서 한 걸음 비켜선 다음 쳐요.", "팔을 펼 공간이 없었어요. 먼저 옆으로 빠지고 나서 쳐요."] },
  far: { 1: ["공이 살짝 멀었어요. 반 걸음만 더 다가가요.", "조금 멀었어요. 마지막에 잔걸음 하나만 더."],
    3: ["팔을 다 뻗어서 겨우 맞혔어요. 잔걸음으로 공 옆까지 가서 쳐요.", "공까지 너무 멀었어요. 공을 보자마자 먼저 움직여요."] },
  finish: { 1: ["피니시가 조금 낮았어요. 어깨 위까지만 더 올려요.", "거의 끝까지 갔어요. 조금만 더 높이 마무리해요."],
    3: ["스윙이 가슴에서 멈췄어요. 라켓을 반대쪽 어깨 위까지 휘둘러요.", "밀어 치고 끝났어요. 치고 나서 라켓 끝이 등 뒤를 가리키게 마무리해요."] },
  knee: { 1: ["조금만 더 낮게 앉아서 쳐요.", "무릎을 아주 조금만 더 굽혀 봐요."],
    3: ["다리가 쭉 펴져 있었어요. 공이 오면 앉는다는 느낌으로 무릎을 굽혀요.", "서서 쳤어요. 무릎을 굽혀 몸을 낮추고 다리로 밀면서 쳐요."] },
  turn: { 1: ["어깨가 조금 덜 돌았어요. 옆구리를 반 뼘만 더 돌려요."],
    3: ["가슴이 정면을 본 채 팔로만 라켓을 뺐어요. 공이 보이면 두 손으로 라켓을 든 채 어깨부터 옆으로 돌려요.", "몸통이 하나도 안 돌았어요. 앞 어깨가 네트를 가리킬 때까지 돌아서세요."] },
  retlow: { 1: ["리턴 자세가 조금 높았어요. 무릎을 살짝만 더 굽히고 기다려요."], 3: ["완전히 선 채로 리턴을 기다렸어요. 상대가 토스하면 앉는다는 느낌으로 무릎을 굽혀요."] },
  head: { 1: ["고개가 살짝 들렸어요. 맞는 자리를 조금만 더 보고 있어요.", "거의 좋아요. 친 뒤 반 박자만 더 머리를 두세요."],
    3: ["치는 순간 머리가 크게 움직였어요. 공이 라켓에 맞는 걸 끝까지 본다는 느낌으로 쳐요.", "머리가 먼저 돌아서 몸이 같이 열렸어요. 친 뒤에도 턱은 맞은 자리에 둬요."] },
  front: { 1: ["타점이 조금 늦었어요. 반 박자만 일찍 휘둘러요."], 3: ["공이 몸 뒤에서 맞았어요. 공이 바운드하기 전에 준비를 끝내고, 앞발 앞에서 맞혀요."] },
  high: { 1: ["공이 조금 높았어요. 반 걸음 물러나면 편해요."], 3: ["머리 위 공이었어요. 크게 물러나서 공이 내려올 때 치거나, 위에서 눌러 쳐요."] },
  low: { 1: ["공이 조금 낮았어요. 무릎을 살짝 더 굽혀요."], 3: ["아주 낮은 공이었어요. 무릎을 깊게 굽혀서 공 높이까지 내려가요."] },
  // 서브 (2026-12-21, 사용자 '서브 영상 코칭 피드백도 다양하게')
  toss: { 1: ["토스 팔이 살짝 빨리 내려왔어요. 반 박자만 더 들고 있어요.", "토스 팔, 거의 다 됐어요. 조금만 더 높이."],
    3: ["토스 팔이 거의 안 올라갔어요. 공을 놓은 손으로 하늘을 가리키고, 칠 때까지 그대로 둬요.", "토스 손이 바로 떨어졌어요. 토스 팔을 하늘로 쭉 뻗고 잠깐 멈추는 것부터 해 봐요."] },
  reach: { 1: ["타점이 아주 조금 낮았어요. 조금만 더 위로 뻗어요.", "거의 최고점이에요. 반 뼘만 더 높이."],
    3: ["타점이 많이 낮았어요. 토스를 높이, 머리 앞쪽으로 올리고 팔을 쭉 뻗어 쳐요.", "공이 많이 내려온 뒤에 쳤어요. 토스를 조금 더 높이 올리고 위로 올라가며 맞혀요."] },
  sknee: { 1: ["무릎을 아주 조금만 더 굽혀 봐요.", "다리 쓰는 거 거의 됐어요. 살짝만 더 앉아요."],
    3: ["다리를 거의 안 썼어요. 토스하며 무릎을 굽혔다가, 공을 향해 뛰어오르듯 밀어요."] },
  ext: { 1: ["팔이 거의 다 펴졌어요. 조금만 더 뻗어요."], 3: ["맞힐 때 팔이 많이 굽었어요. 공을 하늘에서 잡는다는 느낌으로 팔을 끝까지 펴요."] },
  trophy: { 3: ["팔꿈치가 어깨보다 한참 아래였어요. 트로피 자세에서 팔꿈치를 어깨 높이까지 들고 시작해요."] },
  follow: { 3: ["스윙이 머리 위에서 끝났어요. 라켓이 반대쪽 허리 아래까지 내려오게 끝까지 휘둘러요."] },
  tilt: { 1: ["어깨가 조금만 덜 기울었어요. 토스 쪽 어깨를 반 뼘만 더 들어요."], 3: ["두 어깨가 완전히 수평이었어요. 토스 팔로 하늘을 가리키면서 그쪽 어깨를 크게 들어 올려요."] },
  leap: { 1: ["거의 떴어요. 조금만 더 위로 밀어요."], 3: ["발이 바닥에 그대로 있었어요. 무릎을 굽혔다가 공을 향해 위로 뛰어오르는 연습부터 해요."] },
};
// 서브 전용 (2026-12-21): 잘한 항목을 돌아가며 칭찬, 다 좋으면 통째로 칭찬, 앞 서브에서 못 한 걸 고치면 그 항목으로, 핵심 모드에서도 서브는 서브 핵심 하나
const SV_NAME = { toss: "토스 팔", reach: "타점 높이", sknee: "무릎 굽힘", trophy: "트로피 자세", ext: "팔 펴기", follow: "마무리", tilt: "어깨 기울기", leap: "뛰어오르기" };
const SV_CUE = { toss: "토스한 손은 하늘을 가리킨 채로", reach: "가장 높은 곳에서 쭉 뻗어 치기", sknee: "무릎 굽혔다가 위로 밀어 올리기", trophy: "팔꿈치는 어깨 높이, 라켓은 등 뒤로", ext: "팔을 끝까지 펴서 맞히기", follow: "끝까지 휘둘러 내려오기", tilt: "토스 쪽 어깨는 위, 라켓 쪽 어깨는 아래", leap: "무릎 굽혔다가 공을 향해 위로" };
const SV_CLEAN = ["토스부터 마무리까지 흠잡을 데가 없어요.", "깔끔한 서브예요. 이 리듬 그대로!", "교과서 같은 서브였어요.", "토스, 트로피, 타점, 다 좋았어요.", "이 서브 아주 좋아요. 몸이 기억하게 한 번 더!"];
const SV_FIXED = { toss: "아까 낮았던 토스 팔, 이번엔 하늘까지 잘 뻗었어요!", reach: "아까보다 타점이 높아졌어요!", sknee: "이번엔 무릎을 굽혀 다리를 썼어요. 그거예요!", trophy: "트로피 자세가 아까보다 좋아졌어요!", ext: "이번엔 팔을 쭉 펴서 쳤어요!", follow: "이번엔 끝까지 휘둘러 내려왔어요!", tilt: "이번엔 어깨가 기울었어요. 그거예요!", leap: "이번엔 발이 떴어요! 다리를 썼어요." };
const SV_SHORT = { toss: ["토스 팔은 하늘로!", "토스 손, 한 번 더 들고 있어요."], reach: ["더 높이 뻗어서!", "타점, 조금만 더 위로."], sknee: ["무릎 굽혔다 밀어 올리기!", "다리, 한 번 더 써요."], trophy: ["팔꿈치 높이!", "트로피에서 팔꿈치 들기."], ext: ["팔 쭉 펴서!", "끝까지 뻗어요."], follow: ["끝까지 내려와요!", "스윙 끊지 말고."], tilt: ["어깨 기울이기!", "토스 쪽 어깨 위로."], leap: ["위로 뛰어!", "다리로 밀어 올려요."] };
// 백핸드 전용 (2026-12-21, 사용자 '백핸드 코칭 피드백도 다양하게'): 예전엔 포핸드와 같은 문장(팔·옆구리 기준)을 썼고, 칭찬은 늘 첫 항목(어깨 돌리기),
//  핵심 모드에서 핵심이 포핸드 항목(팔꿈치)이면 백핸드가 모두 '관계없는 샷'으로 조용했음. → 백핸드 말투·양손/한손 구분·잘한 항목 돌아가며·백핸드 핵심 따로.
//  {nd} = 라켓을 안 쥔 손(오른손잡이 = 왼손), {d} = 라켓 쪽(오른).
const BH_NAME = { close: "공과 거리 두기", far: "공에 다가가기", turn: "어깨 돌리기", knee: "무릎 굽히기", finish: "끝까지 휘두르기", head: "머리 고정", low: "낮은 공에 내려가기", high: "높은 공 피하기" };
const BH_CUE = { close: "공은 몸 앞, 팔 하나 거리", far: "잔걸음으로 공 옆까지", turn: "라켓 쪽 어깨가 턱 밑으로", knee: "공이 낮을수록 앞 무릎을 더", finish: "끝까지 휘둘러 어깨 위로", head: "맞는 자리를 끝까지 보기", low: "무릎 굽혀 공 높이까지", high: "한 발 물러서서 허리 높이로" };
const BH_FIXED = { close: "이번엔 백핸드 거리를 잘 뒀어요!", far: "이번엔 공 옆까지 잘 갔어요!", turn: "이번엔 어깨가 턱 밑까지 돌았어요. 그거예요!", knee: "이번엔 공 높이에 맞게 무릎을 굽혔어요!", finish: "이번엔 끝까지 휘둘렀어요!", head: "이번엔 머리를 끝까지 고정했어요!", low: "이번엔 낮은 공에 잘 내려갔어요!", high: "이번엔 치기 좋은 높이에서 맞혔어요!" };
const BH_SHORT = { close: ["한 발 비켜서!", "공은 몸 앞에."], far: ["더 다가가요!", "잔걸음 하나 더."], turn: ["어깨 먼저!", "턱 밑까지 돌려요."], knee: ["무릎으로!", "앞 무릎 굽혀요."], finish: ["끝까지!", "어깨 위로 넘겨요."], head: ["머리 그대로!", "맞는 자리 보기."], low: ["무릎으로 내려가요!"], high: ["한 발 뒤로!"] };
const BH_CLEAN = ["백핸드 흠잡을 데가 없어요!", "깔끔한 백핸드예요. 이 느낌 그대로!", "거리, 어깨, 마무리까지 다 좋았어요.", "이 백핸드 아주 좋아요. 몸이 기억하게 한 번 더!"];
const GOOD_BH = {
  space_ok: ["백핸드 거리 딱 좋았어요. 공이 몸 앞에서 맞았어요.", "발로 공 옆에 잘 섰어요. 백핸드 거리 성공!", "공과 간격이 알맞아서 팔이 편하게 나갔어요."],
  turn_ok: ["어깨가 턱 밑까지 잘 돌았어요.", "등이 살짝 보일 만큼 잘 돌아섰어요. 그거예요!", "백핸드 준비, 어깨부터 잘 돌렸어요."],
  finish_ok: ["끝까지 휘둘러 어깨 위에서 마무리했어요.", "백핸드 피니시 시원해요!"],
  knee_ok: ["무릎을 굽혀 낮게 잘 쳤어요.", "앞 무릎에 체중을 싣고 쳤어요. 안정적이에요."],
  head_ok: ["맞는 순간까지 머리가 그대로였어요.", "친 뒤에도 맞는 자리를 보고 있었어요. 백핸드 집중력 좋아요."],
  height_ok: ["치기 좋은 높이에서 맞혔어요.", "허리 높이에서 잘 맞혔어요."] };
const GOOD_BH2 = { finish_ok: ["두 손 그대로 어깨 위까지 잘 휘둘렀어요.", "{nd}으로 끝까지 잘 밀어 줬어요. 피니시 시원해요!", "양손 백핸드 마무리 교과서예요."] };
const GOOD_BH1 = { finish_ok: ["팔을 높이 뻗어 마무리했어요. 멋져요.", "한손 백핸드, 팔을 쭉 펴서 끝냈어요."] };
const FIX_BH = {
  close: ["백핸드에서 공에 붙었어요. 공이 몸 앞, 팔 하나 거리에 오게 한 발 비켜서요.", "공이 몸 쪽으로 파고들었어요. 앞발을 대각선 앞으로 내디뎌 칠 공간을 만들어요.", "팔이 몸에 끼였어요. 백핸드는 포핸드보다 공이 몸 앞에 있어야 해요. 반 걸음 떨어져요."],
  far: ["백핸드에서 공이 멀었어요. 잔걸음으로 공 옆까지 더 가요.", "팔을 뻗어서 쳤어요. 백핸드는 팔을 뻗으면 힘이 안 실려요. 한 걸음 더 다가가요.", "공까지 거리가 멀었어요. 마지막엔 잔걸음 두세 번으로 맞춰요."],
  turn: ["어깨를 덜 돌렸어요. 라켓 쪽 어깨가 턱 밑에 올 때까지 돌려요.", "가슴이 네트를 본 채 쳤어요. 백핸드는 등이 살짝 네트를 볼 만큼 돌아야 해요.", "팔로만 라켓을 뺐어요. 공이 백핸드 쪽으로 오면 어깨부터 돌려요."],
  knee: ["백핸드를 곧게 서서 쳤어요. 무릎을 굽혀 공 높이로 내려가요.", "다리가 펴져 있었어요. 앞 무릎을 굽히며 공 쪽으로 체중을 실어요.", "몸이 높았어요. 백핸드는 낮게 앉아서 아래에서 위로 쳐 올려요."],
  finish: ["스윙이 짧게 끝났어요. 끝까지 휘둘러 어깨 위에서 마무리해요.", "공을 맞히고 멈췄어요. 라켓 끝이 등 뒤를 가리킬 때까지 휘둘러요."],
  head: ["백핸드 치자마자 고개를 들었어요. 맞는 자리를 0.2초 더 봐요.", "머리가 먼저 돌았어요. 백핸드는 어깨 너머로 맞는 자리를 끝까지 봐요."],
  low: ["낮은 공이었어요. 허리 말고 무릎을 굽혀 공 높이로 내려가요.", "공이 낮았어요. 앞 무릎을 굽혀 공 밑으로 라켓을 넣어요."],
  high: ["높은 공이었어요. 백핸드는 높은 공이 어려워요. 한 발 물러서서 공이 내려올 때 쳐요.", "공이 어깨보다 높았어요. 뒤로 물러나 허리 높이에서 맞혀요."] };
const FIX_BH2 = { finish: ["스윙이 짧게 끝났어요. 두 손 그대로 라켓을 {d}쪽 어깨 위까지 넘겨요.", "마무리가 낮았어요. {nd}으로 끝까지 밀어 올려 어깨 위에서 끝내요.", "공을 맞히고 멈췄어요. 두 손이 {d}쪽 어깨 위로 갈 때까지 휘둘러요."],
  turn: ["어깨를 덜 돌렸어요. 두 손으로 라켓을 잡은 채 라켓 쪽 어깨가 턱 밑에 올 때까지 돌려요.", "가슴이 네트를 본 채 쳤어요. 두 손으로 라켓을 들고 등이 살짝 네트를 볼 만큼 돌아요.", "팔로만 라켓을 뺐어요. {nd}이 이끄는 느낌으로 어깨부터 돌려요."] };
const FIX_BH1 = { finish: ["스윙이 짧게 끝났어요. 팔을 쭉 펴서 높이 뻗으며 마무리해요.", "마무리가 낮았어요. 라켓을 하늘 쪽으로 뻗어 끝내요."],
  turn: ["어깨를 덜 돌렸어요. {nd}으로 라켓 목을 받치고 어깨부터 돌려요.", "가슴이 네트를 본 채 쳤어요. {nd}으로 라켓을 잡고 등이 살짝 보일 만큼 돌아요."] };
const FIX_BH_LV = {
  close: { 3: ["백핸드에서 공이 몸에 바짝 붙었어요. 공이 오면 먼저 크게 한 발 비켜서서, 공이 몸 앞에 오게 해요."] },
  far: { 3: ["백핸드에서 공이 한참 멀었어요. 큰 걸음으로 먼저 가고, 마지막에 잔걸음으로 공 옆에 서요."] },
  knee: { 3: ["백핸드를 완전히 선 채로 쳤어요. 공이 오면 앞 무릎을 크게 굽혀 의자에 앉듯 내려가요."] },
  turn: { 3: ["어깨가 거의 안 돌았어요. 공이 백핸드 쪽으로 오면 라켓보다 어깨를 먼저, 등이 보일 만큼 돌려요."] } };
// 친 공의 결과 (2026-12-24): 네트·길게·옆으로 나감, 들어감. 네 종류(포·백·슬라이스·서브)가 같은 말을 씀, 서브만 조금 다름
const AIR_IDS = ["net", "long", "wide"];
const AIR_MISS = { net: "네트에 걸렸어요. 조금 더 높게!", long: "공이 길었어요. 회전을 더 걸어요!", wide: "옆으로 나갔어요. 안쪽을 봐요!", svlong: "서브가 길었어요. 토스를 조금 더 앞에!" };
const AIR_SAY = {
  name: { net: "네트 넘기기", long: "길이 맞추기", wide: "옆줄 안에 넣기" },
  cue: { net: "네트 위로 라켓 하나 높이", long: "위로 쓸어 올려 회전 걸기", wide: "옆줄 1m 안쪽 보기" },
  fixed: { net: "이번엔 네트를 여유 있게 넘겼어요!", long: "이번엔 코트 안에 떨어졌어요!", wide: "이번엔 옆줄 안으로 들어갔어요!" },
  short: { net: ["네트 위로 더 높게!", "조금 더 위를 보고!"], long: ["위로 쓸어 올려요!", "회전을 더 걸어요!"], wide: ["옆줄 말고 1m 안쪽!"] } };
Object.assign(GOOD, { in_ok: ["공이 코트 안에 잘 들어갔어요.", "네트를 넘겨 라인 안쪽에 떨어뜨렸어요. 좋아요.", "깔끔하게 들어갔어요!"] });
Object.assign(FIX, {
  net: ["공이 네트에 걸렸어요. 네트 위로 라켓 하나쯤 높게 보고 쳐요.", "너무 낮게 날아갔어요. 라켓을 공 아래에서 위로 휘둘러 더 띄워요.", "네트를 못 넘었어요. 세게보다 높게 넘기는 게 먼저예요."],
  long: ["공이 길게 나갔어요. 라켓을 아래에서 위로 쓸어 올려 회전을 걸어요.", "공이 라인을 넘어갔어요. 힘은 조금 빼고 끝까지 휘둘러요."],
  wide: ["공이 옆으로 나갔어요. 옆줄보다 1미터 안쪽을 보고 쳐요.", "옆줄을 벗어났어요. 대각선 가운데를 노리면 훨씬 안전해요."] });
Object.assign(FIX_LV, {
  net: { 1: ["네트 윗부분에 걸렸어요. 아주 조금만 더 높게 쳐요.", "거의 넘어갔어요. 한 뼘만 더 위를 봐요."] },
  long: { 1: ["공이 라인을 살짝 넘었어요. 회전을 조금만 더 걸어요."] },
  wide: { 1: ["옆줄을 살짝 벗어났어요. 조금만 안쪽을 봐요."] } });
const AIR_SV = { net: ["서브가 네트에 걸렸어요. 가장 높은 데서 위로 뻗어 쳐요.", "서브가 낮게 날아갔어요. 공을 아래로 누르지 말고 위로 쳐 올려요."], long: ["서브가 길었어요. 토스를 조금 더 앞에 올려요.", "서비스 라인을 넘어갔어요. 끝까지 휘둘러 내려오면 공이 더 떨어져요."] };
let HAND = "r";
const hw = (s) => s ? s.replace(/\{nd\}/g, HAND === "l" ? "오른손" : "왼손").replace(/\{d\}/g, HAND === "l" ? "왼" : "오른") : s;
const okOf = (id) => AIR_IDS.includes(id) ? "in_ok" : ["close", "far"].includes(id) ? "space_ok" : ["low", "high"].includes(id) ? "height_ok" : id + "_ok";
const FH_NAME = { close: "공과 거리 두기", far: "공에 다가가기", turn: "어깨 돌리기", front: "몸 앞에서 맞히기", knee: "무릎 굽히기", finish: "끝까지 휘두르기", head: "머리 고정", low: "낮은 공에 내려가기", high: "높은 공 피하기", retlow: "리턴 낮게 기다리기" };
const FH_CUE = { close: "공이 오면 먼저 한 발 비켜서기", far: "마지막 두세 걸음은 잘게", turn: "라켓보다 어깨 먼저", front: "한 박자 빨리, 몸 앞에서", knee: "공이 낮을수록 무릎을 더", finish: "라켓을 반대쪽 어깨 위까지", head: "맞는 자리를 끝까지 보기", low: "허리 말고 무릎으로 내려가기", high: "한 발 물러서서 허리 높이로", retlow: "상대가 토스하면 무릎 굽히기" };
const FH_FIXED = { close: "이번엔 칠 공간을 잘 만들었어요!", far: "이번엔 공 옆까지 잘 갔어요!", turn: "이번엔 어깨가 먼저 돌았어요!", front: "이번엔 몸 앞에서 맞혔어요!", knee: "이번엔 공 높이에 맞게 무릎을 굽혔어요!", finish: "이번엔 끝까지 휘둘렀어요!", head: "이번엔 머리를 잘 고정했어요!", low: "이번엔 치기 좋은 높이에서 맞혔어요!", high: "이번엔 치기 좋은 높이에서 맞혔어요!", retlow: "이번엔 낮게 잘 기다렸어요!" };
const FH_SHORT = { close: ["한 발 비켜서!"], far: ["한 걸음 더!"], turn: ["어깨 먼저!"], front: ["더 앞에서!"], knee: ["무릎 굽혀요!"], finish: ["끝까지 휘둘러요!"], head: ["맞는 자리 보기!"], low: ["무릎으로 내려가요!"], high: ["한 발 뒤로!"], retlow: ["더 낮게 기다려요!"] };
const FH = { name: FH_NAME, cue: FH_CUE, fixed: FH_FIXED, short: FH_SHORT };
const SIDE = { "포핸드": FH, "슬라이스": FH, "서브": { name: SV_NAME, cue: SV_CUE, fixed: SV_FIXED, short: SV_SHORT }, "백핸드": { name: { ...FH_NAME, ...BH_NAME }, cue: { ...FH_CUE, ...BH_CUE }, fixed: { ...FH_FIXED, ...BH_FIXED }, short: { ...FH_SHORT, ...BH_SHORT } } };
for (const G of Object.values(SIDE)) for (const k of ["name", "cue", "fixed", "short"]) G[k] = { ...G[k], ...AIR_SAY[k] };
export const pointName = (kind, id) => SIDE[grpOf(kind)].name[id];  // 샷 골라 보기에서도 같은 이름 (reel.js)
Object.assign(SIDE["서브"].cue, { long: "토스는 조금 더 앞으로" }); Object.assign(SIDE["서브"].short, { long: ["토스를 더 앞으로!"] });
// 무릎은 공 높이에 따라 말이 다름 (2026-12-22, 사용자 '높은 공에도 무릎을 굽히라고 함'). low = 골반보다 낮은 공, mid = 허리 높이. 가슴 쪽 높은 공은 리포트가 무릎을 판정하지 않아 말도 없음.
const KNEE_FIX = {
  low: { 1: ["낮은 공이었어요. 무릎을 조금만 더 굽혀 공 높이로 내려가요.", "공이 낮았어요. 한 뼘만 더 앉아서 쳐요."],
    2: ["낮은 공인데 몸이 높았어요. 허리 말고 무릎을 굽혀 내려가요.", "공이 낮게 왔어요. 무릎을 굽혀 눈높이를 공 쪽으로 낮춰요."],
    3: ["낮은 공을 선 채로 퍼 올렸어요. 앞 무릎을 깊이 굽혀 공 높이까지 내려가요."] },
  mid: { 1: ["허리 높이 공이었어요. 깊이 말고 살짝만 더 굽혀요.", "무릎을 아주 조금만 더 굽혀요. 허리 높이는 살짝이면 돼요."],
    2: ["허리 높이 공을 곧게 서서 쳤어요. 무릎을 살짝 굽혀 다리로 버텨요.", "다리가 펴져 있었어요. 허리 높이 공이니 살짝만 앉아서 쳐요."],
    3: ["다리가 쭉 펴져 있었어요. 허리 높이 공도 무릎을 살짝 굽히고 쳐야 안 흔들려요."] } };
const KNEE_GOOD = { low: ["낮은 공에 무릎으로 잘 내려갔어요.", "공이 낮았는데 잘 앉아서 쳤어요. 좋아요."], mid: ["공 높이에 딱 맞게 앉았어요.", "다리로 잘 받쳐 줬어요. 자세가 안정적이에요."] };
// 고칠 점·칭찬 문장 고르기 (백핸드면 백핸드 문장, 양손/한손 구분)
function fixText(pick, id, lv, kind, zone) {
  if (id === "knee" && KNEE_FIX[zone]) return pick("knee" + zone + (lv || 2), KNEE_FIX[zone][lv || 2]);
  if (isServe(kind) && AIR_SV[id]) return pick("sv" + id, AIR_SV[id]);
  if (isBH(kind)) { const two = kind === "양손 백핸드", b = FIX_BH_LV[id] && FIX_BH_LV[id][lv];
    if (b) return hw(pick("bh" + id + lv, b));
    const a = (two ? FIX_BH2[id] : FIX_BH1[id]) || FIX_BH[id]; if (a) return hw(pick("bh" + id, a)); }
  const b = FIX_LV[id] && FIX_LV[id][lv]; return b ? pick(id + lv, b) : pick(id, FIX[id] || [""]);
}
function goodText(pick, id, lv, kind, zone) {
  if (id === "knee_ok" && KNEE_GOOD[zone]) return pick("kneeok" + zone, KNEE_GOOD[zone]);
  const b = GOOD_LV[id] && GOOD_LV[id][lv]; if (b) return pick(id + lv, b);
  if (isBH(kind)) { const a = (kind === "양손 백핸드" ? GOOD_BH2[id] : GOOD_BH1[id]) || GOOD_BH[id]; if (a) return hw(pick("bh" + id, a)); }
  return pick(id, GOOD[id] || [""]);
}
const SV_EX_TXT = {  // 서브 '아주 좋음' 수준 칭찬 (리포트 serveFb lv 2)
  reach_ok: ["타점이 선수들 서브만큼 높아요!", "이 높이면 공을 위에서 꽂을 수 있어요. 아주 좋아요."], ext_ok: ["선수들처럼 팔을 잘 펴서 쳤어요."],
  toss_ok: ["토스 팔이 하늘을 찔렀어요. 아주 좋아요!", "토스 팔이 선수들만큼 높이 올라갔어요."], trophy_ok: ["트로피 자세가 아주 높아요. 교과서예요."], sknee_ok: ["무릎을 깊게 굽혀 힘을 꽉 모았어요.", "무릎을 선수들만큼 깊게 굽혔어요. 대단해요!"],
  follow_ok: ["끝까지 깊게 휘둘러 내려왔어요. 시원해요."], tilt_ok: ["어깨가 크게 기울어 몸이 하늘을 봤어요. 아주 좋아요!"], leap_ok: ["높이 뛰어오르면서 쳤어요. 다리 힘이 다 실렸어요!"] };
SV_EX_TXT.turn_ok = ["어깨를 선수들만큼 돌렸어요. 아주 좋아요!", "어깨가 끝까지 돌았어요. 선수들도 이만큼 돌아요."];  // 선수 평균 이상 (리포트 TURN_PRO)
const GOOD_LV = Object.fromEntries(Object.entries(SV_EX_TXT).map(([k, v]) => [k, { 2: v }]));
const GOOD_ORDER = ["retlow_ok", "turn_ok", "space_ok", "front_ok", "finish_ok", "knee_ok", "head_ok", "early", "height_ok", "reach_ok", "toss_ok", "trophy_ok", "tilt_ok", "sknee_ok", "leap_ok", "ext_ok", "follow_ok", "in_ok"],
  FIX_ORDER = ["retlow", "turn", "close", "far", "front", "finish", "knee", "head", "high", "low", "toss", "trophy", "tilt", "sknee", "leap", "reach", "ext", "follow", "net", "long", "wide"];
const NUM = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];

function phraser() {
  const used = {};
  return (key, arr) => {
    if (!(key in used)) used[key] = Math.floor(Math.random() * arr.length);
    return arr[used[key]++ % arr.length];
  };
}

// ---------- 이 영상에서 필요한 코칭 (2026-12-22, 사용자 '한 가지만 말고 필요한 코칭을 해 줘, 불필요한 말은 줄여 줘') ----------
// 샷 종류마다 고칠 점을 골라(최대 3가지) 그 점이 보이는 샷에서 그 장면에 멈춰 설명.
//  필요한 점 = 벗어난 정도(lv) 합이 2 이상(꽤 벗어남 1번 또는 조금 2번). 하나도 없으면 가장 큰 것 하나. 순서 = 리포트 훈련 순위 → lv 합.
//  샷 하나에 최대 2가지(덜 설명한 점 먼저, 그 종류 마지막 샷이면 아직 말 못 한 점 모두), 같은 점은 두 번까지만 설명하고 그 뒤는 한 번 걸러 짧은 한 마디.
//  칭찬은 앞에서 짚은 점을 고쳤을 때, 그 종류의 첫 깔끔한 샷, 3번 연속일 때만 말함(화면에는 늘 표시).
const NEED_MAX = 3, EXPLAIN_MAX = 2, PER_SHOT = 2;
function planCoaching(shots, top) {
  const pick = phraser(), out = new Map(), need = {}, scored = shots.filter(x => isScoredK(x.kind));
  const rankTop = (id) => { const k = (top || []).findIndex(d => d.id === id || d.id === "reach" && id === "ext"); return k < 0 ? 99 : k; };
  for (const g of ["포핸드", "백핸드", "서브", "슬라이스"]) {
    const w = {}; for (const x of scored) if (grpOf(x.kind) === g) for (const f of x.fb) if (FIX_ORDER.includes(f.id)) w[f.id] = (w[f.id] || 0) + (f.lv || 2);
    const ids = Object.keys(w).sort((a, b) => rankTop(a) - rankTop(b) || w[b] - w[a] || FIX_ORDER.indexOf(a) - FIX_ORDER.indexOf(b)), big = ids.filter(id => w[id] >= 2);
    need[g] = (big.length ? big : ids.slice(0, 1)).slice(0, NEED_MAX);
  }
  const told = {}, last = {}, shortN = {}, goodN = {}, run = {}, cited = {};
  const cite = (f) => { const t = f.ref && f.ref.say; if (!t || cited[t]) return ""; cited[t] = 1; return " " + t; };  // 선수 이야기는 같은 말을 한 번만 (2026-12-24)
  for (const x of shots) {
    const s = { talks: [], bad: [], ok: [], fixed: "", short: "", good: "", praise: "", note: "" }; out.set(x, s);
    if (!isScoredK(x.kind)) { s.note = x.kind === "공 넘기기" ? "살살 넘긴 공이라 코칭하지 않아요" : `${x.kind}는 코칭하지 않아요`; continue; }
    const g = grpOf(x.kind), G = SIDE[g], k = (id) => g + id, ids = new Set(x.fb.map(f => f.id)), fbOf = (id) => x.fb.find(f => f.id === id) || {};
    s.bad = need[g].filter(id => ids.has(id)); s.ok = need[g].filter(id => !ids.has(id) && ids.has(okOf(id)));
    const lastOne = !scored.slice(scored.indexOf(x) + 1).some(y => grpOf(y.kind) === g), n = (id) => told[k(id)] || 0;
    const fresh = s.bad.filter(id => n(id) < EXPLAIN_MAX).sort((a, b) => n(a) - n(b)).filter((id, i) => i < PER_SHOT || lastOne && !n(id));
    for (const id of fresh) {
      const f = fbOf(id), first = !n(id); told[k(id)] = n(id) + 1;
      s.talks.push({ id, text: fixText(pick, id, f.lv, x.kind, x.m.kneeZone) + ((first || (id === "close" || id === "far") && x.m.run >= 1.5 && !cited[f.cause]) && f.cause ? " " + (cited[f.cause] = f.cause) : "") + (first ? cite(f) : "") });
    }
    if (s.bad.length && !fresh.length) { const id = s.bad[0]; shortN[k(id)] = (shortN[k(id)] || 0) + 1; if (shortN[k(id)] % 2) s.short = pick("sh" + k(id), G.short[id]); }
    // 볼 점(최대 3가지)에 안 든 네트·아웃도 화면에는 꼭 쓰고, 다른 고칠 말이 없으면 짧게 말함 — 아웃이라 깎인 샷에 칭찬만 나오지 않게 (2026-12-24)
    const miss = AIR_IDS.find(id => ids.has(id) && !s.bad.includes(id)); if (miss) { s.miss = AIR_MISS[miss === "long" && g === "서브" ? "svlong" : miss]; if (!s.bad.length) s.short = s.miss; }
    const fx = s.ok.find(id => last[k(id)] === "bad" && n(id)); if (fx) s.fixed = G.fixed[fx];
    for (const id of s.bad) last[k(id)] = "bad"; for (const id of s.ok) last[k(id)] = "ok";
    const oks = GOOD_ORDER.filter(id => ids.has(id)), anyFix = FIX_ORDER.some(id => ids.has(id));
    if (oks.length) {
      const c = goodN[g] = (goodN[g] || 0) + 1, id = oks[(c - 1) % oks.length];
      const whole = !anyFix && (g === "서브" ? oks.length >= 4 && SV_CLEAN : g === "백핸드" && oks.length >= 3 && BH_CLEAN);
      s.good = whole && c % 2 ? pick("clean" + g, whole) : goodText(pick, id, fbOf(id).lv, x.kind, x.m.kneeZone);
    }
    run[g] = s.bad.length || s.miss || !oks.length ? 0 : (run[g] || 0) + 1;
    if (run[g] && run[g] % 3 === 0) s.praise = s.good = `${NUM[Math.min(10, run[g])]} 번 연속 좋아요!`;
    else if (run[g] === 1 && !told["p" + g]) { told["p" + g] = 1; s.praise = s.good; }
    if (!oks.length && !s.bad.length) s.note = "이번 샷은 찍힌 각도 때문에 잘 보지 못했어요";
  }
  return { said: out, need };
}

// ---------- 음성 ----------
// 폰에 깔린 목소리 중 가장 자연스러운 것을 고름 (2026-12-19, 사용자 요청 '컴퓨터 같지 않게').
// 브라우저 음성(speechSynthesis)은 폰 OS의 음성 엔진을 씀 → 기기마다 목소리가 다름. 신경망·고품질 음성이 있으면 그것을 우선.
// 직접 고른 목소리는 localStorage `tennis-coach`.voiceName.
let allKo = [];
const QUAL = [
  [/natural|neural|premium|enhanced|고품질|향상|wavenet|studio/i, 6],  // 신경망·고품질 (Edge 'Online (Natural)', 아이폰 'Yuna (고품질)')
  [/google/i, 3], [/samsung|삼성/i, 3], [/online/i, 2],
  [/heami|desktop|compact|eloquence|espeak/i, -4],                         // 오래된 합성 음성
];
function rank(v) { let s = v.localService === false ? 1 : 0; for (const [re, w] of QUAL) if (re.test(v.name) || re.test(v.voiceURI || "")) s += w; if (/^ko-KR$/i.test(v.lang.replace("_", "-"))) s += 1; return s; }
function loadVoices() { allKo = speechSynthesis.getVoices().filter(x => /^ko/i.test(x.lang)).sort((a, b) => rank(b) - rank(a)); }
if ("speechSynthesis" in window) { loadVoices(); speechSynthesis.addEventListener("voiceschanged", loadVoices); }
export const koVoices = () => allKo;
function pickVoice() { const P = pref(); return allKo.find(v => v.name === P.voiceName) || allKo[0] || null; }

// 말투: 한 번에 길게 읽지 않고 문장마다 나눠 읽음(사이에 자연스러운 쉼), 문장 끝을 말하듯이.
function spoken(text) {
  return String(text).replace(/[“”"]/g, "").replace(/\s*!\s*/g, "! ").replace(/(\d+)°/g, "$1도").replace(/(\d+)%/g, "$1퍼센트")
    .replace(/·/g, ", ").replace(/\s+/g, " ").trim();
}
// 말은 한 번에 하나: 앞 말이 끝나야 다음 말(기다리는 말은 하나만). 끊는 건 사람이 넘길 때·옮길 때·닫을 때(hush)만.
//  언제 말할지는 openCoach의 speak()가 장면에 맞춰 정함. 걸린 시간을 재서 이 기기의 말 속도(글자당 ms)를 배움 → 다음 장면 전에 끝날 말인지 미리 앎.
let spBusy = 0, spWait = null, spMs = 165, spKeep = [];
const spEst = (list) => 400 + spMs * list.join("").length;
function pump() {
  if (spBusy || !spWait) return;
  const g = spWait; spWait = null; const id = spBusy = Math.random() + 1;
  let t = 0, t0 = 0;
  const done = (ok) => {
    if (spBusy !== id) return; spBusy = 0; clearTimeout(t); spKeep = [];
    const n = g.list.join("").length; if (ok === true && t0 && n >= 8) spMs = Math.max(90, Math.min(320, 0.6 * spMs + 0.4 * (performance.now() - t0) / n));
    if (g.onend) g.onend(); pump();
  };
  t = setTimeout(done, 1500 + 1.6 * spEst(g.list));  // 끝났다는 신호가 안 오는 기기 대비
  const v = pickVoice();
  g.list.forEach((s, i) => {
    const u = new SpeechSynthesisUtterance(s); spKeep.push(u);  // 붙잡아 두지 않으면 크롬이 버려서 끝 신호가 안 올 수 있음
    u.lang = v ? v.lang : "ko-KR"; if (v) u.voice = v;
    u.rate = 1.0; u.pitch = 1.04;                       // 너무 빠르면 기계 같음
    if (!i) u.onstart = () => { t0 = performance.now(); };
    if (i === g.list.length - 1) { u.onend = () => done(true); u.onerror = done; }
    speechSynthesis.speak(u);
  });
}
const spList = (parts) => (Array.isArray(parts) ? parts : [parts]).map(spoken).filter(Boolean);
function say(parts, { onend = null } = {}) {
  const list = spList(parts);
  if (!("speechSynthesis" in window) || !list.length) { if (onend) onend(); return; }
  spWait = { list, onend }; pump();
}
const hush = () => { spWait = null; spBusy = 0; spKeep = []; if ("speechSynthesis" in window) speechSynthesis.cancel(); };

// 목소리 고르기 창 (코칭 화면 안)
function voicePanel(P, onClose) {
  const box = document.createElement("div");
  box.className = "cvp";
  const list = koVoices(), cur = pickVoice();
  box.innerHTML = `<div class="spread"><b>코칭 목소리</b><button class="btn sm" data-x>닫기</button></div>
    <label class="cvon"><input type="checkbox" id="cvOn" ${P.voice ? "checked" : ""}> 음성으로 코칭 듣기</label>
    ${list.length ? `<ul>${list.map((v, i) => `<li><label><input type="radio" name="cvv" value="${i}" ${cur && v.name === cur.name ? "checked" : ""}><span>${esc(v.name.replace(/Microsoft |Google |\(Korean.*?\)|- Korean/gi, "").trim() || v.name)}${i === 0 ? " <em>추천</em>" : ""}</span></label><button class="btn sm" data-try="${i}">▶ 듣기</button></li>`).join("")}</ul>`
      : `<p class="hint">이 폰에서 한국어 목소리를 찾지 못했어요.</p>`}
    <p class="hint">목소리는 폰에 깔린 음성 엔진을 써서 기기마다 달라요. 더 자연스러운 목소리를 받으려면:<br>
    · 갤럭시: 설정 → 일반 → 글자 읽어주기(텍스트 음성 변환) → 기본 엔진 'Google' → ⚙ → 음성 데이터 설치 → 한국어에서 마음에 드는 목소리 받기<br>
    · 아이폰: 설정 → 손쉬운 사용 → 읽기 및 말하기 → 음성 → 한국어 → 'Yuna (고품질)' 같은 고품질 음성 받기<br>받은 뒤 이 창을 다시 열면 목록에 나와요.</p>`;
  const tryV = (i) => { const v = list[i]; if (!v) return; hush(); const u = new SpeechSynthesisUtterance("좋아요! 공 옆까지 잘 따라갔어요. 이 느낌 그대로 가 볼까요?"); u.voice = v; u.lang = v.lang; u.rate = 1.0; u.pitch = 1.04; speechSynthesis.speak(u); };
  box.querySelectorAll("[data-try]").forEach(b => b.onclick = () => tryV(+b.dataset.try));
  box.querySelectorAll("input[name=cvv]").forEach(r => r.onchange = () => { P.voiceName = list[+r.value].name; setPref(P); tryV(+r.value); });
  box.querySelector("#cvOn").onchange = (e) => { P.voice = e.target.checked; setPref(P); if (!P.voice) hush(); };
  box.querySelector("[data-x]").onclick = () => { box.remove(); onClose(); };
  return box;
}

// ---------- 화면 ----------
// sess: results.js와 같은 것 (summary.shots, prev), clip(ci) → { D, url, label }
// 키(cm)를 설정에 넣었으면 거리를 cm로 (2026-12-20)
const distTxt = (v) => { let h = 0; try { h = +JSON.parse(localStorage.getItem("tennis-app-settings") || "{}").heightCm || 0; } catch (e) {} return h ? `약 ${Math.round(v * h)}cm` : `키의 ${Math.round(100 * v)}%`; };
export function openCoach(sess, clip, start = null) {
  const S = sess.summary;
  const P = pref();
  const all = [...S.shots].sort((a, b) => a.ci - b.ci || a.contact - b.contact);
  try { HAND = JSON.parse(localStorage.getItem("tennis-app-settings") || "{}").hand === "l" ? "l" : "r"; } catch (e) { HAND = "r"; }
  const { said, need } = planCoaching(all, [...taskState().cur.flatMap(t => TASK_FB[t].bad.map(id => ({ id }))), ...S.top]);  // 지금 과제를 먼저, 그다음 점수를 많이 잃는 순 (2026-12-22)
  const groups = ["포핸드", "백핸드", "서브", "슬라이스"].filter(g => all.some(x => isScoredK(x.kind) && grpOf(x.kind) === g)), many = groups.length > 1;
  const nameOf = (g, id) => (many ? g + " " : "") + SIDE[g].name[id];
  // 볼 점 목록: 종류마다 1순위 → 2순위 → … 순서. 끝 정리에만 씀 — 시작할 때 미리 말하지 않고 그 장면에서 처음 이야기함 (2026-12-22, 사용자 '처음에 먼저 말하지 말고 영상을 보면서 자연스럽게')
  const points = [0, 1, 2].flatMap(k => groups.filter(g => need[g][k]).map(g => ({ g, id: need[g][k] })));
  const saidOf = (x) => said.get(all.find(a => a.ci === x.ci && a.i === x.i));
  let unlocked = false;
  const heard = new Set();  // 이번에 실제로 이야기한 점(종류+항목). 중간 샷부터 보면 앞 샷 이야기는 안 들은 것
  const cis = [...new Set(all.map(x => x.ci))];
  const el = $("coach");
  el.hidden = false; document.body.style.overflow = "hidden";
  el.innerHTML = `
    <div class="sbar"><button class="btn sm" id="cClose">← 닫기</button><span class="grow">코칭 재생</span>
      <button class="btn sm${P.voice ? " on" : ""}" id="cVoice" aria-label="음성 코칭">${P.voice ? "🔊" : "🔇"}</button>
      <button class="btn sm${P.zoom ? " on" : ""}" id="cZoom">${"확대"}</button>
      <button class="btn sm${P.slow ? " on" : ""}" id="cSlow">${"느리게"}</button></div>
    ${cis.length > 1 ? `<div class="cclips" id="cClips">${cis.map(ci => `<button class="chipb" data-ci="${ci}">${esc(clip(ci).label)}</button>`).join("")}</div>` : ""}
    <div class="cstage" id="cStage"><video id="cVid" playsinline muted preload="auto"></video><canvas id="cCan"></canvas>
      <div class="ccue" id="cCue" hidden></div><div class="cair" id="cAir" hidden></div><button class="cbig" id="cBig" aria-label="재생">▶</button></div>
    <div class="ctl"><button class="btn" id="cPlay" aria-label="재생/멈춤">▶</button><div class="ctime" id="cTime"><i id="cHead"></i></div></div>
    <div class="wrap">
      <div class="ccard" id="cCard"><div class="k">코칭</div><div class="t">▶를 누르면 영상을 같이 보면서 이야기해 드려요</div><p class="hint">${P.slow ? "짚어 볼 장면이 나오면 잠깐 멈춰요. 화면을 누르면 바로 넘어가요. " : ""}아래 점을 누르면 그 샷으로 가요.</p></div>
      <div class="eyebrow" style="margin-top:14px">코칭 기록</div><ul class="clog" id="cLog"><li class="hint">재생하면 샷마다 여기에 쌓여요</li></ul>
    </div>`;
  const v = $("cVid"), can = $("cCan"), ctx = can.getContext("2d");
  let ci = start ? start.ci : cis[0], C = null, raf = 0, phaseKey = "", logged = new Set(), ended = false;
  let fired = new Set(), hold = null, prevRel = -1;  // 이미 멈춘 장면, 지금 멈춘 상태 { x, ids, timer }, 앞 그리기 때의 시각(장면을 지나는 순간을 앎)
  let talk = null, gate = false;  // 재생 중 하는 말 { limit = 이 시각 전에 끝나야 함 }, 말이 안 끝나 영상이 기다리는 중
  let cam = null;  // 확대: 화면 좌표의 초점(fx, fy)과 배율 z. 선수(골반)를 천천히 따라감

  function load(newCi, seekI = null) {
    quiet(); endHold(false); ci = newCi; ended = false; prevRel = -1; fired = new Set(); phaseKey = "";
    const c = clip(ci), D = c.D, t0 = D.t0 || 0, dur = D.ts[D.n - 1] + 1 / D.fps;
    const shots = all.filter(x => x.ci === ci).map(x => ({ ...x, tc: D.ts[x.contact],
      ha: x.hold ? D.ts[x.hold[0]] : null, hb: x.hold ? Math.max(D.ts[x.hold[1]], x.elF != null ? D.ts[x.elF] : 0) : null }));  // 팔꿈치를 잰 프레임까지 준비 자세로 보여 줌
    // 고칠 점마다 그 점이 보이는 시각. 0.12초 안에 붙은 장면은 한 번만 멈춰 같이 말함
    const at = (x, f) => {
      const sf = x.m.sv && x.m.sv.f;
      return sf && sf[f] != null ? D.ts[sf[f]] : sf && f === "ext" && sf.reach != null ? D.ts[sf.reach] : f === "finish" ? x.tc + 0.4 : AIR_IDS.includes(f) && x.m.air ? D.ts[x.m.air.path[Math.floor(x.m.air.path.length * 0.8)][0]] : f === "head" ? (x.m.headF != null ? D.ts[x.m.headF] : x.tc + 0.2) : f === "retlow" && x.m.ret ? x.tc - x.m.ret.gap - 0.35 : f === "turn" ? (x.m.turnF != null ? D.ts[x.m.turnF] : x.tc - 0.4) : x.tc;
    };
    const stops = [];
    for (const x of shots) {
      const L = saidOf(x).talks.map(q => ({ ...q, at: Math.max(0, Math.min(dur - 0.1, at(x, q.id))) })).sort((a, b) => a.at - b.at);
      x.stops = [];
      for (const q of L) { const p = x.stops[x.stops.length - 1]; if (p && q.at - p.at <= 0.12) p.items.push(q); else x.stops.push({ x, at: q.at, items: [q] }); }
      stops.push(...x.stops);
      x.from = Math.min(x.tc - 1.6, x.m && x.m.ret ? x.tc - x.m.ret.gap - 2.3 : 9e9, x.stops.length ? x.stops[0].at - 0.5 : 9e9);
    }
    stops.sort((a, b) => a.at - b.at);
    // 확대·공 원 크기 기준 = 샷 순간 키의 중앙값 (2026-12-24): 선수가 카메라 앞을 지나간 랠리는 영상 키가 커져 선수가 작게 보였음
    const hs = shots.map(x => x.m && x.m.hs).filter(Number.isFinite).sort((a, b) => a - b), Hp = hs.length ? hs[hs.length >> 1] : D.Hpx;
    C = { D, Hp, t0, dur, shots, stops, I: Object.fromEntries(D.kp.map((k, i) => [k, i])) };
    el.querySelectorAll("[data-ci]").forEach(b => b.classList.toggle("on", +b.dataset.ci === ci));
    $("cTime").innerHTML = `<i id="cHead"></i>` + shots.map((x, k) => `<button class="mk ${x.cls || "n"}" data-k="${k}" style="left:${(100 * x.tc / dur).toFixed(2)}%" aria-label="${esc(x.kind)} ${esc(x.t)}"></button>`).join("");
    $("cTime").querySelectorAll("[data-k]").forEach(b => b.onclick = (e) => { e.stopPropagation(); go(shots[+b.dataset.k].from, true); });
    const ss = seekI == null ? null : shots.find(x => x.i === seekI), sk = ss ? Math.max(0, ss.from) : 0;
    const seek = () => { v.currentTime = t0 + sk; prevRel = sk - 0.001; draw(); };
    if (v.getAttribute("src") !== c.url) { v.src = c.url; v.addEventListener("loadedmetadata", seek, { once: true }); } else seek();
  }
  function go(rel, play = false) { quiet(); endHold(false); fired = new Set(); ended = false; phaseKey = ""; const r = Math.max(0, Math.min(C.dur - 0.05, rel)); prevRel = r - 0.001; v.currentTime = C.t0 + r; logged = new Set([...logged].filter(k => !k.startsWith(ci + ":"))); if (play) start_(); }
  const start_ = () => {
    // 아이폰은 화면을 누른 그 순간에 한 번 말해 둬야 나중에 음성이 나옴 → 처음 누를 때 소리 없는 말 한 번
    if (!unlocked && P.voice && "speechSynthesis" in window) { unlocked = true; const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); }
    v.play().catch(() => {});
  };
  const quiet = () => { hush(); talk = null; gate = false; };
  // 재생 중에 하는 말: 다음 장면(다음 샷 치기 0.8초 전·다음 멈춤) 전에 끝나야 함.
  //  꼭 할 말(must)이 아니면 다 못 할 때 아예 말하지 않고(화면에는 있음), 꼭 할 말이면 그 샷 장면에서 바로 멈춰 말이 끝날 때까지 기다림(짐작보다 느리면 draw의 gate가 다음 장면 앞에서 멈춤).
  function speak(parts, rel, must, until = 9e9) {
    const list = spList(parts); if (!P.voice || !list.length || v.paused) return;
    const limit = Math.min(until, C.dur - 0.06, ...C.shots.filter(x => x.tc - 0.8 > rel).map(x => x.tc - 0.8), ...(P.slow ? C.stops.filter(q => q.at > rel && !fired.has(q)).map(q => q.at - 0.35) : []));
    const late = spEst(list) > 1000 * (limit - rel); if (late && !must) return;
    const me = talk = { limit }; if (late) { gate = true; v.pause(); }
    say(list, { onend: () => { if (talk !== me) return; talk = null; if (gate) { gate = false; start_(); } } });
  }
  $("cTime").onclick = (e) => { const r = $("cTime").getBoundingClientRect(); go((e.clientX - r.left) / r.width * C.dur); };
  const toggle = () => {
    if (hold) { endHold(true, true); return; }
    if (gate) { quiet(); start_(); return; }
    if (!v.paused) { v.pause(); return; }
    if (ended) { go(0); if (cis.length > 1) { load(cis[0]); v.addEventListener("seeked", start_, { once: true }); return; } }
    start_();
  };
  $("cPlay").onclick = toggle; $("cBig").onclick = toggle; v.onclick = toggle;
  v.onplay = () => { $("cPlay").textContent = "❚❚"; $("cBig").hidden = true; loop(); };
  v.onpause = () => { const w = hold || gate; $("cPlay").textContent = w ? "❚❚" : "▶"; $("cBig").hidden = !!w; };
  // 고칠 점 장면: 천천히 다가가 멈추고, 음성(또는 읽을 시간)이 끝나면 이어서 재생. 화면을 누르면 바로 넘어감
  const WHERE = { net: "친 공", long: "친 공", wide: "친 공", turn: "어깨가 가장 많이 돈 순간", finish: "마무리", follow: "마무리", head: "친 직후", retlow: "리턴 기다리는 자세", toss: "토스", trophy: "트로피 자세", sknee: "무릎 굽히는 순간", tilt: "트로피 자세" };
  function startHold(q) {
    const x = q.x, G = SIDE[grpOf(x.kind)], me = hold = { x, ids: new Set(q.items.map(p => p.id)), timer: 0 };
    fired.add(q); q.items.forEach(p => heard.add(grpOf(x.kind) + p.id)); prevRel = q.at; v.pause(); v.currentTime = C.t0 + q.at;
    const where = WHERE[q.items[0].id] || "공 맞는 순간", texts = q.items.map(p => p.text);
    cue(`<span>${esc(where)}</span><b>${esc(q.items.map(p => G.name[p.id]).join(" · "))}</b>`);  // 영상 위는 짧게(팔 선·공이 가리지 않게), 문장은 아래 카드
    card(`${esc(x.kind)} · ${esc(where)}`, "", texts.map(p => `<span class="ln r">! ${esc(p)}</span>`).join("") + `<span class="ln n">화면을 누르면 바로 넘어가요</span>`, "c-r");
    $("cBig").hidden = true; $("cPlay").textContent = "❚❚";
    const next = () => { if (hold === me) me.timer = setTimeout(() => { if (hold === me) endHold(true); }, 300); };
    if (P.voice) say(texts, { onend: next }); else me.timer = setTimeout(next, Math.max(2500, 1500 + 170 * texts.join("").length));
  }
  function endHold(play, skip = false) {
    if (!hold) return;
    clearTimeout(hold.timer); hold = null; cue("");
    if (skip) quiet();
    if (play) start_();
  }
  $("cVoice").onclick = () => {
    const old = el.querySelector(".cvp"); if (old) { old.remove(); return; }
    loadVoices();
    v.pause(); if (hold) { prevRel -= 0.01; fired = new Set([...fired].filter(q => q.x !== hold.x || q.at < prevRel)); } endHold(false); quiet(); v.onpause();  // 목소리를 고르는 동안 멈춤, 닫고 ▶를 누르면 그 장면부터
    el.appendChild(voicePanel(P, () => { hush(); $("cVoice").textContent = P.voice ? "🔊" : "🔇"; $("cVoice").classList.toggle("on", P.voice); }));
  };
  $("cZoom").onclick = () => { P.zoom = !P.zoom; setPref(P); $("cZoom").textContent = "확대"; $("cZoom").classList.toggle("on", P.zoom); cam = null; draw(); };
  $("cSlow").onclick = () => { P.slow = !P.slow; setPref(P); $("cSlow").textContent = "느리게"; $("cSlow").classList.toggle("on", P.slow); if (!P.slow) v.playbackRate = 1; };
  el.querySelectorAll("[data-ci]").forEach(b => b.onclick = () => { v.pause(); load(+b.dataset.ci); });
  $("cClose").onclick = close;
  v.onended = () => atEnd();
  v.onseeked = () => { if (!hold) phaseKey = phaseKey === "end" ? "end" : ""; draw(); };  // 멈춘 채 옮겨도 그 순간 코칭이 보이게
  function atEnd() {
    if (ended) return;
    v.pause(); ended = true;
    const k = cis.indexOf(ci);
    if (k >= 0 && k < cis.length - 1) { load(cis[k + 1]); v.addEventListener("seeked", start_, { once: true }); return; }
    finish();
  }
  function close() { endHold(false); cancelAnimationFrame(raf); v.pause(); quiet(); v.removeAttribute("src"); v.load(); el.hidden = true; el.innerHTML = ""; if ($("sess").hidden) document.body.style.overflow = ""; }

  function loop() { cancelAnimationFrame(raf); const tick = () => { draw(); if (!v.paused) raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }
  const frameAt = (rel) => { const ts = C.D.ts; let lo = 0, hi = ts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ts[m] <= rel + 1e-4) lo = m; else hi = m - 1; } return lo; };
  const pt = (f, k) => { const p = C.D.pose[f] && C.D.pose[f][C.I[k]]; return p && p[0] != null && !(p[2] < 0.5) ? p : null; };
  const ang = (a, b, c) => { const u = [a[0] - b[0], a[1] - b[1]], w = [c[0] - b[0], c[1] - b[1]]; const d = (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1); return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI; };

  function verdictSv(x) {
    const v = x.m.sv; if (!v || v.reach == null) return null;
    const p = Math.round(100 * v.reach), ok = !x.fb.some(f => f.id === "reach");  // 판정은 리포트 그대로(예전엔 0.20을 따로 써서 기준 0.24와 어긋났음)
    return { c: ok ? "g" : "r", t: ok ? `타점 코보다 키의 ${p}% 위 ✓ 높아요` : `타점 코보다 키의 ${p}% 위 ! 조금 낮아요` };
  }
  function verdictSp(x) {
    if (!isGround(x.kind) && !isSliceLike(x.kind)) return null;
    if (x.m.spHold) return { c: "n", t: "이 각도에선 공과의 거리를 못 재요" };
    if (x.m.sp == null) return { c: "n", t: "공 위치를 못 찾았어요" };
    const j = x.m.spJ, ok = j === "ok", d = distTxt(x.m.sp);  // 판정은 리포트 그대로
    if (j === "mid") return null;  // 애매한 거리는 아무 말도 안 함
    return { c: ok ? "g" : "r", t: ok ? `공과의 거리 ${d} ✓ 알맞아요` : `공과의 거리 ${d} ! ${j === "close" ? "너무 가까워요" : "너무 멀어요"}` };
  }
  const COL = { g: "#22c55e", r: "#ef4444", n: "#cbd5d1" };

  function card(k, t, sub = "", cls = "") { $("cCard").className = "ccard " + cls; $("cCard").innerHTML = `<div class="k">${k}</div>${t ? `<div class="t">${t}</div>` : ""}${sub ? `<p>${sub}</p>` : ""}`; }
  function cue(text) { const c = $("cCue"); if (!text) { c.hidden = true; return; } c.hidden = false; c.innerHTML = text; }
  // 칭찬(✓)·교정(!)을 줄마다. 이미 두 번 설명한 점은 이름만
  const lines = (s, x) => { const G = SIDE[grpOf(x.kind)], ln = (c, q) => `<span class="ln ${c}">${esc(q)}</span>`;
    return (s.fixed || s.good ? ln("g", "✓ " + (s.fixed || s.good)) : "") + s.bad.map(id => { const q = s.talks.find(p => p.id === id); return ln("r", "! " + (q ? q.text : G.name[id])); }).join("") + (s.miss ? ln("r", "! " + s.miss) : "") + (s.note ? ln("n", s.note) : ""); };
  function logShot(x, s) {
    const key = ci + ":" + x.i; if (logged.has(key)) return; logged.add(key);
    s.talks.forEach(q => heard.add(grpOf(x.kind) + q.id));
    const L = $("cLog"); if (L.querySelector(".hint")) L.innerHTML = "";
    const li = document.createElement("li");
    li.innerHTML = `<b class="${x.cls ? "sc-" + x.cls : ""}">${x.score == null ? "–" : x.score + "점"}</b><div><span>${esc(x.kind)} · ${esc(x.t)}${x.m.air ? " · " + esc(x.m.air.txt) : ""}</span>${lines(s, x)}</div>`;
    li.onclick = () => go(x.from, true);
    L.prepend(li);
  }

  function draw() {
    if (!C) return;
    const rel = v.currentTime - C.t0;
    // 화면 크기 맞추기 (영상은 contain)
    const box = $("cStage").getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    if (can.width !== Math.round(box.width * dpr) || can.height !== Math.round(box.height * dpr)) { can.width = Math.round(box.width * dpr); can.height = Math.round(box.height * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, box.width, box.height);
    const W = C.D.W, Hh = C.D.H, sc = Math.min(box.width / W, box.height / Hh), ox = (box.width - W * sc) / 2, oy = (box.height - Hh * sc) / 2;
    // 확대: 선수 키의 약 2.6배가 화면 높이에 들어오게(최대 4배), 골반을 가운데로. 영상은 CSS로, 그림은 같은 식으로 옮김
    const f0 = frameAt(rel), hipL = pt(f0, "l_hip"), hipR = pt(f0, "r_hip");
    const wide = hold && AIR_IDS.some(k => hold.ids.has(k));  // 날아간 공을 볼 때는 화면 전체
    if (wide) cam = null;
    else if (P.zoom && hipL && hipR) {
      const z = Math.max(1, Math.min(4, box.height / (2.6 * C.Hp * sc)));
      const tx = ox + (hipL[0] + hipR[0]) / 2 * sc, ty = oy + (hipL[1] + hipR[1]) / 2 * sc - 0.15 * C.Hp * sc;
      const lim = (v, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, v));
      const fx = lim(tx, ox + box.width / (2 * z), ox + W * sc - box.width / (2 * z)), fy = lim(ty, oy + box.height / (2 * z), oy + Hh * sc - box.height / (2 * z));
      if (!cam || Math.abs(cam.z - z) > 0.5) cam = { fx, fy, z };
      else { const k = v.paused ? 1 : 0.12; cam.fx += (fx - cam.fx) * k; cam.fy += (fy - cam.fy) * k; cam.z += (z - cam.z) * k; }
    } else if (!P.zoom) cam = null;
    const Z = cam || { fx: box.width / 2, fy: box.height / 2, z: 1 };
    v.style.transformOrigin = "0 0";
    v.style.transform = cam ? `translate(${box.width / 2 - Z.fx * Z.z}px, ${box.height / 2 - Z.fy * Z.z}px) scale(${Z.z})` : "";
    const X = (p) => [(ox + p[0] * sc - Z.fx) * Z.z + box.width / 2, (oy + p[1] * sc - Z.fy) * Z.z + box.height / 2];
    $("cHead").style.left = (100 * Math.max(0, Math.min(1, rel / C.dur))) + "%";
    if (!v.paused && !hold) {
      const q = P.slow && C.stops.find(q => !fired.has(q) && q.at > prevRel && q.at <= rel);
      if (q) { startHold(q); return; }
      if (talk && rel >= talk.limit) { gate = true; v.pause(); return; }  // 하던 말이 끝날 때까지 다음 장면으로 안 넘어감
      prevRel = rel;
    }
    if (rel >= C.dur - 0.03 && !v.paused) return atEnd();  // 구간 끝 (경기 원본에서 자른 랠리는 영상이 계속됨)
    if (ended) { airBadge(null); return; }  // 끝 정리 카드를 마지막 샷 카드로 덮어쓰지 않게
    // 지금 샷: 시작(접촉 1.6초 전, 리턴·이른 장면은 더 전) ~ 접촉 2.4초 후 중 가장 가까운 것. 멈춘 동안은 그 샷
    let x = hold ? hold.x : null;
    if (!x) for (const s of C.shots) if (rel >= s.from && rel <= s.tc + 2.4 && (!x || Math.abs(s.tc - rel) < Math.abs(x.tc - rel))) x = s;
    if (P.slow && !v.paused) {
      const near = C.stops.some(q => !fired.has(q) && q.at > rel && rel >= q.at - 0.35), slow = x && rel >= x.tc - 0.4 && rel <= x.tc + 0.35;
      const want = near ? 0.3 : slow ? 0.5 : 1; if (v.playbackRate !== want) v.playbackRate = want;
    }
    airBadge(x && rel >= x.tc + 0.1 && !(hold && !AIR_IDS.some(k => hold.ids.has(k))) ? x : null);  // 다른 점을 짚으려고 멈춘 동안은 다리 등을 가리지 않게 숨김
    if (!x) { if (phaseKey !== "none") { phaseKey = "none"; cue(""); } return; }
    const s = saidOf(x), inHold = (id) => !!hold && hold.ids.has(id);
    const vs = verdictSp(x);
    const holdA = x.ha != null ? x.ha - 0.05 : x.tc - 0.55, holdB = x.hb != null ? x.hb + 0.15 : x.tc - 0.35;
    let phase = rel < holdA ? "cue" : rel <= holdB && rel < x.tc - 0.05 ? "set" : rel < Math.max(x.tc + 0.5, P.slow && x.stops.length ? x.stops[x.stops.length - 1].at + 0.02 : 0) ? "hit" : "res";
    // 서브 리턴 (2026-12-21): 상대가 서브하는 순간(타구음) −0.1~+0.4초 = 스플릿 스텝 큐. 스플릿 스텝은 판정하지 않음(리포트 retInfo 설명)
    const hsR = x.m && x.m.ret ? x.tc - x.m.ret.gap : null;
    if (hsR != null && phase === "cue") phase = rel < hsR - 0.1 ? "ret" : rel <= hsR + 0.4 ? "split" : "cue";
    // 어깨 돌리기를 보는 샷이면 잰 순간(turnF) ±0.2초만 어깨 선·카드 (2026-12-21: '준비 자세' 구간 전체에 그리면 서브 직후 장면에도 그려졌음)
    const seesTurn = s.bad.includes("turn") || s.ok.includes("turn"), tT = x.m && x.m.turnF != null ? C.D.ts[x.m.turnF] : null;
    if (seesTurn && tT != null) { if (Math.abs(rel - tT) <= 0.2 && phase !== "hit" && phase !== "res") phase = "turn"; else if (phase === "cue" && rel > tT + 0.2) phase = "set"; }  // 잰 순간이 지나면 큐를 다시 띄우지 않게
    // 그리기
    const f = frameAt(rel);
    if (hold ? inHold("turn") : phase === "turn") {  // 어깨 회전: 잰 순간의 두 어깨 선 + 돈 각도(추정)
      const a = pt(f, "l_sh"), b = pt(f, "r_sh");
      if (a && b) { const col = COL[s.ok.includes("turn") ? "g" : "r"]; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(...X(a)); ctx.lineTo(...X(b)); ctx.stroke(); label(X(b), x.m.turn != null ? `어깨 약 ${turnDeg(x.m.turn)}° 돎` : "어깨", col); }
    }
    if (x.kind === "포핸드" && !hold && phase === "set") {
      const h = C.D.hand || "r", a = pt(f, h + "_sh"), b = pt(f, h + "_el"), c = pt(f, h + "_wr");
      if (a && b && c) {
        const col = COL.n;  // 참고 숫자라 색으로 판정하지 않음
        ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.strokeStyle = col;
        ctx.beginPath(); ctx.moveTo(...X(a)); ctx.lineTo(...X(b)); ctx.lineTo(...X(c)); ctx.stroke();
        for (const p of [a, b, c]) { ctx.beginPath(); ctx.arc(...X(p), 5, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.stroke(); }
        label(X(b), `${Math.round(ang(a, b, c))}°`, col);
      }
    }
    if ((phase === "hit" || phase === "res") && rel >= x.tc - 0.05 && rel <= x.tc + (x.m.air ? 0.3 : 0.9) && x.ball) {  // 친 공 궤적이 있으면 그 글자와 겹치지 않게 일찍 지움
      const col = COL[vs ? vs.c : "n"], B = X(x.ball), r = Math.max(9, 0.035 * C.Hp * sc * Z.z);
      ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(B[0], B[1], r, 0, 7); ctx.stroke();
      if (x.cx != null && !x.m.spHold && x.m.spJ !== "mid") {
        const Cx = X([x.cx, 0])[0], half = 0.25 * C.Hp * sc * Z.z;
        ctx.setLineDash([6, 5]); ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff";
        ctx.beginPath(); ctx.moveTo(Cx, B[1] - half); ctx.lineTo(Cx, B[1] + half); ctx.stroke(); ctx.setLineDash([]);
        ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(Cx, B[1]); ctx.lineTo(B[0] + (B[0] > Cx ? -r : r), B[1]); ctx.stroke();
        label([(Cx + B[0]) / 2, B[1] - 14], distTxt(x.m.sp), col);
      }
    }
    if (x.m.air && x.m.air.path && !(hold && !AIR_IDS.some(inHold)) && rel >= x.tc) {  // 친 공이 날아간 자리: 지금 프레임까지
      const q = x.m.air.path.filter(p => p[0] <= f), col = COL[AIR_IDS.includes(x.m.air.res) ? "r" : x.m.air.res ? "g" : "n"], end = rel <= C.D.ts[x.m.air.path[x.m.air.path.length - 1][0]] + 0.8;
      if (q.length > 1 && end) {
        ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = col; ctx.beginPath(); if (x.ball) ctx.moveTo(...X(x.ball)); q.forEach((p, i) => i || x.ball ? ctx.lineTo(...X([p[1], p[2]])) : ctx.moveTo(...X([p[1], p[2]]))); ctx.stroke();
      }
    }
    if (hold && isServe(x.kind)) for (const fid of [...hold.ids].filter(k => !AIR_IDS.includes(k))) {  // 서브: 그 항목과 관련된 팔·다리
      const h = C.D.hand || "r", o = h === "r" ? "l" : "r", line = (ks) => { const q = ks.map(k => pt(f, k)); if (q.every(Boolean)) { ctx.beginPath(); ctx.moveTo(...X(q[0])); q.slice(1).forEach(p => ctx.lineTo(...X(p))); ctx.stroke(); } };
      ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.strokeStyle = COL.r;
      if (fid === "toss") line([o + "_sh", o + "_el", o + "_wr"]);
      else if (fid === "sknee" || fid === "leap") { line(["l_hip", "l_kn", "l_an"]); line(["r_hip", "r_kn", "r_an"]); }
      else if (fid === "tilt") line(["l_sh", "r_sh"]);
      else line([h + "_sh", h + "_el", h + "_wr"]);
      const ref = fid === "trophy" ? ["l_sh", "r_sh"] : fid === "follow" ? ["l_hip", "r_hip"] : fid === "toss" || fid === "reach" ? ["nose", "nose"] : null;
      if (ref) { const a = pt(f, ref[0]), b = pt(f, ref[1]); if (a && b) { const y = X([0, (a[1] + b[1]) / 2])[1], cx = X([(a[0] + b[0]) / 2, 0])[0]; ctx.setLineDash([8, 6]); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(cx - 90, y); ctx.lineTo(cx + 90, y); ctx.stroke(); ctx.setLineDash([]); label([cx + 90, y], { trophy: "어깨 높이", follow: "허리 높이", toss: "코 높이", reach: "코 높이" }[fid], "#fff"); } }
    }
    if (inHold("head")) {  // 머리: 코 위치 원 + 접촉 순간 코 위치(점선 원)
      const n = pt(f, "nose"), n0 = pt(x.contact, "nose");
      if (n0) { ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.arc(...X(n0), 16, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke(); ctx.setLineDash([]); }
      if (n) { ctx.beginPath(); ctx.arc(...X(n), 16, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = COL.r; ctx.stroke(); }
    }
    if (inHold("finish") || inHold("knee") || inHold("retlow") || inHold("low")) {
      const h = C.D.hand || "r";
      if (inHold("finish")) {
        const l = pt(f, "l_sh"), r = pt(f, "r_sh"), w = pt(f, h + "_wr");
        if (l && r) { const y = X([0, (l[1] + r[1]) / 2])[1]; ctx.setLineDash([8, 6]); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(X(l)[0] - 60, y); ctx.lineTo(X(r)[0] + 60, y); ctx.stroke(); ctx.setLineDash([]); label([X(r)[0] + 60, y], "어깨 높이", "#fff"); }
        if (w) { ctx.beginPath(); ctx.arc(...X(w), 9, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = COL.r; ctx.stroke(); }
      } else {
        ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.strokeStyle = COL.r;
        for (const sd of ["l", "r"]) { const a = pt(f, sd + "_hip"), b = pt(f, sd + "_kn"), c = pt(f, sd + "_an"); if (a && b && c) { ctx.beginPath(); ctx.moveTo(...X(a)); ctx.lineTo(...X(b)); ctx.lineTo(...X(c)); ctx.stroke(); } }
      }
    }
    // 글 (단계가 바뀔 때만)
    const key = `${ci}:${x.i}:${phase}`;
    if (key === phaseKey || hold) return;
    phaseKey = key;
    const kindTxt = esc(x.kind);
    if (phase === "split") {
      cue(`<span>서브 리턴</span><b>지금 스플릿 스텝!</b>`);
      card("서브 리턴 · 상대가 치는 순간", "살짝 뛰었다가 두 발을 넓게 착지해요. 착지하면서 공 방향으로 첫 발.", "스플릿 스텝은 화면으로 판정하지 않고 큐만 보여 줘요");
    } else if (phase === "ret") {
      cue(`<span>다음 샷 · 서브 리턴</span><b>낮게 기다렸다가, 상대가 치면 스플릿 스텝</b>`);
      card("다음 샷 · 서브 리턴", "", "상대가 토스하면 무릎을 굽혀요");
      speak(["낮게 기다려요."], rel, false, hsR);
    } else if (phase === "cue") {
      // 큐는 글로만, 앞에서 이미 이야기한 점만(아직 안 본 점을 미리 말하지 않음): 바로 앞 같은 종류 샷에서 놓친 점, 없으면 처음 이야기한 점
      const g = isScoredK(x.kind) ? grpOf(x.kind) : "", k = all.findIndex(a => a.ci === x.ci && a.i === x.i), pr = g && all.slice(0, k).reverse().find(a => isScoredK(a.kind) && grpOf(a.kind) === g);
      const told = g ? need[g].filter(q => heard.has(g + q)) : [], id = (pr && said.get(pr).bad.find(q => told.includes(q))) || told[0];
      cue(`<span>다음 샷 · ${kindTxt}</span>${id ? `<b>${esc(SIDE[g].cue[id])}</b>` : ""}`);
      card("다음 샷 · " + kindTxt, "", g ? (told.length ? "아까 이야기한 것: " + esc(told.map(q => SIDE[g].name[q]).join(", ")) : "") : "채점하지 않는 샷이에요");
    } else if (phase === "turn") {
      cue("");
      const tk = s.ok.includes("turn"); card("어깨가 가장 많이 돈 순간", `${tk ? "어깨가 옆으로 돌았어요" : "어깨가 덜 돌았어요"}${x.m.turn != null ? ` · 약 ${turnDeg(x.m.turn)}°` : ""}`, "네트에서 70° 이상 돌면 통과 (90° = 완전히 옆)", "c-" + (tk ? "g" : "r"));
    } else if (phase === "set") {
      cue("");
      if (x.kind === "포핸드" && x.m.el != null) card("준비 자세", `팔꿈치 약 ${Math.round(x.m.el)}°`, "참고 숫자예요. 점수에는 안 들어가요");
      else card("준비 자세 · " + kindTxt, "라켓을 뒤로 빼는 중", "");
    } else if (phase === "hit") {
      cue("");
      const vv = vs || verdictSv(x);
      if (vv) card("공 맞는 순간", esc(vv.t), "", "c-" + vv.c);
      else card("공 맞는 순간 · " + kindTxt, "", "");
    } else {
      cue("");
      card(`${kindTxt}${x.score == null ? "" : ` · <span class="sc-${x.cls}">${x.score}점</span>`}`, "", (x.m.air ? `<span class="ln n">${esc(x.m.air.txt)}</span>` : "") + lines(s, x), "c-" + (s.bad.length || s.miss ? "r" : s.good ? "g" : "n"));
      logShot(x, s);
      // 멈춰서 이미 설명한 샷은 다시 말하지 않음. '느리게'가 꺼져 있으면(안 멈춤) 여기서 첫 고칠 점을 말함
      const fix = !P.slow && s.talks.length ? s.talks[0].text : s.short;
      if (fix) speak([fix], rel, true); else if (s.fixed) speak([s.fixed], rel, true); else speak([s.praise], rel, false);
    }
  }
  // 친 공 표시 (2026-12-24, 사용자 '코칭 영상에도 구질·속도 표현'): 영상 왼쪽 아래에 속도 크게 + 도는 공 그림(탑스핀 = 날아가는 쪽으로, 슬라이스 = 반대로) + 구질·결과. 음성은 숫자를 말하지 않음
  function airBadge(x) {
    const c = $("cAir"), a = x && x.m.air, k = a ? `${ci}:${x.i}` : "";
    if (c.dataset.k === k) return;
    c.dataset.k = k; c.hidden = !a; if (!a) return;
    const p = a.path, left = p && p.length > 1 && p[p.length - 1][1] < p[0][1], turn = a.spin === "탑스핀" ? !left : a.spin === "슬라이스" ? left : null;  // true = 시계 방향
    const res = a.res ? a.txt.split(" · ").pop() : "";
    c.innerHTML = `<b>${a.kmh}<small>km/h</small></b>${a.spin ? `<span class="sp"><i class="${turn == null ? "" : turn ? "cw" : "ccw"}"></i>${esc(a.spin)}</span>` : ""}${res ? `<span class="${a.res === "in" ? "g" : "r"}">${esc(res)}</span>` : ""}`;
  }
  function label(p, text, col) {
    ctx.font = "700 15px system-ui,sans-serif"; const w = ctx.measureText(text).width + 12;
    const x0 = Math.max(2, Math.min(can.width / (window.devicePixelRatio || 1) - w - 2, p[0] + 10)), y0 = Math.max(2, p[1] - 28);
    ctx.fillStyle = "rgba(15,23,20,.78)"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x0, y0, w, 24, 6) : ctx.rect(x0, y0, w, 24); ctx.fill();
    ctx.fillStyle = col; ctx.fillText(text, x0 + 6, y0 + 17);
  }
  // 끝: 이번 영상 정리 + 지난번과 비교
  function finish() {
    cue(""); airBadge(null); phaseKey = "end";
    const Pv = sess.prev, lines = [], st = taskState(), ck = checksOf(S), pck = Pv ? (Pv.ck || null) : null;
    st.cur.forEach((id, k) => {
      const c = ck[id]; if (!c.n) return;
      const r = pck && pck[id] ? cmpRate(pck[id], c) : "none", pp = r === "up" ? ` · ▲ 지난번 ${pck[id].pct}%` : r === "down" ? ` · ▼ 지난번 ${pck[id].pct}%` : r === "same" ? " · 지난번과 비슷" : r === "none" ? "" : ` · 지난번 ${pck[id].pct}%`;  // 우연한 차이는 비슷 (growth.js)
      lines.push(`과제 ${["①", "②"][k]} ${TASKS[id].label}: ${TASKS[id].unit} ${c.n}구 중 ${c.ok}구 (${c.pct}%)${pp}`);
    });
    const va = Pv ? cmpAvg(Pv, makeEntry(sess)) : "none";
    if (va === "up" || va === "down") lines.push(`평균 점수 지난번 ${Pv.avg}점 → 이번 ${S.avg}점`);
    for (const k of S.air || []) lines.push(`${k.kind} 공 속도: 보통 ${k.kmh}km/h${k.n > 1 ? ` · 최고 ${k.max}km/h` : ""}`);
    if (!(S.air || []).length) { const w = airWhy(sess.items); if (w) lines.push(w); }
    // 볼 점마다 몇 구 중 몇 구 됐는지, 70%가 안 되면 다음에 할 것
    const res = points.map(p => { let ok = 0, n = 0; for (const x of all) if (isScoredK(x.kind) && grpOf(x.kind) === p.g) { const s = said.get(x), a = s.ok.includes(p.id); if (a || s.bad.includes(p.id)) { n++; if (a) ok++; } } return { ...p, ok, n }; });
    const todo = res.filter(r => r.ok < 0.7 * r.n);
    card("영상 끝", S.avg == null ? "" : `평균 ${S.avg}점 ${esc(S.grade || "")}`,
      [...res.map(r => `${nameOf(r.g, r.id)}: ${r.n}구 중 ${r.ok}구 성공`), ...lines].map(esc).join("<br>") + todo.slice(0, 3).map(r => `<br><b class="cext">${esc(nameOf(r.g, r.id))} → ${esc(SIDE[r.g].cue[r.id])}</b>`).join(""), todo.length ? "c-r" : "c-g");
    if (P.voice) say(todo.length ? ["다음 연습 때 기억할 것.", ...todo.slice(0, 2).map(r => SIDE[r.g].cue[r.id] + ".")] : [points.length ? "고칠 점을 거의 다 고쳤어요." : "고칠 점이 거의 없었어요."]);
  }
  load(ci, start ? start.i : null);
}
