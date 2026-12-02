// Shared helpers for the Three.js story engine: maths, procedural textures, lighting moods.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export const TAU = Math.PI * 2;
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOut = t => { t = clamp(t); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; };
export const easeOut = t => 1 - Math.pow(1 - clamp(t), 3);
export const easeBack = t => { t = clamp(t); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
export const damp = (cur, target, lambda, dt) => cur + (target - cur) * (1 - Math.exp(-lambda * Math.max(0, dt)));
export function rng(seed) { let a = seed | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const wrapPi = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

export const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o });
export const glowMat = (color, intensity = 1.6, o = {}) => new THREE.MeshStandardMaterial({ color: "#000000", emissive: color, emissiveIntensity: intensity, roughness: 0.5, ...o });
export const box = (w, h, d, color, o = {}) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.max(0.002, Math.min(w, h, d) * 0.12)), typeof color === "string" ? mat(color, o) : color);
export const sharpBox = (w, h, d, material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof material === "string" ? mat(material) : material);
export const sphere = (r, color, o = {}, seg = 20) => new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, seg * 0.75 | 0)), typeof color === "string" ? mat(color, o) : color);
export const cyl = (rt, rb, h, color, o = {}, seg = 24) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), typeof color === "string" ? mat(color, o) : color);
export const plane = (w, h, material) => new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
export function put(parent, obj, x = 0, y = 0, z = 0, ry = 0) { obj.position.set(x, y, z); obj.rotation.y = ry; parent.add(obj); return obj; }
export function shadows(obj, cast = true, receive = true) { obj.traverse(o => { if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; } }); return obj; }

// ---------- procedural textures (no image files needed) ----------
export function canvasTex(w, h, draw, { repeat, srgb = true, wrap = true } = {}) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 4;
  return t;
}
function noise(g, w, h, n, a, r = rng(7)) { for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${r() > 0.5 ? "255,255,255" : "0,0,0"},${r() * a})`; g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3); } }
export const woodTex = (base = "#b07a4f", repeat = [6, 5]) => canvasTex(512, 512, (g, w, h) => {
  const r = rng(3); g.fillStyle = base; g.fillRect(0, 0, w, h);
  const n = 8, ph = h / n;
  for (let i = 0; i < n; i++) { g.fillStyle = `rgba(${r() > 0.5 ? "255,220,170" : "60,30,10"},${0.06 + r() * 0.1})`; g.fillRect(0, i * ph, w, ph); for (let k = 0; k < 40; k++) { g.strokeStyle = `rgba(60,30,10,${0.04 + r() * 0.07})`; g.beginPath(); const y = i * ph + r() * ph; g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + r() * 4 - 2, w * 0.6, y + r() * 4 - 2, w, y); g.stroke(); } g.fillStyle = "rgba(30,15,5,.55)"; g.fillRect(0, i * ph, w, 2); g.fillRect(r() * w, i * ph, 2, ph); }
}, { repeat });
export const tileTex = (a = "#e9e6f2", b = "#d7d3e6", repeat = [8, 8]) => canvasTex(256, 256, (g, w, h) => { g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b; g.fillRect(0, 0, w / 2, h / 2); g.fillRect(w / 2, h / 2, w / 2, h / 2); g.strokeStyle = "rgba(0,0,0,.12)"; g.lineWidth = 3; g.strokeRect(0, 0, w, h); g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); noise(g, w, h, 160, 0.06); }, { repeat });
export const grassTex = (repeat = [14, 14]) => canvasTex(256, 256, (g, w, h) => { const r = rng(11); g.fillStyle = "#5fae57"; g.fillRect(0, 0, w, h); for (let i = 0; i < 1400; i++) { g.strokeStyle = `hsla(${95 + r() * 35},55%,${34 + r() * 24}%,.55)`; g.lineWidth = 1 + r() * 1.5; const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + r() * 4 - 2, y - 4 - r() * 8); g.stroke(); } }, { repeat });
export const asphaltTex = (repeat = [10, 3]) => canvasTex(256, 256, (g, w, h) => { g.fillStyle = "#3a3d4a"; g.fillRect(0, 0, w, h); noise(g, w, h, 900, 0.13); }, { repeat });
export const brickTex = (base = "#a4553e", repeat = [4, 2]) => canvasTex(256, 256, (g, w, h) => { const r = rng(5); g.fillStyle = "#6b4a40"; g.fillRect(0, 0, w, h); for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) { g.fillStyle = `hsl(${12 + r() * 10},${38 + r() * 14}%,${34 + r() * 14}%)`; g.fillRect(x * 64 + (y % 2) * 32 + 2, y * 32 + 2, 60, 28); } }, { repeat });
export const carpetTex = (base = "#7c859c", repeat = [6, 4]) => canvasTex(128, 128, (g, w, h) => { g.fillStyle = base; g.fillRect(0, 0, w, h); noise(g, w, h, 900, 0.16); }, { repeat });
export function windowsTex(cols, rows, lit = 0.45, tint = "#ffe6a3", base = "#2a3552", seed = 1) {
  return canvasTex(256, 512, (g, w, h) => { const r = rng(seed); g.fillStyle = base; g.fillRect(0, 0, w, h); const cw = w / cols, ch = h / rows; for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const on = r() < lit; g.fillStyle = on ? tint : "#1c2640"; g.globalAlpha = on ? 0.75 + r() * 0.25 : 0.9; g.fillRect(i * cw + cw * 0.18, j * ch + ch * 0.2, cw * 0.64, ch * 0.6); } g.globalAlpha = 1; }, { wrap: true });
}
export const skylineTex = (night = false) => canvasTex(1024, 256, (g, w, h) => {
  const r = rng(21), sky = g.createLinearGradient(0, 0, 0, h); if (night) { sky.addColorStop(0, "#0a1030"); sky.addColorStop(1, "#37508f"); } else { sky.addColorStop(0, "#8ec9ff"); sky.addColorStop(1, "#e9f6ff"); }
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  for (let layer = 0; layer < 2; layer++) { let x = 0; while (x < w) { const bw = 40 + r() * 70, bh = 50 + r() * (layer ? 90 : 140); g.fillStyle = layer ? (night ? "#1a2550" : "#a9b9d6") : (night ? "#0f1838" : "#8b9bbd"); g.fillRect(x, h - bh, bw, bh); if (night || layer === 0) for (let k = 0; k < 14; k++) { g.fillStyle = night ? "rgba(255,226,150,.85)" : "rgba(255,255,255,.35)"; g.fillRect(x + 6 + r() * (bw - 14), h - bh + 6 + r() * (bh - 14), 4, 6); } x += bw + 4; } }
}, { wrap: false });
export const screenTex = (hue = 215) => canvasTex(256, 160, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, `hsl(${hue},80%,62%)`); gr.addColorStop(1, `hsl(${hue + 50},80%,40%)`); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = "rgba(255,255,255,.85)"; g.fillRect(14, 14, w * 0.5, 12); for (let i = 0; i < 5; i++) g.fillRect(14, 40 + i * 22, w * (0.3 + 0.12 * ((i * 3) % 4)), 9); g.fillStyle = "rgba(255,255,255,.35)"; g.fillRect(w * 0.62, 40, w * 0.3, h * 0.6); }, { wrap: false });
export const bokehTex = (night = true) => canvasTex(512, 256, (g, w, h) => { const r = rng(9); g.fillStyle = night ? "#140f24" : "#bcd8f0"; g.fillRect(0, 0, w, h); for (let i = 0; i < 70; i++) { const x = r() * w, y = h * 0.25 + r() * h * 0.7, rad = 8 + r() * 26; const gr = g.createRadialGradient(x, y, 0, x, y, rad); const c = ["255,190,110", "255,120,180", "110,200,255", "255,240,170"][i % 4]; gr.addColorStop(0, `rgba(${c},.85)`); gr.addColorStop(1, `rgba(${c},0)`); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill(); } }, { wrap: false });
export const signTex = (label, a, b) => canvasTex(256, 128, (g, w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, a); gr.addColorStop(1, b); g.fillStyle = gr; g.fillRect(0, 0, w, h); g.fillStyle = "rgba(255,255,255,.92)"; g.font = "900 54px Vazirmatn, Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(label, w / 2, h / 2 + 3); }, { wrap: false });
export function skyTexture(stops) {
  const c = document.createElement("canvas"); c.width = 4; c.height = 256; const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
  stops.forEach((s, i) => gr.addColorStop(i / Math.max(1, stops.length - 1), s)); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// ---------- lighting moods (AI can pick one per scene) ----------
export const MOODS = {
  day: { sky: ["#5aa9ff", "#a9d6ff", "#f2fbff"], fog: "#d6ecff", fogN: 16, fogF: 60, hemi: ["#e6f4ff", "#b9a98c", 2.3], sun: ["#fff0d2", 3.6, [4, 8, 6]], rim: ["#cfe6ff", 1.4], env: 0.55, exp: 1.05, lamps: false, bright: 1 },
  sunset: { sky: ["#4a4fc0", "#ff8f6e", "#ffd9a0"], fog: "#f4bd94", fogN: 12, fogF: 50, hemi: ["#ffd3aa", "#7a5870", 1.9], sun: ["#ffad70", 3.2, [-7, 3.4, 5]], rim: ["#ff9a6a", 2.0], env: 0.4, exp: 1.1, lamps: true, bright: 0.9 },
  night: { sky: ["#040716", "#10204f", "#27407f"], fog: "#0f1a3d", fogN: 10, fogF: 44, hemi: ["#5a74c8", "#1c2036", 1.5], sun: ["#8aa6ff", 1.4, [-4, 7, 5]], rim: ["#6f8cff", 2.2], env: 0.18, exp: 1.2, lamps: true, bright: 0.6 },
  neon: { sky: ["#0d0220", "#2a0b57", "#7a1fb0"], fog: "#1e0a3f", fogN: 9, fogF: 40, hemi: ["#9a7bff", "#1d0c38", 1.7], sun: ["#ff6bd6", 1.9, [-5, 5, 5]], rim: ["#35e0ff", 3.0], env: 0.25, exp: 1.15, lamps: true, bright: 0.7 },
  warm: { sky: ["#3a2418", "#6b4430", "#a56d45"], fog: "#3d281c", fogN: 10, fogF: 40, hemi: ["#ffdcb5", "#4a3020", 1.9], sun: ["#ffc98a", 2.2, [3, 6, 5]], rim: ["#ffb877", 1.8], env: 0.3, exp: 1.15, lamps: true, bright: 0.85 }
};
export const DEFAULT_MOOD = { room: "day", street: "sunset", park: "day", cafe: "warm", office: "day", mall: "neon" };
