// 영상 → 분석 데이터(D) → 리포트 HTML. analyze.py와 같은 순서: 포즈 추적 → 키 H → 스윙 후보 → 공·접촉 → 종류·세팅 자세 → 사진. 화면(DOM)은 건드리지 않음.
import { FilesetResolver, PoseLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/vision_bundle.mjs";
import { openVideo, segment, frames, roiPix } from "./video.js?v=b4b50d4b";
export { openVideo, segment, fileSource, urlSource } from "./video.js?v=b4b50d4b";
import * as A from "./analysis.js?v=b4b50d4b";
import * as B from "./ball.js?v=b4b50d4b";
import { sampleFrames, linePoints, netDir, medianY } from "./court.js?v=b4b50d4b";
import * as F from "./flight.js?v=b4b50d4b";
import { openPoser } from "./pose_gpu.js?v=b4b50d4b";
import * as Who from "./who.js?v=b4b50d4b";

const MODEL_REMOTE = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";  // 버전 고정 (2026-12-24): latest는 파일이 바뀌면 점수가 예고 없이 달라짐. 안의 모델은 PC 파일과 같음(CRC 확인)
const fin = Number.isFinite;
let log = () => {};

// 자세 모델 파일. PC와 같은 파일이 옆에 있으면 그것을, 없으면 구글 배포본(같은 'full' 모델). 두 방식이 같이 씀
let task = null;
function taskFile() {
  return task = task || (async () => {
    for (const u of ["../models/pose_landmarker_full.task", MODEL_REMOTE]) try { const r = await fetch(u); if (r.ok) return new Uint8Array(await r.arrayBuffer()); } catch (e) {}
    throw new Error("분석 모델을 받지 못했어요. 인터넷 연결을 확인해 주세요.");
  })().catch(e => { task = null; throw e; });
}
// 모델 파일(zip, 압축 없이 묶음) 안의 파일 하나
function unzip(b, name) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), T = new TextDecoder();
  let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  for (let p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); n--;) {
    const ln = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), size = v.getUint32(p + 24, true);
    if (T.decode(b.subarray(p + 46, p + 46 + ln)) === name && !v.getUint16(p + 10, true)) { const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true); return b.slice(s, s + size); }
    p += 46 + ln + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  throw new Error("모델 파일에 없음 " + name);
}

let lmk = null, lmkDelegate = null, lmkCv = null;
// 앱이 오래 뒤에 있으면 브라우저가 그래픽 계산을 거둬 감 → 그 뒤로는 오류도 없이 '사람 없음'만 돌려줌 (2026-12-26, 갤럭시 S23+에서 확인)
const gpuGone = () => { if (lmkDelegate !== "GPU" || !lmkCv) return false; const g = lmkCv.getContext("webgl2"); return !g || g.isContextLost(); };
export async function getLandmarker(delegate) {
  if (lmk && lmkDelegate === delegate && !gpuGone()) return lmk;
  if (lmk) { try { lmk.close(); } catch (e) {} lmk = null; }  // GPU를 잃은 뒤에는 닫기도 실패할 수 있음
  log("분석 모델 불러오는 중… (처음 한 번 약 10MB)");
  const fileset = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm");
  const base = { modelAssetBuffer: (await taskFile()).slice() };
  // 계산에 쓰는 화면을 직접 만들어 넘김: 거둬 갔는지 볼 수 있게 (라이브러리가 스스로 만들 때와 같은 종류)
  const ua = navigator.userAgent, sf = ua.includes("Safari") && !ua.includes("Chrome"), ver = /Version\/(\d+).*Safari/.exec(ua);
  const canvas = typeof OffscreenCanvas !== "undefined" && (!sf || ver && +ver[1] >= 17) ? new OffscreenCanvas(1, 1) : document.createElement("canvas");
  lmk = await PoseLandmarker.createFromOptions(fileset, {
    canvas,
    baseOptions: { ...base, delegate }, runningMode: "IMAGE", numPoses: 2,
    minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4,
  });
  lmkDelegate = delegate; lmkCv = canvas;
  return lmk;
}

// ---- 자세 찾기 두 가지. 어느 쪽이든 step(item, look, state)를 프레임마다 부름(기다림). look은 analysis.js 설명 참고. step은 선수를 찾았으면 true
// (1) WebGPU (2026-12-26): 영상을 몇 곳(lanes)에서 나란히. 갤럭시 S23+에서 분석 시간 −47%, 값은 예전 방식보다 PC에 가까움. 안 되면 (2)로
export const opt = { gpu: true, K: 2 };  // K = 나란히 몇 곳 (폰에서 2곳이 가장 빠름)
let poser = null, noGpu = 0, worked = false;
export const retryGpu = () => { if (worked) noGpu = Math.min(noGpu, 1); };  // 분석을 새로 시작할 때: 된 적이 있는 폰이면 한 번 더 해 봄 (2026-12-31)
class GpuErr extends Error {}
async function getPoser() {
  if (poser && !poser.lost()) return poser;
  if (poser) { poser.close(); poser = null; }
  try { log("분석 모델 불러오는 중… (처음 한 번 약 16MB)"); poser = await openPoser(unzip(await taskFile(), "pose_landmarks_detector.tflite")); worked = true; }
  catch (e) { console.warn("WebGPU를 쓸 수 없음 → 예전 방식", e); if (!document.hidden) noGpu++; }
  return poser;
}
const LOOK_MS = 20000;
// lanes = [{want, state, step}]. step이 "end"를 돌려주면 그 곳은 거기서 끝. 끝까지 했으면 true, 예전 방식으로 해야 하면 false. 멈추기·영상 읽기 오류는 그대로 던짐.
// 도중에 그래픽 장치를 거둬 가면 새로 만들어 곳마다 마지막으로 선수를 찾은 다음 프레임부터 이어 감 → 결과는 안 끊긴 것과 같음
export async function lanesPose(V, delegate, lanes) {
  if (delegate !== "GPU" || !opt.gpu || noGpu > 1 || !navigator.gpu || V.rot || typeof VideoFrame === "undefined") return false;
  lanes.forEach(L => { L.from = -1; L.keep = { ...L.state }; });
  for (let tries = 0; ;) {
    const G = await getPoser(); if (!G) return false;
    const at = lanes.reduce((s, L) => s + L.from, 0);
    let dead = null;
    const one = async (L) => {
      const S = G.slot(), Vk = Object.assign(Object.create(V), { data: V.reader() });
      try {
        for await (const item of frames(Vk, (i) => i > L.from && L.want(i), true)) {
          if (dead) throw dead;
          const c = item.frame.colorSpace; if (c && ["hlg", "pq", "arib-std-b67", "smpte2084"].includes(c.transfer)) throw Object.assign(new GpuErr("HDR 영상"), { skip: true });
          const look = async (...win) => {
            let t; const late = new Promise((_, no) => { t = setTimeout(() => { G.kill(); no(new Error("멈춤")); }, LOOK_MS); });
            try { const r = await Promise.race([G.look(item.frame, V, win, S), late]); if (G.lost()) throw new Error("끊김"); return r; }
            catch (e) { G.kill(); throw new GpuErr(e && e.message); } finally { clearTimeout(t); }
          };
          const ok = await L.step(item, look, L.state, () => { if (dead) throw dead; });
          if (ok === "end") break;
          if (ok) { L.from = item.i; L.keep = { ...L.state }; }
        }
        L.done = true;
      } catch (e) { dead = dead || e; throw e; } finally { S.free(); }
    };
    const bad = (await Promise.allSettled(lanes.map(L => L.done ? null : one(L)))).filter(r => r.status === "rejected").map(r => r.reason);
    if (!bad.length) return true;
    const real = bad.find(e => !(e instanceof GpuErr)); if (real) throw real;
    if (bad.some(e => e.skip)) return false;
    console.warn("그래픽 계산이 끊김 → 이어서", bad[0].message);
    if (lanes.reduce((s, L) => s + L.from, 0) > at) tries = 0; else if (++tries > 2) { noGpu++; return false; }
    lanes.forEach(L => { if (!L.done) Object.assign(L.state, L.keep); });
  }
}
// 영상 전체를 K곳에서 나란히 따라감. 앞 구역은 자기 끝을 지나 뒤 구역의 자세와 똑같아질 때까지 이어 감 → 한 줄로 따라간 것과 결과가 같음(랠리 12개에서 2~32장이면 같아짐, 시험 215개 최대 56장)
// who = 복식에서 고른 '나'(who.js learn의 M). 없으면 예전과 똑같이 trackFrame
export const DUO = 3;  // 복식에서 나를 따라가는 방식. 2 = 가까이 선 파트너 옆의 나도 찾음, 3 = 찾은 뒤에도 놓치지 않고 따라감·헛스윙 빼기 (2027-01-01). 다르면 앱이 그 랠리를 새로 분석함
const follow = (who, V, log, tops = []) => who ? (item, look, state) => Who.followMe(look, V.W, V.H, state, who, (pts) => { const f = Who.colorsOf(item, V, pts); if (f && Who.scoreOf(who, f) > 0) tops.push(f[2]); return f; }, log, item.i) : (item, look, state) => A.trackFrame(look, V.W, V.H, state);
async function trackWhole(V, delegate, seen, who = null, tops = []) {
  const n = V.n, K = Math.max(1, Math.min(opt.K, Math.floor(n / 90))), at = Array.from({ length: K + 1 }, (_, k) => Math.floor(n * k / K)), owner = (i) => at.findIndex((a, k) => i >= a && i < at[k + 1]);
  const O = Array.from({ length: K }, () => new Map()), end = new Array(K).fill(null), logs = O.map(() => ({}));
  const go = logs.map(L => follow(who, V, L, tops));
  const lanes = O.map((mine, k) => ({
    want: (i) => i >= at[k], state: { prev: null, lost: 0 },
    step: async (item, look, state, alive) => {
      const i = item.i, got = await go[k](item, look, state);
      mine.set(i, got);
      if (i < at[k + 1]) { seen(item); return !!got; }
      const j = owner(i); while (!O[j].has(i) && !lanes[j].done) { alive(); await new Promise(r => setTimeout(r, 5)); }
      const b = O[j].get(i);
      if (got && b && got.pts.every((p, q) => p[0] === b.pts[q][0] && p[1] === b.pts[q][1] && p[2] === b.pts[q][2])) { end[k] = i; return "end"; }
      return !!got;
    },
  }));
  if (!await lanesPose(V, delegate, lanes)) return null;
  const R = [], log = {}; for (let i = 0, k = 0; i < n; i++) { if (i === end[k]) k = owner(i); R.push(O[k].get(i) || null); if (who && i in logs[k]) log[i] = logs[k][i]; }
  if (who) Who.clean(R, log);
  return R;
}
// 네모를 작은 캔버스에 잘라 그린 뒤 찾기 (예전 방식의 look)
const lookOn = (detect, src, tmp) => (x0, y0, cw, ch, sw, sh) => {
  tmp.width = sw; tmp.height = sh;
  const c = tmp.getContext("2d");
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = sw > cw ? "low" : "high";
  c.drawImage(src, x0, y0, cw, ch, 0, 0, sw, sh);
  return detect(tmp);
};
// (2) 예전 방식 (MediaPipe WebGL·CPU): 프레임을 차례로 하나씩.
// 도중에 브라우저가 그래픽 계산을 거둬 가면 새로 만들어 마지막으로 선수를 찾은 다음 프레임부터 그때 상태로 이어 감 → 결과는 안 끊긴 것과 같음 (2026-12-26). 3번 연속 나아가지 못하면 오류(앱이 CPU로 다시 함)
export async function eachPose(V, delegate, want, state, step) {
  const tmp = document.createElement("canvas");
  for (let from = -1, tries = 0; ;) {
    const L = await getLandmarker(delegate).catch(async (e) => { if (!document.hidden || ++tries > 3) throw e; await new Promise(r => setTimeout(r, 5000)); }), a = from;
    if (!L) continue;
    let keep = { ...state }, gone = false;
    for await (const item of frames(V, (i) => i > a && want(i))) {
      const ok = await step(item, lookOn((cv) => L.detect(cv), item.canvas, tmp), state);
      if (gone = gpuGone()) break;
      if (ok) { from = item.i; keep = { ...state }; }
    }
    if (!gone) { await new Promise(r => setTimeout(r, 0)); gone = gpuGone(); }  // 끝부분에서 거둬 간 경우
    if (!gone) return;
    if (from > a) tries = 0; else if (++tries > 3) throw new Error("그래픽 계산이 자꾸 멈춰요.");
    console.warn(`그래픽 계산을 새로 시작 (${from + 1}번째 장면부터)`);
    Object.assign(state, keep);
  }
}

async function loadTemplate() {
  for (const u of ["report_template.html?v=b4b50d4b", "../report_template.html"]) {
    try { const r = await fetch(u); if (r.ok) return await r.text(); } catch (e) {}
  }
  throw new Error("리포트 양식(report_template.html)을 찾지 못했어요.");
}

// 촬영 각도 미리 보기 (2026-12-19): 구간들(ranges=[[a,b],...])에서 프레임 maxN장을 고르게 골라 자세를 찾고 리포트와 같은 cameraView(골반 방향)를 계산.
// 측정값에는 안 씀. 분석 전에 "이 각도면 거리 판정이 빠져요"를 알려 주는 용도.
// 검증: 12/18 랠리 66개를 영상 전체에서 48장 → 리포트 값과 ±30° 구분 66/66 같음, 차이 중앙값 0.5~1.2°(p90 5°). 처음 5초만 보면 55/65로 틀림(연습 영상을 '좋은 각도'로 봄).
const GONE = new Error("다른 영상을 고름");
export async function quickView(V, ranges, { delegate = "GPU", hand = "r", maxN = 48, alive = () => true } = {}) {
  const tot = ranges.reduce((s, [a, b]) => s + Math.max(0, Math.min(b, V.dur) - a), 0) || 1;
  const P = [], Wd = [];
  for (const [a, b] of ranges) {
    const S = segment(V, a, Math.min(b, V.dur));
    const want = Math.max(2, Math.round(maxN * (Math.min(b, V.dur) - a) / tot)), step = Math.max(1, Math.floor(S.n / want));
    const got = new Map(), pick = (i) => i % step === 0;
    const one = async (item, look, state) => { if (!alive()) throw GONE; const g = await A.trackFrame(look, S.W, S.H, state); got.set(item.i, g); return !!g; };
    try { if (!await lanesPose(S, delegate, [{ want: pick, state: { prev: null, lost: 0 }, step: one }])) await eachPose(S, delegate, pick, { prev: null, lost: 0 }, one); }
    catch (e) { if (e === GONE) return null; throw e; }
    for (const g of got.values()) if (g) { P.push(g.pts); Wd.push(g.w); }
  }
  return { view: A.cameraView(P, Wd, hand), found: P.length };
}

// 화면에 몇 사람이 있나 (복식, who.js crowd). 장면 몇 개만 골라 읽음
export async function people(V, ranges, { delegate = "GPU", alive = () => true, n = 36, shift = 0.5 } = {}) {
  const run = async (set, step) => { const one = async (item, look) => { await step(item, look); return true; }, want = (i) => set.has(i); if (!await lanesPose(V, delegate, [{ want, state: {}, step: one }])) await eachPose(V, delegate, want, {}, one); };
  return Who.crowd(V, ranges, { n, shift, alive, run });
}
export { learn, scoreOf, nearer } from "./who.js?v=b4b50d4b";
export const viewOf = (S, hand) => A.cameraView(S.map(s => s.pts), S.map(s => s.w), hand);

// input = File 또는 이미 연 영상(openVideo / segment 결과). name = 리포트에 쓸 이름(기본: 파일 이름)
export async function analyze(input, { hand = "r", delegate = "GPU", onStatus = () => {}, onProgress = () => {}, debug = false, pose = null, world = null, view: pcView = null, name = null, few = false, who = null } = {}) {  // few = 사진을 샷마다 앱이 남기는 2장만
  // pose (개발용): PC 리포트의 포즈를 그대로 써서 공·접촉 계산만 비교 → 차이가 포즈 때문인지 이식 오류인지 가름
  log = onStatus;
  const t0 = performance.now();
  log("영상 여는 중…");
  const V = input.dec ? input : await openVideo(input);
  const { n, W, H, fps } = V;
  const P = [], Wd = [];
  const nanRow = () => A.KP_NAMES.map(() => [NaN, NaN, NaN]);
  let done = 0, eng = null;
  const tops = [], netAt = sampleFrames(n), lineAt = new Map();  // 코트 선 → 네트 방향(어깨 각도의 0°)·카메라 자리(친 공 계산), 프레임 5장
  const grab = (i, ctx) => { if (!netAt.delete(i)) return; const px = ctx.getImageData(0, 0, W, H).data; lineAt.set(i, [linePoints(px, W, H), B.grayAndYellow(px, W, H).gray]); };
  if (pose) { pose.forEach((fr, i) => { P[i] = fr; Wd[i] = world ? world[i] : nanRow(); }); for await (const { i, ctx } of frames(V, (i) => netAt.has(i))) grab(i, ctx); }
  else {
    const seen = (item) => {
      grab(item.i, { getImageData: (...a) => item.ctx.getImageData(...a) });  // 캔버스는 정말 읽을 때만 그리게
      if (++done % 10) return;
      const sec = (performance.now() - t0) / 1000, d = Math.min(done, n);
      log(`자세 찾는 중 ${d}/${n} 프레임 · ${sec.toFixed(0)}초 · 남은 시간 약 ${Math.round(sec / d * (n - d))}초`);
      onProgress(0.85 * d / n);  // 자세 85% · 공 8% · 사진과 친 공 7% (공·사진 단계에서도 진행이 보이고 멈출 수 있게, 2026-12-25)
    };
    const R = await trackWhole(V, delegate, seen, who && who.M, tops);
    eng = R ? "webgpu" : delegate;
    if (R) R.forEach((got, i) => { P[i] = got ? got.pts : nanRow(); Wd[i] = got ? got.w : nanRow(); });
    else {
      done = 0; log("분석 모델 불러오는 중… (처음 한 번 약 10MB)");
      const R1 = [], log1 = {}, go = follow(who && who.M, V, log1, tops);
      await eachPose(V, delegate, () => true, { prev: null, lost: 0 }, async (item, look, state) => {
        const got = R1[item.i] = await go(item, look, state); seen(item);
        return !!got;
      });
      if (who) Who.clean(R1, log1);
      for (let i = 0; i < n; i++) { const got = R1[i]; P[i] = got ? got.pts : nanRow(); Wd[i] = got ? got.w : nanRow(); }
    }
  }
  const lines = [...lineAt.entries()].sort((a, b) => a[0] - b[0]).map(x => x[1]), linePts = lines.map(x => x[0]), grays = lines.map(x => x[1]);
  for (let i = 0; i < n; i++) if (!P[i]) { P[i] = nanRow(); Wd[i] = nanRow(); }
  const tm = [performance.now()];  // 단계별 걸린 시간 (자세 / 공 / 사진·친 공): meta.st
  const cover = P.filter(fr => fin(fr[0][0])).length / n;
  const Hpx = A.heightPx(P);
  if (!fin(Hpx)) throw Object.assign(new Error(who ? "이 영상에서는 내가 안 보여요." : "선수를 찾지 못했어요. 선수가 크게 보이게 찍은 영상으로 다시 해 주세요."), { final: true });  // final = 다른 방식으로 다시 해도 같음
  const Hs = A.heightTrack(P, V.ts, Hpx, fps);  // 프레임마다 키 (2026-12-24)
  const { picked, v } = A.findShots(P, fps, Hpx, hand, Hs);
  const view = pcView || A.cameraView(P, Wd, hand);  // pcView (개발용) = PC 포즈로 비교할 때 PC의 촬영 방향
  // 복식에서 내가 네트에 붙어 있던 랠리는 발이 화면 아래쪽이라 코트 선을 못 찾음 → 영상 전체의 발·머리 높이(who.y)로 한 번 더
  const net = netDir(linePts, medianY(P, [A.NI.nose]), medianY(P, [A.NI.l_an, A.NI.r_an]), W, H) || (who && who.y ? netDir(linePts, who.y[0], who.y[1], W, H) : null);
  // 2차 디코딩: 스윙마다 접촉 ±0.35초에서 공 찾기 (ball_contact). 프레임 f의 후보는 f-2, f, f+2가 필요 → 5프레임만 들고 있음
  const hip = A.hipTrack(P);
  // 샷마다 그 순간 키 h로 찾음(measure_shots와 같음, 2026-12-24)
  const mk = (c0, h) => ({ c0, h, more: {}, w: B.ballWindow(hip, c0, fps, h, n, W, H), store: new Map(), blobs: {}, yel: new Map(), bc: null });
  const side = (c, prev, h) => A.turnedSide(P, Wd, c, prev, view, fps, h, hand);  // 백핸드 쪽으로 돌아 있었으면 서브가 아님 (measure_shots와 같음)
  const cand = (c, i, h) => { const bh = side(c, i ? picked[i - 1] : null, h) === "백핸드"; return { ...mk(bh ? c : A.serveTop(P, c, fps, h, hand), h), bh, peak: c, vp: v[c] }; };
  const BW = picked.map((c, i) => cand(c, i, Hs[c]));
  const wrXY = P.map(fr => [fr[A.NI[hand + "_wr"]][0], fr[A.NI[hand + "_wr"]][1]]);
  const ankY = P.map(fr => Math.max(fr[A.NI.l_an][1], fr[A.NI.r_an][1]));  // 아래쪽 발목 (못 보면 NaN)
  const finish = (x) => { if (x.bc === null && x.w) { x.bc = B.ballContact(x.blobs, hip, x.c0, fps, x.h, wrXY, (f) => x.yel.get(f), W, H, x.more, ankY) || undefined; if (x.bc && B.passedBy(x.blobs, x.bc[0], x.bc[1], x.h, fps)) { x.more.miss = x.bc[0]; x.bc = undefined; x.more.kink = null; } } x.yel.clear(); x.store.clear(); };
  let colorPath = null;
  // 복식에서 고른 내가 공처럼 노란 윗옷이면 옷 위의 점은 공으로 안 봄 (2027-01-01: 걷거나 스텝만 밟았는데 샷이 3개 나왔음)
  const shirt = tops.length > 2 && tops.slice().sort((a, b) => a - b)[tops.length >> 1] < -60;
  const onShirt = (p, b, h) => { const q = ["l_sh", "r_sh", "l_hip", "r_hip"].map(k => p[A.NI[k]]), X = q.map(v => v[0]), Y = q.map(v => v[1]), m = 0.07 * h; return b[0] > Math.min(...X) - m && b[0] < Math.max(...X) + m && b[1] > Math.min(...Y) - m && b[1] < Math.max(...Y) + m; };
  const lookFor = async (L) => {
    const inWin = (i) => L.some(x => x.w && i >= x.w.a - 2 && i <= x.w.b + 2);
    if (L.some(x => x.w)) for await (const item of frames(V, inWin, true)) {
      const i = item.i;
      onProgress(0.85 + 0.08 * i / n);
      for (const x of L) {
        if (!x.w || i < x.w.a - 2 || i > x.w.b + 2) continue;
        const px = await roiPix(item, V, x.w.roi);
        colorPath = px.how;
        x.store.set(i, px);
        x.yel.set(i, B.yellowness(px, x.w.roi, B.ballArea(hip[x.c0], x.h, W, H)));  // 라켓에 가려진 공 찾기용
        const f = i - 2;  // f+2 가 막 들어옴
        if (f >= x.w.a && f <= x.w.b && x.store.has(f - 2) && x.store.has(f)) {
          x.blobs[f] = B.ballBlobs(x.store.get(f - 2), x.store.get(f), px, x.w.roi[0], x.w.roi[1], x.h);
          if (shirt) x.blobs[f] = x.blobs[f].filter(b => !onShirt(P[f], b, x.h));
        }
        x.store.delete(i - 4);
        if (i === x.w.b + 2) finish(x);  // 창이 끝나면 바로 계산하고 메모리를 비움
      }
    }
    L.forEach(finish);
  };
  if (BW.length) log("공 찾는 중…");
  await lookFor(BW);
  const lim = Math.trunc(0.3 * fps);
  const mid = P.map(fr => ["l_sh", "r_sh", "l_hip", "r_hip"].reduce((a, k) => a + fr[A.NI[k]][0], 0) / 4), front = A.isFront(view, net);
  // 믿을 수 없는 공 위치: 정면에서 공이 손목과 몸 가운데에 둘 다 붙어 있음 = 이미 맞고 몸 앞을 지나가는 공(onBody), 또는 라켓이 닿을 수 없는 곳(REACH), 또는 바닥에 튄 공(2026-12-26) (analyze.py measure_shots와 같음)
  const wd = (b) => Math.hypot(b[1][0] - wrXY[b[0]][0], b[1][1] - wrXY[b[0]][1]);
  const onBody = (b, h) => !!(front && b[1]) && wd(b) < 0.15 * h && Math.abs(b[1][0] - mid[b[0]]) < 0.15 * h;
  const far = (b, h) => !!b[1] && (wd(b) > 0.7 * h || wd(b) > 0.5 * h && b[1][1] > ankY[b[0]] || onBody(b, h));
  const toss = (b, h) => A.tossing(P, b[0], fps, h, hand);  // 서브 토스는 샷이 아님 (2027-01-01)
  for (const x of BW) {
    x.seen = !!x.bc && Math.abs(x.bc[0] - x.c0) <= lim && onBody(x.bc, x.h);  // 공은 있었으니 샷은 맞음(자리만 못 믿음)
    if (!x.bc || Math.abs(x.bc[0] - x.c0) > lim || far(x.bc, x.h) || !x.bh && toss(x.bc, x.h)) x.bc = null;
  }
  // 못 찾은 샷만 0.25초 앞, 그다음 0.25초 뒤에서 다시 (2026-12-24, analyze.py measure_shots와 같음). 영상은 한 번만 더 읽음
  // 복식은 0.5초 앞도: 살짝 갖다 댄 샷은 손이 느려서 뒤의 다른 동작이 후보로 잡힘 (2027-01-01)
  const again = (who ? [-0.25, 0.25, -0.5] : [-0.25, 0.25]).flatMap(dt => BW.filter(x => !x.bc).map(x => ({ ...mk(Math.max(0, Math.min(n - 1, x.c0 + Math.trunc(dt * fps))), x.h), of: x, dt })));
  // 그래도 없으면 두 번째로 빠른 순간을 보통 후보처럼 (2026-12-25, secondPeak). 영상은 같이 읽고, 판단은 위의 다시 찾기 다음에
  const second = BW.map((x, i) => { const p = x.bc ? null : A.secondPeak(v, x.peak, picked, fps); return p === null ? null : { ...cand(p, i, x.h), of: x }; }).filter(Boolean);
  await lookFor([...again, ...second]);
  const missed = (x, b) => Math.abs(b[0] - (x.more.miss ?? -999)) < 0.15 * fps;  // 헛스윙으로 확인된 순간(창 끝에서는 지나가는 공인지 안 보임)
  for (const y of again) if (!y.of.bc && y.bc && !missed(y.of, y.bc) && y.bc[2] && Math.abs(y.bc[0] - y.c0) <= lim && !far(y.bc, y.h) && !toss(y.bc, y.h) && (y.bc[0] - y.of.c0) * y.dt >= 0 && BW.every(x => !x.bc || Math.abs(x.bc[0] - y.bc[0]) > 0.5 * fps)) y.of.bc = y.bc;
  for (const { of, peak, h, c0, bc, vp } of second) if (!of.bc && bc && !missed(of, bc) && Math.abs(bc[0] - c0) <= lim && !far(bc, h) && !toss(bc, h) && BW.every(x => !x.bc || Math.abs(x.bc[0] - bc[0]) > 0.5 * fps)) Object.assign(of, { peak, c0, bc, vp });
  // 그래도 없으면 한 줄로 이어진 궤적이 라켓 곁에서 꺾인 점 (2026-12-26, kinkContact)
  for (const x of BW) {
    const k = x.bc ? null : x.more.kink;
    if (!k || Math.abs(k[1][0] - mid[k[0]]) < 0.15 * x.h && wd(k) < 0.15 * x.h) continue;
    if (k[1][0] >= 0 && k[1][0] < W && k[1][1] >= 0 && k[1][1] < H && !toss(k, x.h) && BW.every(y => !y.bc || Math.abs(y.bc[0] - k[0]) > 0.5 * fps)) x.bc = [k[0], k[1], true, k[0]];
  }
  // 복식: 네트 앞에서 친 공은 두세 장면 만에 화면 밖으로 나가 '나간 공'으로 안 보임 → 들어오던 공이 라켓 곁에서 방향을 바꾼 곳 (2026-12-31, who.js quickHit)
  if (who) for (const x of BW) {
    const k = x.bc || "miss" in x.more ? null : Who.quickHit(x.blobs, wrXY, x.h, x.c0, lim);
    if (k && B.passedBy(x.blobs, k[0], k[1], x.h, fps)) { x.more.miss = k[0]; continue; }  // 헛스윙
    if (k && !toss(k, x.h) && BW.every(y => !y.bc || Math.abs(y.bc[0] - k[0]) > 0.5 * fps)) x.bc = [k[0], k[1], true, k[0]];
  }
  const dbgBlobs = !debug ? null : (BW.map(x => ({ c0: x.c0, roi: x.w && x.w.roi, blobs: Object.fromEntries(Object.entries(x.blobs).map(([f, bs]) => [f, bs.map(b => [Math.round(b[0] * 10) / 10, Math.round(b[1] * 10) / 10, b[2]])])) })));
  const pre = Math.trunc(1.05 * fps), post = Math.trunc(0.2 * fps);
  // 공을 못 찾은 후보 중 손목이 너무 빠르거나(5H/초↑, 추적 오류) 느린 것(2.5H/초↓, 걷기·라켓 돌려놓기)은 샷이 아님 (analyze.py FAST_NOISE·SLOW_NOISE와 같음)
  // 라켓 곁에 공이 없던 것(빈 스윙·공 줍기, NEAR_BALL)도 샷이 아님 (2026-12-26). 긴 영상에서 고른 랠리면 공이 하나도 안 보여도 뺌(is_rally)
  const anyBall = /_랠리\d+$/.test(name || (V.name || "").replace(/\.[^.]+$/, "")) || BW.some(x => x.bc || x.seen);
  let shots = [];
  for (const { c0, h, bc, peak } of BW.filter(x => (x.bc || !("miss" in x.more)) && (x.bc || x.seen || A.serveShape(P, x.c0, fps, x.h, hand) || !(x.vp > 5 || anyBall && (x.vp < 2.5 || (x.more.near ?? 9) < B.NEAR_BALL))))) {
    if (!bc && c0 !== peak && shots.length && c0 - shots[shots.length - 1].contact < 1.5 * fps) continue;  // 머리 위로 넘긴 라켓을 내리는 동작이 서브로 보임
    let [c, ball, pair, hit] = bc || [c0, null, false, null];
    const prev = shots.length ? shots[shots.length - 1].contact : null;
    if (side(c, prev, h) !== "백핸드") [c, ball] = A.serveFix(P, c, ball, fps, h, hand, pair);
    let kind = A.ballSide(A.classify(P, c, h, hand, fps), P, c, ball, h, A.isFront(view, net), hand);
    const turned = side(c, prev, h);
    if (turned === "백핸드" || turned && kind === "백핸드") kind = turned;
    if (kind !== "서브/스매시" && ball && !fin(wrXY[c][1])) {  // 맞는 순간 몸이 가려 손 높이를 모르면 공 높이로 (2027-01-01, analyze.py와 같음)
      let nz = null; for (let f = Math.max(0, c - Math.trunc(0.2 * fps)); f <= Math.min(n - 1, c + Math.trunc(0.2 * fps)); f++) { const y = P[f][A.NI.nose][1], d = Math.abs(f - c); if (fin(y) && (!nz || d < nz[0] || d === nz[0] && y < nz[1])) nz = [d, y]; }
      if (nz && nz[1] - ball[1] > 0.35 * h) kind = "서브/스매시";
    }
    const nr = [Math.max(0, c - Math.trunc(0.15 * fps)), c + Math.trunc(0.15 * fps) + 1], hand2 = wrXY.slice(...nr);
    if (ball && hand2.filter(p => fin(p[1])).length >= 0.5 * hand2.length && Math.max(...Array.from(v.slice(...nr)).filter(fin)) < (kind === "서브/스매시" ? B.HOLD_UP : B.HOLD)) continue;  // 라켓을 들고만 있거나 걷던 장면: 라켓 머리를 공으로 봤음 (2027-01-01, analyze.py와 같음)
    if (ball && shots.length && shots[shots.length - 1].ball && c - shots[shots.length - 1].contact < fps) continue;  // 치고 1초 안에 또 친 것은 라켓을 되돌리는 동작 (2027-01-01, analyze.py와 같음)
    const { top, hold } = A.setPosition(P, c, fps, h, hand);
    const a = Math.max(0, c - pre), b = Math.min(n - 1, c + post);
    shots.push({ contact: c, contact_auto: c, backswing: top, backswing_auto: top, hold, kind,
      ball, ball_auto: ball != null, ball_frame: ball ? hit : null, a, b, box: A.cropBox(P, a, b, Hs[c], W, H), imgs: [] });
  }
  // 공을 못 찾은 샷 바로 뒤(1.5초 안)에 서브/스매시가 있으면 그 앞은 토스·공 튀기기 (2026-12-26, analyze.py와 같음)
  shots = shots.filter((s, i) => !(!s.ball && i + 1 < shots.length && shots[i + 1].kind === "서브/스매시" && shots[i + 1].contact - s.contact < 1.5 * fps));
  tm.push(performance.now());
  // 친 뒤의 공 (2026-12-24, analyze.py flights와 같음): 코트 선으로 카메라 자리 → 샷마다 접촉 뒤 0.8초의 공 후보 → 속도·회전·네트 여유·떨어질 자리. 사진 만들 때 같이 읽음
  const cam = shots.length ? F.calibrate(linePts, grays, medianY(P, [A.NI.l_an, A.NI.r_an]), W, H) || (who && who.y ? F.calibrate(linePts, grays, who.y[1], W, H) : null) : null;
  grays.length = 0;
  const foot = ["l", "r"].flatMap(s => ["an", "heel", "ft"].map(k => A.NI[`${s}_${k}`])), big = 3500 * (Math.max(W, H) / 1920) ** 2;
  const at = (s) => s.ball_frame ?? s.contact;  // 속도는 맞은 시각부터 (analyze.py flights와 같음, 2026-12-31)
  const FW = !cam ? [] : shots.map((s, i) => {
    const c = at(s), h = Hs[c], feetIn = (a, b) => P.slice(Math.max(0, a), Math.max(0, b)).map(fr => foot.map(k => fr[k])).filter(a => a.every(p => fin(p[0]) && fin(p[1]))), near = feetIn(c - 3, c + 4);
    const xy = s.ball || [wrXY[c][0], wrXY[c][1] - 0.2 * h];
    if (!near.length || !xy.every(fin) || !s.ball && s.kind !== "서브/스매시") return null;
    const m = (a) => { const b = a.sort((x, y) => x - y), k = b.length >> 1; return b.length % 2 ? b[k] : (b[k - 1] + b[k]) / 2; };
    const mx = (a) => a.reduce((t, p) => t + p[0], 0) / a.length, my = (a) => Math.max(...a.map(p => p[1])), stand = s.kind === "서브/스매시" ? feetIn(c - Math.trunc(fps + 0.5), c - Math.trunc(0.4 * fps + 0.5)).map(a => [mx(a), my(a)]) : [];  // 뛰기 전 발 (flight.js standY)
    return { s, c, h, xy, stand, feet: [m(near.map(a => a.reduce((t, p) => t + p[0], 0) / a.length)), m(near.map(a => Math.max(...a.map(p => p[1]))))],
      roi: F.roiOf(cam, xy, h, W, H), a: Math.max(0, c - 1), b: Math.min(n - 3, c + Math.trunc(0.8 * fps), (i + 1 < shots.length ? at(shots[i + 1]) : n) - 5) + 2, store: new Map(), blobs: {} };
  }).filter(Boolean);
  const step = (i) => onProgress(0.93 + 0.07 * i / n);
  await photos(V, shots, FW.length ? { want: (i) => FW.some(x => i >= x.a && i <= x.b), on: async (i, item) => {
    for (const x of FW) if (i >= x.a && i <= x.b) {
      const q = await roiPix(item, V, x.roi), p = x.store.get(i - 4), m = x.store.get(i - 2);
      x.store.set(i, q);
      if (p) { x.blobs[i - 2] = B.ballBlobs(p, m, q, x.roi[0], x.roi[1], x.h, big); x.store.delete(i - 4); }
      if (i === x.b) x.store.clear();
    }
  } } : null, step, few);
  tm.push(performance.now());
  for (const x of FW) x.s.flight = F.flight(cam, x.blobs, x.c, V.ts, x.xy, !!x.s.ball, x.feet, x.h, fps, W, H, x.stand);
  const r1 = (x) => fin(x) ? Math.round(x * 10) / 10 : null;
  name = name || V.name.replace(/\.[^.]+$/, "");
  const D = {
    video: name, fps, ts: V.ts.map(x => Math.round(x * 1000) / 1000), n, W, H, Hpx: Math.round(Hpx * 10) / 10, hand,
    kp: A.KP_NAMES,
    pose: P.map(fr => fr.map(p => [r1(p[0]), r1(p[1]), fin(p[2]) ? Math.round(p[2] * 100) / 100 : 0])),
    world: Wd.map(fr => fr.map(p => p.map(x => fin(x) ? Math.round(x * 1e4) / 1e4 : null))),
    speed: v.map(x => fin(x) ? Math.round(x * 100) / 100 : 0),
    view, net, cam, airV: 3, trk: 2, shots, src: null, t0: Math.round(V.start * 1000) / 1000,
    meta: { app: "web-2", delegate, eng, color: colorPath, sec: Math.round((performance.now() - t0) / 100) / 10, cover: Math.round(cover * 100) / 100, st: [tm[0] - t0, tm[1] - tm[0], tm[2] - tm[1]].map(x => Math.round(x / 100) / 10) },
  };
  if (who) D.who = { id: who.id, pic: who.pic, e: DUO };  // 복식에서 고른 사람
  if (debug) Object.defineProperty(D, "_blobs", { value: dbgBlobs, enumerable: false });
  return D;
}

// 샷 구간 사진만 잘라서 저장 (PC와 같이 360px JPEG). 종합 리포트에서 랠리 리포트를 열 때 다시 부른다.
// also = {want(i), on(i, item)}: 같은 읽기에서 다른 계산도 같이 (친 뒤의 공)
// few = 준비 자세·공 맞힌 순간 두 장만 (2026-12-31). 앱은 어차피 slim으로 두 장만 남기는데 샷마다 75장을 만들고 있었음. 나머지는 자세한 리포트를 열 때 만듦
const twoOf = (s) => [s.backswing_auto ?? s.backswing, s.contact_auto ?? s.contact];
export async function photos(V, shots, also = null, step = () => {}, few = false) {
  log("사진 만드는 중…");
  const need = new Map();
  shots.forEach(s => { s.imgs = []; const two = few && twoOf(s); for (let f = s.a; f <= s.b; f++) if (!two || two.includes(f)) need.set(f, (need.get(f) || []).concat([s])); });
  const out = document.createElement("canvas"); out.width = out.height = 360;
  const oc = out.getContext("2d");
  if (need.size || also) for await (const item of frames(V, (i) => need.has(i) || !!also && also.want(i), !!also)) {
    const i = item.i;
    step(i);
    if (also && also.want(i)) await also.on(i, item);
    for (const s of need.get(i) || []) {
      const [x0, y0, w, h] = s.box;
      oc.drawImage(item.canvas, x0, y0, w, h, 0, 0, 360, 360);
      s.imgs[i - s.a] = out.toDataURL("image/jpeg", 0.72).split(",")[1];
    }
  }
  return shots;
}

// combine.py slim()과 같음: 3D 관절 빼고, 샷마다 사진은 준비 자세·공 맞힌 순간 두 장만 (폰 메모리)
const shAngles = (Wd, kp) => { const l = kp.indexOf("l_sh"), r = kp.indexOf("r_sh"); return Wd.map(w => w && w[l] && w[r] && w[l][0] != null && w[r][0] != null ? Math.round(Math.atan2(w[l][2] - w[r][2], w[l][0] - w[r][0]) * 180 / Math.PI) : null); };
export function slim(D) {
  const shots = D.shots.map(s => {
    const keep = {};
    for (const f of twoOf(s)) {
      const j = f - s.a;
      const im = Array.isArray(s.imgs) ? s.imgs[j] : (s.imgs || {})[f];
      if (im) keep[f] = im;
    }
    return { ...s, imgs: keep };
  });
  const { world, ...rest } = D;
  // 3D는 빼도 어깨가 어느 쪽으로 돌았는지(부호)는 어깨 각도 계산에 필요 → 프레임마다 정수 각도만 남김
  if (world && !rest.sa) rest.sa = shAngles(world, D.kp);
  return { ...rest, shots };
}

// 종합 리포트: 계산은 템플릿 JS가 (RAW.clips). app = true면 랠리 리포트 링크를 앱이 연다
export async function combinedHTML(clips, title, extra = {}) {
  const tpl = await loadTemplate();
  return tpl.replace("/*__DATA__*/null", () => JSON.stringify({ title, clips, app: true, ...extra }));  // 함수로 넣음: 이름에 $가 있어도 그대로
}

// 채점 기준 이름 = 리포트 양식 내용의 해시. 양식(판정·점수)이 바뀌면 달라져서, 앱이 옛 기록을 다시 채점함 (2026-12-22)
let ruleP = null;
export function ruleId() {
  return ruleP = ruleP || loadTemplate().then(s => { let h = 5381; for (let i = 0; i < s.length; i++) h = (h * 33 ^ s.charCodeAt(i)) >>> 0; return h.toString(36); }).catch(e => { ruleP = null; throw e; });
}

export async function reportHTML(D) {
  const tpl = await loadTemplate();
  return tpl.replace("/*__DATA__*/null", () => JSON.stringify(D));
}

// ---------------- PC 결과와 비교 (개발용)
// PC 리포트 파일에서 데이터(RAW) 꺼내기
export async function readPC(url) {
  const t = await (await fetch(url)).text();
  const i = t.indexOf("const RAW = ");
  const s = t.slice(i + 12), end = s.search(/;\r?\n/);
  return JSON.parse(s.slice(0, end).trim());
}
export const pcPose = (R) => R.pose.map(fr => fr.map(p => [p[0] ?? NaN, p[1] ?? NaN, p[0] == null ? NaN : p[2]]));

export async function compareWithPC(D, url) {
  const R = typeof url === "string" ? await readPC(url) : url;
  const I = Object.fromEntries(D.kp.map((k, j) => [k, j]));
  const el2d = (X, f, h) => {
    const g = (k) => X.pose[f] && X.pose[f][I[`${h}_${k}`]];
    const sh = g("sh"), el = g("el"), wr = g("wr");
    if (!sh || !el || !wr || sh[0] == null || el[0] == null || wr[0] == null || Math.min(sh[2], el[2], wr[2]) < 0.5) return null;
    const u = [sh[0] - el[0], sh[1] - el[1]], w = [wr[0] - el[0], wr[1] - el[1]];
    return Math.acos(Math.max(-1, Math.min(1, (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w))))) * 180 / Math.PI;
  };
  const med = (a) => { const b = a.filter(fin).sort((x, y) => x - y); return b.length ? b[b.length >> 1] : null; };
  const pct = (a, q) => { const b = a.filter(fin).sort((x, y) => x - y); return b.length ? b[Math.floor((b.length - 1) * q)] : null; };
  const both = [], jd = [];
  for (let f = 0; f < Math.min(D.n, R.n); f++) {
    const a = D.pose[f], b = R.pose[f];
    if (a[0][0] == null || b[0][0] == null) continue;
    both.push(f);
    const ds = a.map((p, j) => p[2] >= 0.5 && b[j][2] >= 0.5 ? Math.hypot(p[0] - b[j][0], p[1] - b[j][1]) / R.Hpx : NaN);
    jd.push(med(ds));
  }
  // 같은 계산(analysis.js)을 PC 포즈에도 돌려서, 차이가 포즈에서만 나오는지 본다
  const toP = (X) => X.pose.map(fr => fr.map(p => [p[0] ?? NaN, p[1] ?? NaN, p[0] == null ? NaN : p[2]]));
  const Pw = toP(D), Pp = toP(R);
  const pcPeaks = A.findShots(Pp, R.fps, R.Hpx, R.hand, A.heightTrack(Pp, R.ts, R.Hpx, R.fps)).picked;
  // PC 샷마다 가장 가까운 폰 샷과 비교 (PC 리포트 파일의 자동값 기준: contact_auto, ball, kind, hold)
  const e = (X, hold) => { const v = med(hold.map(f => el2d(X, f, X.hand))); return v == null ? null : +v.toFixed(1); };
  const shotRows = R.shots.map(rs => {
    const pc = rs.contact_auto;
    const ws = D.shots.reduce((b, s) => !b || Math.abs(s.contact - pc) < Math.abs(b.contact - pc) ? s : b, null);
    const rb = rs.ball_auto ? rs.ball : null;
    const bd = ws && ws.ball && rb ? +(Math.hypot(ws.ball[0] - rb[0], ws.ball[1] - rb[1]) / R.Hpx).toFixed(3) : null;
    return { pc, dc: ws ? ws.contact - pc : null, ball: [ws && ws.ball ? ws.ball.map(Math.round) : null, rb ? rb.map(Math.round) : null, bd],
      kind: [ws && ws.kind, rs.kind], hold: [ws && ws.hold[0], ws && ws.hold.length, rs.hold[0], rs.hold.length],
      elbow: [ws ? e(D, ws.hold) : null, e(R, rs.hold)] };
  });
  const rep = {
    frames: [D.n, R.n], ts_maxdiff: Math.max(...D.ts.map((x, j) => Math.abs(x - R.ts[j]))).toFixed(4), fps: [D.fps.toFixed(3), R.fps.toFixed(3)],
    detected: [D.pose.filter(p => p[0][0] != null).length, R.pose.filter(p => p[0][0] != null).length, both.length],
    Hpx: [D.Hpx, R.Hpx], view: [D.view && D.view.yaw, R.view && R.view.yaw],
    joint_diff_H: { median: med(jd) && +med(jd).toFixed(4), p90: pct(jd, 0.9) && +pct(jd, 0.9).toFixed(4), max: pct(jd, 1) && +pct(jd, 1).toFixed(4) },
    n_shots: [D.shots.length, R.shots.length],
    swing_peaks: { web: D.shots.map(s => s.contact), pc_pose: pcPeaks, pc_ball_contact: R.shots.map(s => s.contact_auto) },
    shots: shotRows, sec: D.meta.sec, color: D.meta.color,
  };
  return rep;
}
