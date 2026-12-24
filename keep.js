// 고른 영상의 임시 사본 (2026-12-24, 안드로이드에서 'The requested file could not be read'로 분석이 실패한 것).
// 안드로이드 크롬은 file.slice()로 읽을 때마다 원본을 새로 열고 읽기 권한을 다시 확인함 → 몇 분~몇십 분 걸리는 분석 도중 권한이 끊기면 실패.
// → 고르자마자 처음부터 끝까지 한 번에 이어서 읽어(파일을 한 번만 엶) 이 앱 전용 저장 공간(OPFS)에 사본을 만들고, 분석·재생은 사본으로.
// 공간이 모자라거나 못 만들면 예전처럼 원본을 씀. 사본은 다른 영상을 고르거나 앱을 다시 열 때 지움. 폰 밖으로는 안 나감.
const ROOT = "keep", ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, LOCK = "tennis-keep-";
const ON = /Android/i.test(navigator.userAgent) && !!(navigator.storage && navigator.storage.getDirectory && navigator.locks && window.FileSystemFileHandle && "createWritable" in FileSystemFileHandle.prototype);
const recs = [];  // { src(고른 파일), file(사본), got(읽은 바이트), bad(못 읽음), done, p }
let line = Promise.resolve(), no = 0;
const wait = (ms) => new Promise(r => setTimeout(r, ms));
export const isReadErr = (e) => !!e && (e.name === "NotReadableError" || e.name === "NotFoundError" || /could not be read/i.test(e.message || ""));

if (ON) {  // 이 화면이 살아 있는 동안 자물쇠를 쥠 → 자물쇠 없는 폴더 = 닫힌 화면이 남긴 사본이라 지움
  line = new Promise(ok => navigator.locks.request(LOCK + ID, () => { ok(); return new Promise(() => {}); }).catch(ok)).then(async () => {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true });
    const live = new Set((await navigator.locks.query()).held.map(l => l.name));
    const old = []; for await (const n of root.keys()) if (!live.has(LOCK + n)) old.push(n);
    for (const n of old) await root.removeEntry(n, { recursive: true }).catch(() => {});
  }).catch(e => console.warn("옛 사본 정리 실패", e));
}
const dir = async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true })).getDirectoryHandle(ID, { create: true });

async function copy(r) {
  const size = r.src.size, e = await navigator.storage.estimate();
  if (size * 1.15 + 3e8 > e.quota - e.usage) return;  // 공간이 모자람 → 원본 그대로
  for (let k = 0; k < 3 && !r.drop; k++) {
    if (k) await wait(k * 700);
    let w = null, rd = null; r.got = 0;
    try {
      const h = await (await dir()).getFileHandle(r.name, { create: true });
      w = await h.createWritable(); rd = r.src.stream().getReader();
      let part = [], n = 0;
      while (true) {
        const { done, value } = await rd.read().catch(e => { throw new DOMException(e.message, "NotReadableError"); });  // 이어 읽다 막히면 크롬은 'network error'로만 알려 줌
        if (r.drop) throw new Error("drop");
        if (value) { part.push(value); n += value.length; r.got += value.length; }
        if (n && (done || n >= 8 << 20)) { await w.write(new Blob(part)); part = []; n = 0; }
        if (done) break;
      }
      if (r.got !== size) throw new DOMException(`읽은 크기가 다름 ${r.got}/${size}`, "NotReadableError");
      await w.close(); w = null;
      r.file = new File([await h.getFile()], r.src.name, { type: r.src.type, lastModified: r.src.lastModified }); r.bad = false;
      return;
    } catch (err) {
      if (rd) rd.cancel().catch(() => {});
      if (w) await w.abort().catch(() => {});
      await (await dir()).removeEntry(r.name).catch(() => {});  // 만들다 만 빈 파일
      if (r.drop) return;
      console.warn("영상 사본 만들기 실패", err);
      if (!isReadErr(err)) return;  // 저장 쪽 문제(공간 등) → 원본 그대로
      r.bad = true;
    }
  }
}
const find = (f) => recs.find(r => r.src === f || r.file === f);
async function remove(r) { r.drop = true; recs.splice(recs.indexOf(r), 1); await r.p; await (await dir()).removeEntry(r.name).catch(() => {}); }

// 고른 영상들의 사본 만들기 시작(하나씩 차례로). used = 지금 화면에 있는 결과가 쓰는 파일(지우지 않음)
export function keepFiles(files, used = []) {
  if (!ON) return;
  const live = new Set([...files, ...used]);
  for (const r of recs.filter(r => !live.has(r.src) && !(r.file && live.has(r.file)))) line = line.then(() => remove(r)).catch(() => {}), r.drop = true;
  for (const f of files) {
    if (find(f) && !find(f).drop) continue;
    const r = { src: f, file: null, got: 0, bad: false, done: false, drop: false, name: `v${no++}` };
    r.p = line.then(() => r.drop ? null : copy(r)).catch(e => console.warn("영상 사본 만들기 실패", e)).then(() => { r.done = true; });
    recs.push(r); line = r.p;
  }
}
export const keptNow = (f) => { const r = find(f); return r && r.file || f; };
// 사본이 다 될 때까지 기다림. onWait(0~1)이 오류를 던지면(멈추기) 그대로 나감. 사본을 못 만들었으면 원본을 돌려줌
export async function kept(f, onWait = () => {}) {
  const r = find(f);
  while (r && !r.done) { onWait(f.size ? r.got / f.size : 0); await Promise.race([r.p, wait(200)]); }
  return keptNow(f);
}
// 고른 뒤 바로 알림: 끝내 못 읽었으면 true
export async function cantRead(f) { const r = find(f); if (!r) return false; await r.p; return r.bad && !r.drop; }
export const readMsg = (f) => { const r = f && find(f), mb = (x) => Math.round(x / 1e6); return `폰이 이 영상을 끝까지 읽지 못하게 막았어요. 영상을 다시 골라 주세요. 또 그러면 '파일 앱에서 고르기'로 골라 보세요.${r && r.bad ? ` (${mb(r.got)}/${mb(f.size)}MB까지 읽음)` : ""}`; };
