// mp4/mov 파일 → 프레임을 화면 표시 순서대로 하나씩 (WebCodecs + mp4box.js).
// 시각(ts)은 각 프레임의 표시 시각 - 첫 프레임 표시 시각. PC(OpenCV CAP_PROP_POS_MSEC)와 같은 기준
// (12/18 랠리24 1192프레임 비교: OpenCV ts = ffmpeg 표시 시각 - 첫 프레임 시각, 차이 0).
import { blocky, unmix } from "./ball.js?v=d06481c7";
import { createFile, DataStream, Endianness, MP4BoxBuffer } from "https://cdn.jsdelivr.net/npm/mp4box@2.6.0/dist/mp4box.all.mjs";

// moov·trak 안의 udta(사용자 메타데이터)를 'free'로 바꿔 건너뛰게 함 (화면·시간 정보와 무관).
// 갤럭시 영상의 삼성 전용 udta(SDLN·smrd·auth·smta·soct·©xyz)를 mp4box 2.6.0이 못 풀어 파일 전체를 포기했음
// (12/18 손 편집 클립 3개 재현, 2026-12-19). OpenCV(PC)는 이 상자를 그냥 무시함.
function skipUdta(ab) {
  const dv = new DataView(ab), u8 = new Uint8Array(ab), n = ab.byteLength;
  const type = (o) => String.fromCharCode(u8[o + 4], u8[o + 5], u8[o + 6], u8[o + 7]);
  const size = (o) => { const s = dv.getUint32(o); return s === 1 ? Number(dv.getBigUint64(o + 8)) : s === 0 ? Infinity : s; };
  const walk = (o, end, depth) => {
    while (o + 8 <= end) {
      const t = type(o), s = Math.min(size(o), end - o);
      if (s < 8) return;
      if (t === "udta") u8.set([102, 114, 101, 101], o + 4);           // 'free'
      else if (depth < 1 && t === "trak") walk(o + 8, o + s, depth + 1);
      o += s;
    }
  };
  for (let o = 0; o + 8 <= n;) {
    const t = type(o), s = size(o);
    if (s < 8) break;
    if (t === "moov") walk(o + 8, Math.min(n, o + s), 0);
    o += s;
  }
}

// 영상 출처: File(폰에서 고른 파일) 또는 개발용 URL(Range 요청). 필요한 부분만 읽는다.
export function fileSource(file) {
  return { name: file.name, size: file.size, file, read: async (o, n) => new Uint8Array(await file.slice(o, o + n).arrayBuffer()) };
}
export async function urlSource(url) {
  url = new URL(url, location.href).href;  // 리포트(blob 문서) 안에서도 재생되게 절대 주소로
  const h = await fetch(url, { headers: { Range: "bytes=0-0" } });
  const size = +((h.headers.get("Content-Range") || "").split("/")[1] || h.headers.get("Content-Length"));
  return { name: decodeURIComponent(url.split("/").pop().split("?")[0]), size, url,
    read: async (o, n) => new Uint8Array(await (await fetch(url, { headers: { Range: `bytes=${o}-${o + n - 1}` } })).arrayBuffer()) };
}

// 맨 위 상자들을 훑어 ftyp·moov만 읽는다 (긴 경기 영상 3.7GB도 moov는 1MB 정도).
// mdat(프레임 데이터)는 필요할 때 조금씩 읽음 → 파일 크기와 상관없이 메모리가 적게 든다 (2026-12-19).
async function readHeader(src) {
  const parts = [];
  let o = 0, moov = false;
  while (o + 8 <= src.size) {
    const h = await src.read(o, 16), dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
    const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
    let s = dv.getUint32(0);
    if (s === 1) s = Number(dv.getBigUint64(8)); else if (s === 0) s = src.size - o;
    if (s < 8 || !/^[\x20-\x7e©]{4}$/.test(type)) break;
    if (type === "ftyp" || type === "moov") parts.push(await src.read(o, s));
    if (type === "moov") moov = true;
    o += s;
  }
  if (!moov) throw new Error("영상 정보(moov)를 찾지 못했어요. 녹화가 끝까지 저장된 mp4/mov 파일인지 확인해 주세요.");
  const n = parts.reduce((a, p) => a + p.length, 0), ab = new ArrayBuffer(n), u = new Uint8Array(ab);
  let k = 0; for (const p of parts) { u.set(p, k); k += p.length; }
  return ab;
}

export async function openVideo(input) {
  if (!("VideoDecoder" in window)) throw new Error("이 브라우저는 영상 프레임 읽기(WebCodecs)를 지원하지 않아요. 최신 Chrome(안드로이드) 또는 iOS 16.4 이상 Safari에서 열어 주세요.");
  const src = input.read ? input : fileSource(input);
  const ab = await readHeader(src);
  skipUdta(ab);
  const mp4 = createFile();
  let info = null, err = null;
  mp4.onError = (m, msg) => { err = msg || m; };
  mp4.onReady = (i) => { info = i; };
  mp4.appendBuffer(MP4BoxBuffer.fromArrayBuffer(ab, 0));
  mp4.flush();
  if (err) throw new Error("영상 파일을 읽지 못했어요: " + err);
  if (!info || !info.videoTracks.length) throw new Error("영상 트랙을 찾지 못했어요 (mp4/mov 파일인지 확인해 주세요).");
  const tr = info.videoTracks[0];
  const trak = mp4.getTrackById(tr.id);
  const samples = trak.samples || [];  // 디코딩 순서. offset·size는 파일 안 절대 위치
  if (samples.length < tr.nb_samples) throw new Error(`영상 프레임 ${samples.length}/${tr.nb_samples}개만 읽었어요.`);

  let description;
  for (const e of trak.mdia.minf.stbl.stsd.entries) {
    const box = e.avcC || e.hvcC || e.vpcC || e.av1C;
    if (box) { const s = new DataStream(undefined, 0, Endianness.BIG_ENDIAN); box.write(s); description = new Uint8Array(s.buffer, 8); break; }
  }
  const config = { codec: tr.codec.startsWith("vp08") ? "vp8" : tr.codec, codedWidth: tr.video.width, codedHeight: tr.video.height, description };
  const sup = await VideoDecoder.isConfigSupported(config);
  if (!sup.supported) throw new Error(`이 브라우저가 이 영상 형식(${tr.codec})을 못 풀어요.`);

  // OpenCV CAP_PROP_FPS와 같은 값: 프레임 수 / 트랙 길이 (12/18 랠리24: 1192 / 19.962초 = 59.71)
  const durS = (trak.mdia.mdhd.duration || tr.duration) / (trak.mdia.mdhd.timescale || tr.timescale);
  const fps = tr.nb_samples / durS;
  // 회전 정보 (세로로 찍은 폰 영상)
  const m = tr.matrix || [65536, 0, 0, 0, 65536, 0, 0, 0, 1 << 30];
  const rot = ((Math.round(Math.atan2(m[1], m[0]) * 180 / Math.PI) % 360) + 360) % 360;
  const sw = tr.video.width, sh = tr.video.height;
  const W = rot % 180 ? sh : sw, H = rot % 180 ? sw : sh;
  // 프레임 데이터 읽기: 8MB씩 읽어 두고 그 안의 프레임은 다시 읽지 않음
  const reader = () => { let cache = { o: 0, buf: null }; return async (s) => {  // 나란히 읽는 곳마다 하나씩
    if (!cache.buf || s.offset < cache.o || s.offset + s.size > cache.o + cache.buf.length) {
      cache = { o: s.offset, buf: await src.read(s.offset, Math.min(Math.max(s.size, 8 << 20), src.size - s.offset)) };
    }
    return cache.buf.subarray(s.offset - cache.o, s.offset - cache.o + s.size);
  }; };
  const data = reader();
  const cts0 = samples.reduce((a, s) => Math.min(a, s.cts), Infinity);  // 펼쳐 넘기면 약 35분(12만 장)부터 넘쳐서 못 열었음 (2026-12-26)
  // 촬영 시각 (2026-12-20): moov/mvhd creation_time (1904년부터 초, UTC). 0이거나 이상한 값(2010년 전·미래)이면 null
  let created = null;
  try { const ct = mp4.moov.mvhd.creation_time, ms = Date.UTC(1904, 0, 1) + ct * 1000; if (ct && ms > Date.UTC(2010, 0, 1) && ms < Date.now() + 864e5) created = ms; } catch (e) {}
  const whole = { src, name: src.name, mp4, info, samples, tr, config, fps, W, H, rot, data, reader, cts0, dur: durS, created, head: ab };  // head = 원본 머리말(랠리 저장 cut.js가 씀)
  return Object.assign(whole, view(whole, samples, 0));
}

// 표시 순서 번호·시각: cts 순서. ts = 표시 시각 − 첫 프레임 표시 시각 (OpenCV와 같은 기준)
function view(V, dec, start) {
  const shown = V.shown || null;
  const cts = (shown || dec).map(s => s.cts).sort((a, b) => a - b);
  const idxOf = new Map(cts.map((c, i) => [Math.round(c * 1e6 / V.tr.timescale), i]));
  const ts = cts.map(c => (c - cts[0]) / V.tr.timescale);
  return { dec, idxOf, ts, n: ts.length, start };
}

// 긴 영상의 [a, b)초 구간만: rally_cut.py의 ffmpeg 스트림 복사(-ss a -t b−a -c copy)처럼 a 직전 키프레임부터 b 전까지의 프레임.
// 디코딩은 그 키프레임부터 b 뒤 다음 키프레임 전까지(뒤 프레임을 참조하는 프레임 대비), 내보내는 프레임은 표시 시각 [키프레임, b).
export function segment(V, a, b) {
  const tsc = V.tr.timescale, S = V.samples, ta = V.cts0 + a * tsc, tb = V.cts0 + b * tsc;
  let k0 = 0;
  for (let i = 0; i < S.length; i++) if (S[i].is_sync && S[i].cts <= ta) k0 = i;
  let k1 = S.length;
  for (let i = k0 + 1; i < S.length; i++) if (S[i].is_sync && S[i].cts >= tb) { k1 = i; break; }
  const dec = S.slice(k0, k1), c0 = S[k0].cts;
  const shown = dec.filter(s => s.cts >= c0 && s.cts < tb);
  const seg = Object.assign(Object.create(V), { shown });
  Object.assign(seg, view(seg, dec, (c0 - V.cts0) / tsc));
  // 잘라낸 클립의 fps(OpenCV) ≈ 프레임 수 / 클립 길이
  seg.fps = seg.n / (seg.ts[seg.n - 1] + (S[k0].duration || tsc / V.fps) / tsc);
  return seg;
}

// ROI의 색을 PC(OpenCV)와 비트 단위로 같은 색 변환으로 (2026-12-19).
// OpenCV(FFmpeg swscale)의 YUV→BGR은 16비트 정수 곱 (a*c)>>16을 더하고 0~255로 자르는 구조:
//   fY = ((8Y−128)·9539)>>16, u = 8U−1024, v = 8V−1024, 색차는 2×2 그대로(최근접)
//   R = fY + (v·14684)>>16, G = fY + (u·−1755)>>16 + (v·−4369)>>16, B = fY + (u·17295)>>16   (BT.709 제한 범위)
// 계수는 12/18 랠리24 10프레임에서 찾았고, 다른 랠리 2개(경기·연습) 24프레임 7,465만 값에서 불일치 0.
// 이전 시도(실수 계산 + 반올림 보정)는 채널마다 30% 픽셀이 ±1 달라, 공 덩어리가 쪼개지거나 순서가 바뀌어 다른 공 궤적을 골랐음.
// BT.601 영상 계수는 FFmpeg 표 비율로 환산한 근사값(검증 영상 없음). 원본 픽셀을 못 받으면 RGB에서 되살리고(아래 unmixable), 그것도 안 되면 캔버스 값(근사).
const MAT = { bt709: [9539, 14684, -1755, -4369, 17295], bt601: [9539, 13073, -3224, -6665, 16516] };
// 8비트 값마다 미리 계산한 표: fy, R+=rv[V], G+=gu[U]+gv[V], B+=bu[U]
const TAB = Object.fromEntries(Object.entries(MAT).map(([k, [cy, crv, cgu, cgv, cbu]]) => {
  const T = (f) => Int32Array.from({ length: 256 }, (_, x) => f(x));
  return [k, { fy: T(y => ((y * 8 - 128) * cy) >> 16), rv: T(v => ((v * 8 - 1024) * crv) >> 16), gu: T(u => ((u * 8 - 1024) * cgu) >> 16), gv: T(v => ((v * 8 - 1024) * cgv) >> 16), bu: T(u => ((u * 8 - 1024) * cbu) >> 16), yel: new Uint8Array(65536) }];
}));
// item = frames(…, true)가 준 것. 원본 밝기·색차를 필요한 네모만 읽어 그대로 돌려줌(색차가 2×2라 짝수 자리로 넓힘). RGB로 바꾸는 건 ball.js가 필요한 점만 (2026-12-24, 분석 속도 — 전에는 화면 전체를 읽고 네모 안을 모두 바꿨음. 값은 같음)
//  {w, h, how, T, b, ox, oy = 네모 시작이 버퍼에서 어디인지, L = [밝기, U, V]의 {offset, stride}, cs = 색차 간격}. 원본을 못 읽으면 {w, h, how, rgba}
export async function roiPix(item, V, roi) {
  const f = item.frame, [x0, y0, x1, y1] = roi, w = x1 - x0, h = y1 - y0;
  if (f && !V.rot && (f.format === "I420" || f.format === "NV12")) {
    const vr = f.visibleRect, ax = x0 & ~1, ay = y0 & ~1;
    const rect = { x: vr.x + ax, y: vr.y + ay, width: Math.min(vr.width - ax, (x1 - ax + 1) & ~1), height: Math.min(vr.height - ay, (y1 - ay + 1) & ~1) };
    const b = new Uint8Array(f.allocationSize({ rect })), P = await f.copyTo(b, { rect }), nv = f.format === "NV12";
    const mname = f.colorSpace && ["smpte170m", "bt470bg"].includes(f.colorSpace.matrix) ? "bt601" : "bt709";
    return { w, h, T: TAB[mname], b, ox: x0 - ax, oy: y0 - ay, cs: nv ? 2 : 1, L: [P[0], P[1], nv ? { offset: P[1].offset + 1, stride: P[1].stride } : P[2]],
      how: "yuv-" + mname + (mname === "bt601" ? "-approx" : "") + (f.colorSpace && f.colorSpace.fullRange ? "-full?" : "") };
  }
  const g = item.ctx, m = f && !V.rot && V.gain < 1.05 && w > 0 && h > 0 && unmixable(f, V);  // g를 먼저 부르면 그림이 그려지고 V.gain(HDR)도 정해짐
  if (m) {
    const ax = x0 & ~1, ay = y0 & ~1, bw = Math.min(V.W - ax, (x1 - ax + 1) & ~1), bh = Math.min(V.H - ay, (y1 - ay + 1) & ~1);
    if (!(bw % 2 || bh % 2)) {
      const c = g.getImageData(ax, ay, bw, bh).data;
      if (V.blocky === undefined) V.blocky = blocky(c, bw, bh, m);  // 영상마다 한 번. 색차를 부드럽게 이어 그리는 브라우저면 예전처럼 캔버스 값 그대로
      if (V.blocky) return { w, h, T: TAB[m], m, ...unmix(c, bw, bh, m), ox: x0 - ax, oy: y0 - ay, cs: 2,
        L: [{ offset: 0, stride: bw }, { offset: bw * bh, stride: bw }, { offset: bw * bh + 1, stride: bw }], how: "rgb-" + m };
    }
  }
  return { w, h, rgba: item.ctx.getImageData(x0, y0, w, h).data, how: "canvas" };
}
// 폰 크롬은 원본 밝기·색차 대신 RGB로 바꾼 그림만 줌(format RGBA) → 그 RGB에서 원본 값을 되살려 PC와 같은 계산을 함 (2026-12-26).
// 갤럭시 S23+는 색차를 2×2에 그대로 펴고(보간 없음) 반올림만 하므로, 0·255에서 잘리지 않은 점은 정확히 되살아남(장면 4개에서 색차가 다른 칸 2개뿐).
function unmixable(f, V) {
  const c = f.colorSpace || {}, r = f.visibleRect;
  if (c.fullRange || r && (r.width !== V.W || r.height !== V.H)) return null;
  return ["smpte170m", "bt470bg"].includes(c.matrix) ? "bt601" : !c.matrix || c.matrix === "bt709" ? "bt709" : null;
}

// HDR 영상(아이폰 기본 설정)은 브라우저가 캔버스에 어둡게 그림(보통 영상의 약 0.7배) → 노란 공·흰 선 기준에 못 미쳐 공을 놓침 (2026-12-24).
// 처음 그린 프레임에서 밝은 쪽 1%(가장 밝은 색 값)를 보통 영상 값(218~232)에 맞추는 배율을 한 번 정해 그 영상 내내 씀. HDR이 아니면 아무것도 안 함.
function hdrGain(V, f, ctx) {
  if (V.gain == null) {
    V.gain = 1;
    if (f.colorSpace && ["hlg", "pq", "arib-std-b67", "smpte2084"].includes(f.colorSpace.transfer)) {
      const p = ctx.getImageData(0, 0, V.W, V.H).data, h = new Uint32Array(256); let n = 0, s = 0, v = 255;
      for (let i = 0; i < p.length; i += 4 * 37) { h[Math.max(p[i], p[i + 1], p[i + 2])]++; n++; }
      while (v > 0 && (s += h[v]) < n * 0.01) v--;
      V.gain = Math.min(2, Math.max(1, 225 / Math.max(1, v)));
    }
  }
  if (V.gain < 1.05) return;
  const c = Math.round(255 * (1 - 1 / V.gain));  // color-dodge = 원래 값 ÷ (1 − c) → 모든 색에 같은 배율
  ctx.save(); ctx.globalCompositeOperation = "color-dodge"; ctx.fillStyle = `rgb(${c},${c},${c})`; ctx.fillRect(0, 0, V.W, V.H); ctx.restore();
}

// 필요한 프레임이 있는 묶음만 고름 (2026-12-24, 분석 속도): 기준 프레임(키, 갤럭시는 1초마다)에서 다음 키 전까지가 한 묶음이고, 묶음끼리는 서로 없어도 풀림.
// 돌려주는 값 = 디코딩 순서의 [시작, 끝) 목록. 시작 = 필요한 프레임 바로 앞의 키, 끝 = 그 묶음에서 마지막으로 필요한 프레임. 떨어진 묶음 사이에서는 디코더를 비움(flush).
//  키보다 먼저 보이는 프레임(앞 묶음을 참조할 수 있음)이 필요하면 앞 묶음부터 풂.
function runs(V, S, want) {
  const us = (s) => Math.round(s.cts * 1e6 / V.tr.timescale), keys = [];
  S.forEach((s, j) => { if (s.is_sync || !j) keys.push(j); });
  const out = [];
  let g = 0;
  for (let j = 0; j < S.length; j++) {
    while (g + 1 < keys.length && keys[g + 1] <= j) g++;
    const i = V.idxOf.get(us(S[j]));
    if (i == null || !want(i)) continue;
    let q = g;
    while (q > 0 && S[j].cts < S[keys[q]].cts) q--;
    const a = keys[q], last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], j + 1); else out.push([a, j + 1]);
  }
  return out;
}

// 프레임 반복자: want(i)가 true인 프레임을 화면 표시 순서대로 하나씩. want는 시작할 때 모든 번호로 한 번 물어봄(도중에 바뀌면 안 됨).
// 돌려주는 값: canvas·ctx = (회전 적용한) 전체 크기 캔버스. raw = true면 원본 VideoFrame(frame)도 넘기고, 캔버스는 읽을 때만 그림(그리는 데 시간이 걸려서). frame은 다음 프레임으로 넘어갈 때 닫음.
// 디코더가 멈추거나(12초 동안 한 장도 안 나옴) 브라우저가 거둬 가면(오래 안 보이는 화면) 새로 열어 마지막으로 준 다음 프레임부터 이어 감 (2026-12-25). 한 장도 못 나가고 3번 실패하면 오류.
const STALL_MS = 12000;
export async function* frames(V, want = () => true, raw = false) {
  const S = [...V.dec].sort((a, b) => a.dts - b.dts);
  let R = runs(V, S, want);
  if (!R.length) return;
  const cv = document.createElement("canvas");
  cv.width = V.W; cv.height = V.H;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  const draw = (f) => {
    if (!V.rot) ctx.drawImage(f, 0, 0, V.W, V.H);
    else {
      ctx.save(); ctx.translate(V.W / 2, V.H / 2); ctx.rotate(V.rot * Math.PI / 180);
      const fw = V.rot % 180 ? V.H : V.W, fh = V.rot % 180 ? V.W : V.H;
      ctx.drawImage(f, -fw / 2, -fh / 2, fw, fh); ctx.restore();
    }
    hdrGain(V, f, ctx);
  };
  const queue = [];
  let wake = null, decErr = null, dec = null, last = -1, tries = 0, idle = 0;  // last = 마지막으로 지나간 프레임, idle = 프레임을 기다린 시간(ms)
  const ring = () => { if (wake) { wake(); wake = null; } };
  const open = () => {
    const me = new VideoDecoder({
      output: (f) => { if (me !== dec) { f.close(); return; } queue.push(f); ring(); },
      error: (e) => { if (me === dec) { decErr = e; ring(); } },
    });
    dec = me; me.configure(V.config);
  };
  let r = 0, k = R[0][0], flushing = false;
  open();
  const again = async (why) => {  // 이어 갈 프레임이 남았으면 true
    console.warn(`영상 읽기 다시 시작 (${last + 1}번째 장면부터)`, why);
    const old = dec; dec = null; queue.splice(0).forEach(f => f.close());
    try { if (old && old.state !== "closed") old.close(); } catch (e) {}
    await new Promise(ok => setTimeout(ok, (document.hidden ? 5000 : 300) * tries));
    decErr = null; idle = 0; flushing = false;
    R = runs(V, S, (i) => i > last && want(i));
    if (!R.length) return false;
    r = 0; k = R[0][0];
    try { open(); } catch (e) { decErr = e; }
    return true;
  };
  try {
    while (true) {
      if (decErr || idle > STALL_MS) {
        if (++tries > 3) throw Object.assign(new Error("영상 디코딩 실패: " + (decErr ? decErr.message : "영상 읽기가 멈췄어요")), { decode: true });
        if (!await again(decErr || "멈춤")) break;
        continue;
      }
      while (!flushing && r < R.length && k < R[r][1] && dec.decodeQueueSize < 4 && queue.length < 4) {
        const s = S[k++];
        const chunk = new EncodedVideoChunk({ type: s.is_sync ? "key" : "delta", timestamp: Math.round(s.cts * 1e6 / V.tr.timescale), duration: Math.round(s.duration * 1e6 / V.tr.timescale), data: await V.data(s) });
        if (decErr) break;
        try { dec.decode(chunk); } catch (e) { decErr = e; }
      }
      if (!flushing && r < R.length && k >= R[r][1]) {  // 이 묶음 끝 → 남은 프레임을 다 받고 다음 묶음으로
        flushing = true;
        const me = dec;
        me.flush().then(() => { if (me !== dec) return; r++; if (r < R.length) k = R[r][0]; flushing = false; ring(); }, (e) => { if (me === dec) { decErr = decErr || e; ring(); } });
      }
      if (decErr) continue;
      if (queue.length) {
        const f = queue.shift();
        const i = V.idxOf.get(f.timestamp);
        idle = 0;
        try {
          if (i != null && i > last && want(i)) {
            last = i; tries = 0;
            if (raw) {
              let drawn = false;
              const get = (x) => { if (!drawn) { draw(f); drawn = true; } return x; };
              yield { i, frame: f, get canvas() { return get(cv); }, get ctx() { return get(ctx); } };
              f.close();
            } else { draw(f); f.close(); yield { i, canvas: cv, ctx }; }
          } else f.close();
        } catch (e) { try { f.close(); } catch (_) {} throw e; }
        continue;
      }
      if (r >= R.length) break;
      const t0 = performance.now();
      await new Promise(done => { wake = done; setTimeout(done, 50); });
      if (!document.hidden) idle += Math.min(1000, performance.now() - t0);  // 화면을 꺼 둔 동안·페이지가 얼었다 깨어난 시간은 세지 않음
    }
  } finally {
    queue.forEach(f => f.close());
    if (dec && dec.state !== "closed") dec.close();
  }
}
