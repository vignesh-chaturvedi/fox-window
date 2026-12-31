import type { Point } from '../gesture/geometry';
import { Program, Target, type GL } from './gl';
import { COMMON, type Stage } from './stage';

// Lines the way a pen draws them. First find out which way things run at every
// spot, then look for edges across that direction and join them up along it.
// After Kang, Lee and Chui (2007), Kyprianidis and Döllner (2008) and
// Winnemöller, Kyprianidis and Olsen (2012).

/** Which way brightness changes most, as a unit vector in the picture's pixels. */
const ACROSS = `
uniform sampler2D uRun;
vec2 across(vec2 t) {
  vec3 s = texture(uRun, t).rgb;
  float root = sqrt((s.x - s.y) * (s.x - s.y) + 4.0 * s.z * s.z);
  vec2 v = s.x >= s.y ? vec2(s.x - s.y + root, 2.0 * s.z) : vec2(2.0 * s.z, s.y - s.x + root);
  float size = length(v);
  return size > 1e-7 ? v / size : vec2(1, 0);
}`;

// Webcams are noisy, and noise makes lines flicker. Where nothing moves, a
// picture is mixed with the ones before it.
const CALM = `
uniform sampler2D uBefore;
uniform vec2 uStep;
void main() {
  float now = 0.0, wide = 0.0, was = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 to = (vec2(i & 1, i >> 1) * 2.0 - 1.0) * uStep;
    now += luma(texture(uVideo, vUv + to * 0.4).rgb) * 0.25;
    wide += luma(texture(uVideo, vUv + to * 1.6).rgb) * 0.25;
    was += texture(uBefore, vUv + to * 1.6).r * 0.25;
  }
  float moved = abs(wide - was) + 0.35 * abs(now - texture(uBefore, vUv).r);
  oColour = vec4(mix(texture(uBefore, vUv).r, now, clamp(moved * 16.0, 0.34, 1.0)), 0, 0, 1);
}`;

const SLOPES = `
uniform sampler2D uLight;
uniform vec2 uStep;
float l(float x, float y) { return texture(uLight, vUv + uStep * vec2(x, y)).r; }
void main() {
  float a = l(-1.0, -1.0), b = l(1.0, -1.0), c = l(-1.0, 1.0), d = l(1.0, 1.0);
  float x = b + d - a - c + 2.0 * (l(1.0, 0.0) - l(-1.0, 0.0));
  float y = c + d - a - b + 2.0 * (l(0.0, 1.0) - l(0.0, -1.0));
  oColour = vec4(x * x, y * y, x * y, 1.0);
}`;

const SPREAD = `
uniform sampler2D uFrom;
uniform vec2 uStep;
void main() {
  vec4 sum = vec4(0);
  float total = 0.0;
  for (float i = -5.0; i <= 5.0; i++) {
    float w = exp(-i * i / 10.0);
    sum += texture(uFrom, vUv + uStep * i) * w;
    total += w;
  }
  oColour = sum / total;
}`;

const CUT = `${ACROSS}
uniform sampler2D uLight;
uniform vec2 uStep;
void main() {
  vec2 n = across(vUv) * uStep;
  float middle = texture(uLight, vUv).r;
  float narrow = middle, wide = middle, one = 1.0, two = 1.0, edge = 0.0, three = 0.0;
  for (float i = 1.0; i <= 6.0; i++) {
    float a = texture(uLight, vUv + n * i).r, b = texture(uLight, vUv - n * i).r;
    vec2 w = exp(-i * i / (2.0 * vec2(1.25 * 1.25, 2.6 * 2.6)));
    narrow += (a + b) * w.x; one += 2.0 * w.x;
    wide += (a + b) * w.y; two += 2.0 * w.y;
    float k = i * exp(-i * i / (2.0 * 1.7 * 1.7));
    edge += (a - b) * k; three += k;
  }
  narrow /= one;
  oColour = vec4(narrow, narrow - wide / two, abs(edge / three), 1.0);
}`;

const JOIN = `${ACROSS}
uniform sampler2D uFrom;
uniform vec2 uStep;
void main() {
  vec4 sum = texture(uFrom, vUv);
  float total = 1.0;
  for (float side = -1.0; side <= 1.0; side += 2.0) {
    vec2 at = vUv, n = across(vUv);
    vec2 way = side * vec2(-n.y, n.x);
    for (float i = 1.0; i <= 8.0; i++) {
      at += way * uStep;
      n = across(at);
      vec2 next = vec2(-n.y, n.x);
      way = dot(next, way) < 0.0 ? -next : next;
      float w = exp(-i * i / 26.0);
      sum += texture(uFrom, at) * w;
      total += w;
    }
  }
  oColour = sum / total;
}`;

// Where exactly is the crest of the edge? Three samples across it make a curve,
// and its top is known to a fraction of a pixel. What is kept is the way there,
// which stays smooth when the picture is enlarged.
const CREST = `${ACROSS}
uniform sampler2D uFrom;
uniform vec2 uStep;
const float FAR = 5.0;
void main() {
  vec2 n = across(vUv);
  const float h = 1.6;
  float a = texture(uFrom, vUv - n * uStep * h).b, b = texture(uFrom, vUv).b, c = texture(uFrom, vUv + n * uStep * h).b;
  float bend = a - 2.0 * b + c;
  float off = bend < -1e-5 ? clamp(0.5 * h * (a - c) / bend, -FAR, FAR) : FAR * sign(c - a + 1e-9);
  oColour = vec4(n * off, bend < 0.0 ? max(b, b - 0.25 * (a - c) * off / h) : b, 1.0);
}`;

/** Pixels around the window that the passes need to see. */
const MARGIN = 24;

/** Finds the lines in the camera picture. Made anew for every picture. */
export class Lines {
  private readonly programs: Record<'calm' | 'slopes' | 'spread' | 'cut' | 'join' | 'crest', Program>;
  private readonly run: [Target, Target];
  private readonly cuts: Target;
  private readonly joined: Target;
  private readonly crests: Target;
  private light: Target;
  private before: Target;
  private done = 0;

  constructor(
    private readonly gl: GL,
    private readonly stage: Stage,
    /** Rows of pixels to look at. Fewer give fewer, bolder lines, and take less time. */
    readonly height = 1080,
  ) {
    const make = (source: string) => new Program(gl, COMMON + source);
    this.programs = { calm: make(CALM), slopes: make(SLOPES), spread: make(SPREAD), cut: make(CUT), join: make(JOIN), crest: make(CREST) };
    this.light = new Target(gl, gl.R16F);
    this.before = new Target(gl, gl.R16F);
    this.run = [new Target(gl, gl.RGBA16F), new Target(gl, gl.RGBA16F)];
    this.cuts = new Target(gl, gl.RGBA16F);
    this.joined = new Target(gl, gl.RGBA16F);
    this.crests = new Target(gl, gl.RGBA16F);
  }

  /** Looks at the part of the picture that lies under the window. */
  update(corners: readonly Point[]) {
    const { stage, programs, run, cuts, joined, crests } = this;
    if (this.done === stage.picture) return;
    this.done = stage.picture;
    const h = this.height;
    const w = Math.round(h * stage.aspect);
    const step = [1 / w, 1 / h];
    [this.light, this.before] = [this.before, this.light];
    const draw = (target: Target, width: number, height: number, program: Program, inputs: Record<string, WebGLTexture>, uStep: readonly number[]) => {
      target.size(width, height).bind();
      stage.clip(corners, target, 'camera', (MARGIN * height) / h);
      program.use().set({ uStep });
      for (const [name, texture] of Object.entries(inputs)) program.texture(name, texture);
      program.fill();
    };
    this.before.size(w, h);
    draw(this.light, w, h, programs.calm, { uVideo: stage.video, uBefore: this.before.texture }, step);
    const [hw, hh] = [w / 2, h / 2];
    draw(run[0], hw, hh, programs.slopes, { uLight: this.light.texture }, step);
    draw(run[1], hw, hh, programs.spread, { uFrom: run[0].texture }, [1 / hw, 0]);
    draw(run[0], hw, hh, programs.spread, { uFrom: run[1].texture }, [0, 1 / hh]);
    draw(cuts, w, h, programs.cut, { uRun: run[0].texture, uLight: this.light.texture }, step);
    draw(joined, w, h, programs.join, { uRun: run[0].texture, uFrom: cuts.texture }, step);
    draw(crests, w, h, programs.crest, { uRun: run[0].texture, uFrom: joined.texture }, step);
    stage.unclip();
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
  }

  /** Red: brightness. Green: how much darker or lighter than nearby. Blue: strength of the edge. */
  get strokes() {
    return this.joined.texture;
  }

  /** Red and green: the way to the nearest edge, in rows. Blue: its strength. */
  get edges() {
    return this.crests.texture;
  }
}
