// ---------------------------------------------------------------------------
// raytrace.frag.glsl — per-pixel geodesic trace. Assembled after common,
// color, integrator, disk and sky chunks (see src/render/shaders/index.ts).
// Output is linear HDR radiance.
// ---------------------------------------------------------------------------

#define MAX_CROSSINGS 3

void main() {
  vec2 frag = vUv * uResolution;
  vec2 ndc = (frag - 0.5 * uResolution) / (0.5 * uResolution.y);
  vec3 rd = normalize(uCamBasis * vec3(ndc * uTanHalfFov, 1.0));

  vec3 x = uCamPos;
  vec3 v = rd;
  vec3 hv = cross(x, v);
  float h2 = dot(hv, hv);

  vec3 col = vec3(0.0);
  float alpha = 0.0;
  int crossings = 0;
  bool captured = false;
  bool escaped = false;

  for (int i = 0; i < MAX_STEPS_HARD; i++) {
    if (i >= uMaxSteps) break;
    float r = length(x);
    if (r < uRs) { captured = true; break; }
    if (r > uEscapeR) { escaped = true; break; }

    vec3 xn = x;
    vec3 vn = v;
    rk4Step(xn, vn, stepSize(r), h2);

    // Equatorial-plane crossing → interpolate the exact hit.
    if (x.y * xn.y < 0.0 && uDisk > 0.001) {
      float t = x.y / (x.y - xn.y);
      vec3 p = mix(x, xn, t);
      p.y = 0.0;
      float rh = length(p);
      if (rh >= uDiskIn && rh <= uDiskOut) {
        vec4 e = shadeDisk(p, normalize(mix(v, vn, t)), crossings);
        col += (1.0 - alpha) * e.rgb;
        alpha += (1.0 - alpha) * e.a;
        crossings++;
        if (crossings >= MAX_CROSSINGS || alpha > 0.995) { x = xn; v = vn; break; }
      }
    }
    x = xn;
    v = vn;
  }

  // Out of steps while still deep in the potential well: the ray is winding
  // around the photon sphere — treat as captured (it's part of the shadow).
  if (!captured && !escaped && length(x) < 2.5 * uRs) captured = true;

  if (!captured && alpha < 0.999) {
    col += (1.0 - alpha) * sky(normalize(v));
  }

  // Soft highlight compression above a knee: keeps extreme beamed hot spots
  // from flooding the bloom (which would grey out the shadow) while leaving
  // everything below the knee physically scaled.
  float L = dot(col, vec3(0.2126, 0.7152, 0.0722));
  const float knee = 3.0;
  const float range = 7.0;
  if (L > knee) col *= (knee + (L - knee) / (1.0 + (L - knee) / range)) / L;

  gl_FragColor = vec4(col, 1.0);
}
