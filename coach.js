import { taskState, checksOf, TASKS, makeEntry, airWhy, focusOf } from "./results.js?v=04b543cd";
import { TASK_FB, cmpRate, cmpAvg } from "./growth.js?v=04b543cd";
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

// ---------- 코칭 말 (2026-12-31 다시 씀, 사용자 '같은 코멘트가 되풀이되지 않게, 길면 잔소리처럼 들리니 포인트만' → '너무 딱딱해, 좀 더 자연스럽게') ----------
//  말투 = 옆에서 같이 보며 하는 말: '무엇이에요. 어떻게 해요.'로 끊지 않고 한 호흡으로('조금 서서 쳤네요, 살짝 앉아 볼까요?'). 끝을 -네요·-죠·-볼까요·-봐요로 섞음.
//  설명 = '무엇 + 어떻게' 한 문장(보통 22자 안팎). 이유·선수 이야기는 말하지 않고 화면에 작은 글씨로만.
//  한 번 볼 때 같은 문장은 다시 안 씀(planCoaching의 pick). 그래서 자주 나오는 점일수록 문장이 많음.
//  지킬 것: 점수·숫자를 말하지 않음, 재지 않은 것(발을 먼저 옮겼다·체중을 실었다)을 말하지 않음, '또·이번에도'는 SHORT에만(이미 말한 점에만 씀), 정도에 맞게(1 = 조금).
// 잘한 점 → 칭찬
const GOOD = {
  turn_ok: ["어깨가 잘 돌아갔네요.", "지금 어깨 회전 좋았어요.", "옆으로 잘 돌아서서 쳤어요.", "몸통이 시원하게 돌았네요.", "어깨 돌리는 거, 아주 좋아요.", "돌아서는 자세가 참 좋네요."],
  retlow_ok: ["낮게 잘 기다리고 있었네요.", "리턴 자세가 낮아서 좋아요.", "기다리는 자세부터 좋은데요."],
  space_ok: ["공이랑 거리 딱 좋았어요.", "공 옆에 아주 잘 섰네요.", "지금 이 간격, 기억해 두세요.", "거리 맞추는 거 좋은데요.", "칠 공간이 넉넉하니까 편하죠?", "딱 치기 좋은 거리였어요.", "공이랑 사이가 참 좋았어요.", "거리 감각 좋네요."],
  early: ["준비가 빨라서 좋아요.", "일찍 준비하니까 여유가 있네요."],
  height_ok: ["치기 편한 높이에서 잘 맞혔어요.", "타점 높이도 좋았어요."],
  finish_ok: ["마무리가 아주 시원하네요!", "끝까지 잘 휘둘렀어요.", "피니시 멋있는데요.", "어깨 위까지 잘 넘어갔네요.", "스윙을 끝까지 잘 써 줬어요.", "마무리까지 깔끔했어요.", "그렇게 시원하게 넘기면 돼요!"],
  knee_ok: ["무릎 쓰는 거 좋네요.", "다리로 잘 받쳐 줬어요.", "자세가 낮아서 안정적이에요.", "하체가 든든한데요.", "딱 좋을 만큼 앉았어요.", "무릎을 참 잘 썼어요."],
  head_ok: ["머리가 안 흔들려서 좋아요.", "고개를 끝까지 잘 남겨 뒀네요.", "맞는 자리를 잘 보고 있어요.", "머리가 가만히 있으니까 좋죠?", "시선 처리가 아주 좋은데요.", "고개가 안 따라가네요, 좋아요."],
  front_ok: ["몸 앞에서 잘 맞혔네요.", "타점이 앞에 있어서 좋아요."],
  reach_ok: ["높은 데서 잘 맞혔어요.", "타점이 높아서 좋네요.", "위로 쭉 뻗어서 쳤네요.", "지금 이 타점, 좋은데요."],
  toss_ok: ["토스 팔이 쭉 잘 올라갔네요.", "토스할 때 팔이 참 좋아요.", "토스 손을 높이 잘 들어 줬어요.", "토스 자세가 깔끔하네요."],
  trophy_ok: ["트로피 자세가 멋지네요.", "팔꿈치 높이가 딱 좋아요.", "팔꿈치를 잘 세워 줬어요."],
  sknee_ok: ["무릎을 잘 굽혔다가 쳤네요.", "다리로 힘을 잘 모았어요.", "서브에서 다리 쓰는 거 좋아요."],
  ext_ok: ["팔을 끝까지 잘 폈네요.", "맞을 때 팔이 쭉 펴져서 좋아요.", "팔을 시원하게 뻗었어요."],
  follow_ok: ["끝까지 잘 휘둘러 내려왔어요.", "서브 마무리도 좋은데요.", "스윙이 안 끊기고 잘 나왔네요."],
  tilt_ok: ["어깨가 잘 기울어졌네요.", "토스 쪽 어깨를 잘 들어 줬어요.", "몸이 하늘 쪽으로 잘 열렸어요."],
  leap_ok: ["위로 잘 떠올랐네요!", "공 쪽으로 잘 올라갔어요.", "발이 떠서 시원하네요!"],
  in_ok: ["깔끔하게 잘 들어갔네요.", "코트 안에 잘 떨어졌어요.", "잘 넣었어요."] };
const GOOD_TOP = {  // 아주 좋음 (리포트 lv 2)
  turn_ok: ["와, 어깨가 선수만큼 돌았어요!", "어깨를 끝까지 돌렸네요, 멋져요!"], reach_ok: ["타점이 선수들만큼 높은데요!"], ext_ok: ["팔을 선수처럼 쭉 폈네요!"], toss_ok: ["토스 팔 높이가 선수 같아요!"],
  trophy_ok: ["팔꿈치가 아주 높네요, 멋져요!"], sknee_ok: ["무릎을 선수만큼 굽혔네요!"], follow_ok: ["마무리가 아주 깊네요, 좋아요!"], tilt_ok: ["어깨가 아주 잘 기울었어요, 최고예요!"], leap_ok: ["와, 높이 떴네요!"] };
const GOOD_LOW = ["낮은 공인데 잘 앉아서 쳤네요.", "낮게 온 공, 잘 내려가서 받았어요.", "낮은 공 처리가 참 좋은데요.", "낮았는데도 다리로 잘 받쳤어요."];  // 낮은 공에 무릎을 굽힌 샷
const GOOD_BH = { turn_ok: ["어깨가 턱 밑까지 잘 들어왔네요.", "백핸드 준비 자세가 좋아요."], space_ok: ["백핸드 거리도 딱 좋네요.", "백핸드는 지금 이 간격이에요."], finish_ok: ["백핸드 마무리가 시원한데요!", "백핸드도 끝까지 잘 넘겼어요."] };
// 슬라이스 (2026-12-31, 사용자 '슬라이스 코칭이 다양하지 않다'): 전에는 포핸드 문장을 같이 써서 '위로 감아 쳐 봐요'처럼 슬라이스에 안 맞는 말이 나왔음
const GOOD_SL = { lift_ok: ["라켓을 높이 잘 들고 시작했네요.", "라켓이 어깨 옆에서 잘 출발했어요.", "준비할 때 라켓 높이가 좋은데요.", "라켓을 미리 잘 메고 있었네요."], arm_ok: ["팔이 미리 펴져 있었네요, 좋아요.", "팔을 편 채로 잘 맞혔어요.", "맞을 때 팔이 길어서 깔끔하죠?", "팔을 제때 잘 폈어요."], off_ok: ["반대 팔이 뒤로 잘 갔네요!", "두 팔이 시원하게 벌어졌어요.", "반대 팔로 균형을 잘 잡았네요."],
  closed_ok: ["치고도 옆을 보고 있네요, 좋아요.", "몸이 안 열려서 참 좋아요.", "가슴을 끝까지 잘 잡아 뒀네요.", "친 다음에도 옆으로 잘 서 있어요."], float_ok: ["낮게 쫙 깔렸네요!", "네트 위로 낮게 잘 보냈어요.", "이렇게 낮으면 상대가 힘들죠.", "슬라이스가 낮고 좋은데요."],
  spin_ok: ["공이 아주 잘 깎였어요!", "깎이는 회전이 잘 걸렸네요.", "제대로 깎였죠? 좋아요."], turn_ok: ["슬라이스 준비할 때 잘 돌아섰네요.", "옆으로 깊게 돌아서 쳤네요."], space_ok: ["슬라이스 치기 딱 좋은 거리였어요."] };
const TOP_SL = { lift_ok: ["라켓을 선수처럼 높이 들었네요!"], arm_ok: ["공이 오기 전에 팔을 딱 펴 뒀네요!"], closed_ok: ["끝까지 옆으로 버텼네요, 멋져요!"] };
const NICE_SL = ["슬라이스 좋은데요!", "이런 슬라이스, 아주 좋아요!", "슬라이스 깔끔하네요!"];
const NICE = ["좋아요!", "그렇죠!", "나이스!", "네, 바로 그거예요!", "와, 잘 쳤어요!", "지금 느낌 좋은데요?", "아주 좋아요!", "그 느낌 그대로요!", "좋은데요!", "이대로만 가요!"];  // 고칠 점이 하나도 없는 샷에만
const NICE_BH = ["백핸드 진짜 좋은데요!", "이 백핸드 기억해 두세요!", "백핸드 깔끔하네요!"], NICE_SV = ["서브 깔끔한데요!", "서브 리듬이 참 좋네요.", "이런 서브, 아주 좋아요!"];
const RUN = { 3: ["세 번 연속으로 좋은데요!", "벌써 세 개째 잘 치고 있어요!", "세 개 연속 깔끔하네요!"], 6: ["와, 여섯 번 연속이에요!", "여섯 개 연속, 대단한데요!"] };
// 고칠 점 → 무엇 + 어떻게. 1 조금 · 2 꽤 · 3 많이(3은 2의 문장도 같이 씀)
const FIX = {
  turn: { 1: ["어깨만 조금 더 돌려 볼까요?", "거의 다 돌았는데, 한 뼘만 더요.", "앞 어깨를 살짝만 더 넣어 봐요."], 2: ["어깨가 덜 돌았네요, 옆으로 서 볼까요?", "앞 어깨가 네트를 볼 때까지 돌려 봐요.", "팔보다 어깨를 돌린다고 생각해 봐요.", "어깨가 돌다 말았네요, 조금 더 깊게요."], 3: ["지금은 팔로만 뺐어요, 어깨부터 돌려 봐요.", "몸통이 거의 안 돌았네요, 옆으로 서 봐요."] },
  retlow: { 1: ["기다릴 때 무릎만 살짝 더 낮춰 볼까요?", "리턴은 조금만 더 낮게 기다려 봐요."], 2: ["서서 기다리고 있었네요, 무릎을 굽혀 봐요.", "리턴은 앉아서 기다리면 편해요."], 3: ["꼿꼿이 서 있었네요, 토스를 보면 앉아 봐요."] },
  close: { 1: ["공이랑 살짝 붙었네요, 반 걸음만 옆으로요.", "반 걸음만 더 떨어지면 편할 거예요.", "조금 가까웠죠? 살짝 비켜서 봐요."], 2: ["공이 몸에 붙었네요, 한 발 비켜서 볼까요?", "공이 가까워서 답답했죠? 옆으로 한 발요.", "공이 몸 쪽으로 왔을 땐 옆으로 빠져 봐요."], 3: ["공이 몸에 닿겠어요, 크게 한 발 비켜 봐요.", "팔 펼 자리가 없었죠? 먼저 비켜서 봐요."] },
  far: { 1: ["살짝 멀었네요, 잔걸음 하나만 더요.", "반 걸음만 더 다가가 볼까요?", "조금 멀었죠? 발로 맞춰 봐요.", "공 쪽으로 한 뼘만 더 가 봐요."], 2: ["공이 멀었네요, 한 걸음 더 가 볼까요?", "팔을 뻗기보다 발로 다가가 봐요.", "멀리서 쳤네요, 잔걸음으로 붙어 봐요."], 3: ["많이 멀었네요, 일단 공까지 뛰어가 봐요.", "겨우 닿았죠? 첫발을 조금 더 빨리요."] },
  front: { 1: ["타점을 살짝만 앞으로 당겨 볼까요?"], 2: ["조금 늦었네요, 몸 앞에서 맞혀 봐요.", "한 박자만 빨리 휘둘러 볼까요?"], 3: ["많이 늦었네요, 준비를 먼저 끝내 놔요."] },
  finish: { 1: ["마무리를 조금만 더 높게 해 볼까요?", "거의 다 갔는데, 어깨 위까지만 더요.", "피니시가 살짝 낮네요, 조금 더 넘겨 봐요.", "라켓을 한 뼘만 더 올려 봐요."], 2: ["마무리가 짧네요, 어깨 위로 넘겨 봐요.", "스윙이 일찍 끝났죠? 끝까지 가 볼까요?", "라켓을 반대쪽 어깨 위로 보내 봐요."], 3: ["치고 바로 멈췄네요, 끝까지 휘둘러 봐요.", "가슴 앞에서 끝났죠? 어깨 위까지 가 봐요."] },
  knee: { 1: ["무릎만 살짝 더 굽혀 볼까요?", "조금만 더 앉아서 쳐 봐요.", "한 뼘만 더 낮으면 좋겠어요.", "무릎을 조금만 더 부드럽게 써 봐요."], 2: ["조금 서서 쳤네요, 살짝 앉아 볼까요?", "무릎이 펴져 있죠? 굽힌 채로 쳐 봐요.", "몸이 좀 높네요, 다리를 낮춰 봐요.", "다리로 버틴다는 느낌으로 쳐 봐요."], 3: ["다리가 쭉 펴졌네요, 의자에 앉듯이 해 봐요.", "거의 서 있었죠? 무릎부터 굽혀 볼까요?"] },
  kneelow: { 1: ["공이 낮았죠? 조금만 더 앉아 봐요.", "낮은 공이니까 무릎을 살짝만 더요."], 2: ["낮은 공은 허리 말고 무릎으로 내려가 봐요.", "공이 낮게 왔네요, 무릎으로 따라가 볼까요?", "낮은 공이죠? 공 높이까지 앉아 봐요."], 3: ["낮은 공인데 서서 쳤네요, 푹 앉아 볼까요?"] },
  head: { 1: ["머리만 조금 더 남겨 볼까요?", "고개가 살짝 들렸네요, 조금만 더 봐요.", "맞는 자리를 조금만 더 보고 있어요.", "치고 나서 반 박자만 더 봐 줘요."], 2: ["고개가 먼저 들렸네요, 맞는 자리를 봐요.", "머리가 공을 따라갔죠? 그대로 둬 볼까요?"], 3: ["머리가 많이 움직였네요, 턱을 가만히 둬 봐요."] },
  high: { 1: ["조금 높았네요, 반 걸음만 뒤로요.", "살짝 높은 공이죠? 한 박자 기다려 봐요."], 2: ["공이 높았네요, 한 발 물러나서 쳐 볼까요?", "내려올 때까지 조금 기다려도 돼요."], 3: ["머리 위로 왔네요, 크게 물러나 볼까요?", "많이 높았죠? 떨어질 때 치면 편해요."] },
  low: { 1: ["공이 낮네요, 살짝 앉아 볼까요?"], 2: ["낮은 공이었죠? 무릎으로 내려가 봐요."], 3: ["아주 낮은 공이네요, 푹 앉아서 쳐 봐요."] },
  toss: { 1: ["토스 팔을 조금만 더 들고 있어 볼까요?", "토스 손은 반 박자만 더 남겨 둬요.", "토스 팔이 살짝 낮네요, 조금만 더 위로요."], 2: ["토스 팔이 낮네요, 하늘을 가리켜 볼까요?", "토스 손이 일찍 내려왔죠? 조금 버텨 봐요."], 3: ["토스 팔이 거의 안 올라갔네요, 쭉 뻗어 봐요."] },
  trophy: { 1: ["팔꿈치만 조금 더 들어 볼까요?"], 2: ["팔꿈치가 낮네요, 어깨 높이로 들어 봐요.", "라켓 든 팔꿈치를 올려 두고 쳐 봐요."], 3: ["팔꿈치가 많이 처졌네요, 어깨까지 올려 봐요."] },
  tilt: { 1: ["토스 쪽 어깨를 살짝만 더 들어 볼까요?", "어깨를 조금만 더 기울여 봐요.", "하늘을 조금 더 본다는 느낌으로요."], 2: ["어깨가 평평하네요, 토스 쪽을 들어 볼까요?", "토스 쪽은 위로, 라켓 쪽은 아래로 해 봐요."], 3: ["두 어깨가 나란하네요, 하늘 보듯 열어 봐요."] },
  sknee: { 1: ["무릎만 살짝 더 굽혔다 쳐 볼까요?", "조금만 더 앉았다가 올라가 봐요.", "다리를 조금만 더 써 봐요."], 2: ["무릎이 덜 굽었네요, 토스하면서 앉아 봐요.", "다리에 힘을 모았다가 쳐 볼까요?"], 3: ["다리를 거의 안 썼네요, 앉았다 올라가 봐요."] },
  leap: { 1: ["조금만 더 위로 밀어 볼까요?", "거의 떴는데, 발끝까지 밀어 봐요.", "공 쪽으로 살짝만 더 올라가 봐요."], 2: ["발이 붙어 있네요, 위로 밀어 볼까요?", "무릎을 펴면서 같이 떠올라 봐요.", "바닥을 밀어내면서 올라가 봐요."], 3: ["발이 바닥에 그대로네요, 위로 뛰어 볼까요?", "팔로만 쳤죠? 다리로 같이 올라가 봐요."] },
  reach: { 1: ["타점만 한 뼘 더 위로 가 볼까요?"], 2: ["타점이 낮네요, 위로 쭉 뻗어 봐요."], 3: ["많이 낮았죠? 토스부터 높게 올려 봐요."] },
  ext: { 1: ["팔만 조금 더 펴 볼까요?"], 2: ["팔이 굽었네요, 끝까지 뻗어 봐요."], 3: ["팔이 많이 굽었죠? 하늘을 찌르듯이 뻗어요."] },
  follow: { 1: ["조금만 더 끝까지 내려와 볼까요?"], 2: ["스윙이 위에서 멈췄네요, 끝까지 내려 봐요."], 3: ["머리 위에서 끝났죠? 허리 아래까지 가 봐요."] },
  net: { 1: ["아, 살짝 걸렸네요, 한 뼘만 더 높이요.", "거의 넘어갔는데 아깝네요, 조금 더 위로요.", "조금 낮았죠? 살짝만 띄워 볼까요?"], 2: ["네트에 걸렸네요, 조금 더 높게 보고 쳐요.", "공이 낮게 갔죠? 아래에서 위로 쳐 봐요.", "아깝네요, 네트 위로 라켓 하나쯤 띄워 봐요.", "공이 덜 떴네요, 위로 쓸어 올려 볼까요?", "세게 치기보다 높게 넘겨 봐요.", "높이가 조금 모자랐네요, 둥글게 넘겨 봐요.", "네트에 막혔죠? 넉넉하게 띄워도 돼요."] },
  long: { 1: ["아깝게 길었네요, 회전만 조금 더요.", "살짝 나갔죠? 조금만 짧게 쳐 볼까요?", "한 뼘 길었네요, 조금만 부드럽게요."], 2: ["공이 길었네요, 회전을 더 걸어 볼까요?", "멀리 나갔죠? 힘을 조금만 빼 봐요.", "라인을 넘었네요, 위로 감아 쳐 봐요.", "길게 나갔네요, 조금 더 안쪽을 보고 쳐요.", "너무 깊었죠? 끝에서 감아 볼까요?", "힘이 좀 넘쳤네요, 부드럽게 쳐도 충분해요."] },
  wide: { 1: ["살짝 옆으로 빠졌네요, 조금 안쪽으로요."], 2: ["옆으로 나갔네요, 안쪽을 보고 쳐 볼까요?", "옆줄을 넘었죠? 가운데로 보내도 괜찮아요."] } };
const FIX_BH = { turn: { 2: ["라켓 쪽 어깨를 턱 밑까지 넣어 볼까요?", "백핸드는 등이 살짝 보이게 돌아 봐요."] }, close: { 2: ["백핸드 공이 몸에 붙었네요, 비켜서 볼까요?"] }, far: { 2: ["백핸드가 좀 멀었네요, 한 걸음만 더요."] }, finish: { 2: ["백핸드도 어깨 위까지 넘겨 볼까요?"] }, knee: { 2: ["백핸드 칠 땐 앞 무릎을 굽혀 봐요."] }, head: { 2: ["어깨 너머로 맞는 자리를 봐 볼까요?"] } };
const FIX_SL = {
  lift: { 1: ["라켓을 조금만 더 높이 들어 볼까요?", "라켓을 어깨까지만 올려 놓고 쳐 봐요."], 2: ["라켓이 낮은 데서 나왔네요, 어깨에 메 볼까요?", "낮게 시작했죠? 공보다 위에서 내려와 봐요."], 3: ["라켓을 거의 안 들었네요, 어깨까지 올려 봐요."] },
  arm: { 1: ["맞을 때 팔이 살짝 굽었네요, 조금만 더 펴요.", "팔을 조금만 더 펴고 맞혀 볼까요?"], 2: ["팔이 굽은 채 맞았네요, 미리 펴 둘까요?", "팔을 굽히고 쳤죠? 어깨로 크게 휘둘러 봐요."], 3: ["톡 갖다 댔네요, 팔부터 펴고 쳐 볼까요?"] },
  armlate: { 1: ["팔이 살짝 늦게 펴졌네요, 조금만 더 일찍요.", "내려오면서 팔을 펴면 딱 맞겠어요.", "맞기 직전에 팔이 펴져 있으면 좋아요."], 2: ["맞고 나서 팔이 펴졌네요, 미리 펴 볼까요?", "팔이 늦게 펴졌죠? 내려오면서 펴 봐요.", "맞는 순간엔 팔이 이미 펴져 있어야 해요.", "팔꿈치로 밀었네요, 어깨로 휘둘러 볼까요?"], 3: ["팔이 많이 늦었네요, 편 다음에 맞혀 봐요."] },
  off: { 1: ["반대 손이 앞에 남았네요, 뒤로 펴 볼까요?", "반대 팔을 뒤로 벌리면 중심이 잡혀요.", "라켓은 앞으로, 반대 팔은 뒤로 가 봐요."] },
  closed: { 1: ["몸이 살짝 빨리 열렸네요, 옆으로 조금 더요.", "치고 나서 반 박자만 더 옆으로 서 있어요.", "가슴만 조금 더 잡아 둬 볼까요?"], 2: ["치면서 몸이 열렸네요, 옆으로 버텨 볼까요?", "가슴이 먼저 돌았죠? 라켓만 앞으로 보내요."], 3: ["가슴이 확 돌아갔네요, 끝까지 옆으로 서 봐요."] },
  float: { 1: ["조금 떴네요, 공 뒤를 앞으로 밀어 볼까요?", "살짝 높았죠? 조금만 더 낮게 보내 봐요."], 2: ["공이 떴네요, 공 밑보다 뒤를 밀어 볼까요?", "높이 떴죠? 네트 바로 위를 보고 쳐 봐요."], 3: ["많이 떴네요, 라켓을 앞으로 길게 보내 볼까요?"] },
  turn: { 1: ["슬라이스는 조금 더 돌아서면 좋아요.", "앞 어깨로 공을 가리킨다고 생각해 봐요."], 2: ["덜 돌아섰네요, 등이 보일 만큼 돌아 볼까요?", "가슴이 네트를 봤죠? 옆으로 돌아서 쳐 봐요.", "라켓보다 어깨를 먼저 돌려 놔 봐요."], 3: ["거의 안 돌았네요, 옆으로 서는 것부터 해요."] },
  net: { 1: ["살짝 걸렸네요, 조금만 더 높이 밀어 볼까요?", "아깝게 걸렸죠? 네트 위를 보고 밀어요."], 2: ["네트에 걸렸네요, 아래보다 앞으로 밀어 봐요.", "낮게 갔죠? 라켓면을 조금만 더 열어 봐요.", "걸렸네요, 네트 위를 보고 길게 밀어 볼까요?"] },
  long: { 1: ["살짝 길었네요, 조금만 낮게 밀어 볼까요?", "아깝게 나갔죠? 힘을 조금만 빼 봐요."], 2: ["길게 나갔네요, 라켓면을 조금 세워 볼까요?", "슬라이스가 길었네요, 낮게 깔아 보내 봐요.", "길었죠? 세게보다 부드럽게 밀어 봐요."] } };
const FIX_SV = { net: { 2: ["서브가 걸렸네요, 위로 쳐 올려 볼까요?", "네트에 걸렸죠? 더 높은 데서 쳐 봐요.", "서브가 낮았네요, 하늘로 뻗어 봐요."] }, long: { 2: ["서브가 길었네요, 토스를 조금 더 앞에요.", "길었죠? 끝까지 휘둘러 내려 봐요.", "서브가 나갔네요, 공을 조금 더 앞에서 쳐 봐요."] } };
// 같이 놓친 점이 있으면 그 점을 고칠 방법으로 (원인이라고 단정하지 않음)
const PAIR = {
  closedoff: ["반대 손이 앞에 남았죠? 뒤로 펴면 덜 열려요.", "몸이 열렸네요, 반대 팔을 뒤로 펴 볼까요?", "반대 팔이 뒤로 가면 가슴이 덜 돌아요."], floatclosed: ["몸이 열리면서 떴네요, 옆으로 버텨 봐요.", "떴죠? 옆으로 선 채로 낮게 밀어 볼까요?"], longclosed: ["길었네요, 옆으로 선 채로 밀어 볼까요?"], netkneesl: ["걸렸네요, 낮게 앉은 채로 밀어 볼까요?"],
  netknee: ["걸렸네요, 다리로 같이 올려 줘 볼까요?", "네트에 걸렸죠? 앉았다 올라오며 쳐 봐요."], netfinish: ["걸렸네요, 끝까지 휘둘러서 띄워 볼까요?", "낮게 갔죠? 스윙을 끝까지 해 봐요."], airclose: ["공에 붙어서 쳤네요, 비켜서 쳐 볼까요?", "공이 너무 가까웠죠? 공간부터 만들어 봐요."], airfar: ["멀리서 친 공이네요, 조금 더 다가가 봐요.", "공이 멀었죠? 발부터 공 옆으로 가 봐요."],
  run: ["뛰면서 쳤네요, 잠깐 멈췄다 쳐 볼까요?", "뛰어간 공은 멈추고 치면 훨씬 편해요."], leapsknee: ["먼저 앉아야 뜰 수 있어요, 앉았다 위로요.", "무릎을 굽혔다가 위로 올라가 볼까요?"], finishlow: ["낮은 공은 앉아서 끝까지 넘겨 봐요.", "공이 낮았죠? 앉은 채로 끝까지 가 봐요."] };
// 짚은 점을 고쳤을 때
const FIXED = { lift: ["이번엔 라켓을 잘 들었네요!", "네, 거기서 내려오면 돼요!"], arm: ["이번엔 팔이 제때 펴졌네요!", "네, 팔은 그렇게 미리요!"], off: ["이번엔 반대 팔도 뒤로 갔네요!", "네, 반대 팔은 그렇게요!"], closed: ["이번엔 몸이 안 열렸네요!", "네, 옆으로 잘 버텼어요!", "치고도 잘 서 있네요, 좋아요!"], float: ["이번엔 낮게 깔렸네요!", "네, 낮게는 그렇게요!"],
  close: ["이번엔 공간이 생겼네요!", "네, 거리 바로 고쳤네요!", "간격이 넉넉해졌어요.", "이제 안 붙네요, 좋아요!"], far: ["이번엔 잘 다가갔어요!", "거리 바로 맞췄네요!", "이번엔 멀지 않았어요.", "간격이 훨씬 편해졌네요.", "네, 이번 거리 좋아요."],
  turn: ["이번엔 어깨가 잘 돌았어요!", "어깨 바로 고쳤네요!", "네, 그렇게 돌리면 돼요!"], front: ["이번엔 앞에서 잘 맞혔어요!"], finish: ["이번엔 끝까지 갔네요!", "마무리 바로 좋아졌네요!", "스윙이 시원하게 길어졌어요.", "네, 그렇게 넘기면 돼요!", "이번 마무리는 좋은데요."],
  knee: ["이번엔 잘 앉아서 쳤네요!", "무릎 바로 고쳤는데요!", "네, 무릎은 그렇게요!", "자세가 한결 낮아졌어요.", "이번엔 다리로 잘 버텼어요.", "무릎이 한결 부드러워졌네요.", "이번 무릎은 좋은데요.", "봐요, 앉으니까 좋죠?"], head: ["이번엔 머리가 잘 남아 있었어요!", "네, 머리는 그렇게 두면 돼요!", "보는 게 한결 좋아졌네요.", "이번엔 끝까지 잘 봤어요."], high: ["이번엔 편한 높이에서 쳤네요!"], retlow: ["이번엔 낮게 잘 기다렸네요!"],
  toss: ["이번엔 토스 팔이 잘 올라갔어요!", "토스 팔 바로 좋아졌네요!", "네, 토스 손은 그렇게요!"], trophy: ["이번엔 팔꿈치가 잘 올라왔네요!"], tilt: ["이번엔 어깨가 잘 기울었네요!", "네, 어깨는 그렇게 기울이면 돼요!"], sknee: ["이번엔 무릎을 잘 썼네요!", "다리 쓰는 게 좋아졌어요."], leap: ["이번엔 잘 떴네요!", "네, 그렇게 올라가면 돼요!", "이번엔 다리로 잘 밀었어요!"],
  reach: ["타점이 한결 높아졌네요!"], ext: ["이번엔 팔이 쭉 펴졌네요!"], follow: ["이번엔 끝까지 잘 내려왔어요!"], net: ["이번엔 잘 넘겼어요!", "네, 그 높이면 충분해요!", "네트 위로 편하게 넘어갔네요.", "여유 있게 잘 넘어갔어요."], long: ["이번엔 잘 들어갔네요!", "길이 바로 맞췄는데요!", "네, 이 정도 길이면 좋아요.", "깊이가 딱 좋았어요."], wide: ["이번엔 안쪽으로 잘 갔어요!", "방향 바로 고쳤네요!"] };
// 이미 말한 점을 또 놓쳤을 때 한 마디
const SHORT = { lift: ["라켓을 먼저 들고요.", "라켓이 또 낮았네요.", "어깨 옆에서 출발이요!"], arm: ["팔을 먼저 펴요!", "편 채로 맞혀요.", "팔꿈치 말고 어깨로요."], off: ["반대 팔은 뒤로요!", "반대 손이 또 앞이네요."], closed: ["옆으로 버텨요!", "몸이 또 먼저 열렸네요.", "가슴은 그대로요.", "라켓만 앞으로요."], float: ["낮게 밀어요.", "또 조금 떴네요.", "공 뒤를 밀어 줘요."],
  turn: ["어깨 먼저요!", "어깨가 또 덜 돌았네요.", "옆으로 서서요!"], retlow: ["조금 더 낮게 기다려 봐요.", "기다릴 때도 무릎이요."], close: ["한 발만 비켜서요.", "또 살짝 붙었네요.", "공간 먼저 만들고요.", "반 발만 옆으로요.", "옆으로 한 뼘만요.", "팔 펼 자리를 남겨 둬요.", "조금만 떨어져 봐요."], far: ["한 걸음만 더요.", "또 조금 멀었네요.", "잔걸음 하나만 더요.", "발부터 가 볼까요?", "조금만 더 붙어 봐요.", "발로 찾아가 봐요.", "첫발을 빨리요!"], front: ["조금 더 앞에서요.", "반 박자만 빨리요."],
  finish: ["끝까지요!", "마무리가 또 짧았네요.", "어깨 위로 넘겨 줘요.", "조금 더 넘겨도 돼요.", "멈추지 말고 쭉 가요.", "라켓을 어깨에 걸쳐 봐요.", "등 뒤까지 보내 볼까요?", "라켓을 다 넘겨 봐요."], knee: ["무릎이요!", "또 조금 서 있었네요.", "살짝만 앉아서요.", "조금만 더 낮게요.", "다리로 버텨 봐요.", "앉으면서 쳐 봐요.", "무릎 한 번만 더요.", "중심을 낮춰 볼까요?", "엉덩이를 살짝 내려 봐요.", "다리로 받쳐 줘요.", "의자에 앉듯이요.", "하체부터 낮추고요."], kneelow: ["낮은 공은 무릎이에요.", "허리 말고 무릎이요.", "공 높이까지 내려가 봐요.", "앉아서 받아 볼까요?", "공 밑으로 앉아 봐요.", "눈높이를 공 쪽으로요.", "조금 더 낮게 앉아 봐요."],
  head: ["머리는 그대로요.", "고개가 또 들렸네요.", "맞는 자리를 봐요.", "시선은 남겨 둬요.", "턱은 가만히요.", "고개는 천천히 들어요.", "맞을 때까지 봐 줘요.", "눈은 그 자리에 두고요."], high: ["한 발만 뒤로요.", "내려올 때 쳐 봐요."], low: ["무릎으로 내려가요."],
  toss: ["토스 팔은 하늘로요.", "토스 팔이 또 낮았네요.", "토스 손을 더 들어 줘요.", "조금만 더 버텨 봐요."], trophy: ["팔꿈치 높이요!", "팔꿈치가 또 처졌네요."], tilt: ["어깨를 기울여 봐요.", "토스 쪽 어깨를 위로요.", "어깨가 또 평평했네요.", "하늘 보듯이요."], sknee: ["무릎부터요!", "토스랑 무릎을 같이요.", "다리가 또 아쉽네요.", "앉았다가 위로요.", "무릎을 더 깊게요."], leap: ["위로 올라가요!", "바닥을 밀어 줘요.", "발이 또 붙어 있었네요.", "같이 떠올라 봐요.", "땅을 밀어내요!", "하늘 쪽으로 올라가요."],
  reach: ["조금 더 높이요."], ext: ["팔을 끝까지요."], follow: ["끝까지 내려와 줘요."], net: ["조금 더 높게요.", "또 네트에 걸렸네요.", "위로 보내 줘요.", "아래에서 위로요.", "높이부터 챙겨요.", "조금만 더 띄워 줘요.", "여유 있게 넘겨 봐요.", "높게 보고 쳐요.", "일단 넘기는 것부터요.", "공 아래를 쳐 볼까요?", "둥글게 보내 봐요.", "낮았네요, 더 위로요.", "안전하게 높이요.", "높이를 먼저 생각해요."], long: ["또 조금 길었네요.", "감아 줘요!", "힘은 빼고요.", "회전을 조금 더요.", "조금만 짧게요.", "끝에서 감아 봐요.", "세기를 살짝 낮춰요.", "회전으로 떨어뜨려 봐요.", "조금 부드럽게요.", "길이를 줄여 볼까요?", "위로 쓸어 줘요.", "회전부터 챙겨 봐요."], wide: ["조금 더 안쪽으로요.", "가운데로 보내요.", "또 옆으로 나갔네요.", "안전하게 안쪽으로요."] };
const SHORT_SL = { net: ["앞으로 밀어 줘요.", "슬라이스가 또 걸렸네요.", "네트 위를 보고요."], long: ["조금 더 낮게요.", "슬라이스가 또 길었네요.", "라켓면을 조금 세워서요."], turn: ["돌아서는 게 먼저요.", "또 덜 돌아섰네요.", "등이 보이게요!"] };
const SHORT_SV = { net: ["위로 쳐 올려 줘요.", "서브가 또 걸렸네요.", "더 높이 뻗어 봐요."], long: ["토스를 더 앞에요.", "서브가 또 길었네요.", "끝까지 휘둘러 내려요."] };
// 좋은 샷의 작은 점 (LEAD 뒤에 이어 붙임: '좋아요, 무릎만 조금 더 쓰면 돼요.')
const TWEAK = { lift: ["라켓만 조금 더 높이 들어 봐요."], arm: ["팔만 조금 더 펴고 맞히면 돼요.", "팔만 반 박자 먼저 펴 봐요."], off: ["반대 팔만 뒤로 가면 딱이에요.", "반대 손만 살짝 뒤로 보내 봐요."], closed: ["반 박자만 더 옆으로 서 있어요.", "가슴만 조금 더 잡아 줘요."], float: ["조금만 더 낮으면 딱이에요.", "높이만 조금 더 낮게요."], turn: ["어깨만 조금 더 돌리면 돼요.", "어깨만 살짝 더 넣어 봐요."], close: ["반 발만 떨어지면 딱이에요.", "간격만 조금 더 넓게요."], far: ["반 발만 더 가면 딱이에요.", "간격만 조금 더 좁게요.", "살짝만 더 붙어도 돼요."], front: ["반 박자만 더 빨리요."], finish: ["마무리만 조금 더 가 봐요.", "피니시만 살짝 더 높게요.", "라켓만 조금 더 넘기면 돼요."],
  knee: ["무릎만 조금 더 쓰면 돼요.", "살짝만 더 낮으면 딱이에요.", "무릎만 한 뼘 더 굽혀 봐요.", "다리만 조금 더 써 볼까요?"], head: ["머리만 조금 더 남겨 봐요.", "시선만 조금 더 두고요.", "고개만 조금 천천히 들어요."], high: ["반 발만 뒤에서 쳐도 좋고요."], low: ["조금만 더 앉아 봐요."], retlow: ["기다릴 때만 조금 더 낮게요."],
  toss: ["토스 팔만 조금 더 들어 봐요.", "토스 손만 살짝 더 높게요."], trophy: ["팔꿈치만 조금 더 올려 봐요."], tilt: ["토스 쪽 어깨만 조금 더 들어요.", "기울기만 살짝 더 줘 봐요."], sknee: ["무릎만 살짝 더 깊게요.", "다리만 조금 더 쓰면 돼요."], leap: ["살짝만 더 뜨면 딱이에요.", "위로 조금만 더 올라가 봐요."], reach: ["타점만 살짝 더 높게요."], ext: ["팔만 조금 더 펴 봐요."], follow: ["끝만 조금 더 가 봐요."] };
const LEAD = ["좋아요,", "잘 쳤어요,", "좋은 샷이에요,", "지금 좋았어요,"];
// 앞 이야기와 이어 주는 말 (사실일 때만, 한 번 볼 때 한 번씩)
const LINK = { better: ["아까보다 나아졌어요.", "조금씩 좋아지고 있어요."], back: ["잘 되다가 이번엔 놓쳤네요.", "아까는 됐는데 아쉽네요."], again: ["아까 얘기한 그거예요.", "아까랑 비슷한 장면이네요."], form: ["폼은 참 좋았는데,", "자세는 괜찮았는데,", "스윙은 좋았는데,"] };
const BUT = { lift: "라켓 높이는 됐고요,", arm: "팔은 됐고요,", off: "반대 팔은 됐고요,", closed: "몸은 잘 잡았고요,", float: "높이는 됐고요,", turn: "어깨는 됐고요,", close: "거리는 됐고요,", far: "거리는 됐고요,", front: "타점은 됐고요,", finish: "마무리는 됐고요,", knee: "무릎은 됐고요,", head: "머리는 됐고요,", toss: "토스 팔은 됐고요,", trophy: "팔꿈치는 됐고요,", tilt: "기울기는 됐고요,", sknee: "다리는 됐고요,", leap: "점프는 됐고요,", reach: "높이는 됐고요,", ext: "팔은 됐고요,", follow: "끝은 됐고요," };
const SETTLE = { lift: "라켓 드는 건 이제 자리 잡았네요!", arm: "팔 펴는 때가 이제 자리 잡았네요!", off: "반대 팔은 이제 자리 잡았네요!", closed: "이제 몸이 먼저 안 열리네요!", float: "이제 슬라이스가 안 뜨네요!", turn: "어깨는 이제 자리 잡았네요!", close: "거리는 이제 자리 잡았네요!", far: "이제 거리가 자리 잡았네요!", front: "타점이 이제 자리 잡았네요!", finish: "마무리는 이제 자리 잡았네요!", knee: "무릎은 이제 걱정 없겠는데요!", head: "머리가 이제 안 흔들리네요!", toss: "토스 팔은 이제 자리 잡았네요!", trophy: "팔꿈치는 이제 자리 잡았네요!", tilt: "어깨 기울기도 자리 잡았네요!", sknee: "이제 다리를 잘 쓰네요!", leap: "이제 위로 잘 올라가네요!", reach: "이제 높은 데서 잘 치네요!", ext: "이제 팔이 잘 펴지네요!", follow: "서브 마무리도 자리 잡았네요!", net: "이제 네트는 잘 넘기네요!", long: "이제 길이가 잘 맞네요!", wide: "이제 안쪽으로 잘 가네요!" };
const END = { best: ["이번엔 {x} 제일 좋았어요.", "{x} 참 좋았어요."], up: ["{x} 갈수록 좋아졌고요."], one: ["다음엔 이거 하나만 생각해 봐요.", "하나만 기억하고 가요."], two: ["다음엔 두 가지만 생각해 봐요.", "이 두 가지만 챙겨 봐요."], none: ["고칠 게 거의 없네요, 이대로 가요!", "아주 좋아요, 이대로만 계속해요!"] };

// ---------- 이름·순서 ----------
const SV_NAME = { toss: "토스 팔", reach: "타점 높이", sknee: "무릎 굽힘", trophy: "트로피 자세", ext: "팔 펴기", follow: "마무리", tilt: "어깨 기울기", leap: "뛰어오르기" };
const SV_CUE = { toss: "토스한 손은 하늘을 가리킨 채로", reach: "가장 높은 곳에서 쭉 뻗어 치기", sknee: "무릎 굽혔다가 위로 밀어 올리기", trophy: "팔꿈치는 어깨 높이, 라켓은 등 뒤로", ext: "팔을 끝까지 펴서 맞히기", follow: "끝까지 휘둘러 내려오기", tilt: "토스 쪽 어깨는 위, 라켓 쪽 어깨는 아래", leap: "무릎 굽혔다가 공을 향해 위로" };
const BH_NAME = { close: "공과 거리 두기", far: "공에 다가가기", turn: "어깨 돌리기", knee: "무릎 굽히기", finish: "끝까지 휘두르기", head: "머리 고정", low: "낮은 공에 내려가기", high: "높은 공 피하기" };
const BH_CUE = { close: "공은 몸 앞, 팔 하나 거리", far: "잔걸음으로 공 옆까지", turn: "라켓 쪽 어깨가 턱 밑으로", knee: "공이 낮을수록 앞 무릎을 더", finish: "끝까지 휘둘러 어깨 위로", head: "맞는 자리를 끝까지 보기", low: "무릎 굽혀 공 높이까지", high: "한 발 물러서서 허리 높이로" };
const SL_NAME = { lift: "라켓 들고 시작하기", arm: "닿기 전에 팔 펴 두기", off: "반대 팔 뒤로 펴기", closed: "치고 나서 몸 안 열기", float: "낮게 깔기", turn: "옆으로 돌아서기" };
const SL_CUE = { lift: "라켓은 공보다 높은 데서 출발", arm: "내려오면서 펴고, 편 채로 맞히기", off: "라켓은 앞으로, 반대 팔은 뒤로", closed: "가슴은 옆, 라켓만 앞으로", float: "공 뒤를 앞으로 길게 밀기", turn: "등이 보일 만큼 돌아서기" };
const AIR_IDS = ["net", "long", "wide"], LANDS = [...AIR_IDS, "float", "float_ok", "in_ok"];  // LANDS = 공이 네트를 넘거나 떨어진 다음에 할 이야기
const FH_NAME = { close: "공과 거리 두기", far: "공에 다가가기", turn: "어깨 돌리기", front: "몸 앞에서 맞히기", knee: "무릎 굽히기", finish: "끝까지 휘두르기", head: "머리 고정", low: "낮은 공에 내려가기", high: "높은 공 피하기", retlow: "리턴 낮게 기다리기" };
const FH_CUE = { close: "공이 오면 먼저 한 발 비켜서기", far: "마지막 두세 걸음은 잘게", turn: "라켓보다 어깨 먼저", front: "한 박자 빨리, 몸 앞에서", knee: "공이 낮을수록 무릎을 더", finish: "라켓을 반대쪽 어깨 위까지", head: "맞는 자리를 끝까지 보기", low: "허리 말고 무릎으로 내려가기", high: "한 발 물러서서 허리 높이로", retlow: "상대가 토스하면 무릎 굽히기" };
const okOf = (id) => AIR_IDS.includes(id) ? "in_ok" : ["close", "far"].includes(id) ? "space_ok" : ["low", "high"].includes(id) ? "height_ok" : id + "_ok";
const BEST_OF = [["turn_ok", ["turn"]], ["space_ok", ["close", "far"]], ["finish_ok", ["finish"]], ["knee_ok", ["knee"]], ["head_ok", ["head"]], ["in_ok", ["net", "long", "wide"]], ["toss_ok", ["toss"]], ["trophy_ok", ["trophy"]], ["tilt_ok", ["tilt"]], ["sknee_ok", ["sknee"]], ["leap_ok", ["leap"]], ["reach_ok", ["reach"]], ["ext_ok", ["ext"]], ["follow_ok", ["follow"]], ["lift_ok", ["lift"]], ["arm_ok", ["arm"]], ["off_ok", ["off"]], ["closed_ok", ["closed"]], ["float_ok", ["float"]]];
const GOOD_NAME = { turn_ok: "어깨", retlow_ok: "기다리는 자세", space_ok: "거리", early: "빠른 준비", height_ok: "타점 높이", finish_ok: "마무리", knee_ok: "무릎", head_ok: "머리 고정", front_ok: "앞 타점", reach_ok: "타점", toss_ok: "토스 팔", trophy_ok: "트로피 자세", sknee_ok: "무릎", ext_ok: "팔 펴기", follow_ok: "마무리", tilt_ok: "어깨 기울기", leap_ok: "뛰어오르기", in_ok: "들어간 공", lift_ok: "라켓 들기", arm_ok: "팔 펴기", off_ok: "반대 팔", closed_ok: "몸 안 열기", float_ok: "낮게 깔기", spin_ok: "깎인 회전" };
const BEST_NAME = { turn_ok: "어깨 돌리기가", space_ok: "공과의 거리가", finish_ok: "마무리가", knee_ok: "무릎 쓰는 게", head_ok: "머리 고정이", in_ok: "공을 넣는 게", toss_ok: "토스 팔이", trophy_ok: "트로피 자세가", tilt_ok: "어깨 기울기가", sknee_ok: "무릎 쓰는 게", leap_ok: "뛰어오르기가", reach_ok: "타점이", ext_ok: "팔 펴기가", follow_ok: "마무리가", lift_ok: "라켓 드는 게", arm_ok: "팔 펴는 게", off_ok: "반대 팔 쓰는 게", closed_ok: "몸을 잡아 두는 게", float_ok: "낮게 깔리는 게" };
const AIR_NC = { name: { net: "네트 넘기기", long: "길이 맞추기", wide: "옆줄 안에 넣기" }, cue: { net: "네트 위로 라켓 하나 높이", long: "위로 쓸어 올려 회전 걸기", wide: "옆줄 1m 안쪽 보기" } };
// 종류마다 점의 이름과 기억할 말(cue)
const sideOf = (name, cue) => ({ name: { ...name, ...AIR_NC.name }, cue: { ...cue, ...AIR_NC.cue } });
const FH = sideOf(FH_NAME, FH_CUE), SIDE = { "포핸드": FH, "슬라이스": sideOf({ ...FH_NAME, ...SL_NAME }, { ...FH_CUE, ...SL_CUE }), "서브": sideOf(SV_NAME, SV_CUE), "백핸드": sideOf({ ...FH_NAME, ...BH_NAME }, { ...FH_CUE, ...BH_CUE }) };
SIDE["서브"].cue.long = "토스는 조금 더 앞으로"; Object.assign(SIDE["슬라이스"].cue, { net: "네트 위를 보고 앞으로 밀기", long: "라켓면을 조금 세워 낮게" });
// 끝에 말로 할 때 (화면에는 위의 cue 그대로)
const CUE_SAY = { close: "공이 오면 한 발 먼저 비켜서 보세요.", far: "마지막 두세 걸음은 잘게 밟아 보세요.", turn: "라켓보다 어깨를 먼저 돌려 보세요.", front: "한 박자 빨리, 몸 앞에서 맞혀 보세요.", knee: "공이 낮을수록 무릎을 더 굽혀 보세요.", finish: "라켓을 반대쪽 어깨 위까지 넘겨 보세요.", head: "맞는 자리를 끝까지 봐 보세요.", low: "허리 말고 무릎으로 내려가 보세요.", high: "한 발 물러서서 허리 높이에서 쳐 보세요.", retlow: "상대가 토스하면 무릎을 굽혀 보세요.",
  net: "네트 위로 라켓 하나쯤 높게 보내 보세요.", long: "위로 쓸어 올려서 회전을 걸어 보세요.", wide: "옆줄보다 조금 안쪽을 보고 쳐 보세요.", toss: "토스한 손은 하늘을 가리키고 있어 보세요.", reach: "가장 높은 곳에서 쭉 뻗어 쳐 보세요.", sknee: "무릎을 굽혔다가 위로 밀어 올려 보세요.", trophy: "팔꿈치를 어깨 높이로 들어 보세요.", ext: "팔을 끝까지 펴서 맞혀 보세요.", follow: "끝까지 휘둘러 내려와 보세요.", tilt: "토스 쪽 어깨를 위로 들어 보세요.", leap: "무릎을 굽혔다가 공 쪽으로 올라가 보세요." };
const CUE_SAY_OF = { "슬라이스": { lift: "라켓을 공보다 높은 데서 출발시켜 보세요.", arm: "공에 닿기 전에 팔을 펴 두세요.", off: "치면서 반대 팔을 뒤로 펴 보세요.", closed: "가슴은 옆에 두고 라켓만 앞으로 보내 보세요.", float: "공 뒤를 앞으로 길게 밀어 보세요.", turn: "등이 보일 만큼 돌아서 보세요.", net: "네트 위를 보고 앞으로 밀어 보세요.", long: "라켓면을 조금 세워서 낮게 보내 보세요." }, "백핸드": { close: "공은 몸 앞, 팔 하나 거리로 두세요.", far: "잔걸음으로 공 옆까지 가 보세요.", turn: "라켓 쪽 어깨를 턱 밑까지 넣어 보세요.", knee: "공이 낮을수록 앞 무릎을 더 굽혀 보세요.", finish: "끝까지 휘둘러서 어깨 위로 넘겨 보세요." }, "서브": { long: "토스를 조금 더 앞으로 올려 보세요.", net: "위로 쳐 올린다는 느낌으로 해 보세요.", wide: "서비스 박스 안쪽을 보고 쳐 보세요." } };
const cueSay = (g, id) => (CUE_SAY_OF[g] || {})[id] || CUE_SAY[id];
export const pointName = (kind, id) => SIDE[grpOf(kind)].name[id];  // 샷 골라 보기에서도 같은 이름 (reel.js)
const GOOD_ORDER = ["retlow_ok", "float_ok", "closed_ok", "off_ok", "arm_ok", "turn_ok", "lift_ok", "spin_ok", "space_ok", "front_ok", "finish_ok", "knee_ok", "head_ok", "early", "height_ok", "reach_ok", "toss_ok", "trophy_ok", "tilt_ok", "sknee_ok", "leap_ok", "ext_ok", "follow_ok", "in_ok"],
  FIX_ORDER = ["retlow", "lift", "turn", "arm", "closed", "off", "close", "far", "front", "finish", "knee", "head", "high", "low", "toss", "trophy", "tilt", "sknee", "leap", "reach", "ext", "follow", "float", "net", "long", "wide"];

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
const kneeId = (id, zone) => id === "knee" && zone === "low" ? "kneelow" : id === "arm" && zone === "late" ? "armlate" : id;
function fixText(pick, id, lv, kind, zone, must) {
  const k = kneeId(id, zone), own = isBH(kind) ? (lv > 1 ? poolOf(FIX_BH, id, lv) : []) : isServe(kind) ? poolOf(FIX_SV, id, 2) : isSliceLike(kind) ? poolOf(FIX_SL, k, lv) : [];
  const L = isSliceLike(kind) && own.length ? own : lv === 1 && !AIR_IDS.includes(id) ? poolOf(FIX, k, 1) : isServe(kind) && own.length ? own : [...own, ...poolOf(FIX, k, lv)];
  return pick("f" + (own.length ? grpOf(kind) : "") + k + Math.min(lv, 3), L, must);
}
function goodText(pick, id, lv, kind, zone) {
  if (id === "knee_ok" && zone === "low") return pick("glow", GOOD_LOW);
  if (isSliceLike(kind)) { const t = lv === 2 && pick("gts" + id, TOP_SL[id]) || pick("gs" + id, GOOD_SL[id]); if (t) return t; }
  return lv === 2 && pick("gt" + id, GOOD_TOP[id]) || isBH(kind) && pick("gb" + id, GOOD_BH[id]) || pick("g" + id, GOOD[id]);
}
// 같이 놓친 점으로 만든 설명. with = 이 말에 들어 있는 점
// 그 점이 보이는 차례: 0 = 치기 전, 1 = 맞는 순간, 2 = 친 직후, 3 = 공이 떨어질 때. 아직 안 일어난 일을 먼저 말하지 않게
const STEP = { lift: 0, closed: 2, off: 2, float: 3, turn: 0, toss: 0, trophy: 0, sknee: 0, tilt: 0, retlow: 0, head: 2, finish: 2, follow: 2, net: 3, long: 3, wide: 3 }, stepOf = (id) => STEP[id] ?? 1;
function pairOf(id, lvs, m, sl) {
  const L = (k) => lvs[k] || 0, air = AIR_IDS.includes(id);
  if ((id === "far" || id === "close") && m.run >= 1.5) return ["run"];
  if (air && L("close") > 1) return ["airclose", "close"];
  if (air && L("far") > 1) return ["airfar", "far"];
  if (sl && id === "closed" && m.cut && m.cut.off >= 0.03 && m.cut.off != null) return ["closedoff", "off"];
  if (sl && (id === "float" || id === "long") && L("closed") > 1) return [id + "closed", "closed"];
  if (sl && id === "net" && L("knee")) return ["netkneesl", "knee"];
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
      const q = S(id), again = q.told > 0, b = W(id), f = fbOf(id), pair = again ? null : pairOf(id, lvs, x.m, g === "슬라이스");
      let t = pair && pick("p" + pair[0], PAIR[pair[0]]), w = t ? pair[1] : null; if (!t) t = fixText(pick, id, lvs[id], x.kind, id === "arm" ? (x.m.cut && x.m.cut.late ? "late" : "") : x.m.kneeZone, !again);
      if (!t) return false;
      const lk = !again ? lead : !AIR_IDS.includes(id) && b.lv > lvs[id] ? "better" : b.ok >= 2 ? "back" : "again", pre = !lk ? "" : LINK[lk] ? t.length <= 25 && pick("l" + lk, LINK[lk]) : t.length <= 30 && pick("but" + lk, [BUT[lk]]);
      const ref = !again && f.ref && f.ref.say && !cited.has(f.ref.say) ? f.ref.say : ""; if (ref) cited.add(ref);  // 선수 이야기는 화면에 작은 글씨로만 (말이 길어지지 않게)
      q.told++; q.lv = lvs[id]; q.at = q.talkAt = i; if (w) s.with = w; s.talks.push({ id, text: (pre ? pre + " " : "") + t, ref, link: pre ? lk : "" }); return { w };
    };
    const lead = fx && BUT[fx] && !(first && stepOf(fx) > stepOf(first)) ? fx : first && AIR_IDS.includes(first) && list.length === 1 && oks.length >= 3 ? "form" : "", did = first && talk(first, lead);
    if (did) {
      if (fx && s.talks[0].link === fx) S(fx).fixAt = S(fx).at = i;
      const more = list.find(id => id !== first && id !== did.w && !S(id).told && major(id) && !later.some(y => y.fb.some(f => f.id === id))); if (more) talk(more, "");  // 이번에 말 안 하면 다시 나올 데가 없는 큰 점만 하나 더
    } else {
      const big = list.filter(major), small = list.find(id => need[g].includes(id));
      const settle = FIX_ORDER.find(id => S(id).ok === 4 && ids.has(okOf(id)) && W(id).seen >= 2 && W(id).told && !S(id).settled && SETTLE[id]);
      if (big.length) { for (const id of big.filter(q => i - S(q).at >= (AIR_IDS.includes(q) ? 2 : 3))) if (say(((own) => pick("s" + (own ? g : "") + kneeId(id, x.m.kneeZone), own || SHORT[kneeId(id, x.m.kneeZone)]))(({ "서브": SHORT_SV, "슬라이스": SHORT_SL }[g] || {})[id]), "r", "short", id)) { S(id).at = i; break; } }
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
          if (!(nice && say(g === "서브" && pick("nsv", NICE_SV) || g === "백핸드" && pick("nbh", NICE_BH) || g === "슬라이스" && pick("nsl", NICE_SL) || pick("nice", NICE), "g", "nice")))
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
  if (main) { const same = todo.some(t => t.g !== main.g && t.id === main.id), two = todo.find(t => t.g !== main.g && t.id !== main.id); say.push(two ? pick("etwo", END.two) : pick("eone", END.one), (many && !same ? main.g + "는 " : "") + cueSay(main.g, main.id)); home.push({ g: same ? "" : main.g, cue: SIDE[main.g].cue[main.id] }); if (two) { home.push({ g: two.g, cue: SIDE[two.g].cue[two.id] }); say.push(two.g + "는 " + cueSay(two.g, two.id)); } }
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
  const tryV = (i) => { const v = list[i]; if (!v) return; hush(); const u = new SpeechSynthesisUtterance("공 옆에 아주 잘 섰네요. 무릎만 살짝 더 굽혀 볼까요?"); u.voice = v; u.lang = v.lang; u.rate = 1.0; u.pitch = 1.04; speechSynthesis.speak(u); };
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
  let unlocked = false, warmAt = -1e9;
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
  // 지금 화면에 실제로 보이는 장면의 시각 (2026-12-31, 사용자 '공 위치가 가끔 정확하지 않음'): 재생 시각만 보면 한 장 뒤의 공·관절 자리를 그려 빠른 공은 빗나가 보였음
  let shown = null; const canFrame = "requestVideoFrameCallback" in HTMLVideoElement.prototype, onFrame = (_, md) => { shown = md.mediaTime; if (el.hidden || !v.isConnected) return; if (v.paused) draw(); v.requestVideoFrameCallback(onFrame); }; if (canFrame) v.requestVideoFrameCallback(onFrame);
  let cam = null;  // 확대: 화면 좌표의 초점(fx, fy)과 배율 z. 선수(골반)를 천천히 따라감

  // 친 공이 네트에 닿는/떨어지는 시각 (2026-12-31, 사용자 '코칭 타이밍이 안 맞음'): 전에는 공이 아직 날아가는 중(맞고 0.3초 뒤)에 '나갔죠?'라고 했음 — 떨어지는 건 1.1~2초 뒤.
  //  공기저항만 넣은 어림식(친 자리는 네트에서 12.2m로 봄), 친 공 계산과 차이 가운데 0.05초(네트)·0.08초(떨어짐)라 그만큼 더함
  const fly = (d, kmh) => (Math.exp(0.0196 * d) - 1) / (0.0196 * kmh / 3.6);
  const outAt = (x, id = null) => { const a = x.m.air; return !a ? x.tc + 0.5 : x.tc + (["net", "float", "float_ok"].includes(id || a.res) ? fly(12.2, a.kmh) + 0.05 : fly(12.2 + Math.max(0, a.over + (a.serve ? 6.4 : 11.885)), a.kmh) + 0.08); };
  // 다음 샷 이야기와 겹치지 않는 마지막 시각
  const lastAt = (x, dur, shots) => { const n = shots.find(y => y.tc > x.tc); return Math.min(dur - 0.1, x.tc + 2.3, n ? Math.max(x.tc + 0.5, Math.min(n.tc - 1.2, (n.tc + x.tc) / 2 - 0.1)) : 9e9); };
  // 마무리: 친 뒤 0.7초 안에 라켓 손이 가장 높이 간 장면 (리포트 finishH와 같음)
  const topAt = (D, x) => {
    const I = Object.fromEntries(D.kp.map((k, i) => [k, i])), p = (f, k) => { const q = D.pose[f][I[k]]; return q && q[1] != null && !(q[2] < 0.5) ? q[1] : null; }; let best = null;
    for (let f = x.contact; f < D.n && D.ts[f] <= x.tc + 0.7; f++) { const w = p(f, (D.hand || "r") + "_wr"), a = p(f, "l_sh"), b = p(f, "r_sh"); if (w != null && a != null && b != null) { const h = (a + b) / 2 - w; if (!best || h > best.h) best = { h, t: D.ts[f] }; } }
    return best ? Math.max(best.t, x.tc + 0.1) : x.tc + 0.3;
  };
  function stopsOf(D, dur, shots) {
    // 고칠 점마다 그 점이 보이는 시각. 같은 순간(0.12초 안, 같은 차례)의 이야기는 한 번만 멈춰 같이 말함
    const at = (x, f) => {
      const sf = x.m.sv && x.m.sv.f;
      return sf && sf[f] != null ? D.ts[sf[f]] : sf && f === "ext" && sf.reach != null ? D.ts[sf.reach] : f === "finish" ? topAt(D, x) : f === "lift" && x.m.cut && x.m.cut.liftF != null ? D.ts[x.m.cut.liftF] : (f === "closed" || f === "off") && x.m.cut ? D.ts[Math.min(D.n - 1, x.m.cut.closedF)] : LANDS.includes(f) && x.m.air ? Math.min(outAt(x, f), lastAt(x, dur, shots)) : f === "head" ? (x.m.headF != null ? D.ts[x.m.headF] : x.tc + 0.2) : f === "retlow" && x.m.ret ? x.tc - x.m.ret.gap - 0.35 : f === "turn" ? (x.m.turnF != null ? D.ts[x.m.turnF] : x.tc - 0.4) : x.tc;
    };
    const stops = [];
    for (const x of shots) {
      const L = saidOf(x).talks.map(q => ({ ...q, at: Math.max(0, Math.min(dur - 0.1, at(x, q.id))) })).sort((a, b) => a.at - b.at);
      x.stops = [];
      for (const q of L) { const p = x.stops[x.stops.length - 1]; if (p && q.at - p.at <= 0.12 && stepOf(p.items[0].id) === stepOf(q.id)) p.items.push(q); else x.stops.push({ x, at: q.at, items: [q], air: AIR_IDS.includes(q.id) }); }
      stops.push(...x.stops);
      // 결과 카드·한 마디가 나오는 때: 친 뒤 0.5초, 공이 어디로 갔는지 말할 거면 떨어진 다음
      const sx = saidOf(x), air = AIR_IDS.includes(x.m.air && x.m.air.res) ? x.m.air.res : !x.m.air ? null : sx.why && LANDS.includes(sx.why.id) ? sx.why.id : sx.talks.some(q => q.id === "float") ? "float" : null;
      x.end = air ? Math.max(x.tc + 0.5, Math.min(outAt(x, air), lastAt(x, dur, shots))) : x.tc + 0.5; x.out = x.m.air ? Math.max(x.tc + 0.3, Math.min(outAt(x), lastAt(x, dur, shots))) : 9e9;
      x.from = Math.min(x.tc - 1.6, x.m && x.m.ret ? x.tc - x.m.ret.gap - 2.3 : 9e9, x.stops.length ? x.stops[0].at - 0.5 : 9e9);
    }
    stops.sort((a, b) => a.at - b.at);
    return stops;
  }
  function load(newCi, seekI = null) {
    quiet(); endHold(false); ci = newCi; ended = false; prevRel = -1; fired = new Set(); phaseKey = "";
    const c = clip(ci), D = c.D, t0 = D.t0 || 0, dur = D.ts[D.n - 1] + 1 / D.fps;
    const shots = all.filter(x => x.ci === ci).map(x => ({ ...x, k: all.indexOf(x), tc: D.ts[x.contact],
      ha: x.hold ? D.ts[x.hold[0]] : null }));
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
    // 안드로이드는 빈칸이면 음성 엔진이 준비되지 않은 채 끝나서 첫 말이 1초 늦음(갤럭시 S23+ 2026-12-31) → 소리 0으로 짧은 말을 하고, 한동안 쉬었으면 다시
    const droid = /Android/i.test(navigator.userAgent);
    if (P.voice && "speechSynthesis" in window && (!unlocked || droid && performance.now() - warmAt > 60000 && !speechSynthesis.speaking)) {
      unlocked = true; warmAt = performance.now(); const u = new SpeechSynthesisUtterance(droid ? "네" : " "), k = pickVoice(); if (droid && k) { u.voice = k; u.lang = k.lang; } u.volume = 0; speechSynthesis.speak(u);
    }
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
  const WHERE = { lift: "라켓을 든 순간", closed: "친 직후", off: "친 직후", float: "친 공", net: "친 공", long: "친 공", wide: "친 공", turn: "어깨가 가장 많이 돈 순간", finish: "마무리", follow: "마무리", head: "친 직후", retlow: "리턴 기다리는 자세", toss: "토스", trophy: "트로피 자세", sknee: "무릎 굽히는 순간", tilt: "트로피 자세" };
  function startHold(q) {
    const x = q.x, G = SIDE[grpOf(x.kind)], me = hold = { x, ids: new Set(q.items.map(p => p.id)), timer: 0 };
    fired.add(q); q.items.forEach(p => heard.add(grpOf(x.kind) + p.id)); prevRel = q.at; v.pause(); if (!q.air) v.currentTime = C.t0 + q.at + 0.4 / C.D.fps;  // 장면 가운데로: 시작 시각에 딱 맞추면 앞 장면이 나오는 영상이 있음
    const where = WHERE[q.items[0].id] || "공 맞는 순간", texts = q.items.map(p => p.text);
    cue(`<span>${esc(where)}</span><b>${esc(q.items.map(p => G.name[p.id]).join(" · "))}</b>`);  // 영상 위는 짧게(팔 선·공이 가리지 않게), 문장은 아래 카드
    card(`${esc(x.kind)} · ${esc(where)}`, "", q.items.map(p => `<span class="ln r">! ${esc(p.text)}</span>` + (p.ref ? `<span class="ln ref">${esc(p.ref)}</span>` : "")).join("") + (tapTip ? "" : `<span class="ln ref">화면을 누르면 바로 넘어가요</span>`), "c-r"); tapTip = true;
    $("cBig").hidden = true; $("cPlay").textContent = "❚❚";
    const next = () => { if (hold === me) me.timer = setTimeout(() => { if (hold === me) endHold(true); }, 300); };
    if (q.air) draw();  // 장면을 안 옮겨서 다시 그려 줘야 궤적·결과가 보임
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
  // 보이는 장면의 번호: 그 시각에 가장 가까운 장면. 방금 옮겨서 아직 새 장면이 안 나왔으면 재생 시각으로
  const seenAt = (rel) => {
    if (!canFrame || shown == null || Math.abs(shown - C.t0 - rel) > 0.06) return frameAt(rel);
    const q = shown - C.t0, k = frameAt(q), ts = C.D.ts; return k + 1 < ts.length && ts[k + 1] - q < q - ts[k] ? k + 1 : k;
  };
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
    const f0 = seenAt(rel), hipL = pt(f0, "l_hip"), hipR = pt(f0, "r_hip");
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
      const near = C.stops.some(q => !q.air && !fired.has(q) && q.at > rel && rel >= q.at - 0.35), slow = x && rel >= x.tc - 0.4 && rel <= x.tc + 0.35, hit = x && x.ball && rel >= x.tc - 0.02 && rel <= x.tc + 0.05;  // 맞는 순간은 더 천천히(공과 동그라미가 눈에 들어오게)
      const want = Math.min(hit ? 0.2 : near ? 0.3 : slow ? 0.5 : 1, talk ? talk.rate : 1); if (v.playbackRate !== want) v.playbackRate = want;
    }
    airBadge(x && rel >= x.tc + 0.1 && !(hold && !AIR_IDS.some(k => hold.ids.has(k))) ? x : null, !!x && (rel >= x.out - 0.02 || !!hold));  // 다른 점을 짚으려고 멈춘 동안은 다리 등을 가리지 않게 숨김
    if (!x) { if (phaseKey !== "none") { phaseKey = "none"; cue(""); } return; }
    if (x.tc >= skipTo) reached = Math.max(reached, x.k);
    const s = saidOf(x), inHold = (id) => !!hold && hold.ids.has(id);
    const vs = verdictSp(x);
    const holdA = x.ha != null ? x.ha - 0.05 : x.tc - 0.55;  // '공 맞는 순간' 카드는 정말 맞을 때부터 (2026-12-31: 준비 자세가 끝나면 바로 떠서 맞기 약 0.5초 전에 나왔음)
    let phase = rel < Math.min(holdA, x.tc - 0.1) ? "cue" : rel < x.tc - 0.01 ? "set" : rel < Math.max(x.end, P.slow && x.stops.length ? x.stops[x.stops.length - 1].at + 0.02 : 0) ? "hit" : "res";
    // 서브 리턴 (2026-12-21): 상대가 서브하는 순간(타구음) −0.1~+0.4초 = 스플릿 스텝 큐. 스플릿 스텝은 판정하지 않음(리포트 retInfo 설명)
    const hsR = x.m && x.m.ret ? x.tc - x.m.ret.gap : null;
    if (hsR != null && phase === "cue") phase = rel < hsR - 0.1 ? "ret" : rel <= hsR + 0.4 ? "split" : "cue";
    // 어깨 돌리기를 보는 샷이면 잰 순간(turnF) ±0.2초만 어깨 선·카드 (2026-12-21: '준비 자세' 구간 전체에 그리면 서브 직후 장면에도 그려졌음)
    const seesTurn = s.bad.includes("turn") || s.ok.includes("turn"), tT = x.m && x.m.turnF != null ? C.D.ts[x.m.turnF] : null;
    if (seesTurn && tT != null) { if (rel >= tT - 0.03 && rel <= tT + 0.25 && phase !== "hit" && phase !== "res") phase = "turn"; else if (phase === "cue" && rel > tT) phase = "set"; }  // 잰 순간이 지나면 큐를 다시 띄우지 않게
    // 그리기
    const f = seenAt(rel);
    if (hold ? inHold("turn") : phase === "turn") {  // 어깨 회전: 잰 순간의 두 어깨 선 + 돈 각도(추정)
      const a = pt(f, "l_sh"), b = pt(f, "r_sh");
      if (a && b) { const col = COL[s.ok.includes("turn") ? "g" : "r"]; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(...X(a)); ctx.lineTo(...X(b)); ctx.stroke(); label(X(b), x.m.turn != null ? `어깨 약 ${turnDeg(x.m.turn)}° 돎` : "어깨", col); }
    }
    if ((phase === "hit" || phase === "res") && f >= x.contact && rel <= x.tc + 0.25 && x.ball && !(hold && ![...hold.ids].some(k => stepOf(k) === 1))) {  // 맞은 장면부터 잠깐만: 전에는 맞기 전부터 0.9초 뒤까지 그려서 공 없는 자리에 떠 있었음
      const col = COL[vs ? vs.c : "n"], B = X(x.ball), r = Math.max(9, 0.035 * C.Hp * sc * Z.z);
      ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.beginPath(); ctx.arc(B[0], B[1], r, 0, 7); ctx.stroke();
      if (x.cx != null && !x.m.spHold && x.m.spJ !== "mid") {
        const Cx = X([x.cx, 0])[0], half = 0.25 * C.Hp * sc * Z.z;
        ctx.setLineDash([6, 5]); ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff";
        ctx.beginPath(); ctx.moveTo(Cx, B[1] - half); ctx.lineTo(Cx, B[1] + half); ctx.stroke(); ctx.setLineDash([]);
        ctx.lineWidth = 3; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(Cx, B[1]); ctx.lineTo(B[0] + (B[0] > Cx ? -r : r), B[1]); ctx.stroke();
        label([(Cx + B[0]) / 2, hold && B[1] < 150 ? B[1] + r + 40 : B[1] - 14], distTxt(x.m.sp), col);  // 높은 공은 위쪽 안내 상자에 가리지 않게 아래에
      }
    }
    if (x.m.air && x.m.air.path && !(hold && !AIR_IDS.some(inHold)) && rel >= x.tc) {  // 친 공이 날아간 자리: 지금 프레임까지
      const q = x.m.air.path.filter(p => p[0] <= f), col = COL[AIR_IDS.includes(x.m.air.res) ? "r" : x.m.air.res ? "g" : "n"], end = rel <= Math.max(C.D.ts[x.m.air.path[x.m.air.path.length - 1][0]] + 0.8, x.out + 0.3);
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
    if (hold && !isServe(x.kind)) for (const fid of ["arm", "closed", "off", "lift"]) if (inHold(fid)) {  // 슬라이스: 맞을 때 팔, 친 뒤 두 어깨, 라켓 든 손과 어깨 높이
      const h0 = C.D.hand || "r", h = fid === "off" ? (h0 === "l" ? "r" : "l") : h0, q = (fid === "closed" ? ["l_sh", "r_sh"] : [h + "_sh", h + "_el", h + "_wr"]).map(k => pt(f, k));
      if (fid === "lift") { const l = pt(f, "l_sh"), r = pt(f, "r_sh"); if (l && r) { const y = X([0, (l[1] + r[1]) / 2])[1], cx = X([(l[0] + r[0]) / 2, 0])[0]; ctx.setLineDash([8, 6]); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.moveTo(cx - 90, y); ctx.lineTo(cx + 90, y); ctx.stroke(); ctx.setLineDash([]); label([cx + 90, y], "어깨 높이", "#fff"); } }
      if (q.every(Boolean)) { ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.strokeStyle = COL.r; ctx.beginPath(); ctx.moveTo(...X(q[0])); q.slice(1).forEach(p => ctx.lineTo(...X(p))); ctx.stroke(); if (fid !== "arm") label([X(q[q.length - 1])[0], X(q[q.length - 1])[1] + 26], { lift: "라켓 손", off: "반대 팔" }[fid] || "어깨", COL.r); }  // 팔은 거리 글자와 겹쳐서 선만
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
      card(`${kindTxt}${x.score == null ? "" : ` · <span class="sc-${x.cls}">${x.score}점</span>`}`, "", (x.m.air ? `<span class="ln n">${esc(rel >= x.out - 0.02 ? x.m.air.txt : [`시속 ${x.m.air.kmh}km`, x.m.air.spin].filter(Boolean).join(" · "))}</span>` : "") + lines(s, x), "c-" + (s.talks.length || s.tone === "r" || s.rest.length > 1 ? "r" : s.good ? "g" : "n"));
      logShot(x, s); if (x.tc < skipTo) return;
      // 멈춰서 이미 설명한 샷은 다시 말하지 않음. '느리게'가 꺼져 있으면(안 멈춤) 여기서 첫 고칠 점을 말함
      if (!P.slow && s.talks.length) speak([s.talks[0].text], rel, true); else if (s.line) speak([s.line], rel, s.tone === "r");
    }
  }
  // 친 공 표시 (2026-12-24, 사용자 '코칭 영상에도 구질·속도 표현'): 영상 왼쪽 아래에 속도 크게 + 도는 공 그림(탑스핀 = 날아가는 쪽으로, 슬라이스 = 반대로) + 구질·결과. 음성은 숫자를 말하지 않음
  function airBadge(x, landed = false) {  // 결과(네트·아웃·들어감)는 공이 떨어진 다음에
    const c = $("cAir"), a = x && x.m.air, k = a ? `${ci}:${x.i}:${landed}` : "";
    if (c.dataset.k === k) return;
    c.dataset.k = k; c.hidden = !a; if (!a) return;
    const p = a.path, left = p && p.length > 1 && p[p.length - 1][1] < p[0][1], turn = a.spin === "탑스핀" ? !left : a.spin === "슬라이스" ? left : null;  // true = 시계 방향
    const res = a.res && landed ? a.txt.split(" · ").pop() : "";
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
