import { Program, Target, type GL } from './gl';
import { COMMON, type Stage } from './stage';

const WIDTH = 640;

// Everything the person does not cover is learnt. What was never seen stays at
// zero, with colour multiplied by certainty so that averages come out right.
const LEARN = `
uniform sampler2D uKnown;
uniform sampler2D uPerson;
void main() {
  float covered = texture(uPerson, vUv).r;
  for (int i = 0; i < 12; i++) {
    float a = float(i) * 0.5236, r = i % 2 == 0 ? 0.014 : 0.028;
    covered = max(covered, texture(uPerson, vUv + r * vec2(cos(a) / uAspect, sin(a))).r);
  }
  float seen = smoothstep(0.35, 0.05, covered);
  vec4 old = texture(uKnown, vUv);
  vec3 before = old.a > 0.02 ? old.rgb / old.a : vec3(0);
  float sure = max(old.a, seen);
  // The first sight counts in full. After that, follow slow changes in light.
  vec3 now = mix(before, texture(uVideo, vUv).rgb, seen * max(0.1, 1.0 - old.a));
  oColour = vec4(now * sure, sure);
}`;

/** GLSL that looks behind the person. Needs the texture below. */
export const LOOK_BEHIND = `
uniform sampler2D uKnown;
// Where nothing is known, the answer comes from ever wider surroundings.
vec3 behind(vec2 at) {
  vec4 sum = vec4(0);
  for (float level = 0.0; level < 9.0; level++) {
    vec2 step_ = 0.35 * exp2(level) / vec2(textureSize(uKnown, 0));
    vec4 here = vec4(0);
    for (int i = 0; i < 4; i++) {
      here += 0.25 * textureLod(uKnown, toTexture(at) + step_ * (vec2(i & 1, i >> 1) * 2.0 - 1.0), level);
    }
    sum += here * (1.0 - sum.a);
    if (sum.a > 0.985) break;
  }
  return sum.a > 0.01 ? sum.rgb / sum.a : camera(at);
}`;

/** Learns what the room looks like behind the person. */
export class Backdrop {
  private readonly program: Program;
  private now: Target;
  private before: Target;

  constructor(
    private readonly gl: GL,
    private readonly stage: Stage,
  ) {
    this.program = new Program(gl, COMMON + LEARN);
    this.now = new Target(gl, gl.RGBA8, gl.LINEAR, true);
    this.before = new Target(gl, gl.RGBA8, gl.LINEAR, true);
  }

  learn() {
    const { gl, stage } = this;
    // An outline from an older picture would let the person leak in.
    if (!stage.personIsFresh) return;
    [this.now, this.before] = [this.before, this.now];
    const height = Math.round(WIDTH / stage.aspect);
    for (const target of [this.now, this.before]) target.size(WIDTH, height);
    this.now.bind();
    this.program.use().set({ uAspect: stage.aspect });
    this.program.texture('uVideo', stage.video).texture('uPerson', stage.person).texture('uKnown', this.before.texture).fill();
    gl.bindTexture(gl.TEXTURE_2D, this.now.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  get texture() {
    return this.now.texture;
  }
}
