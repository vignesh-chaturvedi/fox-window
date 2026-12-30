import { makeTexture, Program, type GL } from './gl';
import { COMMON, type Stage } from './stage';

const HEIGHT = 360;

/** GLSL for effects that look back. Needs the uniforms and texture below. */
export const LOOK_BACK = `
uniform sampler2DArray uPast;
uniform float uNewest;   // layer of the newest picture
uniform float uKept;     // how many layers hold a picture

// The picture from some steps ago. 0 is the newest one kept.
vec3 ago(vec2 at, float steps) {
  float layer = mod(uNewest - min(steps, uKept - 1.0) + ${'LAYERS'}.0, ${'LAYERS'}.0);
  return texture(uPast, vec3(toTexture(at), layer)).rgb;
}`;

/** Small copies of the last few seconds, one after the other. */
export class History {
  readonly glsl: string;
  private readonly pictures: WebGLTexture;
  private readonly buffer: WebGLFramebuffer;
  private readonly copy: Program;
  private newest = -1;
  private kept = 0;
  private width = 0;
  private last = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly gl: GL,
    private readonly stage: Stage,
    private readonly layers: number,
    private readonly perSecond: number,
  ) {
    this.glsl = LOOK_BACK.replaceAll('LAYERS', String(layers));
    this.pictures = makeTexture(gl, {}, gl.TEXTURE_2D_ARRAY);
    this.buffer = gl.createFramebuffer()!;
    this.copy = new Program(gl, `${COMMON} void main() { oColour = vec4(texture(uVideo, vUv).rgb, 1.0); }`);
  }

  /** Keeps the picture on show, unless the last one is too recent. */
  learn(time: number) {
    const { gl, stage } = this;
    const due = 1 / this.perSecond;
    if (time - this.last < due * 0.8) return;
    // Stay on the beat rather than drifting, but do not try to catch up.
    this.last = time - this.last > 2 * due ? time : this.last + due;
    const width = Math.round(HEIGHT * stage.aspect);
    if (width !== this.width) {
      this.width = width;
      this.kept = 0;
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.pictures);
      gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, width, HEIGHT, this.layers, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    this.newest = (this.newest + 1) % this.layers;
    this.kept = Math.min(this.kept + 1, this.layers);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer);
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, this.pictures, 0, this.newest);
    gl.viewport(0, 0, width, HEIGHT);
    this.copy.use().texture('uVideo', stage.video).fill();
  }

  uniforms = () => ({ uNewest: this.newest, uKept: this.kept });
  textures = () => ({ uPast: [this.pictures, this.gl.TEXTURE_2D_ARRAY] as [WebGLTexture, number] });
}
