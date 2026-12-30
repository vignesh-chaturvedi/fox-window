import { SoftLuma } from '../render/blur';
import type { EffectKind } from './effect';

const shader = `
uniform sampler2D uSoft;

vec2 slope(vec2 at, float r) {
  vec2 e = vec2(r, 0.0);
  float x = texture(uSoft, toTexture(at + e.xy)).r - texture(uSoft, toTexture(at - e.xy)).r;
  float y = texture(uSoft, toTexture(at + e.yx)).r - texture(uSoft, toTexture(at - e.yx)).r;
  return vec2(x, y);
}
vec3 tube(float turn) { return 0.5 + 0.5 * cos(6.2832 * (turn + vec3(0.0, 0.36, 0.62))); }

vec3 effect(vec2 at) {
  vec2 fine = slope(at, 0.0016);
  float strength = length(fine);
  float core = smoothstep(0.035, 0.14, strength);
  // Light from tubes nearby, gathered from a ring around this spot.
  float glow = 0.0;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5236;
    glow += smoothstep(0.03, 0.2, length(slope(at + vec2(cos(a), sin(a)) * (0.006 + 0.004 * mod(float(i), 2.0)), 0.003)));
  }
  float turn = atan(fine.y, fine.x + (strength < 1e-5 ? 1.0 : 0.0)) / 6.2832 * 0.55 + at.x * 0.35 - uTime * 0.06;
  vec3 light = tube(turn);
  vec3 c = vec3(0.012, 0.008, 0.035) + camera(at) * vec3(0.05, 0.03, 0.10);
  float hum = 0.93 + 0.07 * sin(uTime * 47.0) * step(0.965, noise(vec2(uTime * 3.0, 1.0)));
  return (c + light * glow * 0.085 + (light * 0.95 + 0.35) * core) * hum;
}`;

export const neon: EffectKind = {
  id: 'neon',
  name: 'Neon',
  hint: 'Bent glass tubes',
  needs: [],
  create(gl, stage) {
    const soft = new SoftLuma(gl, stage, [1.2, 2]);
    return { shader, prepare: () => soft.update(), textures: () => ({ uSoft: [soft.texture] }) };
  },
};
