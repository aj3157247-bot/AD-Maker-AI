// Three.js stage for animated stories: builds one 3D scene per story scene (set + lights + rigged
// characters), runs a cinematic camera director, and renders frames onto the 2D recording canvas.
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { clamp, lerp, damp, easeInOut, easeOut, wrapPi, rng, skyTexture, MOODS, DEFAULT_MOOD, TAU } from "./util.js";
import { buildCharacter, poseCharacter, charHeight } from "./character.js";
import { buildEnvironment } from "./environments.js";

const REACT = { happy: "happy", excited: "happy", sad: "worried", worried: "worried", surprised: "surprised", thinking: "neutral", neutral: "neutral" };

export function createThreeStage(cfg) {
  const { story, tl, W, H, hijab = true, sample, mood: userMood = "auto", camera: userCam = "auto", quality = "hd" } = cfg;
  let renderer;
  try {
    const canvas = document.createElement("canvas");
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    if (!renderer.getContext() || renderer.getContext().isContextLost()) return null;
  } catch (_) { return null; }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setPixelRatio(1);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const aspect = W / H, portrait = aspect < 1;
  const vFov = portrait ? 46 : 34, tanV = Math.tan(THREE.MathUtils.degToRad(vFov / 2)), tanH = tanV * aspect;
  const dFit = width => width / (2 * tanH), dFitH = hgt => hgt / (2 * tanV);
  const camera = new THREE.PerspectiveCamera(vFov, aspect, 0.05, 120);
  const shadowSize = quality === "hd" && !(navigator.maxTouchPoints > 0) ? 2048 : 1024;
  const chars = new Map(story.characters.map(c => [c.id, c]));

  // ---------------- build one 3D scene per story scene
  const scenes = tl.scenes.map((sc, si) => {
    const raw = story.scenes[si] || {}, moodName = MOODS[userMood] ? userMood : MOODS[raw.mood] ? raw.mood : DEFAULT_MOOD[sc.setting] || "day", M = MOODS[moodName];
    const scene = new THREE.Scene();
    scene.background = skyTexture(M.sky); scene.fog = new THREE.Fog(M.fog, M.fogN, M.fogF);
    scene.environment = envTex; scene.environmentIntensity = M.env;
    const hemi = new THREE.HemisphereLight(M.hemi[0], M.hemi[1], M.hemi[2]); scene.add(hemi);
    const sun = new THREE.DirectionalLight(M.sun[0], M.sun[1]); sun.position.set(...M.sun[2]); sun.castShadow = true;
    sun.shadow.mapSize.set(shadowSize, shadowSize); const sc2 = sun.shadow.camera; sc2.left = -6; sc2.right = 6; sc2.top = 6; sc2.bottom = -6; sc2.near = 1; sc2.far = 30; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03; sun.shadow.radius = 4;
    scene.add(sun, sun.target);
    const rim = new THREE.DirectionalLight(M.rim[0], M.rim[1]); rim.position.set(-3, 4, -6); scene.add(rim, rim.target);
    const fill = new THREE.DirectionalLight("#ffffff", 0.55); fill.position.set(3.5, 2.2, 6); scene.add(fill);
    const spot = new THREE.SpotLight("#fff1dc", 0, 14, 0.55, 0.85, 1.6); spot.position.set(0, 4, 3); scene.add(spot, spot.target);
    const env = buildEnvironment(sc.setting, M, { nightish: moodName === "night" || moodName === "neon" }); scene.add(env.group);
    // layout in metres: spacing depends on the frame so everybody fits, staggered in depth for portrait
    const ids = sc.chars, n = ids.length, wideW = portrait ? 2.5 : 5.2, sp = clamp(wideW / (n + 0.5), 0.82, 1.55);
    const lines = tl.lines.map((l, i) => ({ ...l, idx: i })).filter(l => l.scene === si);
    const slots = ids.map((id, i) => {
      const ch = chars.get(id), x = (i - (n - 1) / 2) * sp, z = portrait && n > 2 ? (i % 2 ? -0.5 : 0.25) : 0;
      const rig = buildCharacter(ch, { hijab }); if (ch.sk && ch.sk !== 1) rig.root.scale.setScalar(ch.sk); scene.add(rig.root); rig.root.position.set(x, 0, z);
      const first = lines.find(l => l.who === id), enterAt = Math.max(sc.start + 100, (first ? first.start : sc.start) - 1000);
      return { id, ch, rig, x, z, enterAt, from: x + (x < 0 ? -1 : 1) * (wideW * 0.75 + 1.2), h: charHeight(ch.type) * (ch.sk || 1), phase: 0, lastX: x, lastMs: -1 };
    });
    // floating dust / pollen
    const r = rng(si * 31 + 5), pos = new Float32Array(90 * 3); for (let i = 0; i < 90; i++) { pos[i * 3] = (r() - 0.5) * 9; pos[i * 3 + 1] = r() * 3.2; pos[i * 3 + 2] = (r() - 0.5) * 5; }
    const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: "#fff6dc", size: 0.025, transparent: true, opacity: 0.55, depthWrite: false, fog: false })); scene.add(dust);
    sc2.updateProjectionMatrix();
    return { si, sc, scene, M, env, sun, rim, spot, slots, lines, dust, camMode: userCam !== "auto" ? userCam : raw.camera || "auto", cx: 0, span: Math.max(0, (n - 1) * sp), lastMs: -1 };
  });
  scenes.forEach(S => { try { renderer.compile(S.scene, camera); } catch (_) {} });

  // ---------------- cinematic camera director
  const cam = { px: 0, py: 1.4, pz: 6, tx: 0, ty: 1.1, tz: 0, si: -1, lastMs: -1 };
  function shotAt(S, ms) {
    const t = (ms - S.sc.start) / 1000, tEnd = (S.sc.end - ms) / 1000, slots = S.slots, n = slots.length;
    const cur = S.lines.find(l => ms >= l.start && ms < l.end), prev = [...S.lines].reverse().find(l => l.start <= ms), ln = cur || prev;
    const wideD = Math.max(dFit(S.span + 2.1), dFitH(2.5)) * (portrait ? 1.0 : 1.05);
    let F = { x: S.cx, y: 1.08, z: 0 }, d = wideD, az = 0, el = 0.12;
    const mode = S.camMode, idx = ln ? S.lines.indexOf(ln) : 0, speaker = ln && slots.find(s => s.id === ln.who), other = speaker && slots.find(s => s !== speaker);
    const introHold = t < 1.5, outro = tEnd < 0.9;
    if (mode === "static" || !speaker || introHold || outro) {
      d = wideD * (introHold ? lerp(1.22, 1, easeOut(t / 1.5)) : 1); az = introHold ? lerp(-0.28, 0.06, easeOut(t / 1.5)) : 0.04;
      if (mode === "dolly") d *= 1 - 0.12 * clamp(t / Math.max(1, (S.sc.end - S.sc.start) / 1000));
    } else {
      const kinds = n === 1 ? ["medium", "close", "medium", "close"] : ["two", "medium", "two", "close", "medium"], kind = (cur && (cur.emotion === "excited" || cur.emotion === "surprised") && idx % 2 === 0) ? "close" : kinds[idx % kinds.length];
      const hs = speaker.h;
      if (kind === "two" && other) { const w = Math.abs(speaker.x - other.x) + 1.35; F = { x: lerp(other.x, speaker.x, 0.62), y: 1.15, z: 0 }; d = Math.max(dFit(w), dFitH(1.9)); az = (speaker.x < other.x ? 1 : -1) * 0.2; }
      else if (kind === "medium") { F = { x: speaker.x, y: hs * 0.74, z: speaker.z }; d = Math.max(dFit(1.7), dFitH(1.7)); az = (speaker.x < S.cx ? 1 : -1) * 0.16; }
      else { F = { x: speaker.x, y: hs * 0.87, z: speaker.z }; d = Math.max(dFit(1.15), dFitH(1.15)); az = (speaker.x < S.cx ? 1 : -1) * 0.24; }
      const lt = cur ? (ms - cur.start) / 1000 : 0; d *= 1 - 0.05 * clamp(lt / 3); // slow push-in during a line
    }
    if (mode === "orbit") az += 0.55 * Math.sin(t * 0.32);
    if (mode === "dolly" && speaker) d *= 0.96;
    const sway = mode === "handheld" ? 1.6 : 1, T = ms / 1000;
    return { fx: F.x + Math.sin(T * 0.9) * 0.012 * sway, fy: F.y + Math.sin(T * 1.3) * 0.01 * sway, fz: F.z, d, az, el };
  }
  function driveCamera(S, ms) {
    const sh = shotAt(S, ms), snap = cam.si !== S.si || ms < cam.lastMs - 50 || cam.lastMs < 0, dt = snap ? 1 : clamp((ms - cam.lastMs) / 1000, 0, 0.1);
    const px = sh.fx + Math.sin(sh.az) * sh.d, pz = sh.fz + Math.cos(sh.az) * sh.d, py = sh.fy + sh.el + sh.d * 0.035;
    const k = snap ? 1000 : 3.1;
    cam.px = damp(cam.px, px, k, dt); cam.py = damp(cam.py, py, k, dt); cam.pz = damp(cam.pz, pz, k, dt);
    cam.tx = damp(cam.tx, sh.fx, k * 1.15, dt); cam.ty = damp(cam.ty, sh.fy, k * 1.15, dt); cam.tz = damp(cam.tz, sh.fz, k * 1.15, dt);
    cam.si = S.si; cam.lastMs = ms;
    camera.position.set(cam.px, cam.py, cam.pz); camera.lookAt(cam.tx, cam.ty, cam.tz); camera.updateMatrixWorld();
  }

  // ---------------- animate everything in one scene for time ms
  const heads = new Map(), v3 = new THREE.Vector3();
  function updateScene(S, ms) {
    const t = ms / 1000, dt = S.lastMs < 0 || ms < S.lastMs ? 0.033 : clamp((ms - S.lastMs) / 1000, 0, 0.1); S.lastMs = ms;
    S.env.update(t);
    const cur = S.lines.find(l => ms >= l.start && ms < l.end), speaker = cur && S.slots.find(s => s.id === cur.who);
    S.dust.position.y = Math.sin(t * 0.3) * 0.08; S.dust.rotation.y = t * 0.02;
    S.slots.forEach(sl => {
      const rig = sl.rig, visible = ms >= sl.enterAt - 50; rig.root.visible = visible; if (!visible) return;
      const e = clamp((ms - sl.enterAt) / 1100), ee = easeOut(e), x = lerp(sl.from, sl.x, ee), walking = e < 1;
      if (sl.lastMs < 0 || ms < sl.lastMs) sl.lastX = x; sl.phase += Math.abs(x - sl.lastX) * 5.2; sl.lastX = x; sl.lastMs = ms;
      rig.root.position.set(x, 0, sl.z);
      const speaking = !!cur && cur.who === sl.id, mine = [...S.lines].reverse().find(l => l.who === sl.id && l.start <= ms);
      const sm = speaking ? sample(cur.idx, (ms - cur.start) / 1000) : { amp: 0, vis: 0.5 };
      const partner = speaker && !speaking ? speaker : S.slots.find(s => s !== sl) || null;
      // body + head orientation
      const toward = partner ? Math.atan2(partner.rig.root.position.x - x, partner.z - sl.z + 0.0001) : 0;
      const idleYaw = clamp(toward * 0.42, -0.7, 0.7), walkYaw = (sl.x < sl.from ? -1 : 1) * 1.15 * (sl.x - sl.from < 0 ? 1 : 1);
      const dir = Math.sign(sl.x - sl.from) || 1, yaw = walking ? lerp(dir * 1.2, idleYaw, easeInOut(e)) : idleYaw;
      rig.root.rotation.y = yaw;
      let tgt = partner ? Math.atan2(partner.rig.root.position.x - x, 3.2) : 0; // look at partner (a little toward camera)
      if (speaking && Math.sin(t * 0.55 + rig.ph) > 0.55) tgt = Math.atan2(camera.position.x - x, camera.position.z); // glance at the viewer
      if (!walking && !speaking && !partner) tgt = 0;
      const face = wrapPi(tgt - yaw);
      // emotion: own line (lingers) -> reaction to the speaker -> neutral
      let emotion = "neutral";
      if (speaking) emotion = cur.emotion; else if (mine && ms < mine.end + 1400) emotion = mine.emotion; else if (cur && ms - cur.start > 350) emotion = REACT[cur.emotion] || "neutral";
      // actions: explicit from the script, app mentions point at the phone, first greeting waves
      let action = "", actionP = 0;
      const own = speaking ? cur : null;
      if (own) { const lt = (ms - own.start - 250) / 1300; if (own.action && own.action !== "none") { action = own.action; actionP = lt; } else if (own.show === "app") { action = "pointup"; actionP = lt; } else if (own.emotion === "surprised") { action = "shrug"; actionP = lt; } }
      if (!action && cur && !speaking && cur.action === "laugh" && ms - cur.start > 300) { action = "laugh"; actionP = (ms - cur.start - 300) / 1200; }
      if (actionP < 0 || actionP > 1) { action = ""; actionP = 0; }
      const gSide = (mine ? mine.idx : 0) % 2 ? 1 : -1;
      poseCharacter(rig, { t, dt, speaking, amp: sm.amp, vis: sm.vis, emotion, action, actionP, gSide, walk: walking, phase: sl.phase, face: { yaw: face }, torsoYaw: 0 });
    });
    // key light follows the speaker
    if (speaker) { const r = clamp((ms - cur.start) / 400, 0, 1) * clamp((cur.end - ms) / 300 + 0.3, 0, 1); S.spot.intensity = lerp(S.spot.intensity, 26 * r * (S.M.bright + 0.3), 0.3); S.spot.position.set(speaker.rig.root.position.x + 0.6, 3.6, 2.6); S.spot.target.position.set(speaker.rig.root.position.x, 1.1, speaker.z); S.spot.target.updateMatrixWorld(); }
    else S.spot.intensity = lerp(S.spot.intensity, 0, 0.2);
    S.sun.target.position.set(S.cx, 0, 0);
  }
  function collectHeads(S) {
    heads.clear();
    S.slots.forEach(sl => { if (!sl.rig.root.visible) return; const top = v3.set(sl.rig.root.position.x, sl.h * 1.12, sl.z).project(camera), bot = new THREE.Vector3(sl.rig.root.position.x, 0, sl.z).project(camera); heads.set(sl.id, { x: (top.x * 0.5 + 0.5) * W, y: (1 - (top.y * 0.5 + 0.5)) * H, footY: (1 - (bot.y * 0.5 + 0.5)) * H, footX: (bot.x * 0.5 + 0.5) * W }); });
  }

  let pw = 0, ph = 0, rs = 1, ema = 16, nf = 0; // rs = adaptive render scale (keeps the recording smooth on slow phones)
  function sizeTo(ctx) { const w = Math.round(ctx.canvas.width * rs), h = Math.round(ctx.canvas.height * rs); if (w !== pw || h !== ph) { pw = w; ph = h; renderer.setSize(w, h, false); } }
  function drawScene(ctx, si, ms, alpha = 1) {
    const S = scenes[Math.max(0, Math.min(scenes.length - 1, si))];
    const t0 = performance.now(); sizeTo(ctx); updateScene(S, ms); driveCamera(S, ms);
    renderer.toneMappingExposure = S.M.exp; renderer.render(S.scene, camera);
    if (alpha >= 0.999) ctx.drawImage(renderer.domElement, 0, 0, W, H); else { ctx.save(); ctx.globalAlpha = alpha; ctx.drawImage(renderer.domElement, 0, 0, W, H); ctx.restore(); }
    collectHeads(S);
    ema = ema * 0.92 + (performance.now() - t0) * 0.08;
    if (++nf % 24 === 0) { if (ema > 38 && rs > 0.55) rs = Math.max(0.55, rs - 0.1); else if (ema < 16 && rs < 1) rs = Math.min(1, rs + 0.05); }
  }
  return { draw: drawScene, heads, dispose() { try { scenes.forEach(S => S.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); const m = o.material; (Array.isArray(m) ? m : m ? [m] : []).forEach(x => { x.map?.dispose?.(); x.dispose?.(); }); })); envTex.dispose(); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss?.(); } catch (_) {} } };
}
