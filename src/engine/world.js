import * as THREE from "three";
import { bake } from "./coach.js";
import { drawMark } from "../mark.js";
import { COACHES, canvasTexture } from "./assets.js";
import { DOME_FRAG, DOME_VERT, GROUND_END, GROUND_MAP, GROUND_PARS, SKY } from "./shaders.js";
import { LIGHT, THEMES } from "./theme.js";

const rad = THREE.MathUtils.degToRad;
export const dirOf = (az, el) => new THREE.Vector3(Math.sin(rad(az)) * Math.cos(rad(el)), Math.sin(rad(el)), -Math.cos(rad(az)) * Math.cos(rad(el)));
const mix3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

export class World {
  constructor(scene, assets) {
    this.scene = scene;
    this.assets = assets;
    this.sky = {
      skyA: { value: null }, skyB: { value: null }, zenA: { value: new THREE.Vector3() }, zenB: { value: new THREE.Vector3() }, skyGain: { value: new THREE.Vector2(1, 1) }, skyTurn: { value: new THREE.Vector2() }, skyMix: { value: 0 },
    };
    this.from = this.to = "sunset";
    this.mixK = 1;
    this.dome();
    this.lights();
    this.ground();
    this.wall();
    this.letters();
  }

  dome() {
    this.moon = { moonMap: { value: this.assets.moon }, moonDir: { value: dirOf(47.5, 10.2) }, moonOn: { value: 0 } };
    const m = new THREE.ShaderMaterial({ vertexShader: DOME_VERT, fragmentShader: DOME_FRAG, uniforms: { ...this.sky, ...this.moon }, side: THREE.BackSide, depthWrite: false });
    this.domeMesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), m);
    this.domeMesh.frustumCulled = false;
    this.domeMesh.renderOrder = -10;
    this.scene.add(this.domeMesh);
  }

  lights() {
    this.sun = new THREE.DirectionalLight("#fff", 3);
    this.sun.castShadow = true;
    const c = this.sun.shadow.camera;
    Object.assign(c, { left: -17, right: 17, top: 13, bottom: -13, near: 1, far: 90 });
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0012;
    this.sun.shadow.normalBias = 0.055;
    this.sun.shadow.radius = 5;
    this.sun.shadow.autoUpdate = false;
    this.fill = new THREE.DirectionalLight("#fff", 0.5);
    this.fill.position.set(-14, 11, 18);
    this.scene.add(this.sun, this.sun.target, this.fill, this.fill.target);
  }

  ground() {
    const bay = canvasTexture(3072, 1075, (c, w, h) => {
      const X = (x) => ((x + 12) / 24) * w, Y = (z) => ((z + 4.2) / 8.4) * h, k = w / 24;
      c.strokeStyle = c.fillStyle = "#e8eaec";
      c.lineWidth = 0.12 * k;
      for (const z of [-1.95, 1.95]) { c.beginPath(); c.moveTo(X(-8.8), Y(z)); c.lineTo(X(8.6), Y(z)); c.stroke(); }
      c.beginPath(); c.moveTo(X(8.6), Y(-1.95)); c.lineTo(X(8.6), Y(1.95)); c.stroke();
      c.lineWidth = 0.28 * k;
      c.beginPath(); c.moveTo(X(-8.8), Y(-2.0)); c.lineTo(X(-8.8), Y(2.0)); c.stroke();
      // where to stand for the door
      c.fillStyle = c.strokeStyle = "#ff7a3d";
      c.lineWidth = 0.09 * k;
      c.strokeRect(X(-6.75), Y(2.35), 2.7 * k, 1.35 * k);
      c.font = `600 ${0.50 * k}px Figtree`;
      c.textBaseline = "middle";
      c.fillText("Board", X(-5.92), Y(3.05));
      drawMark(c, X(-6.50), Y(2.82), 0.42 * k);
      for (let i = 0; i < 9; i++) {
        c.save();
        c.beginPath();
        c.rect(X(6.3), Y(2.35), 3.2 * k, 1.1 * k);
        c.clip();
        c.lineWidth = 0.13 * k;
        c.beginPath(); c.moveTo(X(5.4 + i * 0.52), Y(3.55)); c.lineTo(X(6.6 + i * 0.52), Y(2.25)); c.stroke();
        c.restore();
      }
    }, { aniso: 16 });
    this.g = {
      ...this.sky,
      tAsp: { value: this.assets.asphalt }, tAspN: { value: this.assets.asphaltN }, tMac: { value: this.assets.macro }, tRef: { value: null }, tBay: { value: bay },
      uBox: { value: [new THREE.Vector4(0, 6, 1.25, 1), new THREE.Vector4(99, 6, 1.25, 0)] }, uGlow: { value: [new THREE.Vector4(), new THREE.Vector4()] },
      uAmb: { value: new THREE.Vector3() }, uPool: { value: new THREE.Vector3() }, uRefOn: { value: 1 }, uRefM: { value: new THREE.Matrix4() },
    };
    const m = new THREE.MeshStandardMaterial({ color: "#fff", roughness: 1, metalness: 0 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.g);
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vW; varying vec4 vRef; uniform mat4 uRefM;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvec4 wp = modelMatrix * vec4(transformed, 1.0); vW = wp.xyz; vRef = uRefM * wp;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${GROUND_PARS}`)
        .replace("#include <map_fragment>", GROUND_MAP)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(0.55 + 0.40 * gDry, 0.22, gWet);")
        .replace("#include <normal_fragment_maps>", "normal = normalize((viewMatrix * vec4(gN, 0.0)).xyz);")
        .replace("#include <opaque_fragment>", `${GROUND_END}\n#include <opaque_fragment>`);
    };
    const geo = new THREE.PlaneGeometry(700, 81, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 19.5);
    this.groundMesh = new THREE.Mesh(geo, m);
    this.groundMesh.receiveShadow = true;
    this.scene.add(this.groundMesh);
  }

  /** A low stone wall with bollard lamps, where the yard ends and the valley begins. */
  wall() {
    const g = new THREE.Group(), n = 45;
    const stone = new THREE.MeshStandardMaterial({ color: "#6b625a", roughness: 0.9 });
    const wall = new THREE.Mesh(new THREE.BoxGeometry(360, 0.72, 0.42).translate(0, 0.36, -21), stone);
    const cope = new THREE.Mesh(new THREE.BoxGeometry(360, 0.09, 0.56).translate(0, 0.765, -21), stone);
    const post = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.055, 0.07, 0.62, 12), new THREE.MeshStandardMaterial({ color: "#1b1a19", roughness: 0.5, metalness: 0.6 }), n);
    this.lampMat = new THREE.MeshBasicMaterial({ color: "#ffc27a" });
    const lamp = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.085, 0.085, 0.20, 16), this.lampMat, n);
    const cap = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.12, 0.035, 16), post.material, n);
    const m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 8;
      post.setMatrixAt(i, m.makeTranslation(x, 1.12, -21));
      lamp.setMatrixAt(i, m.makeTranslation(x, 1.53, -21));
      cap.setMatrixAt(i, m.makeTranslation(x, 1.645, -21));
    }
    [wall, cope, post, lamp, cap].forEach((o) => { o.frustumCulled = false; g.add(o); });
    this.stone = stone;
    this.scene.add(g);
    // the same wall closes the far side of the yard, for the view from the door-side windows
    const far = g.clone();
    far.position.z = 39;
    far.scale.z = -1;
    [wall, cope, post, lamp, cap].forEach((o) => { o.material.side = THREE.DoubleSide; });
    this.scene.add(far);
  }

  letters() {
    this.names = {};
    const kit = this.assets.kit;
    kit.updateMatrixWorld(true);
    for (const c of COACHES) {
      const group = new THREE.Group(), th = THEMES[c.id];
      const u = { uBase: { value: 4 }, uFade: { value: 6 } };
      const m = new THREE.MeshPhysicalMaterial({ color: th.letter, metalness: 0.35, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.16, envMap: this.assets[`pmrem.${c.sky}`], envMapIntensity: LIGHT[c.sky].env });
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, this.sky, u);
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLw;").replace("#include <project_vertex>", "#include <project_vertex>\nvLw = (modelMatrix * vec4(transformed, 1.0)).xyz;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${SKY}\nvarying vec3 vLw; uniform float uBase, uFade;`)
          .replace("#include <opaque_fragment>", /* glsl */ `
            { // the letters stand in the valley mist: their feet take the colour of the sky behind them
              float k = smoothstep(uBase, uBase + uFade, vLw.y);
              vec3 air = skyColor(normalize(vLw - cameraPosition));
              outgoingLight = mix(air, min(outgoingLight, vec3(1.25)), k * 0.93);
            }
            #include <opaque_fragment>`);
      };
      const chars = [...c.name.toUpperCase()], gap = 0.10;
      const geos = {}, widths = chars.map((ch) => kit.getObjectByName("letter_" + ch).userData.w);
      const total = widths.reduce((a, b) => a + b, 0) + gap * (chars.length - 1);
      let x = -total / 2;
      const list = chars.map((ch, i) => {
        const src = kit.getObjectByName("letter_" + ch);
        if (!geos[ch]) src.traverse((o) => { if (o.isMesh) geos[ch] = bake(o).applyMatrix4(src.matrixWorld.clone().invert()); });
        const mesh = new THREE.Mesh(geos[ch], m), piv = new THREE.Group();
        piv.position.x = x + widths[i] / 2;
        x += widths[i] + gap;
        piv.add(mesh);
        group.add(piv);
        return piv;
      });
      group.visible = false;
      this.scene.add(group);
      this.names[c.id] = { group, list, total, u, m, k: 0, dir: 1 };
    }
    for (const c of COACHES) this.placeName(c.id, 0, 8, 60, 12, -72);
  }

  /** base is where the roofline cuts the letters; room is the height free above it. */
  placeName(id, x, base, width, room, z) {
    const n = this.names[id], s = Math.min(width / n.total, room / 0.60, 24);
    n.group.scale.setScalar(s);
    n.group.position.set(x, base - s * 0.40, z);
    n.u.uBase.value = base - s * 0.34;
    n.u.uFade.value = s * 0.55;
    this.setLetters(n, n.k, n.dir);
  }

  /** k: 0 sunk in the mist, 1 standing. The letters go one after another from the side given by dir. */
  setLetters(n, k, dir = 1) {
    n.k = k;
    n.dir = dir;
    n.group.visible = k > 0.001;
    const c = n.list.length, lag = 0.42 / Math.max(c - 1, 1);
    n.list.forEach((p, i) => {
      const o = dir > 0 ? i : c - 1 - i;
      const t = THREE.MathUtils.clamp((k - lag * o) / 0.58, 0, 1), e = 1 - Math.pow(1 - t, 3.2);
      p.position.y = -1.22 * (1 - e);
      p.rotation.x = -0.55 * (1 - e);
    });
  }

  setSky(id, k = 1) {
    const u = this.sky, info = this.assets.skyInfo;
    if (id !== this.to) { this.from = this.to; this.to = id; }
    const a = this.from, b = this.to, A = LIGHT[a], B = LIGHT[b];
    this.mixK = k;
    u.skyA.value = this.assets[`sky.${a}`];
    u.skyB.value = this.assets[`sky.${b}`];
    u.zenA.value.fromArray(info[a].zenith);
    u.zenB.value.fromArray(info[b].zenith);
    u.skyGain.value.set(A.gain, B.gain);
    u.skyTurn.value.set(A.turn ?? 0, B.turn ?? 0).divideScalar(360);
    u.skyMix.value = k;
    const f = (key) => (Array.isArray(A[key]) ? mix3(A[key], B[key], k) : A[key] + (B[key] - A[key]) * k);
    this.sun.color.setRGB(...f("sun"));
    // dim through the change, so the shadows never seem to swing round
    const dip = a === b ? 1 : Math.pow(Math.abs(Math.cos(Math.PI * k)), 0.8);
    this.sun.intensity = f("power") * dip;
    const src = k < 0.5 ? A : B, d = dirOf(src.az, src.el);
    this.sunDir = d;
    this.fill.color.setRGB(...f("fill"));
    this.fill.intensity = f("fillPower");
    this.moon.moonOn.value = f("moon");
    this.g.uAmb.value.fromArray(f("amb")).multiplyScalar(0.9);
    this.g.uPool.value.fromArray(f("pool"));
    this.lampMat.color.setRGB(1.0, 0.66, 0.34).multiplyScalar(1.2 + f("lamps") * 0.9);
    this.stone.envMap = this.assets[`pmrem.${k < 0.5 ? a : b}`];
    this.stone.envMapIntensity = (k < 0.5 ? A : B).env * (a === b ? 1 : 0.35 + 0.65 * Math.abs(2 * k - 1));
    this.exposure = f("exposure");
    this.now = { spill: f("spill"), lamps: f("lamps"), cabin: f("cabin") };
  }

  aimSun(focus) {
    const t = this.sun.target.position, step = 0.5;
    t.set(Math.round(focus.x / step) * step, 0.6, Math.round(focus.z / step) * step);
    this.sun.position.copy(t).addScaledVector(this.sunDir, 40);
    this.sun.target.updateMatrixWorld();
  }
}
