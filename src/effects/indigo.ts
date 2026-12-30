import type { EffectKind } from './effect';

/**
 * The plainest window: the world dyed blue at night, with sparks of fox fire.
 * It is also the shortest example of how to write an effect.
 */
const shader = `
vec3 effect(vec2 at) {
  float light = smoothstep(0.04, 0.9, luma(camera(at)));
  vec3 night = mix(vec3(0.02, 0.02, 0.10), vec3(0.20, 0.23, 0.78), light);
  vec3 c = mix(night, vec3(0.86, 0.90, 1.0), light * light);

  for (float layer = 1.0; layer < 4.0; layer++) {
    vec2 p = at * (5.0 + layer * 4.0) + vec2(sin(uTime * 0.4 + layer), uTime * (0.25 + 0.1 * layer));
    vec2 cell = floor(p), inside = fract(p) - 0.5;
    float chance = hash(cell + layer * 17.0);
    vec2 drift = 0.3 * vec2(sin(uTime + chance * 40.0), cos(uTime * 0.8 + chance * 70.0));
    float glow = 0.5 + 0.5 * sin(uTime * 3.0 + chance * 90.0);
    c += step(0.86, chance) * glow * vec3(0.55, 0.65, 1.0) * smoothstep(0.16, 0.0, length(inside - drift));
  }
  return c;
}`;

export const indigo: EffectKind = {
  id: 'indigo',
  name: 'Indigo',
  hint: 'The world, dyed blue',
  needs: [],
  create: () => ({ shader }),
};
