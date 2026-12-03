// ---------------------------------------------------------------------------
// color.glsl — blackbody colour.
// ---------------------------------------------------------------------------

// Planck spectral radiance sampled at three representative sRGB primaries'
// dominant wavelengths (µm). c2 = hc/k = 14387.77 µm·K.
vec3 planck3(float T) {
  const vec3 lam = vec3(0.610, 0.550, 0.465);
  vec3 l5 = lam * lam * lam * lam * lam;
  return 1.0 / (l5 * (exp(14387.77 / (lam * T)) - 1.0));
}

// Chromaticity of a blackbody at temperature T (Kelvin), normalised to unit
// luminance so intensity can be controlled independently.
vec3 blackbody(float T) {
  T = clamp(T, 800.0, 40000.0);
  vec3 b = planck3(T);
  b /= dot(b, vec3(0.2126, 0.7152, 0.0722));
  return b;
}
