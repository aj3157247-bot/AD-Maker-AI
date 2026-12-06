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
    yield { type, body: p + head, end: p + size };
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
    const description = new Uint8Array(buf.slice(cfg.body, cfg.end));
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
    return { codec, codecString, description, width, height, rotation, samples, timescale };
  }
  throw new Error("no video track");
}

/** file: the original video File. voiceBuf: decoded narration AudioBuffer. Returns an MP4 Blob (video untouched). */
export async function remuxVideoWithVoice(file, voiceBuf, totalSec, onProgress, musicBuf = null) {
  if (!canEncodeOffline()) throw new Error("WebCodecs audio encoder missing");
  const buf = await file.arrayBuffer(), vid = parseMp4Video(buf), bytes = new Uint8Array(buf);
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const audio = await mixForExport(voiceBuf, musicBuf, totalSec);
  const sampleRate = audio.sampleRate, channels = Math.min(2, audio.numberOfChannels);
  const acfg = await pickAudioConfig(sampleRate, channels); if (!acfg) throw new Error("No AAC/Opus encoder");
  const vopts = { codec: vid.codec, width: vid.width, height: vid.height }; if (vid.rotation) vopts.rotation = vid.rotation;
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: vopts, audio: { codec: acfg.mux, numberOfChannels: channels, sampleRate }, fastStart: "in-memory" });
  const us = x => Math.round(x / vid.timescale * 1e6), cmin = vid.samples.reduce((m, s) => Math.min(m, s.cts), Infinity), d0 = vid.samples[0].dts; // dts and pts both start at 0
  vid.samples.forEach((s, i) => {
    const meta = i === 0 ? { decoderConfig: { codec: vid.codecString, codedWidth: vid.width, codedHeight: vid.height, description: vid.description } } : undefined;
    muxer.addVideoChunkRaw(bytes.subarray(s.off, s.off + s.size), s.key ? "key" : "delta", us(s.dts - d0) + us(s.cts - cmin), us(s.dur), meta, us(s.cts - cmin));
    if (i % 400 === 0) onProgress?.(i / vid.samples.length * 0.6);
  });
  let failure = null;
  const aenc = new AudioEncoder({ output: (c, m) => { try { muxer.addAudioChunk(c, m); } catch (e) { failure = e; } }, error: e => { failure = e; } });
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
  muxer.finalize(); onProgress?.(1);
  const blob = new Blob([muxer.target.buffer], { type: "video/mp4" });
  // safety net: the browser must be able to open the result, otherwise the caller falls back to another method
  const url = URL.createObjectURL(blob), v = document.createElement("video"); v.muted = true; v.preload = "metadata"; v.src = url;
  const ok = await new Promise(res => { const t = setTimeout(() => res(false), 8000); v.onloadedmetadata = () => { clearTimeout(t); res(Number.isFinite(v.duration) && v.duration > 0.5); }; v.onerror = () => { clearTimeout(t); res(false); }; });
  URL.revokeObjectURL(url);
  if (!ok) throw new Error("remuxed file is not playable");
  return blob;
}
