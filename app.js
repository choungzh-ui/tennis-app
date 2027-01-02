// 폰 앱 화면. 분석은 pipeline.js, 랠리 찾기는 rally.js. 측정 계산은 여기서 하지 않는다.
import { retryGpu, analyze, reportHTML, combinedHTML, slim, ruleId, openVideo, segment, urlSource, compareWithPC, quickView, people, learn, scoreOf, nearer, viewOf, DUO } from "./pipeline.js?v=5f4d99a2";
import { findRallies, clock } from "./rally.js?v=5f4d99a2";
import { findByVideo, combine, ruleOf } from "./rally_vision.js?v=5f4d99a2";
import { openCoach } from "./coach.js?v=5f4d99a2";
import { openReel } from "./reel.js?v=5f4d99a2";
import { stamp } from "./growth.js?v=5f4d99a2";
import { keepFiles, kept, keptNow, cantRead, readMsg, isReadErr, fileId, openDB as lastDB, saveVideo, loadVideos, hasVideo, holdVideos, videoInfo, clearVideos, adoptVideos } from "./keep.js?v=5f4d99a2";
import { reportSummary, renderSession, openShare, renderHistory, makeEntry, saveEntry, prevEntry, videoDate, curTasks, renderHomeTasks, fillClipKeys, levelInfo, applyRoadmap, TASKS, labelStats, labelCSV, loadHistory, saveDrills, airOld, offPlayer } from "./results.js?v=5f4d99a2";

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const esc = (x) => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- 설정 (이 폰 localStorage) ----------
const SET_KEY = "tennis-app-settings";
let settings = { hand: "r", delegate: "GPU" };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SET_KEY) || "{}")); } catch (e) {}
renderHomeTasks();
function bindSettings() {
  for (const k of ["hand", "delegate"]) {
    document.querySelectorAll(`input[name=${k}]`).forEach(r => {
      r.checked = r.value === settings[k];
      r.onchange = () => { settings[k] = r.value; localStorage.setItem(SET_KEY, JSON.stringify(settings)); $("setSaved").textContent = "저장했어요."; };
    });
  }
  // 구력·키 (2026-12-20): 구력 → 실력 단계별 코칭 순서, 키 → 거리 cm 표시(채점은 그대로)
  const lvTxt = () => { const L = levelInfo(settings); $("setLevel").textContent = L ? `${L.months != null ? `구력 ${L.months}개월 · ` : ""}${L.level.name} 단계${L.picked ? "(직접 고름)" : ""} · ${L.level.desc}` : "구력을 넣거나 단계를 고르면 실력에 맞춰 고칠 것을 하나씩 차례대로 정해 드려요."; };
  $("setLv").value = Number.isInteger(settings.level) ? String(settings.level) : "";
  $("setLv").onchange = () => {
    settings.level = $("setLv").value === "" ? null : +$("setLv").value; localStorage.setItem(SET_KEY, JSON.stringify(settings)); lvTxt();
    const nx = levelInfo(settings) ? applyRoadmap() : null;
    $("setSaved").textContent = nx ? `저장했어요. 지금 과제: ${TASKS[nx].label}` : "저장했어요.";
  };
  $("setStart").value = settings.start || ""; $("setStart").max = videoDate("", Date.now()).slice(0, 7); lvTxt();
  $("setStart").onchange = () => {
    settings.start = $("setStart").value || null; localStorage.setItem(SET_KEY, JSON.stringify(settings)); lvTxt();
    const nx = settings.start ? applyRoadmap() : null;
    $("setSaved").textContent = nx ? `저장했어요. 지금 과제: ${TASKS[nx].label}` : "저장했어요.";
  };
  $("setHeight").value = settings.heightCm || "";
  $("setHeight").oninput = () => { const v = +$("setHeight").value; settings.heightCm = v >= 120 && v <= 220 ? v : null; localStorage.setItem(SET_KEY, JSON.stringify(settings)); $("setSaved").textContent = settings.heightCm ? "저장했어요." : "120~220 사이로 넣어 주세요."; };
  $("setName").value = settings.name || "";
  $("setName").oninput = () => { settings.name = $("setName").value.trim().slice(0, 12); localStorage.setItem(SET_KEY, JSON.stringify(settings)); $("setSaved").textContent = "저장했어요."; };
  const fixKeys = () => Object.keys(localStorage).filter(k => k.startsWith("tennis-fix-"));
  const show = () => { const n = fixKeys().length; $("fixInfo").textContent = n ? `영상 ${n}개에 고친 내용(공 위치·샷 종류 등)이 저장돼 있어요.` : "저장된 고친 내용이 없어요."; $("clearFix").disabled = !n; };
  $("clearFix").onclick = () => { if (confirm("고친 내용을 모두 지울까요? 되돌릴 수 없어요.")) { fixKeys().forEach(k => localStorage.removeItem(k)); show(); } };
  show();
  $("speedInfo").textContent = speedText();
  const vi = videoInfo(); $("vidInfo").textContent = vi.n ? `분석한 영상 ${vi.n}개(${vi.bytes >= 1e9 ? (vi.bytes / 1e9).toFixed(1) + "GB" : Math.max(1, Math.round(vi.bytes / 1e6)) + "MB"})를 앱에 남겨 뒀어요. 8GB가 넘으면 오래 안 본 것부터 지워요.` : "남겨 둔 영상이 없어요."; $("vidClear").hidden = !vi.n;
  $("vidClear").onclick = async () => { if (!confirm("앱에 남겨 둔 영상을 지울까요? 갤러리의 원본과 점수·기록은 그대로예요.")) return; if (!busy) { items = []; $("results").hidden = true; holdVideos([]); } await clearVideos(); bindSettings(); showLast(); };
  const ls = labelStats(), pctTxt = (a) => a.n ? `${a.ok}/${a.n}구 맞음 (${Math.round(100 * a.ok / a.n)}%)` : "아직 없음";
  $("labInfo").textContent = `샷 종류 ${pctTxt(ls.kind)} · 공과 몸 사이 거리 ${pctTxt(ls.sp)} · 친 공 결과 ${pctTxt(ls.air)}`;
  $("labCsv").disabled = !(ls.kind.n + ls.el.n + ls.sp.n + ls.air.all); $("labCsv").onclick = labelCSV;
}

// ---------- 탭 ----------
function tab(name) {
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  for (const t of ["home", "hist", "guide", "set"]) $("tab-" + t).hidden = t !== name;
  if (name === "set") bindSettings();
  if (name === "hist") showHistory();
  window.scrollTo(0, 0);
}
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => tab(b.dataset.tab));
$("toGuide").onclick = () => tab("guide");

// ---------- 첫 실행 안내 (2026-12-20, 친구에게 공유할 때) ----------
// 저장된 설정도 기록도 없는 처음 사용자에게 한 번: 손·시작한 달·키·찍는 법. 건너뛰어도 기본값(오른손)으로 시작, 설정에서 바꿈.
// 홈 카드 줄이기: '이렇게 찍으면' 카드는 첫 분석 전까지만(그 뒤에는 사용법 탭에 그대로 있음).
const ONB_KEY = "tennis-onboarded";
const hasHistory = () => { try { return JSON.parse(localStorage.getItem("tennis-history") || "[]").length > 0; } catch (e) { return false; } };
function homeCards() { $("first").hidden = hasHistory(); }
function welcome() {
  if (localStorage.getItem(ONB_KEY) || localStorage.getItem(SET_KEY) || hasHistory() || Q.get("src") || Q.get("match")) return;
  const w = $("welcome"); w.hidden = false; document.body.style.overflow = "hidden";
  $("wStart").max = videoDate("", Date.now()).slice(0, 7);
  $("wStart").onchange = () => { const L = levelInfo({ start: $("wStart").value || null }); $("wLevel").textContent = L ? `구력 ${L.months}개월 · ${L.level.name} 단계부터 시작해요.` : "넣으면 실력에 맞춰 고칠 것을 하나씩 차례대로 정해 드려요. 몰라도 괜찮아요."; };
  const close = (save) => {
    if (save) {
      const h = +$("wHeight").value; if (h && !(h >= 120 && h <= 220) && !$("wHeight").reportValidity()) return;  // 범위를 벗어난 키를 말없이 버리지 않게
      settings.hand = (document.querySelector("input[name=wHand]:checked") || {}).value || "r";
      settings.start = $("wStart").value || null; settings.heightCm = h >= 120 && h <= 220 ? h : null;
      localStorage.setItem(SET_KEY, JSON.stringify(settings));
      if (settings.start) applyRoadmap();
      renderHomeTasks();
    }
    localStorage.setItem(ONB_KEY, "1"); w.hidden = true; document.body.style.overflow = ""; installUI();
  };
  $("wGo").onclick = () => close(true); $("wSkip").onclick = () => close(false);
}
homeCards(); welcome();

// ---------- 영상 고르기 ----------
const mode = () => document.querySelector("input[name=mode]:checked").value;
let picked = [], pickRun = 0;
// 안드로이드 (2026-12-24): 웹페이지가 갤러리 앱을 콕 집어 열 수는 없음. 고르는 창은 브라우저마다 달라서 형식 값을 바꿔 두 번 고쳤지만 사용자 폰에서는 카메라만 나왔음.
//  → '영상 고르기' = 영상 형식 하나만(크롬은 폰 영상 목록이 바로 열림), 파일 앱은 아래 링크(file2). 갤러리 앱은 갤러리 쪽에서 공유 → 테니스 코치(sw.js·takeShared). 영상이 아닌 파일은 고른 뒤에 거름.
//  공유로 고르는 법을 화면에 적어 뒀던 것은 뺌 (2026-12-25, 사용자 '굳이 설명 안 해도 될 것 같아'). 기능은 그대로
const ANDROID = /Android/i.test(navigator.userAgent);
{ // 맨 아래 버전 옆에 브라우저 이름 (폰 화면 캡처만 보고도 어느 브라우저 문제인지 알 수 있게)
  const u = navigator.userAgent, m = /SamsungBrowser\/(\d+)/.exec(u), e = /Edg\w*\/(\d+)/.exec(u), f = /Firefox\/(\d+)/.exec(u), c = /(?:Chrome|CriOS)\/(\d+)/.exec(u), s = /Version\/([\d.]+).*Safari/.exec(u);
  $("env").textContent = m ? ` · 삼성 인터넷 ${m[1]}` : e ? ` · Edge ${e[1]}` : f ? ` · Firefox ${f[1]}` : c ? ` · Chrome ${c[1]}` : s ? ` · Safari ${s[1]}` : "";
}
const pickHint = () => mode() === "match" ? "경기 전체 영상 하나를 고르세요 (소리가 없어도 돼요, 대신 더 오래 걸려요)" : ANDROID ? "폰에 있는 영상에서 고르세요 (여러 개 가능)" : "갤러리에서 고르세요 (여러 개 가능)";
if (ANDROID) {
  $("file").accept = "video/*"; $("recent").hidden = false;
}
$("fileInfo").textContent = pickHint();
document.querySelectorAll("input[name=mode]").forEach(r => r.onchange = () => {
  document.querySelectorAll(".mode").forEach(m => m.classList.toggle("on", m.contains(document.querySelector("input[name=mode]:checked"))));
  $("file").multiple = $("file2").multiple = mode() === "clips";
  $("go").textContent = mode() === "clips" ? "분석 시작" : "랠리 찾기";
  $("fileInfo").textContent = pickHint(); pickRun++; stopAngle(); $("angle").hidden = $("dupe").hidden = true;
  picked = []; $("file").value = $("file2").value = ""; $("dropTxt").textContent = "영상 고르기"; $("go").disabled = true;
});
$("file").onchange = $("file2").onchange = (ev) => pickFiles([...ev.target.files], ev.target);
async function pickFiles(all, input) {
  const vids = all.filter(f => !f.type || f.type.startsWith("video/") || /\.(mp4|mov|m4v)$/i.test(f.name));  // 안드로이드에서는 사진·문서도 보임
  if (!all.length) return;  // 고르지 않고 닫음: 앞에서 고른 것 그대로
  if (vids.length < all.length) toast(vids.length ? `영상이 아닌 파일 ${all.length - vids.length}개는 뺐어요.` : "영상만 분석할 수 있어요. 영상을 골라 주세요.");
  if (!vids.length) { if (input) input.value = ""; return; }
  const my = ++pickRun, got = await sameNames(mode() === "match" ? vids.slice(0, 1) : vids);
  if (my !== pickRun) return;
  picked = got;
  const mb = picked.reduce((a, f) => a + f.size, 0) / 1e6;
  $("dropTxt").textContent = picked.length ? (picked.length === 1 ? picked[0].name : `영상 ${picked.length}개`) : "영상 고르기";
  $("fileInfo").textContent = picked.length ? `${mb >= 1000 ? (mb / 1000).toFixed(1) + "GB" : mb.toFixed(0) + "MB"} · 다시 누르면 바꿀 수 있어요` : "";
  $("go").disabled = !picked.length || busy;  // 분석하는 동안 다음 영상을 골라 둘 수는 있지만 시작은 끝난 뒤에
  $("angle").hidden = true; $("dupe").hidden = true;
  if (picked.length) checkDupe(picked, mode());
  keepFiles(picked, [...items.map(x => x.vfile), match && match.file, found && found.file, ...(busy ? working : [])].filter(Boolean));  // 분석 도중 폰이 읽기 권한을 거둬도 되게 임시 사본 (keep.js)
  for (const f of picked) cantRead(f).then(bad => { if (bad && picked.includes(f) && !busy) { $("fileInfo").textContent = "이 영상을 읽지 못했어요. 다시 골라 주세요."; toast(readMsg(f)); } });
  if (picked.length && mode() === "clips" && !busy) checkAngle(picked[0], $("angle"));
}
// 분석하는 동안 다른 분석을 시작하거나 지난 결과를 열면 두 결과가 섞여 엉뚱한 기록에 저장됐음 (2026-12-26) → 막고 알림
const waitBusy = () => { if (busy) toast("지금 분석 중이에요. 끝나거나 '멈추기'를 누른 뒤에 열 수 있어요."); return busy; };
$("go").onclick = () => { if (!picked.length || waitBusy()) return; stopAngle(); mode() === "clips" ? runClips(picked) : findMatch(picked[0]); };

// 같은 영상도 고르는 창에 따라 이름이 다르게 올 수 있음(추정) → 분석한 적 있는 영상과 크기가 바이트까지 같으면 그때 이름으로 바꿔 같은 영상으로 봄 (2026-12-24)
async function sameNames(files) {
  try {
    const db = await lastDB(), keys = await new Promise((ok, no) => { const r = db.transaction("clips").objectStore("clips").getAllKeys(); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
    const ids = keys.map(k => String(k).slice(2).split("|")), names = new Set(ids.map(q => q[0] + "|" + q[1])), bySize = new Map(ids.map(q => [+q[1], q[0]]));
    return files.map(f => f.size < 1e5 || names.has(fileId(f)) || !bySize.has(f.size) ? f : new File([f], bySize.get(f.size), { type: f.type, lastModified: f.lastModified }));
  } catch (e) { console.warn("같은 영상 확인 실패", e); return files; }
}

// ---------- 이미 분석한 영상 (2026-12-20, 사용자 요청 '같은 파일이면 다시 분석하지 말고 결과를 보여 줘') ----------
// 같은 파일 = 파일 이름 + 크기. 영상(랠리)마다 결과를 IndexedDB `clips`에 저장하고, 분석할 때 저장된 것은 건너뜀.
let dupeRun = 0;
async function checkDupe(files, md) {
  const my = ++dupeRun, el = $("dupe");
  try {
    if (md === "clips") {
      const hit = (await Promise.all(files.map(f => libGet("clips", clipKey(f))))).filter(Boolean);
      if (my !== dupeRun || !hit.length) return;
      const hand = hit.some(h => !sameHand(h));  // 설정에서 손을 바꾸기 전에 분석한 결과
      const duo = hit.some(duoOld); if ((hand || duo) && hit.length < files.length) return;  // 분석을 시작하면 손이 다른 것도 새로 분석함
      const d = new Date(Math.max(...hit.map(h => h.savedAt || 0))), off = hit.some(h => offPlayer(h.D)), stale = hand || off || duo || hit.some(h => h.D && airOld(h.D));  // 공 속도·구질이 없거나 선수가 아닌 곳을 따라간 옛 결과
      if (hit.length === files.length) {
        el.innerHTML = `<b>이미 분석한 영상이에요</b><span>${d.getMonth() + 1}/${d.getDate()}에 분석했어요. ${hand ? `그때는 ${settings.hand === "l" ? "오른손잡이" : "왼손잡이"}로 분석했어요. 지금 설정(${settings.hand === "l" ? "왼손잡이" : "오른손잡이"})으로 다시 분석해 주세요.` : off ? "그때는 선수가 아닌 곳을 따라간 장면이 있었어요. 다시 분석하면 고쳐져요." : duo ? "복식에서 나를 더 잘 찾게 고쳤어요. 다시 분석하면 빠졌던 샷이 나올 수 있어요." : stale ? "그때는 공 속도와 구질이 안 나왔어요. 다시 분석하면 볼 수 있어요." : "다시 분석하지 않고 그 결과를 바로 보여 드려요."}</span>
          <div class="row" style="margin-top:8px"><button class="btn${stale ? "" : " pri"} sm" id="dupeOpen">${stale ? "지난 결과 보기" : "결과 보기"}</button><button class="btn${stale ? " pri" : ""} sm" id="dupeRedo">${stale ? "다시 분석" : "그래도 다시 분석"}</button></div>`;
        $("dupeOpen").onclick = () => { if (waitBusy()) return; el.hidden = true; runClips(files, false, true); };
        $("dupeRedo").onclick = () => { if (waitBusy()) return; el.hidden = true; runClips(files, true); };
      } else el.innerHTML = `<b>${hit.length}개는 이미 분석한 영상이에요</b><span>분석 시작을 누르면 나머지 ${files.length - hit.length}개만 분석하고, 결과는 함께 보여 드려요.</span>`;
    } else {
      const f = files[0], ss = (await libAll("sessions")).filter(s => (s.kind === "match" || /^r:/.test((s.clipKeys || [])[0] || "")) && s.fid === fileId(f)).sort((a, b) => b.savedAt - a.savedAt);
      if (my !== dupeRun || !ss.length) return;
      const was = (await Promise.all(ss[0].clipKeys.map(k => libGet("clips", k)))).filter(h => h && h.D), off = was.some(h => offPlayer(h.D)), old = off || was.some(h => airOld(h.D)); if (my !== dupeRun) return;
      el.innerHTML = `<b>이미 분석한 경기 영상이에요</b><span>랠리 ${ss[0].clipKeys.length}개 결과가 있어요. '랠리 찾기'를 누르면 랠리를 다시 고를 수 있고, ${was.some(duoOld) ? "복식에서 나를 더 잘 찾게 고쳐서 새로 분석해요." : "이미 분석한 랠리는 건너뛰어요."}</span>
        <div class="row" style="margin-top:8px"><button class="btn pri sm" id="dupeOpen">지난 결과 보기</button></div>${old ? `<label class="check" style="margin:10px 0 0;font-weight:400"><input type="checkbox" id="redoAll"><span>이미 분석한 랠리도 다시 분석하기 (${off ? "선수가 아닌 곳을 비추던 장면이 고쳐져요" : "공 속도와 구질이 나와요"})</span></label>` : ""}`;
      $("dupeOpen").onclick = () => { if (waitBusy()) return; el.hidden = true; openStored(ss[0], keptNow(f)); swapKept(f); };
    }
    el.hidden = false;
  } catch (e) { console.warn("이미 분석한 영상 확인 실패", e); }
}

// ---------- 복식: 누가 나인지 고르기 (2026-12-31, 사용자 '나만 선택해서 평가하려면', who.js) ----------
// 분석 전에 몇 장면만 보고 두 사람이 있으면 한 번 물어봄. 한 사람이면 묻지 않고 예전과 똑같이 분석.
// 고른 사람은 영상마다 저장(IndexedDB clips 'w:영상')하고, 같은 날 다른 영상에서는 앞에서 고른 사람을 먼저 맞춰 봄(확실할 때만).
const whoMem = new Map(), whoStem = (n) => n.replace(/\.[^.]+$/, "").replace(/_(랠리(모음|\d+).*|저장.*)$/, "");
const duoOld = (h) => !!(h.D && h.D.who && h.D.who.e !== DUO);  // 놓친 샷이 있던 옛 복식 결과 → 새로 분석
const sameWho = (h, w) => ((h.D && h.D.who || {}).id || null) === ((w || {}).id || null) && !duoOld(h);
const whoGet = async (f) => { const id = fileId(f); if (whoMem.has(id)) return whoMem.get(id); const r = await libGet("clips", "w:" + id).catch(() => null); if (!r || r.who && r.who.v !== 2) return undefined; whoMem.set(id, r.who); return r.who; };  // v 2: 그 전에는 도중에 들어온 사람을 고르면 다른 사람을 나로 배웠음(2026-12-31) → 다시 물어봄
const whoPut = (f, who) => { whoMem.set(fileId(f), who); libPut("clips", "w:" + fileId(f), { who, savedAt: Date.now() }).catch(e => console.warn(e)); return who; };
const whoAgain = new Set();  // 다시 고르는 영상은 다른 장면들을 봄
const whoForget = (f) => { whoAgain.add(fileId(f)); whoMem.delete(fileId(f)); whoLone.delete(fileId(f)); return libDel("clips", ["w:" + fileId(f)]).catch(() => {}); };
// 앞에서 고른 사람이 이 영상에도 있나: 두 사람이 같이 나온 장면의 85% 이상에서 한 명만 뚜렷이 나일 때
function matchWho(who, C, min = 3) {
  const G = pairsOf(C); let ok = 0;
  for (const L of G) { const s = L.map(p => scoreOf(who.M, p.f)).sort((a, b) => b - a); if (s[0] > 0.15 && s[1] < -0.15) ok++; }
  return G.length >= min && ok >= 0.85 * G.length;
}
const pairsOf = (C) => { const m = new Map(); C.S.forEach(p => p.f && m.set(p.g, [...(m.get(p.g) || []), p])); return [...m.values()].filter(L => L.length > 1); };
const whoLone = new Map();  // 혼자 나온 영상에서 본 옷 색 (앞뒤 영상에서 나를 고르면 다시 견주어 봄)
// → null(단식) 또는 { id, M, pic, day }. ask = false면 물어보지 않고 undefined
async function whoFor(f, V, { ask = true, prior = [], alive = () => true } = {}) {
  const had = await whoGet(f); if (had !== undefined) return had;
  const lone = whoLone.get(fileId(f)), day = lone ? lone.day : videoDate(f.name, f.lastModified, V.created), C = lone || await people(V, [[0, V.dur]], { delegate: pickDg(), alive, shift: whoAgain.has(fileId(f)) ? 0.2 + 0.6 * Math.random() : 0.5 });
  if (!C || !alive()) return undefined;
  if (Q.get("src") || Q.get("match")) console.log("crowd", C.two, C.n);
  if (C.two < 3 || C.two < 0.2 * C.n) {
    // 파트너가 안 보이거나 잠깐만 보인 짧은 영상 (2027-01-01): 같은 날 앞 영상에서 고른 내가 있으면 그 색으로 나인지 봄. 안 그러면 화면에 혼자 나온 파트너의 샷이 내 점수가 됐음.
    //  모두 뚜렷이 나이거나 모두 뚜렷이 다른 사람일 때만(가운데 0.35 이상, 90% 같은 쪽). 나중에 고를 수도 있어서 '혼자'라고 저장하지는 않음
    const P = C.S.filter(p => p.f), same = prior.find(w => { if (!w || !w.day || w.day !== day) return false; const s = P.map(p => scoreOf(w.M, p.f)).sort((a, b) => a - b), m = s[s.length >> 1]; return C.two ? matchWho(w, C, 1) : s.length >= 5 && Math.abs(m) >= 0.35 && s.filter(v => v * m > 0).length >= 0.9 * s.length; });
    whoLone.set(fileId(f), { S: P.map(({ g, f }) => ({ g, f })), two: C.two, n: C.n, y: C.y, day });
    return same ? whoPut(f, { ...same, y: C.y }) : null;
  }
  const same = prior.find(w => w && matchWho(w, C)); if (same) return whoPut(f, { ...same, day, y: C.y });
  if (!ask) return undefined;
  const r = await pickWho(C); return r === undefined ? undefined : whoPut(f, r && { ...r, day });
}
let whoAsk = null;  // 열려 있는 고르기 화면을 닫는 함수
// 화면 1: 한 장면에서 나를 누름 → 화면 2: 앱이 나라고 본 사진들을 확인(틀린 것은 눌러서 뺌)
function pickWho(C) {
  return new Promise((done) => {
    const el = $("whoSheet"), size = (p) => p.box[3] - p.box[1], P = pairsOf(C).filter(L => C.full.has(L[0].g)).sort((a, b) => good(b) - good(a));
    function good(L) { const inside = L.every(p => p.box[0] > 0.02 * C.W && p.box[2] < 0.98 * C.W && p.box[1] > 0.02 * C.H && p.box[3] < 0.95 * C.H); return Math.min(...L.map(size)) * apart(L) * (inside ? 1 : 0.3); }  // 둘 다 크고 떨어져 있고 온몸이 보이는 장면부터
    function apart(L) { return Math.min(1, Math.abs((L[0].box[0] + L[0].box[2]) - (L[1].box[0] + L[1].box[2])) / 2 / size(L[0])); }
    let k = 0; const end = (v) => { el.hidden = true; el.innerHTML = ""; whoAsk = null; done(v); };
    whoAsk = () => end(undefined);
    const bar = (t) => `<div class="sbar"><button class="btn sm" id="wBack">← ${t}</button><span class="grow">나 고르기</span><span style="width:64px"></span></div>`;
    const one = () => {
      const L = P[k % P.length], g = L[0].g;
      el.innerHTML = bar("취소") + `<div class="wrap"><div class="card"><h2>두 사람이 보여요. 누가 나예요?</h2><p class="hint" style="margin:0 0 10px">나를 한 번 누르면 나만 따라가며 평가해요.</p>
        <div class="whopic"><img src="${C.full.get(g)}" alt="두 사람이 나온 장면">${L.map((p, i) => { const h = size(p), x0 = Math.max(0, p.box[0] - 0.1 * h), x1 = Math.min(C.W, p.box[2] + 0.1 * h), y0 = Math.max(0, p.box[1] - 0.12 * h), y1 = Math.min(C.H, p.box[3] + 0.05 * h); return `<button data-w="${i}" aria-label="${i + 1}번 사람이 나" style="left:${100 * x0 / C.W}%;top:${100 * y0 / C.H}%;width:${100 * (x1 - x0) / C.W}%;height:${100 * (y1 - y0) / C.H}%"><b>${i + 1}</b></button>`; }).join("")}</div>
        <div class="whogrid" style="grid-template-columns:repeat(${Math.min(3, L.length)},1fr)">${L.map((p, i) => `<button data-w="${i}" style="border-color:var(--brand2)"><img src="${p.pic}" alt="${i + 1}번 사람"><i style="background:var(--brand2)">${i + 1}</i></button>`).join("")}</div>
        <div class="row">${P.length > 1 ? '<button class="btn sm" id="wNext">다른 장면 보기</button>' : ""}<button class="btn sm" id="wSolo">나 혼자 치는 영상이에요</button></div></div></div>`;
      el.hidden = false; el.scrollTop = 0;
      $("wBack").onclick = () => end(undefined); $("wSolo").onclick = () => end(null); if ($("wNext")) $("wNext").onclick = () => { k++; one(); };
      el.querySelectorAll("[data-w]").forEach(b => b.onclick = () => two(L[+b.dataset.w], L.filter((_, i) => i !== +b.dataset.w)));
    };
    const two = (me, other) => {
      const S = C.S.filter(p => p.f), fixMe = [S.indexOf(me)], fixOt = other.map(p => S.indexOf(p));
      let R = null;
      const ask = (again) => {
      R = learn(S, fixMe, fixOt);
      const mine = () => S.map((p, i) => [p, i, scoreOf(R.M, p.f)]).filter(q => R.lab[q[1]] === 1).sort((a, b) => a[2] - b[2]);
      const first = mine(), show = [...first.slice(0, 5), ...first.slice(5).filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 3)) === 0)].slice(0, 8), off = new Set();
      el.innerHTML = bar("다시 고르기") + `<div class="wrap"><div class="card"><h2>${again ? "다시 골랐어요. " : ""}모두 내가 맞나요?</h2><p class="hint" style="margin:0 0 4px">내가 아닌 사진이 있으면 눌러서 빼 주세요.</p>
        <div class="whogrid">${show.map((q, i) => `<button data-s="${i}" aria-pressed="true"><img src="${q[0].pic}" alt="사진 ${i + 1}"><i>✓</i></button>`).join("")}</div>
        <button class="btn pri" id="wOk">맞아요</button></div></div>`;
      el.scrollTop = 0; $("wBack").onclick = one;
      el.querySelectorAll("[data-s]").forEach(b => b.onclick = () => { const i = +b.dataset.s; off.has(i) ? off.delete(i) : off.add(i); b.classList.toggle("no", off.has(i)); b.querySelector("i").textContent = off.has(i) ? "✕" : "✓"; b.setAttribute("aria-pressed", !off.has(i)); });
      $("wOk").onclick = () => {
        if (off.size) {  // 뺀 사진 = 파트너, 그 장면의 다른 사람 = 나, 남긴 사진 = 나
          show.forEach((q, i) => { const L = off.has(i) ? fixOt : fixMe; if (!L.includes(q[1])) L.push(q[1]); });
          for (const i of off) S.forEach((p, j) => { if (p.g === show[i][0].g && j !== show[i][1] && !fixOt.includes(j) && !fixMe.includes(j) && nearer(S, j, fixMe, show[i][1])) fixMe.push(j); });
          return ask(true);  // 고친 것으로 다시 배워서 한 번 더 확인
        }
        const best = mine().at(-1); end({ id: Date.now().toString(36), v: 2, M: R.M, pic: (best ? best[0] : me).pic, y: C.y, view: viewOf(S.filter((_, i) => R.lab[i] === 1), settings.hand) });
      };
      };
      ask(false);
    };
    one();
  });
}
const whoChip = (el, who, again) => { el.hidden = !who; if (who) { el.innerHTML = `<img src="${who.pic}" alt="고른 사람"><span class="grow"><b>복식 · 나만 평가해요</b></span><button class="btn sm">다시 고르기</button>`; el.querySelector("button").onclick = again; } };

// ---------- 촬영 각도 미리 확인 (2026-12-19) ----------
// 몇 초만 보고 리포트와 같은 골반 방향 계산으로 "다 채점되는 각도인지" 먼저 알려 줌. 측정에는 안 씀. 기준 30°는 리포트의 거리 판정 제외 기준과 같음.
let angleRun = 0;
function stopAngle() { angleRun++; for (const id of ["angle", "angleM"]) if ($(id).className === "angle") $(id).hidden = true; }  // 확인을 그만두면 '확인 중…'도 지움 (다 나온 결과는 그대로)
async function checkAngle(input, el, ranges = null) {
  const my = ++angleRun;
  el.hidden = false; el.className = "angle"; el.innerHTML = "<b>찍은 각도 확인 중…</b><span>잠깐이면 끝나요. 바로 분석을 시작해도 돼요.</span>";
  try {
    const V = input.dec ? input : await openVideo(input);
    const f = input.dec ? null : input;
    if (f) {  // 두 사람이 있는 영상이면 먼저 나를 고름 (고르기 전에 분석 시작을 누르면 그때 물어봄)
      const w = await whoFor(f, V, { ask: false, prior: [...whoMem.values()], alive: () => my === angleRun }); if (my !== angleRun) return;
      if (w !== null) {
        el.className = "angle ok"; if (w) { el.innerHTML = `<div class="whochip" style="margin:0;padding:0;background:none"></div>`; if (w.view && Math.abs(w.view.yaw) > 30) { el.className = "angle warn"; el.insertAdjacentHTML("beforeend", "<b>! 옆에서 찍혔어요</b><span>공과 몸 사이 거리와 어깨 돌리기는 채점하지 못할 수 있어요.</span>"); } whoChip(el.firstChild, w, async () => { if (waitBusy()) return; await whoForget(f); whoMem.clear(); el.innerHTML = "<b>잠깐만요…</b>"; const x = await whoFor(f, V); if (my === angleRun) checkAngle(input, el, ranges); }); }
        else { el.innerHTML = `<b>두 사람이 보여요 (복식)</b><span>누가 나인지 고르면 나만 평가해요.</span><div class="row" style="margin-top:8px"><button class="btn pri sm" id="whoNow">나 고르기</button></div>`; $("whoNow").onclick = async (e) => { if (waitBusy()) return; e.target.disabled = true; e.target.textContent = "장면 준비 중…"; await whoFor(f, V); if (my === angleRun) checkAngle(input, el, ranges); }; }
        return;
      }
    }
    const r = await quickView(V, ranges || [[0, V.dur]], { delegate: settings.delegate, hand: settings.hand, alive: () => my === angleRun });
    if (!r || my !== angleRun) return;
    const y = r.view ? Math.abs(r.view.yaw) : null;
    if (Q.get("src") || Q.get("match")) console.log("quickView", r);
    if (y == null) { el.className = "angle warn"; el.innerHTML = "<b>! 선수가 잘 안 보여요</b><span>머리부터 발끝까지 크게 나오게 찍으면 더 정확해요.</span>"; }
    else if (y <= 30) { el.className = "angle ok"; el.innerHTML = "<b>✓ 좋은 각도예요</b><span>모든 항목을 채점할 수 있어요.</span>"; }
    else { el.className = "angle warn"; el.innerHTML = "<b>! 옆에서 찍혔어요</b><span>공과 몸 사이 거리와 어깨 돌리기는 채점하지 못할 수 있어요. 다음엔 선수 앞쪽 대각선에서 찍어 보세요.</span>"; }
  } catch (e) { if (my === angleRun) el.hidden = true; console.error(e); }
}

// ---------- 홈 화면에 추가 (Chrome 계열은 버튼, 나머지는 메뉴 안내) ----------
// 버튼을 누르면: 브라우저가 설치 창을 허락하면(Chrome 계열) 바로 설치 창, 아니면(삼성 인터넷 일부·아이폰 Safari) 그 브라우저의 메뉴 순서를 보여 줌.
// 브라우저 정책상 웹페이지가 사용자 확인 없이 아이콘을 만들 수는 없음.
let installEvt = null;
const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const INSTALL_HIDE = "tennis-install-hide";
function installUI() {
  const on = !standalone();
  $("installBar").hidden = !on || localStorage.getItem(INSTALL_HIDE) === "1" || !$("welcome").hidden;
  $("installBtn").hidden = !on;
  $("installTxt").textContent = on ? "한 번 추가하면 앱처럼 아이콘으로 바로 열려요." : "지금 홈 화면 앱으로 쓰고 있어요.";
}
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
// 갤러리에서 공유로 받은 영상 (sw.js가 건네줌). 3분 넘는 영상 하나면 '경기 통째로'로
async function takeShared() {
  if (!Q.has("shared")) return;
  history.replaceState(history.state, "", location.pathname);
  const fail = () => { $("fileInfo").textContent = pickHint(); toast("갤러리에서 보낸 영상을 받지 못했어요. 한 번 더 공유하거나 '영상 고르기'로 골라 주세요."); };
  if (!("serviceWorker" in navigator)) return fail();
  $("fileInfo").textContent = "갤러리에서 보낸 영상 받는 중…";
  const files = await new Promise(async (ok) => {
    const t = setTimeout(() => ok([]), 120000);
    navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.type === "shared") { clearTimeout(t); ok(e.data.files); } });
    navigator.serviceWorker.startMessages();
    (navigator.serviceWorker.controller || (await navigator.serviceWorker.ready).active).postMessage("share-ready");
  });
  if (!files.length) return fail();
  if (files.length === 1) try { if ((await openVideo(files[0])).dur > 180) document.querySelector("input[name=mode][value=match]").click(); } catch (e) {}
  await pickFiles(files);
}
setTimeout(takeShared, 0);  // 아래쪽 변수까지 다 준비된 뒤에
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; });
window.addEventListener("appinstalled", () => { installEvt = null; installUI(); toastOk("홈 화면에 추가했어요. 이제 아이콘으로 열 수 있어요."); });
function installHow() {
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua)) return ["화면 아래(또는 위)의 <b>공유 버튼</b>(네모에 위쪽 화살표)을 누르세요", "목록을 내려 <b>'홈 화면에 추가'</b>를 누르세요", "오른쪽 위 <b>'추가'</b>를 누르면 끝"];
  if (/SamsungBrowser/.test(ua)) return ["화면 아래 오른쪽 <b>메뉴(≡)</b>를 누르세요", "<b>'현재 페이지 추가'</b>를 누르세요", "<b>'홈 화면'</b>을 고르면 끝"];
  if (/Android/.test(ua)) return ["오른쪽 위 <b>메뉴(⋮)</b>를 누르세요", "<b>'홈 화면에 추가'</b> 또는 <b>'앱 설치'</b>를 누르세요", "<b>'설치'</b>(또는 '추가')를 누르면 끝"];
  return ["주소창 오른쪽의 <b>설치 아이콘</b>(모니터에 화살표) 또는 메뉴(⋮)의 <b>'앱 설치'</b>를 누르세요"];
}
async function doInstall() {
  if (installEvt) {
    installEvt.prompt();
    const r = await installEvt.userChoice.catch(() => null);
    installEvt = null;
    if (r && r.outcome === "accepted") return;
  }
  $("installHow").innerHTML = `<ol class="how">${installHow().map(s => `<li>${s}</li>`).join("")}</ol><p class="hint">이 브라우저는 버튼 한 번으로 바로 추가할 수 없어서, 메뉴에서 한 번만 눌러 주세요.</p>`;
  $("installSheet").hidden = false; $("dim").hidden = false;
}
document.querySelectorAll("[data-install]").forEach(b => b.onclick = doInstall);
$("installX").onclick = () => { localStorage.setItem(INSTALL_HIDE, "1"); installUI(); };
installUI();

// ---------- 화면을 꺼도 계속 분석 (2026-12-20, 사용자 요청 '분석 누른 뒤 화면을 끄고 다른 작업을 해도 분석이 되게') ----------
// 폰 브라우저는 뒤로 간 페이지를 몇 분 뒤 멈추거나(얼림) 계산을 크게 늦춤. 소리를 내는 페이지는 예외라
// 분석하는 동안 들리지 않는 아주 작은 20Hz 소리(-50dB, 폰 스피커로는 안 나옴)를 반복 재생 → 알림창에 '테니스 분석 중 N%'가 뜸.
// 한계(추정): 브라우저 탭을 닫거나 폰이 메모리가 모자라 브라우저를 끄면 멈춤 → 끝낸 영상은 저장해 두고 같은 영상을 다시 고르면 이어서 함(아래 '지난 분석').
// 다른 앱에서 음악을 틀고 있으면 이 소리 때문에 음악이 멈출 수 있음.
function wavURL(sec, fn, rate = 8000) {
  const n = Math.round(sec * rate), b = new ArrayBuffer(44 + n * 2), v = new DataView(b), w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); w(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, "data"); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, fn(i / rate))) * 32767, true);
  return URL.createObjectURL(new Blob([b], { type: "audio/wav" }));
}
let bgAudio = null, bgPct = -1, bgOn = false;
function bgStart(title) {
  try {
    if (!bgAudio) { bgAudio = new Audio(wavURL(2, (s) => 0.003 * Math.sin(2 * Math.PI * 20 * s))); bgAudio.loop = true; }
    bgOn = true; bgPct = -1; bgAudio.currentTime = 0; bgAudio.play().catch(e => console.warn("백그라운드 소리 재생 안 됨", e));
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title, artist: "테니스 코치", artwork: [{ src: "icon-192.png", sizes: "192x192", type: "image/png" }] });
      for (const a of ["pause", "stop"]) try { navigator.mediaSession.setActionHandler(a, () => {}); } catch (e) {}  // 알림창에서 눌러도 분석은 계속
    }
  } catch (e) { console.warn(e); }
}
function bgProgress(p) {
  const pct = Math.floor(p * 100);
  if (!bgOn || pct === bgPct || !("mediaSession" in navigator) || !navigator.mediaSession.metadata) return;
  bgPct = pct; navigator.mediaSession.metadata.title = `테니스 분석 중 ${pct}%`;
}
function bgEnd(done) {
  if (!bgOn) return; bgOn = false;
  try { bgAudio.pause(); if ("mediaSession" in navigator) { navigator.mediaSession.metadata = null; for (const a of ["pause", "stop"]) navigator.mediaSession.setActionHandler(a, null); } } catch (e) {}
  if (done && document.visibilityState === "hidden") {  // 화면을 끈 채 끝나면 짧은 '딩동' + 진동
    try { new Audio(wavURL(0.7, (s) => (s < 0.3 ? Math.sin(2 * Math.PI * 880 * s) : Math.sin(2 * Math.PI * 660 * s)) * 0.4 * Math.exp(-4 * (s % 0.35)), 16000)).play().catch(() => {}); } catch (e) {}
    try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (e) {}
  }
}
// 화면을 켜면 원래 화면 그대로 이어서 보임. 소리가 멈춰 있으면(다른 앱이 소리를 가져감) 다시 재생
document.addEventListener("visibilitychange", () => { if (bgOn && bgAudio && bgAudio.paused) bgAudio.play().catch(() => {}); });

// 열어 둔 채 둔 앱(특히 아이폰 홈 화면 앱)은 다시 켜도 옛 버전 그대로라 새 기능이 안 나옴 → 돌아올 때 새 버전이 있으면 알림 (2026-12-24)
let verAt = Date.now();
async function checkVersion() {
  const cur = /버전 (\w+)/.exec($("ver").textContent);  // 개발판은 확인 안 함
  if (!cur || busy || document.visibilityState !== "visible" || Date.now() - verAt < 6e5) return;
  verAt = Date.now();
  try { const m = /id="ver">버전 (\w+)/.exec(await (await fetch("./index.html", { cache: "no-store" })).text()); if (m && m[1] !== cur[1] && !busy) toast("앱이 새로 바뀌었어요. 새로 고치면 새 기능을 쓸 수 있어요. 지난 결과는 그대로 남아 있어요.", { label: "새로 고침", fn: () => location.reload() }); } catch (e) {}
}
document.addEventListener("visibilitychange", checkVersion); window.addEventListener("pageshow", checkVersion);

// ---------- 진행 표시 ----------
let busy = false, stop = false, wake = null, workT0 = 0, runHand = "r";  // runHand = 이번 분석에 쓰는 손 (분석 도중 설정을 바꿔도 섞이지 않게)
// 화면에는 쉬운 말만 (분석 방법은 보여 주지 않음, 2026-12-19 사용자 요청). 원래 문구는 개발용 콘솔에.
const FRIENDLY = [["영상 여는", "영상 여는 중…"], ["분석 모델", "준비 중… (처음 한 번만 조금 걸려요)"], ["자세", "스윙 보는 중…"], ["공 찾는", "공 맞힌 순간 찾는 중…"], ["사진", "장면 고르는 중…"], ["리포트", "채점하는 중…"], ["소리", "랠리 찾는 중…"], ["타구음", "랠리 찾는 중…"]];
let beat = 0;  // 마지막으로 진행이 보인 때
function status(t) {
  beat = performance.now();
  const m = /^(\d+\/\d+) · (.*)$/.exec(t), body = m ? m[2] : t, f = FRIENDLY.find(([p]) => body.startsWith(p));
  $("status").textContent = (m ? `영상 ${m[1]} · ` : "") + (f ? f[1] : body);
  if (Q.get("src") || Q.get("match")) console.log(t);
}
const setBar = (p) => { beat = performance.now(); $("barFill").style.width = (Math.max(0, Math.min(1, p)) * 100).toFixed(1) + "%"; bgProgress(Math.max(0, Math.min(1, p))); };
async function startWork(t, steps = true) {
  $("lastCard").hidden = $("results").hidden = true; restoredShort = null; runHand = settings.hand;
  bgStart(t);
  busy = true; stop = false; workT0 = beat = performance.now(); plan = null; gpuBad = 0; usedCpu = false; retryGpu();
  $("work").hidden = false; $("workTitle").textContent = t; setBar(0); status("");
  $("go").disabled = true; $("goRally").disabled = true; $("cancel").disabled = false;
  $("work").scrollIntoView({ behavior: "smooth", block: "start" });
  try { wake = await navigator.wakeLock.request("screen"); } catch (e) { wake = null; }
}
// 1분 넘게 아무 진행이 없으면 알림 (화면이 켜져 있을 때만). 끝낸 영상은 저장돼 있어 다시 시작하면 이어서 함
setInterval(() => {
  if (!busy || stop) { $("workSlow").hidden = true; return; }
  if (document.visibilityState !== "visible" || whoAsk) { beat = performance.now(); $("workSlow").hidden = true; return; }  // whoAsk = 나 고르기 화면이 열려 있음(사람을 기다리는 중)
  $("workSlow").hidden = performance.now() - beat < 60000;
}, 3000);
function endWork(done = true) {
  bgEnd(done && !stop);
  busy = false; $("work").hidden = true; $("go").disabled = !picked.length; $("goRally").disabled = false;
  if (wake) { wake.release().catch(() => {}); wake = null; }
}
// 화면이 가려지면 브라우저가 화면 켜 두기를 스스로 풂(released) → 돌아오면 다시 요청 (2026-12-24, 풀린 줄 모르고 다시 요청하지 않던 것)
document.addEventListener("visibilitychange", async () => {
  if (!busy || document.visibilityState !== "visible" || (wake && !wake.released)) return;
  try { const w = await navigator.wakeLock.request("screen"); if (busy) wake = w; else w.release().catch(() => {}); } catch (e) {}
});
$("cancel").onclick = () => { stop = true; $("cancel").disabled = true; status("멈추는 중… (분석한 영상은 결과에 남아요)"); };
const STOPPED = "STOPPED";
const fmtSec = (s) => s >= 90 ? `${Math.round(s / 60)}분` : `${Math.max(1, Math.round(s))}초`;

// ---------- 결과 ----------
// item = { label, sub, D(사진은 2장만), V(사진을 다시 만들 때), url(영상 재생용), full(사진 다 있는 D, 영상 하나일 때만), err }
let items = [], title = "", lastSec = 0, stopped = false;
const fileURLs = new Map();
const urlOf = (f) => { if (!fileURLs.has(f)) fileURLs.set(f, f.url || URL.createObjectURL(f.file || f)); return fileURLs.get(f); };
const kindsTxt = (D) => { const k = {}; D.shots.forEach(s => k[s.kind] = (k[s.kind] || 0) + 1); return Object.entries(k).map(([a, b]) => `${a} ${b}`).join(" · "); };

// 임시 사본을 기다림 (고르자마자 만들기 시작해서 대개 바로 끝남). 멈추기를 누르면 나감
const getKept = (f, i = 0, N = 1) => kept(f, (p) => { if (stop) throw new Error(STOPPED); status(`${N > 1 ? `${i + 1}/${N} · ` : ""}영상 가져오는 중… ${Math.round(p * 100)}%`); });
// 저장된 결과를 바로 연 경우: 사본이 다 되면 재생용 영상을 사본으로 바꿈
function swapKept(f) { kept(f).then(k => { if (k !== f) for (const x of items) if (x.vfile === f) { x.vfile = k; x.url = urlOf(k); x.V = null; } }).catch(() => {}); }
let working = [];  // 지금 분석하는 영상들 (그 사이 다른 영상을 골라도 사본을 지우지 않게)
const errMsg = (e, f) => isReadErr(e) ? readMsg(f) : e.message;

// GPU 계산이 실패한 영상은 CPU로 다시(폰에서 약 10배 느림). 다음 영상은 다시 GPU로 하고, 연달아 2번 실패하면 이번 분석이 끝날 때까지 CPU로.
// 전에는 한 번 실패하면 앱을 새로 열 때까지 모두 CPU였고, 선수가 없는 영상처럼 GPU 탓이 아닌 오류도 실패로 셌음 (2026-12-31)
let gpuBad = 0, usedCpu = false;
const pickDg = () => Q.get("cpu") || gpuBad > 1 ? "CPU" : settings.delegate;
async function withGpu(run) {
  const dg = pickDg(); if (dg === "CPU") { usedCpu = true; return run(dg); }
  try { const r = await run(dg); gpuBad = 0; return r; }
  catch (e) {
    if (e.message === STOPPED || isReadErr(e) || e.final) throw e;
    if (e.decode) { console.warn("영상 읽기 실패 → 한 번 더", e); return run(dg); }
    console.warn("GPU 실패 → 이 영상은 CPU로 다시", e); gpuBad++; usedCpu = true;
    return run("CPU");
  }
}
const analyzeInto = (V, name, i, N, extra = {}) => withGpu((dg) => analyzeOnce(V, name, i, N, extra, dg));
// 이번에 할 일의 양 (2026-12-25): w = 영상마다 길이(이미 분석한 것은 0). 진행 막대와 남은 시간은 새로 분석할 것만으로 셈
// (전에는 영상 수로만 나눠, 4개 중 3개가 끝난 영상이면 한참 '분석 준비 중'이고 남은 시간도 약 4배로 나왔음)
let plan = null;
function setPlan(w) { plan = { w, sum: w.reduce((a, x) => a + x, 0) || 1, t0: null, d0: 0 }; }
const planAt = (i, p = 0) => (plan.w.slice(0, i).reduce((a, x) => a + x, 0) + plan.w[i] * p) / plan.sum;
const clk = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
async function analyzeOnce(V, name, i, N, extra, delegate) {
  const pre = N > 1 ? `${i + 1}/${N} · ` : "", len = V.ts[V.n - 1];
  const D = await analyze(V, {
    who: extra.who || null, name, hand: runHand, delegate, debug: !!Q.get("cmp"), few: !Q.get("cmp"),
    onStatus: (t) => { const m = /^자세 찾는 중 (\d+)\//.exec(t); status(pre + (m ? `스윙 보는 중… ${clk(V.ts[m[1] - 1])} / ${clk(len)}` : t)); },
    onProgress: (p) => {
      if (stop) throw new Error(STOPPED);
      const done = planAt(i, p), now = performance.now();
      setBar(done);
      if (plan.t0 == null || done < plan.d0) { plan.t0 = now; plan.d0 = done; }  // 처음 준비(모델 받기·사본)는 빼고 셈. 다시 하기로 뒤로 가면 거기부터
      const el = (now - plan.t0) / 1000, r = done - plan.d0;
      $("workTitle").textContent = el > 4 && r > 0 ? `분석 중 · 남은 시간 약 ${fmtSec(el / r * (1 - done))}` : "분석 중 · 남은 시간 계산 중";
    },
  });
  { const { who, ...x } = extra; Object.assign(D.meta, x); }
  ran.vid += D.n / D.fps; D.meta.st.forEach((x, k) => ran.st[k] += x);
  setBar(planAt(i, 1));
  return D;
}
function keep(D, V, url, label, sub, vfile = null, seg = null) {
  D.src = url;
  items.push({ label, sub, D: { ...D, shots: slim(D).shots }, V, url, vfile, seg, ck: vfile ? clipKey(vfile, seg) : null });  // vfile·seg = 지난 결과에서 영상을 다시 열 때  // 3D 관절은 남기고 사진만 2장 (폰 메모리)
}

async function runClips(files, force = false, open = false) {  // force = 다 새로, open = 저장된 결과를 그대로 엶
  if (busy) return;
  working = files;
  await startWork("분석 준비 중");
  analyzed = 0; ran.vid = 0; ran.st = [0, 0, 0];
  items = []; match = null; title = "";
  sessDate = videoDate(files[0].name, files[0].lastModified);  // 영상을 열면 찍은 날로 다시 (아래)
  sessKey = clipsKey(files);
  const whos = new Map();
  if (!open) try { await askAll(files, force, whos); } catch (e) { endWork(false); if (e.message !== STOPPED) { console.error(e); toast(errMsg(e, files[0])); } return; }
  const dates = [], olds = await Promise.all(files.map(f => force ? null : libGet("clips", clipKey(f)).then(h => h && (open || sameHand(h) && sameWho(h, whos.get(f))) ? h : null).catch(() => null)));
  setPlan(files.map((f, i) => olds[i] ? 0 : f.size));  // 영상마다 길이 대신 크기 (열기 전이라)
  for (let i = 0; i < files.length && !stop; i++) {
    const f0 = files[i], name = f0.name.replace(/\.[^.]+$/, "");
    try {
      const old = olds[i], f = old ? keptNow(f0) : await getKept(f0, i, files.length);
      const V = await openVideo(f);
      dates.push(videoDate(f.name, f.lastModified, V.created));
      if (old) { keep({ ...old.D }, V, urlOf(f), name, old.sub, f); setBar(planAt(i, 1)); status(`이미 분석한 영상 ${i + 1}/${files.length}`); if (f === f0) swapKept(f0); continue; }
      const D = await analyzeInto(V, name, i, files.length, { who: whos.get(f0) });
      keep(D, V, urlOf(f), name, `${(D.n / D.fps).toFixed(0)}초`, f);
      analyzed++; clipSave(items[items.length - 1]);
      if (Q.get("cmp") && files.length === 1) items[0].full = D;
      if (files.length > 1) savePartial(files.length);
    } catch (e) {
      if (e.message === STOPPED) break;
      console.error(e); items.push({ label: name, err: errMsg(e, f0) });
    }
  }
  if (dates.length) sessDate = dates.sort()[0];
  title = files.length > 1 ? `${sessDate} 영상 ${files.length}개` : "";
  finish();
  if (Q.get("cmp") && items[0] && items[0].full) devCompare(items[0].full);
  openSession();
}
// 분석을 시작하기 전에 영상마다 두 사람인지 보고 한꺼번에 물어봄 (도중에 묻느라 멈추지 않게). 같은 원본에서 자른 랠리는 한 번만
async function askAll(files, force, whos) {
  const stems = new Map();
  for (let i = 0; i < files.length; i++) {
    const f = files[i], st = whoStem(f.name), old = force ? null : await libGet("clips", clipKey(f)).catch(() => null);
    if (stop) throw new Error(STOPPED);
    if (force && !stems.has(st)) await whoForget(f);
    let w = force ? undefined : await whoGet(f);
    if (w === undefined && old && !(old.D && old.D.who) && sameHand(old) && files.length > 1 && !stems.has(st)) w = null;  // 전에 분석한 단식 영상
    if (w === undefined && stems.has(st)) w = stems.get(st) && whoPut(f, stems.get(st));
    if (w === undefined) {
      status(files.length > 1 ? `${i + 1}/${files.length} · 화면에 나온 사람 보는 중…` : "화면에 나온 사람 보는 중…");
      const kf = await getKept(f, i, files.length), V = await openVideo(kf);
      w = await whoFor(f, V, { prior: [...whos.values()], alive: () => !stop });
      if (stop || w === undefined) throw new Error(STOPPED);
    }
    whos.set(f, w); stems.set(st, w);
  }
  if ([...whos.values()].some(w => w && w.day)) for (const f of files) if (!whos.get(f) && await whoGet(f) === undefined) {  // 나를 고르기 전에 지나온 '혼자 나온 영상'을 다시 봄
    if (stop) throw new Error(STOPPED);
    whos.set(f, await whoFor(f, whoLone.has(fileId(f)) ? null : await openVideo(await getKept(f, files.indexOf(f), files.length)), { ask: false, prior: [...whos.values()], alive: () => !stop }) || null);
  }
}
// 이름이 같은 다른 영상(메신저 'video.mp4' 등)이 앞 기록을 덮어쓰지 않게: 같은 이름의 기록이 있는데 영상이 다르면 크기를 붙임 (2026-12-26)
function clipsKey(files) {
  const key = "clips:" + files.map(f => f.name).sort().join("|"), ids = files.map(f => clipKey(f)), h = loadHistory().find(e => e.key === key);
  return h && (h.cks || []).length && !h.cks.some(k => ids.includes(k)) ? key + "#" + files.reduce((a, f) => a + f.size, 0) : key;
}
const sameHand = (h) => !h.D || !h.D.hand || h.D.hand === settings.hand;
const ran = { vid: 0, st: [0, 0, 0] };  // 이번에 분석한 영상 길이(초)와 단계별 시간. 시작할 때 0으로
let analyzed = 0;  // 이번에 실제로 분석한 영상 수 (저장된 결과만 연 경우 0 → 속도 기록·딩동 안 함)
function finish() { stopped = stop; lastSec = (performance.now() - workT0) / 1000; endWork(analyzed > 0); showResults(); if (analyzed) saveSpeed(); }
// 폰 분석 속도 기록 (2026-12-19): 실제 폰 속도를 아직 못 쟀음 → 분석할 때마다 '영상 길이 대비 걸린 시간'을 쌓아 설정 화면에 보여 줌
const SPEED_KEY = "tennis-speed";
function saveSpeed() {
  const vid = ran.vid;  // 저장된 결과를 연 영상은 빼고 (전에는 같이 세서 실제보다 빠르게 나왔음, 2026-12-24)
  if (stopped || vid < 3) return;
  let L = []; try { L = JSON.parse(localStorage.getItem(SPEED_KEY) || "[]"); } catch (e) {}
  L.push({ at: new Date().toISOString(), vid: +vid.toFixed(1), sec: +lastSec.toFixed(1), n: okItems().length, gpu: settings.delegate === "GPU" && !usedCpu, st: ran.st.map(x => +x.toFixed(1)) });
  try { localStorage.setItem(SPEED_KEY, JSON.stringify(L.slice(-20))); } catch (e) {}
}
function speedText() {
  let L = []; try { L = JSON.parse(localStorage.getItem(SPEED_KEY) || "[]"); } catch (e) {}
  if (!L.length) return "아직 기록이 없어요. 한 번 분석하면 이 폰의 속도가 나와요.";
  const R = L.slice(-5), vid = R.reduce((a, x) => a + x.vid, 0), sec = R.reduce((a, x) => a + x.sec, 0), r = sec / vid;
  const S = R.filter(x => x.st), t = [0, 1, 2].map(k => S.reduce((a, x) => a + x.st[k], 0)), all = t[0] + t[1] + t[2];  // 어디가 오래 걸리는지 (빠르게 할 곳을 찾으려고)
  return `영상 1분을 채점하는 데 약 ${fmtSec(60 * r)} (최근 ${R.length}번 평균) · 20분 경기에서 랠리만 고르면(보통 7분 안팎) 약 ${fmtSec(7 * 60 * r)}${all ? ` · 단계별 ${t.map(x => Math.round(100 * x / all)).join("/")}%` : ""}${R.some(x => !x.gpu) ? " · 느린 방식으로 계산한 적 있음" : ""}`;
}

// ---------- 경기 전체 영상: 랠리 찾기 ----------
let found = null;  // 랠리 목록에 보이는 경기 { V, file, stem, segs, dur, dropped }
let match = null;  // 지금 결과가 경기면 그 경기. 다른 결과를 열면 비움 → 목록은 found로 (2026-12-31, 저장된 결과를 연 뒤 랠리 단추들이 오류가 나던 것)
// 소리로 찾은 랠리는 그 구간만 화면을 봐서 공 줍기·처음 피드 장면을 뺌(by "trim", 2026-12-26).
// by = "auto": 소리로 찾고, 소리가 없거나 하나도 못 찾으면 화면만 보고 찾음(rally_vision.js, 2026-12-22). "video": 바로 화면으로.
async function findMatch(f, by = "auto") {
  if (busy) return;
  await startWork("랠리 찾는 중", false);
  $("rallyCard").hidden = true; $("results").hidden = true; closePreview();
  const f0 = f; working = [f0];
  try {
    f = await getKept(f0);
    const V = await openVideo(f);
    status("화면에 나온 사람 보는 중…");
    const who = await whoFor(f, V, { prior: [...whoMem.values()], alive: () => !stop });  // 복식이면 먼저 나를 고름
    if (stop || who === undefined) throw new Error(STOPPED);
    status("랠리 찾는 중…");
    const mk = "m:" + fileId(f);  // 같은 경기 영상이면 랠리 찾기도 다시 안 함
    let snd = await libGet("clips", mk).catch(() => null), r = null;
    if (snd && !snd.segs.every(s => Array.isArray(s.hs))) snd = null;  // 타구음 시각(hs)이 없는 옛 결과는 다시 찾음(서브 리턴용, 2026-12-21)
    const all = !!who && by === "auto";  // 복식은 내가 치는 공이 드물어(한 번 치고 끝나기도 함) 소리로 찾은 구간만 보면 많이 놓침 → 처음부터 영상을 다 봄
    if (by === "auto") {
      if (!snd && V.info.audioTracks.length) {
        try {
          snd = await findRallies(V, { onStatus: status, onProgress: (p) => { if (stop) throw new Error(STOPPED); setBar(p); } });
          libPut("clips", mk, { segs: snd.segs, dur: snd.dur, dropped: snd.dropped, hits: snd.hits, savedAt: Date.now() }).catch(e => console.warn(e));
        } catch (e) { if (e.message === STOPPED || isReadErr(e)) throw e; console.warn("소리를 못 읽음 → 화면으로 찾기", e); }
      }
      if (snd && snd.segs.length && !all) {
        try { r = await findOnScreen(V, mk + ":t", snd, snd.segs, who); }
        catch (e) { if (isReadErr(e)) throw e; if (e.message !== STOPPED) console.warn("다듬지 못함 → 소리로 찾은 그대로", e); r = snd; }  // 멈추면 다듬기 전 목록
      }
    }
    if (!r) r = await findOnScreen(V, mk + ":v", snd, null, who);
    found = { V, who, file: f, stem: (f.name || V.name).replace(/\.[^.]+$/, ""), hasSound: !who && !!(snd && snd.segs.length), ...r };
    endWork(!!found.by); showRallies();  // 화면으로 찾기는 오래 걸려서 화면을 꺼 뒀으면 딩동
    // 랠리 6개를 고르게 골라 각도 확인 (20분 전체를 다 읽지 않음)
    const sg = found.segs, pick = [...new Set([0, 1, 2, 3, 4, 5].map(k => Math.floor(k * sg.length / 6)))].map(k => [sg[k].a, sg[k].b]);
    if (sg.length && !who) checkAngle(found.V, $("angleM"), pick); else $("angleM").hidden = true;
  } catch (e) {
    endWork(false);
    if (found && found.file === f) showRallies();  // 다시 찾다가 멈추면 앞에 찾은 목록 그대로
    if (e.message !== STOPPED) { console.error(e); alert("랠리를 찾지 못했어요: " + errMsg(e, f0)); }
  }
}
// 화면에서 내 스윙 찾기. 영상을 끝까지 봐야 해서 오래 걸림 → 남은 시간 표시, 결과 저장.
// only = 그 구간만 봄(소리로 찾은 랠리 다듬기). snd = 소리로 찾은 결과(있으면). 소리로 찾은 랠리에 화면에서 찾은 스윙을 더함(2026-12-23), 타구음은 서브 리턴 찾기에도 씀
async function findOnScreen(V, key, snd, only = null, who = null) {
  if (who) key += ":" + who.id;
  const hits = (snd && snd.hits) || [];
  let r = await libGet("clips", key).catch(() => null);
  if (r && (r.rule !== ruleOf(who) || r.hand && r.hand !== runHand)) r = null;  // 옛 규칙으로 찾은 결과는 다시 찾음
  if (!r) {
    const doing = only ? "공 줍기·피드 장면 빼는 중" : "영상을 처음부터 보면서 찾는 중";
    const run = (delegate) => {
      const t0 = performance.now(); let last = 0;
      return findByVideo(V, { only, hits, who: who && who.M, delegate, hand: runHand, onProgress: (p) => {
        if (stop) throw new Error(STOPPED);
        setBar(p);
        const el = (performance.now() - t0) / 1000;
        if (el > 5 && p > 0.02 && el - last > 3) { last = el; status(`${doing}… 약 ${fmtSec(el * (1 - p) / Math.max(p, 1e-3))} 남음`); }
      } });
    };
    status(doing + "…"); setBar(0);
    r = await withGpu(run);
    libPut("clips", key, { ...r, hand: runHand, savedAt: Date.now() }).catch(e => console.warn(e));
  }
  return { ...r, serves: r.ev.filter(e => e.kind === "serve").length, segs: combine(snd ? snd.segs : [], r.ev, r.dur, hits, !!only, 2.5, 2.0, !!who).map(s => ({ ...s, hs: hits.filter(h => h >= s.a && h <= s.b) })) };
}
function showRallies() {
  const { segs, dur } = found;
  $("rallyCard").hidden = false;
  whoChip($("whoM"), found.who, async () => { if (waitBusy()) return; const f = found.file; await whoForget(f); whoMem.clear(); findMatch(f); });
  const ral = segs.filter(s => !s.serveOnly), tot = ral.reduce((a, s) => a + s.b - s.a, 0);
  $("rallySum").textContent = `${ral.length}개 · ${(tot / 60).toFixed(1)}분 (전체의 ${Math.round(tot / dur * 100)}%)`;
  const vid = found.by === "video", cut = found.by === "trim", mine = vid || cut;  // mine = 화면에서 내 스윙을 봤음
  $("rallyNote").textContent = !segs.length ? "랠리를 못 찾았어요. 선수가 너무 작거나 화면 밖에 있을 수 있어요."
    : (vid ? "내 스윙이 나온 장면을 모두 찾았어요. " : cut ? "공 치는 소리로 찾은 랠리예요. " : "공 치는 소리로 찾은 랠리예요. ▶로 보고 랠리가 아닌 것(공 줍기·걸어오기)은 체크를 빼 주세요.")
      + (mine ? "공 줍기와 처음 피드하는 장면은 뺐고, 서브만 넣고 끝난 장면은 체크를 빼 뒀어요. ▶로 볼 수 있어요." : "");
  $("byOther").hidden = vid && !found.hasSound;
  $("byOther").textContent = vid ? "소리로 찾은 목록 보기" : "빠진 랠리가 있나요? 영상을 보면서 더 찾기";
  $("byOther").onclick = () => { if (!busy) findMatch(found.file, vid ? "auto" : "video"); };
  $("isMatch").checked = found.isMatch0 = !mine || found.serves >= (vid ? 3 : 1);  // 영상을 봤는데 내 서브가 거의 없으면 연습·레슨 → 서브 리턴 코칭을 꺼 둠 (2026-12-23)
  $("isMatch").closest("label").hidden = vid && !segs.some(s => s.hs.length);  // 서브 리턴은 타구음이 있어야 찾음
  closePreview();  // 목록을 새로 그리기 전에 영상을 목록 밖으로 (안 그러면 같이 지워짐)
  $("rallyList").innerHTML = segs.map((s, i) => `<li><input type="checkbox" id="rs${i}"${s.serveOnly || (mine && !s.swings) ? "" : " checked"}>
    <label class="grow" for="rs${i}"><div class="t">랠리 ${String(i + 1).padStart(2, "0")} <span class="s">${clock(s.a)} ~ ${clock(s.b)}</span></div>
    <div class="s">${(s.b - s.a).toFixed(0)}초 · ${mine ? (s.swings ? `내 스윙 ${s.swings}번${s.serveOnly ? ' <span class="chip">서브만</span>' : ""}` : '<span class="chip warn">내 스윙이 안 보여요</span>') : `공 친 소리 ${s.hits}번${s.racket < 2 ? ' <span class="chip warn">랠리 아닐 수도</span>' : ""}`}</div></label>
    <button class="btn sm" data-play="${i}" aria-label="랠리 ${i + 1} 미리 보기">▶</button></li>`).join("");
  const upd = () => {
    const sel = segs.filter((_, i) => $("rs" + i).checked), sec = sel.reduce((a, s) => a + s.b - s.a, 0);
    $("goRally").textContent = sel.length ? `선택한 랠리 ${sel.length}개 분석 (영상 ${(sec / 60).toFixed(1)}분)` : "랠리를 골라 주세요";
    $("goRally").disabled = !sel.length || busy;
    $("cutGo").hidden = !sel.length; $("cutGo").textContent = `선택한 랠리 ${sel.length}개 폰에 저장 (약 ${mbTxt(found.file.size * sec / dur)})`;
    $("cutOut").hidden = true;  // 고른 것이 바뀌면 다시 묻기
  };
  segs.forEach((_, i) => $("rs" + i).onchange = upd);
  const setAll = (fn) => { segs.forEach((_, i) => $("rs" + i).checked = fn(i)); upd(); };
  $("selAll").onclick = () => setAll(() => true); $("selNone").onclick = () => setAll(() => false); $("sel10").onclick = () => setAll(i => i < 10);
  document.querySelectorAll("[data-play]").forEach(b => b.onclick = () => preview(segs[+b.dataset.play], b));
  upd();
  $("rallyCard").scrollIntoView({ behavior: "smooth", block: "start" });
}
// 고른 랠리를 원본 화질 그대로 폰에 저장 (2026-12-26, cut.js). 하나로 이어 붙이거나 랠리마다 파일 하나씩
const mbTxt = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + "GB" : Math.max(1, Math.round(n / 1e6)) + "MB";
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let cutUrls = [], cutJob = 0;
const saveFile = (f) => { const u = URL.createObjectURL(f), a = document.createElement("a"); cutUrls.push(u); a.href = u; a.download = f.name; a.click(); };
$("cutGo").onclick = () => {
  const m = found, sel = m.segs.map((s, i) => ({ ...s, no: i + 1 })).filter(s => $("rs" + (s.no - 1)).checked), el = $("cutOut"); if (!sel.length) return;
  el.hidden = false; cutJob++;
  if (sel.length === 1) return makeCut(m, sel, false);
  el.innerHTML = `<b>어떻게 저장할까요?</b><div class="row" style="margin-top:8px"><button class="btn" id="cutOne" style="flex:1">하나로 이어서</button><button class="btn" id="cutEach" style="flex:1">랠리마다 따로</button></div>`;
  $("cutOne").onclick = () => makeCut(m, sel, true); $("cutEach").onclick = () => makeCut(m, sel, false);
  requestAnimationFrame(() => el.scrollIntoView({ behavior: "smooth", block: "nearest" }));
};
async function makeCut(m, sel, one) {
  const el = $("cutOut"), me = ++cutJob, live = () => me === cutJob && found === m, files = [];
  cutUrls.forEach(u => URL.revokeObjectURL(u)); cutUrls = [];
  el.innerHTML = "<b>영상 자르는 중…</b>"; await new Promise(r => setTimeout(r, 30));
  try {
    const { cutVideo } = await import("./cut.js?v=5f4d99a2");
    const jobs = one ? [[sel.map(s => [s.a, s.b]), `${m.stem}_랠리모음_${stamp()}`]] : sel.map(s => [[[s.a, s.b]], `${m.stem}_랠리${String(s.no).padStart(2, "0")}`]);
    let mute = false;
    for (const [ranges, name] of jobs) { const r = await cutVideo(m.V, ranges); mute = mute || !r.sound; files.push(new File([r.blob], `${name}.${r.ext}`, { type: r.blob.type })); }
    if (!live()) return;
    const size = files.reduce((a, f) => a + f.size, 0), n = files.length, can = navigator.canShare && navigator.canShare({ files }), what = `${n > 1 ? `영상 ${n}개 · ` : ""}${mbTxt(size)}${mute ? " · 소리 없는 영상이에요" : ""}`;
    if (!IOS) for (let i = 0; i < n; i++) {
      if (n > 1) el.innerHTML = `<b>저장하는 중… ${i + 1}/${n}</b><p class="hint" style="margin:6px 0 0">'여러 파일 다운로드'를 물으면 '허용'을 눌러 주세요.</p>`;
      saveFile(files[i]); if (i + 1 < n) await new Promise(r => setTimeout(r, 700)); if (!live()) return;
    }
    el.innerHTML = `<b>${IOS ? "영상이 준비됐어요" : "폰에 저장하고 있어요"}</b><p class="hint" style="margin:4px 0 8px">${what}<br>${IOS ? "아래 단추를 누르고 '비디오 저장'을 고르면 사진 앱에 들어가요." : "폰 위쪽 알림에서 끝났는지 볼 수 있어요. 끝나면 '다운로드' 폴더와 갤러리에서 보여요." + (n > 1 ? "<br><b>'여러 파일'을 내려받을지 물으면 '허용'을 눌러 주세요.</b> 안 누르면 저장되지 않아요." : "")}</p>
      <div class="row">${can ? `<button class="btn${IOS ? " pri" : ""}" id="cutShare" style="flex:1">${IOS ? "사진 앱에 저장 · 공유" : "공유하기"}</button>` : ""}<button class="btn" id="cutAgain" style="flex:1">${IOS ? "파일로 저장" : "다시 저장"}</button></div>`;
    if (can) $("cutShare").onclick = () => navigator.share({ files }).catch(e => { if (e.name !== "AbortError") toast(IOS ? "공유하지 못했어요. '파일로 저장'을 눌러 주세요." : "영상이 커서 바로 공유하지 못했어요. 저장된 영상을 갤러리에서 공유해 주세요."); });
    $("cutAgain").onclick = async () => { for (const f of files) { saveFile(f); await new Promise(r => setTimeout(r, 700)); } };
  } catch (e) {
    console.error(e); if (live()) el.innerHTML = `<b>영상을 저장하지 못했어요</b><p class="hint" style="margin:4px 0 0">${esc(errMsg(e, m.file))}</p>`;
  }
}
// 미리 보기 영상은 누른 랠리 바로 아래에서 재생 (2026-12-26, 사용자 '맨 위에서 재생돼 항상 스크롤을 올려야 함'). 같은 ▶(■)를 다시 누르면 닫힘
function closePreview() {
  const v = $("prev"), row = $("prevRow");
  v.pause(); v.hidden = true;
  if (row) { $("rallyList").before(v); row.remove(); }
  document.querySelectorAll("[data-play]").forEach(b => { b.textContent = "▶"; });
}
function preview(s, btn) {
  const same = btn.textContent === "■"; closePreview(); if (same) return;
  const v = $("prev"), row = document.createElement("li");
  row.id = "prevRow"; row.className = "prevrow"; btn.closest("li").after(row); row.append(v); btn.textContent = "■";
  v.hidden = false;
  requestAnimationFrame(() => row.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  const go = () => { v.currentTime = s.a; v.play().catch(() => {}); }, url = urlOf(found.file);
  v.ontimeupdate = () => { if (v.currentTime >= s.b) v.pause(); };
  v.onloadedmetadata = go;  // 다 열리기 전에 다른 랠리를 누르면 마지막에 누른 것
  if (v.getAttribute("src") !== url) v.src = url;  // 다른 영상을 고르면 새 영상으로 (2026-12-24, 앞 영상이 재생되던 것)
  else if (v.readyState >= 1) go();
}
$("goRally").onclick = async () => {
  if (waitBusy()) return;
  stopAngle();
  const sel = found.segs.map((s, i) => ({ ...s, no: i + 1 })).filter(s => $("rs" + (s.no - 1)).checked);
  closePreview();
  const redo = !!($("redoAll") && $("redoAll").checked);  // 옛 결과를 새로 (checkDupe)
  await startWork("분석 준비 중");
  analyzed = 0; ran.vid = 0; ran.st = [0, 0, 0];
  match = found; match.isMatch = $("isMatch").checked;
  items = []; title = match.stem;
  sessDate = videoDate(match.stem, match.file.lastModified, match.V.created);
  sessKey = "match:" + match.stem + ({ video: ":v2:", trim: ":t:" }[match.by] || ":") + sel.map(s => s.no).join(",");
  const olds = await Promise.all(sel.map(s => redo ? null : libGet("clips", clipKey(match.file, [s.a, s.b])).then(h => h && sameHand(h) && sameWho(h, match.who) ? h : null).catch(() => null)));
  setPlan(sel.map((s, i) => olds[i] ? 0 : s.b - s.a));
  for (let i = 0; i < sel.length && !stop; i++) {
    const s = sel[i], no = String(s.no).padStart(2, "0");
    try {
      const V = segment(match.V, s.a, s.b);
      const old = olds[i];
      // 서브 리턴 (2026-12-21): 경기 영상이면 이 랠리의 타구음 시각을 영상 첫 프레임 기준 초로 넘김 → 리포트가 첫 샷이 리턴인지 봄
      const ret = (D) => { D.match = match.isMatch; D.hits = (s.hs || []).map(h => Math.round((h - (D.t0 || 0)) * 1000) / 1000).filter(h => h >= 0); return D; };
      if (old) { keep(ret({ ...old.D }), V, urlOf(match.file), old.label, old.sub, match.file, [s.a, s.b]); setBar(planAt(i, 1)); status(`이미 분석한 랠리 ${i + 1}/${sel.length}`); continue; }
      const D = ret(await analyzeInto(V, `${match.stem}_랠리${no}`, i, sel.length, { rally: s.no, start: clock(s.a), who: match.who }));
      keep(D, V, urlOf(match.file), `랠리 ${no}`, `${clock(s.a)} · ${(s.b - s.a).toFixed(0)}초`, match.file, [s.a, s.b]);
      analyzed++; clipSave(items[items.length - 1]);
      savePartial(sel.length);
    } catch (e) {
      if (e.message === STOPPED) break;
      console.error(e); items.push({ label: `랠리 ${no}`, err: errMsg(e, match.file) });
    }
  }
  finish();
  openSession();
};

function showResults() {
  const ok = okItems();
  $("results").hidden = !items.length;
  if (!items.length) return;
  const nShots = ok.reduce((a, x) => a + x.D.shots.length, 0);
  $("resSum").textContent = `영상 ${items.length}개 · 샷 ${nShots}개${stopped ? " · 중간에 멈춤" : ""}`;
  $("openSess").hidden = !ok.length;
  const bad = items.filter(x => x.err || !x.D.shots.length);
  $("resList").innerHTML = bad.map(x => `<li><div class="grow"><div class="t">${esc(x.label)} <span class="s">${esc(x.sub || "")}</span></div>
    <div class="s">${x.err ? `<span class="chip bad">실패</span>${esc(x.err)}` : '<span class="chip warn">샷 없음</span>치는 장면을 못 찾았어요 (결과에서 뺐어요)'}</div></div></li>`).join("");
}
$("openSess").onclick = () => { if (!waitBusy()) openSession(); };

function toastOk(msg) { const el = $("toast"); el.style.background = "#0f3d2a"; toast(msg); setTimeout(() => { el.style.background = ""; }, 12500); }
// ---------- 오류 알림 (폰에서 원인을 볼 수 있게) ----------
let toastTimer = null;
function toast(msg, action = null) {
  const el = $("toast");
  el.innerHTML = `<div class="spread"><span>${esc(msg)}</span><button class="btn sm" id="toastX" aria-label="닫기">✕</button></div>${action ? `<button class="btn sm" id="toastAct" style="margin-top:8px">${esc(action.label)}</button>` : ""}`;
  el.hidden = false;
  $("toastX").onclick = () => { el.hidden = true; };
  if (action) $("toastAct").onclick = () => { el.hidden = true; action.fn(); };
  clearTimeout(toastTimer); if (!action) toastTimer = setTimeout(() => { el.hidden = true; }, 12000);
}
let noStoreAt = 0;
function noStore() { if (Date.now() - noStoreAt < 6e4) return; noStoreAt = Date.now(); toast("폰에 저장 공간이 모자라서 기록을 저장하지 못했어요. 설정에서 '남겨 둔 영상 지우기'를 누르거나 폰의 공간을 비워 주세요."); }
window.addEventListener("tennis-nostore", noStore);
const saveFail = (what) => (e) => { console.warn(what, e); if (e && /Quota/i.test(e.name + e.message)) noStore(); };
window.addEventListener("error", (e) => toast("오류: " + (e.message || e)));
window.addEventListener("unhandledrejection", (e) => { const m = (e.reason && e.reason.message) || String(e.reason); if (m !== STOPPED) toast("오류: " + m); });

// ---------- 결과 화면 (모바일) ----------
// 점수·피드백은 리포트(report_template.html) 계산을 보이지 않게 돌려 받은 요약을 그대로 씀
let sess = null, sessDate = "", sessKey = "";
const okItems = () => items.filter(x => x.D && x.D.shots.length);
const noImgs = (D) => ({ ...D, shots: D.shots.map(s => ({ ...s, imgs: {} })) });
async function summaryHTML() {
  const ok = okItems();
  const ex = { tasks: curTasks(), hcm: settings.heightCm || null, sum: true };  // sum = 요약만 계산(샷 카드는 안 그림)
  return ok.length === 1 ? reportHTML({ ...noImgs(ok[0].D), ...ex }) : combinedHTML(ok.map(x => noImgs(slim(x.D))), title, ex);
}
// 연습·게임 (2026-12-26, 성장 비교용): 랠리를 찾으면서 화면을 봤거나 '경기 영상이에요'를 직접 바꿨으면 그 값, 아니면 결과로 짐작(growth.js modeInfo)
function sessMode() {
  if (!match || match.isMatch == null) return {};
  const told = match.isMatch !== match.isMatch0; return told || match.by ? { mode: match.isMatch ? "game" : "prac", modeBy: told ? "user" : "video" } : {};
}
let openRun = 0;
async function openSession(refresh = false, stored = false) {  // stored = 저장된 결과를 연 것(묶음을 다시 저장하지 않음)
  const ok = okItems(), my = ++openRun, c = { key: sessKey, title, date: sessDate, short: match ? "경기 결과" : (restoredShort || "오늘의 스윙").replace("리포트", "결과"), md: sessMode(), kind: match || items.some(x => /^r:/.test(x.ck || "")) ? "match" : "clips", all: items, stopped };  // 계산하는 동안 다른 결과를 열어도 이 결과는 제 이름으로 저장되게
  if (!ok.length) { showResults(); return; }
  if (!refresh) {
    $("sess").hidden = false; document.body.style.overflow = "hidden"; $("sess").scrollTo(0, 0);
    $("sessBody").innerHTML = `<p class="muted" style="padding:40px 0;text-align:center">결과 정리하는 중…</p>`;
  }
  try {
    const summary = await reportSummary(await summaryHTML());
    const s = { name: settings.name || "", key: c.key, title: ok.length === 1 ? ok[0].label : c.title, titleShort: c.short, date: c.date, items: ok, summary, rule: await ruleId(), ...c.md };
    const e = makeEntry(s);
    s.prev = prevEntry(e);
    saveEntry(e); homeCards();
    if (!stored && !refresh) sessionSave(c, ok).catch(saveFail("결과 묶음 저장 실패"));
    if (my !== openRun) return;  // 그 사이 다른 결과를 열었음
    sess = s; renderSession(sess, hooks);
    if (!c.stopped || !lastRec || lastRec.sessKey !== c.key) {  // 멈춘 분석은 이어서 할 수 있게 '중간' 기록을 남겨 둠
      lastRec = { savedAt: Date.now(), title: c.title, sessDate: c.date, sessKey: c.key, short: s.titleShort, items: ok.map(recItem) };
      lastPut(lastRec).catch(saveFail("지난 결과 저장 실패"));
    }
    saveVideos(ok).catch(e => console.warn("영상 남기기 실패", e));
  } catch (err) {
    console.error(err); if (my !== openRun) return;
    $("sessBody").innerHTML = `<div class="card"><h2>결과를 정리하지 못했어요</h2><p class="muted">${esc(err.message)}</p><button class="btn" id="sRetry">다시 시도</button></div>`;
    $("sRetry").onclick = () => openSession(false, stored);
  }
}
const hooks = {
  refresh: () => openSession(true),  // 샷 종류를 고치면 점수·요약 다시
  coach: (ci = null, i = null) => { if (!sess) return; if (okItems().some(x => !x.url)) { needVideo(); return; } document.querySelectorAll(".bottom").forEach(b => { b.hidden = true; b.querySelectorAll("video").forEach(v => v.pause()); }); $("dim").hidden = true;
    openCoach(sess, (k) => { const x = okItems()[k]; return { D: x.D, url: x.url, label: x.label }; }, ci == null ? null : { ci, i }); },
  reel: () => { if (!sess) return; if (okItems().some(x => !x.url)) { needVideo(); return; }
    openReel(sess, (k) => { const x = okItems()[k]; return { D: x.D, url: x.url, label: x.label, video: () => videoOf(x) }; }, toast); },
  shotImg: (ci, i) => {
    const x = okItems()[ci], s = x && x.D.shots[i];
    if (!s) return null;
    const im = s.imgs || {}, v = im[s.contact] || im[s.contact_auto] || im[s.backswing_auto] || Object.values(im)[0];
    return v ? "data:image/jpeg;base64," + v : null;
  },
  hasVideo: (ci) => !!(okItems()[ci] && okItems()[ci].url),
  play: (v, ci, i, { pre = 1.2, post = 0.6, rate = 0.5 } = {}) => {  // 접촉 1.2초 전 ~ 0.6초 후, 0.5배속 (리포트 ▶ 영상과 같음)
    if (!okItems()[ci].url) { needVideo(); return; }
    const x = okItems()[ci], D = x.D, tc = (D.t0 || 0) + D.ts[D.shots[i].contact];
    const go = () => { v.currentTime = Math.max(0, tc - pre); v.playbackRate = rate; v.play().catch(() => {}); };
    v.ontimeupdate = () => { if (v.currentTime >= tc + post) v.pause(); };
    if (v.getAttribute("src") !== x.url) { v.src = x.url; v.addEventListener("loadedmetadata", go, { once: true }); } else go();
  },
};
$("sClose").onclick = () => { $("sess").hidden = true; document.body.style.overflow = ""; showResults(); };
$("sShare").onclick = () => { if (sess) openShare(sess, hooks).catch(e => toast("공유 이미지를 못 만들었어요: " + e.message)); };

async function videoOf(x) {  // 지난 결과: 저장한 영상을 다시 엶
  if (!x.V && x.vfile) { const V0 = await openVideo(x.vfile); x.V = x.seg ? segment(V0, x.seg[0], x.seg[1]) : V0; }
  return x.V;
}

// ---------- 뒤로가기 (2026-12-20, 사용자 요청: 분석 후 폰 뒤로가기를 누르면 페이지를 떠나 결과가 다 사라졌음) ----------
// 화면(결과·코칭·아래 시트)이 열려 있거나 분석 중이거나 홈에 결과가 있으면 history에 표시 하나를 넣어 둠.
// 뒤로가기 = 맨 위 화면 닫기. 분석 중이면 그대로, 홈이면 '한 번 더 누르면 나가요' 안내 후 다음 뒤로가기에 나감.
const LAYERS = [  // 위에 있는 것부터 [열려 있나, 닫기]
  [() => !$("whoSheet").hidden, () => $("wBack").click()],
  [() => [...document.querySelectorAll(".bottom")].some(b => !b.hidden), () => $("dim").click()],
  [() => !$("coach").hidden, () => { const b = $("cClose"); if (b) b.click(); else $("coach").hidden = true; }],
  [() => !$("reel").hidden, () => $("rClose").click()],
  [() => !$("sess").hidden, () => $("sClose").click()],
];
let guarded = false, skipPop = 0, exitArmed = false;
const homeState = () => !$("rallyCard").hidden || !$("results").hidden;
const needGuard = () => busy || LAYERS.some(([open]) => open()) || homeState();
function guardCheck() {
  if (needGuard()) { if (!guarded) { history.pushState({ tennisGuard: 1 }, ""); guarded = true; exitArmed = false; } }
  else if (guarded) { guarded = false; skipPop++; history.back(); }  // 앱 안 버튼으로 다 닫음 → 넣어 둔 표시를 치움
}
window.addEventListener("popstate", () => {
  if (skipPop) { skipPop--; return; }
  guarded = false;
  const top = LAYERS.find(([open]) => open());
  if (top) { top[1](); setTimeout(guardCheck, 0); return; }
  if (busy) { toast("분석 중이에요. 그만하려면 '멈추기'를 누르세요."); guardCheck(); return; }
  if (homeState() && !exitArmed) { exitArmed = true; toast("뒤로가기를 한 번 더 누르면 앱을 나가요. 결과는 다시 열어도 '지난 분석'에 남아 있어요."); }
});
new MutationObserver(() => setTimeout(guardCheck, 0)).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"] });

// ---------- 지난 분석 결과 (이 폰 IndexedDB, 마지막 1개) ----------
// 페이지를 떠나거나 새로 열어도 결과 화면을 다시 볼 수 있음.
// 영상: 분석한 영상마다 이 폰에 남김 (keep.js '남기는 영상', 2026-12-25) → 재생·코칭·하이라이트·사진까지 그대로. 남은 것이 없으면 그 자리에서 골라 붙임(needVideo).
let restoredShort = null, lastRec = null;
const recItem = (x) => ({ label: x.label, sub: x.sub, D: { ...x.D, src: null }, vid: x.vfile ? x.vfile.name : null, seg: x.seg || null, ck: x.ck || null });
// 결과의 영상 이름표(파일 이름|크기). name = 이름표가 없던 때 저장한 마지막 결과(이름만 있음)
function vidOf(ck, name = null) { if (ck) return ck.slice(2).split("|").slice(0, 2).join("|"); return name ? Object.keys(JSON.parse(localStorage.getItem("tennis-videos") || "{}")).find(k => k.startsWith(name + "|")) || "" : ""; }
async function saveVideos(ok) {
  const files = [...new Set(ok.map(x => x.vfile).filter(Boolean))];
  holdVideos([...ok.map(x => vidOf(x.ck, x.vid)), ...files.map(fileId)]);
  if (!files.length) return;
  try { if (navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) {}  // 브라우저가 저장 공간 정리할 때 지우지 않게
  for (const f of files) { const k = await kept(f); if (!await saveVideo(k).catch(e => (console.warn(e), false))) console.warn("영상을 남기지 못함", f.name, f.size); }
}
// 영상이 남아 있지 않은 결과: 그 자리에서 영상을 골라 붙임 (이름+크기, 이름이 달라졌으면 크기로 찾음)
const NO_VIDEO = "이 결과의 영상이 폰에 남아 있지 않아요. 분석했던 영상을 한 번만 골라 주세요. 다시 분석하지 않고 바로 볼 수 있어요.";
const needVideo = () => toast(NO_VIDEO, { label: "영상 고르기", fn: () => $("file3").click() });
$("file3").onchange = (ev) => {
  const files = [...ev.target.files]; ev.target.value = ""; if (!files.length) return;
  const need = okItems().filter(x => !x.url), got = new Map();
  for (const x of need) {
    const id = vidOf(x.ck, x.vid), at = id.lastIndexOf("|"), name = id.slice(0, at), size = +id.slice(at + 1);
    const f = files.find(f => fileId(f) === id) || files.find(f => f.size === size) || (!id && x.vid && files.find(f => f.name === x.vid)); if (!f) continue;
    if (!got.has(f)) got.set(f, id && f.name !== name ? new File([f], name, { type: f.type, lastModified: f.lastModified }) : f);
    x.vfile = got.get(f); x.url = urlOf(x.vfile); x.V = null;
  }
  if (!got.size) { toast("이 결과를 분석했던 영상이 아니에요. 같은 영상을 골라 주세요.", { label: "다시 고르기", fn: () => $("file3").click() }); return; }
  const fs = [...got.values()], left = okItems().filter(x => !x.url).length;
  keepFiles(fs, [...items.map(x => x.vfile), ...picked, match && match.file, found && found.file].filter(Boolean)); fs.forEach(swapKept);
  saveVideos(okItems()).catch(e => console.warn("영상 남기기 실패", e));
  if (left) toast(`영상 ${left}개를 더 골라 주세요.`, { label: "영상 고르기", fn: () => $("file3").click() }); else toastOk("영상을 찾았어요. 이제 코칭과 하이라이트를 볼 수 있어요.");
};
// 여러 영상을 분석하는 중에는 영상 하나가 끝날 때마다 저장 → 브라우저가 꺼져도 끝낸 것은 남고, 같은 영상을 다시 고르면 거기부터 이어서
function savePartial(total) {
  lastRec = { savedAt: Date.now(), title: title || `${sessDate} 영상 ${total}개`, sessDate, sessKey, short: match ? "경기 결과" : null, partial: true, total, items: okItems().map(recItem) };
  lastPut(lastRec).catch(e => console.warn("중간 저장 실패", e));
}
// ---------- 분석 결과 보관함 (2026-12-20, 사용자 요청 '분석한 결과를 원할 때 다시 찾기') ----------
// clips: 영상(랠리)마다 결과 {label, sub, D(사진 샷마다 2장), seg, savedAt}, 키 = 파일 이름+크기(+랠리 구간). 'm:파일' = 경기 영상의 랠리 찾기 결과.
// sessions: 분석 한 번(결과 화면 하나) {title, sessDate, short, kind, fid, clipKeys}, 키 = 기록(tennis-history)의 key와 같음 → 기록 탭에서 '결과 보기'.
// 영상 파일 자체는 keep.js가 따로 남김(파일 이름+크기로 찾음).
const clipKey = (f, seg = null) => seg ? `r:${fileId(f)}|${seg[0].toFixed(2)}|${seg[1].toFixed(2)}` : `c:${fileId(f)}`;
async function libPut(store, key, v) { const db = await lastDB(); return new Promise((ok, no) => { const tx = db.transaction(store, "readwrite"); tx.objectStore(store).put(v, key); tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); }); }
async function libGet(store, key) { const db = await lastDB(); return new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).get(key); r.onsuccess = () => ok(r.result || null); r.onerror = () => no(r.error); }); }
async function libAll(store) {
  const db = await lastDB(), out = [];
  return new Promise((ok, no) => { const r = db.transaction(store).objectStore(store).openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return ok(out); out.push({ ...c.value, key: c.key }); c.continue(); }; r.onerror = () => no(r.error); });
}
async function libDel(store, keys) { const db = await lastDB(); return new Promise((ok, no) => { const tx = db.transaction(store, "readwrite"); keys.forEach(k => tx.objectStore(store).delete(k)); tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); }); }
function clipSave(x) { if (x && x.ck && x.D) libPut("clips", x.ck, { label: x.label, sub: x.sub, D: { ...x.D, src: null }, seg: x.seg || null, savedAt: Date.now() }).catch(saveFail("결과 저장 실패")); if (x && x.vfile && x.D && x.D.shots.length) saveVideo(x.vfile, true).catch(() => {}); }
async function sessionSave(c, ok) {
  const keys = c.all.filter(x => x.D && x.ck).map(x => x.ck);
  if (!keys.length) return;
  const f = ok[0].vfile;
  await libPut("sessions", c.key, { savedAt: Date.now(), title: c.title, sessDate: c.date, short: c.short, kind: c.kind, fid: f ? fileId(f) : null, clipKeys: keys });
}
// 저장된 결과 열기. file = 사용자가 방금 고른 영상(있으면 재생·코칭용), 없으면 마지막 분석 영상이 저장돼 있으면 그것
async function openStored(rec, file = null) {
  if (waitBusy()) return;
  const got = await Promise.all(rec.clipKeys.map(async k => [k, await libGet("clips", k).catch(() => null)]));
  const recs = got.filter(([, x]) => x);
  if (!recs.length) { toast("저장된 결과를 찾지 못했어요. 영상을 다시 분석해 주세요."); return; }
  const ids = recs.map(([k]) => vidOf(k)), vm = await loadVideos(ids);  // 영상: 방금 고른 파일, 없으면 이 폰에 남긴 것
  if (file) vm.set(fileId(file), file);
  if (busy) return;
  items = recs.map(([k, x]) => { const vf = vm.get(vidOf(k)) || null; return { label: x.label, sub: x.sub, D: x.D, seg: x.seg, V: null, vfile: vf, url: vf ? urlOf(vf) : null, ck: k }; });
  title = rec.title || ""; sessDate = rec.sessDate || ""; sessKey = rec.key; restoredShort = rec.short || null; match = null; stopped = false;
  $("lastCard").hidden = true; showResults(); openSession(false, true);
}
// 기록 탭: 결과가 저장된 기록에 '결과 보기'
async function showHistory() {
  let ss = []; try { ss = await libAll("sessions"); } catch (e) { console.warn(e); }
  const byKey = new Map(ss.map(s => [s.key, s]));
  renderHistory(renderHomeTasks, {
    has: (k) => byKey.has(k) || (lastRec && !lastRec.partial && lastRec.sessKey === k),
    open: (k) => { if (byKey.has(k)) openStored(byKey.get(k)); else $("lastOpen").click(); },
    photo: async (ref) => {  // 그때와 지금: 저장된 결과에서 공 맞힌 순간 사진 1장
      const r = await libGet("clips", ref.ck).catch(() => null), s = r && r.D.shots[ref.i]; if (!s) return null;
      const im = s.imgs || {}, v = im[s.contact] || im[s.contact_auto] || Object.values(im)[0];
      return v ? "data:image/jpeg;base64," + v : null;
    },
    del: (k) => {
      const s = byKey.get(k); if (s) libDel("sessions", [k]).catch(() => {});
      // 지운 기록이 '지난 분석'이나 홈의 결과를 다시 열 때 되살아나지 않게 (2027-01-02). 중간에 멈춘 분석은 이어서 할 수 있게 둠
      if (lastRec && lastRec.sessKey === k && !lastRec.partial) { lastRec = null; $("lastCard").hidden = true; libDel("last", ["sess"]).catch(() => {}); }
      if (sessKey === k && !busy && items.length) { items = []; showResults(); }
    },  // 영상별 결과는 남김(같은 영상을 고르면 바로 열림)
  });
}
async function lastPut(v) { const db = await lastDB(); return new Promise((ok, no) => { const tx = db.transaction("last", "readwrite"); tx.objectStore("last").put(v, "sess"); tx.oncomplete = () => ok(); tx.onerror = () => no(tx.error); }); }
async function lastGet() { const db = await lastDB(); return new Promise((ok, no) => { const r = db.transaction("last").objectStore("last").get("sess"); r.onsuccess = () => ok(r.result || null); r.onerror = () => no(r.error); }); }
function showLast() {
  if (!lastRec || items.length || busy) return;
  const n = lastRec.items.length, sh = lastRec.items.reduce((a, x) => a + x.D.shots.length, 0), d = new Date(lastRec.savedAt);
  $("lastSum").textContent = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} · 영상 ${lastRec.partial ? `${n}/${lastRec.total}` : n}개 · 샷 ${sh}개`;
  $("lastNote").textContent = lastRec.partial ? "분석이 중간에 멈췄어요. 끝낸 영상까지는 볼 수 있고, 같은 영상을 다시 고르면 멈춘 곳부터 이어서 분석해요."
    : lastRec.items.every(x => hasVideo(vidOf(x.ck, x.vid))) ? "점수와 영상, 코칭까지 그대로 다시 볼 수 있어요."
    : "점수를 다시 볼 수 있어요. 코칭과 하이라이트는 영상을 한 번 골라 주면 나와요.";
  $("lastCard").hidden = false;
}
$("lastOpen").onclick = async () => {
  if (!lastRec || waitBusy()) return;
  const vm = await loadVideos(lastRec.items.map(x => vidOf(x.ck, x.vid))); if (busy) return;
  items = lastRec.items.map(x => { const f = vm.get(vidOf(x.ck, x.vid)); return { ...x, url: f ? urlOf(f) : null, V: null, vfile: f || null }; }); title = lastRec.title || ""; sessDate = lastRec.sessDate || ""; sessKey = lastRec.sessKey || "";
  restoredShort = lastRec.short || null; match = null; stopped = !!lastRec.partial;  // 중간 기록은 덮어쓰지 않음(이어서 분석용)
  $("lastCard").hidden = true; showResults(); openSession();
};
// ---------- 옛 기록 다시 채점 (2026-12-22) ----------
// 채점 기준(리포트 양식)이 바뀌면 옛 점수와 새 점수를 비교할 수 없음(12/21에 기준을 엄격하게 바꿔서 실력이 그대로여도 점수가 떨어져 보였음).
// → 저장된 결과(자세·공 위치)로 점수·판정만 다시 계산해 기록을 바꿔 씀. 영상 분석은 다시 안 함. 앱을 열고 잠시 뒤 하나씩, 분석·결과 화면을 쓰는 중이면 쉼.
async function rescore() {
  const rule = await ruleId(), S = new Map((await libAll("sessions")).map(s => [s.key, s]));
  if (fillClipKeys(new Map([...S].map(([k, s]) => [k, s.clipKeys])))) { renderHomeTasks(); if (!$("tab-hist").hidden) showHistory(); }  // 영상 이름표가 없던 기록에 채움(겹치는 기록 찾기, 2026-12-26)
  const idle = async () => { while (busy || !$("sess").hidden) await new Promise(r => setTimeout(r, 2000)); };
  let n = 0, more = 0;
  for (const h of loadHistory().filter(e => (e.rule !== rule || !e.pro) && S.has(e.key))) {  // pro 없음 = 선수와 비교가 기록 탭으로 오기 전 기록 (2026-12-31)
    await idle();
    try {
      const recs = (await Promise.all(S.get(h.key).clipKeys.map(async k => { const x = await libGet("clips", k); return x && { ...x, ck: k }; }))).filter(x => x && x.D.shots.length);
      if (!recs.length || recs.length < S.get(h.key).clipKeys.length && recs.reduce((a, x) => a + x.D.shots.length, 0) < h.shots) continue;  // 일부 영상 결과가 없으면 그대로 둠
      const ex = { tasks: curTasks(), hcm: settings.heightCm || null, sum: true };
      const summary = await reportSummary(recs.length === 1 ? await reportHTML({ ...noImgs(recs[0].D), ...ex }) : await combinedHTML(recs.map(x => noImgs(slim(x.D))), h.title, ex));
      if (!loadHistory().some(e => e.key === h.key)) continue;  // 그 사이 지움
      saveEntry(makeEntry({ key: h.key, date: h.date, title: h.title, items: recs, summary, rule })); saveDrills(summary.drills, summary.basis); if (h.rule !== rule) n++; else more++;
    } catch (e) { console.warn("다시 채점 실패", h.key, e); }
  }
  if (!n && !more) return;
  renderHomeTasks(); if (!$("tab-hist").hidden) showHistory();
  if (!n) return;
  toastOk(`채점 기준이 새로워져서 지난 기록 ${n}개를 같은 기준으로 다시 채점했어요.`);
}
setTimeout(() => rescore().catch(e => console.warn("다시 채점 못 함", e)), 1500);
lastGet().then(async r => { lastRec = r; await adoptVideos().catch(e => console.warn(e)); showLast(); }).catch(e => console.warn("지난 결과 읽기 실패", e));

// ---------- 개발용 ----------
// ?src=영상주소[&cmp=PC리포트][&cpu=1] : 한 클립 분석 + PC와 비교,  ?match=긴영상주소 : 랠리 찾기 화면 시험
async function devCompare(D) {
  const rep = await compareWithPC(D, Q.get("cmp"));
  $("cmpout").textContent = JSON.stringify(rep, null, 1); $("cmpout").hidden = false;
  document.body.dataset.cmp = JSON.stringify(rep); document.body.dataset.blobs = JSON.stringify(D._blobs);
}
if (Q.get("src")) {
  fetch(Q.get("src")).then(r => r.blob()).then(b => runClips([new File([b], decodeURIComponent(Q.get("src").split("/").pop().split("?")[0]), { type: "video/mp4" })]));
} else if (Q.get("match")) {
  document.querySelector("input[name=mode][value=match]").click();
  urlSource(Q.get("match")).then(s => findMatch(s, Q.get("by") || "auto"));  // &by=video = 화면으로 찾기
}
