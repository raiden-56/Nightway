import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { LIGHT } from "./theme.js";
import fleet from "../../shared/fleet.json";

const AT = import.meta.env.BASE_URL;   // where the files are served from

export { fleet };
export const COACHES = fleet.coaches;

async function bitmap(url, flip = true) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return createImageBitmap(await r.blob(), { imageOrientation: flip ? "flipY" : "none", colorSpaceConversion: "none", premultiplyAlpha: "none" });
}

async function texture(url, { srgb = false, repeat = true, aniso = 8, mips = true } = {}) {
  const t = new THREE.Texture(await bitmap(url));
  t.flipY = false;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const SOFT = { sunset: [1.9, 1.55, 1.30], night: [0.30, 0.38, 0.52], dawn: [1.7, 1.45, 1.35] };

/** Unpack an 8-bit environment to half floats and turn it to three's own longitude. */
async function environment(url, soft, turn = 0) {
  const b = await bitmap(url, false), w = b.width, h = b.height;
  const cv = new OffscreenCanvas(w, h), cx = cv.getContext("2d", { willReadFrequently: true });
  cx.drawImage(b, 0, 0);
  const src = cx.getImageData(0, 0, w, h).data, out = new Uint16Array(w * h * 4);
  const lut = new Uint16Array(256);
  for (let i = 0; i < 256; i++) { const c = Math.pow(i / 255, 2.2); lut[i] = THREE.DataUtils.toHalfFloat(c / Math.max(1 - c, 0.004)); }
  const shift = Math.round((1 - turn / 360) * w), one = THREE.DataUtils.toHalfFloat(1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (((h - 1 - y) * w) + ((x + (w >> 2) + shift) % w)) * 4, d = (y * w + x) * 4;
    // a long softbox behind the camera, so the bodywork carries one clean highlight from nose to tail
    const el = ((y + 0.5) / h - 0.5) * 180, az = Math.sin(((x + 0.5) / w - 0.5) * 2 * Math.PI);
    const k = Math.exp(-(((el - 33) / 6.5) ** 2)) * Math.max(0, Math.min(1, (az - 0.25) / 0.45)) + 0.22 * Math.exp(-(((el - 10) / 9) ** 2)) * Math.max(0, az);
    if (k > 0.004) for (let i = 0; i < 3; i++) { const c = Math.pow(src[s + i] / 255, 2.2); out[d + i] = THREE.DataUtils.toHalfFloat(c / Math.max(1 - c, 0.004) + soft[i] * k); }
    else { out[d] = lut[src[s]]; out[d + 1] = lut[src[s + 1]]; out[d + 2] = lut[src[s + 2]]; }
    out[d + 3] = one;
  }
  const t = new THREE.DataTexture(out, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export async function loadAssets(renderer, small, onProgress) {
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const jobs = {}, out = {};
  const add = (k, p) => (jobs[k] = p);
  for (const c of COACHES) {
    add(`coach.${c.id}`, gltf.loadAsync(`${AT}models/${c.id}.glb`).then((g) => g.scene));
    add(`meta.${c.id}`, fetch(`${AT}models/${c.id}.json`).then((r) => r.json()));
    add(`sky.${c.sky}`, texture(`${AT}env/${c.sky}${small ? "-sm" : ""}.webp`, { mips: false, aniso: 1 }));
    add(`env.${c.sky}`, environment(`${AT}env/${c.sky}-env.webp`, SOFT[c.sky], LIGHT[c.sky].turn));
  }
  add("kit", gltf.loadAsync(`${AT}models/kit.glb`).then((g) => g.scene));
  add("skyInfo", fetch(`${AT}env/sky.json`).then((r) => r.json()));
  add("asphalt", texture(`${AT}tex/asphalt.webp`));
  add("asphaltN", texture(`${AT}tex/asphalt-n.webp`));
  add("macro", texture(`${AT}tex/macro.webp`));
  add("oak", texture(`${AT}tex/oak.webp`, { srgb: true }));
  add("moon", texture(`${AT}tex/moon.webp`, { srgb: true, repeat: false }));
  add("fonts", Promise.all(['600 64px Figtree', '700 64px Figtree'].map((f) => document.fonts.load(f, "Nightway ₹"))));
  const keys = Object.keys(jobs);
  let done = 0;
  await Promise.all(keys.map((k) => jobs[k].then((v) => { out[k] = v; onProgress?.(++done / keys.length); })));
  const pm = new THREE.PMREMGenerator(renderer);
  for (const c of COACHES) {
    out[`pmrem.${c.sky}`] = pm.fromEquirectangular(out[`env.${c.sky}`]).texture;
    out[`env.${c.sky}`].dispose();
  }
  pm.dispose();
  return out;
}

export function canvasTexture(w, h, draw, { srgb = true, repeat = false, aniso = 8 } = {}) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  const cx = cv.getContext("2d");
  draw(cx, w, h);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.redraw = (fn) => { cx.clearRect(0, 0, w, h); fn(cx, w, h); t.needsUpdate = true; };
  return t;
}
