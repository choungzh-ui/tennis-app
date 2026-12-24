// 홈 화면 앱(설치)용 최소 서비스 워커 (2026-12-19). 아무것도 캐시하지 않고 그대로 네트워크로 보냄
// → 고친 코드가 옛 캐시에 묶이는 일이 없음(오프라인은 안 됨). 일부 브라우저가 설치 버튼을 띄우는 조건을 맞추는 용도.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// 갤러리 → 공유 → 테니스 코치 (2026-12-24, manifest의 share_target): 받은 영상은 저장하지 않고, 새로 열린 앱 화면이 '받을 준비 됐어요'라고 하면 그대로 건네줌
let shared = null;
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "POST" || !new URL(e.request.url).pathname.endsWith("/share")) return;
  let done; const taken = new Promise(r => { done = r; });
  shared = { files: e.request.formData().then(d => d.getAll("video").filter(f => f && f.size)), done };
  shared.files.catch(() => {});
  e.respondWith(Response.redirect(new URL("./?shared=1", self.location.href).href, 303));
  e.waitUntil(Promise.race([taken, new Promise(r => setTimeout(r, 120000))]));  // 건네줄 때까지 이 일꾼이 꺼지지 않게
});
self.addEventListener("message", (e) => {
  if (e.data !== "share-ready") return;
  const s = shared; shared = null;
  e.waitUntil((s ? s.files : Promise.resolve([])).then(files => e.source.postMessage({ type: "shared", files }), () => e.source.postMessage({ type: "shared", files: [] })).then(() => s && s.done()));
});
