import * as THREE from "three";
import { seatsOf } from "../../shared/rules.js";
import { drawMark, drawWord } from "../mark.js";
import { canvasTexture } from "./assets.js";
import { COACH_VERT, COACH_VERT_PARS, CUT, cabinLight, cabinPars, paintColor, paintPars } from "./shaders.js";
import { LIGHT, SEAT, THEMES } from "./theme.js";

const col = (c) => new THREE.Color(c);
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), E = new THREE.Euler();
const place = (x, y, z, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "YXZ")), new THREE.Vector3(sx, sy, sz));

/** Turn a quantised, node-scaled mesh into plain floats in model space. */
export function bake(mesh) {
  mesh.updateWorldMatrix(true, false);
  const g = mesh.geometry, n = g.attributes.position.count, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(mesh.matrixWorld).toArray(pos, i * 3);
    v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize().toArray(nor, i * 3);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  if (g.attributes.uv) out.setAttribute("uv", g.attributes.uv.clone());
  out.setIndex(g.index);
  return out;
}

let shared;
/** Textures used by every coach. */
export function sharedTextures(assets) {
  if (shared) return shared;
  const cloth = canvasTexture(512, 512, (c, w) => {
    c.fillStyle = "#c9c9c9";
    c.fillRect(0, 0, w, w);
    for (let y = 0; y < w; y += 4) for (let x = 0; x < w; x += 4) {
      const v = ((x >> 2) + (y >> 2)) & 1 ? 214 : 176;
      c.fillStyle = `rgb(${v},${v},${v})`;
      c.fillRect(x, y, 4, 4);
    }
    // a fine pinstripe, light then dark
    c.fillStyle = "rgba(255,255,255,.20)";
    for (let x = 0; x < w; x += 64) c.fillRect(x, 0, 4, w);
    c.fillStyle = "rgba(0,0,0,.12)";
    for (let x = 4; x < w; x += 64) c.fillRect(x, 0, 4, w);
  }, { repeat: true });
  cloth.repeat.set(1 / 0.17, 1 / 0.17);
  const planks = canvasTexture(1024, 1024, (c, w) => {
    const im = assets.oak.image, r = 6;
    for (let i = 0; i < r; i++) {
      const h = w / r, off = (i * 397) % w;
      c.save();
      c.globalAlpha = 1;
      c.drawImage(im, 0, (i * 211) % (w - h * 2), w, h * 1.4, off - w, i * h, w, h);
      c.drawImage(im, 0, (i * 211) % (w - h * 2), w, h * 1.4, off, i * h, w, h);
      c.fillStyle = `rgba(255,255,255,${0.10 + ((i * 7) % 5) * 0.035})`;
      c.fillRect(0, i * h, w, h);
      c.fillStyle = "rgba(0,0,0,.55)";
      c.fillRect(0, i * h, w, 3);
      c.fillRect(off, i * h, 3, h);
      c.restore();
    }
  }, { repeat: true });
  planks.repeat.set(1 / 1.3, 1 / 1.3);
  const wood = assets.oak.clone();
  wood.repeat.set(1 / 1.15, 1 / 1.15);
  wood.needsUpdate = true;
  return (shared = { cloth, planks, wood });
}

const NAME_BOX = { dusk: [-2.35, 1.30, 3.35, 0.42], midnight: [-2.9, 0.56, 3.5, 0.44], dawn: [-3.1, 1.32, 3.35, 0.42] };
const TINT = { dusk: 0.58, midnight: 0.46, dawn: 0.52 };

export class Coach {
  constructor(data, assets, theme = THEMES[data.id]) {
    this.data = data;
    this.id = data.id;
    this.meta = assets[`meta.${data.id}`];
    this.theme = theme;
    this.assets = assets;
    this.x0 = this.meta.x0;
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);
    this.uCoach = { value: new THREE.Vector3() };
    this.clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 50);
    this.u = { warm: { value: col("#ffead6") }, cabin: { value: 0.6 } };
    this.mats = new Map();
    this.seats = seatsOf(data);
    this.index = new Map(this.seats.map((s, i) => [s.id, i]));
    this.state = this.seats.map(() => "free");
    this.sway = { a: 0, v: 0, pv: 0 };
    this.lamps = 1;
    this.shell(assets);
    this.wheels(assets);
    this.cabin(assets);
    this.boards();
    this.setDoor(0);
  }

  // ---- materials

  coachVertex(sh) {
    sh.uniforms.uCoach = this.uCoach;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${COACH_VERT_PARS}`).replace("#include <project_vertex>", `#include <project_vertex>\n${COACH_VERT}`);
  }

  mat(name, inside) {
    const key = name + (inside ? ".in" : "");
    if (this.mats.has(key)) return this.mats.get(key);
    const t = this.theme, tx = sharedTextures(this.assets), env = this.assets[`pmrem.${this.data.sky}`];
    const ei = LIGHT[this.data.sky].env;
    const std = (o) => new THREE.MeshStandardMaterial({ envMap: env, envMapIntensity: ei, ...o });
    let m;
    switch (name) {
      case "paint": {
        m = new THREE.MeshPhysicalMaterial({ envMap: env, envMapIntensity: ei, color: t.paint[0], metalness: t.metal, roughness: t.rough, clearcoat: 1, clearcoatRoughness: 0.035, side: THREE.DoubleSide });
        const [bx, by, bw, bh] = NAME_BOX[this.id];
        const uni = {
          uP2: { value: col(t.paint[1]) }, uP3: { value: col(t.paint[2]) }, uP4: { value: col(t.paint[3]) }, uLine: { value: col(t.line) }, uInk: { value: col(t.name).multiplyScalar(t.name === "#1b1e22" ? 1 : 1.6) }, uMark: { value: col(t.ui.accent) }, uCut: { value: col(t.ui.b).multiplyScalar(0.5) },
          uName: { value: this.nameTexture(bw / bh) }, uNameBox: { value: new THREE.Vector4(bx, by, bw, bh) },
        };
        m.onBeforeCompile = (sh) => {
          Object.assign(sh.uniforms, uni);
          this.coachVertex(sh);
          sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${paintPars}`)
            .replace("#include <color_fragment>", `#include <color_fragment>\n${paintColor(this.id)}`)
            .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.92, gMetal);")
            .replace("#include <dithering_fragment>", `#include <dithering_fragment>\n${CUT}`);
        };
        m.customProgramCacheKey = () => "paint-" + this.id;
        break;
      }
      case "gloss":
        m = std({ color: "#07080a", roughness: 0.07, metalness: 0, side: THREE.DoubleSide });
        break;
      case "glass": {
        m = std({ color: "#0a100f", roughness: 0.03, metalness: 0, transparent: true, opacity: TINT[this.id], depthWrite: false });
        m.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", /* glsl */ `
            vec3 sp = reflectedLight.directSpecular + reflectedLight.indirectSpecular * 2.2;
            float fr = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 4.0);
            float a = clamp(max(opacity + fr * 0.55, max(sp.r, max(sp.g, sp.b))), 0.0, 1.0);
            gl_FragColor = vec4((totalDiffuse * a + sp * (1.0 + fr)) / max(a, 0.001), a);`);
        };
        m.customProgramCacheKey = () => "glass";
        break;
      }
      case "chrome": m = std({ color: "#d9d9d6", metalness: 1, roughness: 0.10 }); break;
      case "alloy": m = std({ color: "#b9bbbd", metalness: 1, roughness: inside ? 0.38 : 0.26 }); break;
      case "trim": m = std({ color: t.trim, metalness: 1, roughness: 0.28 }); break;
      case "black": m = std({ color: inside ? "#24272b" : "#111214", roughness: 0.62, envMapIntensity: 0.7 * ei }); break;
      case "rubber": m = std({ color: "#17171a", roughness: 0.88, envMapIntensity: 0.55 * ei }); break;
      case "under": m = new THREE.MeshBasicMaterial({ color: "#030303" }); break;
      case "liner": m = std({ color: t.liner, roughness: 0.82 }); break;
      case "floor": m = std({ color: t.floor, map: tx.planks, roughness: 0.42 }); break;
      case "wood": m = std({ color: t.wood, map: tx.wood, roughness: 0.34 }); break;
      case "fabric": m = std({ color: col(t.fabric).multiplyScalar(1.5), map: tx.cloth, roughness: 0.95 }); break;
      case "curtain": m = std({ color: col(t.curtain).multiplyScalar(1.4), map: tx.cloth, roughness: 0.95, side: THREE.DoubleSide }); break;
      case "accent": m = std({ color: t.accent, roughness: 0.75 }); break;
      case "linen": m = std({ color: t.linen, roughness: 0.92 }); break;
      case "leather": m = std({ color: t.leather, roughness: 0.55 }); break;
      case "plate": m = std({ color: "#e7b21c", roughness: 0.5 }); break;
      case "screen": m = std({ color: "#050607", roughness: 0.12 }); break;
      case "head": m = this.glow([1.0, 0.95, 0.86], 5.0, "lamps"); break;
      case "drl": m = this.glow([1.0, 0.97, 0.92], 7.0, "lamps"); break;
      case "tail": m = this.glow([1.0, 0.035, 0.02], 2.2, "tail"); break;
      case "amber": m = this.glow([1.0, 0.38, 0.05], 2.6, "lamps"); break;
      case "ambient": m = this.glow([1.0, 0.76, 0.48], 2.6, "cabin"); break;
      default: m = std({ color: "#ff00ff" });
    }
    if (inside && m.isMeshStandardMaterial) {
      m.envMapIntensity = ["trim", "alloy", "chrome", "screen"].includes(name) ? 0.60 * ei : 0.28 * ei;
      m.onBeforeCompile = (sh) => {
        this.coachVertex(sh);
        sh.uniforms.uWarm = this.u.warm;
        sh.uniforms.uCabin = this.u.cabin;
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\n${cabinPars}`).replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${cabinLight(this.id)}`);
      };
      m.customProgramCacheKey = () => "cabin-" + this.id;
    }
    m.clippingPlanes = [this.clip];
    m.name = key;
    this.mats.set(key, m);
    return m;
  }

  glow(rgb, k, kind) {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgb[0] * k, rgb[1] * k, rgb[2] * k) });
    m.userData = { base: m.color.clone(), kind };
    return m;
  }

  setGlow(kind, k) {
    for (const m of this.mats.values()) if (m.userData.kind === kind) m.color.copy(m.userData.base).multiplyScalar(k);
  }

  nameTexture(aspect) {
    return canvasTexture(2048, Math.round(2048 / aspect), (c, w, h) => {
      c.fillStyle = "#fff";
      c.textBaseline = "alphabetic";
      // red is painted in the lettering colour, green in the logo's orange
      c.fillStyle = "#0f0";
      drawMark(c, h * 0.06, h * 0.14, h * 0.70);
      c.fillStyle = "#f00";
      const a = h * 0.98 + drawWord(c, h * 0.98, h * 0.74, h * 0.50) + h * 0.30;
      c.fillRect(a, h * 0.20, h * 0.022, h * 0.58);
      c.font = `500 ${h * 0.60}px Figtree`;
      c.fillText(this.data.name, a + h * 0.28, h * 0.74);
    }, { srgb: false, aniso: 16 });
  }

  // ---- parts

  shell(assets) {
    this.doorParts = [];
    assets[`coach.${this.id}`].traverse((o) => {
      if (!o.isMesh) return;
      const group = o.parent.name, name = o.material.name;
      const inside = group === "interior";
      const m = new THREE.Mesh(bake(o), this.mat(name, inside));
      m.name = `${group}/${name}`;
      const solid = ["paint", "gloss", "under", "black"].includes(name) || (inside && ["liner", "wood"].includes(name));
      m.castShadow = solid;
      m.receiveShadow = name !== "glass" && !m.material.isMeshBasicMaterial;
      if (name === "glass") m.renderOrder = 10;
      if (inside) m.layers.enable(1);
      if (group.startsWith("door")) { this.doorParts.push(m); m.userData.door = true; }
      if (inside) (this.insideParts ??= []).push(m);
      this.body.add(m);
    });
  }

  instances(assets, part, mats, { inside = true, only, except, matName } = {}) {
    const src = assets.kit.getObjectByName(part), out = [];
    src.updateWorldMatrix(true, true);
    const inv = src.matrixWorld.clone().invert();
    src.traverse((o) => {
      if (!o.isMesh) return;
      const name = o.material.name;
      if ((only && !only.includes(name)) || except?.includes(name)) return;
      const geo = bake(o).applyMatrix4(inv);
      const im = new THREE.InstancedMesh(geo, this.mat(matName?.[name] ?? name, inside), mats.length);
      mats.forEach((m, i) => im.setMatrixAt(i, m));
      im.receiveShadow = !im.material.isMeshBasicMaterial;
      im.name = `${part}/${name}`;
      im.frustumCulled = false;
      out.push(im);
    });
    return out;
  }

  wheels(assets) {
    const { axles, wheelR } = this.data.dims, y = wheelR;
    this.hubs = [];
    const z = this.meta.halfWidth - 0.165;
    const spec = [["wheelFront", [axles[0]]], ["wheelRear", axles.slice(1)]];
    for (const [part, ax] of spec) {
      const slots = ax.flatMap((a) => [{ x: this.x0 + a, z, flip: 0 }, { x: this.x0 + a, z: -z, flip: Math.PI }]);
      const ims = this.instances(assets, part, slots.map(() => new THREE.Matrix4()), { inside: false });
      ims.forEach((im) => { im.castShadow = true; this.group.add(im); });
      this.hubs.push({ slots, ims });
    }
    // brake drums, so no daylight shows through the rims
    const drum = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.30, 0.30, 0.16, 24).rotateX(Math.PI / 2), this.mat("black", false), axles.length * 2);
    axles.forEach((a, i) => [1, -1].forEach((k, j) => drum.setMatrixAt(i * 2 + j, place(this.x0 + a, y, k * (z - (i ? 0.30 : 0.10))))));
    drum.frustumCulled = false;
    this.group.add(drum);
    this.wheelY = y;
    this.spin = 0;
    this.turnWheels();
  }

  turnWheels() {
    for (const { slots, ims } of this.hubs) {
      slots.forEach((s, i) => {
        Q.setFromEuler(E.set(0, 0, this.spin)).multiply(new THREE.Quaternion().setFromAxisAngle(P.set(0, 1, 0), s.flip));
        M.compose(P.set(s.x, this.wheelY, s.z), Q, S.set(1, 1, 1));
        ims.forEach((im) => im.setMatrixAt(i, M));
      });
      ims.forEach((im) => (im.instanceMatrix.needsUpdate = true));
    }
  }

  cabin(assets) {
    const d = this.data, fl = d.dims.floor, add = (ims) => ims.forEach((im) => { im.layers.enable(1); this.body.add(im); (this.insideParts ??= []).push(im); });
    this.lights = [];   // instanced status lights and tiles, with the seat each one belongs to
    this.fabrics = [];
    const screens = [];
    const hit = [];
    for (const dk of d.decks) {
      const list = this.seats.filter((s) => s.deck === dk.id);
      const ids = list.map((s) => this.index.get(s.id));
      if (dk.type === "recliner") {
        const at = list.map((s) => place(s.x, fl, s.z));
        const parts = this.instances(assets, "recliner", at);
        add(parts);
        this.fabrics.push(...parts.filter((p) => p.name.endsWith("/fabric")).map((im) => ({ im, ids })));
        this.status(assets, "reclinerStatus", at, ids, "status");
        this.status(assets, "reclinerTile", at, ids, "tile", dk.id);
        list.forEach((s) => {
          screens.push(place(s.x + 0.402 + 0.0136 * 0.937, fl + 0.93 - 0.0136 * 0.35, s.z, { ry: Math.PI / 2, rx: 0.358, sx: 0.236, sy: 0.133 }));
          hit.push({ id: this.index.get(s.id), box: [s.x + 0.02, fl + 0.62, s.z, 0.92, 1.24, 0.50] });
        });
      } else {
        const suite = dk.type === "suite", y = suite ? dk.bed - 0.14 : dk.bed;
        const wide = (s) => (suite ? 0.80 : s.col === 0 ? 0.70 : 0.50);
        const zc = (s) => (suite ? s.z + Math.sign(s.z) * 0.02 : s.z);
        add(this.instances(assets, "mattress", list.map((s) => place(s.x + (suite ? 0.06 : 0), y, zc(s), { sz: wide(s) }))));
        add(this.instances(assets, "pillow", list.map((s) => place(s.x + 0.70 + (suite ? 0.06 : 0), y + 0.205, zc(s), { rz: 0.16, sz: wide(s) < 0.6 ? 0.84 : 1.12 }))));
        const bl = this.instances(assets, "blanket", list.map((s) => place(s.x - 0.58, y + 0.135, zc(s), { sz: wide(s) < 0.6 ? 0.80 : 1.05 })));
        add(bl);
        this.fabrics.push(...bl.filter((p) => p.name.endsWith("/fabric")).map((im) => ({ im, ids })));
        if (suite) {
          const base = new THREE.InstancedMesh(new THREE.BoxGeometry(1.88, 1, 0.82), this.mat("wood", true), list.length);
          list.forEach((s, i) => base.setMatrixAt(i, place(s.x + 0.06, (fl + y) / 2, zc(s), { sy: y - fl })));
          add([base]);
          this.doorsAt = list.map((s) => ({ x: s.x - dk.pitch / 2 + 0.46, z: Math.sign(s.z) * this.meta.suite.wall, open: 1 }));
          this.suiteDoors = this.instances(assets, "suiteDoor", list.map(() => new THREE.Matrix4()));
          add(this.suiteDoors);
          this.suiteIds = list.map((s) => s.id);
          list.forEach((_, i) => this.setSuiteDoor(i, 1));
          add(this.instances(assets, "curtain", list.flatMap((s) => [-1, 1].map((k) => place(s.x - 0.05 + k * 0.90, 3.02, Math.sign(s.z) * 1.115, { sx: 0.52, sy: 1.28, sz: 0.62 }))), { matName: { fabric: "curtain" } }));
        } else {
          const rail = d.dims.ceil - 0.135, h = rail - dk.bed - 0.02;
          add(this.instances(assets, "curtain", list.filter((s) => s.col !== 2).map((s) => place(s.x + 0.66, rail, s.col === 0 ? 0.47 : -0.13, { sx: 0.95, sy: h })), { matName: { fabric: "curtain" } }));
        }
        const lightAt = list.map((s) => suite ? place(s.x + 0.32, d.dims.ceil - 0.30, Math.sign(s.z) * (this.meta.suite.wall - 0.026), { sx: 0.9 })
          : place(s.x + (s.col === 2 ? 0.42 : s.col === 1 ? -0.42 : 0), dk.bed + 0.02, s.col === 0 ? 0.452 : -0.112, { sx: 1.0 }));
        this.status(assets, "berthStatus", lightAt, ids, "status");
        this.status(assets, "berthTile", list.map((s) => place(s.x + (suite ? 0.05 : 0), y + 0.36, zc(s), { sx: suite ? 1.86 : 1.80, sz: wide(s) - 0.03 })), ids, "tile", dk.id);
        list.forEach((s) => hit.push({ id: this.index.get(s.id), box: suite ? [s.x, fl + 1.0, s.z, dk.pitch - 0.06, 2.0, 0.90] : [s.x, y + 0.42, s.z, 1.86, 0.84, wide(s)] }));
      }
    }
    // things to point at
    this.hits = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), this.seats.length);
    for (const h of hit) this.hits.setMatrixAt(h.id, place(h.box[0], h.box[1], h.box[2], { sx: h.box[3], sy: h.box[4], sz: h.box[5] }));
    this.hits.visible = false;
    this.group.add(this.hits);
    // driver's seat
    const [dx, dy, dz] = this.meta.driver;
    add(this.instances(assets, "recliner", [place(dx - 0.09, dz - 0.02, -dy, { rz: 0.17 })], { except: ["screen"], matName: { fabric: "leather", accent: "leather" } }));
    // every screen shares one drawing
    for (const [x, y, z, w, h] of this.meta.screens) screens.push(place(x + 0.0145, z, -y, { ry: Math.PI / 2, sx: w, sy: h }));
    this.screenTex = canvasTexture(768, 432, () => {});
    const sm = new THREE.MeshBasicMaterial({ map: this.screenTex, color: new THREE.Color(1.15, 1.15, 1.15), clippingPlanes: [this.clip] });
    this.screens = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), sm, screens.length);
    screens.forEach((m, i) => this.screens.setMatrixAt(i, m));
    this.screens.frustumCulled = false;
    this.screens.layers.enable(1);
    this.body.add(this.screens);
    this.insideParts.push(this.screens);
    const dashTex = canvasTexture(512, 160, (c, w, h) => {
      c.fillStyle = "#04070a";
      c.fillRect(0, 0, w, h);
      c.strokeStyle = this.theme.ui.accent;
      c.lineWidth = 6;
      for (const x of [100, 412]) { c.beginPath(); c.arc(x, 88, 56, Math.PI * 0.8, Math.PI * 1.75); c.stroke(); }
      c.fillStyle = "#f1f3f5";
      c.font = '600 46px Figtree';
      c.textAlign = "center";
      c.fillText("0", 100, 104);
      c.fillText("22°", 412, 104);
      c.font = '500 26px Figtree';
      c.fillText("Doors open", 256, 80);
      c.fillText(this.data.departs, 256, 116);
    });
    for (const [x, y, z, w, h, tilt] of this.meta.cockpitScreens) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: dashTex, clippingPlanes: [this.clip] }));
      p.applyMatrix4(place(x, z, -y, { ry: Math.PI / 2, rx: (tilt * Math.PI) / 180 }));
      p.translateZ(0.008);
      this.body.add(p);
    }
    this.paintSeats();
  }

  status(assets, part, at, ids, kind, deck) {
    const src = assets.kit.getObjectByName(part), inv = src.matrixWorld.clone().invert();
    src.traverse((o) => {
      if (!o.isMesh) return;
      const m = new THREE.MeshBasicMaterial({ transparent: kind === "tile", opacity: kind === "tile" ? 0 : 1, clippingPlanes: kind === "tile" ? null : [this.clip], depthWrite: kind !== "tile" });
      const im = new THREE.InstancedMesh(bake(o).applyMatrix4(inv), m, at.length);
      at.forEach((x, i) => im.setMatrixAt(i, x));
      ids.forEach((_, i) => im.setColorAt(i, col("#fff")));
      im.frustumCulled = false;
      if (kind === "tile") { im.visible = false; im.renderOrder = 20; }
      this.body.add(im);
      this.lights.push({ im, ids, kind, deck });
    });
  }

  /** Recolour the places. state is a list of free | booked | mine | held, in seat order. */
  paintSeats(state = this.state, hover = -1) {
    this.state = state;
    const c = new THREE.Color();
    for (const { im, ids, kind } of this.lights) {
      ids.forEach((id, i) => {
        const s = state[id];
        c.set(id === hover && s !== "booked" && s !== "held" ? (s === "mine" ? SEAT.mine : SEAT.hover) : SEAT[s]);
        c.multiplyScalar(kind === "tile" ? (s === "booked" || s === "held" ? 0.55 : 0.92) : s === "booked" ? 1.3 : s === "held" ? 0.7 : 2.4);
        im.setColorAt(i, c);
      });
      im.instanceColor.needsUpdate = true;
    }
    for (const { im, ids } of this.fabrics) {
      ids.forEach((id, i) => im.setColorAt(i, c.setScalar(state[id] === "booked" ? 0.42 : 1)));
      im.instanceColor.needsUpdate = true;
    }
  }

  showTiles(deck, k) {
    for (const l of this.lights) if (l.kind === "tile") {
      const o = l.deck === deck ? k : 0;
      l.im.material.opacity = o * 0.76;
      l.im.visible = o > 0.01;
    }
  }

  boards() {
    const b = this.meta.boardFront;
    this.led = canvasTexture(2048, 288, () => {}, { aniso: 16 });
    const m = new THREE.MeshBasicMaterial({ map: this.led, color: new THREE.Color(2.0, 2.0, 2.0), clippingPlanes: [this.clip] });
    const front = new THREE.Mesh(new THREE.PlaneGeometry(b.size[0], b.size[1]), m);
    front.applyMatrix4(place(b.pos[0] + 0.035, b.pos[2] + 0.01, 0, { ry: -Math.PI / 2, rx: 0 }));
    this.body.add(front);
    const d = this.data.dims, y = this.id === "dusk" ? 2.80 : this.id === "midnight" ? 3.18 : 2.70;
    const x = this.id === "dawn" ? this.x0 + 3.47 : this.x0 + d.door[1] + 1.02;
    const side = new THREE.Mesh(new THREE.PlaneGeometry(1.20, 1.20 * 288 / 2048), m);
    side.position.set(x, y, this.meta.inner - 0.01);
    this.body.add(side);
    const back = new THREE.Mesh(new THREE.PlaneGeometry(1.24, 0.20), this.mat("black", true));
    back.position.set(x, y, this.meta.inner - 0.02);
    this.body.add(back);
    this.setRoute({ from: "Pune", to: "Goa" });
  }

  /** Amber dot-matrix destination board. */
  setRoute(route) {
    const w = 256, h = 36, cv = new OffscreenCanvas(w, h), c = cv.getContext("2d", { willReadFrequently: true });
    const text = `${route.from} → ${route.to}`;
    let px = 31;
    c.fillStyle = "#fff";
    c.textBaseline = "middle";
    c.textAlign = "center";
    do c.font = `700 ${px--}px Figtree`; while (c.measureText(text).width > w - 12);
    c.fillText(text, w / 2, h / 2 + 2);
    const im = c.getImageData(0, 0, w, h).data;
    this.led.redraw((g, W) => {
      const k = W / w;
      g.fillStyle = "#0a0502";
      g.fillRect(0, 0, W, h * k);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = im[(y * w + x) * 4 + 3];
        g.fillStyle = a > 110 ? "#ffa938" : "#1d0f05";
        g.beginPath();
        g.arc((x + 0.5) * k, (y + 0.5) * k, k * (a > 110 ? 0.44 : 0.28), 0, 7);
        g.fill();
      }
    });
    this.route = route;
    this.drawScreen(0);
  }

  drawScreen(t) {
    const th = this.theme.ui, r = this.route;
    this.screenTex.redraw((c, w, h) => {
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, th.b);
      g.addColorStop(1, th.a);
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.fillStyle = th.accent;
      drawMark(c, 50, 43, 32);
      c.fillStyle = th.ink;
      c.font = '600 34px Figtree';
      c.fillText(this.data.name, 102, 71);
      c.font = '500 25px Figtree';
      c.fillStyle = th.soft;
      c.textAlign = "right";
      c.fillText(this.data.departs, w - 40, 72);
      c.textAlign = "left";
      // the road ahead, with the coach on it
      const Y = (x) => 250 + Math.sin(x * 0.011) * 34 + Math.sin(x * 0.027 + 1) * 10;
      const k = (t * 0.035) % 1, X = 50 + k * (w - 100);
      c.lineWidth = 7;
      c.lineCap = "round";
      c.strokeStyle = "rgba(255,255,255,.18)";
      c.beginPath();
      for (let x = 50; x <= w - 50; x += 6) c.lineTo(x, Y(x));
      c.stroke();
      c.strokeStyle = th.accent;
      c.beginPath();
      for (let x = 50; x <= X; x += 6) c.lineTo(x, Y(x));
      c.stroke();
      c.fillStyle = "#fff";
      c.beginPath();
      c.arc(X, Y(X), 11, 0, 7);
      c.fill();
      c.font = '600 30px Figtree';
      c.fillStyle = th.ink;
      c.fillText(r.from, 50, 362);
      c.textAlign = "right";
      c.fillText(r.to, w - 50, 362);
      c.textAlign = "left";
    });
  }

  // ---- movement

  setDoor(k) {
    this.doorK = k;
    const out = Math.min(k * 4, 1), slide = Math.max((k - 0.16) / 0.84, 0), e = slide * slide * (3 - 2 * slide);
    for (const m of this.doorParts) m.position.set(e * 0.98, 0, 0.15 * out * out * (3 - 2 * out));
  }

  setSuiteDoor(i, open) {
    const d = this.doorsAt[i];
    d.open = open;
    M.copy(place(d.x + open * 0.90, this.data.dims.floor + 0.01, d.z + Math.sign(d.z) * 0.038));
    this.suiteDoors.forEach((im) => { im.setMatrixAt(i, M); im.instanceMatrix.needsUpdate = true; });
  }

  setClip(y) { this.clip.constant = y; }

  /** Roll to x. The wheels turn by the distance, and the body leans with the change of speed. */
  moveTo(x, dt) {
    const dx = x - this.group.position.x;
    this.group.position.x = x;
    this.uCoach.value.x = x;
    if (dx) { this.spin -= dx / this.wheelY; this.turnWheels(); }
    const v = dt > 0 ? dx / dt : 0, s = this.sway;
    const acc = dt > 0 ? THREE.MathUtils.clamp((v - s.pv) / dt, -40, 40) : 0;
    s.pv = v;
    const h = Math.min(dt, 0.033);
    s.v += (-58 * s.a - 5.2 * s.v + acc * 0.030) * h;
    s.a += s.v * h;
    this.body.rotation.z = THREE.MathUtils.clamp(s.a, -0.03, 0.03);
    this.body.position.y = -Math.abs(s.a) * 0.6;
    return Math.abs(dx) > 1e-5 || Math.abs(s.v) > 1e-4 || Math.abs(s.a) > 1e-4;
  }
}
