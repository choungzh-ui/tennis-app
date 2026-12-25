// 고른 영상의 임시 사본 (2026-12-24, 안드로이드에서 'The requested file could not be read'로 분석이 실패한 것).
// 안드로이드 크롬은 file.slice()로 읽을 때마다 원본을 새로 열고 읽기 권한을 다시 확인함 → 몇 분~몇십 분 걸리는 분석 도중 권한이 끊기면 실패.
// → 고르자마자 처음부터 끝까지 한 번에 이어서 읽어(파일을 한 번만 엶) 이 앱 전용 저장 공간(OPFS)에 사본을 만들고, 분석·재생은 사본으로.
// 공간이 모자라거나 못 만들면 예전처럼 원본을 씀. 결과가 나온 영상의 사본은 남기고(아래 '남기는 영상'), 나머지는 다른 영상을 고르거나 앱을 다시 열 때 지움. 폰 밖으로는 안 나감.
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
    for (const n of old) {
      const h = await root.getDirectoryHandle(n), del = []; let left = 0;
      for await (const v of h.keys()) if (inBook(n, v)) left++; else del.push(v);
      for (const v of del) await h.removeEntry(v).catch(() => {});
      if (!left) await root.removeEntry(n, { recursive: true }).catch(() => {});
    }
  }).catch(e => console.warn("옛 사본 정리 실패", e));
}
// ---------- 남기는 영상 (2026-12-25, 사용자 '새로 고침하고 결과 보기에 들어가면 영상이 없어서 코칭·하이라이트가 안 됨') ----------
// 전에는 마지막 분석 것만, 합계 2GB까지만, 다 옮겨 쓴 뒤에야 남았음 → 지금은 분석한 영상마다 남기고, 위 사본이 있으면 옮기지 않고 장부에만 적어서 바로 끝남.
// 장부 = localStorage `tennis-videos` { "파일 이름|크기": { d, n(OPFS 폴더·파일) 또는 k(IndexedDB `video`의 키), size, at(마지막으로 본 때), type, lm } }. 합계가 넘으면 오래 안 본 것부터 지움.
const BOOK = "tennis-videos", CAP = 8e9, IDB_MAX = 2 * 1024 ** 3;
export const fileId = (f) => `${f.name}|${f.size}`;
export function openDB() { return new Promise((ok, no) => { const r = indexedDB.open("tennis-app", 3); r.onupgradeneeded = () => { for (const s of ["last", "video", "clips", "sessions"]) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); }
async function vdb(mode, fn) { const db = await openDB(); return new Promise((ok, no) => { const tx = db.transaction("video", mode), r = fn(tx.objectStore("video")); tx.oncomplete = () => { db.close(); ok(r && r.result); }; tx.onerror = tx.onabort = () => { db.close(); no(tx.error); }; }); }
function book() { try { return JSON.parse(localStorage.getItem(BOOK) || "{}"); } catch (e) { return {}; } }
function note(id, v) { const m = book(); if (v) m[id] = v; else delete m[id]; localStorage.setItem(BOOK, JSON.stringify(m)); }
function inBook(d, n) { return Object.values(book()).some(x => x.d === d && x.n === n); }
let hold = new Set();
export const holdVideos = (ids) => { hold = new Set(ids); };  // 지금 화면의 결과가 쓰는 영상 + 그 뒤 고른 영상 (자리가 모자라도 안 지움)
export const hasVideo = (id) => !!book()[id];
export const videoInfo = () => { const a = Object.values(book()); return { n: a.length, bytes: a.reduce((s, x) => s + x.size, 0) }; };
async function drop(id) {
  const x = book()[id]; note(id, null);
  try { if (x.d) await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT)).getDirectoryHandle(x.d)).removeEntry(x.n); else await vdb("readwrite", s => s.delete(x.k)); } catch (e) { console.warn("영상 지우기 실패", e); }
}
async function dropOldest() {  // 지울 것이 없으면 false
  const o = Object.entries(book()).filter(([k]) => !hold.has(k)).sort((a, b) => a[1].at - b[1].at)[0];
  if (o) await drop(o[0]);
  return !!o;
}
export async function clearVideos() { while (await dropOldest()); }
async function room(add, disk) {  // add = 남길 크기, disk = 새로 쓸 크기. 자리가 날 때까지 오래된 것부터 지움
  while (true) {
    let left = Infinity; if (disk) try { const e = await navigator.storage.estimate(); left = e.quota - e.usage; } catch (e) {}
    if (disk <= left && (!add || videoInfo().bytes + add <= CAP)) return true;
    if (!await dropOldest()) return false;
  }
}
const isFull = (e) => !!e && (e.name === "QuotaExceededError" || /quota/i.test(e.message || ""));
// 영상 하나를 남김. quick = 이미 있는 사본만(옮겨 쓰지 않음)
let saving = Promise.resolve();
export function saveVideo(f, quick = false) { const p = saving.then(() => save1(f, quick)); saving = p.catch(() => {}); return p; }
async function save1(f, quick) {
  const id = fileId(f), old = book()[id], r = find(f);
  if (old) { note(id, { ...old, at: Date.now() }); return true; }
  const base = { size: f.size, type: f.type, lm: f.lastModified };
  if (r && r.file && !r.lib && !r.drop) { if (!await room(f.size, 0)) return false; note(id, { ...base, d: ID, n: r.name, at: Date.now() }); return true; }
  if (quick || f.size > IDB_MAX || !await room(f.size, f.size * 1.1)) return false;
  while (true) {
    try { await vdb("readwrite", s => s.put(f, id)); break; }
    catch (e) { if (!isFull(e) || !await dropOldest()) throw e; }
  }
  note(id, { ...base, k: id, at: Date.now() }); return true;
}
// 남긴 영상 열기 → Map(이름|크기 → File)
export async function loadVideos(ids) {
  const out = new Map(), m = book();
  await Promise.all([...new Set(ids)].filter(id => m[id]).map(async id => {
    const x = m[id];
    try {
      const f = x.d ? await (await (await (await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT)).getDirectoryHandle(x.d)).getFileHandle(x.n)).getFile() : await vdb("readonly", s => s.get(x.k));
      if (!f || f.size !== x.size) throw new DOMException("남긴 영상이 없음", "NotFoundError");
      out.set(id, new File([f], id.slice(0, id.lastIndexOf("|")), { type: x.type || f.type, lastModified: x.lm }));
    } catch (e) { console.warn("남긴 영상 열기 실패", id, e); if (e.name === "NotFoundError") note(id, null); }
  }));
  return out;
}
// 이 장부가 생기기 전에 저장한 영상(IndexedDB, 키 = 파일 이름)을 장부에 적음
export async function adoptVideos() {
  const keys = await vdb("readonly", s => s.getAllKeys()), known = new Set(Object.values(book()).map(x => x.k));
  for (const k of keys) if (!known.has(k)) { const f = await vdb("readonly", s => s.get(k)); if (f && f.size) note(`${f.name || k}|${f.size}`, { size: f.size, type: f.type, lm: f.lastModified, k, at: Date.now() }); }
}

const dir = async () => (await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true })).getDirectoryHandle(ID, { create: true });

async function copy(r) {
  const size = r.src.size, id = fileId(r.src), lib = (await loadVideos([id])).get(id);
  if (lib) { r.file = lib; r.lib = true; r.got = size; return; }  // 전에 남긴 영상이면 그대로 씀
  if (!await room(0, size * 1.15 + 3e8)) return;  // 공간이 모자람 → 원본 그대로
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
      if (isFull(err) && await dropOldest()) { k--; continue; }  // 자리가 모자람: 오래된 영상을 지우고 다시
      if (!isReadErr(err)) return;  // 저장 쪽 문제(공간 등) → 원본 그대로
      r.bad = true;
    }
  }
}
const find = (f) => recs.find(r => r.src === f || r.file === f);
async function remove(r) { r.drop = true; recs.splice(recs.indexOf(r), 1); await r.p; if (r.lib || inBook(ID, r.name)) return; await (await dir()).removeEntry(r.name).catch(() => {}); }

// 고른 영상들의 사본 만들기 시작(하나씩 차례로). used = 지금 화면에 있는 결과가 쓰는 파일(지우지 않음)
export function keepFiles(files, used = []) {
  for (const f of files) hold.add(fileId(f));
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
