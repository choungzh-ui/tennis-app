// 폰 앱 화면. 분석은 pipeline.js.
import { analyze, reportHTML, compareWithPC } from "./pipeline.js?v=3cdfcdaf";

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const log = (t) => { $("status").textContent = t; };

async function run(file) {
  $("go").disabled = true; $("bar").hidden = false; $("bar").value = 0; $("result").hidden = true;
  try {
    const D = await analyze(file, { hand: $("lefty").checked ? "l" : "r", delegate: $("cpu").checked ? "CPU" : "GPU", onStatus: log, onProgress: (p) => { $("bar").value = p; }, debug: !!Q.get("cmp") });
    window.__D = D;
    const kinds = {}; D.shots.forEach(s => kinds[s.kind] = (kinds[s.kind] || 0) + 1);
    log(`완료: ${D.meta.sec}초 걸림 · 선수 검출 ${Math.round(D.meta.cover * 100)}% · 스윙 ${D.shots.length}개 (${Object.entries(kinds).map(([k, v]) => k + " " + v).join(", ") || "없음"})`);
    const html = await reportHTML({ ...D, src: URL.createObjectURL(file) });
    $("frame").src = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    $("result").hidden = false;
    $("save").onclick = async () => {
      const keep = await reportHTML({ ...D, src: file.name });  // 저장본은 같은 폴더의 영상 파일 이름으로
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([keep], { type: "text/html" }));
      a.download = `${D.video}_분석.html`; a.click();
    };
    if (Q.get("cmp")) {
      const rep = await compareWithPC(D, Q.get("cmp"));
      $("cmpout").textContent = JSON.stringify(rep, null, 1); $("cmpout").hidden = false;
      document.body.dataset.cmp = JSON.stringify(rep); document.body.dataset.blobs = JSON.stringify(D._blobs);
    }
  } catch (e) {
    console.error(e); log("오류: " + e.message);
  } finally { $("go").disabled = false; }
}

$("go").onclick = () => { const f = $("file").files[0]; if (f) run(f); else log("영상을 먼저 골라 주세요."); };
$("file").onchange = () => { const f = $("file").files[0]; if (f) log(`${f.name} · ${(f.size / 1e6).toFixed(1)}MB`); };
if (Q.get("src")) {  // 개발용: ?src=영상주소[&cmp=PC리포트주소][&cpu=1]
  if (Q.get("cpu")) $("cpu").checked = true;
  fetch(Q.get("src")).then(r => r.blob()).then(b => run(new File([b], decodeURIComponent(Q.get("src").split("/").pop()), { type: "video/mp4" })));
}

