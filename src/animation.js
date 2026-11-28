// AD Maker AI — animation engine
// Builds a storyboard from the narration and renders animated motion-graphics
// scenes on a 2D canvas. Every scene is a pure function of time, so the same
// code works for live recording and for still-frame testing.

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutCubic = t => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = t => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
const easeOutBack = t => { t = clamp(t); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };

function mulberry32(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- colour utils
const isHex = v => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v.trim());
function hexToRgb(hex) {
  const h = String(hex || "#7c5cff").replace("#", "");
  const f = h.length === 3 ? h.split("").map(c => c + c).join("") : h.padEnd(6, "0");
  return [parseInt(f.slice(0, 2), 16) || 0, parseInt(f.slice(2, 4), 16) || 0, parseInt(f.slice(4, 6), 16) || 0];
}
const rgba = (hex, a) => { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0); else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}
function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x];
  const to = v => Math.round((v + m) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}
function mix(a, b, t) {
  const A = hexToRgb(a), B = hexToRgb(b);
  return "#" + A.map((v, i) => Math.round(lerp(v, B[i], t)).toString(16).padStart(2, "0")).join("");
}

export const ANIM_STYLES = {
  neon: { label: "نئون سینمایی" },
  aurora: { label: "شفق گرادیان" },
  clean: { label: "مینیمال روشن" },
  pop: { label: "رنگی و شاد" }
};

export function buildPalette(brandColor, style = "neon", aiPalette = null) {
  const base = isHex(brandColor) ? brandColor : "#7c5cff";
  const [h, s] = rgbToHsl(...hexToRgb(base));
  const ai = Array.isArray(aiPalette) ? aiPalette.filter(isHex) : [];
  const c0 = ai[0] || base;
  const c1 = ai[1] || hslToHex(h + 38, clamp(s, 0.55, 0.95), 0.58);
  const c2 = ai[2] || hslToHex(h + 190, clamp(s, 0.5, 0.9), 0.6);
  const themes = {
    neon: { dark: true, bg0: "#05060f", bg1: mix("#05060f", c0, 0.30), text: "#ffffff", muted: "#c9d1ff" },
    aurora: { dark: true, bg0: mix("#060a18", c0, 0.38), bg1: mix("#0a1024", c1, 0.5), text: "#ffffff", muted: "#d6dcff" },
    clean: { dark: false, bg0: "#f6f7fc", bg1: mix("#ffffff", c0, 0.2), text: "#10131f", muted: "#4a5068" },
    pop: { dark: false, bg0: c0, bg1: mix(c0, "#000000", 0.32), text: "#ffffff", muted: "#fff4" }
  };
  return { c: [c0, c1, c2], style, ...(themes[style] || themes.neon) };
}

// ------------------------------------------------------------ text utilities
const LATIN = { "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9", "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9" };
const toLatinDigits = s => String(s).replace(/[۰-۹٠-٩]/g, d => LATIN[d]);
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const toPersianDigits = s => String(s).replace(/\d/g, d => PERSIAN_DIGITS[+d]);
const STOP = new Set(["و", "که", "را", "با", "از", "در", "به", "برای", "تا", "یا", "هم", "the", "a", "an", "of", "and", "to", "for", "in", "with", "is", "are", "on", "at", "by", "or"]);

function setFont(ctx, px, weight = 800) {
  ctx.font = `${weight} ${Math.round(px)}px Vazirmatn, "Noto Naskh Arabic", "Segoe UI", system-ui, Arial, sans-serif`;
}

function layoutWords(ctx, text, maxW, spaceW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = []; let cur = []; let curW = 0;
  for (const w of words) {
    const ww = ctx.measureText(w).width;
    if (cur.length && curW + spaceW + ww > maxW) { lines.push({ words: cur, width: curW }); cur = []; curW = 0; }
    cur.push({ w, ww }); curW += (cur.length > 1 ? spaceW : 0) + ww;
  }
  if (cur.length) lines.push({ words: cur, width: curW });
  return lines;
}

// Kinetic text: words slide up one after another. Returns the block height.
function drawKinetic(ctx, S, text, cx, cy, maxW, size, color, accent, tSec, opt = {}) {
  const { rtl, u } = S;
  const maxLines = opt.maxLines || 3;
  let px = size;
  let lines;
  for (let i = 0; i < 9; i++) {
    setFont(ctx, px);
    lines = layoutWords(ctx, text, maxW, px * 0.28);
    if (lines.length <= maxLines || px <= 46 * u) break;
    px *= 0.9;
  }
  const lineH = px * 1.38;
  const blockH = lines.length * lineH;
  let top = cy - blockH / 2;
  const all = lines.flatMap(l => l.words);
  let accentIdx = -1, best = 0;
  if (accent) all.forEach((x, i) => { if (x.w.length > best) { best = x.w.length; accentIdx = i; } });
  ctx.textBaseline = "middle"; ctx.textAlign = "center"; ctx.direction = rtl ? "rtl" : "ltr";
  let n = 0;
  lines.forEach((ln, li) => {
    const y = top + li * lineH + lineH / 2;
    let x = rtl ? cx + ln.width / 2 : cx - ln.width / 2;
    ln.words.forEach(word => {
      const p = easeOutCubic((tSec - (opt.delay || 0) - n * 0.085) / 0.5);
      const cxw = rtl ? x - word.ww / 2 : x + word.ww / 2;
      if (p > 0) {
        ctx.save();
        ctx.globalAlpha *= p;
        ctx.translate(cxw, y + (1 - p) * 46 * u);
        const sc = 0.88 + 0.12 * p; ctx.scale(sc, sc);
        setFont(ctx, px);
        if (S.pal.dark) { ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.fillText(word.w, 0, 5 * u); }
        ctx.fillStyle = n === accentIdx ? accent : color;
        ctx.fillText(word.w, 0, 0);
        ctx.restore();
      }
      x += rtl ? -(word.ww + px * 0.28) : word.ww + px * 0.28;
      n++;
    });
  });
  return { h: blockH, top, bottom: top + blockH, lines: lines.length };
}

// ---------------------------------------------------------------- storyboard
const ICON_RULES = [
  [/(خرید|فروش|بازار|مارکیت|فروشگاه|shop|buy|sell|market|store|تجارت|تجارتی)/i, "🛒", "online shopping, marketplace, shopping bags"],
  [/(قیمت|تخفیف|ارزان|price|discount|cheap|sale|offer|پیشنهاد)/i, "🏷️", "price tags and special offers"],
  [/(موبایل|گوشی|اپلیکیشن|برنامه|اپ\b|phone|mobile|app\b|application)/i, "📱", "smartphone showing an app"],
  [/(سرعت|سریع|فوری|fast|speed|quick|instant)/i, "⚡", "speed, lightning, motion"],
  [/(امن|امنیت|اعتماد|safe|secure|trust|protect|محافظ)/i, "🛡️", "security shield, trust"],
  [/(کیفیت|بهترین|حرفه|quality|best|premium|professional)/i, "⭐", "premium quality, golden stars"],
  [/(ارتباط|تماس|پیام|واتس|contact|call|message|whatsapp|chat|تلفن)/i, "💬", "people communicating, chat bubbles"],
  [/(ماشین|خودرو|موتر|car\b|vehicle|auto|drive|رانند)/i, "🚗", "modern car on a road"],
  [/(خانه|ملک|آپارتمان|املاک|home|house|apartment|real estate|property)/i, "🏠", "modern house, real estate"],
  [/(غذا|رستوران|قهوه|کافه|food|restaurant|coffee|cafe|meal|نان)/i, "🍽️", "delicious food on a table"],
  [/(آموزش|درس|مکتب|دانشگاه|learn|course|school|education|study|کتاب|book)/i, "🎓", "education, students, books"],
  [/(سلامت|دکتر|طبی|درمان|health|doctor|medical|clinic|hospital|دوا|دارو)/i, "🩺", "healthcare, doctor, medicine"],
  [/(پول|پرداخت|بانک|وام|سرمایه|money|pay|bank|loan|invest|finance|درآمد)/i, "💳", "finance, payment, coins"],
  [/(سفر|هتل|هوټل|گردش|travel|trip|hotel|tour|flight|پرواز)/i, "✈️", "travel destination, airplane"],
  [/(لباس|پوشاک|زیبایی|آرایش|مد\b|fashion|beauty|salon|clothes|style)/i, "👗", "fashion and beauty"],
  [/(کار\b|شغل|استخدام|job|career|hire|work\b|business|کسب)/i, "💼", "business team at work"],
  [/(ساخت|ساختمان|تعمیر|ابزار|construction|build|repair|tools|maintenance)/i, "🛠️", "construction tools, repair"],
  [/(سایت|آنلاین|اینترنت|وب|website|web\b|online|internet|software|نرم‌افزار|دیجیتال|digital)/i, "🌐", "digital world, website, network"],
  [/(هدیه|ویژه|جشن|gift|special|party|celebrat|جایزه|prize)/i, "🎁", "gift box, celebration"],
  [/(رایگان|مجانی|free)/i, "🎉", "celebration confetti"],
  [/(خانواده|مردم|کاربر|مشتری|people|family|customer|user|community|جامعه)/i, "🤝", "happy people, community"],
  [/(رشد|افزایش|موفق|growth|increase|success|profit|سود)/i, "📈", "growth chart, success"]
];
const DEFAULT_ICONS = ["✨", "🚀", "💡", "🎯", "🌟", "🔥", "🤝", "📈"];
const LAYOUTS = ["hero", "split", "stat", "list", "quote", "orbit", "features", "cta"];
const MOTIONS = ["zoom", "pan", "float", "orbit"];
const TRANSITIONS = ["fade", "slide", "zoom", "wipe"];

function pickIcon(text, i) {
  for (const [re, icon, en] of ICON_RULES) if (re.test(text)) return { icon, en };
  return { icon: DEFAULT_ICONS[i % DEFAULT_ICONS.length], en: "" };
}
function makeHeadline(text, maxWords = 5) {
  const clause = String(text).split(/[،,؛;:.!?؟—–]/).map(s => s.trim()).filter(Boolean)[0] || String(text);
  const words = clause.split(/\s+/).filter(Boolean).slice(0, maxWords);
  while (words.length > 2 && STOP.has(words[words.length - 1].toLowerCase())) words.pop();
  return words.join(" ");
}
function makePoints(text) {
  const parts = String(text).split(/[،,؛;]| و | and /i).map(s => s.trim().replace(/[.!?؟]+$/, "")).filter(s => s.length >= 6 && s.length <= 60);
  return parts.slice(0, 3).map(s => s.split(/\s+/).slice(0, 7).join(" "));
}
function wordsOf(t) { return String(t).split(/\s+/).filter(Boolean); }

function splitAtMiddle(text) {
  const w = wordsOf(text);
  if (w.length < 8) return null;
  const mid = w.length / 2;
  let cut = -1, bestD = 1e9;
  w.forEach((x, i) => { if (i > 2 && i < w.length - 2 && /[،,؛;]$/.test(x) && Math.abs(i + 1 - mid) < bestD) { bestD = Math.abs(i + 1 - mid); cut = i + 1; } });
  if (cut < 0) cut = Math.round(mid);
  return [w.slice(0, cut).join(" "), w.slice(cut).join(" ")];
}

function segmentScript(script, wantScenes) {
  const clean = String(script || "").replace(/\s+/g, " ").trim();
  let chunks = clean.split(/(?<=[.!?؟؛。])\s+/).map(s => s.trim()).filter(Boolean);
  if (!chunks.length) return [];
  while (chunks.length < wantScenes) {
    let idx = -1, longest = 0;
    chunks.forEach((c, i) => { const n = wordsOf(c).length; if (n > longest && n >= 8) { longest = n; idx = i; } });
    if (idx < 0) break;
    const parts = splitAtMiddle(chunks[idx]);
    if (!parts) break;
    chunks.splice(idx, 1, parts[0], parts[1]);
  }
  while (chunks.length > wantScenes && chunks.length > 1) {
    let idx = 0, shortest = 1e9;
    for (let i = 0; i < chunks.length - 1; i++) {
      const n = wordsOf(chunks[i]).length + wordsOf(chunks[i + 1]).length;
      if (n < shortest) { shortest = n; idx = i; }
    }
    chunks.splice(idx, 2, `${chunks[idx]} ${chunks[idx + 1]}`);
  }
  return chunks;
}

function assignVisuals(scene, i, count, state) {
  const hasNum = /[0-9۰-۹٠-٩]/.test(scene.headline + " " + scene.text);
  if (!LAYOUTS.includes(scene.layout)) {
    if (i === 0 || i === count - 1) scene.layout = "hero";
    else {
      const cycle = ["list", "split", "orbit", "quote", "stat", "split"];
      let tries = 0, pick;
      do { pick = cycle[state.cycle++ % cycle.length]; tries++; }
      while (((pick === "stat" && !hasNum) || (pick === "list" && (scene.points || []).length < 2)) && tries < 8);
      scene.layout = ((pick === "stat" && !hasNum) || (pick === "list" && (scene.points || []).length < 2)) ? "split" : pick;
    }
  }
  if (scene.layout === "stat" && !hasNum) scene.layout = "hero";
  if (scene.layout === "list" && (scene.points || []).length < 2) scene.layout = "split";
  if (!MOTIONS.includes(scene.motion)) scene.motion = MOTIONS[i % MOTIONS.length];
  if (!TRANSITIONS.includes(scene.transition)) scene.transition = TRANSITIONS[(i + 1) % TRANSITIONS.length];
  if (!Array.isArray(scene.orbit) || !scene.orbit.length) scene.orbit = DEFAULT_ICONS.filter(x => x !== scene.icon).slice(i % 3, (i % 3) + 5);
  return scene;
}

export function buildLocalStoryboard(script, opts = {}) {
  const words = wordsOf(script).length;
  const want = clamp(Math.round(words / 11), 2, 14);
  const chunks = segmentScript(script, want);
  const state = { cycle: 0 };
  const scenes = chunks.map((text, i) => {
    const { icon, en } = pickIcon(text, i);
    const headline = makeHeadline(text);
    return assignVisuals({ text, headline, icon, points: makePoints(text), imagePrompt: en }, i, chunks.length, state);
  });
  return { palette: null, scenes, source: "local" };
}

export function normalizeStoryboard(raw, script, opts = {}) {
  if (!raw || !Array.isArray(raw.scenes) || !raw.scenes.length) return null;
  const norm = s => toLatinDigits(String(s || "")).replace(/[\s.,،؛;!?؟:«»"'()\-–—]+/g, "").toLowerCase();
  const total = norm(script).length || 1;
  let scenes = raw.scenes.slice(0, 18).map(s => ({
    text: String(s?.text || "").trim(),
    headline: String(s?.headline || "").trim(),
    icon: typeof s?.icon === "string" ? s.icon.trim().slice(0, 8) : "",
    layout: String(s?.layout || ""),
    points: Array.isArray(s?.points) ? s.points.map(x => String(x).trim()).filter(Boolean).slice(0, 3) : [],
    motion: String(s?.motion || ""),
    transition: String(s?.transition || ""),
    imagePrompt: String(s?.imagePrompt || "").trim().slice(0, 500)
  })).filter(s => s.text);
  if (!scenes.length) return null;
  const covered = scenes.reduce((n, s) => n + norm(s.text).length, 0) / total;
  if (covered < 0.7 || covered > 1.35) return null;
  const state = { cycle: 0 };
  scenes = scenes.map((s, i) => {
    if (!s.headline) s.headline = makeHeadline(s.text);
    s.headline = s.headline.split(/\s+/).slice(0, 7).join(" ");
    if (!s.icon) s.icon = pickIcon(s.text, i).icon;
    return assignVisuals(s, i, scenes.length, state);
  });
  return { palette: Array.isArray(raw.palette) ? raw.palette.filter(isHex).slice(0, 3) : null, scenes, source: "ai" };
}

// ------------------------------------------------------- description -> visuals
const EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*/gu;
const stripEmoji = t => String(t || "").replace(EMOJI_RE, " ").replace(/[*_#>`~|]+/g, " ").replace(/\s+/g, " ").trim();

// Reads the user's description: title line, "emoji + short phrase" bullet lines, a call-to-action line.
export function parseDescription(desc) {
  const text = String(desc || "");
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const emojis = [...new Set(text.match(EMOJI_RE) || [])];
  const items = []; let title = null, titleEmoji = null, cta = null, tagline = null, taglineEmoji = null;
  lines.forEach((line, idx) => {
    const clean = stripEmoji(line);
    if (!clean) return;
    const em = line.match(EMOJI_RE) || [];
    const lead = /^\s*\p{Extended_Pictographic}/u.test(line);
    const wc = clean.split(/\s+/).length;
    const isCta = idx >= lines.length - 2 && (em.includes("🔗") || /(همین\s*حالا|همین\s*الان|امتحان\s*کن|دانلود\s*کن|try\s+(it\s+)?now|get\s+started|download\s+now|sign\s*up)/i.test(clean));
    if (idx === 0) { title = clean; titleEmoji = em[0] || null; }
    else if (isCta) cta = clean.split(/\s+/).slice(0, 6).join(" ");
    else if (lead && wc <= 12 && !/[.!؟?]\s+\S/.test(clean)) items.push({ emoji: em[0], text: clean });
    else if (idx >= 2 && wc <= 10) { tagline = clean; taglineEmoji = em[em.length - 1] || null; }
  });
  return { title, titleEmoji, items, cta, tagline, taglineEmoji, emojis };
}

// Turns the plain narration storyboard into content-driven scenes: the user's bullet lines
// become animated feature cards (with their own emojis), the last scene a call-to-action button.
export function enrichStoryboard(sb, desc) {
  if (!sb?.scenes?.length) return sb;
  const d = parseDescription(desc);
  const scenes = sb.scenes, n = scenes.length;
  sb.emojis = d.emojis.slice(0, 12);
  if (d.titleEmoji) scenes[0].icon = d.titleEmoji;
  if (d.title && !scenes[0].items) scenes[0].headline = makeHeadline(d.title, 6);
  const hasCta = !!d.cta && n > 2;
  if (d.items.length && n > 0) {
    const tok = t => new Set(toLatinDigits(t).toLowerCase().split(/[\s.,،؛;:!?؟«»"'()\-–—\u200c]+/).filter(w => w.length >= 2 && !STOP.has(w)));
    const sceneTok = scenes.map(sc => tok(sc.text));
    const lo = n > 2 ? 1 : 0, hi = hasCta ? n - 2 : n - 1;
    const buckets = scenes.map(() => []);
    let last = lo;
    d.items.forEach((it, i) => {
      const t = tok(it.text); let best = -1, bi = last;
      for (let k = last; k <= hi; k++) {
        let ov = 0; t.forEach(w => { if (sceneTok[k].has(w)) ov++; });
        const sc = t.size ? ov / t.size : 0;
        if (sc > best + 1e-9) { best = sc; bi = k; }
      }
      if (best < 0.25) bi = clamp(Math.round(lo + (i + 0.5) / d.items.length * (hi - lo)), last, hi);
      while (buckets[bi].length >= 3 && bi < hi) bi++;
      buckets[bi].push(it); last = bi;
    });
    buckets.forEach((b, i) => {
      if (!b.length) return;
      const sc = scenes[i];
      if (b.length >= 2) { sc.items = b; sc.layout = "features"; sc.icon = b[0].emoji; }
      else { sc.layout = "hero"; sc.icon = b[0].emoji; sc.headline = makeHeadline(b[0].text, 5); }
    });
  }
  if (hasCta) { const sc = scenes[n - 1]; sc.layout = "cta"; sc.cta = d.cta; sc.icon = d.taglineEmoji || "👆"; if (d.tagline) sc.headline = d.tagline.replace(/[!؟?.]+$/, "").split(/\s+/).slice(0, 7).join(" "); }
  return sb;
}

// ------------------------------------------------------------------ renderer
function drawCover(ctx, img, W, H, zoom, panX, panY) {
  const iw = img.width || img.videoWidth || img.naturalWidth, ih = img.height || img.videoHeight || img.naturalHeight;
  if (!iw || !ih) return false;
  const s = Math.max(W / iw, H / ih) * zoom, w = iw * s, h = ih * s;
  const x = (W - w) / 2 + panX * Math.max(0, (w - W) / 2), y = (H - h) / 2 + panY * Math.max(0, (h - H) / 2);
  ctx.drawImage(img, x, y, w, h);
  return true;
}

function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }

export function createAnimatedRenderer(cfg) {
  const { storyboard, W, H, totalMs, voiceMs, brandColor, style = "neon", rtl = true, images = [], scrimBottom = true } = cfg;
  const land = W > H;
  const u = Math.min(W, H) / 1080;
  const pal = buildPalette(brandColor, style, storyboard.palette);
  const S = { W, H, u, rtl, land, pal, style };
  const norm = x => String(x || "").replace(/[\s.,،؛;!?؟:]+/g, "").toLowerCase();

  // ---- timeline: scene length follows the amount of narration inside it
  let list = storyboard.scenes.map(s => ({ ...s }));
  while (list.length > 2 && voiceMs / list.length < 2300) {
    let idx = 0, min = 1e9;
    for (let i = 0; i < list.length - 1; i++) { const n = list[i].text.length + list[i + 1].text.length; if (n < min) { min = n; idx = i; } }
    const A = list[idx], B = list[idx + 1];
    list.splice(idx, 2, { ...A, ...(B.layout === "cta" ? { layout: "cta", cta: B.cta, headline: B.headline, icon: B.icon } : {}), text: `${A.text} ${B.text}`, items: [...(A.items || []), ...(B.items || [])], ...((A.items || []).length + (B.items || []).length >= 2 && B.layout !== "cta" ? { layout: "features" } : {}) });
  }
  const weights = list.map(s => Math.max(14, s.text.length));
  const wSum = weights.reduce((a, b) => a + b, 0);
  let cursor = 0;
  const scenes = list.map((s, i) => {
    const dur = i === list.length - 1 ? totalMs - cursor : voiceMs * weights[i] / wSum;
    const sc = { ...s, i, start: cursor, dur, end: cursor + dur };
    cursor += dur;
    const rng = mulberry32(1337 + i * 7919);
    sc.angle = rng() * TAU;
    sc.tr = Math.min(650, dur * 0.3);
    sc.image = images[i] || null;
    sc.blobs = Array.from({ length: 4 }, (_, k) => ({ x: rng(), y: rng(), r: 0.35 + rng() * 0.35, sp: 0.25 + rng() * 0.45, ph: rng() * TAU, col: pal.c[k % 3] }));
    sc.parts = Array.from({ length: 26 }, () => ({ x: rng(), y: rng(), r: (1.5 + rng() * 3.5) * u, sp: 0.4 + rng() * 1.2, ph: rng() * TAU }));
    sc.shapes = Array.from({ length: 5 }, (_, k) => ({ x: rng(), y: rng(), s: (80 + rng() * 170) * u, rot: rng() * TAU, spin: (rng() - 0.5) * 0.6, kind: k % 3, col: pal.c[k % 3] }));
    const pool = storyboard.emojis && storyboard.emojis.length ? storyboard.emojis : [sc.icon, ...(sc.orbit || [])].filter(Boolean);
    sc.floats = Array.from({ length: 9 }, (_, k) => ({ e: pool[(k + i) % pool.length] || "✨", x: rng(), y: rng(), sz: (52 + rng() * 58) * u, sp: 0.6 + rng() * 0.9, ph: rng() * TAU, rot: (rng() - 0.5) * 0.8 }));
    sc.confetti = Array.from({ length: 34 }, () => ({ a: rng() * TAU, v: (260 + rng() * 520) * u, s: (10 + rng() * 14) * u, rot: rng() * TAU, col: pal.c[Math.floor(rng() * 3)] }));
    sc.items = sc.items || [];
    const num = toLatinDigits(`${sc.headline} ${sc.text}`).match(/\d[\d,.]*/);
    const hn = norm(sc.headline);
    sc.listPoints = (sc.points || []).filter(p => { const pn = norm(p); return pn && !hn.includes(pn) && !pn.includes(hn); }).slice(0, 3);
    if (sc.layout === "list" && sc.listPoints.length < 2) sc.layout = "split";
    sc.stat = num ? parseFloat(num[0].replace(/,/g, "")) : null;
    sc.usePersianDigits = /[۰-۹]/.test(`${sc.headline} ${sc.text}`);
    return sc;
  });

  // ---- layout anchors
  const anchors = {
    iconX: land ? (rtl ? W * 0.74 : W * 0.26) : W / 2,
    iconY: land ? H * 0.46 : H * 0.29,
    iconSize: land ? H * 0.34 : W * 0.36,
    textX: land ? (rtl ? W * 0.32 : W * 0.68) : W / 2,
    textY: land ? H * 0.46 : H * 0.6,
    textW: land ? W * 0.44 : W * 0.84,
    headSize: land ? 74 * u : 92 * u
  };

  function drawBackground(ctx, sc, t) {
    const g = ctx.createLinearGradient(W / 2 - Math.cos(sc.angle) * W / 2, H / 2 - Math.sin(sc.angle) * H / 2, W / 2 + Math.cos(sc.angle) * W / 2, H / 2 + Math.sin(sc.angle) * H / 2);
    g.addColorStop(0, pal.bg0); g.addColorStop(1, pal.bg1);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    if (sc.image) {
      const p = clamp(t / (sc.dur / 1000 + 0.7));
      const m = sc.motion;
      const zoom = m === "zoom" ? 1.04 + 0.12 * p : m === "float" ? 1.1 : 1.12;
      const panX = m === "pan" ? lerp(-0.8, 0.8, p) : m === "float" ? Math.sin(t * 0.5) * 0.5 : Math.sin(sc.i + t * 0.2) * 0.3;
      const panY = m === "float" ? Math.cos(t * 0.45) * 0.5 : lerp(0.2, -0.2, p);
      ctx.globalAlpha = 1;
      drawCover(ctx, sc.image, W, H, zoom, panX, panY);
      const sg = ctx.createLinearGradient(0, 0, 0, H);
      sg.addColorStop(0, "rgba(0,0,0,.30)"); sg.addColorStop(.5, "rgba(0,0,0,.42)"); sg.addColorStop(1, "rgba(0,0,0,.62)");
      ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
    }

    // soft moving light blobs
    ctx.globalCompositeOperation = pal.dark || sc.image ? "lighter" : "source-over";
    sc.blobs.forEach(b => {
      const x = (b.x + Math.sin(t * b.sp + b.ph) * 0.2) * W, y = (b.y + Math.cos(t * b.sp * 0.8 + b.ph) * 0.16) * H, r = b.r * Math.max(W, H);
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, rgba(b.col, sc.image ? 0.16 : pal.dark ? 0.17 : 0.30)); gr.addColorStop(1, rgba(b.col, 0));
      ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
    ctx.globalCompositeOperation = "source-over";

    // style layer
    if (style === "neon") {
      const horizon = H * (land ? 0.74 : 0.7);
      ctx.lineWidth = 2 * u;
      ctx.strokeStyle = rgba(pal.c[1], 0.34);
      for (let i = -12; i <= 12; i++) { ctx.beginPath(); ctx.moveTo(W / 2 + i * 22 * u, horizon); ctx.lineTo(W / 2 + i * 150 * u * (land ? 1.6 : 1), H); ctx.stroke(); }
      for (let i = 0; i < 9; i++) {
        const z = ((i + t * 0.7) % 9) / 9, y = horizon + (H - horizon) * z * z;
        ctx.strokeStyle = rgba(pal.c[0], 0.08 + 0.4 * z); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      const hg = ctx.createLinearGradient(0, horizon - 80 * u, 0, horizon + 10);
      hg.addColorStop(0, rgba(pal.c[1], 0)); hg.addColorStop(1, rgba(pal.c[1], 0.22));
      ctx.fillStyle = hg; ctx.fillRect(0, horizon - 80 * u, W, 90 * u);
    } else if (style === "aurora") {
      ctx.globalCompositeOperation = "lighter";
      for (let k = 0; k < 3; k++) {
        ctx.beginPath();
        for (let x = 0; x <= W; x += W / 24) {
          const y = H * (0.3 + k * 0.17) + Math.sin(x / W * 5 + t * (0.5 + k * 0.2) + k) * 90 * u + Math.sin(x / W * 11 - t * 0.7) * 30 * u;
          x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.lineWidth = 150 * u; ctx.lineJoin = "round"; ctx.strokeStyle = rgba(pal.c[k], 0.04); ctx.stroke();
        ctx.lineWidth = 36 * u; ctx.strokeStyle = rgba(pal.c[k], 0.07); ctx.stroke();
      }
      ctx.globalCompositeOperation = "source-over";
    } else {
      sc.shapes.forEach(sh => {
        const x = (sh.x + Math.sin(t * 0.3 + sh.rot) * 0.05) * W, y = (sh.y + Math.cos(t * 0.25 + sh.rot) * 0.05) * H;
        ctx.save(); ctx.translate(x, y); ctx.rotate(sh.rot + t * sh.spin);
        const pop = style === "pop";
        ctx.fillStyle = rgba(sh.col, pop ? 0.38 : 0.13); ctx.strokeStyle = rgba(sh.col, pop ? 0.7 : 0.35); ctx.lineWidth = (pop ? 7 : 3) * u;
        if (sh.kind === 0) { ctx.beginPath(); ctx.arc(0, 0, sh.s / 2, 0, TAU); }
        else if (sh.kind === 1) rrect(ctx, -sh.s / 2, -sh.s / 2, sh.s, sh.s, sh.s * 0.22);
        else { ctx.beginPath(); ctx.moveTo(0, -sh.s / 2); ctx.lineTo(sh.s / 2, sh.s / 2); ctx.lineTo(-sh.s / 2, sh.s / 2); ctx.closePath(); }
        ctx.fill(); ctx.stroke(); ctx.restore();
      });
    }

    // particles
    ctx.fillStyle = pal.dark || sc.image ? "#ffffff" : pal.c[0];
    sc.parts.forEach(p => {
      const y = ((p.y - t * p.sp * 0.035) % 1 + 1) % 1, x = p.x + Math.sin(t * 0.6 + p.ph) * 0.02;
      ctx.globalAlpha = (pal.dark || sc.image ? 0.55 : 0.35) * (0.4 + 0.6 * Math.abs(Math.sin(t * p.sp + p.ph)));
      ctx.beginPath(); ctx.arc(x * W, y * H, p.r, 0, TAU); ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  function textColor(sc) { return sc.image ? "#ffffff" : pal.text; }

  function drawIconBadge(ctx, sc, x, y, size, t, delay = 0, bob = true) {
    const p = easeOutBack((t - delay) / 0.75);
    if (p <= 0) return;
    const yy = y + (bob ? Math.sin(t * 2.1) * 9 * u : 0);
    ctx.save(); ctx.translate(x, yy); ctx.scale(p, p);
    for (let k = 0; k < 3; k++) {
      const ph = (t * 0.55 + k / 3) % 1;
      ctx.beginPath(); ctx.arc(0, 0, size * (0.55 + ph * 0.75), 0, TAU);
      ctx.strokeStyle = rgba(pal.c[k % 3], (1 - ph) * 0.4); ctx.lineWidth = 5 * u; ctx.stroke();
    }
    const r = size * 0.58;
    const gr = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    gr.addColorStop(0, rgba(pal.c[1], 0.95)); gr.addColorStop(1, rgba(pal.c[0], 0.95));
    ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fillStyle = gr; ctx.fill();
    ctx.lineWidth = 5 * u; ctx.strokeStyle = "rgba(255,255,255,.55)"; ctx.stroke();
    ctx.font = `${Math.round(size * 0.62)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff";
    ctx.fillText(sc.icon || "✨", 0, size * 0.04);
    ctx.restore();
  }

  function drawOrbit(ctx, sc, x, y, radius, t) {
    const icons = sc.orbit || [];
    const appear = easeOutCubic((t - 0.5) / 0.8);
    if (appear <= 0) return;
    icons.forEach((ic, k) => {
      const a = t * 0.7 + k * TAU / icons.length, rr = radius * appear;
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * 0.62;
      ctx.save(); ctx.globalAlpha = appear * 0.95;
      ctx.beginPath(); ctx.arc(px, py, 46 * u, 0, TAU); ctx.fillStyle = pal.dark ? "rgba(255,255,255,.14)" : "rgba(255,255,255,.8)"; ctx.fill();
      ctx.font = `${Math.round(54 * u)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(ic, px, py + 3 * u);
      ctx.restore();
    });
  }

  function accentBar(ctx, cx, y, w, t, delay = 0.5) {
    const p = easeOutCubic((t - delay) / 0.6);
    if (p <= 0) return;
    const bw = w * p;
    const g = ctx.createLinearGradient(cx - bw / 2, 0, cx + bw / 2, 0);
    g.addColorStop(0, pal.c[0]); g.addColorStop(1, pal.c[1]);
    ctx.fillStyle = g; rrect(ctx, cx - bw / 2, y, bw, 12 * u, 6 * u); ctx.fill();
  }

  function glassCard(ctx, sc, x, y, w, h, p) {
    ctx.save(); ctx.globalAlpha *= p;
    rrect(ctx, x, y, w, h, 46 * u);
    ctx.fillStyle = sc.image || pal.dark ? "rgba(255,255,255,.11)" : "rgba(255,255,255,.78)"; ctx.fill();
    ctx.lineWidth = 3 * u; ctx.strokeStyle = sc.image || pal.dark ? "rgba(255,255,255,.28)" : rgba(pal.c[0], 0.35); ctx.stroke();
    ctx.restore();
  }

  function formatStat(sc, v) {
    const frac = sc.stat % 1 !== 0;
    let s = frac ? v.toFixed(1) : Math.round(v).toLocaleString("en-US");
    return sc.usePersianDigits ? toPersianDigits(s) : s;
  }

  function drawForeground(ctx, sc, t) {
    const a = anchors, col = textColor(sc), acc = style === "pop" && !sc.image ? "#ffe45e" : pal.dark || sc.image ? mix(pal.c[1], "#ffffff", 0.45) : mix(pal.c[0], "#000000", 0.15);
    const layout = sc.layout;
    if (layout === "hero" || (layout === "stat" && sc.stat == null)) {
      drawIconBadge(ctx, sc, a.iconX, a.iconY, a.iconSize, t, 0.15);
      const r = drawKinetic(ctx, S, sc.headline, a.textX, a.textY, a.textW, a.headSize, col, acc, t, { delay: 0.45 });
      accentBar(ctx, a.textX, r.bottom + 28 * u, Math.min(a.textW * 0.5, 360 * u), t, 1.0);
    } else if (layout === "split") {
      const cardW = a.textW + 60 * u, cardH = 460 * u * (land ? 0.8 : 1);
      const p = easeOutCubic((t - 0.1) / 0.6);
      const cx = a.textX, cy = a.textY;
      ctx.save(); ctx.translate((1 - p) * (rtl ? -120 : 120) * u, 0);
      glassCard(ctx, sc, cx - cardW / 2, cy - cardH / 2, cardW, cardH, p);
      ctx.restore();
      drawKinetic(ctx, S, sc.headline, cx, cy, a.textW - 40 * u, a.headSize * 0.92, col, acc, t, { delay: 0.5 });
      drawIconBadge(ctx, sc, land ? a.iconX : cx + (rtl ? cardW / 2 - 90 * u : -cardW / 2 + 90 * u), land ? a.iconY : cy - cardH / 2 - 10 * u, a.iconSize * (land ? 1 : 0.55), t, 0.25);
    } else if (layout === "stat") {
      const p = easeOutCubic((t - 0.3) / 1.4);
      drawIconBadge(ctx, sc, a.iconX, land ? a.iconY : a.iconY - 20 * u, a.iconSize * 0.7, t, 0.1);
      ctx.save(); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.direction = "ltr";
      const size = (land ? 190 : 250) * u;
      const sx = a.textX, sy = a.textY - (land ? 40 : 80) * u;
      setFont(ctx, size, 900);
      const txt = formatStat(sc, sc.stat * p);
      const grd = ctx.createLinearGradient(sx - 220 * u, sy, sx + 220 * u, sy);
      grd.addColorStop(0, pal.c[0]); grd.addColorStop(1, pal.c[1]);
      if (pal.dark) { ctx.fillStyle = "rgba(0,0,0,.4)"; ctx.fillText(txt, sx, sy + 7 * u); }
      ctx.fillStyle = sc.image ? "#fff" : grd; ctx.globalAlpha *= clamp((t - 0.25) / 0.3);
      ctx.fillText(txt, sx, sy);
      ctx.restore();
      drawKinetic(ctx, S, sc.headline, a.textX, sy + (land ? 150 : 210) * u, a.textW, a.headSize * 0.58, col, null, t, { delay: 0.9, maxLines: 2 });
    } else if (layout === "list") {
      drawIconBadge(ctx, sc, a.iconX, land ? a.iconY : H * 0.23, a.iconSize * (land ? 0.8 : 0.52), t, 0.1);
      const top = land ? H * 0.2 : H * 0.41;
      const r = drawKinetic(ctx, S, sc.headline, a.textX, top, a.textW, a.headSize * 0.74, col, acc, t, { delay: 0.35, maxLines: 2 });
      const rowH = 108 * u, gap = 24 * u;
      sc.listPoints.forEach((pt, k) => {
        const p = easeOutCubic((t - 0.95 - k * 0.32) / 0.55);
        if (p <= 0) return;
        const y = r.bottom + 50 * u + k * (rowH + gap), w = a.textW, x = a.textX - w / 2;
        ctx.save(); ctx.globalAlpha *= p; ctx.translate((1 - p) * (rtl ? 160 : -160) * u, 0);
        rrect(ctx, x, y, w, rowH, rowH / 2);
        ctx.fillStyle = sc.image || pal.dark ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.82)"; ctx.fill();
        ctx.lineWidth = 3 * u; ctx.strokeStyle = rgba(pal.c[k % 3], 0.65); ctx.stroke();
        const bx = rtl ? x + w - rowH / 2 : x + rowH / 2;
        ctx.beginPath(); ctx.arc(bx, y + rowH / 2, 33 * u, 0, TAU); ctx.fillStyle = pal.c[k % 3]; ctx.fill();
        ctx.strokeStyle = "#fff"; ctx.lineWidth = 7 * u; ctx.lineCap = "round"; ctx.lineJoin = "round";
        ctx.beginPath(); ctx.moveTo(bx - 13 * u, y + rowH / 2); ctx.lineTo(bx - 3 * u, y + rowH / 2 + 11 * u); ctx.lineTo(bx + 15 * u, y + rowH / 2 - 12 * u); ctx.stroke();
        setFont(ctx, 40 * u, 700); ctx.fillStyle = sc.image || pal.dark ? "#fff" : pal.text;
        ctx.textAlign = rtl ? "right" : "left"; ctx.textBaseline = "middle"; ctx.direction = rtl ? "rtl" : "ltr";
        let label = pt; const maxText = w - rowH - 40 * u;
        while (ctx.measureText(label).width > maxText && label.length > 6) label = label.slice(0, -2);
        ctx.fillText(label === pt ? label : label + "…", rtl ? x + w - rowH - 10 * u : x + rowH + 10 * u, y + rowH / 2 + 2 * u);
        ctx.restore();
      });
    } else if (layout === "quote") {
      const p = easeOutBack((t - 0.1) / 0.7);
      ctx.save(); ctx.translate(a.textX, a.textY - (land ? 190 : 250) * u); ctx.scale(Math.max(0.001, p), Math.max(0.001, p));
      setFont(ctx, 300 * u, 900); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = rgba(pal.c[1], 0.55); ctx.fillText("“", 0, 60 * u);
      ctx.restore();
      const r = drawKinetic(ctx, S, sc.headline, a.textX, a.textY, a.textW, a.headSize * 0.95, col, acc, t, { delay: 0.4 });
      accentBar(ctx, a.textX, r.bottom + 34 * u, 260 * u, t, 1.1);
      drawIconBadge(ctx, sc, land ? a.iconX : W / 2, land ? a.iconY : H * 0.16, a.iconSize * (land ? 0.8 : 0.4), t, 0.3);
    } else if (layout === "features") {
      const items = sc.items, n = items.length, durS = sc.dur / 1000;
      const cw = land ? W * 0.58 : W * 0.88, cx = W / 2;
      let y = land ? H * 0.12 : H * 0.14;
      const hn = norm(sc.headline);
      if (sc.headline && !items.some(it => norm(it.text).includes(hn) || hn.includes(norm(it.text)))) {
        const r = drawKinetic(ctx, S, sc.headline, cx, y + 40 * u, cw, a.headSize * 0.58, col, acc, t, { delay: 0.1, maxLines: 2 });
        y = r.bottom + 36 * u;
      } else y += 10 * u;
      const bottom = H * (land ? 0.86 : 0.82), gap = 26 * u;
      const rowH = clamp((bottom - y) / n - gap, 104 * u, 210 * u);
      y = Math.max(y, (y + bottom) / 2 - (n * rowH + (n - 1) * gap) / 2);
      const step = Math.max(0.4, (durS * 0.68 - 0.6) / n);
      const reveal = i => 0.55 + i * step;
      let active = 0; items.forEach((_, i) => { if (t >= reveal(i)) active = i; });
      items.forEach((it, i) => {
        const tt = t - reveal(i), p = easeOutCubic(tt / 0.55);
        if (p <= 0) return;
        const ry = y + i * (rowH + gap), x = cx - cw / 2;
        ctx.save(); ctx.globalAlpha *= p; ctx.translate((1 - p) * (rtl ? 220 : -220) * u, 0);
        rrect(ctx, x, ry, cw, rowH, rowH * 0.3);
        ctx.fillStyle = sc.image || pal.dark ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.88)"; ctx.fill();
        const isAct = i === active, pulse = isAct ? 0.55 + 0.35 * Math.sin(t * 5) : 0.3;
        ctx.lineWidth = (isAct ? 5 : 3) * u; ctx.strokeStyle = rgba(pal.c[i % 3], pulse + 0.25); ctx.stroke();
        const r = rowH * 0.34, ex = rtl ? x + cw - rowH / 2 : x + rowH / 2, ey = ry + rowH / 2;
        const pop = easeOutBack(tt / 0.6), wig = Math.sin(tt * 7) * 0.14 * Math.max(0, 1 - tt / 1.2);
        ctx.save(); ctx.translate(ex, ey); ctx.rotate(wig); ctx.scale(pop, pop);
        const gr = ctx.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r * 1.15);
        gr.addColorStop(0, rgba(pal.c[(i + 1) % 3], 0.95)); gr.addColorStop(1, rgba(pal.c[i % 3], 0.95));
        ctx.beginPath(); ctx.arc(0, 0, r * 1.15, 0, TAU); ctx.fillStyle = gr; ctx.fill();
        ctx.font = `${Math.round(r * 1.25)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "#fff"; ctx.fillText(it.emoji || "✨", 0, r * 0.06);
        ctx.restore();
        const fs = Math.min(46 * u, rowH * 0.36);
        setFont(ctx, fs, 700);
        const maxT = cw - rowH - 40 * u, lines = layoutWords(ctx, it.text, maxT, fs * 0.28).slice(0, 2);
        ctx.fillStyle = sc.image || pal.dark ? "#fff" : pal.text; ctx.textBaseline = "middle"; ctx.direction = rtl ? "rtl" : "ltr";
        ctx.textAlign = rtl ? "right" : "left";
        const tx = rtl ? x + cw - rowH - 6 * u : x + rowH + 6 * u, lh = fs * 1.35;
        lines.forEach((ln, li) => ctx.fillText(ln.words.map(w => w.w).join(" "), tx, ry + rowH / 2 + (li - (lines.length - 1) / 2) * lh));
        ctx.restore();
      });
    } else if (layout === "cta") {
      const cx = land ? a.textX : W / 2;
      drawIconBadge(ctx, sc, land ? a.iconX : W / 2, land ? a.iconY : H * 0.2, a.iconSize * (land ? 0.7 : 0.45), t, 0.1);
      const r = drawKinetic(ctx, S, sc.headline, cx, land ? H * 0.36 : H * 0.42, a.textW, a.headSize * 0.9, col, acc, t, { delay: 0.3, maxLines: 3 });
      const label = sc.cta || sc.headline;
      const bw = Math.min(land ? W * 0.4 : W * 0.8, 760 * u), bh = 150 * u, by = Math.max(r.bottom + 70 * u, H * (land ? 0.62 : 0.6));
      const p = easeOutBack((t - 0.9) / 0.6);
      if (p > 0) {
        const pulse = 1 + 0.035 * Math.sin(t * 4.2);
        for (let k = 0; k < 2; k++) {
          const ph = (t * 0.8 + k * 0.5) % 1;
          ctx.save(); ctx.translate(cx, by + bh / 2); ctx.scale(1 + ph * 0.35, 1 + ph * 0.5);
          rrect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2); ctx.strokeStyle = rgba(pal.c[1], (1 - ph) * 0.5); ctx.lineWidth = 6 * u; ctx.stroke(); ctx.restore();
        }
        ctx.save(); ctx.translate(cx, by + bh / 2); ctx.scale(p * pulse, p * pulse);
        const g = ctx.createLinearGradient(-bw / 2, 0, bw / 2, 0); g.addColorStop(0, pal.c[0]); g.addColorStop(1, pal.c[1]);
        rrect(ctx, -bw / 2, -bh / 2, bw, bh, bh / 2); ctx.fillStyle = g; ctx.fill();
        ctx.lineWidth = 5 * u; ctx.strokeStyle = "rgba(255,255,255,.6)"; ctx.stroke();
        let fs = 58 * u; setFont(ctx, fs, 900);
        while (ctx.measureText(label).width > bw - 70 * u && fs > 28 * u) { fs *= 0.93; setFont(ctx, fs, 900); }
        ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.direction = rtl ? "rtl" : "ltr"; ctx.fillText(label, 0, 4 * u);
        ctx.restore();
        const ct = t - 1.1;
        if (ct > 0 && ct < 1.8) sc.confetti.forEach(c => {
          const px = cx + Math.cos(c.a) * c.v * ct, py = by + bh / 2 + Math.sin(c.a) * c.v * ct + 520 * u * ct * ct;
          ctx.save(); ctx.globalAlpha = clamp(1 - ct / 1.8); ctx.translate(px, py); ctx.rotate(c.rot + ct * 6);
          ctx.fillStyle = c.col; ctx.fillRect(-c.s / 2, -c.s / 4, c.s, c.s / 2); ctx.restore();
        });
        const bounce = Math.abs(Math.sin(t * 3.2)) * 26 * u;
        ctx.font = `${Math.round(96 * u)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.globalAlpha = clamp((t - 1.3) / 0.4);
        ctx.fillText("👆", cx + (rtl ? -1 : 1) * bw * 0.22, by + bh + 80 * u - bounce); ctx.globalAlpha = 1;
      }
    } else if (layout === "orbit") {
      drawOrbit(ctx, sc, a.iconX, a.iconY, a.iconSize * 1.1, t);
      drawIconBadge(ctx, sc, a.iconX, a.iconY, a.iconSize * 0.9, t, 0.1, false);
      const r = drawKinetic(ctx, S, sc.headline, a.textX, a.textY + (land ? 0 : 40 * u), a.textW, a.headSize * 0.9, col, acc, t, { delay: 0.5 });
      accentBar(ctx, a.textX, r.bottom + 26 * u, 300 * u, t, 1.1);
    }
  }

  // Content emojis drift upward behind the text, so the motion always relates to the topic.
  function drawFloaters(ctx, sc, t) {
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    sc.floats.forEach(f => {
      const prog = (f.y + t * f.sp * 0.05) % 1;
      const y = H * (1.1 - prog * 1.25), x = (f.x + Math.sin(t * 0.8 + f.ph) * 0.05) * W;
      ctx.save(); ctx.globalAlpha = (0.16 + 0.2 * Math.sin(prog * Math.PI)) * (sc.image ? 1.2 : 1);
      ctx.translate(x, y); ctx.rotate(f.rot + Math.sin(t + f.ph) * 0.25);
      ctx.font = `${Math.round(f.sz)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.fillText(f.e, 0, 0); ctx.restore();
    });
  }

  function drawScene(ctx, sc, ltMs) {
    const t = ltMs / 1000;
    const prog = clamp(t / (sc.dur / 1000 + 0.7));
    ctx.save();
    // slow camera push + drift over the whole scene
    ctx.translate(W / 2, H / 2);
    const z = 1.035 + 0.05 * prog; ctx.scale(z, z);
    ctx.translate(-W / 2 + Math.sin(t * 0.5 + sc.i) * 16 * u, -H / 2 + Math.cos(t * 0.4 + sc.i) * 10 * u);
    drawBackground(ctx, sc, t);
    drawFloaters(ctx, sc, t);
    ctx.textBaseline = "middle"; ctx.textAlign = "center";
    drawForeground(ctx, sc, t);
    ctx.restore();
  }

  function applyTransition(ctx, kind, e) {
    if (kind === "slide") { ctx.translate((1 - e) * W * (rtl ? -1 : 1), 0); }
    else if (kind === "zoom") { ctx.globalAlpha = e; ctx.translate(W / 2, H / 2); const s = lerp(1.35, 1, e); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2); }
    else if (kind === "wipe") { ctx.beginPath(); ctx.rect(rtl ? W * (1 - e) : 0, 0, W * e, H); ctx.clip(); }
    else { ctx.globalAlpha = e; }
  }

  function findScene(tMs) {
    const t = clamp(tMs, 0, totalMs - 1);
    for (let i = 0; i < scenes.length; i++) if (t < scenes[i].end) return scenes[i];
    return scenes[scenes.length - 1];
  }

  function draw(ctx, tMs) {
    const sc = findScene(tMs);
    const lt = Math.max(0, tMs - sc.start);
    if (sc.i > 0 && lt < sc.tr) {
      const prev = scenes[sc.i - 1];
      drawScene(ctx, prev, prev.dur + lt);
      ctx.save();
      applyTransition(ctx, sc.transition, easeInOut(lt / sc.tr));
      drawScene(ctx, sc, lt);
      ctx.restore();
    } else {
      drawScene(ctx, sc, lt);
    }
    if (scrimBottom) {
      const g = ctx.createLinearGradient(0, H * 0.7, 0, H);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.58)");
      ctx.fillStyle = g; ctx.fillRect(0, H * 0.7, W, H * 0.3);
    }
  }

  return { draw, scenes, duration: totalMs };
}
