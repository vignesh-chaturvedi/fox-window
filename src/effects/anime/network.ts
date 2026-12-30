import type { GL } from '../../render/gl';

/**
 * DCT-Net's anime network, run in plain WebGL2 shaders.
 *
 * It is 18 convolutions, eight of them in pairs with a shortcut around them,
 * and two steps back up in size. Doing it here instead of in a machine learning
 * runtime saves 11 MB of download, works in every browser with WebGL2, and lets
 * the work be spread over several screen refreshes, so the page never stutters.
 *
 * A picture with many channels is kept as a stack of textures. Each texture
 * holds four channels per pixel, and small pictures lie side by side in it like
 * tiles on a sheet. Graphics chips share out work by area, so one large sheet
 * keeps all of their cores busy where many small textures would not.
 */

interface Layer {
  kernel: 3 | 7;
  stride: 1 | 2;
  from: number;
  to: number;
  /** Follow it with a leaky ReLU. */
  bend: boolean;
}

const layer = (kernel: 3 | 7, from: number, to: number, stride: 1 | 2 = 1, bend = true): Layer => ({ kernel, stride, from, to, bend });

/** In the order of the weights file. */
const LAYERS: readonly Layer[] = [
  layer(7, 3, 32),
  layer(3, 32, 32, 2),
  layer(3, 32, 64),
  layer(3, 64, 64, 2),
  layer(3, 64, 128),
  ...[0, 1, 2, 3].flatMap(() => [layer(3, 128, 128), layer(3, 128, 128, 1, false)]),
  layer(3, 128, 64),
  layer(3, 64, 64),
  layer(3, 64, 32),
  layer(3, 32, 32),
  layer(7, 32, 3, 1, false),
];

/** Channels travel in groups of four, one group per texture layer and tile. */
const groups = (channels: number) => Math.ceil(channels / 4);
/** Numbers per group of outputs: a 4x4 matrix per input group and tap, and four biases. */
const groupSize = ({ kernel, from }: Layer) => kernel * kernel * groups(from) * 16 + 4;

/** How many half floats the weights file must hold. */
export const WEIGHT_COUNT = LAYERS.reduce((sum, l) => sum + groups(l.to) * groupSize(l), 0);

interface Stack {
  texture: WebGLTexture;
  /** Side of one tile, without its margin. */
  size: number;
  groups: number;
  cols: number;
  rows: number;
  /** Empty pixels around each tile, so that kernels read zeros past its edge. */
  margin: 0 | 1;
  /** Texture layers. */
  layers: number;
}

interface Draw {
  /** Millions of multiplications, to share the work out evenly. */
  cost: number;
  run: () => void;
}

const range = (count: number) => Array.from({ length: count }, (_, i) => i);
const list = (count: number, make: (i: number) => string, between = '\n') => range(count).map(make).join(between);

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
`;

const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(vec2((gl_VertexID << 1) & 2, gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);
}`;

/** GLSL that finds a group of channels in a stack. */
const finder = ({ size, cols, rows, margin }: Stack) => `
ivec3 find(int group) {
  return ivec3(ivec2(group % ${cols}, group / ${cols} % ${rows}) * ${size + 2 * margin} + ${margin}, group / ${cols * rows});
}`;

/** One convolution. `outputs` groups of channels are made at once. */
const convolve = ({ kernel, stride, from, bend }: Layer, outputs: number, source: Stack | null, shortcut: boolean) => {
  const taps = kernel * kernel;
  // With a stride of two, the kernel starts at the pixel itself. That is how
  // TensorFlow pads pictures with an even size.
  const reach = stride === 2 ? 0 : (kernel - 1) / 2;
  const tap = (t: number) => {
    const by = `ivec2(${(t % kernel) - reach}, ${Math.floor(t / kernel) - reach})`;
    const weight = `(i * ${taps} + ${t}) * 2`;
    return `    x = ${source ? `texelFetch(uFrom, from + ivec3(${by}, 0), 0)` : `texelFetch(uFrom, at + ${by}, 0)`};
    ${list(outputs, (o) => `s${o} += matrix(w${o}[${weight}], w${o}[${weight} + 1]) * x;`, ' ')}`;
  };
  // Weights stay packed, two half floats to a number. Some browsers allow no
  // more than 16 kilobytes per block, and full floats would not fit.
  return `${HEAD}
uniform ${source ? 'sampler2DArray' : 'sampler2D'} uFrom;
uniform ivec2 uTile;
${shortcut ? 'uniform sampler2DArray uAdd;\nuniform int uLayer;' : ''}
${list(outputs, (o) => `layout(std140) uniform W${o} { uvec4 w${o}[${taps * groups(from) * 2}]; uvec4 b${o}; };\nlayout(location = ${o}) out vec4 o${o};`)}
vec4 four(uvec2 p) { return vec4(unpackHalf2x16(p.x), unpackHalf2x16(p.y)); }
mat4 matrix(uvec4 a, uvec4 b) { return mat4(four(a.xy), four(a.zw), four(b.xy), four(b.zw)); }
${source ? finder(source) : ''}
void main() {
  ivec2 at = (ivec2(gl_FragCoord.xy) - uTile)${stride === 2 ? ' * 2' : ''};
  vec4 x, ${list(outputs, (o) => `s${o} = four(b${o}.xy)`, ', ')};
  for (int i = 0; i < ${groups(from)}; i++) {
    ${source ? 'ivec3 from = find(i) + ivec3(at, 0);' : ''}
${list(taps, tap)}
  }
${list(outputs, (o) => `  ${shortcut ? `s${o} += texelFetch(uAdd, ivec3(gl_FragCoord.xy, uLayer + ${o}), 0); ` : ''}o${o} = ${bend ? `max(s${o}, 0.2 * s${o})` : `s${o}`};`)}
}`;
};

/** Twice the size, plus an earlier layer of that size. */
const enlarge = (outputs: number, source: Stack, tiles: number) => `${HEAD}
uniform sampler2DArray uFrom;
uniform sampler2DArray uAdd;
uniform ivec2 uTile;
uniform int uLayer;
uniform int uCell;
${list(outputs, (o) => `layout(location = ${o}) out vec4 o${o};`)}
${finder(source)}
vec4 between(int group, vec2 at) {
  ivec3 from = find(group);
  return textureLod(uFrom, vec3((vec2(from.xy) + at) / vec2(textureSize(uFrom, 0).xy), from.z), 0.0);
}
void main() {
  // Past the last pixel, TensorFlow repeats it.
  vec2 at = min(vec2(ivec2(gl_FragCoord.xy) - uTile) * 0.5, ${source.size - 1}.0) + 0.5;
${list(outputs, (o) => `  o${o} = between((uLayer + ${o}) * ${tiles} + uCell, at) + texelFetch(uAdd, ivec3(gl_FragCoord.xy, uLayer + ${o}), 0);`)}
}`;

export class AnimeNetwork {
  /** What the network makes of the picture: blue, green, red, from -1 to 1. */
  readonly output: WebGLTexture;
  private readonly draws: Draw[] = [];
  private readonly programs = new Map<string, WebGLProgram>();
  private readonly weights: WebGLBuffer;
  private next = 0;

  /**
   * `input` is a square picture with the same channels and range as the output,
   * first row on top. `size` is its side, and must be divisible by four.
   */
  constructor(
    private readonly gl: GL,
    private readonly input: WebGLTexture,
    readonly size: number,
    halves: Uint16Array,
  ) {
    if (halves.length !== WEIGHT_COUNT) throw new Error('The anime weights are damaged');

    // Each group of outputs gets its own stretch of one long buffer.
    const align = (gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT) as number) / 2;
    const padded = (l: Layer) => Math.ceil((groupSize(l) + 4) / align) * align;
    const all = new Uint16Array(LAYERS.reduce((sum, l) => sum + groups(l.to) * padded(l), 0));
    const starts: number[] = [];
    let [read, write] = [0, 0];
    for (const l of LAYERS) {
      starts.push(write);
      for (let o = 0; o < groups(l.to); o++) {
        all.set(halves.subarray(read, read + groupSize(l)), write);
        read += groupSize(l);
        write += padded(l);
      }
    }
    this.weights = gl.createBuffer()!;
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.weights);
    gl.bufferData(gl.UNIFORM_BUFFER, all, gl.STATIC_DRAW);
    gl.bindBuffer(gl.UNIFORM_BUFFER, null);

    const conv = (index: number, from: Stack | null, add: Stack | null = null): Stack => {
      const l = LAYERS[index]!;
      const to = this.stack((from?.size ?? size) / l.stride, groups(l.to));
      const bytes = (groupSize(l) + 4) * 2;
      const cost = (l.kernel ** 2 * l.from * 4 * to.size ** 2) / 1e6;
      const key = [l.kernel, l.stride, l.from, l.bend, from?.size, from?.cols, add !== null].join();
      this.fill(to, cost, [from, add], key, (outputs) => convolve(l, outputs, from, add !== null), (group, o) => {
        gl.bindBufferRange(gl.UNIFORM_BUFFER, o, this.weights, (starts[index]! + group * padded(l)) * 2, bytes);
      });
      return to;
    };
    const grow = (from: Stack, add: Stack): Stack => {
      const to = this.stack(add.size, add.groups);
      this.fill(to, (16 * to.size ** 2) / 1e6, [from, add], `grow ${from.size}`, (outputs) => enlarge(outputs, from, to.cols * to.rows));
      return to;
    };

    const full = conv(0, null);
    const half = conv(2, conv(1, full));
    let x = conv(4, conv(3, half));
    for (let block = 0; block < 4; block++) x = conv(6 + block * 2, conv(5 + block * 2, x), x);
    x = conv(15, conv(14, grow(conv(13, x), half)));
    x = conv(17, conv(16, grow(x, full)));
    this.output = x.texture;
  }

  /** Work in one run, in millions of multiplications. */
  get cost() {
    return this.draws.reduce((sum, { cost }) => sum + cost, 0);
  }

  /** Is a run under way? */
  get busy() {
    return this.next > 0;
  }

  /** Can it run without waiting for the driver to build shaders? */
  get isBuilt() {
    const { gl } = this;
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    return !parallel || [...this.programs.values()].every((p) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR));
  }

  /** Does about this much work. Returns true when that completes a run. */
  work(budget: number): boolean {
    const { gl, draws } = this;
    gl.disable(gl.BLEND);
    do {
      const { cost, run } = draws[this.next]!;
      run();
      budget -= cost;
      this.next = (this.next + 1) % draws.length;
    } while (budget > 0 && this.next > 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.next === 0;
  }

  /** Forgets a run that is under way. */
  restart() {
    this.next = 0;
  }

  /** Room for a picture with this many groups of channels. */
  private stack(size: number, count: number): Stack {
    const { gl } = this;
    // Up to eight layers can be drawn at once, and then they share their inputs.
    // That pays off at full size. Smaller pictures gain more from more tiles.
    const atOnce = size === this.size ? 8 : 4;
    const tiles = Math.max(1, Math.ceil(count / atOnce));
    const cols = Math.ceil(Math.sqrt(tiles));
    const rows = Math.ceil(tiles / cols);
    const margin = tiles > 1 ? 1 : 0;
    const layers = Math.ceil(count / (cols * rows));
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA16F, (size + 2 * margin) * cols, (size + 2 * margin) * rows, layers);
    for (const name of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, gl.LINEAR);
    for (const name of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D_ARRAY, name, gl.CLAMP_TO_EDGE);
    return { texture, size, groups: count, cols, rows, margin, layers };
  }

  private program(key: string, source: () => string): WebGLProgram {
    const { gl } = this;
    const old = this.programs.get(key);
    if (old) return old;
    const program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, source()]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    this.programs.set(key, program);
    return program;
  }

  /** Plans the draw calls that fill a whole stack. */
  private fill(
    to: Stack,
    costPerGroup: number,
    inputs: readonly [Stack | null, Stack | null],
    key: string,
    source: (outputs: number) => string,
    bindWeights: (group: number, output: number) => void = () => {},
  ) {
    const { gl } = this;
    const tiles = to.cols * to.rows;
    const most = Math.min(8, gl.getParameter(gl.MAX_DRAW_BUFFERS) as number, gl.getParameter(gl.MAX_COLOR_ATTACHMENTS) as number);
    for (let first = 0; first < to.layers; first += most) {
      const outputs = Math.min(most, to.layers - first);
      const program = this.program(`${key} ${outputs}`, () => source(outputs));
      const buffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
      const slots = range(outputs).map((o) => gl.COLOR_ATTACHMENT0 + o);
      slots.forEach((slot, o) => gl.framebufferTextureLayer(gl.FRAMEBUFFER, slot, to.texture, 0, first + o));
      gl.drawBuffers(slots);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      for (let cell = 0; cell < tiles; cell++) {
        const step = to.size + 2 * to.margin;
        const [x, y] = [(cell % to.cols) * step + to.margin, Math.floor(cell / to.cols) * step + to.margin];
        this.draws.push({
          cost: costPerGroup * outputs,
          run: () => {
            this.start(program, outputs);
            gl.uniform2i(gl.getUniformLocation(program, 'uTile'), x, y);
            gl.uniform1i(gl.getUniformLocation(program, 'uLayer'), first);
            gl.uniform1i(gl.getUniformLocation(program, 'uCell'), cell);
            inputs.forEach((input, unit) => {
              gl.activeTexture(gl.TEXTURE0 + unit);
              if (input) gl.bindTexture(gl.TEXTURE_2D_ARRAY, input.texture);
              else if (unit === 0) gl.bindTexture(gl.TEXTURE_2D, this.input);
            });
            for (let o = 0; o < outputs; o++) bindWeights((first + o) * tiles + cell, o);
            gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
            gl.viewport(x, y, to.size, to.size);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
          },
        });
      }
    }
  }

  private readonly started = new Set<WebGLProgram>();
  private start(program: WebGLProgram, outputs: number) {
    const { gl } = this;
    gl.useProgram(program);
    if (this.started.has(program)) return;
    this.started.add(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error(`Anime shader failed: ${gl.getProgramInfoLog(program)}`);
    }
    gl.uniform1i(gl.getUniformLocation(program, 'uFrom'), 0);
    gl.uniform1i(gl.getUniformLocation(program, 'uAdd'), 1);
    for (let o = 0; o < outputs; o++) {
      const block = gl.getUniformBlockIndex(program, `W${o}`);
      if (block !== gl.INVALID_INDEX) gl.uniformBlockBinding(program, block, o);
    }
  }
}
