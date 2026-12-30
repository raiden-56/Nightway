import * as THREE from "three";
import gsap from "gsap";
import { BlendFunction, BloomEffect, EffectComposer, EffectPass, RenderPass, SMAAEffect } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { COACHES, loadAssets } from "./assets.js";
import { Coach } from "./coach.js";
import { GradeEffect } from "./grade.js";
import { World } from "./world.js";
import { LIGHT } from "./theme.js";
import { Rig, frame, look, turn } from "./rig.js";

const clamp = THREE.MathUtils.clamp;
const OPEN = 50;             // clip height when the roof is whole
const BOX = [-7.35, 0, -1.4, 7.35, 4.15, 1.4];

const LADDER = [
  { dpr: 2, msaa: 4, ao: true, ref: 0.6 },
  { dpr: 1.5, msaa: 4, ao: true, ref: 0.5 },
  { dpr: 1.25, msaa: 4, ao: false, ref: 0.5 },
  { dpr: 1, msaa: 2, ao: false, ref: 0.45 },
  { dpr: 1, msaa: 0, ao: false, ref: 0.35 },
  { dpr: 0.8, msaa: 0, ao: false, ref: 0 },
];

export class Stage {
  constructor(canvas, on = {}) {
    this.canvas = canvas;
    this.on = on;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.touch = matchMedia("(pointer: coarse)").matches;
    this.mode = "loading";
    this.index = 0;
    this.inset = { l: 0, r: 0, t: 90, b: 260 };
    this.pointer = { x: 0, y: 0, sx: 0, sy: 0, inside: false };
    this.tweens = 0;
    this.shadowBeat = 0;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", stencil: false, depth: false }));
    r.localClippingEnabled = true;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    r.info.autoReset = false;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.05, 420);
    this.camera.layers.enable(1);
    this.rig = new Rig(this.camera);
    this.small = Math.min(innerWidth, innerHeight) < 620 || r.capabilities.maxTextureSize < 8192;
    this.level = this.small ? 2 : 0;
    this.listen();
  }

  get coach() { return this.coaches[this.index]; }

  // ---- start-up, all behind the loader

  async load(onProgress) {
    this.assets = await loadAssets(this.renderer, this.small, (p) => onProgress?.(p * 0.7));
    this.coaches = [];
    for (const c of COACHES) {
      this.coaches.push(new Coach(c, this.assets));
      await new Promise((r) => setTimeout(r));
    }
    this.world = new World(this.scene, this.assets);
    this.coaches.forEach((c) => { this.scene.add(c.group); c.group.visible = false; c.x = 0; });
    this.post();
    this.resize();
    onProgress?.(0.8);
    // compile everything for the same kind of target the effects draw into
    this.coaches.forEach((c) => { c.group.visible = true; c.showTiles(c.data.decks[0].id, 1); });
    Object.values(this.world.names).forEach((n) => this.world.setLetters(n, 1));
    this.world.setSky("sunset", 1);
    this.world.aimSun({ x: 0, z: 0 });
    this.rig.pose = this.showPose();
    this.rig.apply(this.w, this.h);
    this.renderer.setRenderTarget(this.composer.inputBuffer);
    await this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    onProgress?.(0.92);
    this.draw(0.016);
    this.coaches.forEach((c, i) => { c.group.visible = i === this.index; c.showTiles(null, 0); });
    Object.values(this.world.names).forEach((n) => this.world.setLetters(n, 0));
    this.useCoach(this.index);
    await this.calibrate();
    onProgress?.(0.95);
    await this.rehearse();
    onProgress?.(1);
    this.start();
  }

  post() {
    const c = (this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 }));
    c.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new N8AOPostPass(this.scene, this.camera, 2, 2);
    Object.assign(this.ao.configuration, { aoRadius: 0.9, distanceFalloff: 0.8, intensity: 2.6, aoSamples: 12, denoiseSamples: 4, denoiseRadius: 10, halfRes: true, depthAwareUpsampling: true, gammaCorrection: false, transparencyAware: false });
    this.ao.configuration.color = new THREE.Color("#05080a");
    c.addPass(this.ao);
    // light adds up: the usual screen blend is meant for colours below white and tints the brightest sky
    this.bloom = new BloomEffect({ blendFunction: BlendFunction.ADD, mipmapBlur: true, luminanceThreshold: 1.05, luminanceSmoothing: 0.35, intensity: 0.42, radius: 0.72 });
    this.film = new GradeEffect();
    this.grade = new EffectPass(this.camera, this.bloom, this.film);
    c.addPass(this.grade);
    this.smaa = new EffectPass(this.camera, new SMAAEffect());
    c.addPass(this.smaa);
    const rt = (this.refRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }));
    this.world.g.tRef.value = rt.texture;
    this.refCam = new THREE.PerspectiveCamera();
    this.refCam.layers.set(0);
  }

  setLevel(n) {
    this.level = clamp(n, 0, LADDER.length - 1);
    const q = LADDER[this.level];
    this.composer.multisampling = q.msaa;
    this.ao.enabled = q.ao;
    this.smaa.enabled = this.smaa.renderToScreen = q.msaa === 0;
    this.grade.renderToScreen = q.msaa > 0;   // whichever pass comes last draws to the page
    this.world.g.uRefOn.value = q.ref ? 1 : 0;
    this.resize();
  }

  /** Draw every kind of view once, unseen. Graphics drivers finish their work on first use, and that belongs behind the loader. */
  async rehearse() {
    const shot = (pose) => { this.rig.pose = pose; this.rig.apply(this.w, this.h); this.draw(0.016); return new Promise((r) => (document.hidden ? setTimeout(r) : requestAnimationFrame(r))); };
    const first = this.index;
    for (let i = this.coaches.length - 1; i >= 0; i--) {
      this.coaches.forEach((c, j) => { c.group.visible = i === j; });
      this.useCoach(i);
      this.posed = {};
      const c = this.coach, dk = c.data.decks[0], lid = c.data.dims.H + 0.35;
      c.paintSeats(undefined, -1);
      this.insideK = 1;
      this.applyLight();
      this.walk = { x: c.x0 + 3, to: c.x0 + 3, ry: -Math.PI / 2, rx: -0.1 };
      await shot(this.walkPose());
      this.view = { ry: Math.PI / 2 + 0.5, rx: -0.12 };
      await shot(this.seatPose(c.seats[6]));
      c.setClip(dk.clip);
      c.showTiles(dk.id, 1);
      await shot(this.topPose());
      c.showTiles(null, 0);
      c.setClip(lid);
      this.insideK = 0;
      this.applyLight();
      await shot(this.checkoutPose());
      c.setClip(OPEN);
    }
    this.walk = this.view = undefined;
    this.posed = {};
    this.coaches.forEach((c, j) => { c.group.visible = j === first; });
    this.useCoach(first);
  }

  /** Time real frames, best look first, and settle on the first level that keeps up. */
  async calibrate() {
    const key = `nightway.level.${innerWidth}x${innerHeight}@${devicePixelRatio}`;
    let saved = null;
    try { saved = localStorage.getItem(key); } catch { /* private mode */ }
    this.setLevel(saved !== null ? Number(saved) : this.level);
    if (document.hidden) return;
    const end = performance.now() + 5200;
    for (;;) {
      const times = [];
      let last = 0, warm = 0;
      await new Promise((done) => {
        const f = (t) => {
          this.draw(0.016);
          if (last && ++warm > 5) times.push(t - last);
          last = t;
          if (times.length >= 16 || performance.now() > end) done(); else requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      });
      times.sort((a, b) => a - b);
      const mid = times.slice(2, -3), avg = mid.reduce((a, b) => a + b, 0) / Math.max(mid.length, 1);
      if (!mid.length || avg < 19.5 || this.level >= LADDER.length - 1 || performance.now() > end) break;
      this.setLevel(this.level + (avg > 34 ? 2 : 1));
    }
    try { localStorage.setItem(key, String(this.level)); } catch { /* private mode */ }
  }

  resize() {
    const w = (this.w = this.canvas.clientWidth || innerWidth), h = (this.h = this.canvas.clientHeight || innerHeight);
    if (!this.composer) return;
    const q = LADDER[this.level];
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q.dpr));
    this.composer.setSize(w, h, false);
    const s = q.ref || 0.1, k = Math.min(devicePixelRatio, q.dpr) * s;
    this.refRT.setSize(Math.max(8, Math.round(w * k)), Math.max(8, Math.round(h * k)));
    this.reframe();
  }

  setInsets(i) { Object.assign(this.inset, i); this.reframe(); }

  reframe() {
    this.posed = {};
    if (this.mode === "showroom" || this.mode === "checkout" || this.mode === "ticket" || this.mode === "top") this.nudge = 1;
  }

  // ---- poses

  get portrait() { return this.w / this.h < 0.85; }

  showPose() {
    return (this.posed ??= {}).show ??= (() => {
      const p = frame({ box: BOX, dir: this.portrait ? [-0.52, 0.035, 0.85] : [-0.50, -0.004, 0.87], aim: [0, 1.95, 0], fov: this.portrait ? 34 : 27, w: this.w, h: this.h, inset: { l: this.portrait ? this.w * 0.03 : Math.max(76, this.w * 0.06), r: this.portrait ? this.w * 0.03 : Math.max(76, this.w * 0.06), t: this.inset.t + 8, b: this.inset.b - (this.portrait ? 0 : 6) }, fill: this.portrait ? 1.0 : 0.96, settle: this.portrait ? 0 : 0.85 });
      p.pos[1] = Math.max(p.pos[1], 1.55);
      this.hangNames(p);
      return p;
    })();
  }

  /** Stand each name far behind the coach, centred on the screen, with its feet hidden by the roof. */
  hangNames(p) {
    const cam = (this.probe ??= new THREE.PerspectiveCamera()), Z = -72, v = new THREE.Vector3();
    new Rig(cam).apply.call({ camera: cam, pose: p }, this.w, this.h);
    const at = (x, y) => { v.set(x, y, 0.5).unproject(cam).sub(cam.position); return v.multiplyScalar((Z - cam.position.z) / v.z).add(cam.position); };
    const top = 1 - (2 * (this.inset.t + 6)) / this.h, half = this.portrait ? 0.87 : 0.78;
    // the moon hangs in the free corner, clear of the name and the buttons
    v.set(this.portrait ? 0.62 : 0.80, 1 - (2 * (this.inset.t + 16 + this.h * 0.075)) / this.h, 0.5).unproject(cam).sub(cam.position).normalize();
    this.world.moon.moonDir.value.copy(v);
    for (const c of this.coaches) {
      const roof = v.set(0.6, c.data.dims.H + 0.1, 0).project(cam).y, l = at(-half, roof).x, r = at(half, roof).x, mid = at(0, roof), base = mid.y;
      const room = at(-half * 0.8, top).y - base;
      this.world.placeName(c.id, (l + r) / 2, base, r - l, room, Z);
    }
  }

  checkoutPose() {
    return (this.posed ??= {}).pay ??= frame({
      box: [this.coach.x0, 0, -1.4, this.coach.x0 + 7.4, 4.1, 1.4], dir: [-0.62, 0.02, 0.78], aim: [this.coach.x0 + 3.3, 1.9, 0], fov: 30, w: this.w, h: this.h,
      inset: this.portrait ? { l: 10, r: 10, t: 70, b: this.h * 0.62 } : { l: 30, r: Math.min(560, this.w * 0.44), t: 90, b: 40 }, fill: this.portrait ? 0.95 : 0.92,
    });
  }

  ticketPose() {
    const p = this.showPose();
    return { ...p, pos: [p.pos[0] * 0.55, p.pos[1] + 0.55, p.pos[2] + 3.5], q: look([p.pos[0] * 0.55, p.pos[1] + 0.55, p.pos[2] + 3.5], [-5.5, 2.3, 0]), sx: 0, sy: 0, fov: p.fov + 4 };
  }

  topPose() {
    const c = this.coach, up = this.portrait, H = c.data.dims.H, f = 32;
    const L = c.data.dims.L + 0.5, W = c.data.dims.W + 0.5, i = this.inset;
    const fw = (this.w - i.l - i.r) / this.w, fh = (this.h - i.t - i.b) / this.h, th = Math.tan((f * Math.PI) / 360), as = this.w / this.h;
    const need = up ? Math.max(L / 2 / (th * fh), W / 2 / (th * as * fw)) : Math.max(L / 2 / (th * as * fw), W / 2 / (th * fh));
    const y = c.data.dims.floor + 0.8 + need * 1.02;
    const q = turn(0, -Math.PI / 2);
    if (up) q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2));
    return { pos: [0, Math.max(y, H + 3), 0], q, fov: f, sx: (i.l - i.r) / 2 / this.w, sy: (i.t - i.b) / 2 / this.h };
  }

  walkRange() {
    const c = this.coach, d = c.data.dims;
    return [c.x0 + 2.28, c.x0 + d.L - (c.id === "dusk" ? 1.15 : c.id === "midnight" ? 2.2 : 1.35)];
  }

  walkPose(x = this.walk.x) {
    const d = this.coach.data.dims, w = this.walk;
    return { pos: [x, d.floor + d.eye, d.aisle], q: turn(w.ry, w.rx), fov: this.portrait ? 78 : 64, sx: 0, sy: this.portrait ? -0.10 : -0.045 };
  }

  seatPose(s = this.seat) {
    const c = this.coach, d = c.data.dims, dk = c.data.decks.find((k) => k.id === s.deck), side = Math.sign(s.z), v = this.view;
    const at = dk.type === "recliner" ? [s.x + 0.10, d.floor + (c.data.decks.length > 1 ? 0.99 : 1.20), s.z] : dk.type === "berth" ? [s.x + 0.60, dk.bed + 0.80, s.z] : [s.x + 0.62, dk.bed + 0.76, s.z - side * 0.06];
    return { pos: at, q: turn(v.ry, v.rx), fov: this.portrait ? 74 : 64, sx: this.portrait ? 0 : 0.04, sy: this.portrait ? -0.12 : -0.03 };
  }

  // ---- stages

  useCoach(i) {
    this.index = i;
    const c = this.coach;
    c.group.visible = true;
    this.world.setSky(c.data.sky, 1);
    this.applyLight();
  }

  applyLight() {
    const w = this.world;
    this.film.set("exposure", w.exposure * (1 + 0.10 * (this.insideK ?? 0)));
    this.film.set("sat", 1.34 - 0.24 * (this.insideK ?? 0));
    for (const c of this.coaches) {
      if (!c.group.visible) continue;
      const L = LIGHT[c.data.sky];
      c.u.cabin.value = L.cabin * (1 + 0.35 * (this.insideK ?? 0));
      c.setGlow("lamps", c.lamps);
      c.setGlow("tail", c.lamps * (1 + (c.brake ?? 0) * 2.4));
    }
  }

  tween(target, vars) {
    this.tweens++;
    const end = vars.onComplete;
    if (this.reduced) vars = { ...vars, duration: Math.min(vars.duration ?? 0.4, 0.01), delay: 0 };
    return gsap.to(target, { ...vars, overwrite: "auto", onComplete: () => { this.tweens--; end?.(); }, onInterrupt: () => { this.tweens--; } });
  }

  secs(s) { return this.reduced ? 0.02 : s; }

  /** First arrival: the camera eases in while the name rises. */
  async arrive() {
    const p = this.showPose();
    this.mode = "moving";
    const back = [p.pos[0] - 2.6, p.pos[1] + 0.9, p.pos[2] + 4.2];
    this.rig.pose = { ...p, pos: back, q: p.q.clone(), fov: p.fov + 2 };
    this.raise(this.coach.id, 1, 1.9, 0.35);
    await this.rig.fly([{ ...p, t: 1 }], this.secs(2.6));
    this.mode = "showroom";
  }

  raise(id, dir, seconds, delay = 0) {
    const n = this.world.names[id];
    n.dir = dir;
    const o = { k: n.k };
    return this.tween(o, { k: 1, duration: seconds, delay, ease: "none", onUpdate: () => this.world.setLetters(n, o.k, dir) });
  }

  sink(id, dir, seconds, delay = 0) {
    const n = this.world.names[id], o = { k: n.k };
    return this.tween(o, { k: 0, duration: seconds, delay, ease: "none", onUpdate: () => this.world.setLetters(n, o.k, dir) });
  }

  /** dir 1: the next coach drives in from the right. dir -1: the one before backs in from the left. */
  async swipe(to, dir = 1) {
    if (this.mode !== "showroom" || this.rolling || to === this.index) return false;
    this.rolling = true;
    const old = this.coach, next = this.coaches[to];
    next.group.visible = true;
    next.setDoor(0);
    next.setClip(OPEN);
    next.x = 46 * dir;
    next.moveTo(next.x, 0);
    this.index = to;
    const ease = this.reduced;
    this.sink(old.id, dir, 0.75);
    this.raise(next.id, dir, 1.5, 0.55);
    const sky = { k: 0 };
    this.world.setSky(next.data.sky, 0);
    this.tween(sky, { k: 1, duration: 1.7, delay: 0.1, ease: "sine.inOut", onUpdate: () => { this.world.setSky(next.data.sky, sky.k); this.applyLight(); } });
    this.tween(old, { x: -54 * dir, duration: 1.35, ease: "power2.in" });
    next.brake = 0;
    this.tween(next, { brake: 1, duration: 0.3, delay: 1.0 });
    await new Promise((r) => this.tween(next, { x: 0, duration: 1.95, delay: 0.45, ease: "power3.out", onComplete: r }));
    this.tween(next, { brake: 0, duration: 0.5, onUpdate: () => this.applyLight() });
    old.group.visible = false;
    old.x = 0;
    old.moveTo(0, 0);
    old.sway = { a: 0, v: 0, pv: 0 };
    void ease;
    this.rolling = false;
    return true;
  }

  clipTo(y, seconds, ease = "power2.inOut", delay = 0) {
    const c = this.coach, o = { y: Math.min(c.clip.constant, c.data.dims.H + 0.35) };
    return this.tween(o, { y: Math.min(y, c.data.dims.H + 0.35), duration: seconds, delay, ease, onUpdate: () => c.setClip(o.y), onComplete: () => { if (y >= c.data.dims.H) c.setClip(OPEN); } });
  }

  doorTo(k, seconds, delay = 0) {
    const c = this.coach, o = { k: c.doorK };
    return this.tween(o, { k, duration: seconds, delay, ease: "sine.inOut", onUpdate: () => c.setDoor(o.k) });
  }

  inside(k, seconds, delay = 0) {
    this.insideK ??= 0;
    this.tween(this, { insideK: k, duration: seconds, delay, ease: "sine.inOut", onUpdate: () => this.applyLight() });
  }

  /** Up the steps and into the aisle, the way a passenger would. */
  async enter() {
    if (this.mode !== "showroom" || this.rolling) return false;
    this.mode = "moving";
    const c = this.coach, d = c.data.dims, x = c.x0 + (d.door[0] + d.door[1]) / 2, fl = d.floor;
    this.walk = { x: c.x0 + 3.0, to: c.x0 + 3.0, ry: -Math.PI / 2, rx: -0.10 };
    this.sink(c.id, 1, 1.2, 0.2);
    this.doorTo(1, 1.35, 1.15);
    this.inside(1, 1.6, 2.4);
    const end = this.walkPose();
    await this.rig.fly([
      { t: 0.30, pos: [x - 0.35, 1.68, 5.4], q: look([x - 0.35, 1.68, 5.4], [x + 0.05, 1.72, 0]), fov: 40, sx: 0, sy: 0 },
      { t: 0.50, pos: [x, 1.78, 2.25], q: look([x, 1.78, 2.25], [x + 0.05, 1.95, 0]), fov: 50 },
      { t: 0.66, pos: [x + 0.02, fl + 1.30, 0.98], q: look([x, fl + 1.3, 0.98], [x + 0.35, fl + 1.30, 0]), fov: 58 },
      { t: 0.81, pos: [x + 0.16, fl + d.eye - 0.02, d.aisle + 0.10], q: look([0, 0, 0], [1, -0.02, -0.42]), fov: 63 },
      { ...end, t: 1 },
    ], this.secs(5.6));
    this.doorTo(0, 1.1);
    this.mode = "walk";
    return true;
  }

  /** Lift the roof off, or put it back and stand in the aisle again. */
  async setView(view, deckId) {
    const c = this.coach, dk = c.data.decks.find((k) => k.id === deckId) ?? c.data.decks[0];
    if (this.mode === "moving") return false;
    if (view === "top") {
      const from = this.mode;
      this.deck = dk.id;
      this.mode = "moving";
      this.tiles(dk.id, 1, 0.5, from === "top" ? 0 : 0.8);
      if (from === "top") { this.clipTo(dk.clip, 0.7); this.mode = "top"; return true; }
      const p = this.topPose(), at = this.rig.pose.pos;
      this.pan = 0;
      this.clipTo(dk.clip, 1.0, "power2.in");
      this.inside(0.3, 1.2, 0.3);
      await this.rig.fly([{ t: 0.42, pos: [at[0] * 0.7, c.data.dims.H + 2.4, at[2] * 0.5], q: look([0, 1, 0], [at[0] > 0 ? 0.32 : 0.34, 0, 0.0001], [0, 1, 0]), fov: 52 }, { ...p, t: 1 }].slice(this.portrait ? 1 : 0).map((k, i, a) => (a.length === 2 && i === 0 ? { ...k, q: p.q.clone().slerp(this.rig.pose.q, 0.35) } : k)), this.secs(2.3));
      this.mode = "top";
    } else {
      if (this.mode === "walk") return true;
      this.mode = "moving";
      this.tiles(null, 0, 0.4);
      const [a, b] = this.walkRange();
      this.walk ??= { ry: -Math.PI / 2, rx: -0.1 };
      this.walk.x = this.walk.to = clamp(this.walk.x ?? a, a, b);
      this.walk.ry = -Math.PI / 2;
      this.walk.rx = -0.1;
      const end = this.walkPose();
      this.inside(1, 1.2, 0.8);
      this.clipTo(OPEN, 1.0, "power2.out", this.secs(1.35));
      await this.rig.fly([{ t: 0.52, pos: [end.pos[0] - 0.5, c.data.dims.H + 1.0, end.pos[2]], q: end.q.clone().slerp(this.rig.pose.q, 0.45), fov: 54, sx: 0, sy: 0 }, { ...end, t: 1 }], this.secs(2.3));
      this.mode = "walk";
    }
    return true;
  }

  tiles(deck, k, seconds, delay = 0) {
    this.tileK ??= { k: 0 };
    if (deck) this.tileDeck = deck;
    const c = this.coach;
    this.tween(this.tileK, { k, duration: seconds, delay, ease: "sine.out", onUpdate: () => c.showTiles(this.tileDeck, this.tileK.k) });
  }

  walkTo(k) { const [a, b] = this.walkRange(); if (this.walk) this.walk.to = a + (b - a) * clamp(k, 0, 1); }
  get walkK() { const [a, b] = this.walkRange(); return this.walk ? (this.walk.to - a) / (b - a) : 0; }

  /** Along the aisle, in through the open side, and down into the seat. */
  async sit(id) {
    if (!["walk", "top", "seat"].includes(this.mode)) return false;
    const c = this.coach, d = c.data.dims, s = c.seats[c.index.get(id)], dk = c.data.decks.find((k) => k.id === s.deck);
    const from = this.mode;
    this.mode = "moving";
    const was = this.seat;
    this.seat = s;
    const side = Math.sign(s.z), y0 = d.floor + d.eye, A = d.aisle;
    const win = side > 0 ? 1 : -1;
    this.view = { ry: Math.PI / 2 + win * (dk.type === "recliner" ? (s.window ? 0.56 : 0.30) : 0.52), rx: dk.type === "recliner" ? -0.12 : -0.17 };
    const end = this.seatPose();
    const doorX = dk.type === "suite" ? s.x - dk.pitch / 2 + 0.46 : 0;
    const gate = dk.type === "recliner" ? s.x - 0.36 : dk.type === "suite" ? doorX : s.x - 0.05;
    const keys = [];
    const start = this.rig.pose.pos;
    let far = Math.abs(start[0] - gate);
    if (from === "top") {
      this.tiles(null, 0, 0.5);
      this.inside(1, 1.0, 0.6);
      this.clipTo(OPEN, 1.0, "power2.out", this.secs(1.5));
      keys.push({ w: 1.5, pos: [gate + 0.5, d.H + 1.1, A], q: turn(Math.PI / 2, -0.75), fov: 56, sx: 0, sy: 0 });
      far = 1.2;
    } else if (from === "seat" && was) keys.push({ w: 0.7, pos: [was.x - 0.2, y0, A], q: turn(-Math.PI / 2 * Math.sign(gate - was.x || 1), -0.05), fov: 64, sy: 0 });
    const dirn = gate > start[0] ? -Math.PI / 2 : Math.PI / 2;
    if (from !== "top" && far > 1.6) keys.push({ w: 0.35 + far * 0.13, pos: [start[0] + (gate - start[0]) * 0.55, y0, A], q: turn(dirn, -0.08), fov: 64, sy: 0 });
    const eyeIn = dk.type === "berth" ? dk.bed + 0.86 : y0 - 0.05;
    keys.push({ w: 0.75, pos: [gate, dk.type === "berth" ? eyeIn : y0, A], q: turn(side > 0 ? Math.PI * 0.86 : 0.44, -0.16), fov: 63, sy: 0 });
    keys.push({ w: 0.85, pos: [dk.type === "recliner" ? s.x - 0.30 : dk.type === "suite" ? doorX + 0.25 : s.x + 0.25, dk.type === "recliner" ? d.floor + 1.40 : dk.type === "suite" ? y0 - 0.22 : eyeIn, dk.type === "suite" ? side * 0.70 : A + (s.z - A) * 0.78], q: turn(Math.PI / 2 + win * 1.0, -0.14), fov: 62 });
    keys.push({ w: 0.95, ...end });
    const total = keys.reduce((a, k) => a + k.w, 0);
    let t = 0;
    keys.forEach((k) => { t += k.w; k.t = t / total; });
    keys[keys.length - 1].t = 1;
    if (was && c.suiteDoors && was.id !== s.id) this.suiteDoor(was.id, 1, 0.8);
    if (dk.type === "suite") this.suiteDoor(s.id, 0, 1.1, this.secs(total - 0.75));
    await this.rig.fly(keys, this.secs(total));
    this.mode = "seat";
    return true;
  }

  suiteDoor(id, open, seconds, delay = 0) {
    const c = this.coach, i = c.suiteIds?.indexOf(id) ?? -1;
    if (i < 0) return;
    const o = { k: c.doorsAt[i].open };
    this.tween(o, { k: open, duration: seconds, delay, ease: "power2.inOut", onUpdate: () => c.setSuiteDoor(i, o.k) });
  }

  async stand() {
    if (this.mode !== "seat") return false;
    this.mode = "moving";
    const s = this.seat, d = this.coach.data.dims, A = d.aisle, dk = this.coach.data.decks.find((k) => k.id === s.deck);
    const suite = dk.type === "suite", doorX = s.x - dk.pitch / 2 + 0.46;
    if (suite) this.suiteDoor(s.id, 1, 0.8);
    const [a, b] = this.walkRange();
    this.walk = { x: clamp(suite ? doorX : s.x - 0.25, a, b), to: 0, ry: -Math.PI / 2, rx: -0.1 };
    this.walk.to = this.walk.x;
    const y = dk.type === "berth" ? dk.bed + 0.86 : d.floor + 1.45;
    await this.rig.fly([
      { t: suite ? 0.45 : 0.36, pos: [suite ? doorX + 0.1 : s.x - 0.2, y, suite ? Math.sign(s.z) * 0.62 : A + (s.z - A) * 0.6], q: turn(s.z > 0 ? 0.6 : Math.PI * 0.85, -0.12), fov: 63, sy: 0 },
      { ...this.walkPose(), t: 1 },
    ], this.secs(suite ? 2.0 : 1.7));
    this.seat = null;
    this.mode = "walk";
    return true;
  }

  /** Out through the open roof and round to the side, all in one move. */
  async out(to) {
    const c = this.coach, H = c.data.dims.H, at = this.rig.pose.pos, top = this.mode === "top";
    this.mode = "moving";
    this.tiles(null, 0, 0.4);
    if (this.seat && c.suiteDoors) this.suiteDoor(this.seat.id, 1, 0.6);
    const pose = to === "checkout" ? this.checkoutPose() : this.showPose();
    const low = Math.min(at[1] - 0.45, c.data.dims.floor + 1.35);
    if (!top) this.clipTo(Math.max(low, 1.9), 0.75, "power2.in");
    this.inside(0, 1.4, 0.6);
    this.clipTo2 = gsap.delayedCall(this.secs(top ? 0.9 : 1.55), () => this.clipTo(OPEN, 1.0, "power2.out"));
    if (to === "showroom") this.raise(c.id, 1, 1.6, 1.3);
    // keep the coach in view all the way: turn the short way round while rising off the seats
    const mid = [at[0] * 0.45 + pose.pos[0] * 0.32, H + 3.6, 6.4], aim = [pose.pos[0] * 0.32 + at[0] * 0.25 + 1.6, 1.7, 0];
    const yaw = (q) => new THREE.Euler().setFromQuaternion(q, "YXZ").y, y0 = yaw(this.rig.pose.q), y1 = yaw(look(mid, aim));
    const spin = Math.atan2(Math.sin(y1 - y0), Math.cos(y1 - y0));
    const keys = top ? [] : [{ t: 0.32, pos: [at[0] - 0.3, H + 2.5, at[2] * 0.5 + 0.7], q: turn(y0 + spin * 0.45, -1.2), fov: 60, sx: 0, sy: 0 }];
    keys.push({ t: top ? 0.45 : 0.62, pos: mid, q: look(mid, aim), fov: 44, sx: pose.sx * 0.5, sy: pose.sy * 0.5 });
    keys.push({ ...pose, t: 1 });
    await this.rig.fly(keys, this.secs(top ? 2.7 : 3.3));
    this.seat = null;
    this.mode = to;
    return true;
  }

  async home() {
    if (this.mode === "showroom") return true;
    if (this.mode === "checkout") {
      this.mode = "moving";
      this.raise(this.coach.id, 1, 1.5, 0.3);
      await this.rig.fly([{ ...this.showPose(), t: 1 }], this.secs(1.9));
      this.mode = "showroom";
      return true;
    }
    return this.out("showroom");
  }

  /** From checkout, back up and in through the roof to the aisle. */
  async backInside() {
    const c = this.coach, d = c.data.dims;
    this.mode = "moving";
    const [a, b] = this.walkRange();
    const x = clamp(this.walk?.x ?? a + 1, a, b);
    this.walk = { x, to: x, ry: -Math.PI / 2, rx: -0.1 };
    const end = this.walkPose();
    this.clipTo(d.floor + 1.35, 1.1, "power2.inOut", this.secs(0.35));
    this.inside(1, 1.3, 1.3);
    gsap.delayedCall(this.secs(2.35), () => this.clipTo(OPEN, 0.9, "power2.out"));
    await this.rig.fly([
      { t: 0.42, pos: [x - 2.0, d.H + 3.6, 4.4], q: look([x - 2.0, d.H + 3.6, 4.4], [x + 1.5, 1.8, 0]), fov: 46, sx: 0, sy: 0 },
      { t: 0.72, pos: [x - 0.5, d.H + 0.7, d.aisle + 0.2], q: look([0, 0, 0], [1, -0.75, -0.05]), fov: 57 },
      { ...end, t: 1 },
    ], this.secs(3.2));
    this.mode = "walk";
    return true;
  }

  /** The coach pulls away along the ridge road while the camera eases back. */
  async depart() {
    this.mode = "moving";
    const c = this.coach;
    c.setDoor(0);
    this.tween(c, { lamps: 1.6, duration: 0.5, onUpdate: () => this.applyLight() });
    const gone = new Promise((r) => this.tween(c, { x: -120, duration: 5.2, delay: 0.35, ease: "power2.in", onComplete: r }));
    this.departing = gone;
    await this.rig.fly([{ ...this.ticketPose(), t: 1 }], this.secs(3.4));
    this.mode = "ticket";
    gone.then(() => { c.group.visible = false; });
  }

  /** Roll the coach back in for the next booking. */
  async again() {
    const c = this.coach;
    gsap.killTweensOf(c);
    this.mode = "moving";
    c.lamps = 1;
    c.group.visible = true;
    c.x = 46;
    c.moveTo(46, 0);
    c.setClip(OPEN);
    this.applyLight();
    this.raise(c.id, 1, 1.5, 0.7);
    this.tween(c, { x: 0, duration: 2.1, delay: 0.15, ease: "power3.out" });
    await this.rig.fly([{ ...this.showPose(), t: 1 }], this.secs(2.2));
    this.mode = "showroom";
  }

  // ---- input

  listen() {
    const el = this.canvas;
    let drag = null, wheel = 0, wheelAt = 0;
    const px = (e) => { const r = el.getBoundingClientRect(); this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1; this.pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1; this.pointer.cx = e.clientX; this.pointer.cy = e.clientY; };
    el.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      px(e);
      try { el.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer cannot be captured */ }
      drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, far: 0 };
      el.classList.add("grabbing");
    });
    el.addEventListener("pointermove", (e) => {
      px(e);
      this.pointer.inside = e.pointerType === "mouse";
      if (!drag) { this.pickSoon = true; return; }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.far = Math.max(drag.far, Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy));
      const k = ((this.camera.fov * Math.PI) / 180 / this.h) * 1.15;
      if (this.mode === "walk") { this.walk.ry += dx * k; this.walk.rx = clamp(this.walk.rx + dy * k, -1.15, 0.85); }
      else if (this.mode === "seat") { this.view.ry += dx * k; this.view.rx = clamp(this.view.rx + dy * k, -0.9, 0.7); }
      else if (this.mode === "top") this.pan = clamp((this.pan ?? 0) - (this.portrait ? dy : dx) * 0.012, -5, 5);
    });
    const up = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      el.classList.remove("grabbing");
      if (e.type === "pointercancel") return;
      const dx = e.clientX - d.sx;
      if (this.mode === "showroom" && Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(e.clientY - d.sy)) this.on.swipe?.(dx < 0 ? 1 : -1);
      else if (d.far < 7) this.click();
    };
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", () => { this.pointer.inside = false; this.hoverSeat(-1); });
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (this.mode === "walk") {
        // forward means the way you are looking
        const s = Math.cos(this.walk.ry + Math.PI / 2) >= 0 ? 1 : -1, [a, b] = this.walkRange();
        this.walk.to = clamp(this.walk.to - Math.sign(e.deltaY) * s * Math.min(Math.abs(e.deltaY), 120) * 0.0075, a, b);
      } else if (this.mode === "top") this.pan = clamp((this.pan ?? 0) + e.deltaY * 0.004, -5, 5);
      else if (this.mode === "showroom") {
        const now = performance.now();
        if (now - wheelAt > 260) wheel = 0;
        wheelAt = now;
        wheel += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (Math.abs(wheel) > 70 && now - (this.lastSwipe ?? 0) > 1300) { this.lastSwipe = now; this.on.swipe?.(wheel > 0 ? 1 : -1); wheel = 0; }
      }
    }, { passive: false });
  }

  step(dir) { if (this.mode === "walk") { const [a, b] = this.walkRange(); this.walk.to = clamp(this.walk.to + dir * 0.97, a, b); } }

  pick() {
    if (!["walk", "top"].includes(this.mode)) return -1;
    const c = this.coach;
    this.ray ??= new THREE.Raycaster();
    this.ray.setFromCamera({ x: this.pointer.x, y: -this.pointer.y }, this.camera);
    this.ray.far = 40;
    c.hits.boundingSphere ??= null;
    for (const h of this.ray.intersectObject(c.hits, false)) {
      const s = c.seats[h.instanceId];
      if (this.mode === "top" && s.deck !== this.deck) continue;
      if (this.mode === "walk" && h.distance > 7) return -1;
      return h.instanceId;
    }
    return -1;
  }

  hoverSeat(i) {
    if (i === this.hovered) return;
    this.hovered = i;
    this.coach?.paintSeats(undefined, i);
    this.canvas.classList.toggle("pointing", i >= 0);
    this.on.hover?.(i >= 0 ? this.coach.seats[i] : null);
  }

  click() { const i = this.pick(); if (i >= 0) this.on.seat?.(this.coach.seats[i]); }

  setSeats(state) { this.coach.paintSeats(state, this.hovered ?? -1); }
  setRoute(route) { this.coaches.forEach((c) => c.setRoute(route)); }

  // ---- the loop

  start() {
    let last = performance.now(), slow = 0, seen = 0;
    const tick = (t) => {
      this.raf = requestAnimationFrame(tick);
      const raw = (t - last) / 1000, dt = Math.min(raw, 0.05);
      last = t;
      this.update(dt, t / 1000);
      this.draw(dt);
      // once open, quality only ever steps down
      if (raw < 0.25) { slow = slow * 0.97 + raw * 0.03; if (++seen > 150 && slow > 0.027 && this.level < LADDER.length - 1) { this.setLevel(this.level + 1); seen = 0; slow = 0.016; } }
    };
    this.raf = requestAnimationFrame(tick);
    addEventListener("resize", () => this.resize());
  }

  update(dt, time) {
    const p = this.pointer, k = 1 - Math.exp(-3.2 * dt);
    p.sx += ((this.touch || this.reduced ? 0 : p.x) - p.sx) * k;
    p.sy += ((this.touch || this.reduced ? 0 : p.y) - p.sy) * k;
    let extra = null;
    if (this.rig.flight) this.rig.flight.step(dt);
    else if (this.mode === "showroom") this.rig.chase(this.showPose(), dt, 5);
    else if (this.mode === "checkout") this.rig.chase(this.checkoutPose(), dt, 5);
    else if (this.mode === "ticket") this.rig.chase(this.ticketPose(), dt, 4);
    else if (this.mode === "walk") {
      const w = this.walk;
      w.x += (w.to - w.x) * (1 - Math.exp(-4.2 * dt));
      this.rig.chase(this.walkPose(), dt, 13);
      if (Math.abs((this.saidWalk ?? -1) - this.walkK) > 0.004) { this.saidWalk = this.walkK; this.on.walk?.(this.walkK); }
    } else if (this.mode === "seat") this.rig.chase(this.seatPose(), dt, 13);
    else if (this.mode === "top") { const q = this.topPose(); q.pos[0] = this.pan ?? 0; this.rig.chase(q, dt, 7); }
    // a little parallax and breath, faded in and out so it never shows as a jump
    const live = { showroom: 1, checkout: 0.45, ticket: 0.5, top: 0.12, seat: 0.05, walk: 0.0 }[this.mode] ?? 0;
    this.liveK = (this.liveK ?? 0) + (live - (this.liveK ?? 0)) * (1 - Math.exp(-2.2 * dt));
    if (this.liveK > 0.002 && !this.reduced) {
      const b = this.liveK, e = (this.extra ??= { pos: new THREE.Vector3(), q: new THREE.Quaternion(), e: new THREE.Euler() });
      e.pos.set(p.sx * 0.85 * b + Math.sin(time * 0.31) * 0.05 * b, (-p.sy * 0.22 + Math.sin(time * 0.43) * 0.02) * b, 0);
      e.q.setFromEuler(e.e.set(-p.sy * 0.006 * b, p.sx * 0.033 * b, 0));
      extra = e;
    }
    this.rig.apply(this.w, this.h, extra);

    let moving = this.tweens > 0;
    const g = this.world.g;
    let slot = 0;
    for (const c of this.coaches) {
      if (!c.group.visible) continue;
      moving = c.moveTo(c.x, dt) || moving;
      if (slot < 2) {
        const n = this.world.now, d = c.data.dims;
        g.uBox.value[slot].set(c.x, d.L / 2, d.W / 2, 1);
        g.uGlow.value[slot].set(1.0 * n.spill * 0.9, 0.62 * n.spill * 0.9, 0.34 * n.spill * 0.9, n.lamps * c.lamps);
        slot++;
      }
    }
    for (; slot < 2; slot++) g.uBox.value[slot].w = 0;
    this.world.aimSun({ x: clamp(this.coach.x * 0.5, -10, 10), z: 1 });
    if (moving || ++this.shadowBeat % 20 === 0) this.world.sun.shadow.needsUpdate = true;
    if (["walk", "seat"].includes(this.mode) || (this.mode === "moving" && this.insideK > 0.3)) {
      if (time - (this.drawnAt ?? 0) > 0.09) { this.drawnAt = time; this.coach.drawScreen(time); }
    }
    if (this.pickSoon && this.pointer.inside) { this.pickSoon = false; this.hoverSeat(this.pick()); }
    else if (this.mode === "moving" && this.hovered >= 0) this.hoverSeat(-1);
    this.on.frame?.(time);
  }

  /** The wet ground mirrors the coach: draw the scene once more from below. */
  reflect() {
    const c = this.camera, r = this.refCam;
    r.position.set(c.position.x, -c.position.y, c.position.z);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion);
    f.y *= -1;
    u.y *= -1;
    r.up.copy(u);
    r.lookAt(f.add(r.position));
    r.up.set(0, 1, 0);
    r.updateMatrixWorld();
    r.projectionMatrix.copy(c.projectionMatrix);
    r.projectionMatrixInverse.copy(c.projectionMatrixInverse);
    // the picture is mirrored left to right, so flip it back while looking it up
    const m = this.world.g.uRefM.value.set(-0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    r.projectionMatrix.elements[8] *= -1;
    r.projectionMatrixInverse.copy(r.projectionMatrix).invert();
    m.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(r.projectionMatrix).multiply(r.matrixWorldInverse);
    const ground = this.world.groundMesh, hide = [];
    ground.visible = false;
    for (const x of this.coaches) if (x.group.visible) for (const p of x.insideParts) { if (p.visible) { p.visible = false; hide.push(p); } }
    const g = this.renderer, auto = g.shadowMap.autoUpdate;
    g.shadowMap.autoUpdate = false;
    g.setRenderTarget(this.refRT);
    g.clear();
    g.render(this.scene, r);
    g.setRenderTarget(null);
    g.shadowMap.autoUpdate = auto;
    ground.visible = true;
    hide.forEach((p) => (p.visible = true));
  }

  draw(dt) {
    this.renderer.info.reset();
    if (LADDER[this.level].ref && !["walk", "seat"].includes(this.mode)) this.reflect();
    this.composer.render(dt);
  }
}
