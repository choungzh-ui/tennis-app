// 자세 찾기를 WebGPU로 (2026-12-26, 분석 속도). MediaPipe PoseLandmarker(IMAGE, full 모델, numPoses 2, 기준 0.4)와 같은 계산을 순서대로 옮김:
//  영상 장면의 네모를 칩 안에서 자르기 → 사람 상자 찾기(224, 여백 채움) → 겹친 상자 합치기 → 엉덩이·정수리 점으로 돌린 네모(×1.25) → 관절 찾기(256) → 열지도로 다듬기 → 그림 좌표.
//  자르는 자리의 반 칸 차이까지 PC(MediaPipe CPU)와 맞춤 → PC와 관절 차이 가운데 0.0007H (예전 WebGL 방식 0.0035H). 숫자를 바꾸지 말 것.
//  사람 상자 모델은 압축(희소 가중치)을 편 파일을 씀: 원래 파일은 WebGPU에서 오류 없이 틀린 값을 냄. 만드는 법·비교 결과는 tests/webgpu_pose/.
// check()의 정답: 사람 점수(시그모이드 전), 코·어깨·손목·엉덩이·발목 자리 (PC 값)
const KNOWN = [1.65, 129.09, 42.04, 108.49, 58.45, 146.75, 55.62, 83.36, 105.42, 177.02, 97.70, 119.47, 117.18, 139.92, 116.72, 111.31, 195.31, 145.81, 195.70];
const CONF = 0.4, IOU = 0.5, NP = 2;
const ANCH = (() => { const out = []; for (const [g, k] of [[28, 2], [14, 2], [7, 6]]) for (let y = 0; y < g; y++) for (let x = 0; x < g; x++) for (let i = 0; i < k; i++) out.push([(x + 0.5) / g, (y + 0.5) / g]); return out; })();
const sig = (x) => 1 / (1 + Math.exp(-x));
const HEAD = (ext) => `@group(0) @binding(0) var s:sampler; @group(0) @binding(1) var t:${ext ? "texture_external" : "texture_2d<f32>"}; @group(0) @binding(3) var<uniform> u:array<vec4f,3>;
fn at(g:vec2u)->vec2f { let q=vec2f(g); return vec2f(u[0].x+u[0].y*q.x+u[0].z*q.y, u[1].x+u[1].y*q.x+u[1].z*q.y); }  // 나갈 점 → 그림 안 자리(0~1)
`;
// 그림에서 돌린 네모를 잘라 모델 입력으로. 그림 밖은 검정(0)
const WG_IN = HEAD(false) + `@group(0) @binding(2) var<storage,read_write> o:array<f32>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u) { let n=u32(u[0].w); if (g.x>=n||g.y>=n) {return;} let p=at(g.xy)+0.5/vec2f(textureDimensions(t));
  var c=textureSampleLevel(t,s,p,0.0).rgb; if (any(p<vec2f(0.0))||any(p>vec2f(1.0))) { c=vec3f(0.0); } c=c*u[1].w+u[2].x; let i=(g.y*n+g.x)*3u; o[i]=c.r; o[i+1u]=c.g; o[i+2u]=c.b; }`;
// 영상 장면의 네모 → 작은 그림(텍스처). 줄일 때는 네 곳을 평균
const WG_CUT = `@group(0) @binding(0) var s:sampler; @group(0) @binding(1) var t:texture_external; @group(0) @binding(2) var o:texture_storage_2d<rgba8unorm,write>; @group(0) @binding(3) var<uniform> u:array<vec4f,2>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3u) { let n=u[1].zw; if (f32(g.x)>=n.x||f32(g.y)>=n.y) {return;} let k=u[0].zw/n; let p=u[0].xy+(vec2f(g.xy)+0.5)*k; var c=vec3f(0.0);
  if (k.x<=1.0) { c=textureSampleBaseClampToEdge(t,s,p/u[1].xy).rgb; } else { let d=k*0.25; for (var i=0;i<4;i++) { c+=0.25*textureSampleBaseClampToEdge(t,s,(p+d*vec2f(f32(i%2)*2.0-1.0,f32(i/2)*2.0-1.0))/u[1].xy).rgb; } }
  textureStore(o,g.xy,vec4f(c,1.0)); }`;
const used = new WeakSet();
let core = null, detBytes = null;  // 계산 프로그램과 사람 상자 모델은 한 번만 받음
const gunzip = async (b) => b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()) : b;
const here = (f) => new URL(f, import.meta.url).href;
// lm = 관절 모델(바이트). 그래픽 장치를 새로 만들어 두 모델을 올리고, 값이 맞는지 확인한 뒤 돌려줌. 안 되면 오류 → 예전 방식으로
export async function openPoser(lm) {
  if (!core) core = (async () => { const M = await import("./litert.js?v=04b543cd"); return { M, rt: await M.loadLiteRt(here("litert_wasm_internal.js")) }; })();
  const { M, rt } = await core.catch(e => { core = null; throw e; });
  if (!detBytes) { const q = await fetch(here("pose_detector_dense.tflite.gz")); if (!q.ok) throw new Error("모델을 못 받음 " + q.status); detBytes = await gunzip(new Uint8Array(await q.arrayBuffer())); }
  const { loadAndCompile, Tensor } = M;
  let dev = rt.getWebGpuDevice();
  if (!dev || used.has(dev)) { const env = await M.Environment.create(); rt.setDefaultEnvironment(env); dev = env.webGpuDevice; }  // 앞 장치를 잃었으면 새로
  if (!dev) throw new Error("WebGPU 장치 없음");
  used.add(dev);
  const o = { accelerator: "webgpu", gpuOptions: { precision: "fp32" } }, D = await loadAndCompile(detBytes.slice(), o), L = await loadAndCompile(lm.slice(), o);
  const pipe = dev.createComputePipeline({ layout: "auto", compute: { module: dev.createShaderModule({ code: WG_IN }), entryPoint: "main" } });
  const cutP = dev.createComputePipeline({ layout: "auto", compute: { module: dev.createShaderModule({ code: WG_CUT }), entryPoint: "main" } });
  let gone = false; dev.lost.then(() => { gone = true; }); dev.addEventListener("uncapturederror", (e) => { gone = true; console.warn("WebGPU 오류", e.error && e.error.message); });
  const smp = dev.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "clamp-to-edge", addressModeV: "clamp-to-edge" });
  // 나란히 쓰는 자리(slot)마다 제 입력 버퍼
  const slot = () => { const mk = (n) => ({ n, b: dev.createBuffer({ size: n * n * 12, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST }), u: dev.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }) }); return { det: mk(224), lm: [mk(256), mk(256)], tex: null, cu: dev.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), tmp: null,
    free() { [this.det, ...this.lm].forEach(x => { x.b.destroy(); x.u.destroy(); }); this.cu.destroy(); if (this.tex) this.tex.destroy(); } }; };
  const texOf = (S, W, H) => { if (!S.tex || S.tex.width !== W || S.tex.height !== H) { if (S.tex) S.tex.destroy(); S.tex = dev.createTexture({ size: [W, H], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.STORAGE_BINDING }); } return S.tex; };
  const fill = (view, x, W, H, r, lo, hi) => {  // r = {cx, cy, side, a} (그림 픽셀)
    const k = r.side / x.n, c = Math.cos(r.a) * k, s = Math.sin(r.a) * k, h = x.n / 2;
    dev.queue.writeBuffer(x.u, 0, new Float32Array([(r.cx - h * c + h * s) / W, c / W, -s / W, x.n, (r.cy - h * s - h * c) / H, s / H, c / H, hi - lo, lo, 0, 0, 0]));
    const e = dev.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(pipe);
    p.setBindGroup(0, dev.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: smp }, { binding: 1, resource: view }, { binding: 2, resource: { buffer: x.b } }, { binding: 3, resource: { buffer: x.u } }] }));
    p.dispatchWorkgroups(x.n / 8, x.n / 8); p.end(); dev.queue.submit([e.finish()]);
  };
  const go = async (m, x, idx) => { const t = new Tensor(x.b, [1, x.n, x.n, 3], "float32"), R = await m.run(t); const w = await Promise.all(idx.map(async (i) => (await R[i].data()).slice())); R.forEach(q => q.delete()); t.delete(); return w; };
  async function run(view, W, H, S) {
    const side = Math.max(W, H); fill(view, S.det, W, H, { cx: W / 2, cy: H / 2, side, a: 0 }, -1, 1);
    const [bx, sc] = await go(D, S.det, [0, 1]), dets = people(bx, sc).slice(0, NP), out = { landmarks: [], worldLandmarks: [], dets };
    const toPx = (p) => [(p[0] - 0.5) * side + W / 2, (p[1] - 0.5) * side + H / 2];
    const got = await Promise.all(dets.map(async (d, j) => {
      const [x0, y0] = toPx(d.kp[0]), [x1, y1] = toPx(d.kp[1]); let a = Math.PI / 2 - Math.atan2(-(y1 - y0), x1 - x0); a -= 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
      const r = { cx: x0, cy: y0, side: Math.hypot(x1 - x0, y1 - y0) * 2 * 1.25, a }; fill(view, S.lm[j], W, H, r, 0, 1);
      const [p, flag, heat, w] = await go(L, S.lm[j], [0, 1, 3, 4]); return flag[0] > CONF ? joints(p, heat, w, r, W, H) : null;
    }));
    for (const g of got) if (g) { out.landmarks.push(g[0]); out.worldLandmarks.push(g[1]); }
    return out;
  }
  // 영상 장면(frames(…, true)가 준 것)의 네모를 칩 안에서 잘라 찾기
  const cut = (frame, W, H, [x0, y0, cw, ch, sw, sh], S) => {
    const t = texOf(S, sw, sh); dev.queue.writeBuffer(S.cu, 0, new Float32Array([x0, y0, cw, ch, W, H, sw, sh]));
    const e = dev.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(cutP);
    p.setBindGroup(0, dev.createBindGroup({ layout: cutP.getBindGroupLayout(0), entries: [{ binding: 0, resource: smp }, { binding: 1, resource: dev.importExternalTexture({ source: frame }) }, { binding: 2, resource: t.createView() }, { binding: 3, resource: { buffer: S.cu } }] }));
    p.dispatchWorkgroups(Math.ceil(sw / 8), Math.ceil(sh / 8)); p.end(); dev.queue.submit([e.finish()]);
    return t.createView();
  };
  const look = (frame, V, win, S) => run(cut(frame, V.W, V.H, win, S), win[4], win[5], S);
    const G = { slot, look, lost: () => gone, kill: () => { gone = true; }, close() { gone = true; try { D.delete(); L.delete(); } catch (e) {} try { dev.destroy(); } catch (e) {} } };
  try { await check(); } catch (e) { G.close(); throw e; }
  return G;
  // 정답을 아는 그림(사람 모양) 하나로 자르기·두 모델이 모두 맞는지 확인: 조용히 틀린 값을 내는 기기에서는 쓰지 않음
  async function check() {
    const W = 480, H = 270, cv = new OffscreenCanvas(W, H), c = cv.getContext("2d");
    c.fillStyle = "#3a6ea5"; c.fillRect(0, 0, W, H); c.fillStyle = "#c8a24a"; c.fillRect(0, 190, W, 80);
    c.lineCap = "round"; const line = (col, w, ...p) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };
    line("#222222", 13, 232, 140, 226, 180, 224, 222); line("#222222", 13, 248, 140, 256, 180, 258, 222); line("#eeeeee", 30, 240, 88, 240, 130);
    line("#d9a07a", 9, 226, 84, 204, 108, 196, 134); line("#d9a07a", 9, 254, 84, 278, 104, 288, 130); c.fillStyle = "#d9a07a"; c.beginPath(); c.arc(240, 56, 14, 0, 7); c.fill();
    const frame = new VideoFrame(cv, { timestamp: 0 }), S = slot();
    try {
      const t = cut(frame, W, H, [120, 20, 240, 240, 512, 512], S);
      fill(t, S.det, 512, 512, { cx: 256, cy: 256, side: 512, a: 0 }, -1, 1); fill(t, S.lm[0], 512, 512, { cx: 256, cy: 280, side: 500, a: 0 }, 0, 1);
      const [sc] = await go(D, S.det, [1]), [p] = await go(L, S.lm[0], [0]); let m = 0; for (let i = 1; i < 2254; i++) if (sc[i] > sc[m]) m = i;
      const got = [sc[m], ...[0, 11, 12, 15, 16, 23, 24, 27, 28].flatMap(j => [p[j * 5], p[j * 5 + 1]])];
      const far = Math.max(...got.map((v, i) => Math.abs(v - KNOWN[i]))); G.check = far;
      if (!(far < 4)) throw new Error("값 확인에서 어긋남 " + far + " " + got.map(v => v.toFixed(2)));
    } finally { frame.close(); S.free(); }
  }
}
// 사람 상자 (TensorsToDetections + 가중 NMS). 좌표는 여백 채운 네모 안 0~1
function people(b, sc) {
  const c = [];
  for (let i = 0; i < 2254; i++) {
    const s = sig(Math.max(-100, Math.min(100, sc[i]))); if (!(s >= CONF)) continue;
    const q = i * 12, [ax, ay] = ANCH[i], w = b[q + 2] / 224, h = b[q + 3] / 224; if (!(w >= 0 && h >= 0)) continue;
    const x = b[q] / 224 + ax - w / 2, y = b[q + 1] / 224 + ay - h / 2, kp = []; for (let k = 0; k < 4; k++) kp.push([b[q + 4 + 2 * k] / 224 + ax, b[q + 5 + 2 * k] / 224 + ay]);
    c.push({ s, x, y, w, h, kp });
  }
  c.sort((a, b) => b.s - a.s);
  const iou = (a, b) => { const iw = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), ih = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (iw <= 0 || ih <= 0) return 0; const n = iw * ih; return n / (a.w * a.h + b.w * b.h - n); };
  const out = []; let rest = c;
  while (rest.length) {
    const top = rest[0], near = [], far = []; for (const d of rest) (iou(d, top) > IOU ? near : far).push(d);
    if (!near.length) { out.push(top); break; }
    let t = 0; const m = { s: top.s, x: 0, y: 0, x2: 0, y2: 0, kp: top.kp.map(() => [0, 0]) };
    for (const d of near) { t += d.s; m.x += d.x * d.s; m.y += d.y * d.s; m.x2 += (d.x + d.w) * d.s; m.y2 += (d.y + d.h) * d.s; d.kp.forEach((p, k) => { m.kp[k][0] += p[0] * d.s; m.kp[k][1] += p[1] * d.s; }); }
    out.push({ s: m.s, x: m.x / t, y: m.y / t, w: (m.x2 - m.x) / t, h: (m.y2 - m.y) / t, kp: m.kp.map(p => [p[0] / t, p[1] / t]) });
    rest = far;
  }
  return out;
}
// 관절 33개 (TensorsToLandmarks + RefineLandmarksFromHeatmap + 투영)
function joints(p, heat, wl, r, W, H) {
  const lm = [], wo = [], c = Math.cos(r.a), s = Math.sin(r.a);
  for (let i = 0; i < 33; i++) {
    let x = p[i * 5] / 256, y = p[i * 5 + 1] / 256; const z = p[i * 5 + 2] / 256, visibility = sig(p[i * 5 + 3]);
    const cc = Math.trunc(x * 64), cr = Math.trunc(y * 64);
    if (cc >= 0 && cc < 64 && cr >= 0 && cr < 64) {
      let sum = 0, wx = 0, wy = 0, mx = 0;
      for (let q = Math.max(0, cr - 3); q < Math.min(64, cr + 4); q++) for (let k = Math.max(0, cc - 3); k < Math.min(64, cc + 4); k++) { const v = sig(heat[(q * 64 + k) * 39 + i]); sum += v; if (v > mx) mx = v; wx += k * v; wy += q * v; }
      if (mx >= 0.5 && sum > 0) { x = wx / 64 / sum; y = wy / 64 / sum; }
    }
    const dx = (x - 0.5) * r.side, dy = (y - 0.5) * r.side;
    lm.push({ x: (r.cx + c * dx - s * dy) / W, y: (r.cy + s * dx + c * dy) / H, z: z * r.side / W, visibility });
    const a = wl[i * 3], b = wl[i * 3 + 1]; wo.push({ x: c * a - s * b, y: s * a + c * b, z: wl[i * 3 + 2], visibility });
  }
  return [lm, wo];
}
