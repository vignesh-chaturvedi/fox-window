import { Program, Target, type GL } from './gl';
import { COMMON, type Stage } from './stage';

const BLUR = `
uniform sampler2D uFrom;
uniform vec2 uStep;
uniform float uFirst;
void main() {
  vec2 sum = vec2(0), total = vec2(0);
  for (float i = -14.0; i <= 14.0; i++) {
    vec2 w = exp(-(i * i) / (2.0 * vec2(2.4 * 2.4, 6.5 * 6.5)));
    vec4 s = texture(uFrom, vUv + uStep * i);
    sum += (uFirst > 0.5 ? s.rr : s.rg) * w;
    total += w;
  }
  oColour = vec4(sum / total, 0, 1);
}`;

const WIDTH = 320;

/**
 * How deep inside the person's outline each spot lies, softened a little (red)
 * and a lot (green). Taken as heights, the two make a flat outline look round.
 */
export class Bulk {
  private readonly program: Program;
  private readonly across: Target;
  private readonly down: Target;
  private done = 0;

  constructor(
    gl: GL,
    private readonly stage: Stage,
  ) {
    this.program = new Program(gl, COMMON + BLUR);
    const fine = stage.halfFloats ? gl.RG16F : gl.RGBA8;
    this.across = new Target(gl, fine);
    this.down = new Target(gl, fine);
  }

  update() {
    const { stage } = this;
    if (this.done === stage.picture || !stage.hasPerson) return;
    this.done = stage.picture;
    const [w, h] = [WIDTH, Math.round(WIDTH / stage.aspect)];
    this.across.size(w, h).bind();
    this.program.use().set({ uStep: [1 / w, 0], uFirst: 1 }).texture('uFrom', stage.person).fill();
    this.down.size(w, h).bind();
    this.program.set({ uStep: [0, 1 / h], uFirst: 0 }).texture('uFrom', this.across.texture).fill();
  }

  /** Uses the camera picture's own texture coordinates. */
  get texture() {
    return this.down.texture;
  }
}
