import type { Effect, EffectFrame, EffectKind } from '../effects/effect';
import commonSource from './common.glsl?raw';
import { makeTexture, Program, type GL } from './gl';
import type { Point } from '../gesture/geometry';
import { Hud, type Marks } from './hud';
import { Ink } from './ink';
import windowSource from './window.glsl?raw';

/** Shared GLSL, for effects that need passes of their own. */
export const COMMON = commonSource;

/** Camera pictures that can be on the graphics chip at the same time. */
export type Slot = 0 | 1 | 2;

/** An effect that has been built, and the last picture it has seen. */
interface Made {
  effect: Effect;
  program: Program;
  learnt: number;
}

/** Draws the camera picture and the window on one canvas. */
export class Stage {
  readonly gl: GL;
  /** Can this device draw into half floats? Almost all can. */
  readonly halfFloats: boolean;
  /** Where the person is: white on the person, black elsewhere. */
  readonly person: WebGLTexture;
  hasPerson = false;
  /** Random numbers for `noise` in common.glsl. */
  private readonly noise: WebGLTexture;
  /** Goes up by one with every new picture on show. */
  picture = 0;
  /** Goes up when pictures start to come from somewhere else, so that what was learnt no longer holds. */
  scene = 0;
  aspect = 16 / 9;
  mirror = true;
  /** The part of the picture on show: x, y, width and height in picture space. */
  view: readonly [number, number, number, number] = [0, 0, 16 / 9, 1];

  private readonly slots: [WebGLTexture, WebGLTexture, WebGLTexture];
  private shown: Slot = 0;
  private readonly ink: Ink;
  private readonly hud = new Hud();
  /** Which points and lines to draw over the picture. */
  marks: Marks = 'all';
  /** Write the effect's name on the window? */
  named = true;
  /** Draws whatever else is in the air, on top of the picture and the window. */
  above: ((ink: Ink, frame: EffectFrame) => void) | null = null;
  /** How bright the camera picture is, so that what is above it can stand out. */
  light = 1;
  private readonly made = new Map<string, Made>();
  /** Pixels across the camera picture. */
  private pictureWidth = 1920;
  private pulse = 0;
  private last = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('This browser has no WebGL2');
    // Bones are added up in half floats.
    this.halfFloats = Boolean(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float'));
    this.gl = gl;
    const blank = (format: number, layout: number, bytes: number[]) => {
      const texture = makeTexture(gl);
      gl.texImage2D(gl.TEXTURE_2D, 0, format, 1, 1, 0, layout, gl.UNSIGNED_BYTE, new Uint8Array(bytes));
      return texture;
    };
    const dark = () => blank(gl.RGBA8, gl.RGBA, [11, 13, 26, 255]);
    this.slots = [dark(), dark(), dark()];
    this.person = blank(gl.R8, gl.RED, [255]);
    this.ink = new Ink(gl);
    this.noise = makeTexture(gl, { wrap: gl.REPEAT });
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 256, 256, 0, gl.RED, gl.UNSIGNED_BYTE, crypto.getRandomValues(new Uint8Array(65536)));
  }

  /** The camera picture on show. */
  get video() {
    return this.slots[this.shown];
  }

  /** Copies a picture to the graphics chip. It is not seen until `show`. */
  store(slot: Slot, picture: TexImageSource) {
    const { gl } = this;
    this.pictureWidth = 'displayWidth' in picture ? picture.displayWidth : (picture as HTMLCanvasElement).width;
    gl.bindTexture(gl.TEXTURE_2D, this.slots[slot]);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  }

  show(slot: Slot) {
    this.shown = slot;
    this.picture++;
  }

  /** Takes the outline of the person: a picture, or one byte per pixel. */
  setPerson(mask: TexImageSource | { data: Uint8Array; width: number; height: number } | null) {
    const { gl } = this;
    this.hasPerson = mask !== null;
    if (!mask) return;
    gl.bindTexture(gl.TEXTURE_2D, this.person);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if ('data' in mask && mask.data instanceof Uint8Array) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, mask.width, mask.height, 0, gl.RED, gl.UNSIGNED_BYTE, mask.data);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, mask as TexImageSource);
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  }

  resize(width: number, height: number) {
    const { canvas } = this;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
  }

  /** Crops the picture to the shape of the drawing, around this spot if it can. */
  lookAt(x: number) {
    const { aspect, canvas } = this;
    const shape = canvas.width / canvas.height;
    if (shape < aspect) this.view = [Math.min(aspect - shape, Math.max(0, x - shape / 2)), 0, shape, 1];
    else this.view = [0, (1 - aspect / shape) / 2, aspect, aspect / shape];
  }

  /** Size of one drawn pixel in picture space. */
  get pixel() {
    return this.view[3] / this.canvas.height;
  }

  /**
   * From here on, only draw what lies under the window, since the rest is never
   * seen. `screen` is for targets shaped like the canvas, `camera` for those that
   * use the camera picture's own texture coordinates.
   */
  clip(corners: readonly Point[], { width, height }: { width: number; height: number }, space: 'screen' | 'camera', margin = 2) {
    const { gl, aspect, mirror } = this;
    const [vx, vy, vw, vh] = this.view;
    const xs = corners.map(({ x }) => (space === 'screen' ? (x - vx) / vw : mirror ? 1 - x / aspect : x / aspect) * width);
    const ys = corners.map(({ y }) => (space === 'screen' ? 1 - (y - vy) / vh : y) * height);
    const range = (list: number[], most: number) => {
      const from = Math.min(most, Math.max(0, Math.floor(Math.min(...list) - margin)));
      return [from, Math.max(0, Math.min(most, Math.ceil(Math.max(...list) + margin)) - from)] as const;
    };
    const [[left, across], [bottom, up]] = [range(xs, width), range(ys, height)];
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(left, bottom, across, up);
  }

  unclip() {
    this.gl.disable(this.gl.SCISSOR_TEST);
  }

  /** What every shader can ask for. */
  basics(time: number) {
    return {
      uAspect: this.aspect,
      uMirror: this.mirror ? 1 : 0,
      uPixel: this.pixel,
      uTime: time % 1000,
    };
  }

  /** Builds an effect the first time it is asked for, so call early to be ready. */
  effect(kind: EffectKind) {
    let entry = this.made.get(kind.id);
    if (!entry) {
      const effect = kind.create(this.gl, this);
      const spill = effect.shader.includes('vec4 spill(') ? '' : 'vec4 spill(vec2 at) { return vec4(0); }';
      entry = { effect, learnt: 0, program: new Program(this.gl, `${COMMON}\n${windowSource}\n${effect.shader}\n${spill}`) };
      this.made.set(kind.id, entry);
    }
    return entry;
  }

  /** Has the graphics chip finished building this effect? Never waits. */
  isReady(kind: EffectKind) {
    return this.effect(kind).program.isBuilt;
  }

  /** Makes the window flash, as it does when one opens. */
  flash(strength = 1) {
    this.pulse = Math.max(this.pulse, strength);
  }

  /** Lets an effect that is about to come on get ready. */
  warm(kind: EffectKind, frame: EffectFrame) {
    const entry = this.effect(kind);
    if (!this.isReady(kind)) return;
    this.gl.disable(this.gl.BLEND);
    this.teach(entry, frame);
    entry.effect.prepare?.(frame);
  }

  /** Shows every picture to an effect once, also when it comes on after the picture did. */
  private teach(entry: Made, frame: EffectFrame) {
    if (entry.learnt === this.picture) return;
    entry.learnt = this.picture;
    entry.effect.learn?.(frame);
  }

  render(kind: EffectKind, frame: EffectFrame) {
    const { gl, canvas } = this;
    const { view, time } = frame;
    const entry = this.effect(kind);
    const { effect, program } = entry;

    if (view.event === 'opened') this.flash();
    this.pulse *= Math.exp(-(time - this.last) / 0.06);
    this.last = time;

    gl.disable(gl.BLEND);
    this.teach(entry, frame);
    if (view.openness > 0) effect.prepare?.(frame);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    program.use().set({
      ...this.basics(time),
      uCorner: view.corners.flatMap(({ x, y }) => [x, y]),
      uOpen: view.openness,
      uFlash: this.pulse > 0.01 && !effect.ownFlash ? this.pulse : 0,
      uSharpen: 0.35,
      uLight: this.light,
      uTexel: [this.aspect / this.pictureWidth, this.aspect / this.pictureWidth],
      ...effect.uniforms?.(frame),
    });
    program.texture('uVideo', this.video).texture('uNoise', this.noise);
    for (const [name, [texture, target]] of Object.entries(effect.textures?.(frame) ?? {})) {
      program.texture(name, texture, target);
    }
    program.fill(this.view);
    this.ink.begin(canvas.width, canvas.height, this.view);
    if (view.openness > 0) effect.write?.(this.ink, frame);
    this.above?.(this.ink, frame);
    const marks = effect.hasHands && view.fullness > 0.5 ? 'none' : this.marks;
    this.hud.draw(this.ink, { view, marks, label: this.named ? kind.name.toUpperCase() : '' });
  }
}
