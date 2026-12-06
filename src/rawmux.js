// Lossless "voice-over only" export. The uploaded MP4/MOV video track is copied sample-for-sample (no decoding,
// no canvas, no re-encoding => no lag, original quality, finishes in seconds) and the narration becomes the audio track.
import { canEncodeOffline, mixForExport, pickAudioConfig } from "./offline.js";

const u32 = (v, o) => v.getUint32(o), u16 = (v, o) => v.getUint16(o);
const fourcc = (v, o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));

function* boxes(v, start, end) {
  let p = start;
  while (p + 8 <= end) {
    let size = u32(v, p); const type = fourcc(v, p + 4); let head = 8;
    if (size === 1) { size = Number(v.getBigUint64(p + 8)); head = 16; } else if (size === 0) size = end - p;
    if (size < head || p + size > end) return;
    yield { type, start: p, body: p + head, end: p + size };
    p += size;
  }
}
const child = (v, box, type) => { for (const b of boxes(v, box.body, box.end)) if (b.type === type) return b; return null; };

// -> { codec: "avc"|"hevc", codecString, description, width, height, rotation, samples: [{off,size,dts,cts,dur,key}], timescale }
export function parseMp4Video(buf) {
  const v = new DataView(buf);
  let moov = null; for (const b of boxes(v, 0, buf.byteLength)) if (b.type === "moov") { moov = b; break; }
  if (!moov) throw new Error("no moov");
  for (const trak of boxes(v, moov.body, moov.end)) {
    if (trak.type !== "trak") continue;
    const mdia = child(v, trak, "mdia"); if (!mdia) continue;
    const hdlr = child(v, mdia, "hdlr"); if (!hdlr || fourcc(v, hdlr.body + 8) !== "vide") continue;
    const mdhd = child(v, mdia, "mdhd"), timescale = u32(v, mdhd.body + (v.getUint8(mdhd.body) === 1 ? 20 : 12));
    const stbl = child(v, child(v, mdia, "minf"), "stbl");
    // sample entry
    const stsd = child(v, stbl, "stsd"), entry = [...boxes(v, stsd.body + 8, stsd.end)][0];
    const kind = entry.type; let codec, cfgType;
    if (kind === "avc1" || kind === "avc3") { codec = "avc"; cfgType = "avcC"; } else if (kind === "hvc1" || kind === "hev1") { codec = "hevc"; cfgType = "hvcC"; } else throw new Error("unsupported codec " + kind);
    const width = u16(v, entry.body + 24), height = u16(v, entry.body + 26);
    const cfg = [...boxes(v, entry.body + 78, entry.end)].find(b => b.type === cfgType); if (!cfg) throw new Error("no codec config");
    const description = new Uint8Array(buf.slice(cfg.body, cfg.end)), stsdBytes = new Uint8Array(buf.slice(stsd.start, stsd.end));
    const hx = n => n.toString(16).padStart(2, "0");
    const codecString = codec === "avc" ? `avc1.${hx(description[1])}${hx(description[2])}${hx(description[3])}` : "hvc1.1.6.L93.B0";
    // rotation from tkhd matrix
    let rotation = 0; const tkhd = child(v, trak, "tkhd");
    if (tkhd) { const mo = tkhd.body + (v.getUint8(tkhd.body) === 1 ? 52 : 40), a = v.getInt32(mo), b = v.getInt32(mo + 4); rotation = a === 0 && b > 0 ? 90 : a < 0 ? 180 : a === 0 && b < 0 ? 270 : 0; }
    // tables
    const stsz = child(v, stbl, "stsz"), nS = u32(v, stsz.body + 8), fixed = u32(v, stsz.body + 4);
    const sizes = new Array(nS); for (let i = 0; i < nS; i++) sizes[i] = fixed || u32(v, stsz.body + 12 + i * 4);
    const co = child(v, stbl, "stco") || child(v, stbl, "co64"), is64 = co.type === "co64", nC = u32(v, co.body + 4);
    const chunkOff = new Array(nC); for (let i = 0; i < nC; i++) chunkOff[i] = is64 ? Number(v.getBigUint64(co.body + 8 + i * 8)) : u32(v, co.body + 8 + i * 4);
    const stsc = child(v, stbl, "stsc"), nR = u32(v, stsc.body + 4), runs = []; for (let i = 0; i < nR; i++) runs.push([u32(v, stsc.body + 8 + i * 12), u32(v, stsc.body + 12 + i * 12)]);
    const off = new Array(nS); let s = 0;
    for (let c = 0; c < nC && s < nS; c++) {
      let per = runs[0][1]; for (const r of runs) if (c + 1 >= r[0]) per = r[1];
      let o = chunkOff[c]; for (let k = 0; k < per && s < nS; k++, s++) { off[s] = o; o += sizes[s]; }
    }
    const dts = new Array(nS), dur = new Array(nS), stts = child(v, stbl, "stts"), nT = u32(v, stts.body + 4); let si = 0, t = 0;
    for (let i = 0; i < nT; i++) { const cnt = u32(v, stts.body + 8 + i * 8), d = u32(v, stts.body + 12 + i * 8); for (let k = 0; k < cnt && si < nS; k++, si++) { dts[si] = t; dur[si] = d; t += d; } }
    const cts = new Array(nS).fill(0), ctts = child(v, stbl, "ctts");
    if (ctts) { const nE = u32(v, ctts.body + 4), signed = v.getUint8(ctts.body) === 1; si = 0; for (let i = 0; i < nE; i++) { const cnt = u32(v, ctts.body + 8 + i * 8), o = signed ? v.getInt32(ctts.body + 12 + i * 8) : u32(v, ctts.body + 12 + i * 8); for (let k = 0; k < cnt && si < nS; k++, si++) cts[si] = o; } }
    const key = new Array(nS).fill(true), stss = child(v, stbl, "stss");
    if (stss) { key.fill(false); const nK = u32(v, stss.body + 4); for (let i = 0; i < nK; i++) key[u32(v, stss.body + 8 + i * 4) - 1] = true; }
    const samples = []; for (let i = 0; i < nS; i++) samples.push({ off: off[i], size: sizes[i], dts: dts[i], cts: cts[i], dur: dur[i], key: key[i] });
    if (!samples.length || samples.some(x => x.off === undefined || x.off + x.size > buf.byteLength)) throw new Error("bad sample table");
    return { codec, codecString, description, stsdBytes, width, height, rotation, samples, timescale };
  }
  throw new Error("no video track");
}

// ---------------- dependency-free MP4 writer (video track copied verbatim + one AAC track) ----------------
const TE = new TextEncoder();
const cat = arrs => { let n = 0; for (const a of arrs) n += a.length; const o = new Uint8Array(n); let p = 0; for (const a of arrs) { o.set(a, p); p += a.length; } return o; };
const be32 = n => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const be16 = n => new Uint8Array([(n >>> 8) & 255, n & 255]);
const zeros = n => new Uint8Array(n);
const box = (type, ...p) => { const body = cat(p); return cat([be32(body.length + 8), TE.encode(type), body]); };
const full = (type, ver, flags, ...p) => box(type, new Uint8Array([ver, (flags >> 16) & 255, (flags >> 8) & 255, flags & 255]), ...p);
const runs = (arr, eq = (a, b) => a === b) => { const out = []; for (const v of arr) { const l = out[out.length - 1]; if (l && eq(l[1], v)) l[0]++; else out.push([1, v]); } return out; };
const matrixFor = rot => { const o = 0x10000, m = { 0: [o, 0, 0, o], 90: [0, o, -o, 0], 180: [-o, 0, 0, -o], 270: [0, -o, o, 0] }[rot] || [o, 0, 0, o]; return cat([be32(m[0] >>> 0), be32(m[1] >>> 0), be32(0), be32(m[2] >>> 0), be32(m[3] >>> 0), be32(0), be32(0), be32(0), be32(0x40000000)]); };
const IDENT = matrixFor(0);

function trakBox({ id, kind, durMovie, tsMedia, durMedia, w, h, rot, stbl }) {
  const tkhd = full("tkhd", 0, 3, be32(0), be32(0), be32(id), be32(0), be32(durMovie), zeros(8), be16(0), be16(0), be16(kind === "soun" ? 0x0100 : 0), be16(0), kind === "soun" ? IDENT : matrixFor(rot), be32(Math.round(w * 65536)), be32(Math.round(h * 65536)));
  const mdhd = full("mdhd", 0, 0, be32(0), be32(0), be32(tsMedia), be32(durMedia), be16(0x55c4), be16(0));
  const hdlr = full("hdlr", 0, 0, be32(0), TE.encode(kind), zeros(12), TE.encode(kind === "vide" ? "VideoHandler\0" : "SoundHandler\0"));
  const hd = kind === "vide" ? full("vmhd", 0, 1, zeros(8)) : full("smhd", 0, 0, zeros(4));
  const dinf = box("dinf", full("dref", 0, 0, be32(1), full("url ", 0, 1)));
  return box("trak", tkhd, box("mdia", mdhd, hdlr, box("minf", hd, dinf, stbl)));
}
function descr(tag, ...p) { const b = cat(p); return cat([new Uint8Array([tag, b.length]), b]); }
function mp4aEntry(sampleRate, channels, asc) {
  const esds = full("esds", 0, 0, descr(0x03, be16(1), new Uint8Array([0]), descr(0x04, new Uint8Array([0x40, 0x15]), zeros(3), be32(0), be32(0), descr(0x05, asc)), descr(0x06, new Uint8Array([2]))));
  return box("mp4a", zeros(6), be16(1), zeros(8), be16(channels), be16(16), be16(0), be16(0), be32(Math.min(sampleRate, 65535) * 65536), esds);
}

/** video: output of parseMp4Video; audio: { sampleRate, channels, asc, frames:[{data, dur}] } (dur in sample-rate units) */
export function buildMp4(video, audio) {
  const cmin = video.samples.reduce((m, s) => Math.min(m, s.cts), Infinity), vs = video.samples;
  const vDur = vs.reduce((a, s) => a + s.dur, 0), aDur = audio.frames.reduce((a, f) => a + f.dur, 0);
  const movieMs = Math.round(Math.max(vDur / video.timescale, aDur / audio.sampleRate) * 1000), toMovie = (d, ts) => Math.round(d / ts * 1000);
  const vBytes = vs.reduce((a, s) => a + s.size, 0), aBytes = audio.frames.reduce((a, f) => a + f.data.length, 0);
  if (vBytes + aBytes > 0xFFFFFF00) throw new Error("file too large for 32-bit mp4");
  const ctsList = vs.map(s => s.cts - cmin), anyCts = ctsList.some(x => x !== 0), allKey = vs.every(s => s.key);
  const build = (vOff, aOff) => {
    const vStbl = box("stbl", video.stsdBytes, full("stts", 0, 0, be32(runs(vs.map(s => s.dur)).length), ...runs(vs.map(s => s.dur)).map(r => cat([be32(r[0]), be32(r[1])]))),
      ...(anyCts ? [full("ctts", 0, 0, be32(runs(ctsList).length), ...runs(ctsList).map(r => cat([be32(r[0]), be32(r[1])])))] : []),
      ...(allKey ? [] : [full("stss", 0, 0, be32(vs.filter(s => s.key).length), ...vs.map((s, i) => s.key ? be32(i + 1) : null).filter(Boolean))]),
      full("stsc", 0, 0, be32(1), be32(1), be32(vs.length), be32(1)), full("stsz", 0, 0, be32(0), be32(vs.length), ...vs.map(s => be32(s.size))), full("stco", 0, 0, be32(1), be32(vOff)));
    const aStbl = box("stbl", full("stsd", 0, 0, be32(1), mp4aEntry(audio.sampleRate, audio.channels, audio.asc)), full("stts", 0, 0, be32(runs(audio.frames.map(f => f.dur)).length), ...runs(audio.frames.map(f => f.dur)).map(r => cat([be32(r[0]), be32(r[1])]))),
      full("stsc", 0, 0, be32(1), be32(1), be32(audio.frames.length), be32(1)), full("stsz", 0, 0, be32(0), be32(audio.frames.length), ...audio.frames.map(f => be32(f.data.length))), full("stco", 0, 0, be32(1), be32(aOff)));
    const dispW = video.rotation === 90 || video.rotation === 270 ? video.height : video.width, dispH = video.rotation === 90 || video.rotation === 270 ? video.width : video.height;
    const mvhd = full("mvhd", 0, 0, be32(0), be32(0), be32(1000), be32(movieMs), be32(0x10000), be16(0x0100), be16(0), zeros(8), IDENT, zeros(24), be32(3));
    return box("moov", mvhd,
      trakBox({ id: 1, kind: "vide", durMovie: toMovie(vDur, video.timescale), tsMedia: video.timescale, durMedia: vDur, w: dispW, h: dispH, rot: video.rotation, stbl: vStbl }),
      trakBox({ id: 2, kind: "soun", durMovie: toMovie(aDur, audio.sampleRate), tsMedia: audio.sampleRate, durMedia: aDur, w: 0, h: 0, rot: 0, stbl: aStbl }));
  };
  const ftyp = box("ftyp", TE.encode("isom"), be32(512), TE.encode("isom"), TE.encode("iso2"), TE.encode("avc1"), TE.encode("mp41"));
  const moovSize = build(0, 0).length, mdatStart = ftyp.length + moovSize + 8;
  const moov = build(mdatStart, mdatStart + vBytes);
  return { head: cat([ftyp, moov, be32(8 + vBytes + aBytes), TE.encode("mdat")]), vBytes, aBytes };
}

/** file: the original video File. voiceBuf: decoded narration AudioBuffer. Returns an MP4 Blob (video untouched). */
export async function remuxVideoWithVoice(file, voiceBuf, totalSec, onProgress, musicBuf = null) {
  if (!canEncodeOffline()) throw new Error("WebCodecs audio encoder missing");
  const buf = await file.arrayBuffer(), vid = parseMp4Video(buf), bytes = new Uint8Array(buf);
  const audio = await mixForExport(voiceBuf, musicBuf, totalSec);
  const sampleRate = audio.sampleRate, channels = Math.min(2, audio.numberOfChannels);
  const acfg = await pickAudioConfig(sampleRate, channels); if (!acfg || acfg.mux !== "aac") throw new Error("AAC encoder not available on this device");
  onProgress?.(0.2);
  const frames = []; let asc = null, failure = null;
  const aenc = new AudioEncoder({ output: (c, m) => { try { if (m?.decoderConfig?.description) asc = new Uint8Array(m.decoderConfig.description instanceof ArrayBuffer ? m.decoderConfig.description : m.decoderConfig.description.buffer.slice(m.decoderConfig.description.byteOffset, m.decoderConfig.description.byteOffset + m.decoderConfig.description.byteLength)); const d = new Uint8Array(c.byteLength); c.copyTo(d); frames.push({ data: d, dur: Math.round((c.duration || 23220) * sampleRate / 1e6) || 1024 }); } catch (e) { failure = e; } }, error: e => { failure = e; } });
  aenc.configure(acfg.cfg);
  const L = audio.getChannelData(0), R = channels > 1 ? audio.getChannelData(1) : L, BLOCK = 4096;
  for (let pos = 0; pos < audio.length; pos += BLOCK) {
    const n = Math.min(BLOCK, audio.length - pos), data = new Float32Array(n * channels);
    data.set(L.subarray(pos, pos + n), 0); if (channels > 1) data.set(R.subarray(pos, pos + n), n);
    const ad = new AudioData({ format: "f32-planar", sampleRate, numberOfFrames: n, numberOfChannels: channels, timestamp: Math.round(pos / sampleRate * 1e6), data });
    aenc.encode(ad); ad.close();
    while (aenc.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 4));
  }
  await aenc.flush(); try { aenc.close(); } catch (_) {}
  if (failure) throw failure;
  if (!asc || !frames.length) throw new Error("audio encoder returned no data");
  onProgress?.(0.7);
  const { head, vBytes } = buildMp4(vid, { sampleRate, channels, asc, frames });
  const parts = [head], vdata = new Uint8Array(vBytes); let p = 0;
  for (const s of vid.samples) { vdata.set(bytes.subarray(s.off, s.off + s.size), p); p += s.size; }
  parts.push(vdata); for (const f of frames) parts.push(f.data);
  const blob = new Blob(parts, { type: "video/mp4" }); onProgress?.(1);
  // safety net: the browser must be able to open the result, otherwise the caller falls back to another method
  const url = URL.createObjectURL(blob), v = document.createElement("video"); v.muted = true; v.preload = "metadata"; v.src = url;
  const ok = await new Promise(res => { const t = setTimeout(() => res(false), 8000); v.onloadedmetadata = () => { clearTimeout(t); res(Number.isFinite(v.duration) && v.duration > 0.5); }; v.onerror = () => { clearTimeout(t); res(false); }; });
  URL.revokeObjectURL(url);
  if (!ok) throw new Error("remuxed file is not playable");
  return blob;
}
