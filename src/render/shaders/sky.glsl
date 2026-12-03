// ---------------------------------------------------------------------------
// sky.glsl — procedural celestial sphere: several star layers plus a faint
// Milky-Way-like band. Evaluated in the ray's final (lensed) direction.
// ---------------------------------------------------------------------------

// Cube-map style projection: returns face uv in [-1, 1] and a face id.
vec2 cubeFace(vec3 d, out int face, out vec3 axisN, out vec3 axisU, out vec3 axisV) {
  vec3 a = abs(d);
  if (a.x >= a.y && a.x >= a.z) {
    face = d.x > 0.0 ? 0 : 1;
    axisN = vec3(sign(d.x), 0.0, 0.0); axisU = vec3(0.0, 0.0, 1.0); axisV = vec3(0.0, 1.0, 0.0);
    return d.zy / a.x;
  } else if (a.y >= a.z) {
    face = d.y > 0.0 ? 2 : 3;
    axisN = vec3(0.0, sign(d.y), 0.0); axisU = vec3(1.0, 0.0, 0.0); axisV = vec3(0.0, 0.0, 1.0);
    return d.xz / a.y;
  }
  face = d.z > 0.0 ? 4 : 5;
  axisN = vec3(0.0, 0.0, sign(d.z)); axisU = vec3(1.0, 0.0, 0.0); axisV = vec3(0.0, 1.0, 0.0);
  return d.xy / a.z;
}

vec3 starLayer(vec3 d, float cells, float prob, int seed, float sizeMul, float flux) {
  int face; vec3 n, u, v;
  vec2 uv = cubeFace(d, face, n, u, v);
  vec2 g = (uv * 0.5 + 0.5) * cells;
  ivec2 cell = ivec2(floor(g));
  vec3 h = hash33(ivec3(cell.x, cell.y, face * 7919 + seed));
  if (h.x > prob) return vec3(0.0);
  vec3 h2 = hash33(ivec3(cell.x + 4513, cell.y - 2203, face * 131 + seed * 17));
  vec2 starUV = ((vec2(cell) + 0.2 + 0.6 * h2.xy) / cells) * 2.0 - 1.0;
  vec3 sd = normalize(n + starUV.x * u + starUV.y * v);
  float ang = length(d - sd);

  float sigma = max(uPixelAngle * sizeMul, 2.0e-4);
  // Steep power law: a few bright stars, many faint ones.
  float bright = flux * (pow(h.y, 10.0) * 6.0 + 0.06);
  // Energy-conserving point spread: wider footprint → lower peak.
  float peak = bright * (uPixelAngle * uPixelAngle) / (sigma * sigma);
  float T = mix(2800.0, 14000.0, pow(h.z, 1.8));
  return blackbody(T) * peak * exp(-0.5 * ang * ang / (sigma * sigma));
}

vec3 galaxy(vec3 d, out float bandMask) {
  vec3 pole = normalize(vec3(0.32, 1.0, -0.42));
  float lat = dot(d, pole);
  float band = exp(-lat * lat / 0.045);
  float wide = exp(-lat * lat / 0.35);
  bandMask = band;

  float f = fbm(d * 2.6, 5) * 0.5 + 0.5;
  float fine = fbm(d * 9.0 + 3.0, 3) * 0.5 + 0.5;
  float dust = smoothstep(0.52, 0.78, fbm(d * 5.0 + vec3(7.0, 1.0, 3.0), 4) * 0.5 + 0.5);

  vec3 warm = vec3(0.95, 0.72, 0.52);
  vec3 cool = vec3(0.42, 0.48, 0.78);
  vec3 col = mix(cool, warm, smoothstep(0.3, 0.8, f));
  float glow = band * (0.35 + 0.9 * f * fine) * (1.0 - 0.8 * dust * band);
  vec3 neb = col * glow * 0.11 + cool * wide * 0.012;

  // A couple of faint emission-nebula patches.
  float emission = smoothstep(0.62, 0.9, fbm(d * 1.7 + vec3(11.0), 4) * 0.5 + 0.5);
  neb += vec3(0.75, 0.25, 0.35) * emission * band * 0.05;
  return neb;
}

vec3 sky(vec3 d) {
  float band;
  vec3 col = galaxy(d, band);
  col += starLayer(d, 60.0, 0.22, 1, 0.9, 1.4);
  col += starLayer(d, 160.0, 0.12, 2, 0.8, 0.6);
  col += starLayer(d, 380.0, 0.03 + 0.22 * band, 3, 0.7, 0.35);
  return col * uSkyBrightness;
}
