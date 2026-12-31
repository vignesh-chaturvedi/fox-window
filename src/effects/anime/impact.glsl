
/** Two drawings in black and white, as fights in anime have them on every hit. */
vec3 impact(vec3 colour, vec4 him, vec2 p) {
  if (uImpact < 0.02) return colour;
  float a = atan(p.y, p.x), r = length(p), px = uPixel / uSize;
  float line = noise(vec2(a * 42.0, 3.0)) * 0.6 + noise(vec2(a * 110.0, 9.0)) * 0.4;
  float rush = smoothstep(0.0, 4.0 * px / max(r, 1.0) + 0.02, line - 0.56 + 0.012 * (r - 17.0) * step(r, 17.0));
  float drawn = step(0.46, luma(him.rgb)) * him.a;
  float ground = 1.0 - rush * step(9.0, r);
  // First white on black, then the other way round.
  float ink = mix(ground, 1.0 - drawn, step(0.5, him.a));
  if (uImpact > 0.55) ink = 1.0 - ink;
  return mix(colour, vec3(ink), uImpact > 0.14 ? 1.0 : uImpact / 0.14);
}
