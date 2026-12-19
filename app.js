// 폰 앱 화면. 분석은 pipeline.js, 랠리 찾기는 rally.js. 측정 계산은 여기서 하지 않는다.
import { analyze, reportHTML, combinedHTML, slim, photos, openVideo, segment, urlSource, compareWithPC } from "./pipeline.js?v=226cf344";
import { findRallies, clock } from "./rally.js?v=226cf344";
import { reportSummary, renderSession, openShare, renderHistory, makeEntry, saveEntry, prevEntry, videoDate } from "./results.js?v=226cf344";

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const esc = (x) => String(x).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ---------- 설정 (이 폰 localStorage) ----------
const SET_KEY = "tennis-app-settings";
let settings = { hand: "r", delegate: "GPU" };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SET_KEY) || "{}")); } catch (e) {}
function bindSettings() {
  for (const k of ["hand", "delegate"]) {
    document.querySelectorAll(`input[name=${k}]`).forEach(r => {
      r.checked = r.value === settings[k];
      r.onchange = () => { settings[k] = r.value; localStorage.setItem(SET_KEY, JSON.stringify(settings)); $("setSaved").textContent = "저장했어요."; };
    });
  }
  const fixKeys = () => Object.keys(localStorage).filter(k => k.startsWith("tennis-fix-"));
  const show = () => { const n = fixKeys().length; $("fixInfo").textContent = n ? `영상 ${n}개에 고친 내용(공 위치·샷 종류 등)이 저장돼 있어요.` : "저장된 고친 내용이 없어요."; $("clearFix").disabled = !n; };
  $("clearFix").onclick = () => { if (confirm("고친 내용을 모두 지울까요? 되돌릴 수 없어요.")) { fixKeys().forEach(k => localStorage.removeItem(k)); show(); } };
  show();
}

// ---------- 탭 ----------
function tab(name) {
  document.querySelectorAll(".tabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === name));
  for (const t of ["home", "hist", "guide", "set"]) $("tab-" + t).hidden = t !== name;
  if (name === "set") bindSettings();
  if (name === "hist") renderHistory();
  window.scrollTo(0, 0);
}
document.querySelectorAll(".tabs button").forEach(b => b.onclick = () => tab(b.dataset.tab));
$("toGuide").onclick = () => tab("guide");

// ---------- 영상 고르기 ----------
const mode = () => document.querySelector("input[name=mode]:checked").value;
let picked = [];
document.querySelectorAll("input[name=mode]").forEach(r => r.onchange = () => {
  document.querySelectorAll(".mode").forEach(m => m.classList.toggle("on", m.contains(document.querySelector("input[name=mode]:checked"))));
  $("file").multiple = mode() === "clips";
  $("go").textContent = mode() === "clips" ? "분석 시작" : "랠리 찾기";
  $("fileInfo").textContent = mode() === "clips" ? "갤러리에서 고르세요 (여러 개 가능)" : "경기 전체 영상 하나를 고르세요 (소리가 녹음돼 있어야 해요)";
  picked = []; $("file").value = ""; $("dropTxt").textContent = "영상 고르기"; $("go").disabled = true;
});
$("file").onchange = () => {
  picked = [...$("file").files];
  if (mode() === "match") picked = picked.slice(0, 1);
  const mb = picked.reduce((a, f) => a + f.size, 0) / 1e6;
  $("dropTxt").textContent = picked.length ? (picked.length === 1 ? picked[0].name : `영상 ${picked.length}개`) : "영상 고르기";
  $("fileInfo").textContent = picked.length ? `${mb >= 1000 ? (mb / 1000).toFixed(1) + "GB" : mb.toFixed(0) + "MB"} · 다시 누르면 바꿀 수 있어요` : "";
  $("go").disabled = !picked.length;
};
$("go").onclick = () => { if (!picked.length) return; mode() === "clips" ? runClips(picked) : findMatch(picked[0]); };

// ---------- 진행 표시 ----------
let busy = false, stop = false, wake = null, workT0 = 0;
const STEP = [["영상 여는", "pose"], ["분석 모델", "pose"], ["자세", "pose"], ["공 찾는", "ball"], ["사진", "photo"], ["리포트", "report"]];
function setStep(s) {
  const order = ["pose", "ball", "photo", "report"], k = order.indexOf(s);
  document.querySelectorAll("#steps span").forEach(e => { const j = order.indexOf(e.dataset.s); e.className = j < k ? "done" : j === k ? "on" : ""; });
}
function status(t) {
  $("status").textContent = t;
  const m = STEP.find(([p]) => t.replace(/^\d+\/\d+ · /, "").startsWith(p)); if (m) setStep(m[1]);
}
const setBar = (p) => { $("barFill").style.width = (Math.max(0, Math.min(1, p)) * 100).toFixed(1) + "%"; };
async function startWork(t, steps = true) {
  busy = true; stop = false; workT0 = performance.now();
  $("work").hidden = false; $("workTitle").textContent = t; $("steps").hidden = !steps; setBar(0); status("");
  $("go").disabled = true; $("goRally").disabled = true; $("cancel").disabled = false;
  $("work").scrollIntoView({ behavior: "smooth", block: "start" });
  try { wake = await navigator.wakeLock.request("screen"); } catch (e) { wake = null; }
}
function endWork() {
  busy = false; $("work").hidden = true; $("go").disabled = !picked.length; $("goRally").disabled = false;
  if (wake) { wake.release().catch(() => {}); wake = null; }
}
document.addEventListener("visibilitychange", async () => { if (busy && document.visibilityState === "visible" && !wake) { try { wake = await navigator.wakeLock.request("screen"); } catch (e) {} } });
$("cancel").onclick = () => { stop = true; $("cancel").disabled = true; status("멈추는 중… (분석한 영상은 결과에 남아요)"); };
const STOPPED = "STOPPED";
const fmtSec = (s) => s >= 90 ? `${Math.round(s / 60)}분` : `${Math.max(1, Math.round(s))}초`;

// ---------- 결과 ----------
// item = { label, sub, D(사진은 2장만), V(사진을 다시 만들 때), url(영상 재생용), full(사진 다 있는 D, 영상 하나일 때만), err }
let items = [], title = "", lastSec = 0, stopped = false;
const fileURLs = new Map();
const urlOf = (f) => { if (!fileURLs.has(f)) fileURLs.set(f, f.url || URL.createObjectURL(f.file || f)); return fileURLs.get(f); };
const kindsTxt = (D) => { const k = {}; D.shots.forEach(s => k[s.kind] = (k[s.kind] || 0) + 1); return Object.entries(k).map(([a, b]) => `${a} ${b}`).join(" · "); };

async function analyzeInto(V, name, i, N, extra = {}) {
  const base = i / N, span = 1 / N;
  const D = await analyze(V, {
    name, hand: settings.hand, delegate: Q.get("cpu") ? "CPU" : settings.delegate, debug: !!Q.get("cmp"),
    onStatus: (t) => status((N > 1 ? `${i + 1}/${N} · ` : "") + t),
    onProgress: (p) => {
      if (stop) throw new Error(STOPPED);
      const done = base + span * 0.85 * p, el = (performance.now() - workT0) / 1000;
      setBar(done);
      if (done > 0.02) $("workTitle").textContent = `분석 중 · 남은 시간 약 ${fmtSec(el / done * (1 - done))}`;
    },
  });
  Object.assign(D.meta, extra);
  setBar(base + span);
  return D;
}
function keep(D, V, url, label, sub) {
  D.src = url;
  items.push({ label, sub, D: { ...D, shots: slim(D).shots }, V, url });  // 3D 관절은 남기고 사진만 2장 (폰 메모리)
}

async function runClips(files) {
  await startWork("분석 준비 중");
  items = []; match = null; title = files.length > 1 ? `${new Date().toISOString().slice(0, 10)} 영상 ${files.length}개` : "";
  for (let i = 0; i < files.length && !stop; i++) {
    const f = files[i], name = f.name.replace(/\.[^.]+$/, "");
    try {
      const V = await openVideo(f);
      const D = await analyzeInto(V, name, i, files.length);
      keep(D, V, urlOf(f), name, `${(D.n / D.fps).toFixed(0)}초`);
      if (files.length === 1) items[0].full = D;
    } catch (e) {
      if (e.message === STOPPED) break;
      console.error(e); items.push({ label: name, err: e.message });
    }
  }
  finish();
  if (Q.get("cmp") && items[0] && items[0].full) devCompare(items[0].full);
  sessDate = videoDate(files[0].name, files[0].lastModified);
  sessKey = "clips:" + files.map(f => f.name).sort().join("|");
  openSession();
}
function finish() { stopped = stop; lastSec = (performance.now() - workT0) / 1000; endWork(); showResults(); }

// ---------- 경기 전체 영상: 랠리 찾기 ----------
let match = null;  // { V, file, stem, segs, dur, dropped }
async function findMatch(f) {
  await startWork("랠리 찾는 중", false);
  $("rallyCard").hidden = true; $("results").hidden = true;
  try {
    const V = await openVideo(f);
    status(`영상 ${(V.dur / 60).toFixed(1)}분 · 소리 읽는 중…`);
    const r = await findRallies(V, { onStatus: (t) => status(`영상 ${(V.dur / 60).toFixed(1)}분 · ${t}`), onProgress: (p) => { if (stop) throw new Error(STOPPED); setBar(p); } });
    match = { V, file: f, stem: (f.name || V.name).replace(/\.[^.]+$/, ""), ...r };
    endWork(); showRallies();
  } catch (e) {
    endWork();
    if (e.message !== STOPPED) { console.error(e); alert("랠리를 찾지 못했어요: " + e.message); }
  }
}
function showRallies() {
  const { segs, dur, dropped } = match;
  $("rallyCard").hidden = false;
  const tot = segs.reduce((a, s) => a + s.b - s.a, 0);
  $("rallySum").textContent = `${segs.length}개 · ${(tot / 60).toFixed(1)}분 (전체의 ${Math.round(tot / dur * 100)}%)`;
  $("rallyNote").textContent = segs.length ? "타구음이 5초 안에 3번 이상 이어진 구간이에요. ▶로 확인하고 랠리가 아닌 것(공 줍기·걸어오기)은 체크를 빼세요."
    + (dropped ? ` 라켓 소리가 없는 구간 ${dropped}개는 미리 뺐어요.` : "") : "랠리를 못 찾았어요. 소리가 녹음되지 않았거나 너무 작을 수 있어요.";
  $("rallyList").innerHTML = segs.map((s, i) => `<li><input type="checkbox" id="rs${i}" checked>
    <label class="grow" for="rs${i}"><div class="t">랠리 ${String(i + 1).padStart(2, "0")} <span class="s">${clock(s.a)} ~ ${clock(s.b)}</span></div>
    <div class="s">${(s.b - s.a).toFixed(0)}초 · 타구음 ${s.hits}번${s.racket < 2 ? ' <span class="chip warn">라켓 소리 적음</span>' : ""}</div></label>
    <button class="btn sm" data-play="${i}" aria-label="랠리 ${i + 1} 미리 보기">▶</button></li>`).join("");
  const upd = () => {
    const sel = segs.filter((_, i) => $("rs" + i).checked), sec = sel.reduce((a, s) => a + s.b - s.a, 0);
    $("goRally").textContent = sel.length ? `선택한 랠리 ${sel.length}개 분석 (영상 ${(sec / 60).toFixed(1)}분)` : "랠리를 골라 주세요";
    $("goRally").disabled = !sel.length || busy;
  };
  segs.forEach((_, i) => $("rs" + i).onchange = upd);
  const setAll = (fn) => { segs.forEach((_, i) => $("rs" + i).checked = fn(i)); upd(); };
  $("selAll").onclick = () => setAll(() => true); $("selNone").onclick = () => setAll(() => false); $("sel10").onclick = () => setAll(i => i < 10);
  document.querySelectorAll("[data-play]").forEach(b => b.onclick = () => preview(segs[+b.dataset.play]));
  upd();
  $("rallyCard").scrollIntoView({ behavior: "smooth", block: "start" });
}
function preview(s) {
  const v = $("prev");
  v.hidden = false;
  const go = () => { v.currentTime = s.a; v.play().catch(() => {}); };
  v.ontimeupdate = () => { if (v.currentTime >= s.b) v.pause(); };
  if (!v.getAttribute("src")) { v.src = urlOf(match.file); v.addEventListener("loadedmetadata", go, { once: true }); }
  else go();
}
$("goRally").onclick = async () => {
  const sel = match.segs.map((s, i) => ({ ...s, no: i + 1 })).filter(s => $("rs" + (s.no - 1)).checked);
  $("prev").pause();
  await startWork("분석 준비 중");
  items = []; title = match.stem;
  for (let i = 0; i < sel.length && !stop; i++) {
    const s = sel[i], no = String(s.no).padStart(2, "0");
    try {
      const V = segment(match.V, s.a, s.b);
      const D = await analyzeInto(V, `${match.stem}_랠리${no}`, i, sel.length, { rally: s.no, start: clock(s.a) });
      keep(D, V, urlOf(match.file), `랠리 ${no}`, `${clock(s.a)} · ${(s.b - s.a).toFixed(0)}초`);
    } catch (e) {
      if (e.message === STOPPED) break;
      console.error(e); items.push({ label: `랠리 ${no}`, err: e.message });
    }
  }
  finish();
  sessDate = videoDate(match.stem, match.file.lastModified);
  sessKey = "match:" + match.stem + ":" + sel.map(s => s.no).join(",");
  openSession();
};

function showResults() {
  const ok = okItems();
  $("results").hidden = !items.length;
  if (!items.length) return;
  const nShots = ok.reduce((a, x) => a + x.D.shots.length, 0);
  $("resSum").textContent = `영상 ${items.length}개 · 스윙 ${nShots}개 · ${fmtSec(lastSec)} 걸림${stopped ? " · 중간에 멈춤" : ""}`;
  $("openSess").hidden = !ok.length;
  const bad = items.filter(x => x.err || !x.D.shots.length);
  $("resList").innerHTML = bad.map(x => `<li><div class="grow"><div class="t">${esc(x.label)} <span class="s">${esc(x.sub || "")}</span></div>
    <div class="s">${x.err ? `<span class="chip bad">실패</span>${esc(x.err)}` : '<span class="chip warn">스윙 없음</span>랠리가 아니거나 선수를 못 찾았어요 (결과에서 뺌)'}</div></div></li>`).join("");
}
$("openSess").onclick = () => openSession();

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
window.addEventListener("error", (e) => toast("오류: " + (e.message || e)));
window.addEventListener("unhandledrejection", (e) => { const m = (e.reason && e.reason.message) || String(e.reason); if (m !== STOPPED) toast("오류: " + m); });

// ---------- 결과 화면 (모바일) ----------
// 점수·피드백은 리포트(report_template.html) 계산을 보이지 않게 돌려 받은 요약을 그대로 씀
let sess = null, sessDate = "", sessKey = "";
const okItems = () => items.filter(x => x.D && x.D.shots.length);
const noImgs = (D) => ({ ...D, shots: D.shots.map(s => ({ ...s, imgs: {} })) });
async function summaryHTML() {
  const ok = okItems();
  return ok.length === 1 ? reportHTML(noImgs(ok[0].D)) : combinedHTML(ok.map(x => noImgs(slim(x.D))), title);
}
async function openSession(refresh = false) {
  const ok = okItems();
  if (!ok.length) { showResults(); return; }
  if (!refresh) {
    $("sess").hidden = false; document.body.style.overflow = "hidden"; $("sess").scrollTo(0, 0);
    $("sessBody").innerHTML = `<p class="muted" style="padding:40px 0;text-align:center">결과 정리하는 중…</p>`;
  }
  try {
    const summary = await reportSummary(await summaryHTML());
    sess = { key: sessKey, title: ok.length === 1 ? ok[0].label : title, titleShort: match ? "경기 리포트" : "오늘의 스윙", date: sessDate, items: ok, summary };
    const e = makeEntry(sess);
    sess.prev = prevEntry(e);
    saveEntry(e);
    renderSession(sess, hooks);
  } catch (err) {
    console.error(err);
    $("sessBody").innerHTML = `<div class="card"><h2>결과를 정리하지 못했어요</h2><p class="muted">${esc(err.message)}</p><button class="btn" id="sRetry">다시 시도</button> <button class="btn" id="sRaw">자세한 리포트 열기</button></div>`;
    $("sRetry").onclick = () => openSession(); $("sRaw").onclick = () => hooks.openDetail(0);
  }
}
const hooks = {
  openDetail: (ci) => { const x = okItems()[ci]; if (!x) return; viewStack = [{ kind: "one", i: items.indexOf(x) }]; show(viewStack[0]); },
  openAll: () => { viewStack = [{ kind: "all" }]; show(viewStack[0]); },
  shotImg: (ci, i) => {
    const x = okItems()[ci], s = x && x.D.shots[i];
    if (!s) return null;
    const im = s.imgs || {}, v = im[s.contact] || im[s.contact_auto] || im[s.backswing_auto] || Object.values(im)[0];
    return v ? "data:image/jpeg;base64," + v : null;
  },
  play: (v, ci, i) => {  // 접촉 1.2초 전 ~ 0.6초 후, 0.5배속 (리포트 ▶ 영상과 같음)
    const x = okItems()[ci], D = x.D, tc = (D.t0 || 0) + D.ts[D.shots[i].contact];
    const go = () => { v.currentTime = Math.max(0, tc - 1.2); v.playbackRate = 0.5; v.play().catch(() => {}); };
    v.ontimeupdate = () => { if (v.currentTime >= tc + 0.6) v.pause(); };
    if (v.getAttribute("src") !== x.url) { v.src = x.url; v.addEventListener("loadedmetadata", go, { once: true }); } else go();
  },
};
$("sClose").onclick = () => { $("sess").hidden = true; document.body.style.overflow = ""; showResults(); };
$("sShare").onclick = () => { if (sess) openShare(sess, hooks).catch(e => toast("공유 이미지를 못 만들었어요: " + e.message)); };

// ---------- 자세한 리포트 (기존 리포트 화면) ----------
let viewStack = [];  // [{kind: "all"} | {kind: "one", i}]
async function fullOf(x) {
  if (x.full) return x.full;
  $("vTitle").textContent = `${x.label} · 사진 만드는 중…`;
  const D = { ...x.D, shots: x.D.shots.map(s => ({ ...s })) };
  await photos(x.V, D.shots);
  return D;
}
const savedSrc = (x) => match ? match.file.name : (x.V && x.V.name) || x.label;  // 저장본은 같은 폴더의 영상 파일 이름으로
async function render(v, forSave = false) {
  if (v.kind === "all") return combinedHTML(okItems().map(x => slim({ ...x.D, src: forSave ? savedSrc(x) : x.url })), title);
  const x = items[v.i], D = await fullOf(x);
  return reportHTML({ ...D, src: forSave ? savedSrc(x) : x.url });
}
// 리포트는 srcdoc(같은 출처)로 열고, 다 그려지면 리포트가 'report-ready'를 알려 줌. 오류·시간 초과는 화면에 표시 (2026-12-19: 폰에서 빈 화면)
let frameListener = null, frameTimer = null;
function viewerError(msg, html) {
  $("vTitle").textContent = "리포트를 열지 못했어요";
  toast("리포트 오류: " + msg, html ? { label: "새 창으로 열어 보기", fn: () => window.open(URL.createObjectURL(new Blob([html], { type: "text/html" }))) } : null);
}
function loadFrame(html, name) {
  const f = $("frame");
  let ready = false;
  if (frameListener) window.removeEventListener("message", frameListener);
  frameListener = (e) => {
    if (e.source !== f.contentWindow || !e.data) return;
    if (e.data.type === "report-ready") { ready = true; $("vTitle").textContent = name; }
    else if (e.data.type === "report-error") viewerError(e.data.msg, html);
  };
  window.addEventListener("message", frameListener);
  clearTimeout(frameTimer);
  frameTimer = setTimeout(() => { if (!ready) viewerError("20초 안에 열리지 않았어요", html); }, 20000);
  f.srcdoc = html;
}
async function show(v) {
  const name = v.kind === "all" ? `종합 리포트 · ${title}` : items[v.i].label;
  $("viewer").hidden = false; document.body.style.overflow = "hidden";
  $("vBack").textContent = viewStack.length > 1 ? "← 종합으로" : "← 결과로";
  $("vTitle").textContent = name + " · 여는 중…";
  try { loadFrame(await render(v), name); }
  catch (e) { console.error(e); viewerError(e.message); }
}
window.addEventListener("message", (e) => {
  if (e.source !== $("frame").contentWindow || !e.data || e.data.type !== "open-clip") return;
  const x = okItems()[e.data.i]; if (!x) return;
  viewStack.push({ kind: "one", i: items.indexOf(x) }); show(viewStack[viewStack.length - 1]);
});
$("vBack").onclick = () => {
  viewStack.pop();
  if (viewStack.length) { show(viewStack[viewStack.length - 1]); return; }  // 종합으로 돌아가면 고친 내용을 다시 읽어 반영
  $("viewer").hidden = true; $("frame").srcdoc = "";
  if ($("sess").hidden) document.body.style.overflow = "";
  else openSession(true);  // 리포트에서 고친 내용(공 위치·샷 종류)을 결과 화면·기록에 반영
};
$("vSave").onclick = async () => {
  const v = viewStack[viewStack.length - 1]; if (!v) return;
  const html = await render(v, true);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  a.download = v.kind === "all" ? `${title}_종합.html` : `${items[v.i].D.video}_분석.html`;
  a.click();
};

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
  urlSource(Q.get("match")).then(findMatch);
}
