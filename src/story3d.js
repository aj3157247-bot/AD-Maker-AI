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

export function drawFloor3D(ctx, cam, t, col = "#5a4a78") {
  const P = (x, z) => project(cam, x, 0, z), z0 = -125, z1 = 300, xs = 900;
  const a = P(-xs, z0), b = P(xs, z0), c = P(xs, z1), d = P(-xs, z1);
  const g = ctx.createLinearGradient(0, a.y, 0, d.y); g.addColorStop(0, shade(col, 0.1)); g.addColorStop(0.35, col); g.addColorStop(1, shade(col, -0.6));
  ctx.save(); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.lineTo(d.x, d.y); ctx.closePath(); ctx.fillStyle = g; ctx.fill(); ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,.1)"; ctx.lineWidth = Math.max(1, cam.W / 540);
  for (let x = -xs; x <= xs; x += 40) { const p = P(x, z0), q = P(x, z1); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
  for (let z = z0; z <= z1; z += 40) { const p = P(-xs, z), q = P(xs, z); ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke(); }
  ctx.restore();
}

// ---------- 3D sets: every setting is built from boxes, planes and spheres in world space ----------
export function drawSet3D(ctx, cam, setting, t, W, H) {
  const items = [], P = (x, y, z) => project(cam, x, y, z);
  const quad = (pts, col, k = 0, d0) => { const q = pts.map(p => P(...p)); items.push({ d: d0 ?? q.reduce((a, p) => a + p.d, 0) / 4, f() { ctx.fillStyle = shade(col, k); ctx.beginPath(); ctx.moveTo(q[0].x, q[0].y); for (let i = 1; i < 4; i++) ctx.lineTo(q[i].x, q[i].y); ctx.closePath(); ctx.fill(); } }); };
  const box = (x, y, z, w, h, d, col) => { // centre-bottom anchored
    const x0 = x - w / 2, x1 = x + w / 2, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2, c = P(x, y + h / 2, z);
    quad([[x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1]], col, 0, c.d - d / 2);
    quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], col, 0.16, c.d - d / 2 + 0.1);
    if (c.x < cam.cx) quad([[x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1]], col, -0.3, c.d - d / 2 + 0.1);
    else quad([[x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0]], col, -0.2, c.d - d / 2 + 0.1);
  };
  const ball = (x, y, z, r, col) => { const p = P(x, y, z); items.push({ d: p.d, f() { const R = r * p.s, g = ctx.createRadialGradient(p.x - R * 0.35, p.y - R * 0.4, R * 0.1, p.x, p.y, R); g.addColorStop(0, shade(col, 0.3)); g.addColorStop(0.6, col); g.addColorStop(1, shade(col, -0.45)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, TAU); ctx.fill(); } }); };
  const glow = (x, y, z, r, col) => { const p = P(x, y, z); items.push({ d: p.d - 1, f() { const R = r * p.s, g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R); g.addColorStop(0, col); g.addColorStop(1, "rgba(255,230,160,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, R, 0, TAU); ctx.fill(); } }); };
  const plant = (x, z, sc = 1) => { box(x, 0, z, 22 * sc, 26 * sc, 22 * sc, "#b8613a"); [[0, 48, 0, 20], [-10, 42, 4, 15], [11, 44, -2, 16], [2, 60, 2, 13]].forEach(a => ball(x + a[0] * sc, a[1] * sc, z + a[2] * sc, a[3] * sc, "#3f9a5c")); };
  const wall = (col, z = -125) => quad([[-900, 0, z], [900, 0, z], [900, 520, z], [-900, 520, z]], col, 0, 900);
  const gridWin = (x, y, z, w, h, cols, rows, col, lit) => { const gw = w / cols, gh = h / rows; for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) { const on = ((i * 7 + j * 3 + Math.floor(x)) % 5) < lit; quad([[x + i * gw + 2, y + j * gh + 2, z + 0.5], [x + (i + 1) * gw - 2, y + j * gh + 2, z + 0.5], [x + (i + 1) * gw - 2, y + (j + 1) * gh - 2, z + 0.5], [x + i * gw + 2, y + (j + 1) * gh - 2, z + 0.5]], on ? "#ffe9a8" : col, 0, 800); } };
  const sky = (a, b) => { const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, a); g.addColorStop(1, b); ctx.fillStyle = g; ctx.fillRect(-W, -H, W * 3, H * 3); };
  const floorCol = { room: "#7a5642", street: "#33364a", park: "#4a9a52", cafe: "#6b4331", office: "#8b90a6", mall: "#cfcadf" }[setting] || "#5a4a78";
  if (setting === "room") {
    sky("#f2d9c0", "#e8c9ad"); wall("#e6c7a8");
    quad([[-100, 130, -124], [-8, 130, -124], [-8, 250, -124], [-100, 250, -124]], "#8ec5ff", 0, 801); quad([[-100, 130, -124], [-8, 130, -124], [-8, 250, -124], [-100, 250, -124]], "#ffffff", -0.5, 800);
    [[-104, -100], [-12, -8]].forEach(a => box((a[0] + a[1]) / 2, 120, -122, 12, 140, 4, "#d4506a")); box(-54, 190, -123, 92, 4, 3, "#ffffff"); box(-54, 130, -123, 92, 4, 3, "#ffffff");
    box(56, 150, -123, 34, 44, 3, "#ffffff"); box(56, 153, -121.5, 28, 36, 2, "#7c8ed8"); box(104, 140, -123, 24, 52, 3, "#ffffff"); box(104, 143, -121.5, 18, 44, 2, "#e98a5e");
    box(-20, 0, -95, 150, 36, 46, "#6a7fd1"); box(-20, 30, -112, 150, 44, 14, "#5a6fc1"); plant(118, -70, 1.1); glow(-54, 190, -118, 190, "rgba(255,244,214,.35)");
  } else if (setting === "street") {
    sky("#7ab8f0", "#fbe3c0"); [[-150, 200, 90, "#6b5b95"], [-30, 300, 110, "#44506b"], [95, 240, 100, "#8e5b70"], [220, 330, 120, "#3b6b86"], [-270, 260, 100, "#7a6a50"]].forEach(a => { box(a[0], 0, -170, a[2], a[1], 60, a[3]); gridWin(a[0] - a[2] / 2 + 4, 30, -139.5, a[2] - 8, a[1] - 50, 4, Math.round(a[1] / 45), "#2a3b55", 3); });
    box(0, 0, -100, 900, 8, 26, "#b9b4c2"); [-110, 120].forEach(x => { box(x, 0, -98, 4, 150, 4, "#555a66"); glow(x, 152, -98, 60, "rgba(255,230,160,.8)"); ball(x, 152, -98, 7, "#fff1b8"); });
    const cx = ((t * 40) % 600) - 300; box(cx, 0, -45, 90, 24, 34, "#d94a4a"); box(cx + 4, 24, -45, 52, 18, 30, "#e86a6a"); ball(cx - 26, 2, -29, 9, "#222"); ball(cx + 28, 2, -29, 9, "#222");
  } else if (setting === "park") {
    sky("#8fd0ff", "#e6f6ff"); [-220, -60, 140, 250].forEach((x, i) => { ball(x, 20, -190, 90 + i * 12, "#5fb86a"); }); 
    [-130, 70, 190].forEach((x, i) => { box(x, 0, -110 + i * 10, 14, 90, 14, "#7a5232"); [[0, 120, 0, 44], [-26, 98, 4, 32], [28, 102, -3, 34]].forEach(a => ball(x + a[0], a[1], -110 + i * 10 + a[2], a[3], i % 2 ? "#3f9a5c" : "#52b06a")); });
    for (let i = 0; i < 4; i++) { const cx = ((t * 6 + i * 150) % 700) - 350; [[0, 0, 22], [24, 4, 17], [-24, 3, 16]].forEach(a => ball(cx + a[0], 330 + i * 18 + a[1], -190, a[2], "#ffffff")); }
    box(10, 0, -72, 110, 6, 28, "#8a5a36"); box(10, 20, -84, 110, 26, 6, "#8a5a36");
  } else if (setting === "cafe") {
    sky("#4a3228", "#3a261f"); wall("#7a4f3a");
    box(10, 0, -105, 300, 52, 28, "#4a2c20"); box(10, 52, -105, 306, 5, 32, "#d9a066"); [-90, -30, 30, 90].forEach(x => box(x, 56, -100, 14, 16, 10, "#e8e1d6"));
    [-90, -20, 55, 120].forEach((x, i) => { box(x, 190, -120, 2, 90, 2, "#222"); ball(x, 188, -120, 11, "#ffd88a"); glow(x, 188, -118, 80, "rgba(255,210,120,.55)"); });
    quad([[-130, 120, -124], [-30, 120, -124], [-30, 230, -124], [-130, 230, -124]], "#f0b96b", 0, 801); box(-80, 120, -122, 104, 4, 3, "#2b1b14"); box(-80, 226, -122, 104, 4, 3, "#2b1b14"); box(-80, 120, -122, 4, 110, 3, "#2b1b14"); box(-80, 120, -122, 4, 110, 3, "#2b1b14");
    box(115, 0, -80, 30, 34, 30, "#8a5a36"); box(115, 34, -80, 44, 4, 44, "#d9a066"); plant(-125, -85);
  } else if (setting === "office") {
    sky("#cfd6e6", "#e9edf6"); wall("#dfe4ef");
    quad([[-140, 110, -124], [140, 110, -124], [140, 300, -124], [-140, 300, -124]], "#a8d4ff", 0, 801); [-47, 47].forEach(x => box(x, 110, -122, 3, 190, 3, "#aab2c4"));
    box(-70, 0, -85, 90, 40, 40, "#8a6a4a"); box(-70, 40, -92, 36, 26, 4, "#222"); box(-70, 40, -92.5, 30, 20, 1, "#6fb7ff"); box(60, 0, -85, 90, 40, 40, "#8a6a4a"); box(60, 40, -92, 36, 26, 4, "#222"); box(60, 40, -92.5, 30, 20, 1, "#9be0a8"); plant(122, -100, 0.9);
  } else {
    sky("#2a2442", "#4a3a6a"); wall("#3a3158");
    [-120, 0, 120].forEach((x, i) => { box(x, 0, -118, 100, 150, 8, ["#d94a7a", "#4aa3d9", "#e8b04a"][i]); quad([[x - 40, 40, -113.5], [x + 40, 40, -113.5], [x + 40, 130, -113.5], [x - 40, 130, -113.5]], "#fff6dc", -0.1, 790); });
    [-100, 100].forEach(x => box(x, 0, -60, 20, 260, 20, "#e3def2")); [-90, 0, 90].forEach(x => { ball(x, 300, -100, 9, "#fff"); glow(x, 300, -100, 120, "rgba(255,240,200,.45)"); });
  }
  drawFloor3D(ctx, cam, t, floorCol);
  items.sort((a, b) => b.d - a.d); items.forEach(i => i.f());
}

// returns the on-screen height (px above groundY) of the character
export function drawChar3D(ctx, cam, ch, st, groundY) {
  const type = ch.type, h = (H3[type] || 170) * (ch.sk || 1), t = st.t, dressy = type === "woman" || type === "girl";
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
    if (ch.beard && type === "man") sphere(0, headY - hr * 0.86, hr * 0.46, hr * 0.36, ch.age === "old" ? "#e4e4ec" : "#4a3428");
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
