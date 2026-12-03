// ---------------------------------------------------------------------------
// disk.glsl — thin accretion disk: temperature profile, turbulence, Doppler
// beaming and gravitational redshift. Mirrors keplerSpeed / redshiftFactor /
// diskTemperatureProfile in src/physics/geodesic.ts.
// ---------------------------------------------------------------------------

float keplerSpeed(float r) {
  return min(sqrt(0.5 * uRs / max(r - uRs, 1e-4)), 0.99);
}

// Novikov–Thorne-like profile normalised to peak at 1 (r = 49/36 r_in).
float diskTemperatureProfile(float r) {
  float x = r / uDiskIn;
  if (x <= 1.0) return 0.0;
  const float fMax = 0.48825; // (36/49)^(3/4) (1/7)^(1/4)
  return pow(x, -0.75) * pow(1.0 - inversesqrt(x), 0.25) / fMax;
}

// g = ν_obs / ν_emit. `dir` is the backwards-traced ray direction at the hit.
float redshiftFactor(vec3 p, vec3 dir, float r) {
  float beta = keplerSpeed(r);
  vec3 phiHat = normalize(vec3(-p.z, 0.0, p.x));
  float gamma = inversesqrt(1.0 - beta * beta);
  float gD = 1.0 / (gamma * (1.0 + beta * dot(phiHat, normalize(dir))));
  float gG = sqrt(max(1.0 - uRs / r, 1e-4)) / sqrt(max(1.0 - uRs / uCamR, 1e-4));
  return mix(1.0, gD, uDoppler) * mix(1.0, gG, uGrav);
}

// One layer of sheared, domain-warped turbulence in polar coordinates.
float turbulenceLayer(float r, float ang, float seed) {
  // Map (log r, angle) onto a cylinder so the pattern is periodic in angle.
  vec3 q = vec3(cos(ang) * 1.8, sin(ang) * 1.8, log(r) * 5.5) + vec3(seed * 7.13, seed * 3.71, seed * 1.37);
  vec3 w = vec3(fbm(q * 0.9, 3), fbm(q * 0.9 + vec3(5.2, 1.3, 2.8), 3), 0.0);
  float n = fbm(q + w * 1.4, 4);
  // Fine concentric filaments, also sheared.
  float rings = snoise(vec3(cos(ang) * 0.9, sin(ang) * 0.9, r * 2.2 + seed * 11.0));
  return n * 0.85 + rings * 0.18;
}

// Rotating, differentially sheared turbulence. Two layers cross-fade so the
// shear never winds up into aliasing (the flow-map trick).
float diskTurbulence(float r, float phi) {
  float omega = sqrt(0.5 * uRs / (r * r * r)); // Keplerian Ω = sqrt(M / r³)
  float t = uTime * uDiskSpeed;
  const float P = 14.0;
  float c0 = fract(t / P);
  float c1 = fract(t / P + 0.5);
  float w0 = 1.0 - abs(2.0 * c0 - 1.0);
  float base = t * 0.02; // slow rigid drift so the reset is never visible
  float l0 = turbulenceLayer(r, phi - omega * c0 * P - base, floor(t / P));
  float l1 = turbulenceLayer(r, phi - omega * c1 * P - base, floor(t / P + 0.5) + 0.5);
  return mix(l1, l0, w0);
}

// Returns premultiplied emission (rgb) and opacity (a) for a disk hit.
vec4 shadeDisk(vec3 p, vec3 dir, int crossing) {
  float r = length(p);
  float phi = atan(p.z, p.x);

  float n = diskTurbulence(r, phi);
  float density = clamp(0.62 + 0.8 * n, 0.08, 1.4);

  float edge = smoothstep(uDiskIn, uDiskIn * 1.06, r) * (1.0 - smoothstep(uDiskOut * 0.5, uDiskOut, r));
  density *= edge;

  float prof = diskTemperatureProfile(r);
  float Temit = uDiskTemp * prof;
  float g = redshiftFactor(p, dir, r);
  float Tobs = Temit * g;

  // Bolometric-ish intensity: T⁴ falloff from the profile, beamed by g³.
  float I = uDiskBrightness * prof * prof * prof * prof * g * g * g * density;
  vec3 c = blackbody(Tobs);
  // Gentle saturation boost toward the filmic gold of the reference look.
  c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.25), 0.0);
  vec3 emission = c * I;

  // Optically thick where dense; thinner wisps let the lensed sky through.
  float alpha = clamp(density * 1.35, 0.0, 0.985) * uDisk;
  return vec4(emission * alpha, alpha);
}
