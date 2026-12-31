import { taskState, checksOf, TASKS, makeEntry, airWhy, focusOf } from "./results.js?v=95d509f8";
import { TASK_FB, cmpRate, cmpAvg } from "./growth.js?v=95d509f8";
// 코칭 보며 재생 (2026-12-19, 사용자 요청): 분석한 영상을 재생하면서 샷마다 그 순간에 코칭을 보여 주고(원하면 읽어 줌).
// 새로 재는 것은 없음: 점수·판정·준비 자세 구간·공 위치는 리포트(report_template.html)가 계산해 summary로 보낸 값 그대로.
// 화면 위 팔 선·각도 숫자만 그 프레임의 관절 위치로 그림(판정은 리포트의 중앙값 기준).
//
// 샷 하나의 흐름 (접촉 시각 tc 기준, 초):
//   tc−1.6 ~ 준비 자세 시작 : 다음 샷 종류 + 큐 (글로만)
//   고칠 점 장면            : 그 프레임에서 멈추고 무엇이 문제인지·어떻게 고칠지 말함, 말이 끝나면 이어서 재생
//   tc−0.4 ~ tc+0.35        : 0.5배속(켜 두었을 때)
//   tc+0.5 ~ tc+2.4         : 점수 + 코멘트 (짧은 한 마디. 말하는 동안 영상을 천천히 돌림)
// 말과 장면 맞추기 (2026-12-22): 말은 그 장면이 보이는 동안만. 다음 샷 전까지 못 끝날 말이면 영상을 천천히, 그래도 모자라면 기다림(말이 다음 샷 위로 밀리지 않음).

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

// ---------- 코칭 말 (2026-12-31 다시 씀, 사용자 '같은 코멘트가 되풀이되지 않게, 길면 잔소리처럼 들리니 포인트만') ----------
//  설명 = '무엇 + 어떻게' 한두 마디(보통 20자 안팎). 이유·선수 이야기는 말하지 않고 화면에 작은 글씨로만.
//  한 번 볼 때 같은 문장은 다시 안 씀(planCoaching의 pick). 그래서 자주 나오는 점일수록 문장이 많음.
//  지킬 것: 점수·숫자를 말하지 않음, 재지 않은 것(발을 먼저 옮겼다·체중을 실었다)을 말하지 않음, '또·이번에도'는 SHORT에만(이미 말한 점에만 씀), 정도에 맞게(1 = 조금).
// 잘한 점 → 칭찬
const GOOD = {
  turn_ok: ["어깨 잘 돌았어요!", "어깨 회전 좋아요.", "옆으로 잘 돌아섰어요.", "몸통이 잘 돌았네요.", "어깨가 충분히 돌았어요.", "돌아선 자세, 좋아요."],
  retlow_ok: ["리턴 자세, 낮고 좋아요.", "낮게 잘 기다렸어요.", "기다리는 자세 좋네요."],
  space_ok: ["거리 딱 좋아요.", "공 옆에 잘 섰어요.", "간격 완벽해요.", "이 거리예요!", "거리 조절 좋네요.", "칠 공간이 넉넉했어요.", "딱 알맞은 간격이에요.", "공과 사이가 좋아요."],
  early: ["준비가 빨랐어요.", "일찍 준비했네요."],
  height_ok: ["타점 높이 좋아요.", "편한 높이에서 맞혔어요."],
  finish_ok: ["마무리 시원해요!", "끝까지 잘 휘둘렀어요.", "피니시 좋아요.", "어깨 위까지 잘 갔어요.", "스윙을 끝까지 썼네요.", "마무리 깔끔해요.", "시원하게 넘겼어요!"],
  knee_ok: ["무릎 좋아요.", "다리로 잘 받쳤어요.", "낮은 자세 좋네요.", "하체가 안정적이에요.", "딱 알맞게 앉았어요.", "무릎을 잘 썼어요."],
  head_ok: ["머리 고정 좋아요.", "고개가 안 들렸어요.", "머리가 끝까지 남았어요.", "머리가 흔들리지 않네요.", "시선 처리 좋아요.", "머리가 아주 조용해요."],
  front_ok: ["몸 앞에서 잘 맞혔어요.", "타점이 앞이에요. 좋아요."],
  reach_ok: ["타점 높아요!", "높은 데서 맞혔어요.", "높이 잘 뻗었어요.", "이 타점 좋아요."],
  toss_ok: ["토스 팔 좋아요.", "토스 팔이 쭉 올라갔어요.", "토스 손이 높아요. 좋아요.", "토스 자세 깔끔해요."],
  trophy_ok: ["트로피 자세 좋아요.", "팔꿈치 높이 좋아요.", "팔꿈치가 잘 섰어요."],
  sknee_ok: ["무릎 굽힘 좋아요.", "무릎으로 힘을 모았어요.", "서브에 다리를 잘 썼어요."],
  ext_ok: ["팔이 쭉 펴졌어요.", "맞힐 때 팔이 좋아요.", "팔을 다 폈네요."],
  follow_ok: ["끝까지 잘 내려왔어요.", "서브 마무리 좋아요.", "스윙이 안 끊겼어요."],
  tilt_ok: ["어깨 기울기 좋아요.", "토스 쪽 어깨가 잘 들렸어요.", "몸이 잘 기울었어요."],
  leap_ok: ["위로 잘 떴어요!", "발이 떴어요. 좋아요.", "잘 뛰어올랐어요."],
  in_ok: ["깔끔하게 들어갔어요.", "코트 안에 딱!", "잘 넣었어요."] };
const GOOD_TOP = {  // 아주 좋음 (리포트 lv 2)
  turn_ok: ["어깨가 선수만큼 돌았어요!", "어깨가 끝까지 돌았어요!"], reach_ok: ["타점이 선수만큼 높아요!"], ext_ok: ["선수처럼 팔을 폈어요!"], toss_ok: ["토스 팔이 선수 높이예요!"],
  trophy_ok: ["트로피 자세, 아주 높아요!"], sknee_ok: ["무릎을 선수만큼 굽혔어요!"], follow_ok: ["마무리가 아주 깊어요!"], tilt_ok: ["어깨가 크게 기울었어요. 최고!"], leap_ok: ["높이 떴어요. 최고!"] };
const GOOD_LOW = ["낮은 공에 잘 앉았어요.", "낮은 공, 잘 내려갔어요.", "낮은 공 처리 좋아요.", "낮았는데 잘 받쳤네요."];  // 낮은 공에 무릎을 굽힌 샷
const GOOD_BH = { turn_ok: ["어깨가 턱 밑까지 왔어요.", "백핸드 준비 좋아요."], space_ok: ["백핸드 거리 좋아요.", "백핸드 간격, 이거예요."], finish_ok: ["백핸드 마무리 시원해요!", "백핸드를 끝까지 넘겼어요."] };
const NICE = ["좋아요!", "그렇지!", "나이스!", "바로 그거예요.", "잘 쳤어요!", "이 느낌이에요.", "아주 좋아요!", "훌륭해요.", "좋은 샷!", "이대로 가요."];  // 고칠 점이 하나도 없는 샷에만
const NICE_BH = ["백핸드 아주 좋아요!", "이 백핸드예요!", "깔끔한 백핸드네요."], NICE_SV = ["깔끔한 서브예요!", "서브 리듬 좋아요.", "교과서 같은 서브예요!"];
const RUN = { 3: ["세 번 연속 좋아요!", "벌써 셋 연속이에요!", "세 개 연속 깔끔해요!"], 6: ["여섯 번 연속이에요!", "여섯 개 연속, 대단해요!"] };
// 고칠 점 → 무엇 + 어떻게. 1 조금 · 2 꽤 · 3 많이(3은 2의 문장도 같이 씀)
const FIX = {
  turn: { 1: ["어깨를 조금만 더 돌려요.", "거의 돌았어요. 한 뼘만 더.", "앞 어깨를 살짝 더 넣어요."], 2: ["어깨가 덜 돌았어요. 옆으로 서요.", "앞 어깨가 네트를 보게 돌려요.", "팔보다 어깨를 돌려요.", "어깨가 반쯤만 돌았어요. 더 깊게."], 3: ["거의 팔로만 뺐어요. 어깨부터 돌려요.", "몸통이 거의 안 돌았어요. 옆으로 서요."] },
  retlow: { 1: ["기다릴 때 무릎을 살짝 더.", "리턴은 조금만 더 낮게."], 2: ["서서 기다렸어요. 무릎을 굽혀요.", "리턴은 낮게 앉아서 기다려요."], 3: ["완전히 서 있었어요. 토스를 보면 앉아요."] },
  close: { 1: ["살짝 붙었어요. 반 걸음만 옆으로.", "공과 반 걸음만 더 떨어져요.", "조금 가까웠어요. 살짝 비켜서요."], 2: ["공에 붙었어요. 한 발 비켜서요.", "너무 가까워요. 칠 공간부터 만들어요.", "공이 몸 쪽이에요. 옆으로 빠져요."], 3: ["공이 몸에 닿겠어요. 크게 한 발 옆으로.", "팔 펼 자리가 없어요. 먼저 비켜서요."] },
  far: { 1: ["살짝 멀었어요. 잔걸음 하나만 더.", "반 걸음만 더 다가가요.", "조금 멀었어요. 발로 맞춰요.", "공 쪽으로 한 뼘만 더."], 2: ["공이 멀었어요. 한 걸음 더 가요.", "팔 말고 발로 다가가요.", "멀리서 쳤어요. 잔걸음으로 붙어요."], 3: ["많이 멀었어요. 먼저 뛰어가요.", "겨우 닿았어요. 첫발을 빨리."] },
  front: { 1: ["타점을 살짝 앞으로."], 2: ["늦었어요. 몸 앞에서 맞혀요.", "한 박자 빨리 휘둘러요."], 3: ["많이 늦었어요. 준비를 먼저 끝내요."] },
  finish: { 1: ["마무리를 조금만 더 높게.", "거의 다 갔어요. 어깨 위까지.", "피니시가 살짝 낮아요. 더 넘겨요.", "라켓을 한 뼘만 더 올려요."], 2: ["마무리가 짧아요. 어깨 위로 넘겨요.", "스윙이 일찍 끝났어요. 끝까지 가요.", "라켓을 반대쪽 어깨 위로 보내요."], 3: ["치고 바로 멈췄어요. 끝까지 휘둘러요.", "가슴에서 끝났어요. 어깨 위까지 가요."] },
  knee: { 1: ["무릎을 살짝만 더 굽혀요.", "조금만 더 앉아서 쳐요.", "한 뼘만 더 낮게.", "무릎을 부드럽게 더 굽혀요."], 2: ["서서 쳤어요. 살짝 앉아요.", "무릎이 펴졌어요. 굽히고 쳐요.", "몸이 높아요. 다리를 낮춰요.", "다리로 버티면서 쳐요."], 3: ["다리가 쭉 펴졌어요. 의자에 앉듯이.", "완전히 서 있었어요. 무릎부터 굽혀요."] },
  kneelow: { 1: ["낮은 공이에요. 조금 더 앉아요.", "공이 낮아요. 무릎을 살짝 더."], 2: ["낮은 공엔 허리 말고 무릎이에요.", "공이 낮았어요. 무릎으로 내려가요.", "낮은 공이에요. 공 높이까지 앉아요."], 3: ["낮은 공을 서서 쳤어요. 깊이 앉아요."] },
  head: { 1: ["머리를 조금만 더 남겨요.", "고개가 살짝 들렸어요. 더 봐요.", "맞는 자리를 조금 더 봐요.", "친 뒤 반 박자만 더 봐요."], 2: ["고개가 먼저 들렸어요. 맞는 자리를 봐요.", "머리가 공을 따라갔어요. 그대로 둬요."], 3: ["머리가 크게 움직였어요. 턱을 고정해요."] },
  high: { 1: ["조금 높았어요. 반 걸음 뒤로.", "살짝 높은 공이에요. 한 박자 기다려요."], 2: ["공이 높아요. 물러나서 쳐요.", "내려올 때까지 기다려요."], 3: ["머리 위 공이에요. 크게 물러나요.", "너무 높아요. 떨어질 때 쳐요."] },
  low: { 1: ["낮은 공이에요. 살짝 앉아요."], 2: ["공이 낮아요. 무릎으로 내려가요."], 3: ["아주 낮은 공이에요. 깊이 앉아요."] },
  toss: { 1: ["토스 팔을 조금만 더 들어요.", "토스 손, 반 박자만 더.", "토스 팔이 살짝 낮아요. 더 위로."], 2: ["토스 팔이 낮아요. 하늘을 가리켜요.", "토스 손이 일찍 내려왔어요. 버텨요."], 3: ["토스 팔이 거의 안 올라갔어요. 쭉 뻗어요."] },
  trophy: { 1: ["팔꿈치를 조금만 더 들어요."], 2: ["팔꿈치가 낮아요. 어깨 높이로.", "라켓 팔꿈치를 들고 쳐요."], 3: ["팔꿈치가 많이 처졌어요. 어깨까지 올려요."] },
  tilt: { 1: ["토스 쪽 어깨를 살짝 더 들어요.", "어깨를 조금만 더 기울여요.", "하늘을 조금 더 봐요."], 2: ["어깨가 평평해요. 토스 쪽을 들어요.", "토스 쪽 어깨는 위로, 라켓 쪽은 아래로."], 3: ["두 어깨가 수평이에요. 하늘을 보듯 열어요."] },
  sknee: { 1: ["무릎을 살짝만 더 굽혀요.", "조금만 더 앉았다 쳐요.", "다리를 조금 더 써요."], 2: ["무릎이 덜 굽었어요. 토스와 같이 앉아요.", "다리에 힘을 모았다가 쳐요."], 3: ["다리를 거의 안 썼어요. 앉았다 올라가요."] },
  leap: { 1: ["조금만 더 위로 밀어요.", "거의 떴어요. 발끝까지 밀어요.", "공 쪽으로 살짝 더 올라가요."], 2: ["발이 붙어 있어요. 위로 밀어요.", "무릎을 펴면서 떠올라요.", "바닥을 차고 올라가요."], 3: ["발이 바닥에 그대로예요. 뛰어올라요.", "팔로만 쳤어요. 다리로 올라가요."] },
  reach: { 1: ["타점을 한 뼘만 더 위로."], 2: ["타점이 낮아요. 쭉 뻗어요."], 3: ["많이 낮았어요. 토스부터 높게."] },
  ext: { 1: ["팔을 조금만 더 펴요."], 2: ["팔이 굽었어요. 끝까지 뻗어요."], 3: ["팔이 많이 굽었어요. 하늘을 찌르듯이."] },
  follow: { 1: ["조금만 더 끝까지."], 2: ["스윙이 위에서 멈췄어요. 끝까지 내려요."], 3: ["머리 위에서 끝났어요. 허리 아래까지."] },
  net: { 1: ["네트에 살짝 걸렸어요. 한 뼘만 더.", "거의 넘어갔어요. 조금 더 위로.", "조금 낮았어요. 살짝만 띄워요."], 2: ["네트에 걸렸어요. 더 높게 봐요.", "낮게 갔어요. 아래에서 위로 쳐요.", "네트예요. 라켓 하나 높이로.", "공이 덜 떴어요. 위로 쓸어 올려요.", "세게보다 높게 넘겨요.", "높이가 모자랐어요. 둥글게 넘겨요.", "네트 앞에서 낮았어요. 더 띄워요."] },
  long: { 1: ["살짝 길었어요. 회전을 조금 더.", "아깝게 나갔어요. 조금만 짧게.", "한 뼘 길었어요. 조금 부드럽게."], 2: ["길었어요. 회전을 걸어요.", "멀리 나갔어요. 힘을 좀 빼요.", "라인을 넘었어요. 위로 감아요.", "길게 나갔어요. 네트 쪽을 겨눠요.", "너무 깊었어요. 끝에서 감아요.", "힘이 넘쳤어요. 부드럽게 쳐요."] },
  wide: { 1: ["살짝 옆으로 나갔어요. 안쪽으로."], 2: ["옆으로 나갔어요. 안쪽을 봐요.", "옆줄을 넘었어요. 가운데로."] } };
const FIX_BH = { turn: { 2: ["라켓 쪽 어깨를 턱 밑까지.", "백핸드는 등이 보일 만큼 돌아요."] }, close: { 2: ["백핸드 공이 몸 쪽이에요. 비켜서요."] }, far: { 2: ["백핸드가 멀어요. 한 걸음 더."] }, finish: { 2: ["백핸드도 어깨 위까지 넘겨요."] }, knee: { 2: ["백핸드는 앞 무릎을 굽혀요."] }, head: { 2: ["어깨 너머로 맞는 자리를 봐요."] } };
const FIX_SV = { net: { 2: ["서브가 걸렸어요. 위로 쳐 올려요.", "네트예요. 더 높은 데서 쳐요.", "서브가 낮아요. 하늘로 뻗어요."] }, long: { 2: ["서브가 길어요. 토스를 더 앞에.", "길었어요. 끝까지 휘둘러 내려요.", "길게 나갔어요. 공을 조금 더 앞에서."] } };
// 같이 놓친 점이 있으면 그 점을 고칠 방법으로 (원인이라고 단정하지 않음)
const PAIR = {
  netknee: ["네트예요. 다리로 더 올려 줘요.", "네트에 걸렸어요. 앉았다 올려 쳐요."], netfinish: ["네트예요. 끝까지 휘둘러 띄워요.", "낮게 갔어요. 스윙을 끝까지."], airclose: ["공에 붙은 채 쳤어요. 비켜서서 쳐요.", "공이 너무 가까웠어요. 공간부터!"], airfar: ["멀리서 친 공이에요. 더 다가가요.", "공이 멀었어요. 발부터 공 옆으로."],
  run: ["뛰면서 쳤어요. 먼저 멈춰요.", "뛰어간 공은 멈추고 쳐요."], leapsknee: ["무릎을 굽혀야 떠요. 앉았다 위로.", "먼저 앉아요. 그다음 위로!"], finishlow: ["낮은 공은 앉아서 끝까지 넘겨요.", "낮은 공이에요. 앉고, 끝까지."] };
// 짚은 점을 고쳤을 때
const FIXED = {
  close: ["이번엔 공간이 생겼어요!", "거리 고쳤네요!", "간격이 넉넉해졌어요.", "이제 안 붙네요. 좋아요."], far: ["이번엔 잘 다가갔어요!", "거리 맞췄네요!", "이번엔 안 멀어요.", "간격 좋아졌어요.", "이번 거리 좋아요."],
  turn: ["이번엔 어깨가 돌았어요!", "어깨 고쳤네요!", "어깨가 살아났어요."], front: ["이번엔 앞에서 맞혔어요!"], finish: ["이번엔 끝까지 갔어요!", "마무리 고쳤네요!", "스윙이 길어졌어요.", "마무리가 살아났어요.", "이번 마무리 좋아요."],
  knee: ["이번엔 앉았네요!", "무릎 고쳤네요!", "무릎이 살아났어요.", "그 무릎이에요!", "자세가 낮아졌어요.", "이번엔 다리로 버텼어요.", "무릎이 부드러워졌어요.", "이번 무릎 좋아요."], head: ["이번엔 머리가 남았어요!", "머리 고쳤네요!", "시선이 좋아졌어요.", "이번 머리 좋아요."], high: ["이번엔 높이가 편해요!"], retlow: ["이번엔 낮게 기다렸네요!"],
  toss: ["토스 팔 고쳤네요!", "이번엔 팔이 올라갔어요!", "토스 팔이 살아났어요."], trophy: ["이번엔 팔꿈치가 올라왔어요!"], tilt: ["이번엔 기울었어요!", "어깨 기울기 고쳤네요!"], sknee: ["이번엔 무릎을 썼어요!", "다리가 살아났어요."], leap: ["이번엔 떴어요!", "뛰어오르기 고쳤네요!", "이번엔 다리로 밀었어요!"],
  reach: ["타점이 높아졌어요!"], ext: ["이번엔 팔이 펴졌어요!"], follow: ["이번엔 끝까지 내려왔어요!"], net: ["이번엔 넘겼어요!", "높이 고쳤네요!", "네트 위로 잘 갔어요.", "여유 있게 넘어갔어요."], long: ["이번엔 들어갔어요!", "길이 맞췄네요!", "이번 길이 좋아요.", "깊이가 맞았어요."], wide: ["이번엔 안쪽이에요!", "방향 고쳤네요!"] };
// 이미 말한 점을 또 놓쳤을 때 한 마디
const SHORT = {
  turn: ["어깨 먼저!", "어깨가 또 덜 돌았어요.", "옆으로 서서!"], retlow: ["더 낮게 기다려요!", "기다릴 때 무릎!"], close: ["한 발 비켜서!", "또 붙었어요.", "공간 먼저!", "반 발만 옆으로!", "옆으로 한 뼘!", "팔 펼 자리!", "살짝 떨어져요!"], far: ["한 걸음 더!", "또 멀었어요.", "잔걸음 하나 더!", "발부터 가요!", "조금 더 붙어요!", "발로 찾아가요!", "첫발 빨리!"], front: ["더 앞에서!", "반 박자 빨리!"],
  finish: ["끝까지!", "마무리가 또 짧아요.", "어깨 위로!", "더 넘겨요!", "멈추지 말고!", "어깨에 걸쳐요!", "등 뒤까지!", "라켓을 다 넘겨요!"], knee: ["무릎!", "또 서 있었어요.", "살짝 앉아서!", "더 낮게!", "다리로 버텨요!", "앉으면서!", "무릎 한 번 더!", "중심을 낮게!", "엉덩이를 낮춰요!", "다리 힘으로!", "의자에 앉듯이!", "하체부터!"], kneelow: ["낮은 공, 무릎!", "허리 말고 무릎!", "공 높이까지!", "앉아서 받아요!", "공 밑으로 앉아요!", "눈높이를 공 쪽으로!", "낮게, 더 낮게!"],
  head: ["머리 그대로!", "고개가 또 들렸어요.", "맞는 자리!", "시선 남겨요!", "턱 고정!", "고개 천천히!", "맞을 때까지 봐요!", "눈은 남기고!"], high: ["한 발 뒤로!", "내려올 때!"], low: ["무릎으로!"],
  toss: ["토스 팔 하늘로!", "토스 팔이 또 낮아요.", "토스 손 더 들어요!", "조금 더 버텨요!"], trophy: ["팔꿈치 높이!", "팔꿈치가 또 처졌어요."], tilt: ["어깨 기울여요!", "토스 쪽 어깨 위로!", "어깨가 또 평평해요.", "하늘 보듯이!"], sknee: ["무릎부터!", "토스랑 무릎 같이!", "다리가 또 아쉬워요.", "앉았다 위로!", "무릎 더 깊게!"], leap: ["위로!", "바닥을 밀어요!", "발이 또 붙었어요.", "떠올라요!", "땅을 차요!", "하늘로 올라가요!"],
  reach: ["더 높이!"], ext: ["팔 끝까지!"], follow: ["끝까지 내려와요!"], net: ["더 높게!", "또 네트예요.", "위로 보내요!", "아래에서 위로!", "높이부터!", "조금만 더 띄워요.", "여유 있게 넘겨요!", "높게 보고 쳐요!", "넘기기부터!", "공 아래를 쳐요!", "둥글게 보내요!", "낮아요. 더 위로!", "안전하게 높이!", "높이를 먼저 챙겨요!"], long: ["또 길었어요.", "감아요!", "힘 빼고!", "회전 더!", "조금 짧게!", "끝에서 감아요!", "세기를 낮춰요!", "회전으로 떨어뜨려요!", "조금 부드럽게!", "길이를 줄여요!", "길어요. 위로 쓸어요!", "회전을 먼저 챙겨요!"], wide: ["안쪽으로!", "가운데로!", "또 옆으로 나갔어요.", "안전하게 안쪽!"] };
const SHORT_SV = { net: ["위로 쳐 올려요!", "또 네트예요.", "더 높이 뻗어요!"], long: ["토스 더 앞에!", "또 길었어요.", "끝까지 내려요!"] };
// 좋은 샷의 작은 점
const TWEAK = { turn: ["어깨만 조금 더!", "어깨만 살짝 더 돌리면 돼요."], close: ["반 발만 떨어지면 완벽해요.", "간격만 조금 더 넓게."], far: ["반 발만 더 가면 완벽해요.", "간격만 조금 더 좁게.", "살짝만 더 붙어요."], front: ["반 박자만 빨리."], finish: ["마무리만 조금 더!", "피니시만 살짝 더 높게.", "라켓만 조금 더 넘기면 돼요."],
  knee: ["무릎만 조금 더!", "살짝만 더 낮으면 완벽해요.", "무릎만 한 뼘 더.", "다리만 조금 더 써요."], head: ["머리만 조금 더 남기고요.", "시선만 살짝 더.", "고개만 조금 천천히."], high: ["반 발만 뒤에서."], low: ["조금만 더 앉아요."], retlow: ["기다릴 때만 조금 더 낮게."],
  toss: ["토스 팔만 조금 더!", "토스 손만 살짝 더 높게."], trophy: ["팔꿈치만 조금 더!"], tilt: ["토스 쪽 어깨만 조금 더!", "기울기만 살짝 더."], sknee: ["무릎만 살짝 더 깊게.", "다리만 조금 더!"], leap: ["살짝만 더 뜨면 완벽해요.", "위로 조금만 더!"], reach: ["타점만 살짝 더 높게."], ext: ["팔만 조금 더!"], follow: ["끝만 조금 더!"] };
const LEAD = ["좋아요.", "잘 쳤어요.", "좋은 샷이에요.", "괜찮아요."];
// 앞 이야기와 이어 주는 말 (사실일 때만, 한 번 볼 때 한 번씩)
const LINK = { better: ["아까보다 나아요.", "조금 좋아졌어요."], back: ["잘 되다가 놓쳤네요.", "아까는 됐어요."], again: ["아까 그 점이에요.", "이번에도 그래요."], form: ["폼은 좋았어요.", "자세는 됐어요.", "스윙은 좋아요."] };
const BUT = { turn: "어깨는 됐어요.", close: "거리는 됐어요.", far: "거리는 됐어요.", front: "타점은 됐어요.", finish: "마무리는 됐어요.", knee: "무릎은 됐어요.", head: "머리는 됐어요.", toss: "토스 팔은 됐어요.", trophy: "팔꿈치는 됐어요.", tilt: "기울기는 됐어요.", sknee: "다리는 됐어요.", leap: "점프는 됐어요.", reach: "높이는 됐어요.", ext: "팔은 됐어요.", follow: "끝은 됐어요." };
const SETTLE = { turn: "어깨, 이제 자리 잡았어요!", close: "거리, 이제 자리 잡았어요!", far: "거리, 이제 자리 잡았어요!", front: "타점, 이제 자리 잡았어요!", finish: "마무리, 이제 자리 잡았어요!", knee: "무릎, 이제 자리 잡았어요!", head: "머리, 이제 안 흔들려요!", toss: "토스 팔, 이제 자리 잡았어요!", trophy: "팔꿈치, 이제 자리 잡았어요!", tilt: "기울기, 이제 자리 잡았어요!", sknee: "다리, 이제 자리 잡았어요!", leap: "점프, 이제 자리 잡았어요!", reach: "타점, 이제 자리 잡았어요!", ext: "팔, 이제 잘 펴져요!", follow: "마무리, 이제 자리 잡았어요!", net: "이제 잘 넘어가요!", long: "이제 잘 들어가요!", wide: "이제 잘 들어가요!" };
const END = { best: ["{x} 제일 좋았어요.", "이번엔 {x} 빛났어요."], up: ["{x} 갈수록 좋아졌어요."], one: ["다음엔 이것만요.", "딱 하나만 기억해요."], two: ["다음엔 두 가지만요.", "이 두 가지만 기억해요."], none: ["고칠 게 거의 없네요. 이대로 가요!", "아주 좋아요. 이대로 계속!"] };

// ---------- 이름·순서 ----------
const SV_NAME = { toss: "토스 팔", reach: "타점 높이", sknee: "무릎 굽힘", trophy: "트로피 자세", ext: "팔 펴기", follow: "마무리", tilt: "어깨 기울기", leap: "뛰어오르기" };
const SV_CUE = { toss: "토스한 손은 하늘을 가리킨 채로", reach: "가장 높은 곳에서 쭉 뻗어 치기", sknee: "무릎 굽혔다가 위로 밀어 올리기", trophy: "팔꿈치는 어깨 높이, 라켓은 등 뒤로", ext: "팔을 끝까지 펴서 맞히기", follow: "끝까지 휘둘러 내려오기", tilt: "토스 쪽 어깨는 위, 라켓 쪽 어깨는 아래", leap: "무릎 굽혔다가 공을 향해 위로" };
const BH_NAME = { close: "공과 거리 두기", far: "공에 다가가기", turn: "어깨 돌리기", knee: "무릎 굽히기", finish: "끝까지 휘두르기", head: "머리 고정", low: "낮은 공에 내려가기", high: "높은 공 피하기" };
const BH_CUE = { close: "공은 몸 앞, 팔 하나 거리", far: "잔걸음으로 공 옆까지", turn: "라켓 쪽 어깨가 턱 밑으로", knee: "공이 낮을수록 앞 무릎을 더", finish: "끝까지 휘둘러 어깨 위로", head: "맞는 자리를 끝까지 보기", low: "무릎 굽혀 공 높이까지", high: "한 발 물러서서 허리 높이로" };
const AIR_IDS = ["net", "long", "wide"];
const FH_NAME = { close: "공과 거리 두기", far: "공에 다가가기", turn: "어깨 돌리기", front: "몸 앞에서 맞히기", knee: "무릎 굽히기", finish: "끝까지 휘두르기", head: "머리 고정", low: "낮은 공에 내려가기", high: "높은 공 피하기", retlow: "리턴 낮게 기다리기" };
const FH_CUE = { close: "공이 오면 먼저 한 발 비켜서기", far: "마지막 두세 걸음은 잘게", turn: "라켓보다 어깨 먼저", front: "한 박자 빨리, 몸 앞에서", knee: "공이 낮을수록 무릎을 더", finish: "라켓을 반대쪽 어깨 위까지", head: "맞는 자리를 끝까지 보기", low: "허리 말고 무릎으로 내려가기", high: "한 발 물러서서 허리 높이로", retlow: "상대가 토스하면 무릎 굽히기" };
const okOf = (id) => AIR_IDS.includes(id) ? "in_ok" : ["close", "far"].includes(id) ? "space_ok" : ["low", "high"].includes(id) ? "height_ok" : id + "_ok";
const BEST_OF = [["turn_ok", ["turn"]], ["space_ok", ["close", "far"]], ["finish_ok", ["finish"]], ["knee_ok", ["knee"]], ["head_ok", ["head"]], ["in_ok", ["net", "long", "wide"]], ["toss_ok", ["toss"]], ["trophy_ok", ["trophy"]], ["tilt_ok", ["tilt"]], ["sknee_ok", ["sknee"]], ["leap_ok", ["leap"]], ["reach_ok", ["reach"]], ["ext_ok", ["ext"]], ["follow_ok", ["follow"]]];
const GOOD_NAME = { turn_ok: "어깨", retlow_ok: "기다리는 자세", space_ok: "거리", early: "빠른 준비", height_ok: "타점 높이", finish_ok: "마무리", knee_ok: "무릎", head_ok: "머리 고정", front_ok: "앞 타점", reach_ok: "타점", toss_ok: "토스 팔", trophy_ok: "트로피 자세", sknee_ok: "무릎", ext_ok: "팔 펴기", follow_ok: "마무리", tilt_ok: "어깨 기울기", leap_ok: "뛰어오르기", in_ok: "들어간 공" };
const BEST_NAME = { turn_ok: "어깨 돌리기가", space_ok: "공과의 거리가", finish_ok: "마무리가", knee_ok: "무릎 쓰는 게", head_ok: "머리 고정이", in_ok: "공을 넣는 게", toss_ok: "토스 팔이", trophy_ok: "트로피 자세가", tilt_ok: "어깨 기울기가", sknee_ok: "무릎 쓰는 게", leap_ok: "뛰어오르기가", reach_ok: "타점이", ext_ok: "팔 펴기가", follow_ok: "마무리가" };
const AIR_NC = { name: { net: "네트 넘기기", long: "길이 맞추기", wide: "옆줄 안에 넣기" }, cue: { net: "네트 위로 라켓 하나 높이", long: "위로 쓸어 올려 회전 걸기", wide: "옆줄 1m 안쪽 보기" } };
// 종류마다 점의 이름과 기억할 말(cue)
const sideOf = (name, cue) => ({ name: { ...name, ...AIR_NC.name }, cue: { ...cue, ...AIR_NC.cue } });
const FH = sideOf(FH_NAME, FH_CUE), SIDE = { "포핸드": FH, "슬라이스": FH, "서브": sideOf(SV_NAME, SV_CUE), "백핸드": sideOf({ ...FH_NAME, ...BH_NAME }, { ...FH_CUE, ...BH_CUE }) };
SIDE["서브"].cue.long = "토스는 조금 더 앞으로";
export const pointName = (kind, id) => SIDE[grpOf(kind)].name[id];  // 샷 골라 보기에서도 같은 이름 (reel.js)
const GOOD_ORDER = ["retlow_ok", "turn_ok", "space_ok", "front_ok", "finish_ok", "knee_ok", "head_ok", "early", "height_ok", "reach_ok", "toss_ok", "trophy_ok", "tilt_ok", "sknee_ok", "leap_ok", "ext_ok", "follow_ok", "in_ok"],
  FIX_ORDER = ["retlow", "turn", "close", "far", "front", "finish", "knee", "head", "high", "low", "toss", "trophy", "tilt", "sknee", "leap", "reach", "ext", "follow", "net", "long", "wide"];

// ---------- 이 영상에서 필요한 코칭 (2026-12-31 다시 만듦, 사용자 '샷 정보에 맞게, 불필요하게 반복 없이, 실제 코치한테 받는 느낌으로') ----------
// 전에는 같은 점을 두 번 설명한 뒤로 '무릎 굽혀요!' ↔ '이번엔 무릎을 굽혔어요!'만 되풀이했고, 볼 점 3가지에 안 들면 크게 틀린 샷에도 칭찬하거나 조용했고, 아주 좋은 샷에서도 작은 점으로 멈췄음.
//  샷마다 가장 중요한 것 하나를 고름 = 벗어난 정도(lv) + 네트·아웃 + 과제·볼 점. 이미 한 이야기는 뒤로.
//   설명(멈춤) : 많이 벗어났거나 공이 나간 샷, 작은 점은 두 번째부터. 같은 점은 두 번(긴 영상은 한참 뒤 다시), 두 번째부터는 '아까 이야기한 거예요'처럼 앞과 이어서.
//   한마디     : 이미 설명한 점을 또 놓쳤을 때, 바로 앞에서 말했으면 쉼. 좋은 샷의 작은 점은 멈추지 않고 '좋은 샷이에요. 무릎만 조금 더!'
//   좋아짐     : 짚은 점을 고쳤을 때 → 네 번 이어지면 '이제 자리 잡았어요'(한 번). 칭찬은 덜 말한 점부터, 드문드문.
//  need = 종류마다 볼 점(최대 3가지, 끝 정리와 '다음 샷' 큐에 씀). 필요한 점 = lv 합이 2 이상, 하나도 없으면 가장 큰 것 하나.
const NEED_MAX = 3, EXPLAIN_MAX = 2, EXPLAIN_LONG = 4, LONG_GAP = 18;
const SAID = "tennis-coach-said";  // 문장마다 다음에 쓸 차례(다시 봐도 같은 말로 시작하지 않게)
const saidMem = () => { try { const m = JSON.parse(localStorage.getItem(SAID) || "{}"); return { i: m.i || {} }; } catch (e) { return { i: {} }; } };
// 문장 고르기: 한 번 볼 때 이미 쓴 문장(또는 그 안의 한 마디)은 다시 안 씀. 남은 문장이 없으면 ""(말하지 않음), must면 가장 오래전에 쓴 문장.
//  다음에 볼 때는 그다음 문장부터(mem.i).
const bits = (t) => t.split(/(?<=[.!?])\s+/).filter(Boolean);
function phraser(mem, used = new Map()) {
  let n = 0;
  return (key, arr, must = false) => {
    if (!arr || !arr.length) return "";
    const i0 = Number.isInteger(mem.i[key]) ? mem.i[key] : Math.floor(Math.random() * arr.length), L = arr.map((_, k) => arr[(i0 + k) % arr.length]);
    const t = L.find(q => bits(q).every(b => !used.has(b))) || L.find(q => !used.has(q) && !bits(q).slice(-1).some(b => used.has(b))) || (must ? L.slice().sort((a, b) => (used.get(a) ?? -1) - (used.get(b) ?? -1))[0] : "");
    if (t) { mem.i[key] = (arr.indexOf(t) + 1) % arr.length; for (const b of [t, ...bits(t)]) used.set(b, ++n); }
    return t;
  };
}
// 정도에 맞는 설명. 백핸드·서브는 그 종류 문장 먼저
const poolOf = (o, id, lv) => { const p = o && o[id]; return !p ? [] : lv >= 3 ? [...(p[3] || []), ...(p[2] || [])] : p[lv] || p[2] || []; };
const kneeId = (id, zone) => id === "knee" && zone === "low" ? "kneelow" : id;
function fixText(pick, id, lv, kind, zone, must) {
  const k = kneeId(id, zone), own = isBH(kind) ? (lv > 1 ? poolOf(FIX_BH, id, lv) : []) : isServe(kind) ? poolOf(FIX_SV, id, 2) : [];
  const L = lv === 1 && !AIR_IDS.includes(id) ? poolOf(FIX, k, 1) : isServe(kind) && own.length ? own : [...own, ...poolOf(FIX, k, lv)];
  return pick("f" + (own.length ? grpOf(kind) : "") + k + Math.min(lv, 3), L, must);
}
function goodText(pick, id, lv, kind, zone) {
  if (id === "knee_ok" && zone === "low") return pick("glow", GOOD_LOW);
  return lv === 2 && pick("gt" + id, GOOD_TOP[id]) || isBH(kind) && pick("gb" + id, GOOD_BH[id]) || pick("g" + id, GOOD[id]);
}
// 같이 놓친 점으로 만든 설명. with = 이 말에 들어 있는 점
function pairOf(id, lvs, m) {
  const L = (k) => lvs[k] || 0, air = AIR_IDS.includes(id);
  if ((id === "far" || id === "close") && m.run >= 1.5) return ["run"];
  if (air && L("close") > 1) return ["airclose", "close"];
  if (air && L("far") > 1) return ["airfar", "far"];
  if (id === "net" && L("finish") > 1) return ["netfinish", "finish"];
  if (id === "net" && L("knee")) return ["netknee", "knee"];
  if (id === "leap" && L("sknee")) return ["leapsknee", "sknee"];
  if (id === "finish" && L("knee") && m.kneeZone === "low") return ["finishlow", "knee"];
  return null;
}
function planCoaching(shots, top, mem = saidMem(), fixed = null, heard = []) {
  const pick = phraser(mem, new Map(heard.flatMap(t => [t, ...bits(t)]).map((b, k) => [b, k - 9999]))), cited = new Set(), out = new Map(), need = fixed || {}, scored = shots.filter(x => isScoredK(x.kind));
  const rankTop = (id) => { const k = (top || []).findIndex(d => d.id === id || d.id === "reach" && id === "ext"); return k < 0 ? 99 : k; };
  // 낮은 공인데 무릎도 덜 굽혔으면 같은 이야기 → 무릎 하나로
  const flawsOf = (x) => { const L = x.fb.filter(f => FIX_ORDER.includes(f.id)); return L.some(f => f.id === "knee") ? L.filter(f => f.id !== "low") : L; };
  if (!fixed) for (const g of ["포핸드", "백핸드", "서브", "슬라이스"]) {
    const w = {}; for (const x of scored) if (grpOf(x.kind) === g) for (const f of flawsOf(x)) w[f.id] = (w[f.id] || 0) + (f.lv || 2);
    const ids = Object.keys(w).sort((a, b) => rankTop(a) - rankTop(b) || w[b] - w[a] || FIX_ORDER.indexOf(a) - FIX_ORDER.indexOf(b)), big = ids.filter(id => w[id] >= 2);
    need[g] = (big.length ? big : ids.slice(0, 1)).slice(0, NEED_MAX);
  }
  const P = {}, st = (k) => P[k] || (P[k] = { told: 0, seen: 0, bad: 0, ok: 0, at: -99, talkAt: -99, fixAt: -99, settled: false });  // 점마다: 설명한 횟수, 놓친 횟수, 이어서 놓친·된 수, 마지막으로 말한 샷
  const run = {}, used = {}, lastGood = {}, lastRun = {}, nOf = {}; let quiet = 0;
  scored.forEach((x, k) => {
    const g = grpOf(x.kind), G = SIDE[g], ids = new Set(x.fb.map(f => f.id)), fbOf = (id) => x.fb.find(f => f.id === id) || {}, flaws = flawsOf(x), lvs = Object.fromEntries(flaws.map(f => [f.id, f.lv || 2]));
    const s = { talks: [], bad: need[g].filter(id => id in lvs), ok: need[g].filter(id => !ids.has(id) && ids.has(okOf(id))), rest: [], line: "", tone: "", good: "", why: null, note: "" }; out.set(x, s);
    const i = nOf[g] = (nOf[g] || 0) + 1, S = (id) => st(g + id), later = scored.slice(k + 1).filter(y => grpOf(y.kind) === g);
    const lowBig = lvs.knee && (fbOf("low").lv || 0) >= 2, major = (id) => lvs[id] >= 2 || AIR_IDS.includes(id) || id === "knee" && lowBig, pro = x.score == null || x.score < 85;
    const was = Object.fromEntries(Object.keys(P).filter(q => q.startsWith(g)).map(q => [q.slice(g.length), { ...P[q] }])), W = (id) => was[id] || { told: 0, seen: 0, bad: 0, ok: 0 };
    for (const id of FIX_ORDER) if (id in lvs) { const q = S(id); q.seen++; q.bad++; q.ok = 0; } else if (P[g + id] && ids.has(okOf(id))) { const q = S(id); q.ok++; q.bad = 0; }
    const list = Object.keys(lvs).sort((a, b) => { const v = (id) => lvs[id] + (AIR_IDS.includes(id) ? 1 : 0) + (need[g].includes(id) ? 0.5 : 0) + (rankTop(id) < 3 ? 0.3 : 0) + (S(id).told ? 0 : 0.8); return v(b) - v(a) || FIX_ORDER.indexOf(a) - FIX_ORDER.indexOf(b); });
    // 앞에서 짚은 점이 이번에 됐는지. 낮은 공은 공이 높게 온 것뿐일 수 있어 뺌
    const fx = FIX_ORDER.find(id => id !== "low" && (!AIR_IDS.includes(id) || i - W(id).at <= 2) && W(id).at > -99 && W(id).bad && !(id in lvs) && ids.has(okOf(id)) && i - S(id).fixAt >= 6);
    const canTalk = (id) => { const q = S(id); if (!(major(id) || need[g].includes(id) && (q.seen >= 2 || pro))) return false;
      return q.told < EXPLAIN_MAX ? !q.told || i - q.talkAt >= 2 : need[g].includes(id) && q.told < EXPLAIN_LONG && i - q.talkAt >= LONG_GAP; };
    const first = list.find(canTalk), oks = GOOD_ORDER.filter(id => ids.has(id));
    const say = (line, tone, t, id) => { if (!line) return false; s.line = line; s.tone = tone; s.why = { t, id }; return true; };
    // 설명 한 번 = 한두 마디. 앞과 이어 주는 말은 짧을 때만 붙임. 새로 할 말이 없으면 말하지 않음(첫 설명은 꼭)
    const talk = (id, lead) => {
      const q = S(id), again = q.told > 0, b = W(id), f = fbOf(id), pair = again ? null : pairOf(id, lvs, x.m);
      let t = pair && pick("p" + pair[0], PAIR[pair[0]]), w = t ? pair[1] : null; if (!t) t = fixText(pick, id, lvs[id], x.kind, x.m.kneeZone, !again);
      if (!t) return false;
      const lk = !again ? lead : !AIR_IDS.includes(id) && b.lv > lvs[id] ? "better" : b.ok >= 2 ? "back" : "again", pre = !lk ? "" : LINK[lk] ? t.length <= 24 && pick("l" + lk, LINK[lk]) : t.length <= 24 && pick("but" + lk, [BUT[lk]]);
      const ref = !again && f.ref && f.ref.say && !cited.has(f.ref.say) ? f.ref.say : ""; if (ref) cited.add(ref);  // 선수 이야기는 화면에 작은 글씨로만 (말이 길어지지 않게)
      q.told++; q.lv = lvs[id]; q.at = q.talkAt = i; if (w) s.with = w; s.talks.push({ id, text: (pre ? pre + " " : "") + t, ref, link: pre ? lk : "" }); return { w };
    };
    const lead = fx && BUT[fx] ? fx : first && AIR_IDS.includes(first) && list.length === 1 && oks.length >= 3 ? "form" : "", did = first && talk(first, lead);
    if (did) {
      if (fx && s.talks[0].link === fx) S(fx).fixAt = S(fx).at = i;
      const more = list.find(id => id !== first && id !== did.w && !S(id).told && major(id) && !later.some(y => y.fb.some(f => f.id === id))); if (more) talk(more, "");  // 이번에 말 안 하면 다시 나올 데가 없는 큰 점만 하나 더
    } else {
      const big = list.filter(major), small = list.find(id => need[g].includes(id));
      const settle = FIX_ORDER.find(id => S(id).ok === 4 && ids.has(okOf(id)) && W(id).seen >= 2 && W(id).told && !S(id).settled && SETTLE[id]);
      if (big.length) { for (const id of big.filter(q => i - S(q).at >= (AIR_IDS.includes(q) ? 2 : 3))) if (say(pick("s" + (g === "서브" && SHORT_SV[id] ? g : "") + kneeId(id, x.m.kneeZone), g === "서브" && SHORT_SV[id] || SHORT[kneeId(id, x.m.kneeZone)]), "r", "short", id)) { S(id).at = i; break; } }
      else if (settle && say(pick("set" + settle, [SETTLE[settle]]), "g", "settle", settle)) { S(settle).settled = true; S(settle).fixAt = i; }
      else if (fx && say(pick("x" + fx, FIXED[fx]), "g", "fixed", fx)) S(fx).fixAt = S(fx).at = i;
      else if (small && x.score != null && x.score >= 85 && i - S(small).at >= 6) { const tw = pick("t" + small, TWEAK[small]); if (tw && say([pick("lead", LEAD), tw].filter(Boolean).join(" "), "w", "tweak", small)) S(small).at = i; }
    }
    // 이어서 잘 친 샷: 큰 문제가 없고 공이 안 나갔고 80점 이상
    const clean = !s.talks.length && !list.some(major) && oks.length && (x.score == null ? !list.length : x.score >= 80); run[g] = clean ? (run[g] || 0) + 1 : 0;
    if (oks.length) {
      const best = oks.filter(id => !["early", "height_ok", "in_ok"].includes(id)), L = best.length ? best : oks, u = (id) => used[g + id] || 0; s.good = L.slice(0, 3).map(id => GOOD_NAME[id]).join(" · ");  // 말하지 않은 샷은 화면에 이름만
      if (clean && !s.talks.length && !s.line && ((run[g] === 3 || run[g] === 6) && i - (lastRun[g] || -99) >= 12 || !lastGood[g] || i - lastGood[g] >= 5 && !list.length || quiet >= 4)) {
        const long = (run[g] === 3 || run[g] === 6) && i - (lastRun[g] || -99) >= (run[g] === 6 ? 3 : 12);
        if (long && say(pick("run" + run[g], RUN[run[g]]), "g", "run", run[g])) lastRun[g] = i;
        else {
          const nice = !list.length && L.length >= 2 && (used["n" + g] = (used["n" + g] || 0) + 1) % 2 === 0;  // 두 번에 한 번은 짧은 감탄
          if (!(nice && say(g === "서브" && pick("nsv", NICE_SV) || g === "백핸드" && pick("nbh", NICE_BH) || pick("nice", NICE), "g", "nice")))
            for (const id of L.slice().sort((a, b) => u(a) - u(b) || (fbOf(b).lv === 2) - (fbOf(a).lv === 2))) if (say(goodText(pick, id, fbOf(id).lv, x.kind, x.m.kneeZone), "g", "good", id)) { used[g + id] = u(id) + 1; break; }
        }
        if (s.line) lastGood[g] = i;
      }
    }
    quiet = s.talks.length || s.line ? 0 : quiet + 1;
    s.rest = list.filter(id => id !== s.with && !s.talks.some(q => q.id === id) && (major(id) || need[g].includes(id)));
    if (!oks.length && !list.length) s.note = "이번 샷은 찍힌 각도 때문에 잘 보지 못했어요";
  });
  for (const x of shots) if (!out.has(x)) out.set(x, { talks: [], bad: [], ok: [], rest: [], line: "", tone: "", good: "", note: x.kind === "공 넘기기" ? "살살 넘긴 공이라 코칭하지 않아요" : `${x.kind}는 코칭하지 않아요` });
  return { said: out, need, mem };
}
// 끝 인사: 가장 잘한 점 하나 → 보는 동안 좋아진 점 → 다음에 기억할 것 하나(종류가 다르면 하나 더). 숫자는 말하지 않음
function closing(all, said, need, points, focus, mem = saidMem()) {
  const pick = phraser(mem);
  const sc = all.filter(x => isScoredK(x.kind)), gs = [...new Set(sc.map(x => grpOf(x.kind)))], many = gs.length > 1, cnt = {};
  for (const x of sc) for (const f of x.fb) for (const [ok, bad] of BEST_OF) if (f.id === ok || bad.includes(f.id)) { const c = cnt[grpOf(x.kind) + "|" + ok] || (cnt[grpOf(x.kind) + "|" + ok] = { n: 0, ok: 0, L: [] }); c.n++; c.ok += f.id === ok; c.L.push(f.id === ok); }
  const res = points.map(p => { let ok = 0, n = 0; for (const x of sc) if (grpOf(x.kind) === p.g) { const s = said.get(x), a = s.ok.includes(p.id); if (a || s.bad.includes(p.id)) { n++; if (a) ok++; } } return { ...p, ok, n }; });
  const isF = (r) => focus && (r.id === focus || focus === "reach" && r.id === "ext"), todo = res.filter(r => r.ok < 0.7 * r.n).sort((a, b) => isF(b) - isF(a) || (b.n - b.ok) - (a.n - a.ok)), main = todo[0],  // 결과 화면의 고칠 1가지를 먼저, 그다음 많이 놓친 순
     minN = sc.length >= 15 ? 6 : 3;
  const best = Object.entries(cnt).map(([k, c]) => { const [g, ok] = k.split("|"); return { g, ok, n: c.n, hit: c.ok }; }).filter(c => c.n >= minN && c.hit >= 0.8 * c.n && !todo.some(t => t.g === c.g && okOf(t.id) === c.ok)).sort((a, b) => b.hit / b.n + b.n / sc.length - a.hit / a.n - a.n / sc.length)[0];  // 많이 친 종류에서
  const half = (L) => { const h = L.length >> 1, q = (a) => ({ n: a.length, ok: a.filter(Boolean).length }); return [q(L.slice(0, h)), q(L.slice(h))]; };
  const up = Object.entries(cnt).map(([k, c]) => { const [g, ok] = k.split("|"), [a, b] = half(c.L); return { g, ok, up: a.n >= 5 && cmpRate(a, b) === "up" }; }).find(c => c.up && !(best && best.g === c.g && best.ok === c.ok));
  const T = (g, ok) => (many ? g + " " : "") + BEST_NAME[ok], say = [], home = [];
  if (best) say.push(pick("ebest", END.best).replace("{x}", T(best.g, best.ok)));
  if (up) say.push(END.up[0].replace("{x}", T(up.g, up.ok)));
  if (main) { const same = todo.some(t => t.g !== main.g && t.id === main.id), two = todo.find(t => t.g !== main.g && t.id !== main.id); say.push(two ? pick("etwo", END.two) : pick("eone", END.one), (many && !same ? main.g + "는, " : "") + SIDE[main.g].cue[main.id] + "."); home.push({ g: same ? "" : main.g, cue: SIDE[main.g].cue[main.id] }); if (two) { home.push({ g: two.g, cue: SIDE[two.g].cue[two.id] }); say.push(two.g + "는, " + SIDE[two.g].cue[two.id] + "."); } }
  else say.push(sc.length ? pick("enone", END.none) : "코칭할 샷이 없었어요.");
  return { res, best, up, say, home, name: T };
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
  const tryV = (i) => { const v = list[i]; if (!v) return; hush(); const u = new SpeechSynthesisUtterance("좋아요! 공 옆에 잘 섰어요. 무릎만 조금 더!"); u.voice = v; u.lang = v.lang; u.rate = 1.0; u.pitch = 1.04; speechSynthesis.speak(u); };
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
  const top = [...taskState().cur.flatMap(t => TASK_FB[t].bad.map(id => ({ id }))), ...S.top];  // 지금 과제를 먼저, 그다음 점수를 많이 잃는 순 (2026-12-22)
  const { said, need, mem } = planCoaching(all, top);
  const saveMem = () => { try { localStorage.setItem(SAID, JSON.stringify(mem)); } catch (e) {} }; saveMem();
  // 앞 샷을 건너뛰고 보면(중간 샷부터 열기·앞으로 옮기기) 본 샷 + 여기부터로 다시 짬 — 듣지 않은 이야기를 '아까 이야기한 거예요'라고 하지 않게 (2026-12-31)
  let tapTip = false;  // '화면을 누르면…'은 처음 한 번만
  let skipTo = 0;  // 옮긴 자리. 그 앞에서 친 샷은 보여 주기만 하고 말하지 않음
  let reached = -1;  // 여기까지 본 샷 (all의 번호)
  function replan(j) {
    if (!(j > reached + 1)) return false;
    const r = planCoaching([...all.slice(0, reached + 1), ...all.slice(j)], top, mem, need, all.slice(0, reached + 1).flatMap(x => { const s = said.get(x); return [...s.talks.map(q => q.text), s.line].filter(Boolean); })); all.forEach((x, k) => { if (k >= j) said.set(x, r.said.get(x)); });
    reached = j - 1; saveMem(); return true;
  }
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

  function stopsOf(D, dur, shots) {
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
    return stops;
  }
  function load(newCi, seekI = null) {
    quiet(); endHold(false); ci = newCi; ended = false; prevRel = -1; fired = new Set(); phaseKey = "";
    const c = clip(ci), D = c.D, t0 = D.t0 || 0, dur = D.ts[D.n - 1] + 1 / D.fps;
    const shots = all.filter(x => x.ci === ci).map(x => ({ ...x, k: all.indexOf(x), tc: D.ts[x.contact],
      ha: x.hold ? D.ts[x.hold[0]] : null, hb: x.hold ? Math.max(D.ts[x.hold[1]], x.elF != null ? D.ts[x.elF] : 0) : null }));  // 팔꿈치를 잰 프레임까지 준비 자세로 보여 줌
    const first = seekI == null ? shots[0] : shots.find(x => x.i === seekI); if (first) replan(first.k);
    const stops = stopsOf(D, dur, shots);
    // 확대·공 원 크기 기준 = 샷 순간 키의 중앙값 (2026-12-24): 선수가 카메라 앞을 지나간 랠리는 영상 키가 커져 선수가 작게 보였음
    const hs = shots.map(x => x.m && x.m.hs).filter(Number.isFinite).sort((a, b) => a - b), Hp = hs.length ? hs[hs.length >> 1] : D.Hpx;
    C = { D, Hp, t0, dur, shots, stops, I: Object.fromEntries(D.kp.map((k, i) => [k, i])) };
    el.querySelectorAll("[data-ci]").forEach(b => b.classList.toggle("on", +b.dataset.ci === ci));
    $("cTime").innerHTML = `<i id="cHead"></i>` + shots.map((x, k) => `<button class="mk ${x.cls || "n"}" data-k="${k}" style="left:${(100 * x.tc / dur).toFixed(2)}%" aria-label="${esc(x.kind)} ${esc(x.t)}"></button>`).join("");
    $("cTime").querySelectorAll("[data-k]").forEach(b => b.onclick = (e) => { e.stopPropagation(); go(shots[+b.dataset.k].from, true); });
    const ss = seekI == null ? null : shots.find(x => x.i === seekI), sk = ss ? Math.max(0, ss.from) : 0; skipTo = sk;
    const seek = () => { v.currentTime = t0 + sk; prevRel = sk - 0.001; draw(); };
    if (v.getAttribute("src") !== c.url) { v.src = c.url; v.addEventListener("loadedmetadata", seek, { once: true }); } else seek();
  }
  function go(rel, play = false) { quiet(); endHold(false); fired = new Set(); ended = false; phaseKey = ""; const r = Math.max(0, Math.min(C.dur - 0.05, rel)), nx = C.shots.find(x => x.tc > r); if (nx && replan(nx.k)) C.stops = stopsOf(C.D, C.dur, C.shots); skipTo = r; prevRel = r - 0.001; v.currentTime = C.t0 + r; logged = new Set([...logged].filter(k => !k.startsWith(ci + ":"))); if (play) start_(); }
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
    // 다 못 할 말이면 영상을 멈추는 대신 말하는 동안 천천히(최대 0.35배) 돌림 — 말할 때마다 뚝뚝 멈추지 않게 (2026-12-31). 그래도 모자라면: 꼭 할 말은 다음 장면 앞에서 기다리고, 아니면 말하지 않음
    const room = 1000 * (limit - rel) / spEst(list), rate = P.slow ? Math.max(0.35, Math.min(1, 0.95 * room)) : 1, late = room < rate; if (late && !must) return;
    const me = talk = { limit, rate }; if (late && !P.slow) { gate = true; v.pause(); }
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
    card(`${esc(x.kind)} · ${esc(where)}`, "", q.items.map(p => `<span class="ln r">! ${esc(p.text)}</span>` + (p.ref ? `<span class="ln ref">${esc(p.ref)}</span>` : "")).join("") + (tapTip ? "" : `<span class="ln ref">화면을 누르면 바로 넘어가요</span>`), "c-r"); tapTip = true;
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
  // 말한 것은 그대로, 말하지 않은 고칠 점은 이름만 한 줄
  const lines = (s, x) => { const G = SIDE[grpOf(x.kind)], ln = (c, q) => `<span class="ln ${c}">${esc(q)}</span>`, rest = s.rest.map(id => G.name[id]);
    return (s.tone === "g" || s.tone === "w" ? ln("g", "✓ " + s.line) : s.good && !s.talks.length && s.tone !== "r" ? ln("g", "✓ " + s.good) : "") + s.talks.map(q => ln("r", "! " + q.text)).join("") + (s.tone === "r" ? ln("r", "! " + s.line) : "") + (rest.length && !(s.line && s.tone !== "g" && rest.length < 2) ? ln("n", (s.talks.length || s.line && s.tone !== "g" ? "더 볼 것: " : "조금 아쉬운 것: ") + rest.join(", ")) : "") + (s.note ? ln("n", s.note) : ""); };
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
      const want = Math.min(near ? 0.3 : slow ? 0.5 : 1, talk ? talk.rate : 1); if (v.playbackRate !== want) v.playbackRate = want;
    }
    airBadge(x && rel >= x.tc + 0.1 && !(hold && !AIR_IDS.some(k => hold.ids.has(k))) ? x : null);  // 다른 점을 짚으려고 멈춘 동안은 다리 등을 가리지 않게 숨김
    if (!x) { if (phaseKey !== "none") { phaseKey = "none"; cue(""); } return; }
    if (x.tc >= skipTo) reached = Math.max(reached, x.k);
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
      const told = g ? need[g].filter(q => heard.has(g + q)) : [], id = pr && said.get(pr).bad.find(q => told.includes(q));  // 앞 샷에서 놓친 것만. 이미 되는 점은 다시 말하지 않음
      cue(`<span>다음 샷 · ${kindTxt}</span>${id ? `<b>${esc(SIDE[g].cue[id])}</b>` : ""}`);
      card("다음 샷 · " + kindTxt, "", g ? (told.length ? "아까 이야기한 것: " + esc(told.map(q => SIDE[g].name[q]).join(", ")) : "") : "채점하지 않는 샷이에요");
    } else if (phase === "turn") {
      cue("");
      const tk = s.ok.includes("turn"); card("어깨가 가장 많이 돈 순간", `${tk ? "어깨가 옆으로 돌았어요" : "어깨가 덜 돌았어요"}${x.m.turn != null ? ` · 약 ${turnDeg(x.m.turn)}°` : ""}`, "네트에서 70° 이상 돌면 통과 (90° = 완전히 옆)", "c-" + (tk ? "g" : "r"));
    } else if (phase === "set") {
      cue("");  // 카드는 그대로 둠(팔꿈치 참고 숫자는 채점도 코칭도 안 해서 뺌, 2026-12-31)
    } else if (phase === "hit") {
      cue("");
      const vv = vs || verdictSv(x);
      if (vv) card("공 맞는 순간", esc(vv.t), "", "c-" + vv.c);
      else card("공 맞는 순간 · " + kindTxt, "", "");
    } else {
      cue("");
      card(`${kindTxt}${x.score == null ? "" : ` · <span class="sc-${x.cls}">${x.score}점</span>`}`, "", (x.m.air ? `<span class="ln n">${esc(x.m.air.txt)}</span>` : "") + lines(s, x), "c-" + (s.talks.length || s.tone === "r" || s.rest.length > 1 ? "r" : s.good ? "g" : "n"));
      logShot(x, s); if (x.tc < skipTo) return;
      // 멈춰서 이미 설명한 샷은 다시 말하지 않음. '느리게'가 꺼져 있으면(안 멈춤) 여기서 첫 고칠 점을 말함
      if (!P.slow && s.talks.length) speak([s.talks[0].text], rel, true); else if (s.line) speak([s.line], rel, s.tone === "r");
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
      const r = pck && pck[id] ? cmpRate(pck[id], c) : "none", pp = r === "up" ? ` · ▲ 지난번 ${pck[id].pct}%` : r === "down" ? ` · ▼ 지난번 ${pck[id].pct}%` : r === "same" ? " · 지난번과 비슷" : ` · 지난번 ${pck && pck[id] ? pck[id].pct : 0}%`; if (r === "none") return;  // 비교할 것이 없으면 위 줄과 같은 말  // 우연한 차이는 비슷 (growth.js)
      lines.push(`과제 ${["①", "②"][k]} ${TASKS[id].label} ${c.pct}%${pp}`);
    });
    const va = Pv ? cmpAvg(Pv, makeEntry(sess)) : "none";
    if (va === "up" || va === "down") lines.push(`평균 점수 지난번 ${Pv.avg}점 → 이번 ${S.avg}점`);
    for (const k of S.air || []) lines.push(`${k.kind} 공 속도: 보통 ${k.kmh}km/h${k.n > 1 ? ` · 최고 ${k.max}km/h` : ""}`);
    if (!(S.air || []).length) { const w = airWhy(sess.items); if (w) lines.push(w); }
    const E = closing(all, said, need, points, focusOf(makeEntry(sess), st.cur).id, mem), g = (q) => `<span class="ln g">✓ ${esc(q)}</span>`;
    card("영상 끝", S.avg == null ? "" : `평균 ${S.avg}점 ${esc(S.grade || "")}`,
      (E.best ? g(E.name(E.best.g, E.best.ok) + " 제일 좋았어요") : "") + (E.up ? g(E.name(E.up.g, E.up.ok) + " 뒤로 갈수록 좋아졌어요") : "")
      + (E.home.length ? `<span class="cnext">다음 연습에 기억할 것</span>` + E.home.map(r => `<b class="cext">${many && r.g ? esc(r.g) + " · " : ""}${esc(r.cue)}</b>`).join("") : g("고칠 점이 거의 없었어요"))
      + `<span class="cnum">${[...E.res.map(r => `${nameOf(r.g, r.id)} ${r.n}구 중 ${r.ok}구`), ...lines].map(esc).join("<br>")}</span>`, "c-g");
    if (P.voice) say(E.say);
  }
  load(ci, start ? start.i : null);
}
