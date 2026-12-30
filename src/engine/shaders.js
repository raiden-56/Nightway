// Shader pieces shared by the sky, the ground, the name letters and the coaches.

/** Reads the packed sky strips back to HDR and blends between two of them. */
export const SKY = /* glsl */ `
uniform sampler2D skyA, skyB;
uniform vec3 zenA, zenB;
uniform vec2 skyGain, skyTurn;
uniform float skyMix;
vec3 skyDecode(vec3 c) { c = pow(c, vec3(2.2)); return c / max(1.0 - c, 0.004); }
vec3 skyOne(sampler2D s, vec3 d, vec3 zen, float turn) {
  float el = degrees(asin(clamp(d.y, -1.0, 1.0)));
  float u = atan(d.x, -d.z) / 6.2831853 + 0.5 - turn;
  vec3 c = skyDecode(textureLod(s, vec2(u, clamp((el + 14.0) / 66.0, 0.002, 0.998)), 0.0).rgb);
  c = mix(c, zen, smoothstep(36.0, 52.0, el));
  return c * mix(1.0, 0.4, smoothstep(-7.0, -14.0, el));
}
vec3 skyColor(vec3 d) {
  vec3 a = skyMix < 0.999 ? skyOne(skyA, d, zenA, skyTurn.x) * skyGain.x : vec3(0.0);
  vec3 b = skyMix > 0.001 ? skyOne(skyB, d, zenB, skyTurn.y) * skyGain.y : vec3(0.0);
  return mix(a, b, skyMix);
}`;

export const DOME_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

export const DOME_FRAG = /* glsl */ `
${SKY}
uniform sampler2D moonMap;
uniform vec3 moonDir;
uniform float moonOn;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 c = skyColor(d);
  if (moonOn > 0.001) {
    vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), moonDir)), u = cross(moonDir, r);
    vec2 q = vec2(dot(d, -r), dot(d, u)) / 0.025;
    float k = length(q), front = step(0.0, dot(d, moonDir));
    vec3 m = mix(vec3(0.80), texture2D(moonMap, q * 0.5 + 0.5).rgb, 0.62);
    float disc = (1.0 - smoothstep(0.975, 1.0, k)) * front;
    float halo = front * (0.055 * exp(-k * 0.55) + 0.020 * exp(-k * 0.13));
    c = mix(c, m * m * vec3(5.4, 5.0, 4.3), disc * moonOn) + vec3(0.62, 0.74, 1.0) * halo * 1.8 * moonOn * (1.0 - disc);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

/** World position, with the coach's own offset removed so paint and light stay put while it rolls. */
export const COACH_VERT_PARS = /* glsl */ `
varying vec3 vCoach;
uniform vec3 uCoach;`;
export const COACH_VERT = /* glsl */ `
vec4 cw = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  cw = instanceMatrix * cw;
#endif
vCoach = (modelMatrix * cw).xyz - uCoach;`;

const SD = /* glsl */ `
float band(float d, float w) { float f = fwidth(d); return 1.0 - smoothstep(w - f, w + f, abs(d)); }
float below(float d) { float f = fwidth(d); return 1.0 - smoothstep(-f, f, d); }`;

/** Liveries, painted from coach coordinates: x nose to tail, y up, z toward the door side. */
export const LIVERY = {
  dusk: /* glsl */ `
    float t = clamp((p.x + 4.2) / 10.4, 0.0, 1.0);
    float edge = 0.36 + 1.02 * pow(t, 2.1);
    float e2 = 0.30 + 0.80 * pow(t, 2.6);
    c = mix(c, uP2, below(p.y - edge) * flank);
    c = mix(c, uP3, below(p.y - e2) * flank);
    c = mix(c, uLine, (band(p.y - edge, 0.014) + band(p.y - edge - 0.055, 0.006)) * flank);
    metal = max(metal, band(p.y - edge, 0.014) * flank);`,
  midnight: /* glsl */ `
    float q = p.x - (p.y - 0.3) * 0.554;   // leaning like the road in the logo
    float skirt = below(p.y - 0.50);
    c = mix(c, uP2, skirt * flank);
    c = mix(c, uP2, below(4.62 - q) * flank);
    c = mix(c, uP3, band(q - 4.40, 0.105) * flank);
    c = mix(c, uLine, band(q - 4.62, 0.055) * flank);`,
  dawn: /* glsl */ `
    float t = clamp((p.x + 4.6) / 12.0, 0.0, 1.0);
    float s = t * t * (3.0 - 2.0 * t);
    float a = p.y - (0.34 + 2.75 * pow(s, 1.55)), b = p.y - (0.34 + 1.92 * pow(s, 1.75)), d = p.y - (0.32 + 1.18 * pow(s, 2.0));
    c = mix(c, uP2, below(a) * flank);
    c = mix(c, uP3, below(b) * flank);
    c = mix(c, uP4, below(d) * flank);
    float l = band(a, 0.010) + band(b, 0.010) + band(d, 0.010);
    c = mix(c, uLine, min(l, 1.0) * flank);
    metal = max(metal, min(l, 1.0) * flank);`,
};

export const paintPars = /* glsl */ `
varying vec3 vCoach;
uniform vec3 uP2, uP3, uP4, uLine, uInk, uMark, uCut;
uniform sampler2D uName;
uniform vec4 uNameBox;
float gMetal;
${SD}`;

export const paintColor = (id) => /* glsl */ `
{
  vec3 p = vCoach, c = diffuseColor.rgb;
  float metal = 0.0, flank = smoothstep(0.95, 1.06, abs(p.z)) * step(p.y, 3.3);
  ${LIVERY[id]}
  vec2 n = (p.xy - uNameBox.xy) / uNameBox.zw;
  if (p.z < 0.0) n.x = 1.0 - n.x;
  if (n.x > 0.0 && n.x < 1.0 && n.y > 0.0 && n.y < 1.0 && flank > 0.0) {
    vec2 k = texture2D(uName, n).rg;
    c = mix(mix(c, uInk, k.r), uMark, k.g);
    metal *= 1.0 - max(k.r, k.g);
  }
  gMetal = metal;
  diffuseColor.rgb = c;
}`;

/** Two-sided shells show a flat dark face where the roof is cut away. */
export const CUT = /* glsl */ `
if (!gl_FrontFacing) gl_FragColor = vec4(uCut, 1.0);`;

/** Warm strip lights, worked out per pixel instead of with real lamps, so all three cabins stay lit for free. */
export const cabinPars = /* glsl */ `
varying vec3 vCoach;
uniform vec3 uWarm;
uniform float uCabin;
float strip(vec3 p, vec3 n, float y, float z) {
  vec2 l = vec2(y, z) - p.yz;
  float d = length(l);
  return (max(dot(n.yz, l / d), 0.0) * 0.86 + 0.14) / (0.30 + d);
}`;

export const CABIN = {
  dusk: /* glsl */ `
    e = strip(p, n, 3.33, 0.87) + strip(p, n, 3.33, -0.87) + 0.55 * (strip(p, n, 2.83, 0.79) + strip(p, n, 2.83, -0.79));
    e += 0.10 * (strip(p, n, 1.23, 0.535) + strip(p, n, 1.23, -0.005));
    e *= mix(0.42, 1.0, smoothstep(1.2, 2.3, p.y));`,
  midnight: /* glsl */ `
    float under = 1.0 - smoothstep(2.20, 2.36, p.y);
    float shelf = smoothstep(0.02, 0.22, abs(p.z - 0.17) - 0.28) * under;
    e = (strip(p, n, 3.71, 0.88) + strip(p, n, 3.71, -0.88)) * (1.0 - 0.94 * shelf);
    e += 0.62 * (strip(p, n, 2.24, 0.50) + strip(p, n, 2.24, -0.16)) * under;
    e += 0.12 * (strip(p, n, 1.01, 0.505) + strip(p, n, 1.01, -0.035));
    e *= mix(0.45, 1.0, smoothstep(1.0, 1.9, p.y));`,
  dawn: /* glsl */ `
    float aisle = 1.0 - smoothstep(0.30, 0.34, abs(p.z));
    float s = sign(p.z);
    e = mix(1.55 * strip(p, n, 3.45, 0.88 * s) + 0.75 * strip(p, n, 1.92, 0.86 * s), 0.85 * (strip(p, n, 3.36, 0.29) + strip(p, n, 3.36, -0.29)), aisle);
    e += 0.10 * (strip(p, n, 1.23, 0.27) + strip(p, n, 1.23, -0.27)) * aisle;
    e *= mix(0.50, 1.0, smoothstep(1.2, 2.1, p.y));`,
};

export const cabinLight = (id) => /* glsl */ `
{
  vec3 p = vCoach, n = inverseTransformDirection(normal, viewMatrix);
  float e = 0.0;
  ${CABIN[id]}
  reflectedLight.indirectDiffuse += uWarm * (e * uCabin) * diffuseColor.rgb;
  reflectedLight.indirectSpecular += uWarm * (e * uCabin * 0.10) * (0.04 + 0.5 * metalnessFactor) * (1.0 - roughnessFactor);
}`;

export const GROUND_PARS = /* glsl */ `
${SKY}
varying vec3 vW;
varying vec4 vRef;
uniform sampler2D tAsp, tAspN, tMac, tRef, tBay;
uniform vec4 uBox[2];        // x, half length, half width, strength
uniform vec4 uGlow[2];       // window spill rgb, headlamps
uniform vec3 uAmb, uPool;
uniform float uRefOn;
float gWet;
float gDry;
vec3 gN;
float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }`;

export const GROUND_MAP = /* glsl */ `
{
  vec2 w = vW.xz;
  vec3 a = texture2D(tAsp, w / 2.6).rgb;
  vec3 a2 = texture2D(tAsp, w.yx / 9.3 + 0.37).rgb;
  vec3 m = texture2D(tMac, w / 52.0 + 0.13).rgb;
  vec3 m2 = texture2D(tMac, w / 11.0).rgb;
  float dist = length(vW - cameraPosition);
  gWet = smoothstep(0.50, 0.68, m.r + (m2.r - 0.5) * 0.30 - a.b * 0.05);
  float tone = mix(0.55, 1.45, a.r) * mix(0.78, 1.22, a2.g) * mix(0.72, 1.28, m2.g) * mix(0.8, 1.2, m.b);
  vec3 c = vec3(0.050, 0.049, 0.052) * tone;
  // painted bay, worn where the stone shows through
  vec2 b = (w - vec2(-12.0, -4.2)) / vec2(24.0, 8.4);
  if (b.x > 0.0 && b.x < 1.0 && b.y > 0.0 && b.y < 1.0) {
    vec4 t = texture2D(tBay, vec2(b.x, 1.0 - b.y));
    float wear = smoothstep(0.20, 0.62, a.b * 0.55 + m2.g * 0.55 + a2.r * 0.15 - 0.10);
    c = mix(c, t.rgb * 0.50 * mix(0.75, 1.1, a.r), t.a * wear * 0.88);
  }
  diffuseColor.rgb = c * mix(1.0, 0.45, gWet);
  gDry = mix(a.g, 0.62, smoothstep(12.0, 45.0, dist));
  vec3 tn = texture2D(tAspN, w / 2.6).xyz * 2.0 - 1.0;
  float flat_ = 0.42 * mix(1.0, 0.10, gWet) * mix(1.0, 0.12, smoothstep(6.0, 40.0, dist));
  gN = normalize(vec3(tn.x * flat_, 1.0, -tn.y * flat_));
}`;

export const GROUND_END = /* glsl */ `
{
  vec3 V = normalize(cameraPosition - vW);
  float dist = length(vW - cameraPosition);
  vec3 lit = vec3(0.0);
  float occ = 1.0;
  for (int i = 0; i < 2; i++) {
    vec2 q = vW.xz - vec2(uBox[i].x, 0.0);
    float d = sdBox(q, uBox[i].yz - 0.25);
    occ *= mix(1.0, mix(0.10, 1.0, smoothstep(-0.9, 1.5, d)), uBox[i].w);
    float side = exp(-max(abs(q.y) - uBox[i].z, 0.0) / 1.5) * smoothstep(0.6, -0.9, abs(q.x) - uBox[i].y) * step(uBox[i].z - 0.1, abs(q.y));
    lit += uGlow[i].rgb * side * uBox[i].w;
    float f = -(q.x + uBox[i].y);
    float beam = smoothstep(0.0, 1.8, f) * exp(-f / 7.5);
    float wz = 0.42 + max(f, 0.0) * 0.20;
    beam *= exp(-pow((q.y - 0.95) / wz, 2.0)) + exp(-pow((q.y + 0.95) / wz, 2.0));
    lit += vec3(1.0, 0.90, 0.74) * beam * uGlow[i].w * uBox[i].w;
  }
  // bollard lamps along the wall
  float lx = (fract(vW.x / 8.0) - 0.5) * 8.0;
  lit += uPool * exp(-(lx * lx + pow(abs(vW.z - 19.5) - 39.1, 2.0)) / 3.4);
  vec3 c = outgoingLight * mix(0.35, 1.0, occ) + diffuseColor.rgb * (uAmb * occ + lit);
  float cosT = max(dot(V, gN), 0.0);
  float F = 0.035 + 0.965 * pow(1.0 - cosT, 5.0);
  float gloss = mix(0.30 * (1.0 - gDry * 0.55), 0.96, gWet);
  vec3 R;
  if (uRefOn > 0.5) {
    vec2 uv = vRef.xy / vRef.w + gN.xz * mix(0.055, 0.020, gWet);
    float lod = mix(4.2, 0.6, gWet);
    R = textureLod(tRef, uv, lod).rgb;
  } else {
    vec3 r = reflect(-V, gN);
    R = skyColor(normalize(vec3(r.x, abs(r.y) + 0.01, r.z)));
  }
  c += R * F * gloss * mix(0.55, 1.0, occ);
  c /= 1.0 + 0.42 * max(dot(c, vec3(0.3, 0.6, 0.1)) - 0.9, 0.0);   // keep the sun's glint from flaring
  // the yard melts into the horizon
  vec3 h = normalize(vec3(-V.x, 0.0, -V.z));
  float fog = 1.0 - exp(-pow(dist / 105.0, 2.2));
  c = mix(c, skyColor(normalize(vec3(h.x, -0.010, h.z))), fog);
  outgoingLight = c;
}`;
