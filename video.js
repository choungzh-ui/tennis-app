// mp4/mov 파일 → 프레임을 화면 표시 순서대로 하나씩 (WebCodecs + mp4box.js).
// 시각(ts)은 각 프레임의 표시 시각 - 첫 프레임 표시 시각. PC(OpenCV CAP_PROP_POS_MSEC)와 같은 기준
// (12/18 랠리24 1192프레임 비교: OpenCV ts = ffmpeg 표시 시각 - 첫 프레임 시각, 차이 0).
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
  let cache = { o: 0, buf: null };
  const data = async (s) => {
    if (!cache.buf || s.offset < cache.o || s.offset + s.size > cache.o + cache.buf.length) {
      cache = { o: s.offset, buf: await src.read(s.offset, Math.min(Math.max(s.size, 8 << 20), src.size - s.offset)) };
    }
    return cache.buf.subarray(s.offset - cache.o, s.offset - cache.o + s.size);
  };
  const cts0 = Math.min(...samples.map(s => s.cts));
  // 촬영 시각 (2026-12-20): moov/mvhd creation_time (1904년부터 초, UTC). 0이거나 이상한 값(2010년 전·미래)이면 null
  let created = null;
  try { const ct = mp4.moov.mvhd.creation_time, ms = Date.UTC(1904, 0, 1) + ct * 1000; if (ct && ms > Date.UTC(2010, 0, 1) && ms < Date.now() + 864e5) created = ms; } catch (e) {}
  const whole = { src, name: src.name, mp4, info, samples, tr, config, fps, W, H, rot, data, cts0, dur: durS, created };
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

// ROI의 RGBA를 PC(OpenCV)와 비트 단위로 같은 색 변환으로 (2026-12-19).
// OpenCV(FFmpeg swscale)의 YUV→BGR은 16비트 정수 곱 (a*c)>>16을 더하고 0~255로 자르는 구조:
//   fY = ((8Y−128)·9539)>>16, u = 8U−1024, v = 8V−1024, 색차는 2×2 그대로(최근접)
//   R = fY + (v·14684)>>16, G = fY + (u·−1755)>>16 + (v·−4369)>>16, B = fY + (u·17295)>>16   (BT.709 제한 범위)
// 계수는 12/18 랠리24 10프레임에서 찾았고, 다른 랠리 2개(경기·연습) 24프레임 7,465만 값에서 불일치 0.
// 이전 시도(실수 계산 + 반올림 보정)는 채널마다 30% 픽셀이 ±1 달라, 공 덩어리가 쪼개지거나 순서가 바뀌어 다른 공 궤적을 골랐음.
// BT.601 영상 계수는 FFmpeg 표 비율로 환산한 근사값(검증 영상 없음). 회전 영상·원본 픽셀을 못 받는 경우는 캔버스 값(근사).
const MAT = { bt709: [9539, 14684, -1755, -4369, 17295], bt601: [9539, 13073, -3224, -6665, 16516] };
export async function roiRGBA(f, V, ctx, roi) {
  const [x0, y0, x1, y1] = roi, w = x1 - x0, h = y1 - y0;
  if (f && !V.rot && (f.format === "I420" || f.format === "NV12")) {
    const vr = f.visibleRect, buf = new Uint8Array(f.allocationSize({ rect: vr }));
    const L = await f.copyTo(buf, { rect: vr });
    const out = new Uint8ClampedArray(w * h * 4), nv = f.format === "NV12";
    const mname = f.colorSpace && ["smpte170m", "bt470bg"].includes(f.colorSpace.matrix) ? "bt601" : "bt709";
    const [cy_, crv, cgu, cgv, cbu] = MAT[mname];
    for (let y = 0; y < h; y++) {
      const Y = y0 + y, cy = Y >> 1;
      for (let x = 0; x < w; x++) {
        const X = x0 + x, cx = X >> 1;
        const fy = ((buf[L[0].offset + Y * L[0].stride + X] * 8 - 128) * cy_) >> 16;
        const u = (nv ? buf[L[1].offset + cy * L[1].stride + 2 * cx] : buf[L[1].offset + cy * L[1].stride + cx]) * 8 - 1024;
        const v = (nv ? buf[L[1].offset + cy * L[1].stride + 2 * cx + 1] : buf[L[2].offset + cy * L[2].stride + cx]) * 8 - 1024;
        const q = (y * w + x) * 4;  // Uint8ClampedArray가 0~255로 자름 (정수라 반올림 없음)
        out[q] = fy + ((v * crv) >> 16); out[q + 1] = fy + ((u * cgu) >> 16) + ((v * cgv) >> 16); out[q + 2] = fy + ((u * cbu) >> 16); out[q + 3] = 255;
      }
    }
    return { data: out, how: "yuv-" + mname + (mname === "bt601" ? "-approx" : "") + (f.colorSpace && f.colorSpace.fullRange ? "-full?" : "") };
  }
  return { data: ctx.getImageData(x0, y0, w, h).data, how: "canvas" };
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

// 프레임 반복자: 각 프레임을 (회전 적용한) 전체 크기 캔버스에 그려서 돌려줌. want(i)가 false인 프레임은 그리지 않음.
// raw = true면 원본 VideoFrame(frame)도 함께 넘기고, 다음 프레임으로 넘어갈 때 닫음.
export async function* frames(V, want = () => true, raw = false) {
  const cv = document.createElement("canvas");
  cv.width = V.W; cv.height = V.H;
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  const queue = [];
  let wake = null, decErr = null;
  const dec = new VideoDecoder({
    output: (f) => { queue.push(f); if (wake) { wake(); wake = null; } },
    error: (e) => { decErr = e; if (wake) { wake(); wake = null; } },
  });
  dec.configure(V.config);
  const S = [...V.dec].sort((a, b) => a.dts - b.dts);
  let k = 0, flushing = null;
  try {
    while (true) {
      while (k < S.length && dec.decodeQueueSize < 4 && queue.length < 4) {
        const s = S[k++];
        dec.decode(new EncodedVideoChunk({ type: s.is_sync ? "key" : "delta", timestamp: Math.round(s.cts * 1e6 / V.tr.timescale), duration: Math.round(s.duration * 1e6 / V.tr.timescale), data: await V.data(s) }));
      }
      if (k >= S.length && !flushing) flushing = dec.flush().then(() => { flushing = "done"; if (wake) { wake(); wake = null; } });
      if (decErr) throw new Error("영상 디코딩 실패: " + decErr.message);
      if (queue.length) {
        const f = queue.shift();
        const i = V.idxOf.get(f.timestamp);
        try {
          if (i != null && want(i)) {
            if (!V.rot) ctx.drawImage(f, 0, 0, V.W, V.H);
            else {
              ctx.save(); ctx.translate(V.W / 2, V.H / 2); ctx.rotate(V.rot * Math.PI / 180);
              const fw = V.rot % 180 ? V.H : V.W, fh = V.rot % 180 ? V.W : V.H;
              ctx.drawImage(f, -fw / 2, -fh / 2, fw, fh); ctx.restore();
            }
            hdrGain(V, f, ctx);
            if (raw) { try { yield { i, canvas: cv, ctx, frame: f }; } finally { f.close(); } }
            else { f.close(); yield { i, canvas: cv, ctx }; }
          } else f.close();
        } catch (e) { try { f.close(); } catch (_) {} throw e; }
        continue;
      }
      if (flushing === "done") break;
      await new Promise(r => { wake = r; setTimeout(r, 50); });
    }
  } finally {
    queue.forEach(f => f.close());
    if (dec.state !== "closed") dec.close();
  }
}
