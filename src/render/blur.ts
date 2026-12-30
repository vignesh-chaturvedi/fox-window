import { Program, Target, type GL } from './gl';
import { COMMON, type Stage } from './stage';

/**
 * Brightness of the camera picture at two levels of softness, side by side:
 * red is lightly blurred, green is blurred more. Line-drawing effects need the
 * difference between the two.
 */
export class SoftLuma {
  private readonly first: Program;
  private readonly second: Program;
  private readonly across: Target;
  private readonly down: Target;
  private done = 0;

  constructor(
    private readonly gl: GL,
    private readonly stage: Stage,
    private readonly sigma: [number, number] = [1.1, 2.6],
  ) {
    const weights = `
uniform vec2 uSigma, uStep;
vec2 bell(float i) { return exp(-(i * i) / (2.0 * uSigma * uSigma)); }`;
    this.first = new Program(
      gl,
      `${COMMON}${weights}
void main() {
  vec2 sum = vec2(0), total = vec2(0);
  for (float i = -7.0; i <= 7.0; i++) {
    vec2 w = bell(i);
    sum += w * luma(texture(uVideo, vUv + uStep * i).rgb);
    total += w;
  }
  oColour = vec4(sum / total, 0, 1);
}`,
    );
    this.second = new Program(
      gl,
      `${COMMON}${weights}
uniform sampler2D uFrom;
void main() {
  vec2 sum = vec2(0), total = vec2(0);
  for (float i = -7.0; i <= 7.0; i++) {
    vec2 w = bell(i);
    sum += w * texture(uFrom, vUv + uStep * i).rg;
    total += w;
  }
  oColour = vec4(sum / total, 0, 1);
}`,
    );
    this.across = new Target(gl, gl.RG16F);
    this.down = new Target(gl, gl.RG16F);
  }

  /** The result uses the camera picture's own texture coordinates. */
  get texture() {
    return this.down.texture;
  }

  update(height = 540) {
    // The screen refreshes more often than the camera does.
    if (this.done === this.stage.picture) return;
    this.done = this.stage.picture;
    const [w, h] = [Math.round(height * this.stage.aspect), height];
    this.across.size(w, h).bind();
    this.first.use().set({ uSigma: this.sigma, uStep: [1 / w, 0] }).texture('uVideo', this.stage.video).fill();
    this.down.size(w, h).bind();
    this.second.use().set({ uSigma: this.sigma, uStep: [0, 1 / h] }).texture('uFrom', this.across.texture).fill();
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }
}
