// 홈 화면 앱(설치)용 최소 서비스 워커 (2026-12-19). 아무것도 캐시하지 않고 그대로 네트워크로 보냄
// → 고친 코드가 옛 캐시에 묶이는 일이 없음(오프라인은 안 됨). 일부 브라우저가 설치 버튼을 띄우는 조건을 맞추는 용도.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
