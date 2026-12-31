/** The few WebGL2 helpers this app needs, and nothing more. */
export type GL = WebGL2RenderingContext;

export type UniformValue = number | readonly number[] | Float32Array;

const FULL_SCREEN = `#version 300 es
uniform vec4 uView;
out vec2 vUv;
out vec2 vAt;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  vAt = uView.xy + vec2(p.x, 1.0 - p.y) * uView.zw;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export class Program {
  readonly handle: WebGLProgram;
  private readonly slots = new Map<string, { at: WebGLUniformLocation; type: number; size: number }>();
  private readonly units = new Map<string, number>();

  constructor(
    private readonly gl: GL,
    fragment: string,
    vertex = FULL_SCREEN,
  ) {
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    this.handle = program;
  }

  /** Can it be used without waiting for the driver? */
  get isBuilt(): boolean {
    const { gl, handle } = this;
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    return this.ready || !parallel || Boolean(gl.getProgramParameter(handle, parallel.COMPLETION_STATUS_KHR));
  }

  /** Checks the result and looks up uniforms. Waits for the driver if it must. */
  private ready = false;
  private finish() {
    const { gl, handle } = this;
    this.ready = true;
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) {
      const logs = gl.getAttachedShaders(handle)!.map((s) => gl.getShaderInfoLog(s));
      throw new Error(`Shader failed to build:\n${[gl.getProgramInfoLog(handle), ...logs].filter(Boolean).join('\n')}`);
    }
    const count = gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS) as number;
    let unit = 0;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(handle, i)!;
      const name = info.name.replace(/\[0\]$/, '');
      const at = gl.getUniformLocation(handle, info.name);
      if (!at) continue;
      this.slots.set(name, { at, type: info.type, size: info.size });
      if (info.type === gl.SAMPLER_2D || info.type === gl.SAMPLER_3D || info.type === gl.SAMPLER_2D_ARRAY || info.type === gl.SAMPLER_2D_SHADOW) {
        this.units.set(name, unit++);
      }
    }
  }

  use() {
    if (!this.ready) this.finish();
    this.gl.useProgram(this.handle);
    return this;
  }

  /** Sets whatever the shader actually uses, and ignores the rest. */
  set(values: Record<string, UniformValue | undefined>) {
    const { gl } = this;
    for (const name in values) {
      const slot = this.slots.get(name);
      const value = values[name];
      if (!slot || value === undefined) continue;
      const list = typeof value === 'number' ? [value] : value;
      switch (slot.type) {
        case gl.FLOAT:
          gl.uniform1fv(slot.at, list);
          break;
        case gl.FLOAT_VEC2:
          gl.uniform2fv(slot.at, list);
          break;
        case gl.FLOAT_VEC3:
          gl.uniform3fv(slot.at, list);
          break;
        case gl.FLOAT_VEC4:
          gl.uniform4fv(slot.at, list);
          break;
        case gl.FLOAT_MAT4:
          gl.uniformMatrix4fv(slot.at, false, list);
          break;
        default:
          gl.uniform1iv(slot.at, Array.from(list));
      }
    }
    return this;
  }

  texture(name: string, texture: WebGLTexture | null, target: number = this.gl.TEXTURE_2D) {
    const unit = this.units.get(name);
    if (unit === undefined) return this;
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(target, texture);
    this.gl.uniform1i(this.slots.get(name)!.at, unit);
    return this;
  }

  /** One triangle that covers everything. `view` is the part of the picture to show. */
  fill(view: readonly number[] = [0, 0, 1, 1]) {
    this.set({ uView: view });
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.gl.deleteProgram(this.handle);
  }
}

export interface TextureOptions {
  format?: number;
  filter?: number;
  wrap?: number;
}

export const makeTexture = (gl: GL, options: TextureOptions = {}, target: number = gl.TEXTURE_2D) => {
  const texture = gl.createTexture()!;
  gl.bindTexture(target, texture);
  const { filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE } = options;
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap);
  return texture;
};

/** A texture that can be drawn into. It is rebuilt only when its size changes. */
export class Target {
  readonly texture: WebGLTexture;
  readonly buffer: WebGLFramebuffer;
  width = 0;
  height = 0;

  constructor(
    private readonly gl: GL,
    private readonly format: number = gl.RGBA8,
    filter: number = gl.LINEAR,
    /** Keep smaller copies too. Make them with `generateMipmap`. */
    private readonly shrinks = false,
  ) {
    this.texture = makeTexture(gl, { filter });
    if (shrinks) gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.buffer = gl.createFramebuffer()!;
  }

  size(width: number, height: number) {
    const { gl } = this;
    const [w, h] = [Math.max(1, Math.round(width)), Math.max(1, Math.round(height))];
    if (w === this.width && h === this.height) return this;
    this.width = w;
    this.height = h;
    const [layout, type] = LAYOUTS(gl)[this.format]!;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, this.format, w, h, 0, layout, type, null);
    if (this.shrinks) gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.texture, 0);
    return this;
  }

  bind() {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, this.buffer);
    this.gl.viewport(0, 0, this.width, this.height);
    return this;
  }
}

/** A target whose edges are drawn with several samples per pixel, and with depth if asked for. */
export class SmoothTarget extends Target {
  private readonly many: WebGLFramebuffer;
  private readonly samples: number;
  private readonly store: WebGLRenderbuffer;
  private readonly depth: WebGLRenderbuffer | null;

  constructor(
    private readonly gl2: GL,
    private readonly kind: number,
    deep = false,
  ) {
    super(gl2, kind);
    this.many = gl2.createFramebuffer()!;
    this.store = gl2.createRenderbuffer()!;
    this.depth = deep ? gl2.createRenderbuffer() : null;
    const possible = gl2.getInternalformatParameter(gl2.RENDERBUFFER, kind, gl2.SAMPLES) as Int32Array | null;
    this.samples = Math.min(4, possible?.[0] ?? 0);
  }

  override size(width: number, height: number) {
    const [w, h] = [this.width, this.height];
    super.size(width, height);
    if (w === this.width && h === this.height) return this;
    const { gl2: gl, samples } = this;
    if (samples) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.store);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, this.kind, this.width, this.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.many);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.store);
    }
    if (this.depth) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH24_STENCIL8, this.width, this.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, samples ? this.many : this.buffer);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, this.depth);
    }
    return this;
  }

  override bind() {
    super.bind();
    if (this.samples) this.gl2.bindFramebuffer(this.gl2.FRAMEBUFFER, this.many);
    return this;
  }

  /** Mixes the samples. Call when done drawing, before the texture is used. */
  resolve() {
    if (!this.samples) return;
    const { gl2: gl, width: w, height: h } = this;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.many);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.buffer);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

const LAYOUTS = (gl: GL): Record<number, [number, number]> => ({
  [gl.RGBA8]: [gl.RGBA, gl.UNSIGNED_BYTE],
  [gl.R8]: [gl.RED, gl.UNSIGNED_BYTE],
  [gl.RGBA16F]: [gl.RGBA, gl.HALF_FLOAT],
  [gl.RG16F]: [gl.RG, gl.HALF_FLOAT],
  [gl.R16F]: [gl.RED, gl.HALF_FLOAT],
});
