import * as THREE from "three";

// The camera is one body moving through one space. Every move is a spline through timed keys,
// with no speed at either end, so any stage can flow into any other without a cut.

const qa = new THREE.Quaternion();
export const look = (from, to, up = [0, 1, 0]) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(...from), new THREE.Vector3(...to), new THREE.Vector3(...up)));
export const turn = (ry, rx) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, "YXZ"));

/** pose: { pos: [x,y,z], q: Quaternion, fov, sx, sy }  (sx, sy shift the picture, as a share of the screen) */
export class Rig {
  constructor(camera) {
    this.camera = camera;
    this.pose = { pos: [0, 2, 20], q: new THREE.Quaternion(), fov: 30, sx: 0, sy: 0 };
    this.flight = null;
  }

  vec(p) { return [...p.pos, p.q.x, p.q.y, p.q.z, p.q.w, p.fov, p.sx, p.sy]; }

  /** keys: poses with t from 0 to 1; missing fields carry over from the last key. */
  fly(keys, seconds, onStep) {
    this.flight?.stop();
    const K = [{ t: 0, v: this.vec(this.pose) }];
    let last = this.pose;
    for (const k of keys) {
      const p = { ...last, ...k };
      const v = this.vec(p), o = K[K.length - 1].v;
      if (v[3] * o[3] + v[4] * o[4] + v[5] * o[5] + v[6] * o[6] < 0) for (let i = 3; i < 7; i++) v[i] = -v[i];
      K.push({ t: k.t ?? 1, v });
      last = p;
    }
    const n = K.length, d = K[0].v.length;
    K.forEach((k, i) => {
      if (i === 0 || i === n - 1) { k.m = new Array(d).fill(0); return; }
      const a = K[i - 1], b = K[i + 1], h0 = k.t - a.t, h1 = b.t - k.t;
      // weighted slopes that never overshoot a turning point
      k.m = k.v.map((x, j) => {
        const s0 = (x - a.v[j]) / h0, s1 = (b.v[j] - x) / h1;
        if (s0 * s1 <= 0) return 0;
        const m = (s0 * h1 + s1 * h0) / (h0 + h1), lim = 3 * Math.min(Math.abs(s0), Math.abs(s1));
        return Math.sign(m) * Math.min(Math.abs(m), lim);
      });
    });
    return new Promise((done) => {
      const f = (this.flight = {
        t: 0, stop: () => { if (this.flight === f) this.flight = null; done(false); },
        step: (dt) => {
          f.t = Math.min(f.t + dt / seconds, 1);
          let i = 1;
          while (i < n - 1 && f.t > K[i].t) i++;
          const a = K[i - 1], b = K[i], h = b.t - a.t, s = (f.t - a.t) / h, s2 = s * s, s3 = s2 * s;
          const v = a.v.map((x, j) => (2 * s3 - 3 * s2 + 1) * x + (s3 - 2 * s2 + s) * h * a.m[j] + (3 * s2 - 2 * s3) * b.v[j] + (s3 - s2) * h * b.m[j]);
          this.set(v);
          onStep?.(f.t);
          if (f.t >= 1) { this.flight = null; done(true); }
        },
      });
    });
  }

  set(v) {
    const p = this.pose;
    p.pos = [v[0], v[1], v[2]];
    p.q = new THREE.Quaternion(v[3], v[4], v[5], v[6]).normalize();
    p.fov = v[7];
    p.sx = v[8];
    p.sy = v[9];
  }

  /** Glide toward a live target, for looking round and walking. */
  chase(to, dt, rate) {
    const k = 1 - Math.exp(-rate * dt), p = this.pose;
    p.pos = p.pos.map((x, i) => x + (to.pos[i] - x) * k);
    p.q = qa.copy(p.q).slerp(to.q, k).clone();
    for (const f of ["fov", "sx", "sy"]) p[f] += (to[f] - p[f]) * k;
  }

  apply(w, h, extra) {
    const c = this.camera, p = this.pose;
    c.position.set(...p.pos);
    c.quaternion.copy(p.q);
    if (extra) { c.position.add(extra.pos); c.quaternion.multiply(extra.q); }
    c.fov = p.fov;
    c.aspect = w / h;
    if (Math.abs(p.sx) + Math.abs(p.sy) > 1e-5) c.setViewOffset(w, h, -p.sx * w, -p.sy * h, w, h);
    else c.clearViewOffset();
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }
}

/** Find the pose along a direction that fits a box inside the free part of the screen. */
export function frame({ box, dir, aim, fov, w, h, inset, fill = 0.94, settle = 0 }) {
  const cam = new THREE.PerspectiveCamera(fov, w / h, 0.1, 500), v = new THREE.Vector3();
  const D = new THREE.Vector3(...dir).normalize(), A = new THREE.Vector3(...aim);
  const free = { x: (w - inset.l - inset.r) / w, y: (h - inset.t - inset.b) / h };
  let s = 20, b;
  const measure = () => {
    cam.position.copy(A).addScaledVector(D, s);
    cam.lookAt(A);
    cam.updateMatrixWorld();
    b = [9, 9, -9, -9];
    for (const x of [box[0], box[3]]) for (const y of [box[1], box[4]]) for (const z of [box[2], box[5]]) {
      v.set(x, y, z).project(cam);
      b = [Math.min(b[0], v.x), Math.min(b[1], v.y), Math.max(b[2], v.x), Math.max(b[3], v.y)];
    }
  };
  for (let i = 0; i < 14; i++) {
    measure();
    s *= Math.max((b[2] - b[0]) / 2 / (free.x * fill), (b[3] - b[1]) / 2 / (free.y * fill));
    s = Math.max(s, 5);
  }
  measure();
  const spare = Math.max(0, free.y - (b[3] - b[1]) / 2);   // settle 1 stands the box on the bottom of the free area
  const cx = (inset.l + (w - inset.l - inset.r) / 2) / w, cy = (inset.t + (h - inset.t - inset.b) / 2) / h + (spare / 2) * settle;
  return { pos: cam.position.toArray(), q: cam.quaternion.clone(), fov, sx: cx - (b[0] + b[2] + 2) / 4, sy: cy - (2 - b[1] - b[3]) / 4 };
}
