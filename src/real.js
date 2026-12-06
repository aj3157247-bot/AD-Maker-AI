// "Realistic animation": AI makes cinematic photo-real shots (a wide shot per scene + a close-up per speaker),
// then this renderer cuts between them with camera motion, speaking pulse, grain and a speaker tag.
import { ampAt } from "./story.js";

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const COLORS = [["black", 15, 15, 18], ["dark brown", 60, 38, 25], ["brown", 120, 75, 45], ["blonde", 214, 176, 96], ["red", 200, 40, 40], ["gray", 128, 128, 135], ["white", 240, 240, 240], ["navy blue", 25, 40, 95], ["blue", 50, 100, 220], ["light blue", 130, 190, 240], ["teal", 20, 150, 150], ["green", 50, 160, 80], ["olive", 110, 120, 50], ["yellow", 240, 200, 40], ["orange", 235, 130, 40], ["pink", 235, 110, 160], ["purple", 130, 70, 200], ["maroon", 120, 30, 50], ["beige", 215, 195, 160]];
export function colorName(hex) {
  const h = String(hex || "#808080").replace("#", ""); if (h.length < 6) return "neutral";
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  let best = COLORS[0], d = 1e9; COLORS.forEach(c => { const x = (c[1] - r) ** 2 + (c[2] - g) ** 2 + (c[3] - b) ** 2; if (x < d) { d = x; best = c; } });
  return best[0];
}
const BASE = { man: "a man in his thirties", woman: "a woman in her thirties", boy: "a teenage boy", girl: "a teenage girl", child: "a cute young child" };
const SETTING = { room: "in a cozy modern living room", street: "on a lively city street", park: "in a green park", cafe: "in a warm coffee shop", office: "in a bright modern office", mall: "in a shopping mall" };
const MOOD = { day: "bright natural daylight", sunset: "warm golden hour light", night: "night with soft city lights", neon: "colorful neon lighting", warm: "warm cozy indoor lighting" };
const DEFAULT_MOOD = { room: "day", street: "sunset", park: "day", cafe: "warm", office: "day", mall: "day" };
const EXPR = { happy: "smiling warmly", sad: "a sad expression", surprised: "a surprised expression with wide eyes", thinking: "a thoughtful expression", worried: "a worried expression", excited: "an excited big smile", neutral: "a calm natural expression" };
const EMOJI = { sad: "😕", worried: "😟", happy: "😄", surprised: "😮", thinking: "🤔", excited: "🤩" };

export function describeCharacter(ch, hijab) {
  const female = ch.type === "woman" || ch.type === "girl";
  let s = ch.age === "old" ? (ch.type === "woman" ? "an elderly grandmother in her seventies" : "an elderly grandfather in his seventies") : BASE[ch.type] || "a person";
  if (female && hijab) s += ` wearing a ${colorName(ch.scarf)} hijab`; else s += ` with ${colorName(ch.hair)} ${female ? "hair" : "short hair"}`;
  if (ch.beard && ch.type === "man") s += " and a short beard";
  if (ch.glasses) s += ", wearing glasses";
  s += `, dressed in a ${colorName(ch.outfit)} ${female ? "top" : "shirt"}`;
  return s;
}
// the shots that must be generated: a wide shot per scene and a close-up for every speaker in it
export function buildRealShots(story, tl, mood = "auto", hijab = false) {
  const out = [], chars = new Map(story.characters.map(c => [c.id, c]));
  tl.scenes.forEach((sc, si) => {
    const raw = story.scenes[si] || {}, m = MOOD[mood] ? mood : MOOD[raw.mood] ? raw.mood : DEFAULT_MOOD[sc.setting] || "day";
    const place = SETTING[sc.setting] || SETTING.room, light = MOOD[m], lines = tl.lines.filter(l => l.scene === si);
    const style = "photorealistic cinematic film still, 35mm lens, shallow depth of field, natural realistic skin texture, professional color grading, no text, vertical composition with the subject centered";
    const people = sc.chars.map(id => chars.get(id)).filter(Boolean);
    out.push({ key: `w${si}`, prompt: `${people.map(c => describeCharacter(c, hijab)).join(" and ")}, talking naturally ${place}, ${light}. Candid medium shot of the whole conversation. ${style}` });
    const speakers = [...new Set(lines.map(l => l.who))].slice(0, 3);
    speakers.forEach(id => {
      const c = chars.get(id); if (!c) return;
      const counts = {}; lines.filter(l => l.who === id).forEach(l => { counts[l.emotion] = (counts[l.emotion] || 0) + 1; });
      const emo = Object.keys(counts).filter(k => k !== "neutral").sort((a, b) => counts[b] - counts[a])[0] || "neutral";
      out.push({ key: `p${si}_${id}`, prompt: `Close-up portrait of ${describeCharacter(c, hijab)}, ${EXPR[emo]}, looking slightly off camera as if talking to someone, ${place} softly blurred in the background, ${light}. ${style}` });
    });
  });
  return out;
}

export function createRealRenderer({ story, tl, envs, images, W, H }) {
  const u = Math.min(W, H) / 1080, chars = new Map(story.characters.map(c => [c.id, c])), LN = tl.lines.map((l, i) => ({ ...l, idx: i }));
  const grain = document.createElement("canvas"); grain.width = grain.height = 160;
  { const g = grain.getContext("2d"), d = g.createImageData(160, 160); for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); }
  const sceneAt = ms => Math.max(0, tl.scenes.findIndex(s => ms >= s.start && ms < s.end) < 0 ? tl.scenes.length - 1 : tl.scenes.findIndex(s => ms >= s.start && ms < s.end));
  let curKey = "", curSince = 0, prevKey = "", prevSince = -1e9, lastMs = -1;

  function shotAt(ms) {
    const si = sceneAt(ms), sc = tl.scenes[si];
    const lines = LN.filter(l => l.scene === si);
    const cur = lines.find(l => ms >= l.start && ms < l.end);
    const wide = `w${si}`, portrait = cur ? `p${si}_${cur.who}` : "";
    // the camera opens wide, then follows whoever speaks, and comes back wide for the last moment of the scene
    const intro = ms - sc.start < 1100, outro = sc.end - ms < 700;
    let key = (cur && images.get(portrait) && !intro && !outro) ? portrait : wide;
    if (!images.get(key)) key = images.get(wide) ? wide : [...images.keys()].find(k => k.startsWith("w") || k.startsWith("p")) || "";
    return { key, cur, si };
  }
  function drawImg(ctx, img, p, amp, seed, alpha) {
    if (!img) return;
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const zoom = 1.05 + 0.07 * p + amp * 0.014, base = Math.max(W / iw, H / ih) * zoom, dw = iw * base, dh = ih * base;
    const dir = seed % 2 ? 1 : -1, px = (W - dw) / 2 + dir * (p - 0.5) * (dw - W) * 0.5 + Math.sin(p * 6 + seed) * 3 * u, py = (H - dh) / 2 + (0.5 - p) * (dh - H) * 0.25 - amp * 4 * u;
    ctx.save(); ctx.globalAlpha *= alpha; ctx.drawImage(img, px, py, dw, dh); ctx.restore();
  }
  function draw(ctx, ms) {
    if (ms < lastMs - 50) { curKey = ""; prevKey = ""; }
    lastMs = ms;
    const { key, cur, si } = shotAt(ms);
    if (key !== curKey) { prevKey = curKey; prevSince = ms; curKey = key; curSince = ms; }
    const amp = cur ? ampAt(envs[cur.idx], (ms - cur.start) / 1000) : 0;
    ctx.save();
    ctx.fillStyle = "#111"; ctx.fillRect(0, 0, W, H);
    const seedOf = k => [...k].reduce((a, c) => a + c.charCodeAt(0), 0);
    const fade = clamp((ms - prevSince) / 260);
    if (prevKey && fade < 1 && images.get(prevKey)) drawImg(ctx, images.get(prevKey), clamp((ms - curSince + 400) / 5000), 0, seedOf(prevKey), 1);
    if (images.get(curKey)) drawImg(ctx, images.get(curKey), clamp((ms - curSince) / 5200), curKey.startsWith("p") ? amp : amp * 0.4, seedOf(curKey), prevKey && fade < 1 ? fade : 1);
    else { const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, "#3a2f6d"); g.addColorStop(1, "#8a4fa8"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
    // colour grade, vignette, grain
    const v = ctx.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.4, W / 2, H * 0.5, Math.max(W, H) * 0.78); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.42)"); ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
    const bt = ctx.createLinearGradient(0, H * 0.62, 0, H); bt.addColorStop(0, "rgba(0,0,0,0)"); bt.addColorStop(1, "rgba(0,0,0,.5)"); ctx.fillStyle = bt; ctx.fillRect(0, H * 0.62, W, H * 0.38);
    ctx.globalAlpha = 0.07; ctx.globalCompositeOperation = "overlay"; const gx = Math.floor(Math.random() * 160), gy = Math.floor(Math.random() * 160);
    for (let x = -gx; x < W; x += 160) for (let y = -gy; y < H; y += 160) ctx.drawImage(grain, x, y);
    ctx.restore();
    // speaker tag with a live voice meter
    if (cur) {
      const ch = chars.get(cur.who), name = ch?.name || "", t = clamp((ms - cur.start) / 250) * clamp((cur.end - ms) / 250 + 0.2);
      if (name) {
        ctx.save(); ctx.globalAlpha = t; ctx.font = `800 ${Math.round(34 * u)}px Vazirmatn, Arial, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const label = `${EMOJI[cur.emotion] ? EMOJI[cur.emotion] + " " : ""}${name}`, tw = ctx.measureText(label).width, bw = tw + 120 * u, bh = 62 * u, bx = W / 2 - bw / 2, by = H * 0.075;
        ctx.fillStyle = "rgba(12,10,28,.55)"; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, bw, bh, bh / 2) : ctx.rect(bx, by, bw, bh); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.fillText(label, W / 2 + 22 * u, by + bh / 2 + 2 * u);
        for (let i = 0; i < 4; i++) { const hgt = (8 + 22 * clamp(amp * (0.7 + 0.6 * Math.abs(Math.sin(ms / 110 + i * 1.7))))) * u; ctx.fillStyle = "#7dffcf"; ctx.fillRect(bx + 24 * u + i * 9 * u, by + bh / 2 - hgt / 2, 5 * u, hgt); }
        ctx.restore();
      }
    }
  }
  return { draw, is3d: false, isReal: true, dispose() {} };
}
