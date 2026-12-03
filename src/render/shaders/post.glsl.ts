// Small post-processing shaders (kept in TS since they are tiny).

export const fullscreenVert = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Bicubic (Catmull-Rom, 9-tap via bilinear) upscale of the raytrace target. */
export const upscaleFrag = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uSourceSize;
varying vec2 vUv;

vec3 sampleCatmullRom(sampler2D tex, vec2 uv, vec2 texSize) {
  vec2 samplePos = uv * texSize;
  vec2 texPos1 = floor(samplePos - 0.5) + 0.5;
  vec2 f = samplePos - texPos1;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f));
  vec2 w1 = 1.0 + f * f * (-2.5 + 1.5 * f);
  vec2 w2 = f * (0.5 + f * (2.0 - 1.5 * f));
  vec2 w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w12 = w1 + w2;
  vec2 offset12 = w2 / w12;
  vec2 texPos0 = (texPos1 - 1.0) / texSize;
  vec2 texPos3 = (texPos1 + 2.0) / texSize;
  vec2 texPos12 = (texPos1 + offset12) / texSize;
  vec3 result = vec3(0.0);
  result += texture2D(tex, vec2(texPos0.x, texPos0.y)).rgb * w0.x * w0.y;
  result += texture2D(tex, vec2(texPos12.x, texPos0.y)).rgb * w12.x * w0.y;
  result += texture2D(tex, vec2(texPos3.x, texPos0.y)).rgb * w3.x * w0.y;
  result += texture2D(tex, vec2(texPos0.x, texPos12.y)).rgb * w0.x * w12.y;
  result += texture2D(tex, vec2(texPos12.x, texPos12.y)).rgb * w12.x * w12.y;
  result += texture2D(tex, vec2(texPos3.x, texPos12.y)).rgb * w3.x * w12.y;
  result += texture2D(tex, vec2(texPos0.x, texPos3.y)).rgb * w0.x * w3.y;
  result += texture2D(tex, vec2(texPos12.x, texPos3.y)).rgb * w12.x * w3.y;
  result += texture2D(tex, vec2(texPos3.x, texPos3.y)).rgb * w3.x * w3.y;
  return max(result, vec3(0.0));
}

void main() {
  gl_FragColor = vec4(sampleCatmullRom(tSource, vUv, uSourceSize), 1.0);
}
`;

/** ACES tone mapping, vignette, film grain, sRGB encode. */
export const finalFrag = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uExposure;
uniform float uTime;
uniform float uGrain;
uniform float uVignette;
uniform vec2 uResolution;
varying vec2 vUv;

// ACES fitted (Stephen Hill): sRGB → ACEScg-ish → RRT+ODT fit → sRGB.
const mat3 ACESInputMat = mat3(
  0.59719, 0.07600, 0.02840,
  0.35458, 0.90834, 0.13383,
  0.04823, 0.01566, 0.83777);
const mat3 ACESOutputMat = mat3(
   1.60475, -0.10208, -0.00327,
  -0.53108,  1.10813, -0.07276,
  -0.07367, -0.00605,  1.07602);
vec3 RRTAndODTFit(vec3 v) {
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return a / b;
}
vec3 acesFitted(vec3 c) {
  c = ACESInputMat * c;
  c = RRTAndODTFit(c);
  c = ACESOutputMat * c;
  return clamp(c, 0.0, 1.0);
}

vec3 linearToSRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 hdr = texture2D(tDiffuse, vUv).rgb * uExposure;
  vec3 c = acesFitted(hdr);

  vec2 q = vUv - 0.5;
  q.x *= uResolution.x / uResolution.y;
  float vig = 1.0 - uVignette * smoothstep(0.35, 1.15, length(q));
  c *= vig;

  c = linearToSRGB(c);

  // Triangular-ish film grain, stronger in the mid-tones; also dithers banding.
  vec2 px = vUv * uResolution;
  float t = fract(uTime * 7.31);
  float n = hash12(px + t * 1301.7) + hash12(px * 1.37 - t * 811.3) - 1.0;
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  c += n * uGrain * (0.35 + 0.65 * (1.0 - abs(lum * 2.0 - 1.0)));

  gl_FragColor = vec4(c, 1.0);
}
`;
