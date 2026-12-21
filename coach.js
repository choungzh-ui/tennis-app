import { taskState, checksOf, TASKS } from "./results.js?v=46ab7ea1";
// 코칭 보며 재생 (2026-12-19, 사용자 요청): 분석한 영상을 재생하면서 샷마다 그 순간에 코칭을 보여 주고(원하면 읽어 줌).
// 새로 재는 것은 없음: 점수·판정·준비 자세 구간·공 위치는 리포트(report_template.html)가 계산해 summary로 보낸 값 그대로.
// 화면 위 팔 선·각도 숫자만 그 프레임의 관절 위치로 그림(판정은 리포트의 중앙값 기준).
//
// 샷 하나의 흐름 (접촉 시각 tc 기준, 초):
//   tc−1.6 ~ 준비 자세 시작 : 다음 샷 종류 + 큐
//   준비 자세 구간          : (포핸드) 라켓 팔 선 + 팔꿈치 각도, 리포트 판정 색
//   tc−0.4 ~ tc+0.35        : 0.5배속(켜 두었을 때)
//   tc−0.05 ~ tc+0.6        : 공 위치 + 몸 중심선 + 공과 몸 사이 거리
//   tc+0.6 ~ tc+2.4         : 점수 + 코멘트(같은 판정도 매번 다른 말, 앞 샷·지난번과 비교)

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
const grpOf = (k) => k === "포핸드" ? "포핸드" : isBH(k) ? "백핸드" : isServe(k) ? "서브" : "슬라이스";
const unq = (s) => String(s || "").replace(/[“”"]/g, "");
const turnDeg = (r) => Math.round(Math.acos(Math.max(0, Math.min(1, r))) * 180 / Math.PI);  // 어깨 폭 비율 → 돈 각도(추정, 리포트와 같은 식)

// ---------- 코칭 말 (2026-12-19, 사용자 요청: 점수는 말하지 않고 코치처럼 잘한 건 칭찬, 고칠 건 피드백) ----------
// 샷마다 '칭찬 한 마디(잘한 점이 있으면)' + '고칠 점과 어떻게 고칠지(있으면)' + '앞 샷과 비교(있으면)'.
// 판정 id는 리포트 feedback()의 것 그대로. 말에는 숫자를 넣지 않음(듣기에 자연스럽고, 나중에 녹음 파일로 바꾸기 쉬움).
const GOOD = {  // 잘한 점 → 칭찬 (우선순위 = 현재 과제 먼저)
  turn_ok: ["어깨가 먼저 돌았어요. 몸통으로 치는 준비, 좋아요.", "라켓보다 어깨가 먼저 돌았어요. 그거예요!", "옆으로 잘 돌아섰어요."],
  retlow_ok: ["리턴을 낮은 자세로 기다렸어요. 첫 발이 빨라요.", "무릎을 굽히고 서브를 기다렸어요. 좋아요."],
  elbow_ok: ["준비 자세 좋았어요. 팔꿈치를 잘 접었어요.", "테이크백이 컴팩트했어요. 아주 좋아요.", "라켓을 허리 옆에 두고 잘 준비했어요.", "팔꿈치 굽힘, 딱 좋았어요.", "작게 빼서 준비한 거, 그거예요!"],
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
  elbow: ["팔이 쭉 펴졌어요. 다음엔 라켓을 허리 옆에 두고 팔꿈치를 접어서 준비해요.", "테이크백이 조금 커요. 팔꿈치를 굽혀서 작게 빼 봐요.", "라켓이 크게 돌았어요. 팔꿈치를 몸 가까이 붙여 보세요.", "준비할 때 팔이 펴졌어요. 달리면서 라켓은 허리 옆, 기억해요."],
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
  elbow: { 1: ["팔꿈치가 살짝 펴졌어요. 조금만 더 접으면 돼요.", "거의 다 됐어요. 라켓을 뺄 때 팔꿈치를 조금만 더 굽혀요."],
    3: ["팔이 쭉 펴진 채로 라켓을 크게 돌렸어요. 팔꿈치를 접고, 라켓은 허리 옆. 이것만 기억해요.", "라켓이 너무 크게 돌아요. 팔꿈치를 굽혀서 짧게 빼요. 라켓 끝이 뒤 벽이 아니라 옆 벽을 가리키게요."] },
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
const SV_IDS = ["toss", "trophy", "tilt", "sknee", "leap", "reach", "ext", "follow"], SV_OKS = ["reach_ok", "toss_ok", "trophy_ok", "tilt_ok", "sknee_ok", "leap_ok", "ext_ok", "follow_ok"];
const SV_NAME = { toss: "토스 팔", reach: "타점 높이", sknee: "무릎 굽힘", trophy: "트로피 자세", ext: "팔 펴기", follow: "마무리", tilt: "어깨 기울기", leap: "뛰어오르기" };
const SV_CUE = { toss: "토스한 손은 하늘을 가리킨 채로", reach: "가장 높은 곳에서 쭉 뻗어 치기", sknee: "무릎 굽혔다가 위로 밀어 올리기", trophy: "팔꿈치는 어깨 높이, 라켓은 등 뒤로", ext: "팔을 끝까지 펴서 맞히기", follow: "끝까지 휘둘러 내려오기", tilt: "토스 쪽 어깨는 위, 라켓 쪽 어깨는 아래", leap: "무릎 굽혔다가 공을 향해 위로" };
const SV_CLEAN = ["토스부터 마무리까지 흠잡을 데가 없어요.", "깔끔한 서브예요. 이 리듬 그대로!", "교과서 같은 서브였어요.", "토스, 트로피, 타점, 다 좋았어요.", "이 서브 아주 좋아요. 몸이 기억하게 한 번 더!"];
const SV_FIXED = { toss: "아까 낮았던 토스 팔, 이번엔 하늘까지 잘 뻗었어요!", reach: "아까보다 타점이 높아졌어요!", sknee: "이번엔 무릎을 굽혀 다리를 썼어요. 그거예요!", trophy: "트로피 자세가 아까보다 좋아졌어요!", ext: "이번엔 팔을 쭉 펴서 쳤어요!", follow: "이번엔 끝까지 휘둘러 내려왔어요!", tilt: "이번엔 어깨가 기울었어요. 그거예요!", leap: "이번엔 발이 떴어요! 다리를 썼어요." };
const SV_SHORT = { toss: ["토스 팔은 하늘로!", "토스 손, 한 번 더 들고 있어요."], reach: ["더 높이 뻗어서!", "타점, 조금만 더 위로."], sknee: ["무릎 굽혔다 밀어 올리기!", "다리, 한 번 더 써요."], trophy: ["팔꿈치 높이!", "트로피에서 팔꿈치 들기."], ext: ["팔 쭉 펴서!", "끝까지 뻗어요."], follow: ["끝까지 내려와요!", "스윙 끊지 말고."], tilt: ["어깨 기울이기!", "토스 쪽 어깨 위로."], leap: ["위로 뛰어!", "다리로 밀어 올려요."] };
const SV_STOPS = 2;
// 백핸드 전용 (2026-12-21, 사용자 '백핸드 코칭 피드백도 다양하게'): 예전엔 포핸드와 같은 문장(팔·옆구리 기준)을 썼고, 칭찬은 늘 첫 항목(어깨 돌리기),
//  핵심 모드에서 핵심이 포핸드 항목(팔꿈치)이면 백핸드가 모두 '관계없는 샷'으로 조용했음. → 백핸드 말투·양손/한손 구분·잘한 항목 돌아가며·백핸드 핵심 따로.
//  {nd} = 라켓을 안 쥔 손(오른손잡이 = 왼손), {d} = 라켓 쪽(오른).
const BH_IDS = ["close", "far", "turn", "knee", "finish", "head", "low", "high"], BH_OKS = ["space_ok", "turn_ok", "finish_ok", "knee_ok", "head_ok", "height_ok"];
const BH_NAME = { close: "공과 거리 두기", far: "공에 다가가기", turn: "어깨 돌리기", knee: "무릎 굽히기", finish: "끝까지 휘두르기", head: "머리 고정", low: "낮은 공에 내려가기", high: "높은 공 피하기" };
const BH_CUE = { close: "공은 몸 앞, 팔 하나 거리", far: "잔걸음으로 공 옆까지", turn: "라켓 쪽 어깨가 턱 밑으로", knee: "앞 무릎 굽혀 낮게", finish: "끝까지 휘둘러 어깨 위로", head: "맞는 자리를 끝까지 보기", low: "무릎 굽혀 공 높이까지", high: "한 발 물러서서 허리 높이로" };
const BH_FIXED = { close: "이번엔 백핸드 거리를 잘 뒀어요!", far: "이번엔 공 옆까지 잘 갔어요!", turn: "이번엔 어깨가 턱 밑까지 돌았어요. 그거예요!", knee: "이번엔 무릎을 굽혀 낮게 쳤어요!", finish: "이번엔 끝까지 휘둘렀어요!", head: "이번엔 머리를 끝까지 고정했어요!", low: "이번엔 낮은 공에 잘 내려갔어요!", high: "이번엔 치기 좋은 높이에서 맞혔어요!" };
const BH_SHORT = { close: ["한 발 비켜서!", "공은 몸 앞에."], far: ["더 다가가요!", "잔걸음 하나 더."], turn: ["어깨 먼저!", "턱 밑까지 돌려요."], knee: ["낮게!", "앞 무릎 굽혀요."], finish: ["끝까지!", "어깨 위로 넘겨요."], head: ["머리 그대로!", "맞는 자리 보기."], low: ["무릎으로 내려가요!"], high: ["한 발 뒤로!"] };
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
let HAND = "r";
const hw = (s) => s ? s.replace(/\{nd\}/g, HAND === "l" ? "오른손" : "왼손").replace(/\{d\}/g, HAND === "l" ? "왼" : "오른") : s;
const okOf = (id) => ["close", "far"].includes(id) ? "space_ok" : ["low", "high"].includes(id) ? "height_ok" : id + "_ok";
// 핵심 모드에서 따로 코칭하는 샷 종류 (그 종류에서 가장 자주 나온 고칠 점 하나)
const SIDE = { "서브": { is: (k) => isServe(k), ids: SV_IDS, name: SV_NAME, cue: SV_CUE, fixed: SV_FIXED, short: SV_SHORT, stops: SV_STOPS },
  "백핸드": { is: (k) => isBH(k), ids: BH_IDS, name: BH_NAME, cue: BH_CUE, fixed: BH_FIXED, short: BH_SHORT, stops: 2 } };
function sideFocus(shots, g) {
  const G = SIDE[g], n = {}; for (const x of shots) if (G.is(x.kind)) for (const f of x.fb) if (G.ids.includes(f.id)) n[f.id] = (n[f.id] || 0) + 1;
  return G.ids.filter(id => n[id]).sort((a, b) => n[b] - n[a])[0] || "";
}
const serveFocus = (shots) => sideFocus(shots, "서브");  // 이 영상 서브에서 가장 자주 나온 고칠 점 (같으면 SV_IDS 순서)
// 고칠 점·칭찬 문장 고르기 (백핸드면 백핸드 문장, 양손/한손 구분)
function fixText(pick, id, lv, kind) {
  if (isBH(kind)) { const two = kind === "양손 백핸드", b = FIX_BH_LV[id] && FIX_BH_LV[id][lv];
    if (b) return hw(pick("bh" + id + lv, b));
    const a = (two ? FIX_BH2[id] : FIX_BH1[id]) || FIX_BH[id]; if (a) return hw(pick("bh" + id, a)); }
  const b = FIX_LV[id] && FIX_LV[id][lv]; return b ? pick(id + lv, b) : pick(id, FIX[id] || [""]);
}
function goodText(pick, id, lv, kind) {
  const b = GOOD_LV[id] && GOOD_LV[id][lv]; if (b) return pick(id + lv, b);
  if (isBH(kind)) { const a = (kind === "양손 백핸드" ? GOOD_BH2[id] : GOOD_BH1[id]) || GOOD_BH[id]; if (a) return hw(pick("bh" + id, a)); }
  return pick(id, GOOD[id] || OKNOW);
}
const SV_EX_TXT = {  // 서브 '아주 좋음' 수준 칭찬 (리포트 serveFb lv 2)
  reach_ok: ["와, 타점이 정말 높아요. 하늘 끝에서 맞혔어요!", "이 높이면 공을 위에서 꽂을 수 있어요. 최고예요."], ext_ok: ["팔이 끝까지 쭉 펴졌어요. 완벽해요."],
  toss_ok: ["토스 팔이 하늘을 찔렀어요. 아주 좋아요!"], trophy_ok: ["트로피 자세가 아주 높아요. 교과서예요."], sknee_ok: ["무릎을 깊게 굽혀 힘을 꽉 모았어요."],
  follow_ok: ["끝까지 깊게 휘둘러 내려왔어요. 시원해요."], tilt_ok: ["어깨가 크게 기울어 몸이 하늘을 봤어요. 아주 좋아요!"], leap_ok: ["높이 뛰어오르면서 쳤어요. 다리 힘이 다 실렸어요!"] };
const GOOD_LV = { ...Object.fromEntries(Object.entries(SV_EX_TXT).map(([k, v]) => [k, { 2: v }])), elbow_ok: { 2: ["준비 자세가 아주 컴팩트해요. 팔꿈치가 딱 접혀 있어요.", "라켓이 허리 옆에 딱 있어요. 교과서 같아요."] } };
const GOOD_ORDER = ["retlow_ok", "elbow_ok", "turn_ok", "space_ok", "front_ok", "finish_ok", "knee_ok", "head_ok", "early", "height_ok", "reach_ok", "toss_ok", "trophy_ok", "tilt_ok", "sknee_ok", "leap_ok", "ext_ok", "follow_ok"],
  FIX_ORDER = ["elbow", "retlow", "turn", "close", "far", "front", "finish", "knee", "head", "high", "low", "toss", "trophy", "tilt", "sknee", "leap", "reach", "ext", "follow"];
const BUT = ["다만", "그런데", "하나만 더,", ""];  // 칭찬 뒤 교정 앞에 붙이는 말
const NUM = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉", "열"];

function phraser() {
  const used = {};
  return (key, arr) => {
    if (!(key in used)) used[key] = Math.floor(Math.random() * arr.length);
    return arr[used[key]++ % arr.length];
  };
}

// 샷 순서대로 코칭 말 만들기. 반환: { good, fix, cmp } (각각 한 문장, 없으면 "")
function buildComments(shots) {
  const pick = phraser(), hist = { "포핸드": [], "백핸드": [], "서브": [], "슬라이스": [] };
  const out = new Map();
  for (const x of shots) {
    if (!isScoredK(x.kind)) { out.set(x, { good: "", fix: "", cmp: "", note: `${x.kind}는 코칭하지 않아요` }); continue; }
    const ids = new Set(x.fb.map(f => f.id)), key = grpOf(x.kind), sv = isServe(x.kind);
    const bh = isBH(x.kind), oks = sv ? SV_OKS.filter(id => ids.has(id)) : bh ? BH_OKS.filter(id => ids.has(id)) : [];  // 서브·백핸드는 잘한 항목을 돌아가며 칭찬
    const gId = oks.length ? oks[hist[key].length % oks.length] : GOOD_ORDER.find(id => ids.has(id)), fId = FIX_ORDER.find(id => ids.has(id));
    const fbOf = (id) => x.fb.find(f => f.id === id) || {};
    const gLv = gId ? fbOf(gId).lv : 0, fLv = fId ? fbOf(fId).lv : 0;
    const clean = !fId && ((sv && oks.length >= 4) || (bh && oks.length >= 3));
    const good = clean && hist[key].length % 2 === 0 ? (sv ? pick("svclean", SV_CLEAN) : pick("bhclean", BH_CLEAN)) : gId ? goodText(pick, gId, gLv, x.kind) : "";
    let fix = fId ? fixText(pick, fId, fLv, x.kind) : "";
    const cause = fId ? fbOf(fId).cause || "" : "";
    if (fix && cause) fix += " " + cause;  // 두 문제가 이어진 경우 원인까지
    if (fix && good) { const b = pick("but", BUT); if (b) fix = `${b} ${fix}`; }
    const H = hist[key], prev = H[H.length - 1];
    let cmp = "";
    if (prev && sv) {
      const fx = SV_IDS.find(id => prev.ids.has(id) && ids.has(id + "_ok"));
      if (fx) cmp = SV_FIXED[fx];
      else if (x.m.sv && prev.m.sv && x.m.sv.reach != null && prev.m.sv.reach != null && x.m.sv.reach - prev.m.sv.reach >= 0.05 && !ids.has("reach")) cmp = "아까보다 더 높은 데서 맞혔어요.";
    } else if (prev && bh && BH_IDS.some(id => prev.ids.has(id) && ids.has(okOf(id)) && !ids.has(id))) {
      cmp = BH_FIXED[BH_IDS.find(id => prev.ids.has(id) && ids.has(okOf(id)) && !ids.has(id))];
    } else if (prev) {
      if (prev.ids.has("elbow") && ids.has("elbow_ok")) cmp = "아까 펴졌던 팔꿈치, 이번엔 바로 고쳤네요!";
      else if ((prev.ids.has("close") || prev.ids.has("far")) && ids.has("space_ok")) cmp = "아까보다 거리를 훨씬 잘 맞췄어요!";
      else if (x.m.el != null && prev.m.el != null && prev.m.el - x.m.el >= 10) cmp = "아까보다 팔꿈치가 더 접혔어요. 좋아지고 있어요.";
      else if (x.m.el != null && prev.m.el != null && x.m.el - prev.m.el >= 10 && !fId) cmp = "아까보다 팔이 조금 더 펴졌어요.";
      else if (prev.fid && ids.has(prev.fid + "_ok")) cmp = "아까 고칠 점을 이번엔 바로 고쳤네요!";
    }
    H.push({ ids, m: x.m, fid: fId || "" });
    const streak = (id) => { let n = 0; for (let k = H.length - 1; k >= 0 && H[k].ids.has(id); k--) n++; return n; };
    if (!cmp && ids.has("elbow_ok") && streak("elbow_ok") >= 3) cmp = `${NUM[Math.min(10, streak("elbow_ok"))]} 번 연속 컴팩트해요. 이대로 쭉 가요!`;
    else if (!cmp && sv) { let k = 0; for (let j = H.length - 1; j >= 0 && !SV_IDS.some(id => H[j].ids.has(id)); j--) k++; if (!fId && k >= 3) cmp = `${NUM[Math.min(10, k)]} 번 연속 깔끔한 서브예요!`; }
    else if (!cmp && bh && !fId) { let k = 0; for (let j = H.length - 1; j >= 0 && !BH_IDS.some(id => H[j].ids.has(id)); j--) k++; if (k >= 3) cmp = `${NUM[Math.min(10, k)]} 번 연속 깔끔한 백핸드예요!`; }
    if (!cmp && ids.has("space_ok") && streak("space_ok") >= 3) cmp = `${NUM[Math.min(10, streak("space_ok"))]} 번 연속 거리가 딱 좋아요!`;
    const note = !good && !fix ? "이번 샷은 찍힌 각도 때문에 잘 보지 못했어요" : "";
    out.set(x, { good, fix, cmp, note, fid: fId || "", fixRaw: fId ? fix.replace(/^(다만|그런데|하나만 더,) /, "") : "" });
  }
  return out;
}

// ---------- 오늘의 핵심 하나 (2026-12-21, 사용자 요청 '모든 피드백을 다 하지 말고 가장 먼저 고칠 부분을 임팩트 있게') ----------
// 핵심 = 리포트의 '이번 주 고칠 1가지'(summary.top[0], 샷당 잃은 점수가 가장 큰 훈련). 영상에서는 이것만 말함:
//  그 점을 못 한 샷 = 처음 3번만 그 장면에서 멈춰 설명(첫 번째는 왜 중요한지까지), 그 뒤는 멈추지 않고 짧게 한 마디.
//  잘한 샷 = 칭찬(앞에서 못 했다가 고치면 더 크게), 상관없는 샷·다른 고칠 점 = 말하지 않음. 끝에 '핵심 몇 구 중 몇 구 성공'.
const FOCUS_FB = { elbow: ["elbow"], far: ["far"], close: ["close"], turn: ["turn"], finish: ["finish"], knee: ["knee"], head: ["head"], high: ["high"], low: ["low"],
  toss: ["toss"], reach: ["reach", "ext"], trophy: ["trophy"], sknee: ["sknee"], follow: ["follow"], tilt: ["tilt"], leap: ["leap"] };
const FOCUS_OK = { elbow: ["elbow_ok"], far: ["space_ok"], close: ["space_ok"], turn: ["turn_ok"], finish: ["finish_ok"], knee: ["knee_ok"], head: ["head_ok"], high: ["height_ok"], low: ["height_ok"],
  toss: ["toss_ok"], reach: ["reach_ok"], trophy: ["trophy_ok"], sknee: ["sknee_ok"], follow: ["follow_ok"], tilt: ["tilt_ok"], leap: ["leap_ok"] };
const FOCUS_STOPS = 3;
const FIXED = ["그거예요! 아까 놓친 걸 바로 고쳤어요.", "바로 그거예요! 이번엔 됐어요.", "좋아요, 이번엔 제대로 했어요!"];
const AGAIN = ["또 놓쳤어요. 다음 샷에서 다시!", "아직이에요. 한 번 더!", "아깝네요. 다음엔 꼭!"];  // 큐는 다음 샷 앞에서 말하므로 여기선 짧게
const OKNOW = ["좋아요, 핵심 잘 지켰어요.", "이번 샷 핵심 성공!", "그렇죠, 그 느낌이에요."];
function focusComments(shots, said, F) {
  const bad = FOCUS_FB[F.id] || [F.id], okIds = FOCUS_OK[F.id] || [F.id + "_ok"], pick = phraser();
  // 서브는 오늘의 핵심(그라운드)과 따로: 이 영상 서브에서 가장 자주 나온 고칠 점 하나만 (2026-12-21, 예전엔 서브가 모두 '관계없는 샷'으로 조용했음)
  // 백핸드도 오늘의 핵심이 백핸드에 없는 항목(팔꿈치 = 포핸드만)이면 백핸드에서 가장 자주 나온 고칠 점 하나 (2026-12-21)
  const SFM = {};
  if (!SV_IDS.includes(F.id)) SFM["서브"] = sideFocus(shots, "서브");
  if (!shots.some(x => isBH(x.kind) && x.fb.some(f => bad.includes(f.id) || okIds.includes(f.id)))) SFM["백핸드"] = sideFocus(shots, "백핸드");
  let nBad = 0, prev = "", run = 0;
  const nSd = {}, sdPrevBad = {};
  for (const x of shots) {
    const s = said.get(x); if (!s) continue;
    const g = isServe(x.kind) ? "서브" : isBH(x.kind) ? "백핸드" : "", GF = g && SFM[g];
    if (GF) {
      const G = SIDE[g], ids = new Set(x.fb.map(f => f.id)), f = x.fb.find(q => q.id === GF), base = { good: s.good, cmp: s.cmp };
      Object.assign(s, { good: "", fix: "", cmp: "", note: "", fid: "", fixRaw: "", rel: "", stop: false, short: "", svc: true, sg: g, svRel: "" });
      if (f) {
        const k = nSd[g] = (nSd[g] || 0) + 1; sdPrevBad[g] = true; s.svRel = "bad";
        let fx = k <= G.stops ? fixText(pick, GF, f.lv, x.kind) : pick(g + "s" + GF, G.short[GF]);
        if (k <= G.stops && f.cause) fx += " " + f.cause;
        Object.assign(s, { fid: GF, fix: fx, fixRaw: fx, stop: k <= G.stops, good: k > G.stops ? "" : base.good });
      } else if (ids.has(okOf(GF))) {
        s.svRel = "ok"; s.good = sdPrevBad[g] ? G.fixed[GF] : base.good; s.cmp = sdPrevBad[g] ? "" : base.cmp; sdPrevBad[g] = false;
      } else { s.good = base.good; s.note = base.good ? "" : `이번 ${g}는 잘 보지 못했어요`; }
      continue;
    }
    Object.assign(s, { good: "", fix: "", cmp: "", note: "", fid: "", fixRaw: "", rel: "", stop: false, short: "" });
    if (!isScoredK(x.kind)) continue;
    const ids = new Set(x.fb.map(f => f.id)), fid = bad.find(id => ids.has(id)), ok = !fid && okIds.some(id => ids.has(id));
    if (fid) {
      nBad++; run = 0;
      const lv = (x.fb.find(f => f.id === fid) || {}).lv, bank = FIX_LV[fid] && FIX_LV[fid][lv];
      const fx = bank && !isBH(x.kind) ? pick(fid + lv, bank) : FIX[fid] || isBH(x.kind) ? fixText(pick, fid, lv, x.kind) : (F.bad ? F.bad[0] + "." : "");
      Object.assign(s, { rel: "bad", fid, fix: fx, fixRaw: fx, nBad, stop: nBad <= FOCUS_STOPS, short: pick("again", AGAIN) });
    } else if (ok) {
      run++;
      const okId = okIds.find(id => ids.has(id));
      s.rel = "ok";
      s.good = prev === "bad" ? pick("fixed", FIXED) : goodText(pick, okId, (x.fb.find(f => f.id === okId) || {}).lv, x.kind);
      if (run >= 3) s.cmp = `${NUM[Math.min(10, run)]} 번 연속 성공!`;
    } else s.note = "오늘의 핵심과 관계없는 샷이에요";
    if (s.rel) prev = s.rel;
  }
  return SFM;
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
// 말 끊김 방지 (2026-12-20, 사용자 '하던 말을 끊고 다음 말을 함'): 예전엔 코멘트·멈춤 코칭이 말하는 중인 문장을 cancel()로 끊었음.
//  지금: 말하는 중이면 끝날 때까지 기다렸다가 이어서 말함. 기다리는 말은 하나만 두고, 더 새 말이 오면 그것으로 바꿈(지나간 샷 이야기를 늦게 하지 않게).
//  큐(cue)는 말하는 중이거나 기다리는 말이 있으면 건너뜀. 끊는 건 사람이 화면을 눌러 넘길 때·닫을 때(hush)만.
let spBusy = 0, spWait = null;
function pump() {
  if (spBusy || !spWait) return;
  const g = spWait; spWait = null; const id = spBusy = Math.random() + 1;
  let t = 0;
  const done = () => { if (spBusy !== id) return; spBusy = 0; clearTimeout(t); if (g.onend) g.onend(); pump(); };
  t = setTimeout(done, (1500 + 170 * g.list.join("").length) * 1.6);  // 끝났다는 신호가 안 오는 기기 대비
  if (g.onstart) g.onstart();
  const v = pickVoice();
  g.list.forEach((s, i) => {
    const u = new SpeechSynthesisUtterance(s);
    u.lang = v ? v.lang : "ko-KR"; if (v) u.voice = v;
    u.rate = 1.0; u.pitch = 1.04;                       // 너무 빠르면 기계 같음
    if (i && /^\d/.test(s)) u.pitch = 1.0;
    if (i === g.list.length - 1) { u.onend = done; u.onerror = done; }
    speechSynthesis.speak(u);
  });
}
function say(parts, { cue = false, onend = null, onstart = null } = {}) {
  if (!("speechSynthesis" in window)) return;
  const list = (Array.isArray(parts) ? parts : [parts]).map(spoken).filter(Boolean);
  if (!list.length) return;
  if (cue && (spBusy || spWait)) return;
  if (spWait && spWait.onend) spWait.onend();  // 바뀌어 못 한 말도 기다리던 쪽은 넘어가게
  spWait = { list, onend, onstart }; pump();
}
const hush = () => { spWait = null; spBusy = 0; if ("speechSynthesis" in window) speechSynthesis.cancel(); };
const STOP_LEAD = ["여기 보세요.", "잠깐 볼게요.", "이 장면이요.", "여기서 잠깐."];
const LEAD = ["자,", "이번엔", "기억하세요.", "다시 한번,", ""];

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
  const tryV = (i) => { const v = list[i]; if (!v) return; hush(); const u = new SpeechSynthesisUtterance("좋아요! 팔꿈치를 굽힌 채로 준비했어요. 이 느낌 그대로 가 볼까요?"); u.voice = v; u.lang = v.lang; u.rate = 1.0; u.pitch = 1.04; speechSynthesis.speak(u); };
  box.querySelectorAll("[data-try]").forEach(b => b.onclick = () => tryV(+b.dataset.try));
  box.querySelectorAll("input[name=cvv]").forEach(r => r.onchange = () => { P.voiceName = list[+r.value].name; setPref(P); tryV(+r.value); });
  box.querySelector("#cvOn").onchange = (e) => { P.voice = e.target.checked; setPref(P); if (!P.voice) hush(); };
  box.querySelector("[data-x]").onclick = () => { box.remove(); onClose(); };
  return box;
}

// ---------- 화면 ----------
// sess: results.js와 같은 것 (summary.shots·th·cues, prev), clip(ci) → { D, url, label }
// 키(cm)를 설정에 넣었으면 거리를 cm로 (2026-12-20)
const distTxt = (v) => { let h = 0; try { h = +JSON.parse(localStorage.getItem("tennis-app-settings") || "{}").heightCm || 0; } catch (e) {} return h ? `약 ${Math.round(v * h)}cm` : `키의 ${Math.round(100 * v)}%`; };
export function openCoach(sess, clip, start = null) {
  const S = sess.summary, th = S.th || { el: 130, spLo: 0.35, spHi: 0.55 }, cues = S.cues || {};
  const P = pref();
  const all = [...S.shots].sort((a, b) => a.ci - b.ci || a.contact - b.contact);
  try { HAND = JSON.parse(localStorage.getItem("tennis-app-settings") || "{}").hand === "l" ? "l" : "r"; } catch (e) { HAND = "r"; }
  const said = buildComments(all), pickL = phraser();
  const F = S.top && S.top[0] && FOCUS_FB[S.top[0].id] ? S.top[0] : null;  // 오늘의 핵심 하나 (없으면 예전처럼 샷마다 칭찬·교정)
  const SFM = F ? focusComments(all, said, F) : { "서브": serveFocus(all) };  // 서브 핵심(가장 자주 나온 서브 고칠 점), 핵심 모드면 백핸드 핵심도
  const SF = SFM["서브"] || "", BF = SFM["백핸드"] || "";
  const useF = (s) => F && !(s && s.svc);  // 핵심 모드라도 서브(·백핸드 핵심)는 따로 코칭
  const sName = (s) => s && s.sg ? SIDE[s.sg].name[SFM[s.sg]] || "" : "";
  const tally = () => { let ok = 0, n = 0; for (const x of all) { const s = said.get(x); if (s && s.rel) { n++; if (s.rel === "ok") ok++; } } return { ok, n }; };
  let introDone = false;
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
      <div class="ccue" id="cCue" hidden></div><button class="cbig" id="cBig" aria-label="재생">▶</button></div>
    <div class="ctl"><button class="btn" id="cPlay" aria-label="재생/멈춤">▶</button><div class="ctime" id="cTime"><i id="cHead"></i></div></div>
    <div class="wrap">
      ${F ? `<div class="ccard c-r" id="cCard"><div class="k">오늘의 핵심 하나</div><div class="t">${esc(F.title)}</div><p><span class="ln r">! ${esc(F.bad ? F.bad[0] : "")}. 이것만 고치면 샷마다 평균 ${Math.round(F.avg)}점이 올라가요.</span><span class="ln n">영상에서는 이것만 짚어 드려요. ▶를 누르세요.</span></p></div>`
        : `<div class="ccard" id="cCard"><div class="k">코칭</div><div class="t">▶를 누르면 샷마다 코칭해 드려요</div><p class="hint">샷 순간은 천천히 보여 주고, 공 위치와 팔꿈치 각도를 영상 위에 그려요. 아래 점을 누르면 그 샷으로 가요.</p></div>`}
      <div class="eyebrow" style="margin-top:14px">코칭 기록</div><ul class="clog" id="cLog"><li class="hint">재생하면 샷마다 여기에 쌓여요</li></ul>
    </div>`;
  const v = $("cVid"), can = $("cCan"), ctx = can.getContext("2d");
  let ci = start ? start.ci : cis[0], C = null, raf = 0, phaseKey = "", logged = new Set(), ended = false;
  let stopped = new Set(), hold = null;  // 고칠 점 장면에서 멈춘 상태 { key, timer }
  let cam = null;  // 확대: 화면 좌표의 초점(fx, fy)과 배율 z. 선수(골반)를 천천히 따라감

  function load(newCi, seekI = null) {
    ci = newCi; ended = false;
    const c = clip(ci), D = c.D, t0 = D.t0 || 0, dur = D.ts[D.n - 1] + 1 / D.fps;
    const shots = all.filter(x => x.ci === ci).map(x => ({ ...x, tc: D.ts[x.contact],
      ha: x.hold ? D.ts[x.hold[0]] : null, hb: x.hold ? Math.max(D.ts[x.hold[1]], x.elF != null ? D.ts[x.elF] : 0) : null }));  // 팔꿈치를 잰 프레임까지 준비 자세로 보여 줌
    for (const x of shots) { const s0 = said.get(all.find(a => a.ci === x.ci && a.i === x.i)) || {}, f = F && !s0.stop ? "" : s0.fid; const sf = x.m.sv && x.m.sv.f; x.stopAt = !f ? null : sf && sf[f] != null ? D.ts[sf[f]] : sf && f === "ext" && sf.reach != null ? D.ts[sf.reach] : f === "elbow" ? (x.elF != null ? D.ts[x.elF] : x.ha != null ? (x.ha + x.hb) / 2 : null) : f === "finish" ? Math.min(x.tc + 0.4, dur - 0.1) : f === "head" ? (x.m.headF != null ? D.ts[x.m.headF] : Math.min(x.tc + 0.2, dur - 0.1)) : f === "retlow" && x.m.ret ? Math.max(0, x.tc - x.m.ret.gap - 0.35) : f === "turn" ? (x.m.turnF != null ? D.ts[x.m.turnF] : Math.max(0, x.tc - 0.4)) : x.tc; }
    C = { D, t0, dur, shots, I: Object.fromEntries(D.kp.map((k, i) => [k, i])) };
    el.querySelectorAll("[data-ci]").forEach(b => b.classList.toggle("on", +b.dataset.ci === ci));
    $("cTime").innerHTML = `<i id="cHead"></i>` + shots.map((x, k) => `<button class="mk ${x.cls || "n"}" data-k="${k}" style="left:${(100 * x.tc / dur).toFixed(2)}%" aria-label="${esc(x.kind)} ${esc(x.t)}"></button>`).join("");
    $("cTime").querySelectorAll("[data-k]").forEach(b => b.onclick = (e) => { e.stopPropagation(); go(shots[+b.dataset.k].tc - 1.6, true); });
    const ss = seekI == null ? null : shots.find(x => x.i === seekI), at = ss ? Math.max(0, ss.tc - 1.6) : 0;
    const seek = () => { v.currentTime = t0 + at; draw(); };
    if (v.getAttribute("src") !== c.url) { v.src = c.url; v.addEventListener("loadedmetadata", seek, { once: true }); } else seek();
  }
  function go(rel, play = false) { endHold(false); stopped = new Set(); ended = false; phaseKey = ""; v.currentTime = C.t0 + Math.max(0, Math.min(C.dur - 0.05, rel)); logged = new Set([...logged].filter(k => !k.startsWith(ci + ":"))); if (play) v.play().catch(() => {}); }
  $("cTime").onclick = (e) => { const r = $("cTime").getBoundingClientRect(); go((e.clientX - r.left) / r.width * C.dur); };
  const toggle = () => { if (hold) { endHold(true); return; } if (v.paused) { if (ended) { ended = false; go(0); } v.play().catch(() => {}); } else v.pause(); };
  $("cPlay").onclick = toggle; $("cBig").onclick = toggle; v.onclick = toggle;
  v.onplay = () => {
    $("cPlay").textContent = "❚❚"; $("cBig").hidden = true; loop();
    if (F && !introDone) { introDone = true; if (P.voice) say(["오늘은 딱 하나만 볼게요.", `${F.title}.`, F.bad ? F.bad[0] + "." : "", "이것만 고치면 점수가 확 올라가요.", SF ? `서브는 따로 ${SV_NAME[SF]} 하나만 볼게요.` : "", BF ? `백핸드는 ${BH_NAME[BF]} 하나만 볼게요.` : ""]); }
  };
  v.onpause = () => { $("cPlay").textContent = hold ? "❚❚" : "▶"; $("cBig").hidden = !!hold; };
  // 고칠 점 장면: 천천히 다가가 멈추고, 음성(또는 읽을 시간)이 끝나면 이어서 재생. 화면을 누르면 바로 넘어감
  function startHold(x, s) {
    const key = ci + ":" + x.i; stopped.add(key);
    v.pause(); v.currentTime = C.t0 + x.stopAt;
    const where = { elbow: "준비 자세", turn: "어깨가 가장 많이 돈 순간", finish: "마무리", follow: "마무리", head: "친 직후", retlow: "리턴 기다리는 자세", toss: "토스", trophy: "트로피 자세", sknee: "무릎 굽히는 순간", tilt: "트로피 자세", leap: "공 맞는 순간" }[s.fid] || "공 맞는 순간";
    hold = { key, timer: 0, done: false, fid: s.fid };
    const FF = useF(s) ? F : null;
    const imp = FF && s.nBad === 1 && FF.bad ? FF.bad[1] : "";  // 처음 멈출 때만 왜 중요한지까지
    cue(FF ? `<span>핵심! · ${esc(where)}</span><b>${esc(FF.title)}</b>` : s.svc ? `<span>${esc(s.sg)} 핵심!</span><b>${esc(sName(s))}</b>` : `<span>잠깐! · ${esc(where)}</span>`);  // 영상 위는 짧게(팔 선·공이 가리지 않게), 문장은 아래 카드
    card(FF ? `핵심 · ${esc(FF.title)} · ${s.nBad}번째` : `잠깐! · ${esc(x.kind)} ${where}`, "", `<span class="ln r">! ${esc(s.fixRaw)}</span>${imp ? `<span class="ln c">${esc(imp)}</span>` : ""}<span class="ln n">화면을 누르면 바로 넘어가요</span>`, "c-r");
    $("cBig").hidden = true; $("cPlay").textContent = "❚❚";
    const est = 1500 + 170 * (s.fixRaw.length + imp.length);  // 음성이 끝났다는 신호가 안 와도 넘어가게
    const next = () => { if (hold && hold.key === key && !hold.done) { hold.done = true; hold.timer = setTimeout(() => endHold(true), 600); } };
    // 앞 말이 끝날 때까지 기다릴 수 있어서, 넘어가는 시간은 멈춤 코칭을 말하기 시작할 때부터 셈
    if (P.voice) say([pickL("stop", STOP_LEAD), s.fixRaw, imp], { onend: next, onstart: () => { if (hold && hold.key === key) { clearTimeout(hold.timer); hold.timer = setTimeout(next, est * 1.6); } } });
    else hold.timer = setTimeout(next, Math.max(2500, est));
  }
  function endHold(play) {
    if (!hold) return;
    clearTimeout(hold.timer); hold = null; cue("");
    if (play) { hush(); v.play().catch(() => {}); }
  }
  $("cVoice").onclick = () => {
    const old = el.querySelector(".cvp"); if (old) { old.remove(); return; }
    loadVoices();
    el.appendChild(voicePanel(P, () => { $("cVoice").textContent = P.voice ? "🔊" : "🔇"; $("cVoice").classList.toggle("on", P.voice); }));
  };
  $("cZoom").onclick = () => { P.zoom = !P.zoom; setPref(P); $("cZoom").textContent = "확대"; $("cZoom").classList.toggle("on", P.zoom); cam = null; draw(); };
  $("cSlow").onclick = () => { P.slow = !P.slow; setPref(P); $("cSlow").textContent = "느리게"; $("cSlow").classList.toggle("on", P.slow); if (!P.slow) v.playbackRate = 1; };
  el.querySelectorAll("[data-ci]").forEach(b => b.onclick = () => { v.pause(); load(+b.dataset.ci); });
  $("cClose").onclick = close;
  v.onended = () => atEnd();
  v.onseeked = () => draw();  // 멈춘 채 옮겨도 그 순간 코칭이 보이게
  function atEnd() {
    if (ended) return;
    v.pause(); ended = true;
    const k = cis.indexOf(ci);
    if (k >= 0 && k < cis.length - 1) { load(cis[k + 1]); v.addEventListener("seeked", () => v.play().catch(() => {}), { once: true }); return; }
    finish();
  }
  function close() { endHold(false); cancelAnimationFrame(raf); v.pause(); hush(); v.removeAttribute("src"); v.load(); el.hidden = true; el.innerHTML = ""; if ($("sess").hidden) document.body.style.overflow = ""; }

  function loop() { cancelAnimationFrame(raf); const tick = () => { draw(); if (!v.paused) raf = requestAnimationFrame(tick); }; raf = requestAnimationFrame(tick); }
  const frameAt = (rel) => { const ts = C.D.ts; let lo = 0, hi = ts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ts[m] <= rel + 1e-4) lo = m; else hi = m - 1; } return lo; };
  const pt = (f, k) => { const p = C.D.pose[f] && C.D.pose[f][C.I[k]]; return p && p[0] != null && !(p[2] < 0.5) ? p : null; };
  const ang = (a, b, c) => { const u = [a[0] - b[0], a[1] - b[1]], w = [c[0] - b[0], c[1] - b[1]]; const d = (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1); return Math.acos(Math.max(-1, Math.min(1, d))) * 180 / Math.PI; };

  function verdictEl(x) {
    if (x.kind !== "포핸드") return null;
    if (x.m.setMiss || x.m.elAngle) return { c: "n", t: "이 장면에선 팔꿈치를 못 재요" };
    if (x.m.el == null) return { c: "n", t: "팔꿈치가 잘 안 보였어요" };
    const ok = x.m.elBent != null ? x.m.elBent : x.m.el <= th.el, lv = (x.fb.find(f => f.id === "elbow") || {}).lv || 0;
    if (ok && x.m.el > th.el) return { c: "g", t: "손 어깨 높이 ✓ 라켓 세워 짧게 준비" };  // 정면 촬영: 각도는 펴져 보여도 손이 어깨 높이면 굽힘 (템플릿 wristTop)
    return { c: ok ? "g" : "r", t: ok ? `팔꿈치 ${Math.round(x.m.el)}° ✓ ${x.m.el <= th.el - 20 ? "확실히 굽혀서 준비" : "굽혀서 준비"}` : `팔꿈치 ${Math.round(x.m.el)}° ! ${["팔이 펴졌어요", "조금 펴졌어요", "많이 펴졌어요", "쭉 펴졌어요"][lv]} (기준 ${th.el}° 이하)` };
  }
  function verdictSv(x) {
    const v = x.m.sv; if (!v || v.reach == null) return null;
    const p = Math.round(100 * v.reach), ok = !x.fb.some(f => f.id === "reach");  // 판정은 리포트 그대로(예전엔 0.20을 따로 써서 기준 0.24와 어긋났음)
    return { c: ok ? "g" : "r", t: ok ? `타점 코보다 키의 ${p}% 위 ✓ 높아요` : `타점 코보다 키의 ${p}% 위 ! 조금 낮아요` };
  }
  function verdictSp(x) {
    if (!isGround(x.kind) && !isSliceLike(x.kind)) return null;
    if (x.m.spHold) return { c: "n", t: "이 각도에선 공과의 거리를 못 재요" };
    if (x.m.sp == null) return { c: "n", t: "공 위치를 못 찾았어요" };
    const p = Math.round(100 * x.m.sp), ok = x.m.sp >= th.spLo && x.m.sp <= th.spHi, d = distTxt(x.m.sp);
    return { c: ok ? "g" : "r", t: ok ? `공과의 거리 ${d} ✓ 알맞아요` : `공과의 거리 ${d} ! ${x.m.sp < th.spLo ? "너무 가까워요" : "너무 멀어요"}` };
  }
  const COL = { g: "#22c55e", r: "#ef4444", n: "#cbd5d1" };

  function card(k, t, sub = "", cls = "") { $("cCard").className = "ccard " + cls; $("cCard").innerHTML = `<div class="k">${k}</div>${t ? `<div class="t">${t}</div>` : ""}${sub ? `<p>${sub}</p>` : ""}`; }
  function cue(text) { const c = $("cCue"); if (!text) { c.hidden = true; return; } c.hidden = false; c.innerHTML = text; }
  // 칭찬(✓)·교정(!)·비교를 줄마다
  const lines = (s) => [s.good && `<span class="ln g">✓ ${esc(s.good)}</span>`, s.fix && `<span class="ln r">! ${esc(s.fix)}</span>`, s.cmp && `<span class="ln c">${esc(s.cmp)}</span>`, s.note && `<span class="ln n">${esc(s.note)}</span>`].filter(Boolean).join("");
  function logShot(x, s) {
    const key = ci + ":" + x.i; if (logged.has(key)) return; logged.add(key);
    const L = $("cLog"); if (L.querySelector(".hint")) L.innerHTML = "";
    const li = document.createElement("li");
    li.innerHTML = `<b class="${x.cls ? "sc-" + x.cls : ""}">${x.score == null ? "–" : x.score + "점"}</b><div><span>${esc(x.kind)} · ${esc(x.t)}</span>${lines(s)}</div>`;
    li.onclick = () => go(x.tc - 1.6, true);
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
    if (P.zoom && hipL && hipR) {
      const z = Math.max(1, Math.min(4, box.height / (2.6 * C.D.Hpx * sc)));
      const tx = ox + (hipL[0] + hipR[0]) / 2 * sc, ty = oy + (hipL[1] + hipR[1]) / 2 * sc - 0.15 * C.D.Hpx * sc;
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
    if (rel >= C.dur - 0.03 && !v.paused) return atEnd();  // 구간 끝 (경기 원본에서 자른 랠리는 영상이 계속됨)
    if (ended) return;  // 끝 정리 카드를 마지막 샷 카드로 덮어쓰지 않게
    // 지금 샷: 접촉 1.6초 전 ~ 2.4초 후 중 가장 가까운 것
    let x = null;
    // 서브 리턴은 상대 서브 0.8초 전부터(리턴 큐 → 스플릿 스텝 큐 순서가 되게)
    const from = (s) => s.m && s.m.ret ? Math.min(s.tc - 1.6, s.tc - s.m.ret.gap - 0.8) : s.tc - 1.6;
    for (const s of C.shots) if (rel >= from(s) && rel <= s.tc + 2.4 && (!x || Math.abs(s.tc - rel) < Math.abs(x.tc - rel))) x = s;
    if (!x) { if (phaseKey !== "none") { phaseKey = "none"; cue(""); } return; }
    const s = said.get(all.find(a => a.ci === x.ci && a.i === x.i)) || { good: "", fix: "", cmp: "", note: "" };
    const willStop = P.slow && x.stopAt != null && !stopped.has(ci + ":" + x.i);
    if (P.slow && !v.paused && !hold) {
      if (willStop && rel >= x.stopAt) { startHold(x, s); return; }
      const near = willStop && rel >= x.stopAt - 0.35, slow = rel >= x.tc - 0.4 && rel <= x.tc + 0.35;
      const want = near ? 0.3 : slow ? 0.5 : 1; if (v.playbackRate !== want) v.playbackRate = want;
    }
    const ve = verdictEl(x), vs = verdictSp(x);
    const holdA = x.ha != null ? x.ha - 0.05 : x.tc - 0.55, holdB = x.hb != null ? x.hb + 0.15 : x.tc - 0.35;
    let phase = rel < holdA ? "cue" : rel <= holdB && rel < x.tc - 0.05 ? "set" : rel <= x.tc + 0.6 ? "hit" : "res";
    // 서브 리턴 (2026-12-21): 상대가 서브하는 순간(타구음) −0.1~+0.4초 = 스플릿 스텝 큐. 스플릿 스텝은 판정하지 않음(리포트 retInfo 설명)
    const hsR = x.m && x.m.ret ? x.tc - x.m.ret.gap : null;
    if (hsR != null && phase === "cue") phase = rel < hsR - 0.1 ? "ret" : rel <= hsR + 0.4 ? "split" : "cue";
    // 어깨 회전이 핵심이면 잰 순간(turnF) ±0.2초만 어깨 선·카드 (2026-12-21: '준비 자세' 구간 전체에 그리면 서브 직후 장면에도 그려졌음)
    const tT = x.m && x.m.turnF != null ? C.D.ts[x.m.turnF] : null, nearT = F && F.id === "turn" && tT != null && Math.abs(rel - tT) <= 0.2;
    if (nearT) phase = "turn"; else if (F && F.id === "turn" && tT != null && phase === "cue" && rel > tT + 0.2) phase = "set";  // 잰 순간이 지나면 큐를 다시 띄우지 않게
    // 그리기
    const f = frameAt(rel);
    const sx = said.get(all.find(a => a.ci === x.ci && a.i === x.i)) || {};
    if (F && F.id === "turn" && (phase === "turn" || hold && hold.key === ci + ":" + x.i && hold.fid === "turn") && sx.rel) {  // 어깨 회전: 잰 순간의 두 어깨 선 + 돈 각도(추정)
      const a = pt(f, "l_sh"), b = pt(f, "r_sh");
      if (a && b) { const col = COL[sx.rel === "ok" ? "g" : "r"]; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(...X(a)); ctx.lineTo(...X(b)); ctx.stroke(); label(X(b), x.m.turn != null ? `어깨 약 ${turnDeg(x.m.turn)}° 돎` : "어깨", col); }
    }
    if (phase === "set" && x.kind === "포핸드" && (!F || F.id === "elbow")) {
      const h = C.D.hand || "r", a = pt(f, h + "_sh"), b = pt(f, h + "_el"), c = pt(f, h + "_wr");
      if (a && b && c) {
        const col = COL[ve ? ve.c : "n"];
        ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.strokeStyle = col;
        ctx.beginPath(); ctx.moveTo(...X(a)); ctx.lineTo(...X(b)); ctx.lineTo(...X(c)); ctx.stroke();
        for (const p of [a, b, c]) { ctx.beginPath(); ctx.arc(...X(p), 5, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.stroke(); }
        label(X(b), `${Math.round(ang(a, b, c))}°`, col);
      }
    }
    if ((phase === "hit" || phase === "res") && rel >= x.tc - 0.05 && rel <= x.tc + 0.9 && x.ball && (!F || ["far", "close", "high", "low"].includes(F.id))) {
      const col = COL[vs ? vs.c : "n"], B = X(x.ball), r = Math.max(9, 0.035 * C.D.Hpx * sc * Z.z);
      ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(B[0], B[1], r, 0, 7); ctx.stroke();
      if (x.cx != null && !x.m.spHold) {
        const Cx = X([x.cx, 0])[0], half = 0.25 * C.D.Hpx * sc * Z.z;
        ctx.setLineDash([6, 5]); ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff";
        ctx.beginPath(); ctx.moveTo(Cx, B[1] - half); ctx.lineTo(Cx, B[1] + half); ctx.stroke(); ctx.setLineDash([]);
        ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(Cx, B[1]); ctx.lineTo(B[0] + (B[0] > Cx ? -r : r), B[1]); ctx.stroke();
        label([(Cx + B[0]) / 2, B[1] - 14], distTxt(x.m.sp), col);
      }
    }
    if (hold && hold.key === ci + ":" + x.i && isServe(x.kind)) {  // 서브: 그 항목과 관련된 팔·다리
      const h = C.D.hand || "r", o = h === "r" ? "l" : "r", line = (ks) => { const q = ks.map(k => pt(f, k)); if (q.every(Boolean)) { ctx.beginPath(); ctx.moveTo(...X(q[0])); q.slice(1).forEach(p => ctx.lineTo(...X(p))); ctx.stroke(); } };
      ctx.lineWidth = 5; ctx.lineCap = "round"; ctx.strokeStyle = COL.r;
      if (hold.fid === "toss") line([o + "_sh", o + "_el", o + "_wr"]);
      else if (hold.fid === "sknee" || hold.fid === "leap") { line(["l_hip", "l_kn", "l_an"]); line(["r_hip", "r_kn", "r_an"]); }
      else if (hold.fid === "tilt") line(["l_sh", "r_sh"]);
      else line([h + "_sh", h + "_el", h + "_wr"]);
      const ref = hold.fid === "trophy" ? ["l_sh", "r_sh"] : hold.fid === "follow" ? ["l_hip", "r_hip"] : hold.fid === "toss" || hold.fid === "reach" ? ["nose", "nose"] : null;
      if (ref) { const a = pt(f, ref[0]), b = pt(f, ref[1]); if (a && b) { const y = X([0, (a[1] + b[1]) / 2])[1], cx = X([(a[0] + b[0]) / 2, 0])[0]; ctx.setLineDash([8, 6]); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(cx - 90, y); ctx.lineTo(cx + 90, y); ctx.stroke(); ctx.setLineDash([]); label([cx + 90, y], { trophy: "어깨 높이", follow: "허리 높이", toss: "코 높이", reach: "코 높이" }[hold.fid], "#fff"); } }
    }
    if (hold && hold.key === ci + ":" + x.i && hold.fid === "head") {  // 머리: 코 위치 원 + 접촉 순간 코 위치(점선 원)
      const n = pt(f, "nose"), n0 = pt(x.contact, "nose");
      if (n0) { ctx.setLineDash([6, 5]); ctx.beginPath(); ctx.arc(...X(n0), 16, 0, 7); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke(); ctx.setLineDash([]); }
      if (n) { ctx.beginPath(); ctx.arc(...X(n), 16, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = COL.r; ctx.stroke(); }
    }
    if (hold && hold.key === ci + ":" + x.i && (hold.fid === "finish" || hold.fid === "knee" || hold.fid === "retlow")) {
      const h = C.D.hand || "r";
      if (hold.fid === "finish") {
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
      card("다음 샷 · 서브 리턴", "기다리는 자세(무릎)·준비 자세(짧은 테이크백)를 볼게요", "상대가 토스하면 무릎을 굽혀요");
      if (P.voice && !v.paused) say(["리턴이에요. 낮게 기다렸다가 상대가 치면 스플릿 스텝."], { cue: true });
    } else if (phase === "cue" && useF(sx)) {
      // 핵심 모드: 관련 샷만 핵심 큐. 말은 첫 관련 샷이거나 앞 관련 샷에서 못 했을 때만
      if (sx.rel) {
        cue(`<span>다음 샷 · 오늘의 핵심</span><b>${esc(unq(F.cue))}</b>`);
        card("다음 샷 · " + kindTxt, `오늘의 핵심: ${esc(F.title)}`, "영상 위 큐를 떠올리며 보세요");
        const k = all.findIndex(a => a.ci === x.ci && a.i === x.i), pr = all.slice(0, k).reverse().find(a => (said.get(a) || {}).rel);
        if (P.voice && !v.paused && (!pr || said.get(pr).rel === "bad")) say([`${pickL("lead", LEAD)} ${unq(F.cue)}`], { cue: true });
      } else { cue(""); card(kindTxt, "", "오늘의 핵심과 관계없는 샷이에요", ""); }
    } else if (phase === "cue") {
      const cu = x.kind === "포핸드" ? cues.elbow : isBH(x.kind) ? (sx.svc && BF ? BH_CUE[BF] : cues.far) : isServe(x.kind) ? (SF ? SV_CUE[SF] : cues.toss) : isSliceLike(x.kind) ? cues.knee : "";
      cue(isScoredK(x.kind) ? `<span>다음 샷 · ${kindTxt}</span><b>${esc(unq(cu || ""))}</b>` : `<span>${kindTxt}</span><b>채점하지 않는 샷이에요</b>`);
      const look = x.kind === "포핸드" ? "준비 자세에서 팔꿈치를 볼게요" : isServe(x.kind) ? (sx.svc ? `서브 핵심: ${SV_NAME[SF]}` : "토스 팔·트로피 자세·타점 높이·무릎·마무리를 볼게요") : isSliceLike(x.kind) ? "공과의 거리·타점 높이·무릎을 볼게요" : isBH(x.kind) && sx.svc && BF ? `백핸드 핵심: ${BH_NAME[BF]}` : isBH(x.kind) ? `공과 몸 사이 거리를 볼게요 (키의 ${Math.round(100 * th.spLo)}~${Math.round(100 * th.spHi)}%)` : "아직 채점하지 않는 샷이에요";
      card("다음 샷 · " + kindTxt, esc(look), isScoredK(x.kind) ? "영상 위 큐를 떠올리며 보세요" : "");
      // 큐는 매번 말하지 않음: 그 종류 첫 샷이거나, 앞 같은 종류 샷에서 그 점을 고쳐야 했을 때만 (코치가 필요할 때 한 번 더 짚어 주듯)
      const k = all.findIndex(a => a.ci === x.ci && a.i === x.i), prevSame = all.slice(0, k).reverse().find(a => isScoredK(a.kind) && grpOf(a.kind) === grpOf(x.kind));
      const pf = prevSame ? said.get(prevSame).fid : "";
      const need = !prevSame || (x.kind === "포핸드" ? pf === "elbow" : isBH(x.kind) ? (sx.svc && BF ? pf === BF : ["close", "far"].includes(pf)) : isServe(x.kind) && SF ? pf === SF : !!pf);
      if (P.voice && isScoredK(x.kind) && cu && !v.paused && need) { const lead = pickL("lead", LEAD); say([`${lead} ${unq(cu)}`], { cue: true }); }
    } else if (phase === "turn") {
      cue("");
      if (sx.rel) card("어깨가 가장 많이 돈 순간", `${sx.rel === "ok" ? "어깨가 옆으로 돌았어요" : "어깨가 덜 돌았어요"}${x.m.turn != null ? ` · 약 ${turnDeg(x.m.turn)}°` : ""}`, "60° 이상 돌면 통과", "c-" + (sx.rel === "ok" ? "g" : "r"));
    } else if (phase === "set" && useF(sx) && F.id !== "elbow") {
      cue("");
    } else if (phase === "set") {
      cue("");
      if (ve) card("준비 자세", esc(ve.t), ve.warn ? "팔이 화면에서 짧게 찍혀서 각도는 참고만 하세요" : "", "c-" + ve.c);
      else card("준비 자세 · " + kindTxt, "라켓을 뒤로 빼는 중", "");
    } else if (phase === "hit" && useF(sx)) {
      cue("");
      if (["far", "close", "high", "low"].includes(F.id) && vs) card("공 맞는 순간", esc(vs.t), "", "c-" + vs.c);
    } else if (phase === "hit") {
      cue("");
      const vv = vs || verdictSv(x);
      if (vv) card("공 맞는 순간", esc(vv.t), "", "c-" + vv.c);
      else card("공 맞는 순간 · " + kindTxt, "", "");
    } else if (useF(sx)) {
      cue("");
      if (sx.rel) {
        card(`${kindTxt} · 오늘의 핵심${x.score == null ? "" : ` · <span class="sc-${x.cls}">${x.score}점</span>`}`, sx.rel === "ok" ? "✓ 성공" : "! 아직", lines(s), "c-" + (sx.rel === "ok" ? "g" : "r"));
        const already = stopped.has(ci + ":" + x.i);
        if (P.voice && !v.paused) say(sx.rel === "ok" ? [s.good, s.cmp] : already ? [] : [s.short]);
      } else card(`${kindTxt}${x.score == null ? "" : ` · <span class="sc-${x.cls}">${x.score}점</span>`}`, "", lines(s), "");
      logShot(x, s);
    } else {
      cue("");
      card(`${kindTxt} · ${s.svc ? `${esc(s.sg)} 핵심 ${esc(sName(s))}` : "코치 한마디"}${x.score == null ? "" : ` · <span class="sc-${x.cls}">${x.score}점</span>`}`, s.svRel === "ok" ? "✓ 성공" : s.svRel === "bad" ? "! 아직" : "", lines(s), "c-" + (s.fix ? "r" : s.good ? "g" : "n"));
      logShot(x, s);
      const already = stopped.has(ci + ":" + x.i);  // 멈춰서 고칠 점을 이미 말했으면 칭찬·비교만
      if (P.voice && !v.paused && (s.good || s.fix)) say(already ? [s.good || "그것만 기억해요.", s.cmp] : [s.good, s.fix, s.cmp]);  // 점수는 말하지 않음
    }
  }
  function label(p, text, col) {
    ctx.font = "700 15px system-ui,sans-serif"; const w = ctx.measureText(text).width + 12;
    const x0 = Math.max(2, Math.min(can.width / (window.devicePixelRatio || 1) - w - 2, p[0] + 10)), y0 = Math.max(2, p[1] - 28);
    ctx.fillStyle = "rgba(15,23,20,.78)"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x0, y0, w, 24, 6) : ctx.rect(x0, y0, w, 24); ctx.fill();
    ctx.fillStyle = col; ctx.fillText(text, x0 + 6, y0 + 17);
  }
  // 끝: 이번 영상 정리 + 지난번과 비교
  function finish() {
    cue(""); phaseKey = "end";
    const Pv = sess.prev, lines = [], st = taskState(), ck = checksOf(S), pck = Pv ? (Pv.ck || null) : null;
    st.cur.forEach((id, k) => {
      const c = ck[id]; if (!c.n) return;
      const pp = pck && pck[id] && pck[id].pct != null && c.pct != null && pck[id].pct !== c.pct ? ` · 지난번 ${pck[id].pct}%` : !pck && id === "elbow" && Pv && Pv.t1 && Pv.t1.pct != null && c.pct !== Pv.t1.pct ? ` · 지난번 ${Pv.t1.pct}%` : "";
      lines.push(`과제 ${["①", "②"][k]} ${TASKS[id].label}: ${TASKS[id].unit} ${c.n}구 중 ${c.ok}구 (${c.pct}%)${pp}`);
    });
    if (Pv && Pv.avg != null && S.avg != null && S.avg !== Pv.avg) lines.push(`평균 점수 지난번 ${Pv.avg}점 → 이번 ${S.avg}점`);
    const top = S.top && S.top[0];
    if (F) {
      const T = tally(), r = T.n ? T.ok / T.n : 0;
      for (const g of ["서브", "백핸드"]) { const id = SFM[g]; if (!id) continue; let a = 0, b = 0; for (const x of all) { const s = said.get(x); if (s && s.sg === g && s.svRel) { b++; if (s.svRel === "ok") a++; } } if (b) lines.push(`${g} ${SIDE[g].name[id]}: ${b}구 중 ${a}구 성공 · 다음 큐 "${SIDE[g].cue[id]}"`); }
      card("영상 끝 · 오늘의 핵심", `${esc(F.title)}: ${T.n}구 중 ${T.ok}구 성공`,
        [`평균 ${S.avg == null ? "–" : S.avg + "점"}`, ...lines].map(esc).join("<br>") + `<br><b class="cext">다음에도 이것 하나만: ${esc(unq(F.cue))}</b>`, "c-" + (r >= 0.7 ? "g" : "r"));
      if (P.voice) say(["수고했어요!", r >= 0.7 ? "오늘 핵심은 거의 다 됐어요. 다음엔 다른 걸 볼 수 있겠어요." : r >= 0.4 ? "오늘 핵심, 반쯤 됐어요. 조금만 더 하면 돼요." : "오늘 핵심은 아직 시작이에요. 한 가지만 계속 하면 바뀌어요.", `다음에 칠 때도 이것 하나만 기억해요. ${unq(F.cue)}`]);
      return;
    }
    card("영상 끝 · 오늘의 정리", S.avg == null ? "점수를 낸 샷이 없어요" : `평균 ${S.avg}점 ${esc(S.grade || "")}`,
      lines.map(esc).join("<br>") + (top ? `<br><b class="cext">다음에 기억할 것: ${esc(unq(top.cue))}</b>` : ""));
    const best = S.goods && S.goods[0];
    if (P.voice) say(["수고했어요!", best ? `오늘은 ${best.t[0].replace(/요$/, "요.")}` : "", top ? `다음에 칠 때는 이것만 기억해요. ${unq(top.cue)}` : ""]);
  }
  load(ci, start ? start.i : null);
}
