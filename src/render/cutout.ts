import { Program, Target, type GL } from './gl';
import { COMMON, type Stage } from './stage';

// The tracker's outline of the person is only 256 pixels wide. A guided filter
// (He, Sun and Tang 2010, and its fast version of 2015) finds out how the outline
// depends on colour in every small neighbourhood. That rule is then applied to
// the full camera picture, so the edge follows single strands of hair.
const SHRINK = `
uniform sampler2D uPerson;
uniform vec2 uStep;
void main() {
  vec3 c = vec3(0);
  for (int i = 0; i < 9; i++) c += texture(uVideo, vUv + uStep * (vec2(i % 3, i / 3) - 1.0) * 0.333).rgb;
  oColour = vec4(c / 9.0, texture(uPerson, vUv).r);
}`;

const FIT = `
uniform sampler2D uSmall;
const int R = 5;
const float LEAST = 4e-4;    // less contrast than this does not count
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(uSmall, 0) - 1;
  vec4 mean = vec4(0);
  vec3 both = vec3(0), square = vec3(0), pairs = vec3(0);
  float total = 0.0;
  for (int y = -R; y <= R; y++) for (int x = -R; x <= R; x++) {
    vec4 s = texelFetch(uSmall, clamp(at + ivec2(x, y), ivec2(0), last), 0);
    float w = exp(-float(x * x + y * y) / 14.0);
    mean += s * w;
    both += s.rgb * s.a * w;
    square += s.rgb * s.rgb * w;
    pairs += s.rrg * s.gbb * w;
    total += w;
  }
  mean /= total;
  both = both / total - mean.rgb * mean.a;
  square = square / total - mean.rgb * mean.rgb + LEAST;
  pairs = pairs / total - mean.rrg * mean.gbb;
  mat3 spread = mat3(square.r, pairs.x, pairs.y, pairs.x, square.g, pairs.z, pairs.y, pairs.z, square.b);
  vec3 slope = inverse(spread) * both;
  oColour = vec4(slope, mean.a - dot(slope, mean.rgb));
}`;

const SMOOTH = `
uniform sampler2D uSmall;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), last = textureSize(uSmall, 0) - 1;
  vec4 sum = vec4(0);
  float total = 0.0;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
    float w = exp(-float(x * x + y * y) / 7.0);
    sum += texelFetch(uSmall, clamp(at + ivec2(x, y), ivec2(0), last), 0) * w;
    total += w;
  }
  oColour = sum / total;
}`;

/** GLSL for effects that cut the person out. Needs the uniforms and texture below. */
export const CUT_OUT = `
uniform sampler2D uRule;
uniform float uHasPerson;
// 1 on the person and 0 around, with an edge as fine as the camera picture.
float person(vec2 at) {
  vec2 t = toTexture(at);
  vec4 rule = texture(uRule, t);
  return mix(1.0, smoothstep(0.36, 0.64, dot(rule.rgb, texture(uVideo, t).rgb) + rule.a), uHasPerson);
}`;

const WIDTH = 320;

/** Works out a fine outline of the person from the tracker's coarse one. */
export class Cutout {
  private readonly shrink: Program;
  private readonly fit: Program;
  private readonly smooth: Program;
  private readonly small: Target;
  private readonly first: Target;
  private readonly rule: Target;
  private done = 0;

  constructor(
    gl: GL,
    private readonly stage: Stage,
  ) {
    this.shrink = new Program(gl, COMMON + SHRINK);
    this.fit = new Program(gl, COMMON + FIT);
    this.smooth = new Program(gl, COMMON + SMOOTH);
    const fine = stage.halfFloats ? gl.RGBA16F : gl.RGBA8;
    this.small = new Target(gl, gl.RGBA8);
    this.first = new Target(gl, fine);
    this.rule = new Target(gl, fine);
  }

  update() {
    const { stage } = this;
    if (this.done === stage.picture || !stage.hasPerson) return;
    this.done = stage.picture;
    const [w, h] = [WIDTH, Math.round(WIDTH / stage.aspect)];
    this.small.size(w, h).bind();
    this.shrink.use().set({ uStep: [1 / w, 1 / h] }).texture('uVideo', stage.video).texture('uPerson', stage.person).fill();
    this.first.size(w, h).bind();
    this.fit.use().texture('uSmall', this.small.texture).fill();
    this.rule.size(w, h).bind();
    this.smooth.use().texture('uSmall', this.first.texture).fill();
  }

  uniforms = () => ({ uHasPerson: this.stage.hasPerson && this.stage.halfFloats ? 1 : 0 });
  textures = () => ({ uRule: [this.rule.texture] as [WebGLTexture] });
}
