// AD Maker AI — animated character stories
// Characters are drawn as vector cartoons on a 2D canvas. Each one speaks with its own
// voice; the mouth follows the loudness of that character's audio (simple lip-sync).

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOut = t => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = t => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const easeBack = t => { t = clamp(t); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
import { makeCamera, drawFloor3D, drawSet3D, drawChar3D } from "./story3d.js";
import { createThreeStage } from "./three/stage.js";
// Older Android / in-app browsers lack ctx.roundRect; without it every character draw threw and only the room showed.
if (typeof CanvasRenderingContext2D !== "undefined" && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) {
    r = Math.min(Array.isArray(r) ? r[0] || 0 : r || 0, Math.abs(w) / 2, Math.abs(h) / 2);
    this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath();
  };
}
function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const isHex = v => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim());
function hex(h) { const s = h.replace("#", ""); return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)]; }
function mix(a, b, t) { const A = hex(a), B = hex(b); return "#" + A.map((v, i) => Math.round(lerp(v, B[i], t)).toString(16).padStart(2, "0")).join(""); }
const shade = (c, t) => t >= 0 ? mix(c, "#ffffff", t) : mix(c, "#000000", -t);
const rgba = (c, a) => { const [r, g, b] = hex(c); return `rgba(${r},${g},${b},${a})`; };
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function setFont(ctx, px, weight = 800) { ctx.font = `${weight} ${Math.round(px)}px Vazirmatn, "Noto Naskh Arabic", "Segoe UI", system-ui, Arial, sans-serif`; }
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

// ------------------------------------------------------------------ story data
const TYPES = ["girl", "boy", "man", "woman", "child"];
const SETTINGS = ["room", "street", "park", "cafe", "office", "mall"];
const EMOTIONS = ["neutral", "happy", "sad", "surprised", "thinking", "worried", "excited"];
const SKIN = ["#f1c9a5", "#e2b48c", "#d9a07a", "#f4d6b8"];
const HAIR = ["#2a1a12", "#3b2416", "#1b1b1f", "#573620"];
const OUTFIT = ["#e85d9a", "#3b82f6", "#10b981", "#f59e0b", "#8b5cf6", "#ef4444"];
const SCARF = ["#7c5cff", "#e85d9a", "#0ea5a5", "#f59e0b"];
const NAMES = { girl: "سارا", boy: "امیر", man: "کاوه", woman: "مریم", child: "آرین" };
const EMO_EMOJI = { sad: "😕", worried: "😟", happy: "😄", surprised: "😮", thinking: "🤔", excited: "🤩" };
const ACTIONS = ["none", "wave", "point", "nod", "shake", "shrug", "thumbsup", "laugh"];
const MOODS = ["day", "sunset", "night", "neon", "warm"];
const CAMERAS = ["auto", "orbit", "dolly", "static", "handheld"];
const HAIRSTYLES = ["short", "long", "braids", "tuft", "bun", "bald"];
const SKIN_HEX = ["#f1c9a5", "#e2b48c", "#d9a07a", "#f4d6b8", "#c68b63", "#a86f4a"];

export function guessAge(s) {
  const t = String(s || "").toLowerCase();
  if (/(پدربزرگ|مادربزرگ|پیرمرد|پیرزن|بابابزرگ|grand|elder|\bold\b)/.test(t)) return "old";
  if (/(نوجوان|teen)/.test(t)) return "teen";
  return "";
}
export function guessType(s) {
  const t = String(s || "").toLowerCase();
  if (/(دختر|girl|daughter|کیژه)/.test(t)) return "girl";
  if (/(پسر|boy|son\b|هلک)/.test(t)) return "boy";
  if (/(بچه|کودک|child|kid|طفل)/.test(t)) return "child";
  if (/(زن\b|خانم|مادر|woman|mother|lady|مامان)/.test(t)) return "woman";
  if (/(مرد\b|آقا|پدر|man\b|father|پیرمرد|بابا)/.test(t)) return "man";
  return null;
}

function makeCharacter(id, type, i, raw = {}) {
  const hairStyle = HAIRSTYLES.includes(raw.hairStyle) ? raw.hairStyle : { man: "short", woman: "long", boy: "short", girl: "braids", child: "tuft" }[type];
  let age = ["old", "teen"].includes(raw.age) ? raw.age : guessAge(`${id} ${raw.name || ""}`);
  if ((age === "old" && type !== "man" && type !== "woman") || (age === "teen" && type !== "boy" && type !== "girl")) age = "";
  const NAME_AGE = { oldman: "پدربزرگ", oldwoman: "مادربزرگ", teenboy: "نوجوان", teengirl: "نوجوان" };
  return {
    id, type, age, sk: age === "old" ? 0.96 : age === "teen" ? 1.12 : 1, name: (typeof raw.name === "string" && raw.name.trim() && raw.name.length < 14 ? raw.name.trim() : NAME_AGE[age + type] || NAMES[type]), ph: i * 1.7,
    skin: isHex(raw.skin) ? raw.skin : SKIN[i % SKIN.length],
    hair: isHex(raw.hair) ? raw.hair : age === "old" ? "#d9d9e2" : HAIR[(i * 2 + (type === "woman" ? 1 : 0)) % HAIR.length],
    outfit: isHex(raw.outfit) ? raw.outfit : OUTFIT[(i + (type === "girl" ? 0 : 2)) % OUTFIT.length],
    pants: isHex(raw.pants) ? raw.pants : i % 2 ? "#2f3b5c" : "#3b3f4f", scarf: isHex(raw.scarf) ? raw.scarf : SCARF[i % SCARF.length],
    beard: raw.beard === true || (raw.beard === undefined && type === "man" && (age === "old" || i % 2 === 0)), hairStyle,
    glasses: raw.glasses === true || (raw.glasses === undefined && (type === "man" || type === "woman") && i % 3 === 1),
    tie: type === "man" && raw.tie !== false && i % 2 === 1 ? "#c0392b" : "",
    eyes: isHex(raw.eyes) ? raw.eyes : ["#4a3322", "#2f4a3a", "#3a3f5c", "#5a3a22"][i % 4],
    trait: typeof raw.trait === "string" ? raw.trait.slice(0, 40) : ""
  };
}

const cleanLine = t => String(t || "").replace(/\p{Extended_Pictographic}/gu, " ").replace(/\[[^\]]*\]/g, " ").replace(/[*_#`~|]+/g, " ").replace(/\s+/g, " ").trim();

export function normalizeStory(raw) {
  if (!raw || !Array.isArray(raw.scenes)) return null;
  const chars = [], byId = new Map();
  (Array.isArray(raw.characters) ? raw.characters : []).slice(0, 4).forEach((c, i) => {
    const type = TYPES.includes(c?.type) ? c.type : guessType(`${c?.id} ${c?.name}`) || "man";
    const id = String(c?.id || `${type}${i + 1}`);
    if (byId.has(id)) return;
    const ch = makeCharacter(id, type, chars.length, c); chars.push(ch); byId.set(id, ch);
  });
  const resolve = who => {
    const w = String(who || "");
    if (byId.has(w)) return byId.get(w);
    const ty = guessType(w) || (TYPES.includes(w.replace(/\d+$/, "")) ? w.replace(/\d+$/, "") : null);
    return chars.find(c => c.type === ty) || chars[0] || null;
  };
  const scenes = [];
  raw.scenes.slice(0, 5).forEach(sc => {
    const lines = [];
    (Array.isArray(sc?.lines) ? sc.lines : []).slice(0, 24).forEach(l => {
      const text = cleanLine(l?.text);
      if (!text) return;
      let ch = resolve(l?.who);
      if (!ch) { ch = makeCharacter(`${"man"}${chars.length + 1}`, "man", chars.length); chars.push(ch); byId.set(ch.id, ch); }
      lines.push({ who: ch.id, text, emotion: EMOTIONS.includes(l?.emotion) ? l.emotion : "neutral", show: l?.show === "app" ? "app" : "none", action: ACTIONS.includes(l?.action) ? l.action : "none" });
    });
    if (lines.length) scenes.push({ setting: SETTINGS.includes(sc?.setting) ? sc.setting : "room", mood: MOODS.includes(sc?.mood) ? sc.mood : "", camera: CAMERAS.includes(sc?.camera) ? sc.camera : "", lines });
  });
  const total = scenes.reduce((n, s) => n + s.lines.length, 0);
  if (total < 2 || !chars.length) return null;
  scenes.forEach(s => { s.chars = [...new Set(s.lines.map(l => l.who))]; });
  return { title: cleanLine(raw.title), appName: cleanLine(raw.appName).slice(0, 24), cta: cleanLine(raw.cta).slice(0, 40), characters: chars.slice(0, 4), scenes, source: "ai" };
}

// Fallback when no AI answers: characters found in the text speak its sentences in turn.
export function buildLocalStory(desc) {
  const text = cleanLine(String(desc || "").replace(/\n+/g, ". "));
  const found = [];
  const re = /(دختر|پسر|بچه|کودک|زن|خانم|مرد|آقا|girl|boy|child|woman|man)/gi;
  let m; while ((m = re.exec(text)) && found.length < 4) { const ty = guessType(m[1]); if (ty && !found.includes(ty)) found.push(ty); }
  const types = found.length >= 2 ? found : found.length === 1 ? [found[0], found[0] === "boy" ? "girl" : "boy"] : ["girl", "boy"];
  const characters = types.map((ty, i) => makeCharacter(`${ty}${i + 1}`, ty, i));
  const sentences = text.split(/(?<=[.!؟?])\s+/).map(s => s.trim()).filter(s => s.split(/\s+/).length >= 2);
  const app = (text.match(/\b[A-Za-z][A-Za-z0-9]{3,}\b/) || [""])[0];
  const lines = sentences.slice(0, 12).map((s, i) => ({
    who: characters[i % characters.length].id, text: s.replace(/[.!؟?]+$/, ""),
    emotion: i === 0 ? "worried" : i === sentences.length - 1 ? "happy" : "neutral",
    show: app && s.includes(app) ? "app" : "none"
  }));
  const low = text.toLowerCase();
  const setting = /(پارک|باغ|park|garden)/.test(low) ? "park" : /(کافه|قهوه|رستوران|cafe|coffee)/.test(low) ? "cafe" : /(خیابان|کوچه|شهر|street|city)/.test(low) ? "street" : /(مرکز خرید|فروشگاه|بازار|mall|shop)/.test(low) ? "mall" : /(دفتر|شرکت|office|work)/.test(low) ? "office" : "room";
  const mood = /(شب|night)/.test(low) ? "night" : /(غروب|sunset)/.test(low) ? "sunset" : /(نئون|neon)/.test(low) ? "neon" : "";
  return normalizeStory({ title: "", appName: app, cta: "", characters, scenes: [{ setting, mood, lines }] });
}

// ------------------------------------------------------------- audio + timeline
// durationsMs: how long each line's audio lasts, in order. Returns times in milliseconds.
export function buildTimeline(story, durationsMs) {
  let cur = 600, li = 0;
  const lines = [], scenes = [];
  story.scenes.forEach((sc, si) => {
    const start = cur;
    cur += si === 0 ? 1100 : 600;
    sc.lines.forEach(l => { const d = durationsMs[li++] || 1500; lines.push({ ...l, scene: si, start: cur, end: cur + d }); cur += d + 460; });
    cur += 250;
    scenes.push({ start, end: cur, setting: sc.setting, chars: sc.chars });
  });
  const endCard = { start: cur, end: cur + 3400 };
  return { lines, scenes, endCard, total: endCard.end };
}

export function computeEnvelope(buffer, rate = 1) {
  const data = buffer.getChannelData(0), hopSamples = Math.max(1, Math.round(buffer.sampleRate * 0.03));
  const n = Math.ceil(data.length / hopSamples), env = new Float32Array(n), vis = new Float32Array(n);
  let peak = 1e-6;
  for (let i = 0; i < n; i++) {
    let sum = 0, c = 0, zc = 0;
    for (let j = i * hopSamples; j < Math.min(data.length, (i + 1) * hopSamples); j += 2) { sum += data[j] * data[j]; if (j >= 2 && data[j] * data[j - 2] < 0) zc++; c++; }
    env[i] = Math.sqrt(sum / Math.max(1, c)); if (env[i] > peak) peak = env[i];
    vis[i] = clamp((zc / Math.max(1, c) - 0.03) / 0.25); // high zero-crossing rate = "ee / s" (wide), low = "oo / aa" (round)
  }
  for (let i = 0; i < n; i++) env[i] = clamp(env[i] / (peak * 0.7));
  for (let i = 1; i < n; i++) vis[i] = vis[i - 1] * 0.5 + vis[i] * 0.5;
  return { hop: 0.03 / rate, env, vis };
}
export function ampAt(e, tSec) {
  if (!e || tSec < 0) return 0;
  const f = tSec / e.hop, i = Math.floor(f);
  if (i >= e.env.length) return 0;
  return lerp(e.env[i], e.env[Math.min(e.env.length - 1, i + 1)], f - i);
}
export function visAt(e, tSec) { if (!e?.vis || tSec < 0) return 0.5; const i = Math.min(e.vis.length - 1, Math.floor(tSec / e.hop)); return e.vis[i] ?? 0.5; }

// ------------------------------------------------------------------ characters
const TYPE_DEF = {
  man: { s: 1.0, R: 74, tw: 170, th: 190, lh: 150 },
  woman: { s: 0.94, R: 70, tw: 150, th: 190, lh: 150 },
  boy: { s: 0.80, R: 78, tw: 140, th: 160, lh: 130 },
  girl: { s: 0.78, R: 78, tw: 128, th: 160, lh: 130 },
  child: { s: 0.60, R: 84, tw: 128, th: 140, lh: 112 }
};

function limb(ctx, x1, y1, x2, y2, w, color) { ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }

function drawCharacter(ctx, ch, st) {
  const T0 = TYPE_DEF[ch.type], T = ch.sk && ch.sk !== 1 ? { ...T0, s: T0.s * ch.sk } : T0, R = T.R, t = st.t;
  const k = st.cs * T.s;
  const topY = -T.lh - T.th, hy = topY - 10 - R;
  const style = st.hijab && (ch.type === "woman" || ch.type === "girl") ? "scarf" : ch.type === "woman" ? "long" : ch.hairStyle;
  const dress = ch.type === "girl" || ch.type === "woman";
  ctx.save(); ctx.translate(st.x, st.y); ctx.scale(k, k);
  ctx.fillStyle = "rgba(0,0,0,.2)"; ctx.beginPath(); ctx.ellipse(0, 4, T.tw * 0.85, 20, 0, 0, TAU); ctx.fill();
  const bob = st.walk ? Math.abs(Math.sin(t * 10)) * 10 : Math.sin(t * 2 + ch.ph) * 3;
  ctx.translate(0, -bob);
  const sw = st.walk ? Math.sin(t * 10) * 22 : 0;

  // legs + shoes
  [[-1, sw], [1, -sw]].forEach(([sd, off]) => {
    const lx = sd * T.tw * 0.24;
    ctx.fillStyle = dress ? ch.skin : ch.pants; rrect(ctx, lx - 22 + off * 0.3, -T.lh, 44, T.lh - 14, 18); ctx.fill();
    ctx.fillStyle = "#262a36"; ctx.beginPath(); ctx.ellipse(lx + off * 0.5 + sd * 4, -10, 34, 15, 0, 0, TAU); ctx.fill();
  });

  // back hair / scarf drape
  ctx.fillStyle = ch.hair;
  if (style === "long") { ctx.beginPath(); ctx.ellipse(0, hy + R * 0.55, R * 1.14, R * 1.5, 0, 0, TAU); ctx.fill(); }
  if (style === "braids") { ctx.beginPath(); ctx.ellipse(0, hy + R * 0.15, R * 1.1, R * 1.12, 0, 0, TAU); ctx.fill(); }
  if (style === "scarf") {
    ctx.fillStyle = shade(ch.scarf, -0.12);
    ctx.beginPath(); ctx.ellipse(0, hy + R * 0.2, R * 1.3, R * 1.42, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(-R * 1.25, hy + R * 0.9); ctx.quadraticCurveTo(-T.tw * 0.62, topY + 20, -T.tw * 0.5, topY + T.th * 0.55);
    ctx.lineTo(T.tw * 0.5, topY + T.th * 0.55); ctx.quadraticCurveTo(T.tw * 0.62, topY + 20, R * 1.25, hy + R * 0.9); ctx.closePath(); ctx.fill();
  }

  // torso / dress
  const tg = ctx.createLinearGradient(0, topY, 0, topY + T.th);
  tg.addColorStop(0, shade(ch.outfit, 0.12)); tg.addColorStop(1, shade(ch.outfit, -0.14));
  ctx.fillStyle = tg;
  if (dress) {
    const hem = ch.type === "woman" ? -T.lh * 0.25 : -T.lh * 0.55;
    ctx.beginPath(); ctx.moveTo(-T.tw / 2, topY + 30); ctx.quadraticCurveTo(-T.tw / 2, topY, -T.tw * 0.3, topY);
    ctx.lineTo(T.tw * 0.3, topY); ctx.quadraticCurveTo(T.tw / 2, topY, T.tw / 2, topY + 30);
    ctx.lineTo(T.tw * 0.78, hem); ctx.quadraticCurveTo(0, hem + 26, -T.tw * 0.78, hem); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(ch.outfit, -0.28); ctx.fillRect(-T.tw * 0.5, topY + T.th * 0.55, T.tw, 12);
  } else {
    rrect(ctx, -T.tw / 2, topY, T.tw, T.th, 38); ctx.fill();
    if (ch.type === "man") { ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(-20, topY); ctx.lineTo(0, topY + 40); ctx.lineTo(20, topY); ctx.closePath(); ctx.fill(); ctx.fillStyle = shade(ch.outfit, -0.3); for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(0, topY + 62 + i * 36, 5, 0, TAU); ctx.fill(); } }
    else { ctx.fillStyle = shade(ch.outfit, 0.3); ctx.fillRect(-T.tw / 2 + 8, topY + T.th * 0.38, T.tw - 16, 16); }
  }

  // arms
  const L = 150 * (T.th / 190 * 0.5 + 0.5);
  [-1, 1].forEach(sd => {
    const sx = sd * (T.tw / 2 - 8), sy = topY + 34;
    let a = sd * (0.10 + Math.sin(t * 1.8 + ch.ph) * 0.03);
    if (st.walk) a = sd * Math.sin(t * 10) * 0.55 * -1;
    if (st.speaking && sd === st.gestureSide) a = sd * (1.55 + Math.sin(t * 5.5) * 0.28 + st.amp * 0.45);
    if (st.pointUp && sd === st.gestureSide) a = sd * (2.6 + Math.sin(t * 4) * 0.1);
    const hx = sx + Math.sin(a) * L, hyy = sy + Math.cos(a) * L;
    const mx = lerp(sx, hx, 0.55), my = lerp(sy, hyy, 0.55);
    limb(ctx, sx, sy, mx, my, 36, shade(ch.outfit, -0.06));
    limb(ctx, mx, my, hx, hyy, 27, ch.skin);
    ctx.fillStyle = ch.skin; ctx.beginPath(); ctx.arc(hx, hyy, 18, 0, TAU); ctx.fill();
  });

  // neck + head (tilt / nod)
  ctx.fillStyle = shade(ch.skin, -0.06); ctx.fillRect(-16, topY - 16, 32, 28);
  ctx.save();
  const tilt = Math.sin(t * 1.6 + ch.ph) * 0.03 + (st.emotion === "thinking" ? 0.1 : st.emotion === "sad" ? -0.05 : 0) + (st.speaking ? Math.sin(t * 7) * 0.015 * st.amp : 0);
  ctx.translate(0, topY); ctx.rotate(tilt); ctx.translate(0, -topY + (st.speaking ? Math.sin(t * 9) * 2.5 * st.amp : 0));
  if (style !== "scarf" && style !== "long") { ctx.fillStyle = ch.skin; [-1, 1].forEach(sd => { ctx.beginPath(); ctx.arc(sd * R * 0.98, hy + 10, 13, 0, TAU); ctx.fill(); }); }
  const hg = ctx.createRadialGradient(-R * 0.3, hy - R * 0.3, R * 0.1, 0, hy, R * 1.1);
  hg.addColorStop(0, shade(ch.skin, 0.12)); hg.addColorStop(1, ch.skin);
  ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, hy, R, 0, TAU); ctx.fill();

  // beard (behind the mouth)
  if (ch.beard) { ctx.save(); ctx.beginPath(); ctx.arc(0, hy, R, 0, TAU); ctx.clip(); ctx.fillStyle = rgba(ch.hair, 0.9); ctx.beginPath(); ctx.moveTo(-R, hy + R * 0.22); ctx.quadraticCurveTo(0, hy + R * 0.5, R, hy + R * 0.22); ctx.lineTo(R, hy + R); ctx.lineTo(-R, hy + R); ctx.closePath(); ctx.fill(); ctx.restore(); }

  // blush
  if (ch.type !== "man" && ch.type !== "boy") { ctx.fillStyle = "rgba(255,110,130,.32)"; [-1, 1].forEach(sd => { ctx.beginPath(); ctx.ellipse(sd * R * 0.56, hy + R * 0.3, R * 0.17, R * 0.1, 0, 0, TAU); ctx.fill(); }); }

  // eyes + brows
  const blinkPhase = (t + ch.ph * 1.3) % 3.4, blink = blinkPhase < 0.13 ? 1 - Math.sin(blinkPhase / 0.13 * Math.PI) : 1;
  const open = (st.emotion === "surprised" ? 1.18 : st.emotion === "sad" || st.emotion === "worried" ? 0.86 : 1) * blink;
  const lx = st.look * R * 0.07, ly = st.emotion === "thinking" ? -R * 0.06 : 0;
  [-1, 1].forEach(sd => {
    const ex = sd * R * 0.38, ey = hy - R * 0.04;
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(ex, ey, R * 0.2, R * 0.24 * open, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#2b2230"; ctx.beginPath(); ctx.ellipse(ex + lx, ey + ly, R * 0.115, R * 0.15 * Math.max(0.2, open), 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(ex + lx - R * 0.035, ey + ly - R * 0.05, R * 0.035, 0, TAU); ctx.fill();
    const e = st.emotion; let oo = 0, io = 0;
    if (e === "sad" || e === "worried") { oo = R * 0.05; io = -R * 0.1; }
    else if (e === "surprised" || e === "excited") { oo = io = -R * 0.13; }
    else if (e === "thinking") { oo = io = sd < 0 ? -R * 0.15 : 0; }
    else if (e === "happy") { oo = -R * 0.04; io = -R * 0.06; }
    limb(ctx, sd * R * 0.62, hy - R * 0.4 + oo, sd * R * 0.16, hy - R * 0.4 + io, R * 0.085, ch.hair);
  });
  ctx.strokeStyle = shade(ch.skin, -0.22); ctx.lineWidth = 4; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(-R * 0.04, hy + R * 0.1); ctx.quadraticCurveTo(R * 0.08, hy + R * 0.22, -R * 0.06, hy + R * 0.25); ctx.stroke();

  // mouth: opens with the voice
  const my = hy + R * 0.54, o = st.speaking ? clamp(st.amp * 1.25) : 0;
  const happy = st.emotion === "happy" || st.emotion === "excited", sad = st.emotion === "sad" || st.emotion === "worried";
  if (ch.beard) { ctx.strokeStyle = ch.hair; ctx.lineWidth = R * 0.07; ctx.beginPath(); ctx.moveTo(-R * 0.22, my - R * 0.13); ctx.quadraticCurveTo(0, my - R * 0.19, R * 0.22, my - R * 0.13); ctx.stroke(); }
  if (o > 0.06 || st.emotion === "surprised") {
    const ry = R * 0.04 + R * 0.2 * Math.max(o, st.emotion === "surprised" && !st.speaking ? 0.7 : 0), rx = R * (0.15 + 0.07 * o + (happy ? 0.06 : 0));
    ctx.fillStyle = "#6d1f2b"; ctx.beginPath(); ctx.ellipse(0, my + ry * 0.4, rx, ry, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = "#e0707f"; ctx.beginPath(); ctx.ellipse(0, my + ry * 0.75, rx * 0.65, ry * 0.4, 0, 0, TAU); ctx.fill();
    if (o > 0.35) { ctx.fillStyle = "#fff"; ctx.fillRect(-rx * 0.7, my + ry * 0.4 - ry, rx * 1.4, ry * 0.3); }
    ctx.strokeStyle = "#a4414d"; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(0, my + ry * 0.4, rx, ry, 0, 0, TAU); ctx.stroke();
  } else {
    ctx.strokeStyle = "#8a3a46"; ctx.lineWidth = R * 0.06; ctx.lineCap = "round"; ctx.beginPath();
    const c = happy ? R * 0.16 : sad ? -R * 0.1 : R * 0.03;
    ctx.moveTo(-R * 0.22, my); ctx.quadraticCurveTo(0, my + c * 1.6, R * 0.22, my); ctx.stroke();
  }

  // front hair / scarf
  ctx.fillStyle = ch.hair;
  if (style === "scarf") {
    ctx.fillStyle = ch.scarf; ctx.beginPath(); ctx.ellipse(0, hy + R * 0.05, R * 1.24, R * 1.3, 0, 0, TAU); ctx.ellipse(0, hy + R * 0.14, R * 0.86, R * 0.97, 0, 0, TAU); ctx.fill("evenodd");
    ctx.strokeStyle = rgba("#ffffff", 0.25); ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(0, hy - R * 0.1, R * 1.1, Math.PI * 1.15, Math.PI * 1.55); ctx.stroke();
  } else {
    ctx.save(); ctx.beginPath(); ctx.arc(0, hy - R * 0.06, R * 1.07, 0, TAU); ctx.clip();
    ctx.beginPath(); ctx.moveTo(-R * 1.3, hy - R * 1.3); ctx.lineTo(R * 1.3, hy - R * 1.3); ctx.lineTo(R * 1.3, hy - R * 0.3);
    ctx.bezierCurveTo(R * 0.7, hy - R * 0.62, R * 0.35, hy - R * 0.15, 0, hy - R * 0.52);
    ctx.bezierCurveTo(-R * 0.35, hy - R * 0.2, -R * 0.75, hy - R * 0.66, -R * 1.3, hy - R * 0.3); ctx.closePath(); ctx.fill(); ctx.restore();
    if (style === "tuft") { ctx.beginPath(); ctx.arc(0, hy - R * 1.08, R * 0.17, 0, TAU); ctx.fill(); }
    if (style === "braids") { [-1, 1].forEach(sd => { limb(ctx, sd * R * 1.0, hy + R * 0.25, sd * R * 1.08, hy + R * 1.7, R * 0.3, ch.hair); ctx.fillStyle = ch.outfit; ctx.beginPath(); ctx.arc(sd * R * 1.08, hy + R * 1.72, R * 0.14, 0, TAU); ctx.fill(); ctx.fillStyle = ch.hair; }); }
  }
  ctx.restore();
  ctx.restore();
  return (T.th + T.lh + R * 2 + 30) * k;   // pixel height, for placing emoji above the head
}

// ----------------------------------------------------------------- backgrounds
function cloud(ctx, x, y, s, a = 0.9) { ctx.fillStyle = `rgba(255,255,255,${a})`; [[0, 0, 1], [0.7, 0.15, 0.75], [-0.7, 0.18, 0.7], [0.2, -0.3, 0.7]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.arc(x + dx * s, y + dy * s, r * s * 0.6, 0, TAU); ctx.fill(); }); }
function windowBox(ctx, x, y, w, h, t, sky = ["#8ec5ff", "#dff1ff"]) {
  const g = ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, sky[0]); g.addColorStop(1, sky[1]);
  ctx.save(); rrect(ctx, x, y, w, h, 14); ctx.clip(); ctx.fillStyle = g; ctx.fillRect(x, y, w, h); cloud(ctx, x + ((t * 14) % (w + 200)) - 100, y + h * 0.35, h * 0.2); ctx.restore();
  ctx.lineWidth = 12; ctx.strokeStyle = "#fff"; rrect(ctx, x, y, w, h, 14); ctx.stroke(); ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.moveTo(x, y + h / 2); ctx.lineTo(x + w, y + h / 2); ctx.stroke();
}
function plant(ctx, x, y, s) { ctx.fillStyle = "#c2693f"; ctx.beginPath(); ctx.moveTo(x - s * 0.5, y - s * 0.8); ctx.lineTo(x + s * 0.5, y - s * 0.8); ctx.lineTo(x + s * 0.38, y); ctx.lineTo(x - s * 0.38, y); ctx.closePath(); ctx.fill(); ctx.fillStyle = "#2f9e5b"; [[-0.35, -1.2, 0.5], [0.3, -1.3, 0.55], [0, -1.6, 0.55]].forEach(([dx, dy, r]) => { ctx.beginPath(); ctx.ellipse(x + dx * s, y + dy * s, r * s * 0.5, r * s * 0.9, dx, 0, TAU); ctx.fill(); }); }

function drawBackground(ctx, setting, t, W, H) {
  const gy = H * 0.8;
  if (setting === "street") {
    const g = ctx.createLinearGradient(0, 0, 0, gy); g.addColorStop(0, "#7fbcff"); g.addColorStop(1, "#e3f3ff"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    cloud(ctx, ((t * 18) % (W + 300)) - 150, H * 0.12, 90); cloud(ctx, ((t * 11 + 500) % (W + 300)) - 150, H * 0.2, 70);
    const r = rng(7); let x = -20; const cols = ["#9fb3d9", "#b7a6d9", "#8fc5c1", "#d9b3a6", "#a6b8d9"];
    while (x < W) { const w = 150 + r() * 130, h = H * (0.2 + r() * 0.3); ctx.fillStyle = cols[Math.floor(r() * cols.length)]; ctx.fillRect(x, gy - h, w, h); ctx.fillStyle = "rgba(255,246,190,.85)"; for (let yy = gy - h + 30; yy < gy - 40; yy += 60) for (let xx = x + 22; xx < x + w - 30; xx += 48) if (r() > 0.35) ctx.fillRect(xx, yy, 24, 32); x += w + 6; }
    ctx.fillStyle = "#b9bfca"; ctx.fillRect(0, gy, W, H * 0.04); ctx.fillStyle = "#59606e"; ctx.fillRect(0, gy + H * 0.04, W, H);
    ctx.fillStyle = "#f7d44a"; for (let xx = -((t * 120) % 200); xx < W; xx += 200) ctx.fillRect(xx, H * 0.93, 100, 10);
  } else if (setting === "park") {
    const g = ctx.createLinearGradient(0, 0, 0, gy); g.addColorStop(0, "#74c0ff"); g.addColorStop(1, "#e2f6ff"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#ffe27a"; ctx.beginPath(); ctx.arc(W * 0.84, H * 0.12, 70, 0, TAU); ctx.fill(); ctx.fillStyle = "rgba(255,226,122,.3)"; ctx.beginPath(); ctx.arc(W * 0.84, H * 0.12, 110 + Math.sin(t * 2) * 8, 0, TAU); ctx.fill();
    cloud(ctx, ((t * 16) % (W + 300)) - 150, H * 0.14, 90);
    ctx.fillStyle = "#7fcf86"; ctx.beginPath(); ctx.ellipse(W * 0.25, gy, W * 0.6, H * 0.14, 0, Math.PI, TAU); ctx.fill(); ctx.fillStyle = "#63bb73"; ctx.beginPath(); ctx.ellipse(W * 0.8, gy, W * 0.6, H * 0.11, 0, Math.PI, TAU); ctx.fill();
    [[0.1, 0.9], [0.9, 1.1], [0.55, 0.7]].forEach(([fx, s], i) => { const x = W * fx, sway = Math.sin(t * 1.2 + i) * 6; ctx.fillStyle = "#7a4e2d"; ctx.fillRect(x - 16 * s, gy - 190 * s, 32 * s, 190 * s); ctx.fillStyle = i % 2 ? "#3f9e5b" : "#2f8f4e"; [[0, -250], [-70, -200], [70, -200]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(x + dx * s + sway, gy + dy * s, 85 * s, 0, TAU); ctx.fill(); }); });
    ctx.fillStyle = "#5eb36d"; ctx.fillRect(0, gy, W, H); ctx.fillStyle = "#e7d3a6"; ctx.beginPath(); ctx.moveTo(W * 0.3, H); ctx.lineTo(W * 0.4, gy); ctx.lineTo(W * 0.62, gy); ctx.lineTo(W * 0.78, H); ctx.closePath(); ctx.fill();
  } else if (setting === "cafe") {
    const g = ctx.createLinearGradient(0, 0, 0, gy); g.addColorStop(0, "#8a5a40"); g.addColorStop(1, "#6e4430"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    windowBox(ctx, W * 0.1, H * 0.14, W * 0.38, H * 0.22, t, ["#ffd9a0", "#fff1d6"]);
    [0.62, 0.78, 0.9].forEach((fx, i) => { const x = W * fx, len = H * (0.09 + i * 0.02); ctx.strokeStyle = "#3b2a20"; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, len); ctx.stroke(); const gl = ctx.createRadialGradient(x, len, 4, x, len, 120); gl.addColorStop(0, "rgba(255,214,130,.75)"); gl.addColorStop(1, "rgba(255,214,130,0)"); ctx.fillStyle = gl; ctx.fillRect(x - 120, len - 120, 240, 240); ctx.fillStyle = "#ffcf75"; ctx.beginPath(); ctx.arc(x, len, 22, 0, TAU); ctx.fill(); });
    ctx.fillStyle = "#4a2f22"; ctx.fillRect(0, gy, W, H); ctx.fillStyle = "#a9714d"; ctx.fillRect(0, gy - 30, W, 34); ctx.fillStyle = "#fff"; [0.2, 0.55].forEach(fx => { ctx.fillRect(W * fx, gy - 70, 40, 40); }); plant(ctx, W * 0.92, gy - 30, 90);
  } else if (setting === "office") {
    const g = ctx.createLinearGradient(0, 0, 0, gy); g.addColorStop(0, "#e9eef7"); g.addColorStop(1, "#d5deee"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    windowBox(ctx, W * 0.08, H * 0.1, W * 0.5, H * 0.26, t, ["#9ccaff", "#e8f4ff"]);
    ctx.fillStyle = "#fff"; rrect(ctx, W * 0.66, H * 0.12, W * 0.26, H * 0.16, 12); ctx.fill(); ctx.strokeStyle = "#b8c2d6"; ctx.lineWidth = 6; ctx.stroke(); ctx.strokeStyle = "#7c5cff"; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(W * 0.7, H * 0.2); ctx.lineTo(W * 0.76, H * 0.16); ctx.lineTo(W * 0.82, H * 0.22); ctx.lineTo(W * 0.88, H * 0.15); ctx.stroke();
    ctx.fillStyle = "#8d9bb5"; ctx.fillRect(0, gy, W, H); ctx.fillStyle = "#b08b60"; ctx.fillRect(0, gy - 36, W * 0.34, 40); plant(ctx, W * 0.94, gy, 100);
  } else if (setting === "mall") {
    const g = ctx.createLinearGradient(0, 0, 0, gy); g.addColorStop(0, "#fdf3ff"); g.addColorStop(1, "#f1e6ff"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const cols = ["#ff7aa8", "#7ab8ff", "#ffd36b", "#7be0b4"];
    for (let i = 0; i < 4; i++) { const x = (i * W) / 3.4 - 30; ctx.fillStyle = cols[i]; rrect(ctx, x, H * 0.22, W * 0.26, H * 0.4, 18); ctx.fill(); ctx.fillStyle = "rgba(255,255,255,.85)"; rrect(ctx, x + 16, H * 0.25, W * 0.26 - 32, H * 0.06, 10); ctx.fill(); ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.fillRect(x + 20, H * 0.34, W * 0.26 - 40, H * 0.2); }
    ctx.fillStyle = "#ece3f7"; ctx.fillRect(0, gy, W, H); ctx.strokeStyle = "rgba(160,140,200,.35)"; ctx.lineWidth = 3; for (let x = 0; x < W; x += 120) { ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x - 60, H); ctx.stroke(); }
  } else { // room
    const g = ctx.createLinearGradient(0, 0, 0, gy); g.addColorStop(0, "#f7e8d6"); g.addColorStop(1, "#ecd2b6"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    windowBox(ctx, W * 0.1, H * 0.1, W * 0.4, H * 0.24, t);
    ctx.fillStyle = "#d96a7a"; ctx.fillRect(W * 0.06, H * 0.08, W * 0.06, H * 0.3); ctx.fillRect(W * 0.48, H * 0.08, W * 0.06, H * 0.3);
    [[0.64, 0.12, 0.14, 0.1, "#9bb7f5"], [0.82, 0.16, 0.1, 0.13, "#f5b79b"]].forEach(([fx, fy, fw, fh, c]) => { ctx.fillStyle = "#fff"; rrect(ctx, W * fx, H * fy, W * fw, H * fh, 8); ctx.fill(); ctx.fillStyle = c; ctx.fillRect(W * fx + 10, H * fy + 10, W * fw - 20, H * fh - 20); });
    ctx.fillStyle = "#b98a5e"; ctx.fillRect(0, gy, W, H); ctx.strokeStyle = "rgba(255,255,255,.18)"; ctx.lineWidth = 3; for (let x = 0; x < W; x += 140) { ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x - 40, H); ctx.stroke(); }
    ctx.fillStyle = "#a07044"; ctx.fillRect(0, gy - 10, W, 14); plant(ctx, W * 0.93, gy - 4, 110);
  }
}

// --------------------------------------------------------------- app showcase
function drawPhone(ctx, cx, cy, h, t, name, brand, p) {
  const w = h * 0.52;
  ctx.save(); ctx.translate(cx, cy + Math.sin(t * 2) * 8); ctx.scale(p, p); ctx.rotate(Math.sin(t * 1.4) * 0.03);
  ctx.fillStyle = "rgba(0,0,0,.22)"; ctx.beginPath(); ctx.ellipse(0, h * 0.54, w * 0.5, 16, 0, 0, TAU); ctx.fill();
  ctx.fillStyle = "#12172a"; rrect(ctx, -w / 2, -h / 2, w, h, w * 0.14); ctx.fill();
  const sg = ctx.createLinearGradient(0, -h / 2, 0, h / 2); sg.addColorStop(0, shade(brand, -0.15)); sg.addColorStop(1, "#0d1022");
  ctx.fillStyle = sg; rrect(ctx, -w / 2 + 10, -h / 2 + 10, w - 20, h - 20, w * 0.11); ctx.fill();
  ctx.fillStyle = "#12172a"; rrect(ctx, -w * 0.14, -h / 2 + 14, w * 0.28, 14, 7); ctx.fill();
  if (name) { let fs = w * 0.17; setFont(ctx, fs, 900); while (ctx.measureText(name).width > w * 0.78 && fs > 12) { fs *= 0.92; setFont(ctx, fs, 900); } ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.direction = "ltr"; ctx.fillText(name, 0, -h / 2 + h * 0.085); }
  const cols = ["#ff6b9a", "#6bb6ff", "#ffd166", "#7be0b4", "#b388ff", "#ff9f6b"];
  for (let i = 0; i < 6; i++) {
    const cxn = (i % 2 ? 1 : -1) * w * 0.21, cyn = -h * 0.28 + Math.floor(i / 2) * h * 0.2 + Math.sin(t * 2.2 + i) * 4, tw = w * 0.38, th = h * 0.17;
    const g = ctx.createLinearGradient(cxn - tw / 2, cyn - th / 2, cxn + tw / 2, cyn + th / 2); g.addColorStop(0, cols[i]); g.addColorStop(1, shade(cols[i], -0.3));
    ctx.fillStyle = g; rrect(ctx, cxn - tw / 2, cyn - th / 2, tw, th, 12); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.9)"; ctx.beginPath(); ctx.moveTo(cxn - 9, cyn - 12); ctx.lineTo(cxn + 13, cyn); ctx.lineTo(cxn - 9, cyn + 12); ctx.closePath(); ctx.fill();
  }
  const pulse = 1 + Math.sin(t * 5) * 0.04, by = h * 0.4;
  ctx.save(); ctx.translate(0, by); ctx.scale(pulse, pulse);
  const bg = ctx.createLinearGradient(-w * 0.35, 0, w * 0.35, 0); bg.addColorStop(0, "#7c5cff"); bg.addColorStop(1, "#df58ff");
  ctx.fillStyle = bg; rrect(ctx, -w * 0.36, -h * 0.045, w * 0.72, h * 0.09, h * 0.045); ctx.fill();
  ctx.strokeStyle = "#fff"; ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.beginPath(); ctx.moveTo(0, -h * 0.02); ctx.lineTo(0, h * 0.02); ctx.moveTo(-h * 0.017, h * 0.004); ctx.lineTo(0, h * 0.022); ctx.lineTo(h * 0.017, h * 0.004); ctx.stroke();
  ctx.restore();
  ctx.restore();
  for (let i = 0; i < 6; i++) { const side = i % 2 ? 1 : -1; ctx.save(); ctx.globalAlpha = p * (0.55 + 0.4 * Math.sin(t * 3 + i)); ctx.font = `${Math.round(h * 0.075)}px ${EMOJI_FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(["🎬", "🍿", "⭐", "🎥", "✨", "💜"][i], cx + side * h * (0.36 + 0.03 * Math.sin(t * 2 + i)), cy + (Math.floor(i / 2) - 1) * h * 0.2 + Math.sin(t * 1.5 + i) * 10); ctx.restore(); }
}

// -------------------------------------------------------------------- renderer
export function createStoryRenderer(cfg) {
  const { story, tl, envs, W, H, brandColor = "#7c5cff", hijab = true, rtl = true } = cfg;
  const cs = Math.min(W / 1080, H / 1920) * 1.75;
  const u = Math.min(W, H) / 1080;
  const chars = new Map(story.characters.map(c => [c.id, c]));
  const groundY = H * (W > H ? 0.88 : 0.8);
  const scenes = tl.scenes.map((sc, si) => {
    const ids = sc.chars, n = ids.length;
    const lines = tl.lines.map((l, i) => ({ ...l, idx: i })).filter(l => l.scene === si);
    const spread = n <= 1 ? [0.5] : n === 2 ? [0.3, 0.7] : n === 3 ? [0.2, 0.5, 0.8] : [0.14, 0.38, 0.62, 0.86];
    const slots = ids.map((id, i) => {
      const first = lines.find(l => l.who === id);
      return { id, x: W * (W > H ? 0.2 + spread[i] * 0.6 : spread[i]), enterAt: Math.max(sc.start + 100, (first ? first.start : sc.start) - 950), scale: n >= 3 ? 0.82 : 1 };
    });
    const wins = [];
    lines.filter(l => l.show === "app").forEach(l => { const last = wins[wins.length - 1]; if (last && l.start - last.end < 1100) last.end = l.end + 700; else wins.push({ start: l.start - 150, end: l.end + 700 }); });
    return { ...sc, si, lines, slots, wins };
  });
  const brand = isHex(brandColor) ? brandColor : "#7c5cff";
  // Real 3D (Three.js / WebGL). If WebGL is unavailable the old canvas engine below is used instead.
  const cine2d = !!cfg.cine2d;
  const camS = { x: W / 2, y: H / 2, z: 1, last: -1, si: -1 };
  // cinematic 2D camera: wide / two-shot / medium / close-up per line, damped moves, slow push-in, never shows the edges
  function cineCam(sc, cur, spk, ms) {
    const n = sc.slots.length, idx = cur ? sc.lines.indexOf(cur) : 0, t = ms / 1000;
    let kind = "wide";
    if (cur && spk && ms - sc.start > 1400 && sc.end - ms > 700) { const kinds = n === 1 ? ["medium", "close", "medium", "close"] : ["two", "medium", "two", "close", "medium"]; kind = ((cur.emotion === "excited" || cur.emotion === "surprised") && idx % 2 === 0) ? "close" : kinds[idx % kinds.length]; }
    const other = spk ? sc.slots.find(s => s !== spk) : null;
    let tz = 1, tx = W / 2, ty = H / 2;
    if (kind === "two" && other) { tz = 1.12; tx = lerp(spk.x, other.x, 0.45); ty = H * 0.54; }
    else if (kind === "medium" && spk) { tz = 1.38; tx = spk.x; ty = groundY - H * 0.3; }
    else if (kind === "close" && spk) { tz = 1.7; tx = spk.x; ty = groundY - H * 0.4; }
    else { tz = 1.02 + 0.03 * Math.sin(t * 0.3); }
    if (cur) tz *= 1 + 0.05 * clamp((ms - cur.start) / 3000);
    tx += Math.sin(t * 0.5) * W * 0.004;
    const snap = camS.si !== sc.si || ms < camS.last - 50 || camS.last < 0, dt = snap ? 1 : clamp((ms - camS.last) / 1000, 0, 0.1), k = snap ? 1 : 1 - Math.exp(-dt * 3);
    camS.z += (tz - camS.z) * k; camS.x += (tx - camS.x) * k; camS.y += (ty - camS.y) * k; camS.last = ms; camS.si = sc.si;
    const hw = W / (2 * camS.z), hh = H / (2 * camS.z);
    return { z: camS.z, x: clamp(camS.x, hw, W - hw), y: clamp(camS.y, hh, H - hh) };
  }
  let gl3 = null;
  if (cfg.use3d !== false) {
    try { gl3 = createThreeStage({ story, tl, W, H, hijab, mood: cfg.mood || "auto", camera: cfg.camera || "auto", quality: cfg.quality || "hd", sample: (i, t) => ({ amp: ampAt(envs[i], t), vis: visAt(envs[i], t) }) }); }
    catch (e) { console.warn("Three.js stage failed, using 2D engine:", e); gl3 = null; }
  }
  const drawS = (ctx, sc, ms) => {
    if (gl3) { try { return drawScene3(ctx, sc, ms); } catch (e) { console.warn("3D frame failed, switching to 2D engine:", e); try { gl3.dispose(); } catch (_) {} gl3 = null; } }
    return drawScene(ctx, sc, ms);
  };

  function drawScene(ctx, sc, ms) {
    const t = ms / 1000;
    const cur = sc.lines.find(l => ms >= l.start && ms < l.end);
    const spkSlot = cur ? sc.slots.find(s => s.id === cur.who) : null;
    ctx.save();
    // gentle push toward the speaker
    const ramp = cur ? easeInOut(Math.min((ms - cur.start) / 500, (cur.end - ms) / 300 + 0.001, 1)) : 0;
    const z = 1 + 0.05 * ramp, ox = lerp(W / 2, spkSlot ? spkSlot.x : W / 2, 0.6 * ramp);
    if (cine2d) { const c = cineCam(sc, cur, spkSlot, ms); ctx.translate(W / 2, H / 2); ctx.scale(c.z, c.z); ctx.translate(-c.x, -c.y); } else { ctx.translate(ox, H * 0.62); ctx.scale(z, z); ctx.translate(-ox, -H * 0.62); }
    drawBackground(ctx, sc.setting, t, W, H);

    // app showcase
    const win = sc.wins.find(w => ms >= w.start && ms <= w.end);
    if (win) { const p = easeBack((ms - win.start) / 600) * clamp((win.end - ms) / 400); if (p > 0.01) drawPhone(ctx, W / 2, H * (W > H ? 0.36 : 0.27), H * (W > H ? 0.52 : 0.34), t, story.appName, brand, p); }

    // characters (back to front by x so overlaps look natural)
    const heights = {};
    sc.slots.forEach(slot => {
      if (ms < slot.enterAt) return;
      const ch = chars.get(slot.id); if (!ch) return;
      const e = clamp((ms - slot.enterAt) / 800), x = lerp(slot.x < W / 2 ? -W * 0.18 : W * 1.18, slot.x, easeOut(e));
      const speaking = !!cur && cur.who === slot.id;
      const amp = speaking ? ampAt(envs[cur.idx], (ms - cur.start) / 1000) : 0;
      const lastLine = [...sc.lines].reverse().find(l => l.who === slot.id && l.start <= ms);
      const other = spkSlot && !speaking ? spkSlot : sc.slots.find(s => s.id !== slot.id);
      const look = other ? Math.sign(other.x - slot.x) * (rtl ? 1 : 1) : 0;
      heights[slot.id] = drawCharacter(ctx, ch, {
        x, y: groundY, cs: cs * slot.scale, t, walk: e < 1, speaking, amp, hijab, look,
        emotion: lastLine ? lastLine.emotion : "neutral", gestureSide: other && other.x < slot.x ? -1 : 1,
        pointUp: speaking && cur.show === "app" && amp > 0.1 && Math.sin(t * 2) > 0.8
      });
    });

    // emotion emoji above the speaker
    if (cur && spkSlot && heights[cur.who] && EMO_EMOJI[cur.emotion]) {
      const lt = (ms - cur.start) / 1000;
      if (lt < 1.6) { ctx.save(); ctx.globalAlpha = clamp(lt / 0.2) * clamp((1.6 - lt) / 0.4); ctx.font = `${Math.round(110 * u)}px ${EMOJI_FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.translate(spkSlot.x + 70 * u, groundY - heights[cur.who] * 0.98 - lt * 30 * u); ctx.rotate(Math.sin(lt * 6) * 0.1); ctx.fillText(EMO_EMOJI[cur.emotion], 0, 0); ctx.restore(); }
    }
    ctx.restore();
  }

  function drawScene3(ctx, sc, ms) {
    const t = ms / 1000;
    gl3.draw(ctx, sc.si, ms);
    const cur = sc.lines.find(l => ms >= l.start && ms < l.end);
    const win = sc.wins.find(w => ms >= w.start && ms <= w.end);
    if (win) { const p = easeBack((ms - win.start) / 600) * clamp((win.end - ms) / 400); if (p > 0.01) drawPhone(ctx, W / 2, H * (W > H ? 0.34 : 0.25), H * (W > H ? 0.5 : 0.32), t, story.appName, brand, p); }
    if (cur && EMO_EMOJI[cur.emotion]) {
      const hd = gl3.heads.get(cur.who), lt = (ms - cur.start) / 1000;
      if (hd && lt < 1.6) { ctx.save(); ctx.globalAlpha = clamp(lt / 0.2) * clamp((1.6 - lt) / 0.4); ctx.font = `${Math.round(100 * u)}px ${EMOJI_FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.translate(clamp(hd.x + 60 * u, 80 * u, W - 80 * u), Math.max(90 * u, hd.y - lt * 30 * u)); ctx.rotate(Math.sin(lt * 6) * 0.1); ctx.fillText(EMO_EMOJI[cur.emotion], 0, 0); ctx.restore(); }
    }
  }

  function drawEnd(ctx, ms) {
    const t = (ms - tl.endCard.start) / 1000, a = easeOut(t / 0.6);
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, shade(brand, -0.1)); g.addColorStop(1, "#0b0d1c"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    const r = rng(5);
    for (let i = 0; i < 14; i++) { const x = r() * W, y0 = r(), sp = 0.04 + r() * 0.05; ctx.save(); ctx.globalAlpha = 0.25; ctx.font = `${Math.round((50 + r() * 60) * u)}px ${EMOJI_FONT}`; ctx.textAlign = "center"; ctx.fillText(["🎬", "🍿", "⭐", "🎥", "✨", "💜"][i % 6], x + Math.sin(t + i) * 20, H * (1.1 - ((y0 + t * sp) % 1) * 1.2)); ctx.restore(); }
    const name = story.appName || story.title || "";
    ctx.save(); ctx.globalAlpha = a; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const cx = W / 2, cy = H * (W > H ? 0.38 : 0.36), s = easeBack(t / 0.7);
    ctx.translate(cx, cy); ctx.scale(Math.max(0.001, s), Math.max(0.001, s));
    ctx.font = `${Math.round(190 * u)}px ${EMOJI_FONT}`; ctx.fillText("🎬", 0, -140 * u);
    if (name) { let fs = 150 * u; setFont(ctx, fs, 900); while (ctx.measureText(name).width > W * 0.84 && fs > 40) { fs *= 0.93; setFont(ctx, fs, 900); } ctx.direction = "ltr"; ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillText(name, 0, 90 * u + 6); ctx.fillStyle = "#fff"; ctx.fillText(name, 0, 90 * u); }
    ctx.restore();
    if (story.cta) {
      const p = easeBack((t - 0.8) / 0.6);
      if (p > 0) {
        const bw = Math.min(W * 0.82, 780 * u), bh = 150 * u, by = H * (W > H ? 0.66 : 0.58), pulse = 1 + Math.sin(t * 4.2) * 0.035;
        ctx.save(); ctx.translate(W / 2, by + bh / 2); ctx.scale(p * pulse, p * pulse);
        const bg = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0); bg.addColorStop(0, "#7c5cff"); bg.addColorStop(1, "#df58ff");
        rrect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2); ctx.fillStyle = bg; ctx.fill(); ctx.lineWidth = 5; ctx.strokeStyle = "rgba(255,255,255,.6)"; ctx.stroke();
        let fs = 58 * u; setFont(ctx, fs, 900); while (ctx.measureText(story.cta).width > bw - 70 && fs > 24) { fs *= 0.93; setFont(ctx, fs, 900); }
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.direction = rtl ? "rtl" : "ltr"; ctx.fillText(story.cta, 0, 4);
        ctx.restore();
        ctx.save(); ctx.globalAlpha = clamp((t - 1.2) / 0.4); ctx.font = `${Math.round(96 * u)}px ${EMOJI_FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("👆", W / 2 + bw * 0.22, by + bh + 80 * u - Math.abs(Math.sin(t * 3.2)) * 26 * u); ctx.restore();
      }
    }
  }

  function sceneIndexAt(ms) { for (let i = scenes.length - 1; i >= 0; i--) if (ms >= scenes[i].start) return i; return 0; }

  function drawBase(ctx, ms) {
    if (ms >= tl.endCard.start - 450) {
      if (ms < tl.endCard.start) { drawS(ctx, scenes[scenes.length - 1], ms); }
      else { drawEnd(ctx, ms); return; }
      // cross-fade into the end card
      const f = clamp((ms - (tl.endCard.start - 450)) / 450); ctx.fillStyle = rgba("#0b0d1c", f); ctx.fillRect(0, 0, W, H); return;
    }
    const si = sceneIndexAt(ms), sc = scenes[si];
    if (si > 0 && ms - sc.start < 450) {
      drawS(ctx, scenes[si - 1], ms);
      ctx.save(); ctx.globalAlpha = easeInOut((ms - sc.start) / 450); drawS(ctx, sc, ms); ctx.restore();
    } else drawS(ctx, sc, ms);
  }
  // ---- volumetric characters: draw to an offscreen layer, light it (key light left, cool fill right, rim), turn slightly, mirror on the floor
  let ocv = null;
  function draw3D(ctx, ch, st, yy0, slot) {
    const cw = ctx.canvas.width, chh = ctx.canvas.height, kx = cw / W, ky = chh / H;
    if (!ocv || ocv.width !== cw || ocv.height !== chh) { ocv = document.createElement("canvas"); ocv.width = cw; ocv.height = chh; }
    const o = ocv.getContext("2d"); o.setTransform(1, 0, 0, 1, 0, 0); o.clearRect(0, 0, cw, chh); o.setTransform(kx, 0, 0, ky, 0, 0);
    const hgt = drawCharacter(o, ch, st);
    const hw = 300 * st.cs, bx = Math.max(0, st.x - hw), bw = Math.min(W, st.x + hw) - bx, by = Math.max(0, yy0 - 560 * st.cs), bh = Math.min(H, yy0 + 40 * u) - by;
    if (bw > 4 && bh > 4) {
      o.globalCompositeOperation = "source-atop";
      const gx = o.createLinearGradient(st.x - hw * 0.5, 0, st.x + hw * 0.5, 0);
      gx.addColorStop(0, "rgba(255,244,214,.30)"); gx.addColorStop(0.5, "rgba(255,255,255,0)"); gx.addColorStop(1, "rgba(14,10,60,.45)");
      o.fillStyle = gx; o.fillRect(bx, by, bw, bh);
      const gy = o.createLinearGradient(0, by, 0, yy0); gy.addColorStop(0, "rgba(255,255,255,.06)"); gy.addColorStop(1, "rgba(10,8,40,.22)");
      o.fillStyle = gy; o.fillRect(bx, by, bw, bh);
      o.globalCompositeOperation = "source-over";
      const turn = Math.sin(st.t * 0.5 + ch.ph) * 0.035, sxs = 1 - Math.abs(turn) * 1.2;
      const src = [bx * kx, by * ky, bw * kx, bh * ky];
      ctx.save(); ctx.translate(st.x, yy0); ctx.transform(sxs, turn, 0, 1, 0, 0); ctx.translate(-st.x, -yy0);
      ctx.drawImage(ocv, ...src, bx, by, bw, bh); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(0, yy0 + 2, W, H); ctx.clip(); ctx.translate(0, 2 * yy0); ctx.scale(1, -1); ctx.globalAlpha = 0.14;
      ctx.drawImage(ocv, ...src, bx, by, bw, bh); ctx.restore();
    }
    return hgt;
  }
  // ---- pseudo-3D: perspective floor, light pool, reflections
  function floor3d(ctx, t) {
    const hy = groundY - 26 * u, ey = H * 1.25;
    const g = ctx.createLinearGradient(0, hy, 0, H); g.addColorStop(0, "rgba(18,20,44,0)"); g.addColorStop(0.15, "rgba(22,24,52,.5)"); g.addColorStop(1, "rgba(8,9,22,.88)");
    ctx.fillStyle = g; ctx.fillRect(-W * 0.3, hy, W * 1.6, ey - hy);
    ctx.lineWidth = 2 * u; ctx.strokeStyle = "rgba(160,140,255,.15)";
    for (let i = -16; i <= 16; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * W * 0.03, hy); ctx.lineTo(W / 2 + i * W * 0.17, ey); ctx.stroke(); }
    for (let k = 0; k < 10; k++) { const p = (k + ((t * 0.3) % 1)) / 10, y = hy + Math.pow(p, 2.2) * (ey - hy); ctx.globalAlpha = 0.06 + p * 0.22; ctx.beginPath(); ctx.moveTo(-W * 0.3, y); ctx.lineTo(W * 1.3, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  function spot(ctx, x, y, k, t) {
    ctx.save(); ctx.translate(x, y); ctx.scale(1, 0.26); ctx.globalCompositeOperation = "screen";
    const r = 260 * k * (1 + 0.04 * Math.sin(t * 3)), g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, "rgba(190,170,255,.42)"); g.addColorStop(1, "rgba(190,170,255,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill(); ctx.restore();
  }
  // ---- cinematic layer: light rays, dust, grade, vignette, scene title, speaker name tag
  const SET_LABEL = { room: "خانه", street: "خیابان", park: "پارک", cafe: "کافه", office: "دفتر", mall: "مرکز خرید" };
  const dust = Array.from({ length: 38 }, (_, i) => { const r = rng(i * 97 + 3); return { x: r(), y: r(), s: 2 + r() * 5, v: 0.015 + r() * 0.03, p: r() * TAU }; });
  function pill(ctx, cx, cy, text, fs, a, c1 = brand, c2 = "#df58ff") {
    setFont(ctx, fs, 800); ctx.direction = rtl ? "rtl" : "ltr";
    const w = ctx.measureText(text).width + fs * 1.6, h = fs * 2;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(cx, cy + (1 - a) * fs);
    const g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0); g.addColorStop(0, c1); g.addColorStop(1, c2);
    rrect(ctx, -w / 2, -h / 2, w, h, h / 2); ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.stroke();
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, 0, fs * 0.06); ctx.restore();
  }
  const vigC = {};
  function overlay(ctx, ms) {
    const t = ms / 1000, end = ms >= tl.endCard.start;
    ctx.save();
    if (!end && !gl3) {
      ctx.globalCompositeOperation = "screen";
      const g = ctx.createLinearGradient(0, 0, W * 0.7, H * 0.6); g.addColorStop(0, "rgba(255,236,190,.20)"); g.addColorStop(1, "rgba(255,236,190,0)"); ctx.fillStyle = g;
      for (let i = 0; i < 3; i++) { const sh = Math.sin(t * 0.5 + i * 2) * 0.04; ctx.beginPath(); ctx.moveTo(W * (0.05 + i * 0.16 + sh), 0); ctx.lineTo(W * (0.2 + i * 0.16 + sh), 0); ctx.lineTo(W * (0.62 + i * 0.16 + sh), H * 0.8); ctx.lineTo(W * (0.38 + i * 0.16 + sh), H * 0.8); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = "rgba(255,244,214,.9)";
      dust.forEach(d => { const x = ((d.x + Math.sin(t * 0.4 + d.p) * 0.03) % 1 + 1) % 1 * W, y = (((d.y - t * d.v) % 1) + 1) % 1 * H; ctx.globalAlpha = 0.15 + 0.3 * Math.pow(Math.sin(t * 1.5 + d.p), 2); ctx.beginPath(); ctx.arc(x, y, d.s * u, 0, TAU); ctx.fill(); });
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
      const cg = ctx.createLinearGradient(0, 0, 0, H); cg.addColorStop(0, "rgba(255,170,90,.10)"); cg.addColorStop(1, "rgba(60,70,160,.16)"); ctx.fillStyle = cg; ctx.fillRect(0, 0, W, H);
    }
    const vk = end ? 1 : gl3 ? 2 : 3;
    if (!vigC[vk] || vigC[vk].width !== ctx.canvas.width) { const c = document.createElement("canvas"); c.width = ctx.canvas.width; c.height = ctx.canvas.height; const o = c.getContext("2d"); o.setTransform(c.width / W, 0, 0, c.height / H, 0, 0); const v = o.createRadialGradient(W / 2, H * 0.5, Math.min(W, H) * 0.35, W / 2, H * 0.5, Math.max(W, H) * 0.75); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, end ? "rgba(0,0,0,.35)" : gl3 ? "rgba(0,0,0,.32)" : "rgba(0,0,0,.5)"); o.fillStyle = v; o.fillRect(0, 0, W, H); vigC[vk] = c; }
    ctx.drawImage(vigC[vk], 0, 0, W, H);
    if (!end) {
      const sc = scenes[sceneIndexAt(ms)];
      const cur = sc.lines.find(l => ms >= l.start && ms < l.end), ch = cur && chars.get(cur.who), slot = cur && sc.slots.find(s => s.id === cur.who);
      const hd3 = gl3 && cur ? gl3.heads.get(cur.who) : null;
      if (ch && slot) pill(ctx, clamp(hd3 ? hd3.footX : slot.x, W * 0.18, W * 0.82), hd3 ? Math.min(H * 0.93, hd3.footY + 70 * u) : groundY + 78 * u, ch.name, 34 * u, clamp((ms - cur.start) / 250) * clamp((cur.end - ms) / 250 + 0.4), "#ffffff22", "#ffffff44");
    }
    ctx.restore();
  }
  function draw(ctx, ms) { drawBase(ctx, ms); overlay(ctx, ms); }
  return { draw, scenes, is3d: !!gl3, dispose() { try { gl3?.dispose(); } catch (_) {} gl3 = null; } };
}
