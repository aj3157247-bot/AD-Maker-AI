// Real 3D for the story animation (no dependencies): world-space geometry, orbit camera with perspective,
// Lambert-lit spheres / capsules / cones, depth sorting, a perspective floor and floor reflections.
const TAU = Math.PI * 2;
const H3 = { man: 172, woman: 160, boy: 138, girl: 128, child: 102 };
const hexv = h => { const s = String(h || "#888888").replace("#", ""); return [parseInt(s.slice(0, 2), 16) || 0, parseInt(s.slice(2, 4), 16) || 0, parseInt(s.slice(4, 6), 16) || 0]; };
const shade = (c, k) => { const [r, g, b] = hexv(c); const f = v => Math.max(0, Math.min(255, Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k)))); return `rgb(${f(r)},${f(g)},${f(b)})`; };

export function makeCamera(W, H, groundY, yaw, pitch, dist) {
  const F = H * 1.43;
  const cam = { W, H, F, yaw, pitch, D: dist, cx: W / 2, cy: 0, ty: 88 };
  const p0 = project(cam, 0, 0, 0); cam.cy = groundY - p0.y; // feet of the origin land on groundY
  return cam;
}
function project(cam, x, y, z) {
  y -= cam.ty;
  const cY = Math.cos(cam.yaw), sY = Math.sin(cam.yaw), cP = Math.cos(cam.pitch), sP = Math.sin(cam.pitch);
  const x1 = x * cY + z * sY, z1 = -x * sY + z * cY;
  const y2 = y * cP - z1 * sP, z2 = y * sP + z1 * cP;
  const d = Math.max(30, cam.D - z2), s = cam.F / d;
  return { x: cam.cx + x1 * s, y: cam.cy - y2 * s, s, d };
}

export function drawFloor3D(ctx, cam, t, tint = "rgba(70,60,120,") {
  const P = (x, z) => project(cam, x, 0, z), z0 = -70, z1 = 260, xs = 520;
  const a = P(-xs, z0), b = P(xs, z0), c = P(xs, z1), d = P(-xs, z1);
  const g = ctx.createLinearGradient(0, a.y, 0, d.y); g.addColorStop(0, tint + ".10)"); g.addColorStop(0.25, tint + ".55)"); g.addColorStop(1, "rgba(8,9,24,.92)");
  ctx.save(); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.clip();
  ctx.strokeStyle = "rgba(190,170,255,.22)"; ctx.lineWidth = Math.max(1, cam.W / 540);
  for (let x = -xs; x <= xs; x += 40) { const p = P(x, z0), q = P(x, z1); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
  const off = (t * 14) % 40;
  for (let z = z0 - 40 + off; z <= z1; z += 40) { const p = P(-xs, z), q = P(xs, z); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
  ctx.restore();
}

// returns the on-screen height (px above groundY) of the character
export function drawChar3D(ctx, cam, ch, st, groundY) {
  const type = ch.type, h = H3[type] || 170, t = st.t, dressy = type === "woman" || type === "girl";
  const wx = ((st.x / cam.W) - 0.5) * 230, wz = st.z || 0;
  const face = (st.look || 0) * 0.3 + (cam.yaw * 0.5), cf = Math.cos(face), sf = Math.sin(face);
  const walkP = st.walk ? Math.sin(t * 10) : 0, idle = Math.sin(t * 2 + ch.ph) * 0.012 * h;
  const hr = h * 0.15;
  const hairC = ch.hair, skin = ch.skin, outfit = ch.outfit, pants = ch.pants;
  let topY = 0;
  const run = flip => {
    const items = [];
    const W3 = (lx, ly, lz) => { const X = lx * cf + lz * sf, Z = -lx * sf + lz * cf; return [wx + X, flip * (ly + (flip > 0 ? idle : 0)), wz + Z]; };
    const S = (lx, ly, lz) => { const w = W3(lx, ly, lz); return project(cam, w[0], w[1], w[2]); };
    const sphere = (lx, ly, lz, r, col, extra) => { const p = S(lx, ly, lz); items.push({ d: p.d, f() { const R = r * p.s, g = ctx.createRadialGradient(p.x - R * 0.35, p.y - R * 0.4, R * 0.1, p.x, p.y, R * 1.02); g.addColorStop(0, shade(col, 0.35)); g.addColorStop(0.55, col); g.addColorStop(1, shade(col, -0.45)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, TAU); ctx.fill(); if (extra) extra(p, R); } }); return p; };
    const cap = (a, b, ra, rb, col) => { const p = S(...a), q = S(...b); items.push({ d: (p.d + q.d) / 2 - 0.5, f() { const w1 = ra * 2 * p.s, w2 = rb * 2 * q.s, dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, k = (nx * -0.6 + ny * -0.8);
      ctx.lineCap = "round"; ctx.strokeStyle = shade(col, -0.4); ctx.lineWidth = (w1 + w2) / 2 * 1.04; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = (w1 + w2) / 2 * 0.78; ctx.beginPath(); ctx.moveTo(p.x + nx * k * w1 * 0.1, p.y + ny * k * w1 * 0.1); ctx.lineTo(q.x + nx * k * w2 * 0.1, q.y + ny * k * w2 * 0.1); ctx.stroke();
      ctx.strokeStyle = shade(col, 0.32); ctx.lineWidth = (w1 + w2) / 2 * 0.22; ctx.beginPath(); ctx.moveTo(p.x + nx * k * w1 * 0.26, p.y + ny * k * w1 * 0.26); ctx.lineTo(q.x + nx * k * w2 * 0.26, q.y + ny * k * w2 * 0.26); ctx.stroke(); } }); };
    const cone = (ya, yb, ra, rb, col) => { const p = S(0, ya, 0), q = S(0, yb, 0); items.push({ d: (p.d + q.d) / 2, f() { const r1 = ra * p.s, r2 = rb * q.s, g = ctx.createLinearGradient(q.x - r2, 0, q.x + r2, 0); g.addColorStop(0, shade(col, 0.25)); g.addColorStop(0.5, col); g.addColorStop(1, shade(col, -0.45));
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(p.x - r1, p.y); ctx.lineTo(q.x - r2, q.y); ctx.ellipse(q.x, q.y, r2, r2 * 0.32, 0, Math.PI, 0, true); ctx.lineTo(p.x + r1, p.y); ctx.closePath(); ctx.fill(); } }); };

    const hipY = h * 0.4, shY = h * 0.64, headY = shY + h * 0.02 + hr * 1.05;
    // legs + shoes
    [-1, 1].forEach(sd => { const sw = walkP * sd * h * 0.1, foot = [sd * h * 0.06, h * 0.03, sw], hip = [sd * h * 0.055, hipY, 0], knee = [sd * h * 0.06, hipY * 0.5, sw * 0.5 + h * 0.02];
      cap(hip, knee, h * 0.062, h * 0.055, pants); cap(knee, foot, h * 0.055, h * 0.048, pants); sphere(foot[0], foot[1], foot[2] + h * 0.03, h * 0.062, "#2a2438"); });
    if (dressy) cone(hipY + h * 0.04, h * 0.14, h * 0.095, h * (type === "woman" ? 0.2 : 0.17), outfit);
    cap([0, hipY, 0], [0, shY - h * 0.02, 0], h * (dressy ? 0.105 : 0.125), h * 0.125, outfit);
    // arms
    [-1, 1].forEach(sd => {
      const sh = [sd * h * 0.165, shY - h * 0.02, 0]; let hand = [sd * h * 0.18, hipY * 0.98, h * 0.02 + walkP * -sd * h * 0.05];
      if (st.speaking) { const side = st.gestureSide || 1; if (sd === side) hand = [sd * h * 0.2, shY - h * 0.1 + (st.amp || 0) * h * 0.08 + Math.sin(t * 5) * h * 0.02, h * 0.17]; }
      if (st.pointUp && sd === (st.gestureSide || 1)) hand = [sd * h * 0.2, shY + h * 0.2, h * 0.1];
      const el = [(sh[0] + hand[0]) / 2 + sd * h * 0.03, (sh[1] + hand[1]) / 2 - h * 0.03, (sh[2] + hand[2]) / 2 + h * 0.02];
      cap(sh, el, h * 0.052, h * 0.046, outfit); cap(el, hand, h * 0.046, h * 0.038, skin); sphere(hand[0], hand[1], hand[2], h * 0.05, skin);
    });
    // head + hair/scarf + face
    const hp = [0, headY, 0];
    const scarf = st.hijab && dressy;
    if (scarf) { sphere(0, headY - hr * 0.1, -hr * 0.08, hr * 1.3, ch.scarf || "#d6407a"); cap([0, headY - hr * 0.9, 0], [0, shY - h * 0.02, h * 0.01], hr * 1.0, h * 0.13, ch.scarf || "#d6407a"); }
    else {
      sphere(0, headY + hr * 0.12, -hr * 0.16, hr * 1.1, hairC);
      if (type === "woman") cap([0, headY, -hr * 0.6], [0, shY - h * 0.12, -hr * 0.5], hr * 0.95, hr * 0.8, hairC);
      if (type === "girl") [-1, 1].forEach(sd => cap([sd * hr * 0.9, headY - hr * 0.2, -hr * 0.1], [sd * hr * 1.05, shY - h * 0.08, 0], hr * 0.28, hr * 0.2, hairC));
    }
    sphere(0, headY, 0, hr, skin);
    if (ch.beard && type === "man") sphere(0, headY - hr * 0.78, hr * 0.5, hr * 0.46, shade(hairC, 0.2));
    const open = st.speaking ? Math.min(1, (st.amp || 0) * 1.4) : 0;
    [-1, 1].forEach(sd => { const e = S(sd * hr * 0.38, headY + hr * 0.12, hr * 0.9); items.push({ d: e.d - hr * 0.9 * e.s / cam.F * 0 - 0.3, f() { const R = hr * 0.2 * e.s; ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(e.x, e.y, R, R * 1.15, 0, 0, TAU); ctx.fill(); ctx.fillStyle = "#1f1a2e"; ctx.beginPath(); ctx.arc(e.x + (st.look || 0) * R * 0.25, e.y, R * 0.55, 0, TAU); ctx.fill(); } }); });
    const m = S(0, headY - hr * 0.38, hr * 0.92);
    items.push({ d: m.d - 0.4, f() { const R = hr * 0.22 * m.s; ctx.fillStyle = open > 0.1 ? "#7a1f35" : "rgba(120,40,60,.9)"; ctx.beginPath(); ctx.ellipse(m.x, m.y, R * (1 + open * 0.2), Math.max(R * 0.12, R * (0.12 + open * 0.7)), 0, 0, TAU); ctx.fill(); if (open < 0.1) { ctx.strokeStyle = "#7a1f35"; ctx.lineWidth = R * 0.25; ctx.beginPath(); ctx.arc(m.x, m.y - R * 0.2, R * 0.8, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke(); } } });
    if (flip > 0) topY = S(0, headY + hr * 1.3, 0).y;
    items.sort((a, b) => b.d - a.d); return items;
  };
  // soft contact shadow, then the mirrored reflection, then the figure
  const c0 = project(cam, wx, 0, wz); ctx.save(); ctx.fillStyle = "rgba(0,0,0,.32)"; ctx.beginPath(); ctx.ellipse(c0.x, c0.y, h * 0.3 * c0.s, h * 0.07 * c0.s, 0, 0, TAU); ctx.fill(); ctx.restore();
  ctx.save(); ctx.beginPath(); ctx.rect(0, c0.y, cam.W, cam.H); ctx.clip(); ctx.globalAlpha = 0.16; run(-1).forEach(i => i.f()); ctx.restore();
  run(1).forEach(i => i.f());
  return Math.max(10, groundY - topY);
}
