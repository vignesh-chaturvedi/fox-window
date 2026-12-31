import type { Point } from '../gesture/geometry';
import { History } from '../render/history';
import type { EffectKind } from './effect';

/** Pictures a second, as in a hand-cranked camera. */
const CRANK = 16;
const SECONDS = 2;
const LAYERS = CRANK * SECONDS;

const shader = (lookBack: string) => `${lookBack}
uniform vec4 uStrip[2];    // the two edges of the film, each from left to right

const vec2 STEP = vec2(1.0 / 810.0, 0.0);
float then(vec2 at) {
  // Sharpened like a print on hard paper.
  float c = ago(at, ${LAYERS - 1}.0);
  float around = (ago(at + STEP.xy, ${LAYERS - 1}.0) + ago(at - STEP.xy, ${LAYERS - 1}.0) + ago(at + STEP.yx, ${LAYERS - 1}.0) + ago(at - STEP.yx, ${LAYERS - 1}.0)) * 0.25;
  return c + (c - around) * 0.9;
}
float block(vec2 p, vec2 half_, float round_) {
  vec2 d = abs(p) - half_ + round_;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - round_;
}
float under(float far) { return clamp(0.5 - far / uPixel, 0.0, 1.0); }

vec3 effect(vec2 at) {
  float frame = floor(uTime * ${CRANK}.0);
  vec2 jitter = vec2(hash(vec2(frame, 1.0)), hash(vec2(frame, 2.0))) - 0.5;
  // The film never sits quite still in the gate.
  vec2 p = at + jitter * vec2(0.0010, 0.0026);
  float grey = clamp(then(p), 0.0, 1.0);
  // Deep blacks and bright silver, with a long shoulder in between.
  grey = pow(grey, 0.90);
  grey = grey * grey * (3.0 - 2.0 * grey) * 0.62 + grey * 0.40;
  grey *= 0.95 + 0.08 * hash(vec2(frame, 5.0));

  // Grain is a pixel or two wide, and strongest in the middle greys.
  vec2 fine = floor(gl_FragCoord.xy * 0.5) + frame * vec2(37.0, 17.0);
  float grain = hash(fine) + hash(fine + 91.7) - 1.0;
  grey += grain * 0.085 * (0.35 + 2.4 * grey * (1.0 - grey));

  // Scratches that run for a while, and specks that last for one picture.
  for (float i = 0.0; i < 3.0; i++) {
    float life = floor(uTime * (0.9 + i * 0.6) + i * 0.37);
    float x = hash(vec2(life, 11.0 + i)) * uAspect + 0.0025 * noise(vec2(at.y * 5.0, life + frame * 0.2));
    float on = step(0.5, hash(vec2(life, 23.0 + i))) * step(0.35, noise(vec2(at.y * 11.0, frame)));
    grey = mix(grey, i == 1.0 ? 0.03 : 0.97, on * 0.75 * under(abs(at.x - x) - uPixel * 0.8));
  }
  vec2 patch_ = floor(at * 7.0), inside = fract(at * 7.0) - 0.5;
  vec2 speck = inside - 0.6 * (vec2(hash(patch_ + frame), hash(patch_ - frame)) - 0.5);
  float turn = hash(patch_ + 3.0) * 6.28;
  speck = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * speck / 7.0;
  grey = mix(grey, 0.02, step(0.975, hash(patch_ + frame * 3.1)) * under(block(speck, vec2(0.0042, 0.0011), 0.0010)));

  // Warm black, brown and cream, as in old silver prints.
  vec3 c = mix(vec3(0.050, 0.036, 0.028), vec3(0.560, 0.452, 0.340), smoothstep(0.0, 0.62, grey));
  c = mix(c, vec3(0.990, 0.945, 0.850), smoothstep(0.46, 1.0, grey));

  // Both edges of the film, with their holes running past.
  for (int k = 0; k < 2; k++) {
    vec2 a = uStrip[k].xy, along = uStrip[k].zw - a, to = at - a;
    float size = length(along);
    along /= max(size, 1e-5);
    vec2 q = vec2(dot(to, along), abs(to.x * along.y - to.y * along.x));
    const float BAND = 0.036, PITCH = 0.0285;
    if (q.y > BAND + 0.004) continue;
    vec3 film = vec3(0.020, 0.016, 0.014);
    float run = mod(frame, 4.0) * PITCH * 0.25;
    vec2 hole = vec2(mod(q.x + run, PITCH) - PITCH * 0.5, q.y - BAND * 0.52);
    film = mix(film, vec3(0.985, 0.955, 0.880), under(block(hole, vec2(0.0080, 0.0098), 0.0030)));
    c = mix(c, film, under(q.y - BAND));
  }
  return c;
}`;

const slant = ([a, b]: readonly [Point, Point]) => Math.abs(Math.atan2(b.y - a.y, Math.abs(b.x - a.x)));

/** The two sides of the window that lie flattest, each from left to right. */
const stripOf = (corners: readonly Point[]) => {
  const sides = corners.map((a, i) => [a, corners[(i + 1) % 4]!] as const);
  const flat = slant(sides[0]!) + slant(sides[2]!) < slant(sides[1]!) + slant(sides[3]!) ? [sides[0]!, sides[2]!] : [sides[1]!, sides[3]!];
  return flat.flatMap(([a, b]) => (a.x < b.x ? [a.x, a.y, b.x, b.y] : [b.x, b.y, a.x, a.y]));
};

export const past: EffectKind = {
  id: 'past',
  name: 'The past',
  hint: 'You on old film, two seconds ago',
  needs: [],
  create(gl, stage) {
    // Early film made skin far too dark. This one is kinder than history was.
    const history = new History(gl, stage, LAYERS, CRANK, 'dot(c, vec3(0.44, 0.42, 0.14))');
    return {
      shader: shader(history.glsl),
      learn: ({ time }) => history.learn(time),
      uniforms: ({ view }) => ({ ...history.uniforms(), uStrip: stripOf(view.corners) }),
      textures: history.textures,
    };
  },
};
