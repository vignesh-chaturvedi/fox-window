import { Program, SmoothTarget, Target, makeTexture, type GL, type UniformValue } from '../../render/gl';
import type { Stage } from '../../render/stage';
import { add, cross, dot, unit, type V3 } from '../vector';
import type { Base } from './base';
import fragmentSource from './figure.frag.glsl?raw';
import vertexSource from './figure.vert.glsl?raw';
import type { Rig } from './rig';
import { FLOATS, Sculpture, type Range } from './sculpture';

/** How a surface is shaded. The numbers match those in figure.frag.glsl. */
export const KIND = { ink: 0, skin: 1, white: 2, iris: 3, mouth: 4, line: 5, hair: 6, cloth: 7, horn: 8, fur: 9, charm: 10 } as const;

export interface Layer {
  piece: string;
  kind: Exclude<keyof typeof KIND, 'ink'>;
  /** Light, middle, shade, deep, shine and tips. */
  tones: readonly string[];
  /** Colour of the line around it. Without one there is no line. */
  ink?: string;
  /** Which strip of the line art it shows. */
  row?: number;
  /** How much of it can be seen through hair, from 0 to 1. */
  veil?: number;
}

export interface Look {
  build(into: Sculpture, base: Base): void;
  /** Draws on the face, 1024 units wide: red for ink, green for markings, blue for blush. */
  paint(ctx: CanvasRenderingContext2D): void;
  layers: readonly Layer[];
  /** Resting expression, see `MOODS` in scripts/make-figure.mjs. */
  mood: Partial<Record<string, number>>;
  /** Height of hair and horns above the eyes, in centimetres. */
  tall: number;
  /** Towards the main light, and towards the light from behind. */
  key: V3;
  back: V3;
  rim: string;
  glow: string;
  style: number;
}

export const rgb = (hex: string): V3 => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as V3;

const PAINT = 2048;
const SHADOW = 2048;
/** Width of ink lines, in pixels of a picture that is 1080 high. */
const INK = 1.9;

/** The scene as the main light sees it. */
class ShadowMap {
  readonly texture: WebGLTexture;
  private readonly buffer: WebGLFramebuffer;

  constructor(
    private readonly gl: GL,
    private readonly half: number,
  ) {
    this.texture = makeTexture(gl);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADOW, SHADOW);
    this.buffer = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.texture, 0);
  }

  bind() {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.buffer);
    gl.viewport(0, 0, SHADOW, SHADOW);
    gl.clear(gl.DEPTH_BUFFER_BIT);
  }

  /** From the camera's space to the map, looking along `key` at `centre`. */
  matrix(key: V3, centre: V3): Float32Array {
    const z = unit(key);
    const x = unit(cross([0, 1, 0], z));
    const y = cross(z, x);
    const k = 1 / this.half;
    const deep = 1 / 70;
    return new Float32Array([x[0] * k, y[0] * k, -z[0] * deep, 0, x[1] * k, y[1] * k, -z[1] * deep, 0, x[2] * k, y[2] * k, -z[2] * deep, 0, -dot(x, centre) * k, -dot(y, centre) * k, dot(z, centre) * deep, 1]);
  }

  /** Centimetres to depth in the map. */
  static slack(centimetres: number) {
    return centimetres / 140;
  }
}

export class Painter {
  readonly target: SmoothTarget;
  /** A quarter of the size, with smaller copies: for soft shapes around the figure. */
  readonly small: Target;
  private readonly program: Program;
  /** The same shapes without any colour, for the shadow maps. */
  private readonly shape: Program;
  private readonly pieces: Map<string, Range>;
  /** With and without the points that move with the expression. */
  private readonly faceArray: WebGLVertexArrayObject;
  private readonly restArray: WebGLVertexArrayObject;
  private readonly faceMoves: WebGLBuffer;
  private readonly faceEnd: number;
  private readonly moves: Float32Array[];
  private readonly sum: Float32Array;
  private readonly onFace: ShadowMap;
  private readonly onAll: ShadowMap;
  private readonly paint: WebGLTexture;
  private readonly folds: WebGLTexture;
  private readonly lines: WebGLTexture;

  constructor(
    private readonly gl: GL,
    private readonly stage: Stage,
    base: Base,
    private readonly look: Look,
  ) {
    const sculpture = new Sculpture();
    this.moves = base.addFace(sculpture);
    this.sum = new Float32Array(this.moves[0]!.length);
    look.build(sculpture, base);
    this.pieces = sculpture.pieces;
    const line = this.pieces.get('line')!;
    this.faceEnd = line.first + line.count;
    const { points, corners } = sculpture.finish();

    this.program = new Program(gl, fragmentSource, vertexSource);
    this.shape = new Program(gl, '#version 300 es\nvoid main() {}', vertexSource);
    this.target = new SmoothTarget(gl, gl.RGBA8, true);
    this.small = new Target(gl, gl.RGBA8, gl.LINEAR, true);
    this.onFace = new ShadowMap(gl, 17);
    this.onAll = new ShadowMap(gl, 40);

    const geometry = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
    gl.bufferData(gl.ARRAY_BUFFER, points, gl.STATIC_DRAW);
    this.faceMoves = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.faceMoves);
    gl.bufferData(gl.ARRAY_BUFFER, this.sum.byteLength, gl.DYNAMIC_DRAW);
    const elements = gl.createBuffer();
    const array = (moves: boolean) => {
      const made = gl.createVertexArray()!;
      gl.bindVertexArray(made);
      gl.bindBuffer(gl.ARRAY_BUFFER, geometry);
      for (const [slot, count, offset] of [[0, 3, 0], [1, 3, 3], [2, 2, 6], [3, 4, 8]] as const) {
        gl.enableVertexAttribArray(slot);
        gl.vertexAttribPointer(slot, count, gl.FLOAT, false, FLOATS * 4, offset * 4);
      }
      gl.enableVertexAttribArray(4);
      gl.vertexAttribIPointer(4, 4, gl.UNSIGNED_BYTE, FLOATS * 4, 12 * 4);
      gl.enableVertexAttribArray(5);
      gl.vertexAttribPointer(5, 4, gl.UNSIGNED_BYTE, true, FLOATS * 4, 13 * 4);
      if (moves) {
        gl.bindBuffer(gl.ARRAY_BUFFER, this.faceMoves);
        gl.enableVertexAttribArray(6);
        gl.vertexAttribPointer(6, 3, gl.FLOAT, false, 12, 0);
      }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
      return made;
    };
    this.faceArray = array(true);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    this.restArray = array(false);
    gl.bindVertexArray(null);

    const sheet = Object.assign(document.createElement('canvas'), { width: PAINT, height: PAINT });
    const ctx = sheet.getContext('2d')!;
    ctx.fillRect(0, 0, PAINT, PAINT);
    ctx.scale(PAINT / 1024, PAINT / 1024);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = ctx.lineJoin = 'round';
    look.paint(ctx);
    this.paint = this.picture(sheet);
    this.folds = this.picture(null);
    this.lines = this.picture(null);
    for (const [name, texture] of [['folds', this.folds], ['lines', this.lines]] as const) base.picture(name).then((picture) => this.fill(texture, picture), () => {});
  }

  get isBuilt() {
    return this.program.isBuilt && this.shape.isBuilt;
  }

  private picture(source: TexImageSource | null) {
    const texture = makeTexture(this.gl);
    if (source) this.fill(texture, source);
    else this.gl.texImage2D(this.gl.TEXTURE_2D, 0, this.gl.RGBA8, 1, 1, 0, this.gl.RGBA, this.gl.UNSIGNED_BYTE, new Uint8Array([200, 200, 200, 255]));
    return texture;
  }

  private fill(texture: WebGLTexture, source: TexImageSource) {
    const { gl } = this;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const sharper = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharper) gl.texParameteri(gl.TEXTURE_2D, sharper.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  }

  private piece(name: string) {
    const { gl } = this;
    const range = this.pieces.get(name);
    if (!range?.count) return;
    gl.bindVertexArray(range.first < this.faceEnd ? this.faceArray : this.restArray);
    gl.drawElements(gl.TRIANGLES, range.count, gl.UNSIGNED_INT, range.first * 4);
  }

  /** Adds up what every mood does to the face. */
  private pose({ moods }: Rig) {
    const { gl, sum, moves } = this;
    sum.fill(0);
    moods.forEach((amount, mood) => {
      if (amount < 0.002) return;
      const list = moves[mood]!;
      for (let i = 0; i < sum.length; i++) sum[i]! += list[i]! * amount;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, this.faceMoves);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, sum);
  }

  /** Draws the figure into `target`: colour times cover, and cover. */
  draw(rig: Rig, time: number) {
    const { gl, stage, look, program, shape, target } = this;
    const { layers } = look;
    this.pose(rig);
    const key = unit(look.key);
    const face = this.onFace.matrix(key, rig.centre);
    const all = this.onAll.matrix(key, add(rig.centre, [0, -14, 0]));
    const head = [0, 1, 2].map((k) => unit([rig.rows[24 + k]!, rig.rows[28 + k]!, rig.rows[32 + k]!]));
    const shared: Record<string, UniformValue> = {
      ...rig.lens,
      uJoint: rig.rows,
      uSwing: rig.swings,
      uWind: 0.35 + rig.power * 1.5,
      uTime: time % 1000,
      uPower: rig.power,
      uLips: rig.lips,
      uView: stage.view,
      uAspect: stage.aspect,
      uKey: key,
      uBack: unit(look.back),
      uRim: rgb(look.rim),
      uGlow: rgb(look.glow),
      uStyle: look.style,
      uHeadTurn: head.flat(),
      uGrain: [ShadowMap.slack(0.5), ShadowMap.slack(0.7)],
    };

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);

    // Shadows. The face only gets those of hair and horns.
    shape.use().set({ ...shared, uShade: 1 });
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    gl.colorMask(false, false, false, false);
    for (const [map, sun, kinds] of [[this.onFace, face, ['hair', 'horn', 'charm']], [this.onAll, all, ['hair', 'horn', 'skin', 'cloth', 'fur', 'charm']]] as const) {
      map.bind();
      shape.set({ uSun: sun });
      for (const { piece, kind } of layers) if ((kinds as readonly string[]).includes(kind)) this.piece(piece);
    }
    gl.colorMask(true, true, true, true);
    gl.disable(gl.POLYGON_OFFSET_FILL);

    // Colours, from the back of the list to the front.
    target.size(stage.canvas.width, stage.canvas.height).bind();
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    program.use().set({ ...shared, uShade: 0, uInk: 0, uVeil: 1 }).texture('uPaint', this.paint).texture('uFolds', this.folds).texture('uLines', this.lines);
    gl.enable(gl.STENCIL_TEST);
    for (const { piece, kind, tones, row = 0, ink } of layers) {
      const isFace = piece === 'skin';
      program.set({ uKind: KIND[kind], uTone: tones.flatMap(rgb), uInkColour: rgb(ink ?? '#000000'), uRow: row, uFace: isFace ? 1 : 0, uSun: isFace ? face : all }).texture('uShadow', (isFace ? this.onFace : this.onAll).texture);
      // Chips skip what is hidden behind solid surfaces, but not behind blended ones.
      if (kind === 'line' || kind === 'iris') gl.enable(gl.BLEND);
      else gl.disable(gl.BLEND);
      // Remember where hair is, so that eyes can shine through it later.
      gl.stencilFunc(gl.ALWAYS, kind === 'hair' ? 1 : 0, 255);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      this.piece(piece);
    }

    // Eyes and brows show faintly through the hair in front of them.
    gl.enable(gl.BLEND);
    gl.stencilFunc(gl.EQUAL, 1, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.depthFunc(gl.GREATER);
    gl.depthMask(false);
    for (const { piece, kind, tones, row = 0, veil } of layers) {
      if (!veil) continue;
      program.set({ uKind: KIND[kind], uTone: tones.flatMap(rgb), uRow: row, uVeil: veil });
      this.piece(piece);
    }
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);

    // Ink: everything once more, a little larger and inside out.
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    program.set({ uKind: KIND.ink, uInk: (INK / 1080) * Math.min(stage.view[2], stage.view[3]) });
    for (const { piece, kind, ink } of layers) {
      if (!ink) continue;
      // On skin only the outline counts, so that no ink creeps out of steep sides.
      program.set({ uInkColour: rgb(ink), uInkFar: kind === 'skin' ? 0.012 : 0.0035 });
      this.piece(piece);
    }
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(null);
    target.resolve();
    const { small } = this;
    small.size(target.width / 4, target.height / 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.buffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, small.buffer);
    gl.blitFramebuffer(0, 0, target.width, target.height, 0, 0, small.width, small.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, small.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
}
