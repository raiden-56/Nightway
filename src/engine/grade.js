import { BlendFunction, Effect } from "postprocessing";
import { Uniform } from "three";

/** Film response (AgX) with a firmer curve and fuller colour than its default look, plus dither so skies never band. */
const FRAG = /* glsl */ `
uniform float exposure, power, sat;
const mat3 TO2020 = mat3(vec3(0.6274, 0.0691, 0.0164), vec3(0.3293, 0.9195, 0.0880), vec3(0.0433, 0.0113, 0.8956));
const mat3 FROM2020 = mat3(vec3(1.6605, -0.1246, -0.0182), vec3(-0.5876, 1.1329, -0.1006), vec3(-0.0728, -0.0083, 1.1187));
const mat3 INSET = mat3(vec3(0.856627153315983, 0.137318972929847, 0.11189821299995), vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903), vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859));
const mat3 OUTSET = mat3(vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826), vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294), vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405));
vec3 curve(vec3 x) { vec3 x2 = x * x, x4 = x2 * x2; return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232; }
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
  vec3 c = INSET * (TO2020 * (max(inputColor.rgb, 0.0) * exposure));
  c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0);
  c = max(curve(c), 0.0);
  c = pow(c, vec3(power));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, mix(sat, 0.82, smoothstep(0.55, 0.95, l))), 0.0);   // light burns out to white, not to pink
  c = clamp(FROM2020 * pow(max(OUTSET * c, 0.0), vec3(2.2)), 0.0, 1.0);
  vec2 d = uv - 0.5;
  c *= 1.0 - 0.42 * smoothstep(0.32, 0.86, length(d * vec2(1.0, 0.92)));
  float n = hash12(uv * resolution + fract(time) * 61.0) + hash12(uv * resolution + 17.3 + fract(time) * 43.0) - 1.0;
  c += n * (0.0035 + 0.010 * sqrt(max(l, 0.0))) * sqrt(max(c, 0.0));
  outputColor = vec4(max(c, 0.0), 1.0);
}`;

export class GradeEffect extends Effect {
  constructor() {
    super("GradeEffect", FRAG, { blendFunction: BlendFunction.SRC, uniforms: new Map([["exposure", new Uniform(1)], ["power", new Uniform(1.18)], ["sat", new Uniform(1.34)]]) });
  }
  set(k, v) { this.uniforms.get(k).value = v; }
}
