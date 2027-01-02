// 샷 골라 보기 · 하이라이트 저장 (2026-12-25). 새 측정 없음: 결과 요약(sess.summary.shots)에 이미 있는 종류·점수·고칠 점·친 공 값으로 고름.
// 미리보기와 저장한 영상은 같은 함수(paint)로 그려서 보이는 그대로 저장됨. 저장 = 프레임을 풀어(video.js) 그리고 H.264로 압축, 소리는 원본 그대로 이어 붙임(다시 압축 안 함).
import { frames } from "./video.js?v=5f4d99a2";
import { ascRaw } from "./rally.js?v=5f4d99a2";
import { makeMp4 } from "./mp4.js?v=5f4d99a2";
import { grpOf, pointName } from "./coach.js?v=5f4d99a2";
import { stamp } from "./growth.js?v=5f4d99a2";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const PRE = 1.3, POST = 1.7;      // 샷마다 공 맞기 전·후 초
const BEST_N = 10, FAST_N = 5;    // 하이라이트·빠른 공에 넣는 최대 샷 수
const MAX_S = 180;                // 저장 영상 최대 길이(초)
const LONG = 1280, ZOOM = 1.5;    // 저장 화면 긴 쪽, 가까이 보기 배율(1080p 원본이면 점 하나가 그대로 하나)
const BAD_RES = ["net", "long", "wide"];
const RES = { in: "들어감", net: "네트", long: "길게 아웃", wide: "옆으로 아웃" };

// ---------- 고르기 ----------
const isOut = (x) => !!x.m.air && ["long", "wide"].includes(x.m.air.res), isNet = (x) => !!x.m.air && x.m.air.res === "net";
function conds(all) {
  const top = (a, f, n) => new Set([...a].sort((p, q) => f(q) - f(p)).slice(0, n));
  const good = top(all.filter(x => x.score != null && x.score >= 70 && !(x.m.air && BAD_RES.includes(x.m.air.res))), x => x.score + (x.m.air ? x.m.air.kmh / 1000 : 0), BEST_N);
  const fast = top(all.filter(x => x.m.air && x.m.air.kmh && !BAD_RES.includes(x.m.air.res)), x => x.m.air.kmh, FAST_N);
  const pts = new Map();  // 고칠 점마다 샷 수, 많은 순 3개
  for (const x of all) if (x.score != null) for (const f of x.fb) if (f.type === "r" && !BAD_RES.includes(f.id)) { const m = pointName(x.kind, f.id), n = m && (grpOf(x.kind) === "서브" ? "서브 " : "") + m; if (n) pts.set(n, (pts.get(n) || new Set()).add(x)); }
  return [["best", "하이라이트", x => good.has(x)], ["all", "전체", () => true], ["fast", "빠른 공", x => fast.has(x)], ["low", "아쉬운 샷", x => x.score != null && x.score < 70],
    ["net", "네트에 걸린 공", isNet], ["out", "아웃된 공", isOut],
    ...[...pts].sort((a, b) => b[1].size - a[1].size).slice(0, 3).map(([n, s]) => ["fix:" + n, "고칠 점: " + n, x => s.has(x)])]
    .map(([id, name, f]) => ({ id, name, f, n: all.filter(f).length })).filter(c => c.n);
}

// 고른 샷 → 장면 목록. 같은 영상에서 이어지는 샷은 한 장면으로 합침(뒤로 돌아가지 않게)
function clipsOf(shots, clip) {
  const out = [];
  for (const x of shots) {
    const D = clip(x.ci).D, tc = D.ts[x.contact], end = D.ts[D.n - 1], a = Math.max(0, tc - PRE), b = Math.min(end, tc + POST), l = out[out.length - 1];
    if (l && l.ci === x.ci && a <= l.b) { l.b = Math.max(l.b, b); l.shots.push({ x, tc }); } else out.push({ ci: x.ci, D, a, b, shots: [{ x, tc }] });
  }
  let t = 0; for (const c of out) { c.at = t; t += c.b - c.a; }
  return out;
}
const lenOf = (cl) => cl.reduce((s, c) => s + c.b - c.a, 0);

// ---------- 그리기 ----------
const frameAt = (D, t) => { let lo = 0, hi = D.n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (D.ts[m] <= t + 1e-4) lo = m; else hi = m - 1; } return lo; };
const outSize = (D) => { const s = LONG / Math.max(D.W, D.H), r = (v) => Math.max(16, Math.round(v * s / 16) * 16); return [r(D.W), r(D.H)]; };
// 가까이 보기에서 화면 가운데: 골반 위치를 앞뒤 0.6초 평균해 천천히 따라감
function hipPath(c) {
  if (c.path) return c.path;
  const D = c.D, L = D.kp.indexOf("l_hip"), R = D.kp.indexOf("r_hip"), i0 = frameAt(D, c.a), i1 = frameAt(D, c.b), k = Math.max(1, Math.round(0.6 * D.fps)), P = [];
  for (let i = i0 - k; i <= i1 + k; i++) { const p = D.pose[i], l = p && p[L], r = p && p[R]; P.push(l && r && l[0] != null && r[0] != null ? [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2] : null); }
  const tc = frameAt(D, c.shots[0].tc) - i0 + k, near = P.map((p, i) => [p, Math.abs(i - tc)]).filter(q => q[0]).sort((a, b) => a[1] - b[1])[0];
  let last = near ? near[0] : [D.W / 2, D.H / 2];
  const out = [];
  for (let i = i0; i <= i1; i++) {
    let sx = 0, sy = 0, n = 0; for (let j = i - i0; j <= i - i0 + 2 * k; j++) if (P[j]) { sx += P[j][0]; sy += P[j][1]; n++; }
    if (n) last = [sx / n, sy / n]; out.push(last);
  }
  return c.path = { i0, xy: out };
}
function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); g.fill(); }
// src = 비디오 또는 프레임(영상 전체), t = 그 영상(랠리) 안 시각. 글자 크기는 화면 짧은 쪽 기준
function paint(g, W, H, src, c, t, { zoom, no, total }) {
  const D = c.D, i = frameAt(D, t), z = zoom ? ZOOM : 1, vw = D.W / z, vh = D.H / z;
  let x0 = 0, y0 = 0;
  if (zoom) { const p = hipPath(c), q = p.xy[Math.max(0, Math.min(p.xy.length - 1, i - p.i0))]; x0 = Math.max(0, Math.min(D.W - vw, q[0] - vw / 2)); y0 = Math.max(0, Math.min(D.H - vh, q[1] - vh / 2)); }
  const sc = W / vw, sy = H / vh;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.drawImage(src, -x0 * sc, -y0 * sy, D.W * sc, D.H * sy);
  let s = c.shots[0]; for (const q of c.shots) if (t >= q.tc - PRE * 0.7) s = q;
  const x = s.x, a = x.m.air, u = Math.min(W, H) / 720;
  if (a && a.path && t >= s.tc) {  // 친 공이 날아간 자리
    const q = a.path.filter(p => p[0] <= i), end = D.ts[a.path[a.path.length - 1][0]] + 0.5;
    if (q.length > 1 && t <= end) {
      g.lineWidth = 5 * u; g.lineCap = g.lineJoin = "round"; g.strokeStyle = BAD_RES.includes(a.res) ? "rgba(248,113,113,.9)" : "rgba(212,240,60,.9)";
      g.beginPath(); q.forEach((p, k) => g[k ? "lineTo" : "moveTo"]((p[1] - x0) * sc, (p[2] - y0) * sy)); g.stroke();
    }
  }
  const font = (n) => { g.font = `800 ${Math.round(n * u)}px system-ui,"Noto Sans KR",sans-serif`; };
  g.textBaseline = "middle";
  const tag = (parts, left, top, size) => {
    font(size); const pad = 14 * u, gap = 10 * u, h = size * 1.75 * u, w = parts.reduce((n, p) => n + g.measureText(p[0]).width, 0) + gap * (parts.length - 1) + pad * 2;
    const x = left ? 20 * u : W - w - 20 * u, y = top ? 20 * u : H - h - 20 * u;
    g.fillStyle = "rgba(13,22,18,.82)"; rr(g, x, y, w, h, 10 * u);
    let k = x + pad; for (const [txt, col] of parts) { g.fillStyle = col; g.fillText(txt, k, y + h / 2 + u); k += g.measureText(txt).width + gap; }
  };
  tag([[x.kind, "#fff"], ...(x.score != null ? [[x.score + "점", "#d4f03c"]] : [])], true, true, 34);
  if (total > 1) tag([[`${no(x)}/${total}`, "#cfe0d6"]], false, true, 26);
  if (a && a.kmh && t >= s.tc + 0.1) tag([[`시속 ${a.kmh}km`, "#d4f03c"], ...(a.spin ? [[a.spin, "#fff"]] : []), ...(RES[a.res] ? [[RES[a.res], a.res === "in" ? "#86efac" : "#fca5a5"]] : [])], true, false, 40);
}

// ---------- 저장 ----------
// 소리: 저장할 영상의 매 순간에 맞는 원본 소리 조각(AAC, 약 0.02초)을 골라 그대로 이어 붙임. 영상마다 소리 형식이 다르거나 소리가 없으면 소리 없이.
async function audioOf(cl, Vs) {
  const shift = (V, trak) => {  // 재생기가 쓰는 시작 자리(편집 목록)
    const e = trak.edts && trak.edts.elst && trak.edts.elst.entries; let s = 0;
    for (const q of e || []) { if (q.media_time < 0) s += q.segment_duration / V.info.timescale; else { s -= q.media_time / trak.mdia.mdhd.timescale; break; } }
    return s;
  };
  let base = null; const T = new Map();
  for (const [ci, V] of Vs) {
    const at = V.info.audioTracks[0]; if (!at || !/^mp4a/.test(at.codec)) return null;
    const tr = V.mp4.getTrackById(at.id), vt = V.mp4.getTrackById(V.tr.id), asc = Uint8Array.from(ascRaw(tr)), key = [...asc].join() + "|" + at.audio.sample_rate + "|" + at.audio.channel_count;
    if (base && base.key !== key) return null;
    base = base || { key, asc, sr: at.audio.sample_rate, ch: at.audio.channel_count };
    T.set(ci, { V, S: tr.samples, ts: at.timescale, off: shift(V, tr) - (shift(V, vt) + V.cts0 / V.tr.timescale) + 0 });
  }
  if (!base) return null;
  const list = [], total = lenOf(cl);
  let k = 0;
  for (let n = 0; n * 1024 / base.sr < total; n++) {
    const t = n * 1024 / base.sr; while (k + 1 < cl.length && t >= cl[k + 1].at) k++;
    const c = cl[k], { V, S, ts, off } = T.get(c.ci), want = (c.D.t0 || 0) + c.a + t - c.at - off, d = S[0].duration / ts;
    const j = Math.max(0, Math.min(S.length - 1, Math.round(want / d - S[0].cts / ts / d)));
    list.push({ V, s: S[j] });
  }
  const out = [];
  for (let i = 0; i < list.length;) {  // 붙어 있는 조각은 한 번에 읽음
    let j = i + 1; const o = list[i].s.offset;
    while (j < list.length && list[j].V === list[i].V && list[j].s.offset >= o && list[j].s.offset + list[j].s.size - o < 4 << 20) j++;
    const end = Math.max(...list.slice(i, j).map(q => q.s.offset + q.s.size)), b = await list[i].V.src.read(o, end - o);
    for (; i < j; i++) out.push(b.slice(list[i].s.offset - o, list[i].s.offset - o + list[i].s.size));
  }
  return { ...base, list: out };
}
async function pickCodec(w, h, fps) {
  const bitrate = Math.round(Math.min(10e6, w * h * fps * 0.13));
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42e028", "avc1.42001f"]) for (const hardwareAcceleration of ["no-preference", "prefer-software"]) {
    const cfg = { codec, width: w, height: h, bitrate, framerate: Math.round(fps), hardwareAcceleration, avc: { format: "avc" } };
    try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch (e) {}
  }
  throw new Error("이 브라우저는 영상 만들기를 지원하지 않아요. 최신 크롬에서 열어 주세요.");
}
export async function makeReel(cl, clip, opt, { onProgress = () => {}, alive = () => true } = {}) {
  if (!("VideoEncoder" in window)) throw new Error("이 브라우저는 영상 만들기를 지원하지 않아요. 최신 크롬에서 열어 주세요.");
  const Vs = new Map();
  for (const c of cl) if (!Vs.has(c.ci)) { const V = await clip(c.ci).video(); if (!V) throw new Error("영상 파일이 없어요. 같은 영상을 다시 골라 주세요."); Vs.set(c.ci, V); }
  const [w, h] = outSize(cl[0].D), total = lenOf(cl), list = [];
  let avcC = null, color = null, err = null;
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const g = cv.getContext("2d", { alpha: false }); g.imageSmoothingQuality = "high";
  const en = new VideoEncoder({ error: (e) => { err = e; }, output: (ch, meta) => {
    const dc = meta && meta.decoderConfig;
    if (dc && dc.description && !avcC) {
      const d = dc.description; avcC = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength));
      const P = { bt709: 1, bt470bg: 5, smpte170m: 6 }, q = dc.colorSpace;
      if (q && P[q.matrix]) color = [P[q.primaries] || 1, P[q.transfer] || (q.transfer === "iec61966-2-1" ? 13 : 1), P[q.matrix], q.fullRange];
    }
    const b = new Uint8Array(ch.byteLength); ch.copyTo(b); list.push({ data: b, key: ch.type === "key", pts: ch.timestamp });
  } });
  en.configure(await pickCodec(w, h, Math.min(60, cl[0].D.fps)));
  try {
    let lastT = -1, keyT = -9;
    for (const c of cl) {
      const D = c.D, V = Vs.get(c.ci), [cw, chh] = outSize(D), k = Math.min(w / cw, h / chh);  // 가로·세로 영상이 섞이면 첫 영상 크기 안에 맞춤
      const tmp = cw === w && chh === h ? null : Object.assign(document.createElement("canvas"), { width: cw, height: chh });
      let first = true;
      for await (const it of frames(V, (i) => D.ts[i] >= c.a - 1e-6 && D.ts[i] < c.b, true)) {
        if (!alive()) return null;
        if (err) throw err;
        const t = D.ts[it.i], us = Math.round((c.at + t - c.a) * 1e6); if (us <= lastT) continue;
        const f = it.frame, hdr = f.colorSpace && ["hlg", "pq", "arib-std-b67", "smpte2084"].includes(f.colorSpace.transfer), src = V.rot || hdr ? it.canvas : f;
        if (tmp) { const tg = tmp.getContext("2d"); paint(tg, cw, chh, src, c, t, opt); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#000"; g.fillRect(0, 0, w, h); g.drawImage(tmp, (w - cw * k) / 2, (h - chh * k) / 2, cw * k, chh * k); }
        else paint(g, w, h, src, c, t, opt);
        const key = first || us - keyT >= 2e6; if (key) keyT = us; first = false; lastT = us;
        const vf = new VideoFrame(cv, { timestamp: us }); en.encode(vf, { keyFrame: key }); vf.close();
        while (en.encodeQueueSize > 6 && !err) await new Promise(r => setTimeout(r, 4));
        onProgress(us / 1e6 / total);
      }
    }
    await en.flush(); if (err) throw err;
  } finally { if (en.state !== "closed") en.close(); }
  if (!alive()) return null;
  if (!list.length || !avcC) throw new Error("영상을 만들지 못했어요.");
  let au = null; try { au = await audioOf(cl, Vs); } catch (e) { console.warn("소리를 못 붙임", e); }
  return { blob: makeMp4({ w, h, avcC, color, list }, au, total * 1e6), sound: !!au, frames: list.length };
}

// ---------- 화면 ----------
export function openReel(sess, clip, toast = () => {}) {
  const el = $("reel"), all = [...sess.summary.shots].sort((a, b) => a.ci - b.ci || a.contact - b.contact);
  const kinds = [...new Set(all.map(x => grpOf(x.kind)))], many = new Set(all.map(x => x.ci)).size > 1;
  const st = { kind: "", cond: "best", off: new Set(), zoom: true, slow: false };
  let list = [], cl = [], k = 0, run = 0, job = 0, url = null, raf = 0, wake = null;
  el.hidden = false; document.body.style.overflow = "hidden"; el.scrollTop = 0;
  el.innerHTML = `<div class="sbar"><button class="btn sm" id="rClose">← 닫기</button><span class="grow">샷 골라 보기</span>
      <button class="btn sm on" id="rZoom" aria-pressed="true">확대</button><button class="btn sm" id="rSlow" aria-pressed="false">느리게</button></div>
    <div class="rchips" id="rKind"></div><div class="rchips" id="rCond"></div>
    <div class="rstage"><video id="rVid" playsinline preload="auto"></video><canvas id="rCan"></canvas><button class="cbig" id="rBig" aria-label="재생">▶</button></div>
    <div class="wrap"><div class="rout" id="rOut"></div><div class="eyebrow" style="margin:16px 0 4px" id="rN"></div><ul class="rlist" id="rList"></ul></div>`;
  const v = $("rVid"), can = $("rCan"), g = can.getContext("2d", { alpha: false });
  const picked = () => list.filter(x => !st.off.has(x));
  const opt = () => { const p = picked(); return { zoom: st.zoom, no: (x) => p.indexOf(x) + 1, total: p.length }; };
  const pause = () => { run = 0; v.pause(); $("rBig").hidden = false; };
  const draw = () => { const c = cl[k]; if (!c || v.readyState < 2) return; paint(g, can.width, can.height, v, c, v.currentTime - (c.D.t0 || 0), opt()); };

  function pick(keepOff = false) {
    pause(); if (!keepOff) st.off = new Set();
    const pool = all.filter(x => !st.kind || grpOf(x.kind) === st.kind), C = conds(pool);
    const c = C.find(q => q.id === st.cond) || C[0]; st.cond = c.id; list = pool.filter(c.f);
    const chip = (on, id, txt) => `<button class="chipb${on ? " on" : ""}" data-v="${esc(id)}" aria-pressed="${on}">${esc(txt)}</button>`;
    $("rKind").hidden = kinds.length < 2;
    $("rKind").innerHTML = chip(!st.kind, "", "모든 샷") + kinds.map(q => chip(st.kind === q, q, q)).join("");
    $("rCond").innerHTML = C.map(q => chip(q.id === st.cond, q.id, `${q.name} ${q.n}`)).join("");
    $("rList").innerHTML = list.map((x, i) => `<li data-i="${i}"><label><input type="checkbox" aria-label="${esc(x.kind)} ${esc(x.t)} 넣기"></label><button><b class="${x.cls ? "sc-" + x.cls : ""}">${x.score == null ? "–" : x.score + "점"}</b><span>${esc(x.kind)}<small>${many ? esc(clip(x.ci).label) + " · " : ""}${esc(x.t)}${x.m.air ? " · " + esc(x.m.air.txt) : ""}</small></span></button></li>`).join("");
    changed();
  }
  function changed() {  // 넣고 뺀 샷이 바뀜
    stopJob(); if (url) { URL.revokeObjectURL(url); url = null; }
    cl = clipsOf(picked(), clip); k = 0;
    [...$("rList").children].forEach((li, i) => { const on = !st.off.has(list[i]); li.classList.toggle("off", !on); li.querySelector("input").checked = on; });
    $("rN").textContent = `고른 샷 ${picked().length}개 · 약 ${Math.round(lenOf(cl))}초`;
    if (cl.length) { [can.width, can.height] = outSize(cl[0].D); g.fillStyle = "#000"; g.fillRect(0, 0, can.width, can.height); seek(0); }
    out();
  }
  function mark() { const c = cl[k], t = v.currentTime - (c.D.t0 || 0); let s = c.shots[0]; for (const q of c.shots) if (t >= q.tc - PRE * 0.7) s = q; [...$("rList").children].forEach((li, i) => li.classList.toggle("now", list[i] === s.x)); }
  // 장면 n으로 옮김. at = 그 영상 안 시각(없으면 장면 처음)
  // 옮기는 중에 또 옮기면 앞의 기다림은 바로 풀어 줌 (2027-01-02, 샷이 넘어가는 순간 다른 것을 누르면 moving이 안 풀려 그림이 굳었음)
  let drop = null;
  function seek(n, at = null) {
    if (drop) drop();
    k = n; const c = cl[n], u = clip(c.ci).url, t = (c.D.t0 || 0) + (at ?? c.a);
    return new Promise((res) => {
      const end = drop = () => { if (drop === end) drop = null; res(); };
      const go = () => { v.onloadedmetadata = null; v.onseeked = () => { v.onseeked = null; draw(); end(); }; v.currentTime = t + 0.001; };
      if (v.getAttribute("src") !== u) { v.onloadedmetadata = go; v.src = u; v.load(); } else go();
    });
  }
  async function play(n = k, at = null) {
    if (!cl.length) return;
    const me = ++job; run = me; $("rBig").hidden = true;
    v.playbackRate = v.defaultPlaybackRate = st.slow ? 0.5 : 1; v.muted = st.slow;
    const c0 = cl[n], cur = v.currentTime - (c0.D.t0 || 0);
    const p = v.play().catch(() => {});  // 누른 순간에 시작해야 소리가 허락됨
    if (at != null || n !== k || cur < c0.a - 0.05 || cur >= c0.b - 0.05 || v.getAttribute("src") !== clip(c0.ci).url) await seek(n, at);
    await p; if (run !== me) return;
    v.playbackRate = st.slow ? 0.5 : 1; v.play().catch(() => pause());
  }
  let moving = false;
  const tick = () => {
    if (el.hidden) return;
    raf = requestAnimationFrame(tick);
    if (!run || moving || !cl[k] || v.seeking) return;
    draw(); mark();
    if (v.currentTime - (cl[k].D.t0 || 0) >= cl[k].b - 0.02 || v.ended) {
      if (k + 1 < cl.length) { moving = true; const me = run; seek(k + 1).then(() => { moving = false; if (run === me) v.play().catch(() => pause()); }); }
      else { pause(); seek(0); }
    }
  };
  raf = requestAnimationFrame(tick);

  // ---- 저장 ----
  let making = 0;
  function stopJob() { making = 0; if (wake) { wake.release().catch(() => {}); wake = null; } }
  function fit() { const r = []; let s = 0; for (const c of cl) { if (s + c.b - c.a > MAX_S && r.length) break; r.push(c); s += c.b - c.a; } return r; }
  function out() {
    const p = picked().length, f = fit();
    $("rOut").innerHTML = `<button class="btn pri" id="rSave" ${p ? "" : "disabled"}>고른 샷을 영상 하나로 저장</button><p class="hint" style="margin:6px 0 0">${!p ? "넣을 샷을 하나 이상 골라 주세요." : f.length < cl.length ? "3분이 넘어서 앞의 3분까지만 저장돼요." : "원래 속도로 저장돼요."}</p>`;
    $("rSave").onclick = save;
  }
  async function save() {
    pause(); const me = making = Date.now(), f = fit(), o = opt(), t0 = performance.now();
    $("rOut").innerHTML = `<b id="rMsg">영상 만드는 중…</b><div class="rbar"><i id="rBar"></i></div><button class="btn" id="rStop">그만두기</button><p class="hint" style="margin:8px 0 0">끝날 때까지 화면을 켜 두세요.</p>`;
    $("rStop").onclick = () => { stopJob(); out(); };
    try { wake = await navigator.wakeLock.request("screen"); } catch (e) {}
    try {
      const r = await makeReel(f, clip, o, { alive: () => making === me, onProgress: (q) => { if (making !== me) return; const b = $("rBar"); if (b) { b.style.width = Math.round(100 * q) + "%"; $("rMsg").textContent = `영상 만드는 중… ${Math.round(100 * q)}%`; } } });
      if (!r || making !== me) return;
      console.log(`하이라이트 ${r.frames}장 ${((performance.now() - t0) / 1000).toFixed(1)}초`);
      const file = new File([r.blob], `테니스_${st.cond === "best" ? "하이라이트" : "샷모음"}_${sess.date ? sess.date + "_" : ""}${stamp()}.mp4`, { type: "video/mp4" });
      url = URL.createObjectURL(file);
      const share = navigator.canShare && navigator.canShare({ files: [file] });
      $("rOut").innerHTML = `<b>영상이 준비됐어요</b><video src="${url}" controls playsinline></video>
        <div class="row" style="margin-top:10px">${share ? `<button class="btn" id="rShare" style="flex:1">공유하기</button>` : ""}<button class="btn" id="rDown" style="flex:1">폰에 저장</button></div>
        <p class="hint" style="margin:8px 0 0">${Math.max(1, Math.round(file.size / 1048576))}MB${r.sound ? "" : " · 소리 없는 영상이에요"}</p>`;
      if (share) $("rShare").onclick = () => navigator.share({ files: [file], title: "테니스 하이라이트" }).catch(e => { if (e.name !== "AbortError") toast("공유하지 못했어요. '폰에 저장'을 눌러 주세요."); });
      $("rDown").onclick = () => { const a = document.createElement("a"); a.href = url; a.download = file.name; a.click(); toast("폰의 '다운로드' 폴더에 저장했어요."); };
    } catch (e) {
      console.error(e); if (making !== me) return;
      out(); $("rOut").querySelector("p").textContent = "영상을 만들지 못했어요: " + e.message;
    } finally { if (making === me) stopJob(); }
  }

  $("rKind").onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) { st.kind = b.dataset.v; pick(); } };
  $("rCond").onclick = (e) => { const b = e.target.closest("[data-v]"); if (b) { st.cond = b.dataset.v; pick(); } };
  $("rList").onclick = (e) => {
    const li = e.target.closest("li"); if (!li) return; const x = list[+li.dataset.i];
    if (e.target.matches("input")) { pause(); if (e.target.checked) st.off.delete(x); else st.off.add(x); changed(); return; }
    if (!e.target.closest("button")) return;
    if (st.off.has(x)) { st.off.delete(x); changed(); }
    const n = cl.findIndex(c => c.shots.some(s => s.x === x)), s = cl[n].shots.find(q => q.x === x);
    el.scrollTo({ top: 0, behavior: "smooth" }); play(n, Math.max(cl[n].a, s.tc - PRE));
  };
  can.onclick = $("rBig").onclick = () => run ? pause() : play();
  $("rZoom").onclick = () => { st.zoom = !st.zoom; $("rZoom").classList.toggle("on", st.zoom); $("rZoom").setAttribute("aria-pressed", st.zoom); stopJob(); if (url) { URL.revokeObjectURL(url); url = null; } out(); draw(); };
  $("rSlow").onclick = () => { st.slow = !st.slow; $("rSlow").classList.toggle("on", st.slow); $("rSlow").setAttribute("aria-pressed", st.slow); v.playbackRate = st.slow ? 0.5 : 1; v.muted = st.slow; };
  $("rClose").onclick = () => { pause(); stopJob(); cancelAnimationFrame(raf); if (url) URL.revokeObjectURL(url); v.removeAttribute("src"); v.load(); el.hidden = true; el.innerHTML = ""; if ($("sess").hidden) document.body.style.overflow = ""; };
  pick();
}
