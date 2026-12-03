// ---------------------------------------------------------------------------
// integrator.glsl — null geodesics in the Schwarzschild metric.
//
// Mirrors src/physics/geodesic.ts line for line (accel, stepSize, rk4Step,
// disk crossing). The Vitest suite for that file is the evidence this is right.
//
//   x'' = -(3/2) r_s h² x / |x|⁵,   h = |x × x'| conserved
// ---------------------------------------------------------------------------

#define MAX_STEPS_HARD 600

vec3 accel(vec3 x, float h2) {
  float r2 = dot(x, x);
  float r5 = r2 * r2 * sqrt(r2);
  return x * (-1.5 * uRs * uBend * h2 / r5);
}

float stepSize(float r) {
  return uStepK * r;
}

void rk4Step(inout vec3 x, inout vec3 v, float dt, float h2) {
  vec3 k1x = v;
  vec3 k1v = accel(x, h2);

  vec3 k2x = v + k1v * (0.5 * dt);
  vec3 k2v = accel(x + k1x * (0.5 * dt), h2);

  vec3 k3x = v + k2v * (0.5 * dt);
  vec3 k3v = accel(x + k2x * (0.5 * dt), h2);

  vec3 k4x = v + k3v * dt;
  vec3 k4v = accel(x + k3x * dt, h2);

  float sixth = dt / 6.0;
  x += (k1x + 2.0 * k2x + 2.0 * k3x + k4x) * sixth;
  v += (k1v + 2.0 * k2v + 2.0 * k3v + k4v) * sixth;
}
