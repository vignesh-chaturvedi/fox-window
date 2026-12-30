import { makeTexture, Program, Target, type GL } from '../../render/gl';
import { COMMON, type Stage } from '../../render/stage';
import type { Face } from '../../tracking/types';
import { HeadCrop, type Similarity } from './crop';
import { AnimeNetwork } from './network';

/** Side of the network's picture. Must be divisible by four. */
const SIZE = 288;
/** How long one run may take, in seconds. Shorter runs follow faces faster. */
const RUN = 0.05;

// The network wants blue, green, red, from -1 to 1, with the first row on top.
const CROP = `
uniform vec4 uCrop;
void main() {
  vec3 sum = vec3(0);
  float size = dot(uCrop.xy, uCrop.xy);
  for (int i = 0; i < 4; i++) {
    vec2 c = (gl_FragCoord.xy + 0.5 * vec2(i & 1, i >> 1) - 0.25) / ${SIZE}.0 - uCrop.zw;
    sum += 0.25 * camera(vec2(uCrop.x * c.x + uCrop.y * c.y, uCrop.x * c.y - uCrop.y * c.x) / size);
  }
  oColour = vec4(sum.bgr * 2.0 - 1.0, 1.0);
}`;

// DCT-Net ends with a guided filter (He et al. 2010): the result becomes a
// brighter or darker copy of the picture itself, piece by piece. Only the
// pieces are worked out here. The full-size camera picture is put through them
// later, which gives sharp edges from a small network.
const PIECES = `
uniform highp sampler2D uGuide;
uniform highp sampler2DArray uDrawn;
layout(location = 1) out vec4 oLift;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 i = vec3(0), p = vec3(0), ip = vec3(0), ii = vec3(0);
  for (int k = 0; k < 9; k++) {
    ivec2 q = clamp(at + ivec2(k % 3, k / 3) - 1, ivec2(0), ivec2(${SIZE - 1}));
    vec3 g = texelFetch(uGuide, q, 0).rgb, d = texelFetch(uDrawn, ivec3(q, 0), 0).rgb;
    i += g; p += d; ip += g * d; ii += g * g;
  }
  i /= 9.0; p /= 9.0;
  vec3 gain = (ip / 9.0 - i * p) / (ii / 9.0 - i * i + 0.005);
  oColour = vec4(gain, 1.0);
  oLift = vec4(p - gain * i, 1.0);
}`;
const SOFTEN = `
uniform highp sampler2D uGain;
uniform highp sampler2D uLift;
layout(location = 1) out vec4 oLift;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 gain = vec4(0), lift = vec4(0);
  for (int k = 0; k < 9; k++) {
    ivec2 q = clamp(at + ivec2(k % 3, k / 3) - 1, ivec2(0), ivec2(${SIZE - 1}));
    gain += texelFetch(uGain, q, 0); lift += texelFetch(uLift, q, 0);
  }
  oColour = gain / 9.0;
  oLift = lift / 9.0;
}`;

/** Two textures that belong together, and the buffer that fills both. */
interface Pair {
  gain: WebGLTexture;
  lift: WebGLTexture;
  buffer: WebGLFramebuffer;
}

/** Draws the face as anime, a slice of work at a time. */
export class AnimePortrait {
  /** 0 while there is nothing to show, 1 when the drawing is ready. */
  presence = 0;
  /** From picture space to the drawing, where 0 to 1 is inside. */
  crop: Similarity = { a: 1, b: 0, x: 0, y: 0 };

  private readonly head = new HeadCrop();
  private readonly input: Target;
  private readonly rough: Pair;
  private front: Pair;
  private back: Pair;
  private readonly cut: Program;
  private readonly pieces: Program;
  private readonly soften: Program;
  private network: AnimeNetwork | null = null;
  private drawn = false;
  private seen = Number.NEGATIVE_INFINITY;
  private last = 0;

  constructor(
    private readonly gl: GL,
    private readonly stage: Stage,
    weights: Promise<Uint16Array>,
  ) {
    this.input = new Target(gl, gl.RGBA16F).size(SIZE, SIZE);
    this.rough = this.pair(false);
    this.front = this.pair(true);
    this.back = this.pair(true);
    this.cut = new Program(gl, COMMON + CROP);
    this.pieces = new Program(gl, COMMON + PIECES);
    this.soften = new Program(gl, COMMON + SOFTEN);
    weights.then(
      (halves) => (this.network = new AnimeNetwork(gl, this.input.texture, SIZE, halves)),
      (error: unknown) => console.warn('The anime network did not load, so faces are painted instead.', error),
    );
  }

  get gain() {
    return this.front.gain;
  }
  get lift() {
    return this.front.lift;
  }

  /** Call once per drawn frame, with the face in the picture on show. */
  update(face: Face | null, time: number) {
    const dt = Math.min(Math.max(time - this.last, 0), 0.05);
    this.last = time;
    if (face) {
      this.crop = this.head.follow(face, time);
      this.seen = time;
    }
    // Trackers sometimes lose a face for a moment. Keep drawing where it was.
    const here = time - this.seen < 0.4;
    if (!here) {
      this.head.forget();
      this.drawn = false;
      this.network?.restart();
    }
    this.presence = Math.min(1, Math.max(0, this.presence + (here && this.drawn ? dt : -dt) / 0.18));
    if (!here || !this.network?.isBuilt) return;

    if (!this.network.busy) this.take();
    if (this.network.work((this.network.cost * dt) / RUN)) this.finish();
  }

  /** Cuts the head out of the picture on show, as the start of a new run. */
  private take() {
    const { stage, crop } = this;
    this.input.bind();
    this.cut.use().set({ ...stage.basics(0), uCrop: [crop.a, crop.b, crop.x, crop.y] });
    this.cut.texture('uVideo', stage.video).fill();
  }

  private finish() {
    const { gl, network } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rough.buffer);
    gl.viewport(0, 0, SIZE, SIZE);
    this.pieces.use().texture('uGuide', this.input.texture).texture('uDrawn', network!.output, gl.TEXTURE_2D_ARRAY).fill();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.back.buffer);
    this.soften.use().texture('uGain', this.rough.gain).texture('uLift', this.rough.lift).fill();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    [this.front, this.back] = [this.back, this.front];
    for (const texture of [this.front.gain, this.front.lift]) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    this.drawn = true;
  }

  private pair(shrinks: boolean): Pair {
    const { gl } = this;
    const buffer = gl.createFramebuffer();
    const [gain, lift] = [0, 1].map((slot) => {
      const texture = makeTexture(gl);
      if (shrinks) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, shrinks ? 9 : 1, gl.RGBA16F, SIZE, SIZE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + slot, gl.TEXTURE_2D, texture, 0);
      return texture;
    }) as [WebGLTexture, WebGLTexture];
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { gain, lift, buffer };
  }
}
