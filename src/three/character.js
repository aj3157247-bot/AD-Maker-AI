// A fully rigged stylised 3D character built from primitives: skeleton of joints, face with
// blinking eyes, brows, lip-sync mouth, hair/hijab styles and emotion + gesture animation.
import * as THREE from "three";
import { mat, clamp, lerp, damp, wrapPi, TAU, canvasTex } from "./util.js";
let _shadowTex = null;
const shadowTex = () => _shadowTex || (_shadowTex = canvasTex(128, 128, (g, w, h) => { const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); r.addColorStop(0, "rgba(0,0,0,.85)"); r.addColorStop(0.55, "rgba(0,0,0,.35)"); r.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = r; g.fillRect(0, 0, w, h); }, { wrap: false }));

const PROFILE = {
  man: { h: 1.76, hs: 1.1, sw: 1.0, th: 1.0 },
  woman: { h: 1.64, hs: 1.12, sw: 0.86, th: 0.88 },
  boy: { h: 1.42, hs: 1.22, sw: 0.8, th: 0.8 },
  girl: { h: 1.32, hs: 1.24, sw: 0.74, th: 0.74 },
  child: { h: 1.02, hs: 1.42, sw: 0.66, th: 0.7 }
};
export const charHeight = type => (PROFILE[type] || PROFILE.man).h;

// hanging segment: pivot at its top, mesh spans 0 → -L
const seg = (L, r, m, sx = 1, sz = 1) => { const g = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.001, L - 2 * r), 6, 14), m); g.position.y = -L / 2; g.scale.set(sx, 1, sz); return g; };
const ball = (r, m, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) => { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 22, 16), m); s.position.set(x, y, z); s.scale.set(sx, sy, sz); return s; };

const EMO = {
  neutral: { smile: 0.18, brow: 0, browIn: 0, eye: 1, hx: 0, hz: 0, lean: 0, o: 0 },
  happy: { smile: 0.95, brow: 0.28, browIn: 0, eye: 0.86, hx: -0.04, hz: 0.04, lean: 0.03, o: 0 },
  sad: { smile: -0.75, brow: -0.1, browIn: 0.75, eye: 0.82, hx: 0.24, hz: -0.05, lean: 0.1, o: 0 },
  surprised: { smile: 0.05, brow: 1, browIn: 0, eye: 1.3, hx: -0.1, hz: 0, lean: -0.06, o: 0.55 },
  thinking: { smile: -0.08, brow: 0.2, browIn: 0.15, eye: 0.9, hx: 0.05, hz: 0.18, lean: 0.02, o: 0 },
  worried: { smile: -0.5, brow: 0.22, browIn: 0.9, eye: 1.08, hx: 0.1, hz: -0.04, lean: 0.06, o: 0 },
  excited: { smile: 1, brow: 0.7, browIn: 0, eye: 1.12, hx: -0.08, hz: 0.05, lean: 0.04, o: 0.1 }
};

export function buildCharacter(ch, { hijab = true } = {}) {
  const P = PROFILE[ch.type] || PROFILE.man, h = P.h, dressy = ch.type === "woman" || ch.type === "girl";
  const skinM = mat(ch.skin, { roughness: 0.55, emissive: ch.skin, emissiveIntensity: 0.07 }), outfitM = mat(ch.outfit, { roughness: 0.72 }), pantsM = mat(ch.pants, { roughness: 0.8 });
  const hairM = mat(ch.hair, { roughness: 0.4, metalness: 0.08 }), shoeM = mat("#232633", { roughness: 0.45 });
  const darkM = mat("#1c1626", { roughness: 0.3 }), whiteM = mat("#ffffff", { roughness: 0.25 });
  const scarfOn = hijab && dressy, scarfM = mat(ch.scarf || "#d6407a", { roughness: 0.8 });
  const hipY = h * 0.5, shY = h * 0.81, hr = h * 0.085 * P.hs, neckH = h * 0.032, tr = h * 0.098 * P.th;
  const longSleeve = scarfOn || ch.type === "man" && ch.sleeves;
  const root = new THREE.Group(), body = new THREE.Group(), hips = new THREE.Group(), torso = new THREE.Group();
  root.add(body); body.add(hips); hips.position.y = hipY; hips.add(torso);
  const rig = { root, body, hips, torso, h, hr, legs: [], arms: [], pose: {}, ph: ch.ph || 0, scarfOn };

  // ---- legs
  const thigh = hipY * 0.5, shin = hipY * 0.47, lr = h * 0.033 * P.th;
  [1, -1].forEach(sd => {
    const hip = new THREE.Group(); hip.position.set(sd * h * 0.052 * P.sw * 1.3, 0, 0); hips.add(hip);
    const legM = dressy && !scarfOn ? skinM : pantsM;
    hip.add(seg(thigh, lr * 1.08, legM));
    const knee = new THREE.Group(); knee.position.y = -thigh; hip.add(knee); knee.add(seg(shin, lr, legM));
    const foot = ball(lr * 1.1, shoeM, 0, -shin, lr * 1.2, 1.1, 0.8, 2.1); knee.add(foot);
    rig.legs.push({ hip, knee, sd });
  });
  // pelvis + skirt
  hips.add(ball(tr * 1.02, ch.type === "woman" || ch.type === "girl" ? outfitM : pantsM, 0, 0, 0, 1.18, 0.7, 0.85));
  if (dressy) {
    const len = ch.type === "woman" ? hipY * (scarfOn ? 0.95 : 0.7) : hipY * 0.55;
    const sk = new THREE.Mesh(new THREE.CylinderGeometry(tr * 1.0, tr * (ch.type === "woman" ? 2.1 : 2.3), len, 28, 1, true), outfitM);
    sk.material = outfitM.clone(); sk.material.side = THREE.DoubleSide; sk.position.y = -len / 2 + tr * 0.2; hips.add(sk);
  }

  // ---- torso (pivot at pelvis, leans/twists)
  const chestL = shY - hipY;
  const prof = [[0.001, 0], [0.78, 0.0], [0.86, 0.18], [0.96, 0.42], [1.04, 0.66], [1.02, 0.84], [0.8, 0.95], [0.46, 0.99], [0.3, 1.0], [0.001, 1.0]].map(q => new THREE.Vector2(q[0] * tr, q[1] * chestL));
  const chestMesh = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), outfitM); chestMesh.scale.set(1.12 * P.sw + 0.12, 1, 0.74); torso.add(chestMesh);
  const belt = new THREE.Mesh(new THREE.TorusGeometry(tr * 0.95, tr * 0.07, 8, 28), mat(ch.type === "man" ? "#3a2a22" : "#ffffff", { roughness: 0.6 })); belt.rotation.x = Math.PI / 2; belt.position.y = tr * 0.35; belt.scale.set(1.15 * P.sw + 0.12, 0.8, 1); torso.add(belt);
  if (ch.type === "man" || ch.type === "boy") { // collar
    const col = new THREE.Mesh(new THREE.TorusGeometry(hr * 0.4, hr * 0.085, 10, 24), mat("#f4f4f8", { roughness: 0.6 })); col.rotation.x = Math.PI / 2; col.position.set(0, chestL - tr * 0.04, tr * 0.06); col.scale.set(1.2, 1, 1.0); torso.add(col);
    if (ch.tie) { const tie = new THREE.Mesh(new THREE.BoxGeometry(tr * 0.22, tr * 1.3, tr * 0.08), mat(ch.tie)); tie.position.set(0, chestL - tr * 0.8, tr * 0.62); torso.add(tie); }
  }
  // neck
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(hr * 0.3, hr * 0.34, neckH + hr * 0.5, 16), skinM); neck.position.y = chestL + neckH * 0.3; torso.add(neck);

  // ---- arms
  const ua = h * 0.165, fa = h * 0.15, ar = h * 0.029 * P.th;
  [1, -1].forEach(sd => {
    const sh = new THREE.Group(); sh.position.set(sd * (tr * (1.12 * P.sw + 0.12) + ar * 0.6), chestL - tr * 0.45, 0); torso.add(sh);
    sh.add(ball(ar * 1.35, outfitM));
    sh.add(seg(ua, ar * 1.06, outfitM));
    const el = new THREE.Group(); el.position.y = -ua; sh.add(el);
    el.add(seg(fa, ar * 0.92, longSleeve ? outfitM : skinM));
    const hand = ball(ar * 1.12, skinM, 0, -fa - ar * 0.3, 0, 0.9, 1.15, 0.7); el.add(hand);
    const thumb = ball(ar * 0.45, skinM, sd * -ar * 0.7, -fa - ar * 0.1, ar * 0.5); el.add(thumb);
    rig.arms.push({ sh, el, sd });
  });

  // ---- head
  const hp = new THREE.Group(); hp.position.y = chestL + neckH; torso.add(hp);
  const head = new THREE.Group(); head.position.y = hr * 0.95; hp.add(head);
  head.add(ball(hr, skinM, 0, 0, 0, 0.93, 1.07, 0.97));
  head.add(ball(hr * 0.6, skinM, 0, -hr * 0.55, hr * 0.28, 1.0, 0.75, 0.8)); // jaw/chin volume
  [-1, 1].forEach(sd => head.add(ball(hr * 0.17, skinM, sd * hr * 0.9, -hr * 0.02, -hr * 0.04, 0.5, 1, 0.8)));
  head.add(ball(hr * 0.095, mat(ch.skin, { roughness: 0.5 }), 0, -hr * 0.12, hr * 0.94, 1, 0.95, 0.9)); // nose
  if (!scarfOn || true) [-1, 1].forEach(sd => { const bl = new THREE.Mesh(new THREE.CircleGeometry(hr * 0.15, 16), new THREE.MeshBasicMaterial({ color: "#ff7a90", transparent: true, opacity: dressy || P.hs > 1.1 ? 0.3 : 0.14, depthWrite: false })); bl.position.set(sd * hr * 0.5, -hr * 0.22, hr * 0.8); bl.rotation.y = sd * 0.55; head.add(bl); });

  // eyes
  const eyes = [];
  [1, -1].forEach(sd => {
    const g = new THREE.Group(); g.position.set(sd * hr * 0.36, hr * 0.12, hr * 0.8); head.add(g);
    g.add(ball(hr * 0.235, whiteM, 0, 0, 0, 1, 1.1, 0.62));
    const iris = new THREE.Group(); g.add(iris);
    iris.add(ball(hr * 0.14, mat(ch.eyes || "#4a3322", { roughness: 0.2 }), 0, 0, hr * 0.1, 1, 1, 0.5));
    iris.add(ball(hr * 0.07, darkM, 0, 0, hr * 0.14, 1, 1, 0.5));
    iris.add(ball(hr * 0.042, new THREE.MeshBasicMaterial({ color: "#ffffff" }), hr * 0.055, hr * 0.06, hr * 0.17));
    const lash = new THREE.Mesh(new THREE.TorusGeometry(hr * 0.225, hr * (dressy ? 0.024 : 0.015), 6, 18, Math.PI * 0.9), dressy ? darkM : hairM); lash.rotation.z = Math.PI * 0.05; lash.position.set(0, hr * 0.02, hr * 0.1); g.add(lash);
    const lid = ball(hr * 0.215, skinM, 0, hr * 0.02, 0, 1, 1.12, 0.66); lid.scale.y = 0.001; g.add(lid);
    eyes.push({ g, iris, lid, sd });
  });
  const brows = [1, -1].map(sd => { const b = new THREE.Mesh(new THREE.CapsuleGeometry(hr * 0.034, hr * 0.2, 4, 8), hairM); b.rotation.z = Math.PI / 2; const g = new THREE.Group(); g.position.set(sd * hr * 0.36, hr * 0.42, hr * 0.8); g.add(b); head.add(g); return { g, sd }; });
  // mouth
  const mouth = new THREE.Group(); mouth.position.set(0, -hr * 0.4, hr * 0.84); head.add(mouth);
  const inner = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), mat("#5b1626", { roughness: 0.4 })); inner.scale.set(hr * 0.17, 0.001, hr * 0.05); mouth.add(inner);
  const tongue = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), mat("#e0607a", { roughness: 0.5 })); tongue.scale.set(hr * 0.1, 0.001, hr * 0.03); tongue.position.set(0, -hr * 0.04, hr * 0.012); mouth.add(tongue);
  const teeth = new THREE.Mesh(new THREE.BoxGeometry(hr * 0.26, hr * 0.045, hr * 0.02), whiteM); teeth.position.set(0, hr * 0.0, hr * 0.045); mouth.add(teeth);
  const lipM = mat(dressy ? "#c2455f" : "#b45a5a", { roughness: 0.45 });
  const lip = new THREE.Mesh(new THREE.TorusGeometry(hr * 0.17, hr * 0.028, 8, 24, Math.PI), lipM); lip.position.z = hr * 0.03; mouth.add(lip);

  // hair / hijab / accessories
  const topCap = (r, th) => new THREE.Mesh(new THREE.SphereGeometry(r, 28, 18, 0, TAU, 0, th), hairM);
  const backShell = (r, th, wedge, m = hairM, t0 = 0) => { const s = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 18, Math.PI / 2 + wedge, TAU - 2 * wedge, t0, Math.max(0.05, th - t0)), m); s.material = m.clone(); s.material.side = THREE.DoubleSide; return s; };
  if (scarfOn) {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(hr * 1.1, 28, 18, 0, TAU, 0, Math.PI * 0.3), scarfM); cap.position.set(0, hr * 0.02, -hr * 0.04); cap.scale.set(0.97, 1.08, 1.0); head.add(cap);
    const sh = backShell(hr * 1.14, Math.PI * 0.68, 0.95, scarfM); sh.position.set(0, -hr * 0.02, -hr * 0.1); sh.scale.set(0.96, 1.1, 1.02); head.add(sh);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(hr * 0.9, hr * 0.13, 12, 36), scarfM); ring.position.set(0, hr * 0.0, hr * 0.42); ring.scale.set(0.9, 1.12, 0.8); head.add(ring);
    const drape = new THREE.Mesh(new THREE.CylinderGeometry(hr * 0.98, hr * 1.55, hr * 1.5, 28, 1, true), (() => { const m = scarfM.clone(); m.side = THREE.DoubleSide; return m; })()); drape.position.set(0, -hr * 1.15, -hr * 0.05); drape.scale.z = 0.82; head.add(drape);
  } else {
    const style = ch.hairStyle || (ch.type === "woman" ? "long" : ch.type === "girl" ? "braids" : ch.type === "child" ? "tuft" : "short");
    const cap = topCap(hr * 1.06, Math.PI * (style === "bald" ? 0 : 0.31)); cap.position.set(0, hr * 0.05, -hr * 0.1); cap.rotation.x = -0.18; cap.scale.set(0.97, 1.08, 1.03); head.add(cap);
    if (style !== "bald") { const bs = backShell(hr * 1.07, Math.PI * (style === "long" || style === "braids" ? 0.8 : 0.6), 1.2, hairM, Math.PI * 0.26); bs.position.set(0, hr * 0.0, -hr * 0.08); bs.scale.set(0.96, 1.08, 1.02); head.add(bs); }
    if (style === "long") { const back = seg(hr * 3.2, hr * 0.9, hairM, 1.05, 0.55); back.position.set(0, hr * 0.5, -hr * 0.62); head.add(back); }
    if (style === "braids") [-1, 1].forEach(sd => { const b = seg(hr * 2.6, hr * 0.28, hairM); b.position.set(sd * hr * 0.98, -hr * 0.1, -hr * 0.1); b.rotation.z = sd * 0.08; head.add(b); head.add(ball(hr * 0.2, mat("#ffcf4a"), sd * hr * 1.07, -hr * 2.62, -hr * 0.1)); });
    if (style === "tuft") head.add(ball(hr * 0.3, hairM, 0, hr * 1.1, hr * 0.1, 1, 1.3, 1));
    if (style === "bun") head.add(ball(hr * 0.42, hairM, 0, hr * 1.1, -hr * 0.35));
    if (style !== "bald") { const fr = ball(hr * 0.9, hairM, hr * (ch.type === "man" ? 0.1 : -0.06), hr * 0.86, hr * 0.3, 0.92, 0.2, 0.55); fr.rotation.z = ch.type === "man" ? 0.14 : -0.1; head.add(fr); }
  }
  if (ch.beard && ch.type === "man") {
    const bm = mat(ch.hair, { roughness: 0.7 }), b = new THREE.Mesh(new THREE.SphereGeometry(hr * 1.02, 26, 14, Math.PI / 2 - 0.95, 1.9, Math.PI * 0.68, Math.PI * 0.24), bm); b.material.side = THREE.DoubleSide; b.scale.set(0.95, 1.07, 0.99); head.add(b);
    const mus = new THREE.Mesh(new THREE.CapsuleGeometry(hr * 0.045, hr * 0.28, 4, 8), bm); mus.rotation.z = Math.PI / 2; mus.position.set(0, -hr * 0.25, hr * 0.92); head.add(mus);
  }
  if (ch.glasses) {
    const gm = mat("#1d1d28", { roughness: 0.3, metalness: 0.4 });
    [1, -1].forEach(sd => { const r = new THREE.Mesh(new THREE.TorusGeometry(hr * 0.25, hr * 0.028, 8, 24), gm); r.position.set(sd * hr * 0.36, hr * 0.12, hr * 0.97); head.add(r); });
    const br = new THREE.Mesh(new THREE.CylinderGeometry(hr * 0.02, hr * 0.02, hr * 0.2, 6), gm); br.rotation.z = Math.PI / 2; br.position.set(0, hr * 0.15, hr * 0.99); head.add(br);
  }
  Object.assign(rig, { hp, head, eyes, brows, mouth, inner, tongue, teeth, lip, P });
  const blob = new THREE.Mesh(new THREE.CircleGeometry(h * 0.3, 28), new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false, opacity: 0.6, fog: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.014; blob.scale.set(1.25, 0.8, 1); blob.userData.noShadow = true; root.add(blob);
  root.traverse(o => { if (o.isMesh && !o.userData.noShadow) { o.castShadow = true; o.receiveShadow = true; } });
  return rig;
}

// st: { t, dt, speaking, amp, vis, emotion, action, actionP, gSide, walk, phase, face:{yaw, pitch}, bodyYaw, listening, ph }
export function poseCharacter(rig, st) {
  const p = rig.pose, dt = clamp(st.dt, 0, 0.1), t = st.t, h = rig.h, ph = rig.ph;
  const E = EMO[st.emotion] || EMO.neutral, sp = !!st.speaking, a = st.amp || 0, walk = st.walk ? 1 : 0;
  const lam = 7, A = (k, v, l = lam) => { p[k] = damp(p[k] ?? v, v, l, dt || 0.033); return p[k]; };
  const br = Math.sin(t * 1.6 + ph) * 0.5 + 0.5;
  // ----- torso / head
  const breathe = Math.sin(t * 2.1 + ph) * 0.012;
  const nod = sp ? Math.sin(t * 5.2 + ph) * 0.05 * a + Math.sin(t * 2.3) * 0.02 : 0;
  let hx = E.hx + nod, hy = st.face?.yaw || 0, hz = E.hz + Math.sin(t * 0.7 + ph) * 0.02;
  if (st.action === "nod") hx += Math.sin(st.actionP * TAU * 2.2) * 0.22 * Math.sin(st.actionP * Math.PI);
  if (st.action === "shake") hy += Math.sin(st.actionP * TAU * 2.4) * 0.3 * Math.sin(st.actionP * Math.PI);
  if (st.action === "laugh") { hx += -0.12 + Math.sin(t * 16) * 0.06; }
  A("hx", hx, 6); A("hy", hy, 5); A("hz", hz, 4);
  A("tx", E.lean + (walk ? 0.07 : 0) + (sp ? 0.03 + a * 0.03 : 0) + breathe, 5);
  A("ty", (st.torsoYaw || 0) + Math.sin(t * 0.6 + ph) * 0.03, 4);
  A("tz", Math.sin(t * 0.9 + ph) * 0.018, 3);
  // ----- arms
  rig.arms.forEach((arm, i) => {
    const sd = arm.sd, k = i === 0 ? "L" : "R", mine = sp && st.gSide === sd;
    let sx = 0.04, sz = 0.13, ex = -0.14, ez = 0;
    const swing = Math.sin(st.phase || 0);
    if (walk) { sx = swing * 0.55 * sd; sz = 0.1; ex = -0.28 - Math.max(0, -swing * sd) * 0.4; }
    if (mine) { const w = 0.5 + 0.5 * Math.sin(t * 3.4 + ph); sx = -(0.45 + a * 0.55 + w * 0.25); sz = sd * 0 + 0.28; ex = -(0.95 + a * 0.5 + 0.35 * Math.sin(t * 4.3)); ez = Math.sin(t * 2.6) * 0.3; }
    else if (!walk && !sp && st.emotion === "thinking" && sd === (st.gSide || 1)) { sx = -0.9; sz = 0.05; ex = -2.0; }
    else if (!walk && st.emotion === "worried") { sx = -0.55; sz = -0.05; ex = -1.4; }
    else if (!walk && st.emotion === "excited") { sx = -0.5 - 0.4 * Math.abs(Math.sin(t * 6 + ph)); sz = 0.45; ex = -1.0; }
    else if (!walk && st.emotion === "surprised") { sx = -0.7; sz = 0.55; ex = -0.7; }
    else if (!walk && st.emotion === "sad") { sx = 0.1; sz = 0.06; ex = -0.1; }
    const ap = st.actionP || 0, ae = Math.sin(clamp(ap) * Math.PI), onSide = st.gSide === sd;
    if (st.action === "wave" && onSide) { sx = -2.7 * ae + sx * (1 - ae); sz = 0.35 * ae + sz * (1 - ae); ex = -0.6 * ae + ex * (1 - ae); ez = Math.sin(t * 11) * 0.55 * ae; }
    if (st.action === "point" && onSide) { sx = -1.45 * ae + sx * (1 - ae); sz = 0.12 * ae + sz * (1 - ae); ex = -0.12 * ae + ex * (1 - ae); }
    if (st.action === "shrug") { sx = -0.35 * ae + sx * (1 - ae); sz = 0.75 * ae + sz * (1 - ae); ex = -1.15 * ae + ex * (1 - ae); }
    if (st.action === "thumbsup" && onSide) { sx = -0.9 * ae + sx * (1 - ae); sz = 0.3 * ae + sz * (1 - ae); ex = -1.9 * ae + ex * (1 - ae); }
    if (st.action === "laugh") { sx = -0.3 * ae + sx * (1 - ae); sz = 0.5 * ae + sz * (1 - ae); ex = -1.3 * ae + ex * (1 - ae); }
    if (st.action === "pointup" && onSide) { sx = -2.2 * ae + sx * (1 - ae); sz = 0.2 * ae + sz * (1 - ae); ex = -0.3 * ae + ex * (1 - ae); }
    A("sx" + k, sx, 6); A("sz" + k, sz, 6); A("ex" + k, ex, 7); A("ez" + k, ez, 8);
  });
  // ----- legs + body bob
  const sw = Math.sin(st.phase || 0);
  rig.legs.forEach((leg, i) => { const s = (i === 0 ? sw : -sw) * walk; A("lh" + i, -s * 0.6, 14); A("lk" + i, walk ? Math.max(0, s) * 0.9 + 0.08 : 0.02 + (st.emotion === "excited" ? 0.15 * Math.abs(Math.sin(t * 6 + ph)) : 0), 14); });
  const bounce = st.emotion === "excited" && !walk ? Math.abs(Math.sin(t * 6 + ph)) * 0.035 * h : 0;
  const bob = walk ? Math.abs(Math.sin(st.phase || 0)) * 0.028 * h : Math.sin(t * 2.1 + ph) * 0.004 * h;
  // ----- face
  const open = sp ? clamp(a * 1.5) : 0, vis = st.vis ?? 0.5;
  const mw = (0.78 + 0.5 * vis) * (0.9 + 0.2 * Math.max(0, E.smile)) * (1 - 0.25 * E.o), mh = Math.max(open * (1 - 0.45 * vis), E.o * 0.7 * (sp ? 0.5 : 1));
  A("smile", E.smile, 6); A("brow", E.brow + (sp ? a * 0.35 : 0), 8); A("browIn", E.browIn, 6); A("eye", E.eye, 7); A("mw", mw, 22); A("mh", mh, 26);
  const blinkPer = 3.2 + 0.9 * Math.sin(ph * 3), bp = ((t + ph * 2.1) % blinkPer), blink = bp < 0.15 ? Math.sin(bp / 0.15 * Math.PI) : 0;
  const lookX = clamp((st.eyeX || 0) + Math.sin(t * 1.9 + ph) * 0.18 * Math.sin(t * 0.7 + ph * 2), -1, 1), lookY = (st.eyeY || 0) + Math.sin(t * 1.3 + ph * 1.7) * 0.1;

  // ----- write to the skeleton
  rig.body.position.y = bob + bounce;
  rig.hips.rotation.z = Math.sin(t * 0.9 + ph) * 0.012 * (1 - walk);
  rig.hips.rotation.y = Math.sin(t * 0.5 + ph) * 0.03 * (1 - walk);
  rig.torso.rotation.set(p.tx, p.ty, p.tz);
  rig.hp.rotation.set(p.hx, p.hy, p.hz);
  rig.arms.forEach((arm, i) => { const k = i === 0 ? "L" : "R"; arm.sh.rotation.set(p["sx" + k], 0, arm.sd * p["sz" + k]); arm.el.rotation.set(p["ex" + k], 0, arm.sd * p["ez" + k]); });
  rig.legs.forEach((leg, i) => { leg.hip.rotation.x = p["lh" + i]; leg.knee.rotation.x = p["lk" + i]; });
  rig.eyes.forEach(e => { const open = clamp(p.eye) * (1 - blink * 0.95); e.g.scale.set(1, Math.max(0.06, open), 1); e.iris.position.set(lookX * rig.hr * 0.07, lookY * rig.hr * 0.05, 0); e.lid.scale.y = 0.001; });
  rig.brows.forEach(b => { b.g.position.y = rig.hr * (0.42 + 0.1 * p.brow - 0.02 * (1 - p.eye)); b.g.rotation.z = -b.sd * p.browIn * 0.38 + (st.emotion === "thinking" && b.sd === 1 ? 0.12 : 0); b.g.position.x = b.sd * rig.hr * (0.36 - 0.03 * p.browIn); });
  const m = rig.mouth, hr = rig.hr, open2 = clamp(p.mh, 0, 1);
  rig.inner.scale.set(hr * 0.17 * p.mw, Math.max(0.0005, open2 * hr * 0.2), hr * 0.05);
  rig.inner.position.y = -open2 * hr * 0.08;
  rig.tongue.scale.set(hr * 0.1 * p.mw, open2 > 0.25 ? open2 * hr * 0.07 : 0.0005, hr * 0.03);
  rig.tongue.position.y = -open2 * hr * 0.15;
  rig.teeth.visible = open2 > 0.18; rig.teeth.position.y = open2 * hr * 0.05; rig.teeth.scale.x = p.mw;
  rig.lip.visible = open2 < 0.22 || p.smile > 0.6;
  const sm = clamp(p.smile, -1, 1); rig.lip.scale.set(p.mw * (1 + 0.15 * Math.max(0, sm)), sm >= 0 ? -(0.25 + sm * 0.9) : -(0.25 + sm * 0.9), 1); rig.lip.position.y = sm >= 0 ? hr * 0.02 : -hr * 0.03;
  rig.lip.position.y += open2 * -hr * 0.05;
}
