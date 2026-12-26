// 고른 랠리만 원본 화질 그대로 잘라 mp4 하나로 (2026-12-26, 사용자 요청 '랠리를 골라 폰에 저장'). PC의 rally_cut.py(ffmpeg 스트림 복사)와 같은 방식.
// 다시 압축하지 않음: 화면·소리 조각의 자리(표)만 새로 쓰고, 내용은 원본 파일의 그 부분을 가리키는 조각(file.slice)을 이어 붙임 → 몇 GB 영상도 메모리를 거의 안 쓰고 바로 끝남.
// 키 프레임(갤럭시는 1초마다)에서만 자를 수 있어서 시작이 최대 1초쯤 빨라짐. 앞뒤 여유가 있는 랠리라 상관없음.
const enc = new TextEncoder();
const u32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return b; };
const nums = (a) => { const b = new Uint8Array(a.length * 4), d = new DataView(b.buffer); a.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return b; };  // 긴 목록용 (펼쳐 넘기면 스택이 넘침)
const nums64 = (a) => { const b = new Uint8Array(a.length * 8), d = new DataView(b.buffer); a.forEach((x, i) => d.setBigUint64(i * 8, BigInt(x))); return b; };
function box(type, ...parts) {
  const b = new Uint8Array(parts.reduce((a, p) => a + p.length, 8)); b.set(u32(b.length)); b.set(enc.encode(type), 4);
  let o = 8; for (const p of parts) { b.set(p, o); o += p.length; }
  return b;
}
const runs = (a) => { const r = []; for (const x of a) { const n = r.length; if (n && r[n - 1] === x) r[n - 2]++; else r.push(1, x); } return r; };  // [개수, 값, 개수, 값 …]

// 원본 머리말(ftyp·moov)에서 상자 찾기
function kids(b, from = 0) {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength), out = [];
  for (let o = from; o + 8 <= b.length;) {
    let s = d.getUint32(o); if (s === 1) s = Number(d.getBigUint64(o + 8)); else if (s === 0) s = b.length - o;
    if (s < 8 || o + s > b.length) break;
    out.push({ type: String.fromCharCode(...b.subarray(o + 4, o + 8)), raw: b.subarray(o, o + s) }); o += s;
  }
  return out;
}
const find = (b, path) => path.reduce((x, t) => { const k = x && kids(x, 8).find(q => q.type === t); return k ? k.raw : null; }, b);
const trackId = (trak) => { const h = find(trak, ["tkhd"]), d = new DataView(h.buffer, h.byteOffset); return d.getUint32(h[8] === 1 ? 28 : 20); };
// 재생기가 쓰는 시작 자리(편집 목록): 화면과 소리를 맞출 때 필요
function shiftOf(V, trak) {
  let s = 0; for (const q of (trak.edts && trak.edts.elst && trak.edts.elst.entries) || []) { if (q.media_time < 0) s += q.segment_duration / V.info.timescale; else { s -= q.media_time / trak.mdia.mdhd.timescale; break; } }
  return s;
}
const lower = (S, f) => { let lo = 0, hi = S.length; while (lo < hi) { const m = (lo + hi) >> 1; if (f(S[m])) hi = m; else lo = m + 1; } return lo; };  // f가 처음 참인 자리

// V = openVideo 결과, ranges = [[시작, 끝] 초 …] 시간 순. 돌려주는 값 { blob, dur(초), size, sound }
export async function cutVideo(V, ranges) {
  const top = kids(new Uint8Array(V.head)), moov = top.find(b => b.type === "moov").raw, ftyp = (top.find(b => b.type === "ftyp") || { raw: box("ftyp", enc.encode("isom"), u32(512), enc.encode("isomiso2mp41")) }).raw;
  const traks = kids(moov, 8).filter(b => b.type === "trak").map(b => b.raw), at = V.info.audioTracks[0];
  const track = (id) => { const t = V.mp4.getTrackById(id); return { t, S: t.samples, ts: t.mdia.mdhd.timescale, raw: traks.find(r => trackId(r) === id), shift: shiftOf(V, t), out: [] }; };
  const X = track(V.tr.id), A = at ? track(at.id) : null; if (A && !A.S.length) A.S = null;
  const S = X.S, base = V.cts0;
  // 구간마다 원본 몇 번째 프레임부터 몇 번째까지인지. 앞 랠리와 겹치면(키 프레임이 드문 영상) 한 구간으로 합침
  const K = [];
  for (const [a, b] of ranges) {
    const ta = base + a * X.ts, tb = base + b * X.ts;
    let k1 = S.length - 1; while (k1 > 0 && S[k1].cts >= tb) k1--;
    let k0 = Math.min(k1, Math.max(0, lower(S, s => s.dts > ta))); while (k0 > 0 && !(S[k0].is_sync && S[k0].cts <= ta)) k0--;
    const l = K[K.length - 1]; if (l && k0 <= l[1] + 1) l[1] = Math.max(l[1], k1); else K.push([k0, k1]);
  }
  let vClock = 0, aClock = 0, lastA = -1;  // 만든 영상의 길이(그 트랙의 눈금), 마지막으로 넣은 소리 조각
  const order = [];  // 파일에 놓는 순서
  for (const [k0, k1] of K) {
    const c0 = S[k0].cts, seg = [], from = vClock / X.ts; let end = 0;
    for (let i = k0; i <= k1; i++) if (S[i].cts >= c0) { seg.push({ T: X, s: S[i], i }); end = Math.max(end, S[i].cts - c0 + S[i].duration); }  // 키 프레임보다 먼저 보이는 프레임은 앞 묶음이 있어야 풀려서 뺌
    let dts = vClock; const d0 = S[k0].dts;
    seg.forEach((q, n) => { const nx = seg[n + 1]; q.dur = nx ? nx.s.dts - q.s.dts : q.s.duration; q.cto = q.s.cts - c0 - (q.s.dts - d0); dts += q.dur; });
    const add = Math.max(0, vClock + end - dts); seg[seg.length - 1].dur += add; vClock = dts + add;
    if (A && A.S) {  // 이 구간의 소리: 지금까지 만든 소리 끝에 오는 원본 시각에서 시작해 화면 끝까지
      const want = (c0 / X.ts + X.shift + (aClock / A.ts - from) - A.shift) * A.ts;
      let j = lower(A.S, s => s.cts > want); if (j > 0 && (j === A.S.length || want - A.S[j - 1].cts < A.S[j].cts - want)) j--;
      j = Math.max(j, lastA + 1);
      for (; j < A.S.length && aClock / A.ts < vClock / X.ts - 0.5 * A.S[j].duration / A.ts; j++) { seg.push({ T: A, s: A.S[j], i: j, dur: A.S[j].duration, cto: 0 }); aClock += A.S[j].duration; lastA = j; }
    }
    // 원본에 놓인 순서 그대로 (이어진 부분이 많아 조각 수가 적음)
    seg.sort((p, q) => p.s.offset - q.s.offset); for (const q of seg) order.push(q);
  }
  if (!order.length) throw new Error("자를 장면이 없어요.");
  // 트랙마다 순서가 거꾸로 되는 파일이면(드묾) 만든 순서대로
  const parts = [], chunks = []; let size = 0, cur = null;
  for (const q of order) {
    const o = q.s.offset, n = q.s.size, l = parts[parts.length - 1], same = l && l[1] === o;
    if (same) l[1] = o + n; else parts.push([o, o + n]);
    const di = (q.s.description_index || 0) + 1;
    if (cur && cur.T === q.T && same && cur.di === di) cur.n++; else chunks.push(cur = { T: q.T, di, n: 1, off: size });
    size += n; q.T.out.push(q);
  }
  for (const T of [X, A]) if (T) for (let n = 1; n < T.out.length; n++) if (T.out[n].i <= T.out[n - 1].i) throw new Error("이 영상은 순서가 특이해서 자르지 못했어요.");
  const tracks = [X, ...(A && A.out.length ? [A] : [])], MT = 1000, long = (T) => T.out.reduce((x, q) => x + q.dur, 0), dur = Math.max(...tracks.map(T => long(T) / T.ts));
  const born = V.created ? Math.round((V.created - Date.UTC(1904, 0, 1)) / 1000 + (ranges[0] ? ranges[0][0] : 0)) : 0;  // 갤러리에서 찍은 날로 보이게
  const make = (head, big) => {
    const trak = (T, id) => {
      const vis = T === X, C = chunks.filter(c => c.T === T), sc = []; C.forEach((c, i) => { const n = sc.length; if (!n || sc[n - 2] !== c.n || sc[n - 1] !== c.di) sc.push(i + 1, c.n, c.di); });
      const cto = T.out.map(q => q.cto), O = T.out, len = long(T), minf = find(T.raw, ["mdia", "minf"]), tk = find(T.raw, ["tkhd"]);
      return box("trak", box("tkhd", u32(3, born, born, id, 0, Math.round(len / T.ts * MT)), tk.slice(tk.length - 60)),
        box("mdia", box("mdhd", u32(0, born, born, T.ts, len, 0x55c40000)), find(T.raw, ["mdia", "hdlr"]),
          box("minf", ...kids(minf, 8).filter(b => b.type !== "stbl" && b.type !== "free").map(b => b.raw),
            box("stbl", find(minf, ["stbl", "stsd"]), table("stts", runs(O.map(q => q.dur)), 2), ...(cto.some(x => x) ? [table("ctts", runs(cto), 2, 1)] : []),
              ...(vis ? [table("stss", O.flatMap((q, i) => q.s.is_sync ? [i + 1] : []), 1)] : []), table("stsc", sc, 3), box("stsz", u32(0, 0, O.length), nums(O.map(q => q.s.size))),
              big ? box("co64", u32(0, C.length), nums64(C.map(c => head + c.off))) : table("stco", C.map(c => head + c.off), 1)))));
    };
    return box("moov", box("mvhd", u32(0, born, born, MT, Math.round(dur * MT), 0x10000, 0x1000000, 0, 0, 0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000, 0, 0, 0, 0, 0, 0, tracks.length + 1)), ...tracks.map((T, i) => trak(T, i + 1)));
  };
  const table = (type, a, w, ver = 0) => box(type, u32(ver << 24, a.length / w), nums(a));
  const big = size > 4e9, headLen = ftyp.length + make(0, big).length + 16;
  const mdat = new Uint8Array(16); mdat.set(u32(1)); mdat.set(enc.encode("mdat"), 4); mdat.set(nums64([size + 16]), 8);  // 4GB가 넘어도 되는 길이 칸
  const body = []; for (const [o, e] of parts) body.push(V.src.file ? V.src.file.slice(o, e) : await V.src.read(o, e - o));  // 주소로 연 영상(개발용)만 읽어 둠
  const mov = /^.{8}qt/.test(String.fromCharCode(...ftyp.subarray(0, 10)));
  const blob = new Blob([ftyp, make(headLen, big), mdat, ...body], { type: mov ? "video/quicktime" : "video/mp4" });
  return { blob, dur, size: blob.size, sound: tracks.length > 1, ext: mov ? "mov" : "mp4", pieces: parts.length };
}
