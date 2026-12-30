import { History } from '../render/history';
import type { EffectKind } from './effect';

/** Pictures a second, as in a hand-cranked camera. */
const CRANK = 16;
const SECONDS = 2;
const LAYERS = CRANK * SECONDS;

const shader = (lookBack: string) => `${lookBack}
vec3 effect(vec2 at) {
  float frame = floor(uTime * ${CRANK}.0);
  vec2 jitter = vec2(hash(vec2(frame, 1.0)), hash(vec2(frame, 2.0))) - 0.5;
  // The film never sits quite still in the gate.
  vec2 p = at + jitter * vec2(0.0016, 0.004);
  vec3 seen = ago(p, ${LAYERS - 1}.0);
  // Old film sees blue light and is nearly blind to red.
  float grey = dot(seen, vec3(0.16, 0.44, 0.40));
  grey = smoothstep(0.02, 0.86, pow(grey, 0.92));

  vec2 fine = floor(at * 420.0);
  grey += (hash(fine + frame * 1.7) - 0.5) * 0.16 * (1.0 - 0.5 * grey);
  grey *= 0.90 + 0.13 * hash(vec2(frame, 5.0));

  // Scratches that stay for a few frames, and specks that do not.
  for (float i = 0.0; i < 3.0; i++) {
    float life = floor(uTime * (1.1 + i * 0.7) + i * 0.37);
    float x = hash(vec2(life, 11.0 + i)) * uAspect + 0.004 * noise(vec2(at.y * 6.0, life + frame * 0.2));
    float on = step(0.45, hash(vec2(life, 23.0 + i)));
    grey += on * 0.30 * smoothstep(0.0012, 0.0, abs(at.x - x)) * step(0.3, noise(vec2(at.y * 14.0, frame)));
  }
  vec2 patch_ = floor(at * 9.0);
  vec2 speck = fract(at * 9.0) - 0.5 - 0.6 * (vec2(hash(patch_ + frame), hash(patch_ - frame)) - 0.5);
  float dirt = step(0.965, hash(patch_ + frame * 3.1)) * smoothstep(0.045, 0.02, length(speck * vec2(1.0, 0.5 + hash(patch_))));
  grey = mix(grey, 0.03, dirt);

  vec3 c = mix(vec3(0.075, 0.045, 0.025), vec3(0.72, 0.56, 0.38), smoothstep(0.0, 0.7, grey));
  return mix(c, vec3(1.0, 0.95, 0.82), smoothstep(0.55, 1.1, grey));
}`;

export const past: EffectKind = {
  id: 'past',
  name: 'The past',
  hint: 'You, two seconds ago',
  needs: [],
  create(gl, stage) {
    const history = new History(gl, stage, LAYERS, CRANK);
    return {
      shader: shader(history.glsl),
      learn: ({ time }) => history.learn(time),
      uniforms: history.uniforms,
      textures: history.textures,
    };
  },
};
