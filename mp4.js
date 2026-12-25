// 압축한 화면(H.264)과 소리(AAC)를 보통 mp4 파일 하나로 묶음 (2026-12-25, 하이라이트 저장용).
// mp4box로도 만들 수 있지만 조각 방식(fragmented)이라 갤러리·메신저가 길이를 못 읽는 경우가 있어 직접 씀.
const enc = new TextEncoder();
const u32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return b; };
const u16 = (...v) => { const b = new Uint8Array(v.length * 2), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint16(i * 2, x & 0xffff)); return b; };
const u8 = (...v) => Uint8Array.from(v);
function box(type, ...parts) {
  const n = parts.reduce((a, p) => a + p.length, 8), b = new Uint8Array(n);
  b.set(u32(n)); b.set(enc.encode(type), 4);
  let o = 8; for (const p of parts) { b.set(p, o); o += p.length; }
  return b;
}
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
const runsOf = (a) => { const r = []; for (const x of a) { const l = r[r.length - 1]; if (l && l[1] === x) l[0]++; else r.push([1, x]); } return r; };
const table = (rows) => [u32(rows.length), u32(...rows.flat())];
const big = (type, head, a) => { const b = new Uint8Array(a.length * 4), d = new DataView(b.buffer); a.forEach((x, i) => d.setUint32(i * 4, x)); return box(type, u32(0, ...head), b); };

// v = { w, h, avcC, color, list: [{ data, key, pts(마이크로초) }] 압축 순서 }, a = { asc, sr, ch, list: [Uint8Array] } 또는 null
export function makeMp4(v, a, durUs) {
  const VT = 90000, MT = 1000, tk = (us) => Math.round(us * VT / 1e6);
  const pts = v.list.map(s => tk(s.pts)), dts = [...pts].sort((x, y) => x - y), end = tk(durUs);
  const vd = dts.map((t, i) => (i + 1 < dts.length ? dts[i + 1] : Math.max(t + 1, end)) - t), cto = pts.map((p, i) => p - dts[i]);
  const V = { id: 1, ts: VT, dur: vd.reduce((x, y) => x + y, 0), durs: vd, data: v.list.map(s => s.data), t: dts.map(t => t / VT) };
  const A = a && a.list.length ? { id: 2, ts: a.sr, dur: a.list.length * 1024, durs: a.list.map(() => 1024), data: a.list, t: a.list.map((_, i) => i * 1024 / a.sr) } : null;
  const tracks = A ? [V, A] : [V], total = Math.max(...tracks.map(t => t.dur / t.ts));
  // 1초씩 번갈아 놓음 (화면 1초, 소리 1초, …)
  const seq = []; for (const t of tracks) { t.chunks = []; t.i = 0; }
  for (let s = 1; tracks.some(t => t.i < t.data.length); s++) for (const t of tracks) {
    const first = t.i; while (t.i < t.data.length && t.t[t.i] < s) t.i++;
    if (t.i === first) continue;
    const c = { t, first, n: t.i - first, size: 0, off: 0 };
    for (let k = first; k < t.i; k++) c.size += t.data[k].length;
    t.chunks.push(c); seq.push(c);
  }
  const ftyp = box("ftyp", enc.encode("isom"), u32(512), enc.encode("isomiso2avc1mp41"));

  const stbl = (t, stsd, extra = []) => {
    const sc = []; t.chunks.forEach((c, i) => { if (!sc.length || sc[sc.length - 1][1] !== c.n) sc.push([i + 1, c.n, 1]); });
    return box("stbl", box("stsd", u32(0, 1), stsd), box("stts", u32(0), ...table(runsOf(t.durs))), ...extra, box("stsc", u32(0), ...table(sc)),
      big("stsz", [0, t.data.length], t.data.map(d => d.length)), big("stco", [t.chunks.length], t.chunks.map(c => c.off)));
  };
  const trak = (t, vis, stsd, extra) => box("trak",
    box("tkhd", u32(3, 0, 0, t.id, 0, Math.round(t.dur / t.ts * MT), 0, 0), u16(0, vis ? 0 : 1, vis ? 0 : 0x100, 0), MATRIX, u32(vis ? v.w * 65536 : 0, vis ? v.h * 65536 : 0)),
    box("mdia", box("mdhd", u32(0, 0, 0, t.ts, t.dur), u16(0x55c4, 0)),
      box("hdlr", u32(0, 0), enc.encode(vis ? "vide" : "soun"), u32(0, 0, 0), enc.encode(vis ? "Video\0" : "Sound\0")),
      box("minf", vis ? box("vmhd", u32(1), u16(0, 0, 0, 0)) : box("smhd", u32(0, 0)), box("dinf", box("dref", u32(0, 1), box("url ", u32(1)))), stbl(t, stsd, extra))));
  const colr = v.color ? [box("colr", enc.encode("nclx"), u16(...v.color.slice(0, 3)), u8(v.color[3] ? 128 : 0))] : [];
  const avc1 = box("avc1", u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(v.w, v.h), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box("avcC", v.avcC), ...colr);
  const vex = [...(cto.some(x => x) ? [box("ctts", u32(0x1000000), ...table(runsOf(cto)))] : []), big("stss", [v.list.filter(s => s.key).length], v.list.flatMap((s, i) => s.key ? [i + 1] : []))];
  let mp4a = null;
  if (A) {
    const n = a.asc.length;
    mp4a = box("mp4a", u32(0), u16(0, 1), u32(0, 0), u16(a.ch, 16), u32(0, a.sr * 65536),
      box("esds", u32(0), u8(3, 23 + n, 0, 2, 0, 4, 15 + n, 0x40, 0x15, 0, 0, 0), u32(256000, 256000), u8(5, n), a.asc, u8(6, 1, 2)));
  }
  const moov = () => box("moov", box("mvhd", u32(0, 0, 0, MT, Math.round(total * MT), 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, u32(0, 0, 0, 0, 0, 0, tracks.length + 1)),
    trak(V, true, avc1, vex), ...(A ? [trak(A, false, mp4a, [])] : []));
  const size = seq.reduce((x, c) => x + c.size, 0);
  let o = ftyp.length + moov().length + 8; for (const c of seq) { c.off = o; o += c.size; }
  const data = seq.flatMap(c => c.t.data.slice(c.first, c.first + c.n));
  return new Blob([ftyp, moov(), u32(size + 8), enc.encode("mdat"), ...data], { type: "video/mp4" });
}
