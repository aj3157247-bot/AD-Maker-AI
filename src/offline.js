// Smooth, device-independent video export: every frame is drawn at its exact time and encoded with WebCodecs
// (H.264 + AAC → MP4). Unlike real-time recording, a slow phone only makes the export take longer — it never
// drops frames, so the result is never choppy. Returns null/throws when the browser cannot do it (caller falls back).
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function canEncodeOffline() {
  return typeof VideoEncoder !== "undefined" && typeof AudioEncoder !== "undefined" && typeof VideoFrame !== "undefined" && typeof AudioData !== "undefined";
}

// mix voice (+ optional looping music) into one stereo buffer, faster than real time
export async function mixForExport(voiceBuf, musicBuf, totalSec, sampleRate = 44100) {
  const off = new OfflineAudioContext(2, Math.ceil(totalSec * sampleRate), sampleRate);
  const v = off.createBufferSource(); v.buffer = voiceBuf; v.connect(off.destination); v.start(0);
  if (musicBuf) { const m = off.createBufferSource(); m.buffer = musicBuf; m.loop = true; const g = off.createGain(); g.gain.value = 0.10; m.connect(g).connect(off.destination); m.start(0); }
  return off.startRendering();
}

async function pickVideoConfig(width, height, fps, bitrate) {
  for (const codec of ["avc1.640029", "avc1.4d0029", "avc1.42001f", "avc1.42E01E"]) {
    const cfg = { codec, width, height, bitrate, framerate: fps, latencyMode: "quality", avc: { format: "avc" } };
    try { const s = await VideoEncoder.isConfigSupported(cfg); if (s?.supported) return s.config || cfg; } catch (_) {}
  }
  return null;
}
export async function pickAudioConfig(sampleRate, channels) {
  for (const [codec, mux] of [["mp4a.40.2", "aac"], ["opus", "opus"]]) {
    const cfg = { codec, sampleRate, numberOfChannels: channels, bitrate: 128000 };
    try { const s = await AudioEncoder.isConfigSupported(cfg); if (s?.supported) return { cfg: s.config || cfg, mux }; } catch (_) {}
  }
  return null;
}

/**
 * canvas: the canvas that drawAt() paints. drawAt(tMs, frameIndex) may be async (e.g. waits for a video seek).
 * audio: stereo AudioBuffer (from mixForExport). Returns an MP4 Blob.
 */
export async function encodeOffline({ canvas, totalMs, fps = 30, bitrate = 6000000, audio, drawAt, onProgress, shouldStop }) {
  if (!canEncodeOffline()) throw new Error("WebCodecs not supported");
  const { Muxer, ArrayBufferTarget } = await import("mp4-muxer");
  const width = canvas.width - (canvas.width % 2), height = canvas.height - (canvas.height % 2);
  const vcfg = await pickVideoConfig(width, height, fps, bitrate); if (!vcfg) throw new Error("No H.264 encoder");
  const sampleRate = audio.sampleRate, channels = Math.min(2, audio.numberOfChannels);
  const acfg = await pickAudioConfig(sampleRate, channels); if (!acfg) throw new Error("No AAC/Opus encoder");

  let failure = null;
  const muxer = new Muxer({ target: new ArrayBufferTarget(), video: { codec: "avc", width, height }, audio: { codec: acfg.mux, numberOfChannels: channels, sampleRate }, fastStart: "in-memory" });
  const venc = new VideoEncoder({ output: (c, m) => { try { muxer.addVideoChunk(c, m); } catch (e) { failure = e; } }, error: e => { failure = e; } });
  venc.configure(vcfg);
  const aenc = new AudioEncoder({ output: (c, m) => { try { muxer.addAudioChunk(c, m); } catch (e) { failure = e; } }, error: e => { failure = e; } });
  aenc.configure(acfg.cfg);

  // audio is fed in small blocks, always slightly ahead of the video, so the MP4 is properly interleaved
  const L = audio.getChannelData(0), R = channels > 1 ? audio.getChannelData(1) : L, BLOCK = 4096;
  let aPos = 0;
  const feedAudio = untilSec => {
    const limit = Math.min(audio.length, Math.ceil(untilSec * sampleRate));
    while (aPos < limit) {
      const n = Math.min(BLOCK, audio.length - aPos), data = new Float32Array(n * channels);
      data.set(L.subarray(aPos, aPos + n), 0); if (channels > 1) data.set(R.subarray(aPos, aPos + n), n);
      const ad = new AudioData({ format: "f32-planar", sampleRate, numberOfFrames: n, numberOfChannels: channels, timestamp: Math.round(aPos / sampleRate * 1e6), data });
      aenc.encode(ad); ad.close(); aPos += n;
    }
  };

  const frames = Math.max(1, Math.round(totalMs / 1000 * fps));
  try {
    for (let i = 0; i < frames; i++) {
      if (shouldStop?.()) throw new Error("cancelled");
      if (failure) throw failure;
      await drawAt(i * 1000 / fps, i);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
      while (venc.encodeQueueSize > 6) await sleep(4);        // back-pressure: never pile up raw frames in memory
      venc.encode(frame, { keyFrame: i % (fps * 2) === 0 }); frame.close();
      feedAudio(i / fps + 0.6);
      if (i % 3 === 0) { onProgress?.(i / frames); await sleep(0); }  // let the page breathe (progress, touch)
    }
    feedAudio(1e9);
    await venc.flush(); await aenc.flush();
    if (failure) throw failure;
    muxer.finalize();
    return new Blob([muxer.target.buffer], { type: "video/mp4" });
  } finally { try { venc.close(); } catch (_) {} try { aenc.close(); } catch (_) {} }
}
