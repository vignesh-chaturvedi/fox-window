import { Backdrop, LOOK_BEHIND } from '../render/backdrop';
import { SoftLuma } from '../render/blur';
import type { EffectKind } from './effect';

// The person turns to glass: the room behind them shows through, bent by the
// shape of their body and the features of their face.
const shader = `${LOOK_BEHIND}
uniform sampler2D uSoft;
uniform sampler2D uPerson;
uniform float uHasPerson;

float body(vec2 at) {
  float sum = 0.0;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854 + 0.3;
    sum += texture(uPerson, toTexture(at + 0.012 * vec2(cos(a), sin(a)))).r;
  }
  return sum * 0.125 * uHasPerson;
}
// How thick the glass is here.
float relief(vec2 at) {
  return 0.55 * texture(uSoft, toTexture(at)).g + 0.75 * body(at);
}

vec3 effect(vec2 at) {
  vec3 plain = camera(at);
  float cover = smoothstep(0.3, 0.62, body(at));
  if (cover < 0.003) return plain;

  const vec2 e = vec2(0.0045, 0.0);
  vec2 slope = vec2(relief(at + e.xy) - relief(at - e.xy), relief(at + e.yx) - relief(at - e.yx)) / (2.0 * e.x);
  slope += 0.35 * vec2(noise(at * 9.0 + uTime * 0.5) - 0.5, noise(at * 9.0 - uTime * 0.4 + 40.0) - 0.5);
  vec2 bend = slope * 0.0042;
  bend *= min(1.0, 0.075 / max(length(bend), 1e-5));
  // Glass spreads the colours a little.
  vec3 c = vec3(behind(at + bend * 0.92).r, behind(at + bend).g, behind(at + bend * 1.09).b);

  vec3 normal = normalize(vec3(-slope * 0.11, 1.0));
  float shine = pow(max(dot(normal, normalize(vec3(-0.45, -0.62, 0.64))), 0.0), 26.0);
  float rim = pow(1.0 - normal.z, 1.4);
  c = c * (1.0 - 0.38 * rim) + vec3(0.72, 0.80, 1.0) * (0.55 * shine + 0.34 * rim);
  return mix(plain, c, cover);
}`;

export const vanish: EffectKind = {
  id: 'vanish',
  name: 'Vanish',
  hint: 'You, as clear as glass',
  needs: ['person'],
  create(gl, stage) {
    const soft = new SoftLuma(gl, stage, [2, 5]);
    const backdrop = new Backdrop(gl, stage);
    return {
      shader,
      learn: () => backdrop.learn(),
      prepare: () => soft.update(270),
      uniforms: () => ({ uHasPerson: stage.hasPerson ? 1 : 0 }),
      textures: () => ({ uSoft: [soft.texture], uPerson: [stage.person], uKnown: [backdrop.texture] }),
    };
  },
};
