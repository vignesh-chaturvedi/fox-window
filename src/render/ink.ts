import type { Point } from '../gesture/geometry';
import { makeTexture, Program, type GL } from './gl';

/** Red, green, blue and cover, from 0 to 1. */
export type Colour = readonly [number, number, number, number];

const NIGHT: Colour = [0.043, 0.051, 0.102, 0.9];

const LINE = 0;
const CIRCLE = 1;
const SQUARE = 2;
const LETTER = 3;

const FLOATS = 16;
const MOST = 8000;
/** Letters that can be written: all of ASCII, and the signs for degrees and for a sharp note. */
const LETTERS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('') + '°♯';
/** Large letters are this many times the size of small ones. */
const LARGE = 3;
const COLUMNS = 16;

const VERTEX = `#version 300 es
layout(location = 0) in vec4 aPlace;   // two spots in pixels, y down
layout(location = 1) in vec4 aShape;   // kind, half width or radius, stroke, where
layout(location = 2) in vec4 aColour;
layout(location = 3) in vec4 aCase;    // dark rim: width and cover; letters: cell
uniform vec2 uSize;
flat out vec4 vPlace, vShape, vColour, vCase;
out vec2 vAt;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 at;
  if (aShape.x == 3.0) at = aPlace.xy + corner * aPlace.zw;
  else {
    vec2 along = aPlace.zw - aPlace.xy;
    float size = length(along);
    along = size > 1e-4 ? along / size : vec2(1, 0);
    float reach = aShape.y + aCase.x + 1.5;
    at = mix(aPlace.xy - along * reach, aPlace.zw + along * reach, corner.x) + vec2(-along.y, along.x) * reach * (corner.y * 2.0 - 1.0);
  }
  vPlace = aPlace; vShape = aShape; vColour = aColour; vCase = aCase; vAt = at;
  gl_Position = vec4(at.x / uSize.x * 2.0 - 1.0, 1.0 - at.y / uSize.y * 2.0, 0.0, 1.0);
}`;

// Every edge is worked out from its distance in real pixels, so it is exactly
// one pixel wide: neither jagged nor soft.
const FRAGMENT = `#version 300 es
precision highp float;
precision highp int;
flat in vec4 vPlace, vShape, vColour, vCase;
in vec2 vAt;
out vec4 oColour;
uniform sampler2D uLetters;
uniform vec2 uCorner[4];
uniform float uOpen;

float outside(vec2 p) {
  float best = 1e9, side = 1.0;
  for (int i = 0; i < 4; i++) {
    vec2 a = uCorner[i], b = uCorner[(i + 1) & 3], edge = b - a, to = p - a;
    vec2 gap = to - edge * clamp(dot(to, edge) / max(dot(edge, edge), 1e-6), 0.0, 1.0);
    best = min(best, dot(gap, gap));
    bvec3 c = bvec3(p.y >= a.y, p.y < b.y, edge.x * to.y > edge.y * to.x);
    if (all(c) || all(not(c))) side = -side;
  }
  return clamp(side * sqrt(best) + 0.5, 0.0, 1.0);
}

void main() {
  float cover, rim = 0.0;
  if (vShape.x == 3.0) {
    ivec2 texel = ivec2(vCase.xy) + ivec2(vAt - vPlace.xy);
    cover = texelFetch(uLetters, texel, 0).r;
  } else {
    float d;
    if (vShape.x == 0.0) {
      vec2 along = vPlace.zw - vPlace.xy, to = vAt - vPlace.xy;
      d = length(to - along * clamp(dot(to, along) / max(dot(along, along), 1e-6), 0.0, 1.0)) - vShape.y;
    } else {
      vec2 to = vAt - vPlace.xy;
      d = vShape.x == 1.0 ? length(to) - vShape.y : max(abs(to.x), abs(to.y)) - vShape.y;
    }
    if (vShape.z > 0.0) d = abs(d + vShape.z * 0.5) - vShape.z * 0.5;
    cover = clamp(0.5 - d, 0.0, 1.0);
    rim = clamp(0.5 - d + vCase.x, 0.0, 1.0) * vCase.y;
  }
  float seen = vShape.w == 0.0 ? 1.0 : vShape.w == 1.0 ? mix(1.0, outside(vAt), uOpen) : 1.0 - outside(vAt);
  float a = vColour.a * cover;
  oColour = vec4(vColour.rgb * a, a + (1.0 - a) * rim * vColour.a) * seen;
}`;

/** Which side of the window's edge to draw on. */
export type Side = 'anywhere' | 'outside' | 'within';
const SIDES: Record<Side, number> = { anywhere: 0, outside: 1, within: 2 };

interface Style {
  /** Dark rim around the shape, in pixels, so it shows on any background. */
  rim?: number;
  side?: Side;
}

/** Sharp lines, dots, squares and letters, measured in real pixels. */
export class Ink {
  private readonly program: Program;
  private readonly data = new Float32Array(MOST * FLOATS);
  private readonly buffer: WebGLBuffer;
  private readonly array: WebGLVertexArrayObject;
  private readonly letters: WebGLTexture;
  /** Size of a letter, and where its sheet starts. */
  private small = { width: 0, height: 0, top: 0 };
  private large = { width: 0, height: 0, top: 0 };
  private drawnFor = 0;
  private count = 0;
  /** Size of the drawing, in pixels. */
  width = 1;
  height = 1;
  private view: readonly number[] = [0, 0, 1, 1];
  /** Real pixels per pixel of a full-HD drawing. */
  unit = 1;
  /** Is the drawing large enough for small print? On a phone held upright it often is not. */
  get isRoomy() {
    return this.unit > 0.55;
  }

  constructor(private readonly gl: GL) {
    this.program = new Program(gl, FRAGMENT, VERTEX);
    this.buffer = gl.createBuffer()!;
    this.array = gl.createVertexArray()!;
    gl.bindVertexArray(this.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let slot = 0; slot < 4; slot++) {
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, FLOATS * 4, slot * 16);
      gl.vertexAttribDivisor(slot, 1);
    }
    gl.bindVertexArray(null);
    this.letters = makeTexture(gl, { filter: gl.NEAREST });
  }

  /** Starts a new drawing for this part of the picture. */
  begin(width: number, height: number, view: readonly number[]) {
    this.count = 0;
    this.width = width;
    this.height = height;
    this.view = view;
    this.unit = Math.min(width, height) / 1080;
    // Letters are drawn once at the exact size they are shown in.
    const size = Math.max(9, Math.round(15 * this.unit));
    if (size !== this.drawnFor) this.drawLetters(size);
  }

  /** From picture space to pixels. */
  toPixels({ x, y }: Point): Point {
    const [vx, vy, vw, vh] = this.view as [number, number, number, number];
    return { x: ((x - vx) / vw) * this.width, y: ((y - vy) / vh) * this.height };
  }

  line(a: Point, b: Point, width: number, colour: Colour, { rim = 0, side = 'anywhere' }: Style = {}) {
    this.put(a.x, a.y, b.x, b.y, LINE, (width * this.unit) / 2, 0, SIDES[side], colour, rim * this.unit, 0.55);
  }

  /** A dot, or a ring when it has a stroke. */
  dot(at: Point, radius: number, colour: Colour, stroke = 0, { rim = 0, side = 'anywhere' }: Style = {}) {
    this.put(at.x, at.y, at.x, at.y, CIRCLE, radius * this.unit, stroke * this.unit, SIDES[side], colour, rim * this.unit, 0.55);
  }

  square(at: Point, half: number, colour: Colour, stroke = 0, { rim = 0, side = 'anywhere' }: Style = {}) {
    this.put(at.x, at.y, at.x, at.y, SQUARE, half * this.unit, stroke * this.unit, SIDES[side], colour, rim * this.unit, 0.55);
  }

  /** Writes from this spot to the right. Letters land on whole pixels. */
  text(at: Point, words: string, colour: Colour, side: Side = 'anywhere', isLarge = false) {
    const { width, height, top } = isLarge ? this.large : this.small;
    let x = Math.round(at.x);
    const y = Math.round(at.y);
    for (const letter of words) {
      const which = LETTERS.indexOf(letter);
      if (which > 0) {
        this.put(x, y, width, height, LETTER, 0, 0, SIDES[side], colour, (which % COLUMNS) * width, top + Math.floor(which / COLUMNS) * height);
      }
      x += width;
    }
  }

  /** The same on a label with round ends, dark unless it says otherwise. The spot is its upper left corner. */
  tag(at: Point, words: string, colour: Colour, side: Side = 'anywhere', { back = NIGHT, isLarge = false }: { back?: Colour; isLarge?: boolean } = {}) {
    const { width, height, edge } = this.tagSize(words, isLarge);
    const y = at.y + height / 2;
    this.line({ x: at.x + height / 2, y }, { x: at.x + width - height / 2, y }, height / this.unit, back, { side });
    this.text({ x: at.x + edge, y: at.y + 3 * this.unit }, words, colour, side, isLarge);
  }

  tagSize(words: string, isLarge = false) {
    const edge = (isLarge ? 22 : 8) * this.unit;
    return { width: this.measure(words, isLarge) + 2 * edge, height: (isLarge ? this.largeHeight : this.lineHeight) + 6 * this.unit, edge };
  }

  /** How wide these words are, in pixels. */
  measure(words: string, isLarge = false) {
    return words.length * (isLarge ? this.large : this.small).width;
  }
  get lineHeight() {
    return this.small.height;
  }
  get largeHeight() {
    return this.large.height;
  }

  /** Draws everything on top of what is there. The window's corners are in pixels. */
  flush(corners: readonly Point[], open: boolean) {
    const { gl } = this;
    if (!this.count) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * FLOATS);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.program.use().set({ uSize: [this.width, this.height], uCorner: corners.flatMap(({ x, y }) => [x, y]), uOpen: open ? 1 : 0 });
    this.program.texture('uLetters', this.letters);
    gl.bindVertexArray(this.array);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    this.count = 0;
  }

  /** One shape. Written out by hand, since thousands of these are made per frame. */
  private put(x0: number, y0: number, x1: number, y1: number, kind: number, size: number, stroke: number, side: number, colour: Colour, rim: number, dark: number) {
    if (this.count >= MOST) return;
    const { data } = this;
    let at = this.count++ * FLOATS;
    data[at++] = x0;
    data[at++] = y0;
    data[at++] = x1;
    data[at++] = y1;
    data[at++] = kind;
    data[at++] = size;
    data[at++] = stroke;
    data[at++] = side;
    data[at++] = colour[0];
    data[at++] = colour[1];
    data[at++] = colour[2];
    data[at++] = colour[3];
    data[at++] = rim;
    data[at] = dark;
  }

  private drawLetters(size: number) {
    const { gl } = this;
    this.drawnFor = size;
    const sheet = document.createElement('canvas');
    const ctx = sheet.getContext('2d')!;
    const font = (scale: number) => `600 ${size * scale}px ui-monospace, "SF Mono", SFMono-Regular, Menlo, Consolas, monospace`;
    const rows = Math.ceil(LETTERS.length / COLUMNS);
    const cell = (scale: number, top: number) => {
      ctx.font = font(scale);
      return { width: Math.ceil(ctx.measureText('0').width), height: Math.ceil(size * scale * 1.35), top };
    };
    this.small = cell(1, 0);
    this.large = cell(LARGE, this.small.height * rows);
    sheet.width = this.large.width * COLUMNS;
    sheet.height = this.large.top + this.large.height * rows;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'alphabetic';
    for (const [scale, { width, height, top }] of [[1, this.small], [LARGE, this.large]] as const) {
      ctx.font = font(scale);
      for (const [which, letter] of [...LETTERS].entries()) {
        ctx.fillText(letter, (which % COLUMNS) * width, top + Math.floor(which / COLUMNS) * height + Math.round(size * scale * 1.02));
      }
    }
    gl.bindTexture(gl.TEXTURE_2D, this.letters);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, sheet);
  }
}
